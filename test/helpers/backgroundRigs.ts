import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import * as net from 'node:net';
import * as path from 'node:path';
import type { Engine } from '../../src/core/engine';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { GrokEngine } from '../../src/engines/cli/grok';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import type { ModelRef } from '../../src/shared/types';
import { findBin, makeContext, sleep } from './context';
import type { TestContext } from './context';
import { makeOpencodeV2Project } from './opencodeProject';
import { trustForClaude } from './otherSide';

/** The engines whose commands can run on behind the chat, each with its real CLI on the mock model. */

function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|GROK_|XAI_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}

export type Mock = { listen(): Promise<number>; close(): Promise<void>; /** What its list of models offers. */ models: string[]; log: { path: string; body: Record<string, unknown> }[] };

const claudeBin = await findBin('claude', 'CLAUDE_BIN');
const codexBin = await findBin('codex', 'CODEX_BIN');
const grokBin = await findBin('grok', 'GROK_BIN');
const opencode2Bin = await findBin('opencode2', 'OPENCODE2_BIN');

export const freePort = () =>
  new Promise<number>((resolve) => {
    const s = net.createServer().listen(0, '127.0.0.1', () => {
      const { port } = s.address() as net.AddressInfo;
      s.close(() => resolve(port));
    });
  });
export const up = (port: number) => fetch(`http://127.0.0.1:${port}/`).then((r) => r.status === 200, () => false);
export async function until(what: () => boolean | Promise<boolean>, ms: number, label: string): Promise<void> {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (await what()) return;
    await sleep(100);
  }
  throw new Error(`Timed out waiting for ${label}`);
}

export interface Rig {
  engine: Engine;
  ctx: TestContext;
  model: ModelRef;
  /** The mock's marker for a shell command, as this CLI's tool takes it. */
  shell(command: string, options?: { background?: boolean; waitMs?: number }): string;
  close(): Promise<void>;
}

/** A project, a home of its own, and the real Grok CLI on the mock model (its API on this computer, with a made-up key). */
export async function setUpGrok(ctx: TestContext, port: number): Promise<{ project: string; home: string }> {
  const project = path.join(ctx.dir, 'project');
  const home = path.join(ctx.dir, 'grok-home');
  mkdirSync(project, { recursive: true });
  mkdirSync(home, { recursive: true });
  Object.assign(ctx, { cwd: () => project, env: cleanEnv({ GROK_HOME: home, GROK_XAI_API_BASE_URL: `http://127.0.0.1:${port}/v1`, NO_PROXY: '127.0.0.1,localhost', no_proxy: '127.0.0.1,localhost' }) });
  Object.assign(ctx.settings, { 'grok.path': grokBin, 'grok.auth': 'apiKey' });
  await ctx.secrets.set('opencodeHub.apiKey.grok', ['made', 'up'].join('-'));
  return { project, home };
}

export const RIGS: { name: string; bin: string | undefined; moves: boolean; make(mock: Mock, port: number): Promise<Rig> }[] = [
  {
    name: 'Claude Code',
    bin: claudeBin,
    moves: true,
    async make(_mock, port) {
      const ctx = makeContext({ settings: { 'claudeCode.permissionMode': 'bypassPermissions' } });
      const project = path.join(ctx.dir, 'project');
      const home = path.join(ctx.dir, 'home');
      mkdirSync(project, { recursive: true });
      mkdirSync(home, { recursive: true });
      const env = cleanEnv({ HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', IS_SANDBOX: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' });
      Object.assign(ctx, { cwd: () => project, env });
      Object.assign(ctx.settings, { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey' });
      // Before it runs for the first time: later its own writes to that file can undo this one.
      trustForClaude(ctx);
      const engine = new ClaudeCodeEngine(ctx);
      await engine.start();
      await ctx.secrets.set(engine.account!.secretKey, 'sk-mock');
      return { engine, ctx, model: { providerId: 'claude-code', modelId: 'claude-opus-5-5' }, shell: (command, o) => `[[tool!:Bash ${JSON.stringify({ command, timeout: 120_000, ...(o?.background ? { run_in_background: true } : {}) })}]]`, close: async () => (await engine.dispose(), ctx.cleanup()) };
    },
  },
  {
    name: 'OpenCode 2',
    bin: opencode2Bin,
    moves: true,
    async make(_mock, port) {
      const project = makeOpencodeV2Project(port);
      const ctx = makeContext({ cwd: project.dir, env: project.env, settings: { 'opencode.path': opencode2Bin, approvals: 'auto' } });
      const engine = new OpencodeEngine(ctx);
      await engine.start();
      // The chat answers approvals; here every one is allowed at once, unless a test asks for them.
      engine.onEvent((e) => e.type === 'permission.asked' && ctx.settings.approvals !== 'ask' && void engine.replyPermission(e.request.sessionId, e.request.id, 'once').catch(() => undefined));
      return { engine, ctx, model: { providerId: 'mock', modelId: 'mock-small' }, shell: (command) => `[[tool:shell ${JSON.stringify({ command })}]]`, close: async () => (await engine.dispose(), await sleep(300), project.cleanup(), ctx.cleanup()) };
    },
  },
  {
    name: 'Codex',
    bin: codexBin,
    moves: false,
    async make(_mock, port) {
      const ctx = makeContext({ settings: { 'codex.sandbox': 'danger-full-access' } });
      const project = path.join(ctx.dir, 'project');
      const home = path.join(ctx.dir, 'codex-home');
      mkdirSync(project, { recursive: true });
      mkdirSync(home, { recursive: true });
      writeFileSync(path.join(home, 'config.toml'), ['model = "mock-small"', 'model_provider = "mock"', '', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_KEY"', 'wire_api = "responses"', ''].join('\n'));
      Object.assign(ctx, { cwd: () => project, env: cleanEnv({ CODEX_HOME: home, MOCK_KEY: 'sk-mock' }) });
      Object.assign(ctx.settings, { 'codex.path': codexBin, 'codex.auth': 'apiKey' });
      const engine = new CodexEngine(ctx);
      await engine.start();
      await ctx.secrets.set(engine.account!.secretKey, 'sk-mock');
      return { engine, ctx, model: { providerId: 'codex', modelId: 'default' }, shell: (command, o) => `[[tool!:exec_command ${JSON.stringify({ cmd: command, yield_time_ms: o?.waitMs ?? (o?.background ? 1000 : 30_000) })}]]`, close: async () => (await engine.dispose(), ctx.cleanup()) };
    },
  },
  {
    name: 'Grok',
    bin: grokBin,
    moves: true,
    async make(_mock, port) {
      const ctx = makeContext({ settings: { approvals: 'auto' } });
      await setUpGrok(ctx, port);
      const engine = new GrokEngine(ctx);
      await engine.start();
      return { engine, ctx, model: { providerId: 'grok', modelId: 'mock-small' }, shell: (command, o) => `[[tool!:run_terminal_command ${JSON.stringify({ command, description: 'run it', block_until_ms: o?.waitMs ?? (o?.background ? 0 : 120_000) })}]]`, close: async () => (await engine.dispose(), ctx.cleanup()) };
    },
  },
];

/** Node scripts for the commands, so the same tests run on every system. Returns `node …/file.js args`. */
export function makeScripts(dir: string): (file: 'serve.js' | 'wait.js', ...args: (string | number)[]) => string {
  const scripts = mkdtempSync(path.join(dir, 'scripts-'));
  writeFileSync(path.join(scripts, 'serve.js'), "const p=+process.argv[2];require('http').createServer((q,s)=>s.end('ok')).listen(p,'127.0.0.1',()=>console.log('Listening on http://127.0.0.1:'+p));");
  writeFileSync(path.join(scripts, 'wait.js'), "const [s,c]=process.argv.slice(2).map(Number);console.log('started');setTimeout(()=>{console.log('all done');process.exit(c||0)},s*1000);");
  return (file, ...args) => ['node', path.join(scripts, file).replace(/\\/g, '/'), ...args].join(' ');
}
