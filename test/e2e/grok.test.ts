import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { OutputCheck } from '../../src/core/outputCheck';
import { GrokEngine } from '../../src/engines/cli/grok';
import type { ChatMessage, EngineEvent, PermissionRequest, ToolPart } from '../../src/shared/types';
import { setUpGrok, until } from '../helpers/backgroundRigs';
import type { Mock } from '../helpers/backgroundRigs';
import { findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

const bin = await findBin('grok', 'GROK_BIN');
const call = (tool: string, args: unknown) => `[[tool!:${tool} ${JSON.stringify(args)}]]`;
const MODEL = { providerId: 'grok', modelId: 'mock-small' };

describe.skipIf(!bin)('Grok (real CLI + mock model)', () => {
  let mock: Mock;
  let port: number;
  const open: { engine: GrokEngine; ctx: TestContext }[] = [];
  beforeAll(async () => {
    mock = createMockLlm();
    port = await mock.listen();
  });
  afterAll(() => mock.close());
  afterEach(async () => {
    for (const { engine, ctx } of open.splice(0)) {
      await engine.dispose();
      ctx.cleanup();
    }
  });

  async function start(settings: Record<string, unknown> = {}, same?: TestContext, linked = false) {
    const ctx = same ?? makeContext({ settings: { approvals: 'auto', ...settings } });
    const { project, home } = same ? { project: ctx.cwd()!, home: ctx.env!.GROK_HOME! } : await setUpGrok(ctx, port);
    if (linked) {
      symlinkSync(project, `${project}-link`);
      Object.assign(ctx, { cwd: () => `${project}-link` });
    }
    const engine = new GrokEngine(ctx);
    const events: EngineEvent[] = [];
    engine.onEvent((e) => events.push(e));
    expect((await engine.start()).state).toBe('ready');
    if (!same) open.push({ engine, ctx });
    const idle = (sid: string, n: number) => until(() => events.filter((e) => e.type === 'session.status' && e.sessionId === sid && e.activity === 'idle').length >= n, 60_000, 'the reply');
    const sent = new Map<string, number>();
    const begin = async (sid: string, text: string, extra = {}) => {
      sent.set(sid, (sent.get(sid) ?? 0) + 1);
      await engine.sendPrompt(sid, { text, attachments: [], model: MODEL, ...extra });
    };
    const done = (sid: string) => idle(sid, sent.get(sid)!);
    const say = async (sid: string, text: string, extra = {}) => {
      await begin(sid, text, extra);
      await done(sid);
      return (await engine.getMessages(sid)).at(-1)!;
    };
    return { engine, ctx, events, project, home, begin, done, say, file: (n: string) => path.join(project, n) };
  }
  const textOf = (m: ChatMessage) => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
  /** What the model was sent with a message, as opposed to Grok's own request for a title. */
  const asked = (text: string) => mock.log.map((l) => JSON.stringify(l.body)).filter((b) => b.includes(text) && b.includes('run_terminal_command')).at(-1) ?? '';
  const tools = (m: ChatMessage) => m.parts.filter((p): p is ToolPart => p.type === 'tool');
  const asks = (events: EngineEvent[]) => events.filter((e) => e.type === 'permission.asked').map((e) => (e as { request: PermissionRequest }).request);

  it('streams a reply, counts its tokens and goes on with the conversation', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    const first = await t.say(s.id, 'hello grok [[think]]');
    expect(first.error).toBeUndefined();
    expect(textOf(first)).toContain('hello grok');
    expect(first.parts.some((p) => p.type === 'reasoning')).toBe(true);
    expect(t.events.filter((e) => e.type === 'part.delta').length).toBeGreaterThan(2);
    // The mock reports 120 in, of which 20 from the cache, and 30 out.
    expect(first.usage).toMatchObject({ input: 100, cacheRead: 20, output: 30 });
    await t.say(s.id, 'and again');
    expect(asked('and again')).toContain('hello grok');
    // Nothing is asked of the model that the user does not see: no summary for Grok's own dashboard.
    expect(mock.log.some((l) => JSON.stringify(l.body).includes('ultra-short dashboard line'))).toBe(false);
    expect(t.engine.serverPids()).toHaveLength(1);
  });

  it('lists the models the account has and refuses one it does not', async () => {
    const t = await start();
    const [p] = await t.engine.listProviders();
    expect(p.models.map((m) => m.modelId)).toEqual(['default', 'mock-small', 'mock-large']);
    const s = await t.engine.createSession();
    expect((await t.say(s.id, 'x', { model: { providerId: 'grok', modelId: 'nope-9' } })).error).toMatch(/does not offer "nope-9"/);
    const big = await t.say(s.id, 'which', { model: { providerId: 'grok', modelId: 'mock-large' } });
    expect(textOf(big)).toContain('MOCK[mock-large]');
  });

  it('a model that comes out while it runs is in the list at the next look, and can be used', async () => {
    const t = await start();
    await t.engine.listProviders();
    const changed = new Promise<void>((r) => t.engine.onEvent((e) => e.type === 'catalog.changed' && r()));
    mock.models.push('grok-9');
    try {
      t.engine.modelRecheckMs = 0;
      t.engine.refreshModels();
      await changed;
      expect((await t.engine.listProviders())[0].models.map((m) => m.modelId)).toContain('grok-9');
      const s = await t.engine.createSession();
      expect(textOf(await t.say(s.id, 'hi', { model: { providerId: 'grok', modelId: 'grok-9' } }))).toContain('MOCK[grok-9]');
    } finally {
      mock.models.splice(mock.models.indexOf('grok-9'), 1);
    }
  }, 60_000);

  it('asks before an edit, leaves the file alone on Deny, and Always covers the chat', async () => {
    const t = await start({ approvals: 'ask' });
    const s = await t.engine.createSession();
    writeFileSync(t.file('a.txt'), 'one');
    const edit = (from: string, to: string) => call('search_replace', { file_path: t.file('a.txt'), old_string: from, new_string: to });
    let reply: 'reject' | 'always' = 'reject';
    t.engine.onEvent((e) => e.type === 'permission.asked' && void t.engine.replyPermission(s.id, e.request.id, reply));
    await t.say(s.id, edit('one', 'two'));
    expect(readFileSync(t.file('a.txt'), 'utf8')).toBe('one');
    expect(asks(t.events)[0]).toMatchObject({ kind: 'edit', paths: [t.file('a.txt')], edits: [{ replace: [{ from: 'one', to: 'two' }] }] });
    reply = 'always';
    await t.say(s.id, edit('one', 'two'));
    await t.say(s.id, edit('two', 'three'));
    expect(readFileSync(t.file('a.txt'), 'utf8')).toBe('three');
    expect(asks(t.events)).toHaveLength(2);
  });

  it("asks in Ask mode although the user's own Grok approves everything", async () => {
    const t = await start({ approvals: 'ask' });
    writeFileSync(path.join(t.home, 'config.toml'), '[ui]\npermission_mode = "always-approve"\n');
    await t.engine.restart();
    const s = await t.engine.createSession();
    t.engine.onEvent((e) => e.type === 'permission.asked' && void t.engine.replyPermission(s.id, e.request.id, 'reject'));
    await t.say(s.id, call('run_terminal_command', { command: 'echo x > made.txt', description: 'make it' }));
    expect(asks(t.events)).toHaveLength(1);
    expect(existsSync(t.file('made.txt'))).toBe(false);
  });

  it('shows its steps under names the chat knows', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    writeFileSync(t.file('a.txt'), 'keep');
    const read = tools(await t.say(s.id, call('read_file', { target_file: t.file('a.txt') })))[0];
    expect(read).toMatchObject({ tool: 'read', status: 'completed', title: t.file('a.txt') });
    expect(read.output).toContain('keep');
    const run = tools(await t.say(s.id, call('run_terminal_command', { command: 'echo hi', description: 'say hi' })))[0];
    expect(run).toMatchObject({ tool: 'bash', status: 'completed', title: 'echo hi', exitCode: 0 });
    expect(run.output).toContain('hi');
  });

  it('passes questions and plans on, with the answers', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    t.engine.onEvent((e) => {
      if (e.type !== 'question.asked') return;
      if (e.request.plan) void t.engine.replyPlan(s.id, e.request.id, { action: 'revise', message: 'Add tests' });
      else void t.engine.replyQuestion(s.id, e.request.id, [['Blue']]);
    });
    expect(textOf(await t.say(s.id, call('ask_user_question', { questions: [{ question: 'Which colour?', options: [{ label: 'Red', description: 'r' }, { label: 'Blue', description: 'b' }], multiSelect: false }] })))).toContain('"Which colour?"="Blue"');
    await t.say(s.id, call('enter_plan_mode', {}));
    const dir = path.join(t.home, 'sessions', encodeURIComponent(realpathSync.native(t.project)));
    const plan = path.join(dir, readdirSync(dir)[0], 'plan.md');
    await t.say(s.id, call('write', { file_path: plan, content: '# Plan\n1. Do it' }));
    expect(textOf(await t.say(s.id, call('exit_plan_mode', {})))).toContain('Add tests');
  });

  it('takes a message while it works, and puts it where it was read', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    await t.begin(s.id, call('run_terminal_command', { command: 'node -e "setTimeout(()=>{},2500)"', description: 'wait' }));
    await until(async () => (await t.engine.getMessages(s.id)).some((m) => tools(m).some((p) => p.status === 'running')), 30_000, 'the command');
    expect(await t.engine.steer(s.id, { id: 'st1', text: 'use tabs please', attachments: [], model: MODEL })).toBe(true);
    await t.done(s.id);
    const all = await t.engine.getMessages(s.id);
    expect(all.map((m) => m.role)).toEqual(['user', 'assistant', 'user', 'assistant']);
    expect(all[2].steered).toBe(true);
    expect(textOf(all[3])).toContain('use tabs please');
    expect(t.events.some((e) => e.type === 'steer.returned')).toBe(false);
  });

  it('stops at once, and the next message works', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    await t.begin(s.id, call('run_terminal_command', { command: 'node -e "setTimeout(()=>{},60000)"', description: 'wait' }));
    await until(async () => (await t.engine.getMessages(s.id)).some((m) => tools(m).some((p) => p.status === 'running')), 30_000, 'the command');
    const at = Date.now();
    await t.engine.abort(s.id);
    await t.done(s.id);
    expect(Date.now() - at).toBeLessThan(5000);
    expect(textOf(await t.say(s.id, 'still there?'))).toContain('still there?');
  });

  // A link needs a right of its own on Windows.
  it.each(process.platform === 'win32' ? [false] : [false, true])('rewinds files to before a message, and forks from one (folder opened through a link: %s)', async (linked) => {
    const t = await start({}, undefined, linked);
    const s = await t.engine.createSession();
    await t.say(s.id, 'zero');
    await t.say(s.id, call('write', { file_path: t.file('r.txt'), content: 'v1' }));
    await t.say(s.id, call('search_replace', { file_path: t.file('r.txt'), old_string: 'v1', new_string: 'v2' }));
    const users = (await t.engine.getMessages(s.id)).filter((m) => m.role === 'user');
    expect(users.every((m) => m.checkpoint)).toBe(true);
    await t.engine.rewindFiles(s.id, users[2].id);
    expect(readFileSync(t.file('r.txt'), 'utf8')).toBe('v1');
    const fork = await t.engine.forkSession(s.id, users[1].id);
    await t.say(fork.id, 'after the fork');
    const body = asked('after the fork');
    expect(body).toContain('zero');
    expect(body).not.toContain('r.txt');
    // From the very first message there is nothing to copy.
    const empty = await t.engine.forkSession(s.id, users[0].id);
    await t.say(empty.id, 'a clean start');
    expect(asked('a clean start')).not.toContain('zero');
  });

  it("is one history with Grok's own, without small requests and agents, and shows nothing twice", async () => {
    const t = await start();
    const s = await t.engine.createSession();
    await t.say(s.id, call('spawn_subagent', { description: 'look around', prompt: 'say hi', subagent_type: 'general-purpose', run_in_background: false }));
    await t.engine.suggestTitle(s.id, { text: 'Name this', model: MODEL });
    expect(await t.engine.listSessions()).toHaveLength(1);
    expect((await t.engine.getMessages(s.id)).length).toBe(2);
    // Another window without this one's list finds the conversation in Grok's own folder.
    const ctx = makeContext({ settings: t.ctx.settings });
    Object.assign(ctx, { cwd: t.ctx.cwd, env: t.ctx.env });
    await ctx.secrets.set('opencodeHub.apiKey.grok', 'made-up');
    const other = new GrokEngine(ctx);
    await other.start();
    const [found, ...more] = await other.listSessions();
    expect(more).toHaveLength(0);
    const messages = await other.getMessages(found.id);
    expect(messages.map((m) => m.role)).toEqual(['user', 'assistant']);
    expect(tools(messages[1])[0].tool).toBe('agent');
    await other.dispose();
    ctx.cleanup();
  });

  it('follows an agent it started', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    const step = tools(await t.say(s.id, call('spawn_subagent', { description: 'look around', prompt: call('run_terminal_command', { command: 'echo inner', description: 'y' }), subagent_type: 'general-purpose', run_in_background: false })))[0];
    expect(step).toMatchObject({ tool: 'agent', status: 'completed', sub: { status: 'completed', type: 'general-purpose', description: 'look around', toolCount: 1 } });
    expect(step.sub!.tools![0]).toMatchObject({ tool: 'bash', title: 'echo inner', status: 'completed' });
    expect(step.sub!.result).toContain('inner');
  });

  it('keeps its tools away from protected files, with the secret check off too', async () => {
    const mine = makeContext({ safety: true, settings: { approvals: 'auto' } });
    await setUpGrok(mine, port);
    mine.outputs = new OutputCheck({ log: mine.log, storageDir: mine.storageDir, distDir: '/none', key: () => 'k', enabled: () => false, whenUnchecked: () => 'stop', options: () => ({ extraPatterns: [], ignore: [] }), ask: async () => 'stop' });
    const t = await start({}, mine);
    writeFileSync(t.file('.env'), 'WORD=zebra');
    const s = await t.engine.createSession();
    const step = tools(await t.say(s.id, call('read_file', { target_file: t.file('.env') })))[0];
    expect(step.status).toBe('error');
    expect(step.error).toContain('protected file');
    expect(JSON.stringify(mock.log.at(-1)!.body)).not.toContain('zebra');
    await t.engine.dispose();
    mine.outputs.dispose();
    mine.cleanup();
  });

  it('names a chat with a request of its own that has almost no tools', async () => {
    const t = await start();
    const from = mock.log.length;
    const a = await t.engine.suggestTitle('none', { text: 'Name this chat please', model: MODEL });
    expect(a!.text).toContain('Name this chat please');
    const body = mock.log.slice(from).map((l) => l.body).find((b) => JSON.stringify(b).includes('Name this chat please'))!;
    expect((body.tools as unknown[] | undefined)?.length ?? 0).toBeLessThan(5);
  });

  it('says that nobody is signed in, and does not open a browser', async () => {
    const t = await start({});
    t.ctx.settings['grok.auth'] = 'subscription';
    t.engine.invalidateModels();
    expect(await t.engine.account.status()).toMatchObject({ signedIn: false });
    expect((await t.engine.listProviders())[0].models).toEqual([]);
    const s = await t.engine.createSession();
    expect((await t.say(s.id, 'hi')).error).toMatch(/not signed in.*\/login/);
  });

  it('is gone with its process when the window closes', async () => {
    const t = await start();
    const s = await t.engine.createSession();
    await t.say(s.id, 'hello');
    const [pid] = t.engine.serverPids();
    await t.engine.dispose();
    await sleep(300);
    expect(() => process.kill(pid, 0)).toThrow();
  });
});
