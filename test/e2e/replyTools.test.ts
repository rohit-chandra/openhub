import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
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
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { readProjectOff } from '../../src/ui/promptSize';
import { MemoryStore, findBin, makeContext, record } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeOpencodeProject } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: Record<string, unknown> }[] };
const MOCK_MCP = path.resolve('test/fixtures/mock-mcp.mjs');
const claudeBin = await findBin('claude', 'CLAUDE_BIN');
const codexBin = await findBin('codex', 'CODEX_BIN');
const opencodeBin = await findBin('opencode', 'OPENCODE_BIN');

let cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

function cleanEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}
const skill = (dir: string) => {
  mkdirSync(path.join(dir, 'zebra-skill'), { recursive: true });
  writeFileSync(path.join(dir, 'zebra-skill', 'SKILL.md'), '---\nname: zebra-skill\ndescription: Paints ZEBRADESC on walls\n---\nbody\n');
};
const server = { command: process.execPath, args: [MOCK_MCP] };

/** A provider whose plan is used up, or that is down: every request fails with `status` and `message`. */
async function refusing(status: number, message: string) {
  const asked: string[] = [];
  const s = http.createServer((req, res) => {
    let body = '';
    req.on('data', (d) => (body += d));
    req.on('end', () => {
      if (req.method === 'POST') asked.push(body);
      setTimeout(() => {
        res.writeHead(status, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: { message } }));
      }, 400);
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise<void>((r) => (s.closeAllConnections(), s.close(() => r()))));
  return { port: (s.address() as { port: number }).port, asked };
}

async function chat(options: { settings?: Record<string, unknown>; mcp?: Record<string, object>; refuse?: { status: number; message: string }; engines?: (ctx: ReturnType<typeof makeContext>, port: number) => [EngineId, Engine][]; env?: (port: number, dir: string) => NodeJS.ProcessEnv } = {}) {
  const mock: Mock = createMockLlm();
  const port = await mock.listen();
  const bad = options.refuse ? await refusing(options.refuse.status, options.refuse.message) : undefined;
  const ctx = makeContext({
    settings: {
      defaultEngine: 'direct',
      'sessions.autoName': false,
      suggestNext: false,
      providers: [
        { id: 'good', name: 'Good', type: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1`, models: ['mock-small'] },
        ...(bad ? [{ id: 'bad', name: 'Bad', type: 'openai-compatible', baseUrl: `http://127.0.0.1:${bad.port}/v1`, models: ['m'] }] : []),
      ],
      ...options.settings,
    },
  });
  const cwd = path.join(ctx.dir, 'project');
  mkdirSync(cwd, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd });
  ctx.cwd = () => cwd;
  if (options.env) ctx.env = options.env(port, ctx.dir);
  await ctx.secrets.set(secretKeyFor('good'), 'k');
  await ctx.secrets.set(secretKeyFor('bad'), 'k');
  const host = new FakeHost(ctx);
  ctx.projectOff = (engine) => readProjectOff(host.state, engine);
  const manager = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => options.mcp ?? {}, writeEnabled: async () => undefined, projectOff: () => readProjectOff(host.state, 'direct').mcp });
  const engines = new Map<EngineId, Engine>([['direct', new DirectEngine(ctx, manager)], ...(options.engines?.(ctx, port) ?? [])]);
  const ledger = new UsageLedger(new MemoryStore());
  const controller = new ChatController(engines, ledger, host);
  // These tests are about what a reply changed. On a busy CI machine the first snapshot can take
  // longer than a message waits, and then the turn is rightly "not tracked": there is no diff to review.
  (controller as unknown as { changeTracker: { waitMs: number } }).changeTracker.waitMs = 30_000;
  cleanups.push(async () => {
    controller.dispose();
    for (const e of engines.values()) await e.dispose();
    await manager.dispose();
    await mock.close();
    ctx.cleanup();
  });
  await controller.handleMessage({ type: 'ready' });
  await controller.activate();
  await controller.handleMessage({ type: 'setModel', model: bad ? { providerId: 'bad', modelId: 'm' } : { providerId: 'good', modelId: 'mock-small' } });
  const act = (action: Parameters<ChatController['tools']['handle']>[0]) => controller.handleMessage({ type: 'replyTools', action });
  const done = (n: number) => host.until((s) => s.activity === 'idle' && s.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length >= n, 60_000, `${n} replies`);
  return { mock, bad, ctx, cwd, host, controller, ledger, act, done };
}

describe('second opinion (ChatController + Direct BYOK)', () => {
  it('reviews the diff apart from the chat, says the size first, and fixes only what is ticked', async () => {
    const { mock, host, controller, cwd, ledger, act, done } = await chat();
    writeFileSync(path.join(cwd, 'upload.ts'), 'send();\n');
    await controller.handleMessage({ type: 'send', text: `Add retry [[slow]] ${'word '.repeat(60)}` });
    await host.until((s) => s.messages.some((m) => m.role === 'assistant' && m.parts.length > 0), 20_000, 'the reply to start');
    // What the agent does while it answers.
    writeFileSync(path.join(cwd, 'upload.ts'), 'retry(() => send());\n');
    await done(1);
    const v = await host.until((s) => s.changes.turns.length === 1, 20_000, 'the changes');
    const turnId = v.changes.turns[0].turnId;
    const before = mock.log.length;

    await act({ kind: 'opinionEstimate', turnId });
    const ready = host.view!.replyTools.opinions[0];
    expect(ready).toMatchObject({ status: 'ready', turnId });
    expect(ready.tokens).toBeGreaterThan(100);
    expect(mock.log.length, 'the estimate asks no model').toBe(before);

    const messages = host.view!.messages.length;
    await act({ kind: 'opinionStart', turnId });
    const o = host.view!.replyTools.opinions[0];
    // The mock repeats the request, whose example of the format reads as one finding.
    expect(o.status).toBe('done');
    expect(o.findings).toHaveLength(1);
    const sent = JSON.stringify(mock.log.at(-1)!.body);
    expect(sent).toContain('+retry(() => send());');
    expect(sent).toContain('Add retry');
    expect(mock.log.at(-1)!.body.tools, 'it has no tools').toBeUndefined();
    // Nothing joined the conversation, and no file was touched.
    expect(host.view!.messages.length).toBe(messages);
    expect(readFileSync(path.join(cwd, 'upload.ts'), 'utf8')).toBe('retry(() => send());\n');
    // It is counted, under this chat.
    expect(ledger.sessionUsage('direct', v.sessionId!)!.messages).toBe(2);

    await act({ kind: 'opinionFix', id: o.id, picked: [] });
    expect(host.view!.messages.length, 'nothing ticked, nothing sent').toBe(messages);
    await act({ kind: 'opinionFix', id: o.id, picked: [0] });
    await done(2);
    const user = host.view!.messages.filter((m) => m.role === 'user').at(-1)!;
    expect(JSON.stringify(user.parts)).toContain('A second review of your last changes found this.');
    expect(host.view!.replyTools.opinions[0].sent).toBe(1);
    // A second click does not send it twice.
    await act({ kind: 'opinionFix', id: o.id, picked: [0] });
    expect(host.view!.messages.filter((m) => m.role === 'user')).toHaveLength(2);
  });
});

describe('backup model (ChatController + Direct BYOK)', () => {
  const backup = { 'backup.model': { engine: 'direct', provider: 'good', model: 'mock-small', name: 'Mock Small' } };

  it('offers the backup when the plan runs out, asks first, and sends the message once', async () => {
    const { mock, bad, host, controller, act, done } = await chat({ settings: backup, refuse: { status: 429, message: 'You have hit your usage limit. Try again in 3 hours.' } });
    const start = Date.now();
    await controller.handleMessage({ type: 'send', text: 'please add a retry' });
    const v = await host.until((s) => s.replyTools.backup.cards.length === 1 && s.replyTools.backup.cards[0].billing !== 'checking', 30_000, 'the card');
    const card = v.replyTools.backup.cards[0];
    expect(card).toMatchObject({ status: 'offer', kind: 'limit', title: 'Bad limit reached', billing: 'billed', sessionId: v.sessionId });
    expect(card.resetAt! - start).toBeGreaterThan(2.9 * 3_600_000);
    // Nothing moves by itself.
    expect(mock.log.filter((l) => /chat\/completions/.test(l.path))).toHaveLength(0);
    expect(v.model).toMatchObject({ providerId: 'bad' });

    await act({ kind: 'backupContinue', id: card.id });
    await done(1);
    const now = host.view!;
    expect(now.sessionId).not.toBe(v.sessionId);
    expect(now.model).toMatchObject({ providerId: 'good', modelId: 'mock-small' });
    const sent = mock.log.filter((l) => /chat\/completions/.test(l.path));
    expect(sent).toHaveLength(1);
    expect(JSON.stringify(sent[0].body).split('please add a retry').length - 1, 'the message is in there once').toBe(1);
    expect(now.replyTools.backup.cards).toMatchObject([{ status: 'moved', title: 'Continuing with Mock Small on Direct BYOK', sessionId: now.sessionId, from: { sessionId: v.sessionId } }]);
    expect(bad!.asked).toHaveLength(1);

    await act({ kind: 'backupBack', id: now.replyTools.backup.cards[0].id });
    expect(host.view!.sessionId).toBe(v.sessionId);
  });

  it('carries the earlier conversation along, without the message that is sent again', async () => {
    const { mock, host, controller, act, done } = await chat({ settings: backup, refuse: { status: 503, message: 'Service Unavailable' } });
    await controller.handleMessage({ type: 'setModel', model: { providerId: 'good', modelId: 'mock-small' } });
    await controller.handleMessage({ type: 'send', text: 'remember the EARLIERWORD' });
    await done(1);
    await controller.handleMessage({ type: 'setModel', model: { providerId: 'bad', modelId: 'm' } });
    await controller.handleMessage({ type: 'send', text: 'now the LATERWORD' });
    const v = await host.until((s) => s.replyTools.backup.cards.length === 1, 30_000, 'the card');
    expect(v.replyTools.backup.cards[0]).toMatchObject({ kind: 'outage', title: 'Bad is having problems right now', resetAt: undefined });
    const before = mock.log.length;
    await act({ kind: 'backupContinue', id: v.replyTools.backup.cards[0].id });
    await host.until((s) => s.sessionId !== v.sessionId && s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 30_000, 'the reply');
    const text = JSON.stringify(mock.log.slice(before).map((l) => l.body));
    expect(text).toContain('EARLIERWORD');
    expect(text.split('LATERWORD').length - 1).toBe(1);
  });

  it('waits for the reset instead: the message and the ones queued behind it go out after it', async () => {
    const { host, controller, act } = await chat({ settings: backup, refuse: { status: 429, message: 'You have hit your usage limit. Try again in 3 hours.' } });
    await controller.handleMessage({ type: 'send', text: 'please add a retry' });
    await controller.handleMessage({ type: 'send', text: 'and then the docs' });
    const v = await host.until((s) => s.replyTools.backup.cards.length === 1, 30_000, 'the card');
    // The queued one is not sent into the same limit.
    expect(v.scheduled).toMatchObject([{ text: 'and then the docs', problem: 'The limit was reached before it could be sent.' }]);
    const card = v.replyTools.backup.cards[0];
    await act({ kind: 'backupWait', id: card.id });
    expect(host.view!.scheduled.map((m) => [m.text, m.problem])).toEqual([['please add a retry', undefined], ['and then the docs', undefined]]);
    for (const m of host.view!.scheduled) expect(m.sendAt).toBeGreaterThan(card.resetAt!);
    expect(host.view!.replyTools.backup.cards[0].status).toBe('waiting');
  });

  it('offers nothing for an ordinary error, and asks for a model when none is set', async () => {
    const a = await chat({ settings: backup, refuse: { status: 400, message: 'invalid model' } });
    await a.controller.handleMessage({ type: 'send', text: 'hello' });
    await a.host.until((s) => s.canRetry, 30_000, 'the failure');
    expect(a.host.view!.replyTools.backup.cards).toEqual([]);

    const b = await chat({ refuse: { status: 429, message: 'usage limit reached' } });
    await b.controller.handleMessage({ type: 'send', text: 'hello' });
    const v = await b.host.until((s) => s.replyTools.backup.cards.length === 1, 30_000, 'the card');
    expect(v.replyTools.backup.cards[0].target).toBeUndefined();
    b.host.pickByLabel(/mock-small/);
    await b.act({ kind: 'backupPick' });
    expect(b.ctx.settings['backup.model']).toMatchObject({ engine: 'direct', provider: 'good', model: 'mock-small' });
    expect(b.host.view!.replyTools.backup.cards[0].target).toMatchObject({ engine: 'direct' });
  });

  it.skipIf(!claudeBin)('moves to another engine (the real Claude Code), and says that its API key is billed per token', async () => {
    const { mock, host, controller, act } = await chat({
      settings: { 'backup.model': { engine: 'claude-code', provider: 'claude-code', model: 'sonnet', name: 'Sonnet' }, 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey' },
      refuse: { status: 429, message: 'You have hit your usage limit.' },
      env: (port, dir) => cleanEnv({ HOME: dir, USERPROFILE: dir, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' }),
      engines: (ctx) => [['claude-code', new ClaudeCodeEngine(ctx)]],
    });
    await controller.handleMessage({ type: 'send', text: 'please add a CROSSWORD' });
    const v = await host.until((s) => s.replyTools.backup.cards[0]?.billing !== undefined && s.replyTools.backup.cards[0].billing !== 'checking', 60_000, 'the billing');
    expect(v.replyTools.backup.cards[0]).toMatchObject({ billing: 'billed', status: 'offer' });
    await act({ kind: 'backupContinue', id: v.replyTools.backup.cards[0].id });
    const now = await host.until((s) => s.engine === 'claude-code' && s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 90_000, 'the reply');
    expect(now.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    expect(mock.log.some((l) => JSON.stringify(l.body).includes('CROSSWORD'))).toBe(true);
    expect(now.replyTools.backup.cards).toMatchObject([{ status: 'moved', engine: 'claude-code' }]);
  });
});

describe('what is sent before the first message', () => {
  it('Direct BYOK: sizes, a switch that takes the tools out of the next request, and the user\'s setting left alone', async () => {
    const servers = { mockmcp: server, other: server };
    const kept = JSON.stringify(servers);
    const { mock, host, controller, act, done } = await chat({ mcp: servers });
    await controller.handleMessage({ type: 'send', text: 'one' });
    await done(1);
    await act({ kind: 'promptOpen' });
    const view = await host.until((s) => !!s.replyTools.prompt && !s.replyTools.prompt.busy, 20_000, 'the sizes').then((s) => s.replyTools.prompt!);
    expect(host.view!.panel.name).toBe('promptSize');
    expect(view.parts.filter((p) => p.kind === 'mcp' && p.id !== 'openhub')).toMatchObject([{ name: 'mockmcp', detail: '3 tools', timing: 'next' }, { name: 'other', detail: '3 tools', timing: 'next' }]);
    // The size shown is that of what really went out: the request's own tools, to within the wrapping.
    const tools = (mock.log.at(-1)!.body.tools as { function: { name: string } }[]).filter((t) => t.function.name.startsWith('mockmcp'));
    const really = JSON.stringify(tools).length / 4;
    expect(Math.abs(view.parts.find((p) => p.name === 'mockmcp')!.tokens! - really) / really).toBeLessThan(0.25);

    await act({ kind: 'promptApply', mcpOff: ['mockmcp', 'not-there'], skillsOff: false });
    expect(host.view!.replyTools.prompt!.parts.find((p) => p.name === 'mockmcp')).toMatchObject({ off: true });
    await controller.handleMessage({ type: 'send', text: 'two' });
    await done(2);
    const names = (mock.log.at(-1)!.body.tools as { function: { name: string } }[]).map((t) => t.function.name);
    expect(names.some((n) => n.startsWith('mockmcp'))).toBe(false);
    expect(names.some((n) => n.startsWith('other'))).toBe(true);
    expect(JSON.stringify(servers)).toBe(kept);
    // Switched on in the MCP panel: on again.
    await controller.handleMessage({ type: 'mcpToggle', name: 'mockmcp', enabled: true });
    await controller.handleMessage({ type: 'send', text: 'three' });
    await done(3);
    expect(JSON.stringify(mock.log.at(-1)!.body.tools)).toContain('mockmcp');
  });

  it.skipIf(!claudeBin)('Claude Code: a server and the skills are really off, for this project only', async () => {
    const mock: Mock = createMockLlm();
    const port = await mock.listen();
    const ctx = makeContext();
    const cwd = path.join(ctx.dir, 'project');
    const home = path.join(ctx.dir, 'home');
    mkdirSync(home, { recursive: true });
    skill(path.join(cwd, '.claude', 'skills'));
    const file = path.join(cwd, '.mcp.json');
    writeFileSync(file, JSON.stringify({ mcpServers: { mockmcp: server, other: server } }));
    const kept = readFileSync(file, 'utf8');
    Object.assign(ctx, { cwd: () => cwd, env: cleanEnv({ HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' }) });
    Object.assign(ctx.settings, { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey' });
    writeFileSync(path.join(cwd, '.claude', 'settings.json'), JSON.stringify({ enableAllProjectMcpServers: true }));
    let off = { mcp: [] as string[], skills: false };
    ctx.projectOff = () => off;
    const engine = new ClaudeCodeEngine(ctx);
    cleanups.push(async () => (await engine.dispose(), await mock.close(), ctx.cleanup()));
    await engine.start();
    const rec = record(engine);
    const ask = async (text: string) => {
      const s = await engine.createSession();
      await engine.sendPrompt(s.id, { text, attachments: [], model: { providerId: 'claude-code', modelId: 'sonnet' } });
      await rec.waitIdle(s.id, 100_000);
      expect(rec.messages(s.id)[1].error).toBeUndefined();
      return JSON.stringify(mock.log.filter((l) => JSON.stringify(l.body).includes(text)).map((l) => l.body));
    };
    const all = await ask('FIRSTCHAT');
    for (const t of ['mcp__mockmcp__add', 'mcp__other__add', 'ZEBRADESC']) expect(all).toContain(t);
    off = { mcp: ['mockmcp'], skills: true };
    const less = await ask('SECONDCHAT');
    expect(less).not.toContain('mcp__mockmcp__add');
    expect(less).not.toContain('ZEBRADESC');
    expect(less).toContain('mcp__other__add');
    expect((await engine.listMcp()).map((s) => [s.name, s.enabled])).toEqual([['mockmcp', false], ['other', true]]);
    expect(readFileSync(file, 'utf8')).toBe(kept);
    expect(Object.keys(await engine.mcpConfigs())).toEqual(['mockmcp', 'other']);
    // A second opinion has no tools here either.
    await engine.suggestTitle('x', { model: { providerId: 'claude-code', modelId: 'sonnet' }, text: 'REVIEWTHIS', system: 'Only read.' });
    for (const l of mock.log.filter((x) => JSON.stringify(x.body).includes('REVIEWTHIS'))) expect((l.body.tools as unknown[] | undefined) ?? []).toEqual([]);
  });

  it.skipIf(!codexBin)('Codex: a server and the skills are really off', async () => {
    const mock: Mock = createMockLlm();
    const port = await mock.listen();
    const ctx = makeContext();
    const cwd = path.join(ctx.dir, 'project');
    const home = path.join(ctx.dir, 'codex-home');
    mkdirSync(home, { recursive: true });
    skill(path.join(cwd, '.agents', 'skills'));
    execFileSync('git', ['init', '-q'], { cwd });
    const file = path.join(home, 'config.toml');
    writeFileSync(file, ['model = "mock-small"', 'model_provider = "mock"', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_KEY"', 'wire_api = "responses"', '[mcp_servers.mockmcp]', `command = ${JSON.stringify(process.execPath)}`, `args = [${JSON.stringify(MOCK_MCP)}]`, ''].join('\n'));
    const kept = readFileSync(file, 'utf8');
    Object.assign(ctx, { cwd: () => cwd, env: cleanEnv({ CODEX_HOME: home, MOCK_KEY: 'k' }) });
    Object.assign(ctx.settings, { 'codex.path': codexBin, 'codex.sandbox': 'read-only' });
    let off = { mcp: [] as string[], skills: false };
    ctx.projectOff = () => off;
    const engine = new CodexEngine(ctx);
    cleanups.push(async () => (await engine.dispose(), await mock.close(), ctx.cleanup()));
    await engine.start();
    const rec = record(engine);
    const ask = async (text: string) => {
      const s = await engine.createSession();
      await engine.sendPrompt(s.id, { text, attachments: [], model: { providerId: 'codex', modelId: 'default' } });
      await rec.waitIdle(s.id, 100_000);
      return mock.log.find((l) => JSON.stringify(l.body).includes(text))!.body;
    };
    const all = await ask('FIRSTCHAT');
    expect(JSON.stringify(all.tools)).toContain('mockmcp');
    expect(JSON.stringify(all.input)).toContain('zebra-skill');
    off = { mcp: ['mockmcp'], skills: true };
    const less = await ask('SECONDCHAT');
    expect(JSON.stringify(less.tools)).not.toContain('mockmcp');
    expect(JSON.stringify(less.input)).not.toContain('zebra-skill');
    expect(readFileSync(file, 'utf8')).toBe(kept);
    expect(await engine.mcpConfigs()).toMatchObject({ mockmcp: { command: process.execPath, args: [MOCK_MCP] } });
  });

  it.skipIf(!opencodeBin)('opencode: measured through its config, off at once, off after a restart, and on again', async () => {
    const mock: Mock = createMockLlm();
    const port = await mock.listen();
    const project = makeOpencodeProject(port);
    skill(path.join(project.dir, '.agents', 'skills'));
    const file = path.join(project.dir, 'opencode.json');
    const kept = readFileSync(file, 'utf8');
    const ctx = makeContext({ cwd: project.dir, env: project.env, settings: { 'opencode.path': opencodeBin, 'sessions.autoName': false, suggestNext: false } });
    const host = new FakeHost(ctx);
    ctx.projectOff = (engine) => readProjectOff(host.state, engine);
    const engine = new OpencodeEngine(ctx);
    const controller = new ChatController(new Map<EngineId, Engine>([['opencode', engine]]), new UsageLedger(new MemoryStore()), host);
    cleanups.push(async () => (controller.dispose(), await engine.dispose(), await mock.close(), project.cleanup(), ctx.cleanup()));
    await controller.handleMessage({ type: 'ready' });
    await controller.activate();
    await host.until((s) => s.modelList.state === 'ready' && !!s.model, 60_000, 'the models');
    const act = (action: Parameters<ChatController['tools']['handle']>[0]) => controller.handleMessage({ type: 'replyTools', action });
    const ask = async (text: string) => {
      await controller.handleMessage({ type: 'newSession' });
      await controller.handleMessage({ type: 'send', text });
      await host.until((s) => s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 60_000, text);
      return JSON.stringify(mock.log.filter((l) => JSON.stringify(l.body).includes(text) && l.body.tools).map((l) => l.body));
    };
    const all = await ask('FIRSTCHAT');
    expect(all).toContain('mockmcp_add');
    expect(all).toContain('ZEBRADESC');

    await act({ kind: 'promptOpen' });
    await host.until((s) => !!s.replyTools.prompt && !s.replyTools.prompt.busy, 30_000, 'the sheet');
    expect(host.view!.replyTools.prompt!.measurable).toEqual(['mockmcp']);
    expect(host.view!.replyTools.prompt!.parts.find((p) => p.kind === 'mcp' && p.id !== 'openhub')!.tokens, 'no number before it is measured').toBeUndefined();
    await act({ kind: 'promptMeasure' });
    const part = host.view!.replyTools.prompt!.parts.find((p) => p.kind === 'mcp' && p.id !== 'openhub')!;
    expect(part).toMatchObject({ detail: '3 tools', timing: 'next' });
    expect(part.tokens).toBeGreaterThan(50);

    await act({ kind: 'promptApply', mcpOff: ['mockmcp'], skillsOff: false });
    expect(await ask('SECONDCHAT')).not.toContain('mockmcp_add');
    // Skills need a new server; the MCP server stays off in it.
    await act({ kind: 'promptApply', mcpOff: ['mockmcp'], skillsOff: true });
    const less = await ask('THIRDCHAT');
    expect(less).not.toContain('mockmcp_add');
    expect(less).not.toContain('ZEBRADESC');
    await act({ kind: 'promptApply', mcpOff: [], skillsOff: true });
    expect(await ask('FOURTHCHAT')).toContain('mockmcp_add');
    expect(readFileSync(file, 'utf8')).toBe(kept);

    // A second opinion: read-only for certain, as it is offered no tools, and no session is left behind.
    const sessions = (await engine.listSessions()).length;
    const answer = await engine.suggestTitle(host.view!.sessionId!, { model: { providerId: 'mock', modelId: 'mock-small' }, text: 'REVIEWTHIS', system: 'Only read.', apart: true });
    expect(answer!.text).toContain('REVIEWTHIS');
    const asked = mock.log.filter((l) => JSON.stringify(l.body).includes('REVIEWTHIS'));
    expect(asked.length).toBeGreaterThan(0);
    for (const l of asked) expect((l.body.tools as unknown[] | undefined) ?? []).toEqual([]);
    expect((await engine.listSessions()).length).toBe(sessions);
  }, 300_000);
});
