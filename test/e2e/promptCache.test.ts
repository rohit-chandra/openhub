import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { McpManager } from '../../src/mcp/manager';
import type { EngineId, ModelRef } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeOpencodeProject } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Prompt caching, engine by engine, through the chat and the real CLIs: what is checked is the
 * request that reaches the provider. On by default and no card; switched off on the computer, the
 * card says so and the request shows it; "Turn caching on" brings it back for that engine, and
 * the user's own files stay as they were.
 */
interface Mock {
  listen(): Promise<number>;
  close(): Promise<void>;
  counts: { prompt: number; cached: number };
  log: { path: string; body: Record<string, unknown> }[];
}

const bins = {
  opencode: await findBin('opencode', 'OPENCODE_BIN'),
  opencode2: process.env.OPENCODE2_BIN,
  claude: await findBin('claude', 'CLAUDE_BIN'),
  codex: await findBin('codex', 'CODEX_BIN'),
};

let cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env = { ...process.env, ...extra };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|AWS_|DISABLE_PROMPT)/.test(k) && !(k in extra)) delete env[k];
  return env;
}

async function startMock(): Promise<{ mock: Mock; port: number }> {
  const mock = createMockLlm() as Mock;
  const port = await mock.listen();
  cleanups.push(() => mock.close());
  return { mock, port };
}

/** The chat in front of one engine, driven by the messages the webview sends. */
async function chat(ctx: TestContext, engine: Engine, mock: Mock, model: ModelRef) {
  const host = new FakeHost(ctx);
  host.state.update('engine', engine.id);
  Object.assign(ctx.settings, { 'sessions.autoName': false, suggestNext: false });
  const controller = new ChatController(new Map<EngineId, Engine>([[engine.id, engine]]), new UsageLedger(new MemoryStore()), host);
  cleanups.push(async () => {
    controller.dispose();
    await engine.dispose();
    await sleep(300);
    ctx.cleanup();
  });
  await controller.handleMessage({ type: 'ready' });
  await controller.activate();
  await host.until((s) => !s.loading && s.engines.find((e) => e.engine === engine.id)?.state === 'ready', 90_000, 'the engine');
  await controller.handleMessage({ type: 'setModel', model });
  let sent = 0;
  return {
    host,
    controller,
    card: () => host.view!.advice.cacheOff,
    /** The card, once it is there. */
    shown: async () => (await host.until((s) => !!s.advice.cacheOff, 20_000, 'the caching card')).advice.cacheOff!,
    gone: () => host.until((s) => !s.advice.cacheOff, 20_000, 'no caching card'),
    /** Sends a message and returns the request the provider got for it. */
    async send(): Promise<string> {
      const text = `cache probe number ${++sent}`;
      const replies = host.view!.messages.filter((m) => m.role === 'assistant').length;
      await controller.handleMessage({ type: 'send', text });
      await host.until((s) => s.activity === 'idle' && s.messages.filter((m) => m.role === 'assistant' && m.completedAt).length > replies, 100_000, `the reply to "${text}"`);
      // The conversation's own request, not the one opencode sends to name the session (it has no tools).
      const asked = mock.log.filter((l) => /^\/(responses|messages|chat\/completions)$/.test(l.path) && JSON.stringify(l.body).includes(text) && (engine.id === 'codex' || (l.body.tools as unknown[] | undefined)?.length));
      expect(asked.length, `a request with "${text}"`).toBeGreaterThan(0);
      // Long enough for the check that follows a reply.
      await sleep(600);
      return JSON.stringify(asked.at(-1)!.body);
    },
  };
}

for (const [major, bin] of [[1, bins.opencode], [2, bins.opencode2]] as const) {
  describe.skipIf(!bin)(`prompt caching with the real OpenCode ${major}`, () => {
    const MODEL = { providerId: 'openai', modelId: 'gpt-6.3' };
    async function open(options: Record<string, unknown>, settings: Record<string, unknown> = {}) {
      const { mock, port } = await startMock();
      const project = makeOpencodeProject(port);
      cleanups.push(() => project.cleanup());
      const file = path.join(project.dir, 'opencode.json');
      const config = {
        $schema: 'https://opencode.ai/config.json',
        model: 'openai/gpt-6.3',
        small_model: 'openai/gpt-6.3',
        autoupdate: false,
        provider: { openai: { npm: '@ai-sdk/openai', options: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'sk-mock', ...options }, models: { 'gpt-6.3': { name: 'GPT' } } } },
      };
      writeFileSync(file, JSON.stringify(config, null, 2));
      const ctx = makeContext({ cwd: project.dir, env: project.env, safety: true, settings: { 'opencode.path': bin, ...settings } });
      return { ...(await chat(ctx, new OpencodeEngine(ctx), mock, MODEL)), ctx, file, original: readFileSync(file, 'utf8') };
    }

    it('sends a cache key by default, and shows no card', async () => {
      const c = await open({});
      expect(await c.send()).toContain('"prompt_cache_key"');
      expect(c.card()).toBeUndefined();
    }, 240_000);

    it('says when the config switches it off, and turns it back on for that provider', async () => {
      const c = await open({ setCacheKey: false });
      expect(await c.send()).not.toContain('"prompt_cache_key"');
      expect(await c.shown()).toMatchObject({ engine: 'opencode', names: ['setCacheKey: false'], where: "for openai in opencode's config", keepOn: 'opencode/openai', partly: true });

      await c.controller.handleMessage({ type: 'advice', action: 'cacheOn' });
      expect(c.ctx.settings['promptCaching.keepOn']).toEqual(['opencode/openai']);
      expect(c.card()).toBeUndefined();
      await sleep(500);
      await c.host.until((s) => !s.loading && s.engines[0].state === 'ready' && s.providers.some((p) => p.id === 'openai'), 90_000, 'opencode started again');
      // The same conversation goes on, now with the key.
      expect(c.host.view!.messages.length).toBeGreaterThan(0);
      expect(await c.send()).toContain('"prompt_cache_key"');
      expect(c.card()).toBeUndefined();
      expect(readFileSync(c.file, 'utf8')).toBe(c.original);
      // The rules that keep protected files closed were not lost with the added config.
      expect(c.ctx.safety!.protection('opencode')).toMatchObject({ level: 'blocked' });
    }, 300_000);
  });
}

describe.skipIf(!bins.claude)('prompt caching with the real Claude Code, in the chat', () => {
  it('says when a settings file switches it off, and turns it back on for Claude Code only', async () => {
    const { mock, port } = await startMock();
    const base = makeContext({ safety: true });
    const home = path.join(base.dir, 'home');
    const project = path.join(base.dir, 'project');
    const file = path.join(home, '.claude', 'settings.json');
    mkdirSync(path.dirname(file), { recursive: true });
    mkdirSync(project, { recursive: true });
    const ctx = Object.assign(base, {
      cwd: () => project,
      env: cleanEnv({ HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' }),
    });
    Object.assign(ctx.settings, { 'claudeCode.path': bins.claude, 'claudeCode.auth': 'apiKey' });
    const c = await chat(ctx, new ClaudeCodeEngine(ctx), mock, { providerId: 'claude-code', modelId: 'sonnet' });

    expect(await c.send()).toContain('"cache_control"');
    expect(c.card()).toBeUndefined();

    // Switched off while the chat is open: the next reply is enough to notice.
    const off = JSON.stringify({ env: { DISABLE_PROMPT_CACHING: '1' } });
    writeFileSync(file, off);
    await c.send();
    expect(await c.shown()).toMatchObject({ engine: 'claude-code', names: ['DISABLE_PROMPT_CACHING'], keepOn: 'claude-code' });

    await c.controller.handleMessage({ type: 'advice', action: 'cacheOn' });
    expect(ctx.settings['promptCaching.keepOn']).toEqual(['claude-code']);
    expect(await c.send()).toContain('"cache_control"');
    expect(c.card()).toBeUndefined();
    expect(readFileSync(file, 'utf8')).toBe(off);
  }, 300_000);
});

describe.skipIf(!bins.codex)('prompt caching with the real Codex, in the chat', () => {
  it.each(['gpt-5.6-sol', 'default'])('sends a cache key, and says when long replies read nothing from the cache (%s)', async (modelId) => {
    const { mock, port } = await startMock();
    const base = makeContext({ safety: true });
    const project = path.join(base.dir, 'project');
    const codexHome = path.join(base.dir, 'codex-home');
    mkdirSync(project, { recursive: true });
    mkdirSync(codexHome, { recursive: true });
    writeFileSync(path.join(codexHome, 'config.toml'), ['model = "gpt-5.6-sol"', 'model_provider = "mock"', '', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_API_KEY"', 'wire_api = "responses"', ''].join('\n'));
    const ctx = Object.assign(base, { cwd: () => project, env: cleanEnv({ CODEX_HOME: codexHome, MOCK_API_KEY: 'sk-mock', OPENAI_API_KEY: 'sk-openai-mock' }) });
    Object.assign(ctx.settings, { 'codex.path': bins.codex, 'codex.auth': 'apiKey' });
    const c = await chat(ctx, new CodexEngine(ctx), mock, { providerId: 'codex', modelId });
    expect(c.host.view!.providers.flatMap((p) => p.models).find((m) => m.modelId === modelId)?.pricing?.cacheRead, 'a price for cached input').toBeGreaterThan(0);

    mock.counts.prompt = 60_000;
    mock.counts.cached = 0;
    expect(await c.send()).toContain('"prompt_cache_key"');
    await c.send();
    expect(c.card(), 'two replies are not enough').toBeUndefined();
    await c.send();
    expect(await c.shown()).toMatchObject({ engine: 'codex', names: [], seen: 3 });
    expect(c.card()!.keepOn).toBeUndefined();
    // One reply that reads the cache takes the card away.
    mock.counts.cached = 50_000;
    await c.send();
    await c.gone();
  }, 300_000);
});

describe('prompt caching with Direct BYOK, in the chat', () => {
  async function open(provider: Record<string, unknown>, modelId: string) {
    const { mock, port } = await startMock();
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'ochub-cache-'));
    cleanups.push(() => {
      try {
        rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* best effort: Windows may still hold the folder */
      }
    });
    const ctx = makeContext({ cwd, settings: { providers: [{ id: 'gw', name: 'Gateway', baseUrl: `http://127.0.0.1:${port}${provider.type === 'anthropic' ? '' : '/v1'}`, models: [modelId], ...provider }] } });
    await ctx.secrets.set(secretKeyFor('gw'), 'k');
    const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
    cleanups.push(() => mcp.dispose());
    return { ...(await chat(ctx, new DirectEngine(ctx, mcp), mock, { providerId: 'gw', modelId })), ctx, mock };
  }

  it('asks a gateway for it by default, and turns it back on for the one provider that switched it off', async () => {
    const on = await open({ type: 'anthropic' }, 'claude-sonnet-5-6');
    expect(await on.send()).toContain('"cache_control"');
    expect(on.card()).toBeUndefined();

    const off = await open({ type: 'anthropic', promptCaching: false }, 'claude-sonnet-5-6');
    expect(await off.send()).not.toContain('"cache_control"');
    expect(await off.shown()).toMatchObject({ engine: 'direct', names: ['promptCaching: false'], where: 'for Gateway in opencodeHub.providers', keepOn: 'direct/gw' });
    await off.controller.handleMessage({ type: 'advice', action: 'cacheOn' });
    expect(off.ctx.settings['promptCaching.keepOn']).toEqual(['direct/gw']);
    expect(await off.send()).toContain('"cache_control"');
    expect(off.card()).toBeUndefined();
  }, 90_000);

  it('remembers "Keep it off", and asks for nothing then', async () => {
    const c = await open({ type: 'anthropic', promptCaching: false }, 'claude-sonnet-5-6');
    await c.send();
    await c.shown();
    await c.controller.handleMessage({ type: 'advice', action: 'cacheKeep' });
    expect(await c.send()).not.toContain('"cache_control"');
    expect(c.card()).toBeUndefined();
    expect(c.ctx.settings['promptCaching.keepOn']).toBeUndefined();
  }, 90_000);

  it('goes by what was billed when a gateway drops the cache, and never for short prompts or a model without a cache price', async () => {
    const priced = { type: 'openai-compatible', pricing: { m: { input: 4, output: 20, cacheRead: 0.4 } } };
    const c = await open(priced, 'm');
    c.mock.counts.cached = 0;
    for (let i = 0; i < 3; i++) await c.send();
    expect(c.card(), 'prompts of 120 tokens').toBeUndefined();
    c.mock.counts.prompt = 60_000;
    for (let i = 0; i < 3; i++) await c.send();
    expect(await c.shown()).toMatchObject({ engine: 'direct', seen: 3, price: { input: 4, cacheRead: 0.4 } });

    const none = await open({ type: 'openai-compatible', pricing: { m: { input: 4, output: 20 } } }, 'm');
    Object.assign(none.mock.counts, { prompt: 60_000, cached: 0 });
    for (let i = 0; i < 3; i++) await none.send();
    expect(none.card()).toBeUndefined();
  }, 120_000);
});
