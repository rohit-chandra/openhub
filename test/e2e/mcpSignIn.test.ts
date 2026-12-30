import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { KnownSecrets } from '../../src/core/knownSecrets';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { VscodeLmEngine } from '../../src/engines/vscodeLm/engine';
import { McpManager } from '../../src/mcp/manager';
import type { McpServerConfig } from '../../src/mcp/manager';
import { mcpProblem } from '../../src/shared/mcpHelp';
import type { EngineId, McpDo, McpServerInfo } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeOpencodeProject, makeOpencodeV2Project } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';
// @ts-expect-error plain ESM fixture without types
import { createOauthMcp } from '../fixtures/oauth-mcp.mjs';

/**
 * MCP servers that are not connected, in the panel of every engine: signing in, signing in again when
 * the sign-in has ended, what is said about a server that does not start, and trying again. Real CLIs,
 * a real OAuth server on this computer, and the "browser" follows the address OpenHub opens.
 */
type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { body: unknown }[] };
type Oauth = { listen(): Promise<string>; close(): Promise<void>; end(): void; registered: number; calls: string[] };
const FIX = path.resolve('test/fixtures');
interface Made {
  ctx: TestContext;
  engine: Engine;
  model: { providerId: string; modelId: string };
  /** The tool of the OAuth server, as the model calls it. */
  whoami?: string;
  log?(): string;
  cleanup(): Promise<void>;
}
interface Case {
  name: string;
  id: EngineId;
  bin: string | undefined;
  /** `good`: a script in a folder with a space. */
  make(port: number, oauth: string, good: string): Promise<Made>;
}
const node = process.execPath;
/** What Claude Code itself wrote about its servers and sign-ins: printed when a test fails. */
const claudeLog = (home: string): string => {
  const dir = path.join(home, '.claude', 'debug');
  const files = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.txt')) : [];
  return files.map((f) => `--- ${f}\n${readFileSync(path.join(dir, f), 'utf8').split('\n').filter((l) => /oauth|keychain|secureStorage|browser|callback|credential/i.test(l)).slice(-60).map((l) => l.slice(0, 240)).join('\n')}`).join('\n');
};
const WRONG = ['-e', 'console.error("no API_KEY"); process.exit(3)'];
const claudeBin = await findBin('claude', 'CLAUDE_BIN');
const codexBin = await findBin('codex', 'CODEX_BIN');

function local(id: 'direct' | 'vscode-lm') {
  return async (port: number, url: string, good: string): Promise<Made> => {
    const ctx = makeContext({ settings: { approvals: 'auto', providers: [{ id: 'mockoai', name: 'Mock', type: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1` }] } });
    Object.assign(ctx, { cwd: () => ctx.dir });
    await ctx.secrets.set(secretKeyFor('mockoai'), 'k');
    const servers: Record<string, McpServerConfig> = { oauth: { url }, good: { command: node, args: [good] }, wrong: { command: node, args: WRONG }, missing: { command: 'no-such-program' } };
    const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => servers, writeEnabled: async (n, enabled) => void (servers[n] = { ...servers[n], enabled }), secrets: ctx.secrets });
    // Copilot's models come from the editor: here is only a name, and its servers do not need more.
    const model = { vendor: 'copilot', id: 'gpt-x', name: 'GPT X', family: 'gpt', maxInputTokens: 128000 };
    const lm = { lm: { selectChatModels: async () => [model], onDidChangeChatModels: () => ({ dispose() {} }) } } as never;
    const engine = id === 'direct' ? new DirectEngine(ctx, mcp) : new VscodeLmEngine(ctx, lm, mcp);
    return { ctx, engine, model: { providerId: 'mockoai', modelId: 'mock-small' }, whoami: id === 'direct' ? 'oauth__whoami' : undefined, cleanup: async () => (await engine.dispose(), await mcp.dispose(), ctx.cleanup()) };
  };
}
const opencode = (bin: string | undefined, v2: boolean) => async (port: number, url: string, good: string): Promise<Made> => {
  const made = (v2 ? makeOpencodeV2Project : makeOpencodeProject)(port);
  const file = path.join(made.dir, 'opencode.json');
  const config = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  const servers: Record<string, unknown> = { oauth: { type: 'remote', url }, good: { type: 'local', command: [node, good] }, wrong: { type: 'local', command: [node, ...WRONG] }, missing: { type: 'local', command: ['no-such-program'] } };
  if (v2) servers.slow = { type: 'local', command: [node, path.join(FIX, 'era-mcp.mjs'), '12000'] };
  config.mcp = v2 ? { servers } : servers;
  writeFileSync(file, `// kept\n${JSON.stringify(config, null, 2)}`);
  const ctx = makeContext({ cwd: made.dir, env: made.env, settings: { 'opencode.path': bin, approvals: 'auto' } });
  const engine = new OpencodeEngine(ctx);
  return { ctx, engine, model: { providerId: 'mock', modelId: 'mock-small' }, whoami: v2 ? undefined : 'oauth_whoami', cleanup: async () => (await engine.dispose(), await sleep(300), made.cleanup(), ctx.cleanup()) };
};
const CASES: Case[] = [
  {
    name: 'Claude Code',
    id: 'claude-code',
    bin: claudeBin,
    async make(port, url, good) {
      const ctx = makeContext({ settings: { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey', approvals: 'auto' } });
      const project = path.join(ctx.dir, 'project'), home = path.join(ctx.dir, 'home');
      for (const d of [project, home]) mkdirSync(d, { recursive: true });
      const env: NodeJS.ProcessEnv = { ...process.env };
      for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_)/.test(k)) delete env[k];
      Object.assign(ctx, { cwd: () => project, env: { ...env, HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_AUTOUPDATER: '1', DEBUG: '1' } });
      writeFileSync(path.join(home, '.claude.json'), JSON.stringify({ mcpServers: { oauth: { type: 'http', url }, good: { command: node, args: [good] }, wrong: { command: node, args: WRONG }, missing: { command: 'no-such-program', args: [] } } }));
      // The secret check on, as every user has it. With its wrapper around everything Claude Code starts, no server came up on Windows (v0.46.0 to v0.48.1).
      const known = new KnownSecrets({});
      const check = new OutputCheck({ log: ctx.log, storageDir: ctx.storageDir, distDir: path.resolve('dist'), execPath: node, key: () => 'k', enabled: () => true, whenUnchecked: () => 'ask', options: () => ({ extraPatterns: [], ignore: [], known: known.read([project]) }), ask: async () => 'stop' });
      ctx.outputs = check;
      const engine = new ClaudeCodeEngine(ctx);
      return { ctx, engine, model: { providerId: 'claude-code', modelId: 'sonnet' }, whoami: 'mcp__oauth__whoami', log: () => claudeLog(home), cleanup: async () => (await engine.dispose(), check.dispose(), await sleep(300), ctx.cleanup()) };
    },
  },
  { name: 'OpenCode 1', id: 'opencode', bin: await findBin('opencode', 'OPENCODE_BIN'), make: opencode(await findBin('opencode', 'OPENCODE_BIN'), false) },
  { name: 'OpenCode 2', id: 'opencode', bin: await findBin('opencode2', 'OPENCODE2_BIN'), make: opencode(await findBin('opencode2', 'OPENCODE2_BIN'), true) },
  {
    name: 'Codex',
    id: 'codex',
    bin: codexBin,
    async make(port, url, good) {
      const ctx = makeContext({ settings: { 'codex.path': codexBin, approvals: 'auto' } });
      const home = path.join(ctx.dir, 'codex-home'), project = path.join(ctx.dir, 'project');
      for (const d of [home, project]) mkdirSync(d, { recursive: true });
      const s = (name: string, command: string, args: string[]) => `[mcp_servers.${name}]\ncommand = ${JSON.stringify(command)}\nargs = ${JSON.stringify(args)}\n`;
      // The sign-in is kept in a file here: a test machine has no keyring.
      writeFileSync(path.join(home, 'config.toml'), `model = "mock-small"\nmodel_provider = "mock"\nmcp_oauth_credentials_store = "file"\n\n[model_providers.mock]\nname = "Mock"\nbase_url = "http://127.0.0.1:${port}/v1"\nenv_key = "MOCK_KEY"\nwire_api = "responses"\n\n[mcp_servers.oauth]\nurl = "${url}"\n${s('good', node, [good])}${s('wrong', node, WRONG)}${s('missing', 'no-such-program', [])}`);
      Object.assign(ctx, { cwd: () => project, env: { ...process.env, CODEX_HOME: home, MOCK_KEY: 'x' } });
      const engine = new CodexEngine(ctx);
      return { ctx, engine, model: { providerId: 'codex', modelId: 'mock-small' }, cleanup: async () => (await engine.dispose(), await sleep(300), ctx.cleanup()) };
    },
  },
  { name: 'Direct BYOK', id: 'direct', bin: 'built in', make: local('direct') },
  { name: 'Copilot', id: 'vscode-lm', bin: 'built in', make: local('vscode-lm') },
];

for (const c of CASES) {
  describe.skipIf(!c.bin)(`MCP servers that are not connected: ${c.name}`, () => {
    let mock: Mock;
    let oauth: Oauth;
    let m: Made;
    let host: FakeHost;
    let chat: ChatController;
    const row = (name: string): McpServerInfo | undefined => host.view!.mcp.find((x) => x.name === name);
    const act = (name: string, what: McpDo) => chat.handleMessage({ type: 'mcpDo', name, what });
    const until = (name: string, status: string, ms = 60_000) => host.until(() => row(name)?.status === status && !row(name)?.signingIn, ms, `${name} to be ${status}; it is ${JSON.stringify(row(name))}`);
    /** Press Sign in, and do in the browser what the user does there. */
    const signIn = async () => {
      const from = host.signIns.length;
      const done = act('oauth', 'signIn');
      let open = true;
      void done.finally(() => (open = false));
      // OpenCode 1 opens the browser itself where it can, and says so where it cannot.
      while (open && host.signIns.length === from) await sleep(50);
      if (host.signIns.length > from) {
        await host.until(() => row('oauth')?.signingIn?.url === host.signIns.at(-1), 5000, 'the address, to be copied');
        // Nobody is through a sign-in page at once; OpenCode 1 only starts to listen for the answer now.
        await sleep(500);
        const page = await fetch(host.signIns.at(-1)!);
        expect(page.status, (await page.text()).replace(/<style[^]*?<\/style>|<[^>]+>|\s+/g, ' ')).toBe(200);
      }
      await done;
    };

    afterEach((t) => {
      if (t.task.result?.state === 'fail') console.error(`The OAuth server was asked: ${oauth.calls.slice(-40).join(', ')}\n${m.log?.() ?? ''}`);
    });
    beforeAll(async () => {
      mock = createMockLlm() as Mock;
      oauth = createOauthMcp() as Oauth;
      const [port, url] = [await mock.listen(), await oauth.listen()];
      const spaced = makeContext();
      mkdirSync(path.join(spaced.dir, 'my servers (1)'));
      const good = path.join(spaced.dir, 'my servers (1)', 'mock-mcp.mjs');
      copyFileSync(path.join(FIX, 'mock-mcp.mjs'), good);
      m = await c.make(port, url, good);
      const clean = m.cleanup;
      m.cleanup = async () => (await clean(), spaced.cleanup());
      Object.assign(m.ctx.settings, { defaultEngine: c.id, 'sessions.autoName': false, suggestNext: false });
      host = new FakeHost(m.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[c.id, m.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await host.until((v) => !v.loading, 60_000, 'the engine');
    }, 180_000);
    afterAll(async () => {
      chat?.dispose();
      await m?.cleanup();
      await oauth?.close();
      await mock?.close();
    }, 60_000);

    it('opening the panel says how each server really is, and what to do about it', async () => {
      await chat.handleMessage({ type: 'mcpRefresh' });
      await until('oauth', 'needs_auth');
      await until('good', 'connected');
      await until('wrong', 'failed');
      await until('missing', 'failed');
      expect(mcpProblem(row('oauth')!)).toMatchObject({ action: 'signIn' });
      expect(mcpProblem(row('good')!)).toBeUndefined();
      expect(mcpProblem(row('wrong')!), row('wrong')!.error).toMatchObject({ text: 'It stopped while it was starting.', action: 'retry' });
      // On Windows Claude Code and OpenCode 1 start programs through cmd.exe and only say that the connection closed.
      const missing = mcpProblem(row('missing')!)!, vague = process.platform === 'win32' && /connection closed/i.test(row('missing')!.error ?? '') && ['Claude Code', 'OpenCode 1'].includes(c.name);
      if (vague) expect(missing.todo).toMatch(/its program may not be installed/);
      else expect(missing.text, row('missing')!.error).toMatch(/was not found on this computer/);
    }, 90_000);

    // Claude Code keeps a sign-in in the Mac's login keychain, and the temporary home folder of this test has none.
    const noKeychain = c.name === 'Claude Code' && process.platform === 'darwin';
    it.runIf(noKeychain)('says so when the CLI cannot keep the sign-in, and does not wait for ever', async () => {
      await signIn();
      expect(row('oauth')?.signingIn).toBeUndefined();
      expect(host.view!.notice?.text).toMatch(/^Could not sign in to oauth: Claude Code did not keep it\. It needs your login keychain/);
    }, 90_000);

    it.skipIf(noKeychain)('signs in, and again when the sign-in has ended', async () => {
      await signIn();
      await until('oauth', 'connected');
      // Ended on the server's side, with the refresh token: what users ran into.
      oauth.end();
      await act('oauth', 'retry');
      await until('oauth', 'needs_auth');
      await signIn();
      await until('oauth', 'connected');
      expect(host.view!.notice?.text).toBe('Signed in to oauth.');
      expect(oauth.registered, 'no client is registered without a sign-in').toBeLessThanOrEqual(4);
    }, 180_000);

    it.skipIf(c.name === 'Copilot' || c.name === 'OpenCode 2' || c.name === 'Codex' || noKeychain)('and its tool works in a chat', async () => {
      await chat.handleMessage({ type: 'setModel', model: m.model });
      const from = mock.log.length;
      await chat.handleMessage({ type: 'send', text: `go [[tool!:${m.whoami} {}]]` });
      await host.until((v) => v.activity === 'idle' && v.messages.some((x) => x.role === 'assistant' && x.completedAt), 60_000, 'the reply');
      expect(JSON.stringify(mock.log.slice(from).map((l) => l.body))).toContain('signed-in-user');
    }, 90_000);

    it('a sign-in that is cancelled leaves nothing waiting', async () => {
      oauth.end();
      await act('oauth', 'retry');
      await until('oauth', 'needs_auth');
      const from = host.signIns.length;
      const done = act('oauth', 'signIn');
      if (c.name !== 'OpenCode 1') await host.until(() => host.signIns.length > from, 30_000, 'the page');
      await act('oauth', 'cancel');
      await done;
      expect(row('oauth')?.signingIn).toBeUndefined();
      await until('oauth', 'needs_auth');
    }, 90_000);

    it.runIf(c.name === 'OpenCode 2')('Fix settles a server that starts slowly', async () => {
      // Up to 2.6.7 opencode gave such a server up. Since 2.7.0 it asks again by itself, which takes
      // twice as long but connects: then there is nothing to fix, and no Fix is offered.
      await host.until(() => ['failed', 'connected'].includes(row('slow')?.status ?? ''), 90_000, 'slow to be settled');
      if (row('slow')!.status === 'connected') {
        expect(row('slow')!.fix).toBeUndefined();
        return;
      }
      expect(row('slow')).toMatchObject({ fix: '"protocol": "2026-07-28"' });
      await act('slow', 'fix');
      const text = readFileSync(path.join(m.ctx.cwd()!, 'opencode.json'), 'utf8');
      expect(text).toMatch(/^\/\/ kept/);
      expect(text).toMatch(/"slow": \{[^}]*"protocol": "2026-07-28"/);
      await until('slow', 'connected', 90_000);
    }, 180_000);
  });
}
