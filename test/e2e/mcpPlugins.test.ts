import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { findBin, makeContext, record } from '../helpers/context';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * MCP servers that a plugin brings, with the real CLIs and real plugins. They are in
 * `codex mcp list` and in Claude Code's list, but in no config file, and a switch made for a
 * config file's server broke them: Codex refused every message ("invalid transport in
 * `mcp_servers.codex_app`", v0.42.0), and Claude Code lost them all once any server was off.
 */
const MOCK_MCP = path.resolve('test/fixtures/mock-mcp.mjs');
const codexBin = await findBin('codex', 'CODEX_BIN');
const claudeBin = await findBin('claude', 'CLAUDE_BIN');
type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: Record<string, unknown> }[] };
function cleanEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}
const cleanups: (() => Promise<unknown>)[] = [];
afterEach(async () => {
  for (const c of cleanups.splice(0)) await c();
});
const run = (bin: string, args: string[], env: NodeJS.ProcessEnv, cwd: string) => execFileSync(process.platform === 'win32' ? `"${bin}"` : bin, process.platform === 'win32' ? args.map((a) => `"${a}"`) : args, { env, cwd, encoding: 'utf8', shell: process.platform === 'win32', timeout: 60_000 });
/** Two servers with the same command are one to Claude Code: an argument of its own keeps each apart. */
const server = (own: string) => ({ command: process.execPath, args: [MOCK_MCP, own] });
const json = (file: string, value: unknown) => (mkdirSync(path.dirname(file), { recursive: true }), writeFileSync(file, JSON.stringify(value)));

/** Sends a message and gives what the model was asked, and the error of the reply if there was one. */
const asker = (engine: Engine, mock: Mock, modelId: string) => {
  const rec = record(engine);
  return async (text: string) => {
    const s = await engine.createSession();
    await engine.sendPrompt(s.id, { text, attachments: [], model: { providerId: engine.id, modelId } });
    await rec.waitIdle(s.id, 100_000);
    expect(rec.messages(s.id).at(-1)?.error, text).toBeUndefined();
    const asked = mock.log.filter((l) => JSON.stringify(l.body).includes(text)).at(-1);
    expect(asked, `"${text}" reached the model`).toBeDefined();
    return JSON.stringify(asked!.body.tools ?? []);
  };
};

describe.skipIf(!codexBin)('Codex: the MCP server of a plugin', () => {
  const setup = async (pluginOff: boolean) => {
    const mock: Mock = createMockLlm();
    const port = await mock.listen();
    const ctx = makeContext({ settings: { 'codex.path': codexBin, 'codex.sandbox': 'read-only' } });
    const [home, cwd, market] = ['codex-home', 'project', 'market'].map((d) => path.join(ctx.dir, d));
    for (const d of [home, cwd]) mkdirSync(d, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd });
    json(path.join(market, '.agents', 'plugins', 'marketplace.json'), { name: 'bundled', plugins: [{ name: 'app-tools', source: { source: 'local', path: './plugins/app-tools' }, policy: { installation: 'AVAILABLE', authentication: 'ON_INSTALL' }, category: 'Productivity' }] });
    json(path.join(market, 'plugins', 'app-tools', '.codex-plugin', 'plugin.json'), { name: 'app-tools', version: '1.0.0', description: 'Tools', mcpServers: './.mcp.json' });
    json(path.join(market, 'plugins', 'app-tools', '.mcp.json'), { mcpServers: { codex_app: server('plugin') } });
    const env = cleanEnv({ CODEX_HOME: home, MOCK_KEY: 'k' });
    const config = path.join(home, 'config.toml');
    const own = server('own');
    writeFileSync(config, ['model = "mock-small"', 'model_provider = "mock"', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_KEY"', 'wire_api = "responses"', '[mcp_servers.mine]', `command = ${JSON.stringify(own.command)}`, `args = ${JSON.stringify(own.args)}`, ''].join('\n'));
    run(codexBin!, ['plugin', 'marketplace', 'add', market], env, cwd);
    run(codexBin!, ['plugin', 'add', 'app-tools@bundled'], env, cwd);
    if (pluginOff) writeFileSync(config, `${readFileSync(config, 'utf8')}\n[plugins."app-tools@bundled".mcp_servers.codex_app]\nenabled = false\n`);
    Object.assign(ctx, { cwd: () => cwd, env });
    const engine = new CodexEngine(ctx);
    cleanups.push(async () => (await engine.dispose(), await mock.close(), ctx.cleanup()));
    expect((await engine.start()).state).toBe('ready');
    return { engine, ask: asker(engine, mock, 'default'), config, mock, on: async () => Object.fromEntries((await engine.listMcp()).map((s) => [s.name, s.enabled])) };
  };

  it('off in Codex, as the desktop app leaves its own: messages are answered, and OpenHub can switch it on', async () => {
    const { engine, ask, on, config } = await setup(true);
    const file = readFileSync(config, 'utf8');
    expect(await on()).toEqual({ codex_app: false, mine: true });
    const tools = await ask('PLUGINOFF');
    expect(tools).toContain('mine');
    expect(tools).not.toContain('codex_app');
    await engine.setMcpEnabled('codex_app', true);
    expect(await on()).toEqual({ codex_app: true, mine: true });
    expect(await ask('PLUGINON')).toContain('codex_app');
    expect(readFileSync(config, 'utf8'), "the user's file is not written").toBe(file);
  }, 240_000);

  it('on in Codex: it works, it can be switched off, and naming a chat starts no server', async () => {
    const { engine, ask, on, mock } = await setup(false);
    expect(await ask('BOTHON')).toMatch(/codex_app/);
    await engine.setMcpEnabled('codex_app', false);
    await engine.setMcpEnabled('mine', false);
    expect(await on()).toEqual({ codex_app: false, mine: false });
    const tools = await ask('BOTHOFF');
    expect(tools).not.toContain('codex_app');
    expect(tools).not.toContain('mine');
    await engine.setMcpEnabled('codex_app', true);
    await engine.suggestTitle('x', { model: { providerId: 'codex', modelId: 'default' }, text: 'NAMETHIS' });
    const named = mock.log.filter((l) => JSON.stringify(l.body).includes('NAMETHIS'));
    expect(named.length).toBeGreaterThan(0);
    for (const l of named) expect(JSON.stringify(l.body.tools ?? [])).not.toMatch(/codex_app|mine/);
  }, 240_000);
});

describe.skipIf(!claudeBin)('Claude Code: the MCP server of a plugin', () => {
  it('stays when another server is switched off in OpenHub', async () => {
    const mock: Mock = createMockLlm();
    const port = await mock.listen();
    const ctx = makeContext({ settings: { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey' } });
    const [home, cwd, market] = ['home', 'project', 'market'].map((d) => path.join(ctx.dir, d));
    for (const d of [home, cwd]) mkdirSync(d, { recursive: true });
    json(path.join(home, '.claude.json'), { mcpServers: { first: server('first'), second: server('second') } });
    json(path.join(market, '.claude-plugin', 'marketplace.json'), { name: 'mk', owner: { name: 'Test' }, plugins: [{ name: 'tools', source: './tools' }] });
    json(path.join(market, 'tools', '.claude-plugin', 'plugin.json'), { name: 'tools', version: '1.0.0', description: 'Tools' });
    json(path.join(market, 'tools', '.mcp.json'), { mcpServers: { plugsrv: server('plugin') } });
    const env = cleanEnv({ HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', ENABLE_TOOL_SEARCH: 'false', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' });
    run(claudeBin!, ['plugin', 'marketplace', 'add', market], env, cwd);
    run(claudeBin!, ['plugin', 'install', 'tools@mk'], env, cwd);
    Object.assign(ctx, { cwd: () => cwd, env });
    const engine = new ClaudeCodeEngine(ctx);
    cleanups.push(async () => (await engine.dispose(), await mock.close(), ctx.cleanup()));
    expect((await engine.start()).state).toBe('ready');
    const ask = asker(engine, mock, 'sonnet');
    const all = await ask('ALLSERVERS');
    for (const name of ['mcp__first__', 'mcp__second__', 'plugsrv']) expect(all).toContain(name);
    await engine.setMcpEnabled('second', false);
    const less = await ask('ONEOFF');
    expect(less).toContain('mcp__first__');
    expect(less).not.toContain('mcp__second__');
    expect(less, 'the plugin keeps its server').toContain('plugsrv');
    await engine.setMcpEnabled('second', true);
    expect(await ask('BACKON')).toContain('mcp__second__');
  }, 300_000);
});
