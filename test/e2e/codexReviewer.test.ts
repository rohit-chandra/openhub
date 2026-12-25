import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { CodexEngine } from '../../src/engines/cli/codex';
import { CodexServer, type ServerSpec } from '../../src/engines/cli/codexServer';
import { findBin, makeContext } from '../helpers/context';

/**
 * Who decides when Codex wants a command to leave its sandbox. Codex 0.180 made that a model of
 * its own (`auto_review`) by default, but only with OpenAI's own service, so a run against the mock
 * model cannot show it. The real CLI says it when a conversation opens, before any model is asked:
 * this opens one with exactly the arguments the engine starts Codex with.
 */
const codexBin = await findBin('codex', 'CODEX_BIN');
const cleanups: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0).reverse()) await c();
});

interface Opened {
  approvalsReviewer?: string;
  sandbox?: { type?: string };
  modelProvider?: string;
}

/** On Windows, Codex turns `workspace-write` into read-only until its Windows sandbox is on. A new computer has it off. */
const WINDOWS = process.platform === 'win32' ? '[windows]\nsandbox = "unelevated"\n' : '';

async function open(configToml: string): Promise<Opened> {
  const ctx = makeContext();
  cleanups.push(() => ctx.cleanup());
  const project = path.join(ctx.dir, 'project');
  const home = path.join(ctx.dir, 'codex-home');
  mkdirSync(project, { recursive: true });
  mkdirSync(home, { recursive: true });
  writeFileSync(path.join(home, 'config.toml'), configToml + WINDOWS);
  const env: NodeJS.ProcessEnv = { ...process.env, CODEX_HOME: home };
  for (const k of Object.keys(env)) if (/^(OPENAI_|CODEX_(?!HOME))/.test(k)) delete env[k];
  Object.assign(ctx, { cwd: () => project, env });
  ctx.settings['codex.path'] = codexBin;
  const engine = new CodexEngine(ctx);
  cleanups.push(() => engine.dispose());
  expect((await engine.start()).state).toBe('ready');
  const inside = engine as unknown as { overrides(): Promise<string[]>; runEnv(): Promise<NodeJS.ProcessEnv>; serverSpec(config: string[], env: NodeJS.ProcessEnv): Promise<{ spec: ServerSpec }> };
  const { spec } = await inside.serverSpec(await inside.overrides(), await inside.runEnv());
  const server = new CodexServer(spec, { version: '0.0.0', log: () => undefined });
  cleanups.push(() => server.end());
  await server.ready;
  return server.request<Opened>('thread/start', { threadSource: 'user', cwd: project }, 30_000);
}

describe.skipIf(!codexBin)('who approves what leaves the sandbox of Codex (real CLI, OpenAI as the provider)', () => {
  it('is OpenHub, not a model of Codex', async () => {
    const opened = await open('');
    expect(opened.modelProvider).toBe('openai');
    expect(opened.sandbox?.type).toBe('workspaceWrite');
    expect(opened.approvalsReviewer).toBe('user');
  }, 120_000);

  it('stays what the user wrote in config.toml', async () => {
    expect((await open('approvals_reviewer = "auto_review"\n')).approvalsReviewer).toBe('auto_review');
  }, 120_000);

  it('is OpenHub when only a table of config.toml has a key of that name', async () => {
    const opened = await open('[profiles.other]\napprovals_reviewer = "auto_review"\n');
    expect(opened.sandbox?.type).toBe('workspaceWrite');
    expect(opened.approvalsReviewer).toBe('user');
  }, 120_000);
});
