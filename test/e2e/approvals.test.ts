import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import type { Engine } from '../../src/core/engine';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { askLabel, askText } from '../../src/shared/ask';
import type { ChatMessage, EngineId, PermissionRequest, ToolPart } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeOpencodeProject, makeOpencodeV2Project } from '../helpers/opencodeProject';
// @ts-expect-error plain JS fixture
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Approvals with the real CLIs, through the chat: Codex asks before a step leaves its sandbox, its own
 * reviewer decides in Auto mode, and an edit that waits can be looked at first, with every engine that asks.
 */
type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: { input?: unknown } }[]; reviews: { reply: unknown; requests: { text: string }[] } };
const codexBin = await findBin('codex', 'CODEX_BIN');
const claudeBin = await findBin('claude', 'CLAUDE_BIN');
const opencodeBin = await findBin('opencode', 'OPENCODE_BIN');
const opencode2Bin = process.env.OPENCODE2_BIN ? await findBin('opencode2', 'OPENCODE2_BIN') : undefined;
const MOCK_MCP = path.resolve('test/fixtures/mock-mcp.mjs');

async function until<T>(what: string, check: () => T | undefined | false, timeoutMs = 60_000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = check();
    if (v) return v;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(25);
  }
}

function cliEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|OPENHUB_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}

/** On Windows, Codex turns `workspace-write` into read-only until its Windows sandbox is on. */
const WINDOWS = process.platform === 'win32' ? ['[windows]', 'sandbox = "unelevated"', ''] : [];

class Chat {
  constructor(readonly host: FakeHost, readonly controller: ChatController, readonly ctx: TestContext, private readonly engine: Engine, private readonly more: () => Promise<void> | void) {}

  static async open(ctx: TestContext, id: EngineId, engine: Engine, more: () => Promise<void> | void): Promise<Chat> {
    const host = new FakeHost(ctx);
    host.state.update('engine', id);
    const controller = new ChatController(new Map([[id, engine]]), new UsageLedger(new MemoryStore()), host);
    await controller.handleMessage({ type: 'ready' });
    await controller.activate();
    await until(`${id} ready`, () => host.view?.engines.find((e) => e.engine === id)?.state === 'ready', 90_000);
    return new Chat(host, controller, ctx, engine, more);
  }
  async close(): Promise<void> {
    this.controller.dispose();
    await this.engine.dispose();
    await this.more();
    this.ctx.cleanup();
  }
  get view() {
    return this.host.view!;
  }
  private sent = 0;
  private users(): number {
    return this.view.messages.filter((m) => m.role === 'user').length;
  }
  async send(text: string): Promise<void> {
    await this.starts(() => this.controller.handleMessage({ type: 'send', text }));
  }
  /** Something that sends a message: `idle` then waits for the reply to it, not for an earlier one. */
  async starts(act: () => Promise<void>): Promise<void> {
    await until('a quiet chat', () => this.view.activity === 'idle' && !this.view.scheduled.length);
    this.sent = this.view.sessionId ? this.users() : 0;
    await act();
  }
  /** The approval that waits now. */
  asked(): Promise<PermissionRequest> {
    return until('an approval', () => this.view.permissions[0], 90_000).catch((e) => {
      console.log(JSON.stringify(this.view.messages.at(-1)), this.view.notice, this.ctx.logs.slice(-15));
      throw e;
    });
  }
  answer(p: PermissionRequest, reply: 'once' | 'always' | 'reject'): Promise<void> {
    return this.controller.handleMessage({ type: 'permissionReply', requestId: p.id, reply });
  }
  line(p: PermissionRequest): string {
    return askLabel(askText(p, this.view.folder, this.view.mcp.map((m) => m.name)));
  }
  async idle(): Promise<ChatMessage> {
    await until('the end of the reply', () => this.view.activity === 'idle' && this.users() > this.sent && this.view.messages.at(-1)?.role === 'assistant' && this.view.messages.at(-1)?.completedAt, 90_000);
    return this.view.messages.at(-1)!;
  }
  steps(): ToolPart[] {
    return this.view.messages.flatMap((m) => m.parts).filter((p): p is ToolPart => p.type === 'tool');
  }
}

describe.skipIf(!codexBin)('Codex asks in the chat before it leaves its sandbox (real CLI)', () => {
  let mock: Mock;
  let chat: Chat;
  let project: string;
  let home: string;
  let config: string;
  /** A folder the sandbox does not let Codex write to: not in the project, nor in the system's temporary folder, which it may use. */
  let beyond: string;
  let count = 0;

  /** A command that writes a file, asking to leave the sandbox for it (`outside`), as the model writes it. */
  const run = (cmd: string, reason = 'Do you want to write outside the project?') => `[[tool:exec_command ${JSON.stringify({ cmd, sandbox_permissions: 'require_escalated', justification: reason, yield_time_ms: 20_000 })}]]`;
  const write = (file: string) => `node write.cjs ${path.basename(file)}`;
  const target = () => path.join(beyond, `made-${++count}.txt`);
  const patch = (body: string) => `[[tool:exec_command ${JSON.stringify({ cmd: `apply_patch <<'EOF'\n*** Begin Patch\n${body}\n*** End Patch\nEOF` })}]]`;
  const inputs = () => JSON.stringify(mock.log.filter((l) => l.path === '/responses').map((l) => l.body.input));

  beforeAll(async () => {
    mock = createMockLlm() as Mock;
    const port = await mock.listen();
    const ctx = makeContext({ safety: true });
    project = path.join(ctx.dir, 'project');
    home = path.join(ctx.dir, 'codex-home');
    mkdirSync(project, { recursive: true });
    mkdirSync(home, { recursive: true });
    mkdirSync(path.resolve('test-results'), { recursive: true });
    beyond = mkdtempSync(path.resolve('test-results', 'beyond-'));
    writeFileSync(path.join(project, 'write.cjs'), `require('fs').writeFileSync(require('path').join(${JSON.stringify(beyond)}, process.argv[2]), 'written');\n`);
    config = ['model = "mock-small"', 'model_provider = "mock"', '', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_API_KEY"', 'wire_api = "responses"', '', '[mcp_servers.mocky]', `command = ${JSON.stringify(process.execPath)}`, `args = [${JSON.stringify(MOCK_MCP)}]`, '', ...WINDOWS].join('\n');
    writeFileSync(path.join(home, 'config.toml'), config);
    Object.assign(ctx, { cwd: () => project, env: cliEnv({ CODEX_HOME: home, MOCK_API_KEY: 'sk-mock', OPENAI_API_KEY: 'sk-openai-mock' }) });
    Object.assign(ctx.settings, { 'codex.path': codexBin, 'codex.auth': 'apiKey' });
    // The secret check wraps every command in a filter of its own: what is asked, and what is remembered, is the agent's command.
    const check = new OutputCheck({ log: ctx.log, storageDir: ctx.storageDir, distDir: path.resolve(__dirname, '../../dist'), execPath: process.execPath, key: () => 'k', enabled: () => true, whenUnchecked: () => 'continue', options: () => ({ extraPatterns: [], ignore: [] }), ask: async () => 'continue' });
    ctx.outputs = check;
    chat = await Chat.open(ctx, 'codex', new CodexEngine(ctx), async () => (check.dispose(), await mock.close()));
  }, 120_000);
  afterEach(async () => {
    if (chat.view.activity !== 'idle') await chat.controller.handleMessage({ type: 'abort' });
    await until('idle', () => chat.view.activity === 'idle');
    mock.reviews.reply = undefined;
    writeFileSync(path.join(home, 'config.toml'), config);
    await chat.controller.setApprovals('ask');
    await chat.controller.handleMessage({ type: 'newSession' });
  });
  afterAll(async () => {
    await chat?.close();
    if (beyond) rmSync(beyond, { recursive: true, force: true });
  });

  it('a command waits for the answer, with the reason; Allow once runs it outside, once', async () => {
    const file = target();
    await chat.send(`write it ${run(write(file))}`);
    const p = await chat.asked();
    expect(chat.line(p)).toBe(`Run ${write(file)}`);
    expect(p.outside).toEqual({ reason: 'Do you want to write outside the project?' });
    expect(p.danger).toBeUndefined();
    // It shows wherever a session that waits shows.
    expect(chat.view.attention).toMatchObject([{ kind: 'needs', event: 'approval', sessionId: chat.view.sessionId, text: `Wants to run ${write(file)}` }]);
    expect(chat.view.attention[0].quick).toBeUndefined();
    await sleep(300);
    expect(existsSync(file)).toBe(false);
    await chat.answer(p, 'once');
    const reply = await chat.idle();
    expect(readFileSync(file, 'utf8')).toBe('written');
    expect(reply.reviews).toBeUndefined();
    expect(chat.steps().at(-1)).toMatchObject({ status: 'completed' });
    // The same command again: asked again.
    await chat.send(`once more ${run(write(file))}`);
    const again = await chat.asked();
    expect(again.id).not.toBe(p.id);
    await chat.answer(again, 'reject');
    await chat.idle();
  }, 180_000);

  it('Deny keeps it from running, and the agent goes on and hears it', async () => {
    const file = target();
    await chat.send(`write it ${run(write(file))}`);
    await chat.answer(await chat.asked(), 'reject');
    const reply = await chat.idle();
    expect(existsSync(file)).toBe(false);
    expect(reply.error).toBeUndefined();
    expect(JSON.stringify(reply.parts)).toMatch(/TOOL_RESULT: .*rejected by user/);
    expect(chat.steps().at(-1)).toMatchObject({ status: 'error', error: 'Declined: the command did not run.' });
  }, 120_000);

  it('Always holds for that command in later messages, and for no other', async () => {
    const [file, other] = [target(), target()];
    await chat.send(`write it ${run(write(file))}`);
    await chat.answer(await chat.asked(), 'always');
    await chat.idle();
    rmSync(file);
    // Codex forgets it when the conversation is closed after a reply: OpenHub does not.
    await chat.send(`again ${run(write(file))}`);
    await chat.idle();
    expect(existsSync(file)).toBe(true);
    await chat.send(`another ${run(write(other))}`);
    await chat.answer(await chat.asked(), 'reject');
    await chat.idle();
    expect(existsSync(other)).toBe(false);
  }, 180_000);

  it('Stop while it waits takes the approval away and runs nothing', async () => {
    const file = target();
    await chat.send(`write it ${run(write(file))}`);
    await chat.asked();
    await chat.controller.handleMessage({ type: 'abort' });
    await until('the approval to go', () => chat.view.permissions.length === 0);
    await until('idle', () => chat.view.activity === 'idle');
    expect(existsSync(file)).toBe(false);
  }, 120_000);

  it('a dangerous command that wants out is asked about in red, not stopped; Always does nothing', async () => {
    const folder = path.join(beyond, 'keep');
    mkdirSync(folder, { recursive: true });
    await chat.send(`clean up ${run(`rm -rf ${folder.replace(/\\/g, '/')}`)}`);
    const p = await chat.asked();
    expect(p.danger).toMatchObject({ rule: 'delete outside the project' });
    expect(p.outside).toBeDefined();
    await chat.answer(p, 'always');
    await sleep(500);
    expect(chat.view.permissions).toHaveLength(1);
    expect(chat.view.guard.stops).toEqual([]);
    await chat.answer(p, 'reject');
    const reply = await chat.idle();
    expect(reply.error).toBeUndefined();
    expect(existsSync(folder)).toBe(true);
  }, 120_000);

  it.skipIf(process.platform === 'win32')('an edit outside the project shows its files and its change; a protected file is refused before anyone is asked', async () => {
    const file = target();
    writeFileSync(file, 'one\ntwo\nthree\n');
    await chat.send(`edit ${patch(`*** Update File: ${file}\n@@\n one\n-two\n+2\n three`)}`);
    const p = await chat.asked();
    expect(chat.line(p)).toBe(`Edit ${file}`);
    await chat.controller.handleMessage({ type: 'permissionChange', requestId: p.id });
    expect(chat.host.diffs.at(-1)).toMatchObject({ left: { content: 'one\ntwo\nthree\n' }, right: { content: 'one\n2\nthree\n' } });
    expect(readFileSync(file, 'utf8')).toContain('two');
    await chat.answer(p, 'once');
    await chat.idle();
    expect(readFileSync(file, 'utf8')).toBe('one\n2\nthree\n');
    const secret = path.join(beyond, '.env');
    await chat.send(`edit ${patch(`*** Add File: ${secret}\n+LEVEL=info`)}`);
    await chat.idle();
    expect(existsSync(secret)).toBe(false);
    expect(chat.ctx.logs.some((l) => l.includes(`Blocked: edit ${secret}`))).toBe(true);
  }, 180_000);

  it('a tool of an MCP server is asked about, and runs when it is allowed', async () => {
    await chat.send('echo [[tool:mcp__mocky.echo {"text":"through the approval"}]]');
    const p = await chat.asked();
    expect(chat.line(p)).toBe('Use Mocky: echo');
    expect(JSON.parse(p.detail!)).toEqual({ text: 'through the approval' });
    expect(p.outside).toBeUndefined();
    await chat.answer(p, 'always');
    await chat.idle();
    expect(chat.steps().at(-1)).toMatchObject({ status: 'completed', output: 'echo:through the approval' });
    await chat.send('echo [[tool:mcp__mocky.echo {"text":"again"}]]');
    await chat.idle();
    expect(chat.steps().at(-1)).toMatchObject({ status: 'completed', output: 'echo:again' });
  }, 150_000);

  it('what an agent of Codex wants is asked in the chat that started it', async () => {
    const file = target();
    // The reply goes on, slowly, while its agent asks.
    await chat.send(`[[slow]] [[tool:multi_agent_v1.spawn_agent ${JSON.stringify({ message: `write it ${run(write(file))}` })}]]`);
    const p = await chat.asked();
    expect(p.sessionId).toBe(chat.view.sessionId);
    expect(chat.line(p)).toBe(`Run ${write(file)}`);
    expect(p.outside).toBeDefined();
    await chat.answer(p, 'once');
    await until('the file of the agent', () => existsSync(file), 20_000);
    await chat.idle();
  }, 120_000);

  it("in Ask mode the user decides, also with a reviewer in the user's own config.toml", async () => {
    writeFileSync(path.join(home, 'config.toml'), `approvals_reviewer = "auto_review"\n${config}`);
    const file = target();
    const before = mock.reviews.requests.length;
    await chat.send(`write it ${run(write(file))}`);
    const p = await chat.asked();
    // Switching to Auto does not answer for the user what leaves the sandbox.
    await chat.controller.setApprovals('auto');
    await sleep(300);
    expect(chat.view.permissions.map((x) => x.id)).toEqual([p.id]);
    expect(existsSync(file)).toBe(false);
    await chat.answer(p, 'reject');
    await chat.idle();
    expect(mock.reviews.requests.length).toBe(before);
  }, 120_000);

  it("in Auto mode Codex's reviewer decides, and the reply keeps what it let through", async () => {
    await chat.controller.setApprovals('auto');
    const file = target();
    await chat.send(`write it ${run(write(file))}`);
    const reply = await chat.idle();
    expect(existsSync(file)).toBe(true);
    expect(mock.reviews.requests.length).toBeGreaterThan(0);
    expect(reply.reviews).toMatchObject([{ text: write(file), command: true, allowed: true, why: 'The user asked for it.' }]);
    expect(chat.ctx.logs.some((l) => l.includes('Auto-approved'))).toBe(false);
  }, 120_000);

  it('what the reviewer refused can be allowed once: Codex is told, and it runs with the next message', async () => {
    await chat.controller.setApprovals('auto');
    const file = target();
    mock.reviews.reply = { outcome: 'deny', rationale: 'It writes where the user did not say.' };
    await chat.send(`write it ${run(write(file))}`);
    const reply = await chat.idle();
    expect(existsSync(file)).toBe(false);
    expect(reply.reviews).toMatchObject([{ text: write(file), allowed: false, why: 'It writes where the user did not say.' }]);
    // The refusal is kept with the conversation.
    expect((await chat.controller['engines'].get('codex')!.getMessages(chat.view.sessionId!)).at(-1)!.reviews).toEqual(reply.reviews);
    mock.reviews.reply = undefined;
    await chat.starts(() => chat.controller.handleMessage({ type: 'reviewAllow', reviewId: reply.reviews![0].id }));
    const next = await chat.idle();
    expect(next.id).not.toBe(reply.id);
    expect(chat.view.messages.find((m) => m.id === reply.id)!.reviews![0].allowedOnce).toBe(true);
    const mine = chat.view.messages.filter((m) => m.role === 'user').at(-1)!.parts[0] as { text: string };
    expect(mine.text).toContain('I allowed it once');
    expect(mine.text).toContain(write(file));
    // Codex's own note about it reached the agent, and so the reviewer when it is asked again.
    expect(inputs()).toContain('The user has manually approved a specific action');
    await chat.send(`go on ${run(write(file))}`);
    await chat.idle();
    expect(existsSync(file)).toBe(true);
    // A second click, or an old one, sends nothing.
    const messages = chat.view.messages.length;
    await chat.controller.handleMessage({ type: 'reviewAllow', reviewId: reply.reviews![0].id });
    expect(chat.view.messages.length).toBe(messages);
  }, 240_000);

  it('the command guard comes before the reviewer: a dangerous command is stopped in Auto mode', async () => {
    await chat.controller.setApprovals('auto');
    const folder = path.join(beyond, 'keep-too');
    mkdirSync(folder, { recursive: true });
    // The reviewer would say yes, after the time it takes a model to think.
    const command = `sleep 2; rm -rf ${folder.replace(/\\/g, '/')}`;
    await chat.send(`clean up ${run(command)}`);
    const stop = await until('the stop', () => chat.view.guard.stops.at(-1), 60_000);
    expect(stop.command).toContain('rm -rf');
    await until('idle', () => chat.view.activity === 'idle');
    await sleep(2500);
    expect(existsSync(folder)).toBe(true);
  }, 120_000);

  it('a reviewer of "user" in config.toml holds in Auto mode too', async () => {
    writeFileSync(path.join(home, 'config.toml'), `approvals_reviewer = "user"\n${config}`);
    await chat.controller.setApprovals('auto');
    const file = target();
    await chat.send(`write it ${run(write(file))}`);
    const p = await chat.asked();
    expect(existsSync(file)).toBe(false);
    await chat.answer(p, 'once');
    await chat.idle();
    expect(existsSync(file)).toBe(true);
  }, 120_000);

  it('switching to Ask while a reply runs holds for its next step', async () => {
    await chat.controller.setApprovals('auto');
    const file = target();
    // Outside the sandbox, let through by the reviewer: Codex's Windows sandbox runs nothing for a project in the temporary folder.
    await chat.send(run('sleep 4'));
    await until('the command to run', () => chat.steps().at(-1)?.status === 'running' && chat.view.messages.at(-1)?.reviews?.some((r) => r.allowed)).catch((e) => {
      console.log(JSON.stringify(chat.view.messages.at(-1)), chat.view.notice, chat.ctx.logs.slice(-15));
      throw e;
    });
    const reviews = mock.reviews.requests.length;
    await chat.controller.setApprovals('ask');
    await chat.controller.handleMessage({ type: 'steer', text: `then ${run(write(file))}` });
    const p = await chat.asked();
    expect(p.outside).toBeDefined();
    expect(existsSync(file)).toBe(false);
    expect(mock.reviews.requests.length).toBe(reviews);
    await chat.answer(p, 'reject');
    await chat.idle();
  }, 150_000);
});

/**
 * The engines that ask before an edit: what they send is enough to show the difference before it is made. The project goes by its real name: the temporary folder has a second one on a Mac (`/var`) and on
 * Windows (`RUNNER~1`), and under that one the engines take the file for one outside the project.
 */
const EDITORS: [string, EngineId, boolean, () => Promise<{ ctx: TestContext; engine: Engine; edit: string; project: string; done(): Promise<void> }>][] = [
  [
    'Claude Code', 'claude-code', !!claudeBin,
    async () => {
      const mock = createMockLlm() as Mock;
      const port = await mock.listen();
      const ctx = makeContext({ safety: true });
      const claudeHome = path.join(ctx.dir, 'claude-home');
      mkdirSync(path.join(ctx.dir, 'project'), { recursive: true });
      const project = realpathSync.native(path.join(ctx.dir, 'project'));
      mkdirSync(claudeHome, { recursive: true });
      Object.assign(ctx, { cwd: () => project, env: cliEnv({ CLAUDE_CONFIG_DIR: claudeHome, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-ant-mock', IS_SANDBOX: '1' }) });
      Object.assign(ctx.settings, { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey', 'claudeCode.permissionMode': 'default' });
      const file = path.join(project, 'notes.txt');
      return { ctx, project, engine: new ClaudeCodeEngine(ctx), edit: `[[tool:Write ${JSON.stringify({ file_path: file, content: 'one\n2\nthree\n' })}]]`, done: () => mock.close() };
    },
  ],
  ...([['opencode 1', opencodeBin, makeOpencodeProject], ['OpenCode 2', opencode2Bin, makeOpencodeV2Project]] as const).map(([name, bin, make]): (typeof EDITORS)[number] => [
    name, 'opencode', !!bin,
    async () => {
      const mock = createMockLlm() as Mock;
      const project = make(await mock.listen());
      const made = { ...project, dir: realpathSync.native(project.dir) };
      const settings = path.join(made.dir, 'opencode.json');
      const own = JSON.parse(readFileSync(settings, 'utf8')) as { permission?: object; permissions?: object[] };
      writeFileSync(settings, JSON.stringify(name === 'OpenCode 2' ? { ...own, permissions: [...own.permissions!, { action: 'edit', resource: '*', effect: 'ask' }] } : { ...own, permission: { ...own.permission, edit: { '*': 'ask' }, mockmcp_echo: 'ask' } }));
      const ctx = makeContext({ cwd: made.dir, env: made.env, settings: { 'opencode.path': bin }, safety: true });
      const file = path.join(made.dir, 'notes.txt');
      const edit = name === 'OpenCode 2' ? `[[tool:edit ${JSON.stringify({ path: file, oldString: 'two', newString: '2' })}]]` : `[[tool:write ${JSON.stringify({ filePath: file, content: 'one\n2\nthree\n' })}]]`;
      return { ctx, project: made.dir, engine: new OpencodeEngine(ctx), edit, done: async () => (await mock.close(), made.cleanup()) };
    },
  ]),
];
for (const [name, id, there, make] of EDITORS)
  describe.skipIf(!there)(`an edit that waits, with ${name} (real CLI)`, () => {
    it('says which file, and Change shows the difference before it is made', async () => {
      const rig = await make();
      writeFileSync(path.join(rig.project, 'notes.txt'), 'one\ntwo\nthree\n');
      const chat = await Chat.open(rig.ctx, id, rig.engine, rig.done);
      try {
        if (id === 'claude-code') {
          // Claude Code writes only over a file it has read.
          await chat.send(`[[tool:Read ${JSON.stringify({ file_path: path.join(rig.project, 'notes.txt') })}]]`);
          await chat.idle();
        }
        await chat.send(`edit it ${rig.edit}`);
        const p = await chat.asked();
        expect(chat.line(p)).toMatch(/^(Edit|Write) notes\.txt$/);
        await chat.controller.handleMessage({ type: 'permissionChange', requestId: p.id });
        const diff = chat.host.diffs.at(-1)!;
        expect(diff).toMatchObject({ left: { content: 'one\ntwo\nthree\n' }, right: { content: 'one\n2\nthree\n' } });
        expect(readFileSync(path.join(rig.project, 'notes.txt'), 'utf8')).toBe('one\ntwo\nthree\n');
        await chat.answer(p, 'once');
        await chat.idle();
        expect(readFileSync(path.join(rig.project, 'notes.txt'), 'utf8')).toBe('one\n2\nthree\n');
        if (name === 'opencode 1') {
          // opencode names a server's tool in one word, and does not say what is sent: the step does.
          await until('the MCP servers', () => chat.view.mcp.some((m) => m.name === 'mockmcp'));
          await chat.send('echo [[tool:mockmcp_echo {"text":"hi"}]]');
          const tool = await chat.asked();
          expect(chat.line(tool)).toBe('Use Mockmcp: echo');
          await until('what is sent', () => JSON.stringify(chat.steps().find((s) => s.callId === tool.callId)?.input) === '{"text":"hi"}', 10_000).catch(() => expect(chat.steps()).toEqual('a step with what is sent'));
          await chat.answer(tool, 'once');
          await chat.idle();
        }
      } finally {
        await chat.close();
      }
    }, 180_000);
  });
