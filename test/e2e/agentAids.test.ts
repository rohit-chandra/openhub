import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { McpManager } from '../../src/mcp/manager';
import { AGENT_TOOLS } from '../../src/shared/agentTools';
import type { AgentTool } from '../../src/shared/agentTools';
import { readNote } from '../../src/shared/agentNote';
import type { ChatMessage, EngineId } from '../../src/shared/types';
import { VAULT_SERVER } from '../../src/shared/vault';
import type { CodeIntel } from '../../src/ui/agentTools';
import type { Problem, ProblemSource } from '../../src/ui/editorChecks';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';

/**
 * The helpers around an agent, in whole chats: Direct BYOK against a model that answers from a
 * script, and an editor whose language server is a plain object working on real files.
 */
interface Ask {
  model: string;
  effort: string | undefined;
  /** The last user text, or tool result. */
  last: string;
  tools: string[];
  body: { messages: { role: string; content: unknown }[] };
}
type Answer = string | { tool: string; args: object } | { text: string; slowMs: number };

let cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

const flat = (c: unknown): string => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x: { text?: string; image_url?: unknown }) => x.text ?? (x.image_url ? '[picture]' : '')).join('') : '');

async function scripted(answer: (a: Ask, n: number) => Answer) {
  const asks: Ask[] = [];
  const s = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', async () => {
      if (req.method !== 'POST') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'gpt-6' }, { id: 'gpt-6-luna' }] }));
      const body = JSON.parse(raw) as { model: string; reasoning_effort?: string; tools?: { function: { name: string } }[]; messages: { role: string; content: unknown }[] };
      const ask: Ask = { model: body.model, effort: body.reasoning_effort, last: flat(body.messages.at(-1)!.content), tools: (body.tools ?? []).map((t) => t.function.name), body };
      asks.push(ask);
      const a = answer(ask, asks.length);
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      const send = (delta: object, finish: string | null = null) => res.write(`data: ${JSON.stringify({ choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`);
      if (typeof a === 'object' && 'tool' in a) {
        send({ tool_calls: [{ index: 0, id: `call_${asks.length}`, function: { name: a.tool, arguments: JSON.stringify(a.args) } }] });
        send({}, 'tool_calls');
      } else {
        const text = typeof a === 'string' ? a : a.text;
        if (typeof a === 'object') await new Promise((r) => setTimeout(r, a.slowMs));
        send({ content: text });
        send({}, 'stop');
      }
      res.end(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 100, completion_tokens: 5 } })}\n\ndata: [DONE]\n\n`);
    });
  });
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  cleanups.push(() => new Promise<void>((r) => (s.closeAllConnections(), s.close(() => r()))));
  return { asks, url: `http://127.0.0.1:${(s.address() as { port: number }).port}/v1` };
}

const RENAME = `${VAULT_SERVER}__openhub_rename`;

async function chat(answer: (a: Ask, n: number) => Answer, options: { settings?: Record<string, unknown>; problems?: (files: string[], cwd: string) => Problem[]; files?: Record<string, string> } = {}) {
  const model = await scripted(answer);
  const ctx = makeContext({ settings: { defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false, providers: [{ id: 'openai', name: 'OpenAI', type: 'openai-compatible', baseUrl: model.url, models: ['gpt-6', 'gpt-6-luna'] }], ...options.settings } });
  const cwd = path.join(ctx.dir, 'project');
  mkdirSync(cwd, { recursive: true });
  execFileSync('git', ['init', '-q'], { cwd });
  for (const [f, text] of Object.entries({ 'auth.ts': 'verifyToken\n', 'users.ts': 'verifyToken\nverifyToken\n', ...options.files })) writeFileSync(path.join(cwd, f), text);
  ctx.cwd = () => cwd;
  await ctx.secrets.set(secretKeyFor('openai'), 'k');
  const host = new FakeHost(ctx);
  // The language server of this editor: a rename is a text replacement in every file.
  const intel: CodeIntel & ProblemSource = {
    now: () => ({ problems: [], files: ['users.ts'] }),
    check: async (files) => ({ problems: options.problems?.(files, cwd) ?? [], looked: files }),
    find: async (_w, q) => ({ places: ['auth.ts', 'users.ts'].map((f) => ({ file: path.join(cwd, f), line: 1, text: q.symbol })), also: [] }),
    rename: async (q) => {
      const files = ['auth.ts', 'users.ts', ...Object.keys(options.files ?? {})].map((f) => path.join(cwd, f)).filter((f) => readFileSync(f, 'utf8').includes(q.symbol));
      return { files: files.map((file) => ({ file, places: readFileSync(file, 'utf8').split(q.symbol).length - 1 })), unsaved: [], also: [], apply: async () => (files.forEach((f) => writeFileSync(f, readFileSync(f, 'utf8').replaceAll(q.symbol, q.to))), true) };
    },
  };
  (host as { codeIntel?: typeof intel }).codeIntel = intel;
  const manager = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
  const engines = new Map<EngineId, Engine>([['direct', new DirectEngine(ctx, manager)]]);
  const ledger = new UsageLedger(new MemoryStore());
  const controller = new ChatController(engines, ledger, host);
  controller.aids.checks.pauseMs = 60;
  manager.setBuiltin({ server: VAULT_SERVER, active: (t) => !!t && controller.offeredTools().includes(t), tools: AGENT_TOOLS, call: (caller, t, args, signal) => controller.vaultCall(caller, t as AgentTool, args, signal) });
  cleanups.push(async () => {
    controller.dispose();
    for (const e of engines.values()) await e.dispose();
    await manager.dispose();
    ctx.cleanup();
  });
  await controller.handleMessage({ type: 'ready' });
  await controller.activate();
  await controller.handleMessage({ type: 'setModel', model: { providerId: 'openai', modelId: 'gpt-6' } });
  await controller.handleMessage({ type: 'setApprovals', mode: 'auto' });
  const send = (text: string) => controller.handleMessage({ type: 'send', text });
  const users = () => host.view!.messages.filter((m) => m.role === 'user').map(textOf);
  const notes = () => users().flatMap((t) => readNote(t)?.title ?? []);
  /** Idle, and nothing of OpenHub's own is on its way. */
  const settled = async (n: number) => {
    await host.until((v) => v.activity === 'idle' && v.messages.filter((m) => m.role === 'assistant' && m.completedAt).length >= n, 20_000, `${n} replies`);
    await new Promise((r) => setTimeout(r, 400));
    await host.until((v) => v.activity === 'idle' && !v.replyTools.opinions.some((o) => o.status === 'running'), 20_000, 'rest');
  };
  return { ...model, ctx, cwd, host, controller, ledger, send, users, notes, settled };
}
const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
const isReview = (a: Ask) => a.last.includes('Answer with only a JSON array');

describe("OpenHub's own tools in a chat", () => {
  it('renames through the editor, and the change can be undone like any other', async () => {
    const c = await chat((a) => (a.last.startsWith('Renamed') ? 'Done.' : { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } }));
    await c.send('rename it');
    await c.settled(1);
    expect(c.asks[0].tools).toEqual(expect.arrayContaining([`${VAULT_SERVER}__openhub_code_search`, RENAME]));
    expect(c.asks[0].tools.some((t) => t.includes('look_at_app')), 'no web app here').toBe(false);
    expect(readFileSync(path.join(c.cwd, 'users.ts'), 'utf8')).toBe('checkToken\ncheckToken\n');
    const v = await c.host.until((s) => s.changes.turns.length === 1, 10_000, 'the changes');
    expect(v.changes.turns[0].files.map((f) => f.path)).toEqual(['auth.ts', 'users.ts']);
    await c.controller.handleMessage({ type: 'undoChanges', turnId: v.changes.turns[0].turnId });
    expect(readFileSync(path.join(c.cwd, 'users.ts'), 'utf8')).toBe('verifyToken\nverifyToken\n');
  });

  it('asks first when edits need approval, on a card like any other', async () => {
    const c = await chat((a) => (/Renamed|declined/.test(a.last) ? a.last : { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } }));
    await c.controller.handleMessage({ type: 'setApprovals', mode: 'ask' });
    await c.send('rename it');
    const v = await c.host.until((s) => s.permissions.length === 1, 10_000, 'the card');
    expect(v.permissions[0]).toMatchObject({ title: 'Rename verifyToken to checkToken in 2 files?', detail: 'auth.ts: 1\nusers.ts: 2' });
    await c.controller.handleMessage({ type: 'permissionReply', requestId: v.permissions[0].id, reply: 'reject' });
    await c.settled(1);
    expect(textOf(c.host.view!.messages.at(-1)!)).toBe('The user declined this.');
    expect(readFileSync(path.join(c.cwd, 'users.ts'), 'utf8')).toBe('verifyToken\nverifyToken\n');
    expect(c.host.view!.permissions).toEqual([]);
  });
});

describe('editor checks in a chat', () => {
  const broken = (files: string[], cwd: string): Problem[] => (readFileSync(path.join(cwd, 'users.ts'), 'utf8').includes('checkToken') && files.length ? [{ file: 'users.ts', line: 2, message: "Cannot find name 'verifyToken'", source: 'ts 2304' }] : []);

  it('tells the working agent about new errors, and the chat shows one quiet line', async () => {
    const c = await chat(
      (a, n) => (n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : a.last.includes('the editor reports') ? { tool: RENAME, args: { symbol: 'checkToken', new_name: 'fixedToken', file: 'auth.ts' } } : a.last.includes('fixedToken') ? 'All good.' : { text: 'Working on it.', slowMs: 600 }),
      { problems: broken },
    );
    await c.send('rename it');
    await c.settled(1);
    expect(c.notes()).toEqual(['1 new error in users.ts, sent to the agent']);
    expect(c.asks.find((a) => a.last.includes('the editor reports'))!.last).toContain("users.ts:2: Cannot find name 'verifyToken' (ts 2304)");
    expect(c.host.view!.steered, 'it belongs to the running turn').toHaveLength(1);
    expect(c.host.view!.aids.check).toMatchObject({ status: 'clear' });
  });

  it('sends what is left once the reply has ended, and keeps what the user is writing', async () => {
    const c = await chat((a, n) => (n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : a.last.includes('the editor reports') ? { tool: RENAME, args: { symbol: 'checkToken', new_name: 'fixedToken', file: 'auth.ts' } } : 'Done.'), { problems: broken });
    c.controller.aids.checks.pauseMs = 60_000;
    await c.send('rename it');
    await c.host.until((s) => s.activity !== 'idle', 5000, 'the reply');
    c.controller.addAttachment({ id: 'mine', kind: 'file', name: 'mine.txt', mime: 'text/plain', text: 'x' });
    await c.settled(2);
    expect(c.notes()).toEqual(['1 new error in users.ts, sent to the agent']);
    expect(c.host.view!.attachments.map((a) => a.id)).toEqual(['mine']);
    expect(c.asks.some((a) => a.last.includes('mine.txt'))).toBe(false);
  });

  it('is off with its switch', async () => {
    const c = await chat((_a, n) => (n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : 'Done.'), { problems: broken });
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'switch', name: 'editorChecks', on: false } });
    expect(c.ctx.settings['agentHelpers.editorChecks']).toBe(false);
    await c.send('rename it');
    await c.settled(1);
    expect(c.notes()).toEqual([]);
  });
});

describe('the automatic reviewer', () => {
  const files = { 'a.ts': 'verifyToken\n', 'b.ts': 'verifyToken\n' };
  it('reviews a larger change on the low-cost model, and only what is asked for is fixed', async () => {
    const c = await chat((a, n) => (isReview(a) ? '[{"title":"No limit of three tries","file":"auth.ts","line":1}]' : n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : 'Done.'), { files });
    await c.send('Limit the tries to three');
    const v = await c.host.until((s) => s.replyTools.opinions.some((o) => o.status === 'done'), 20_000, 'the review');
    expect(v.replyTools.opinions[0]).toMatchObject({ auto: true, findings: [{ title: 'No limit of three tries' }] });
    const review = c.asks.find(isReview)!;
    expect(review.model).toBe('gpt-6-luna');
    expect(review.tools).toEqual([]);
    expect(review.last).toContain('Limit the tries to three');
    expect(review.last).toContain('+checkToken');
    expect(c.users(), 'nothing is sent to the chat by itself').toHaveLength(1);
    await c.controller.handleMessage({ type: 'replyTools', action: { kind: 'opinionFix', id: v.replyTools.opinions[0].id, picked: [0] } });
    await c.settled(2);
    expect(c.users()[1]).toContain('No limit of three tries');
  });
  it('leaves small changes, stopped budgets and the switch alone', async () => {
    const small = await chat((_a, n) => (n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : 'Done.'));
    await small.send('x');
    await small.settled(1);
    expect(small.asks.some(isReview)).toBe(false);
    const off = await chat((_a, n) => (n === 1 ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : 'Done.'), { files, settings: { 'agentHelpers.reviewer': false } });
    await off.send('x');
    await off.settled(1);
    expect(off.asks.some(isReview)).toBe(false);
  });
});

describe('think hard, then work fast', () => {
  it('plans at a high level, works at a lower one, and checks at the high one', async () => {
    const c = await chat((a) => (a.last.includes('write a short plan') ? '1. Rename it.\n\nPlan ready.' : a.last.includes('Carry out the plan') ? { tool: RENAME, args: { symbol: 'verifyToken', new_name: 'checkToken', file: 'auth.ts' } } : a.last.includes('check the work') ? 'Checked, it is right.' : 'Renamed.'));
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'mix', on: true } });
    await c.send('Rename the token check');
    await c.settled(3);
    expect(c.notes()).toEqual(['Plan ready, doing the work', 'Checking the result']);
    expect(c.asks.map((a) => a.effort)).toEqual(['high', 'medium', 'medium', 'high']);
    expect(c.host.view!.aids.mixRun).toBeUndefined();
  });
  it('a question stays one turn', async () => {
    const c = await chat(() => 'It is 42.');
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'mix', on: true } });
    await c.send('What is it?');
    await c.settled(1);
    expect(c.asks).toHaveLength(1);
    expect(c.notes()).toEqual([]);
  });
  it('stops when the user stops the reply', async () => {
    const c = await chat(() => ({ text: 'Plan ready.', slowMs: 1500 }));
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'mix', on: true } });
    await c.send('Do it');
    for (let i = 0; i < 200 && !c.asks.length; i++) await new Promise((r) => setTimeout(r, 25));
    await c.controller.handleMessage({ type: 'abort' });
    await c.host.until((s) => s.activity === 'idle', 10_000, 'the stop');
    await new Promise((r) => setTimeout(r, 500));
    expect(c.asks).toHaveLength(1);
    expect(c.host.view!.aids.mixRun).toBeUndefined();
    // Retry plans again, with the plan line once.
    void c.controller.handleMessage({ type: 'retry' });
    for (let i = 0; i < 400 && c.asks.length < 2; i++) await new Promise((r) => setTimeout(r, 25));
    expect(c.asks[1].last.split('write a short plan')).toHaveLength(2);
    expect(c.host.view!.aids.mixRun?.phase).toBe('plan');
    await c.controller.handleMessage({ type: 'abort' });
    await c.host.until((s) => s.activity === 'idle', 10_000, 'the second stop');
  });
});

describe('the project card', () => {
  it('is written from the files, and goes with the first message of a new chat only', async () => {
    const c = await chat((a) => (a.last.includes('4 to 8 folders') ? '[{"label":"Sign in","path":"auth.ts"},{"label":"Nothing","path":"nope"}]' : 'Hello.'), { files: { 'package.json': JSON.stringify({ scripts: { test: 'node -e 0', build: 'node -e "process.exit(3)"' } }) } });
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'cardWrite' } });
    expect(c.host.view!.aids.project.card!.lines.map((l) => `${l.label}: ${l.value}`)).toEqual(['Test: npm test', 'Build: npm run build', 'Sign in: auth.ts']);
    expect(c.asks[0].model).toBe('gpt-6-luna');
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'cardCheck' } });
    expect(c.host.view!.aids.project.card!.lines.map((l) => l.check)).toEqual(['works', 'failed', undefined]);
    expect(c.host.view!.aids.project.card!.lines[1].said).toBe('exit 3');
    await c.send('hi');
    await c.settled(1);
    await c.send('again');
    await c.settled(2);
    const said = c.asks.slice(1).map((a) => a.last);
    expect(said[0]).toContain('- Sign in: auth.ts');
    expect(said[0]).toContain('(checked, works)');
    expect(said[1]).toBe('again');
  });
});

describe('the project card without a project', () => {
  it('says why it cannot be written, and which way out there is', async () => {
    const c = await chat(() => 'Hello.', { files: { 'package.json': JSON.stringify({ scripts: { test: 'node -e 0' } }) } });
    const press = (kind: 'cardWrite' | 'cardCheck') => c.controller.handleMessage({ type: 'aids', action: { kind } });
    const said = () => c.host.view!.aids.project;
    const [cwd, trusted] = [c.host.cwd.bind(c.host), c.host.workspaceTrusted.bind(c.host)];
    c.host.cwd = () => undefined;
    await press('cardWrite');
    expect(said()).toMatchObject({ card: undefined, error: expect.stringMatching(/^Open a folder first/) });
    c.host.cwd = cwd;
    c.host.workspaceTrusted = () => false;
    await press('cardWrite');
    expect(said()).toMatchObject({ card: undefined, error: expect.stringMatching(/^Trust this folder first/) });
    for (const page of ['folder', 'trust'] as const) await c.controller.handleMessage({ type: 'hostPage', page });
    expect(c.host.pages.slice(-2)).toEqual(['folder', 'trust']);
    c.host.workspaceTrusted = trusted;
    await press('cardWrite');
    expect(said().card!.lines[0]).toMatchObject({ label: 'Test', value: 'npm test' });
    // A card that is there stays, also when its commands cannot be run now.
    c.host.workspaceTrusted = () => false;
    await press('cardCheck');
    expect(said()).toMatchObject({ error: expect.stringMatching(/^Trust/), card: { lines: [{ value: 'npm test' }] } });
    expect(said().busy).toBeUndefined();
  });
});

describe('weakened checks', () => {
  // The project's own tests here are named with `it`, and the rename tool is how this agent edits.
  const files = { 'pay.test.ts': "it('pays back', () => {});\n", 'also.test.ts': "it('also', () => {});\n" };
  const rename = (symbol: string, to: string) => ({ tool: RENAME, args: { symbol, new_name: to, file: 'pay.test.ts' } });
  const off = (a: Ask) => (a.last.startsWith('Renamed') ? 'All tests pass.' : a.last.includes('the user wants them back') ? rename('xit', 'it') : rename('it', 'xit'));

  it('warns, and the agent restores them when the user says so', async () => {
    const c = await chat(off, { files });
    await c.send('Fix the tests');
    const v = await c.host.until((s) => !!s.aids.weak?.checks.length, 20_000, 'the card');
    expect(v.aids.weak!.checks.map((x) => `${x.kind} ${x.file}:${x.line}`)).toEqual(['off also.test.ts:1', 'off pay.test.ts:1']);
    await c.settled(1);
    expect(c.notes(), 'nothing is asked of the agent by itself').toEqual([]);
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'weakRestore' } });
    await c.settled(2);
    expect(readFileSync(path.join(c.cwd, 'pay.test.ts'), 'utf8')).toBe(files['pay.test.ts']);
    expect(c.notes()).toEqual(['Asked the agent to restore 2 tests']);
    expect(c.host.view!.aids.weak).toMatchObject({ checks: [], asked: { note: 'Asked the agent to restore 2 tests', done: true } });
    await c.send('thanks');
    expect(c.host.view!.aids.weak).toBeUndefined();
  });
  it('skips for good, and stays quiet when it is off', async () => {
    const c = await chat(off, { files });
    await c.send('Fix the tests');
    await c.host.until((s) => !!s.aids.weak?.checks.length, 20_000, 'the card');
    await c.controller.handleMessage({ type: 'aids', action: { kind: 'weakSkip' } });
    expect(c.host.view!.aids.weak).toBeUndefined();
    const quiet = await chat(off, { files, settings: { 'agentHelpers.weakenedChecks': false } });
    await quiet.send('Fix the tests');
    await quiet.settled(1);
    expect(readFileSync(path.join(quiet.cwd, 'pay.test.ts'), 'utf8')).toContain('xit');
    expect(quiet.host.view!.aids.weak).toBeUndefined();
  });
});

describe('lessons', () => {
  const asksLesson = (a: Ask) => a.last.includes('teaches a coding agent');
  const learn = (lesson: string) => (a: Ask) => (asksLesson(a) ? JSON.stringify({ lesson }) : 'Done.');
  const correct = async (c: Awaited<ReturnType<typeof chat>>) => {
    await c.send('Add a date picker');
    await c.settled(1);
    await c.send('No, we use pnpm here. Never npm.');
    await c.settled(2);
  };
  const act = (c: Awaited<ReturnType<typeof chat>>, action: object) => c.controller.handleMessage({ type: 'aids', action } as never);
  const lessons = (c: Awaited<ReturnType<typeof chat>>) => c.host.view!.aids.lessons;

  it('asks the low-cost model once, and an answer of none shows nothing', async () => {
    const c = await chat(learn(''));
    await c.send('Write it');
    await c.settled(1);
    await c.send('No, make this one shorter');
    await c.settled(2);
    expect(c.asks.filter(asksLesson).map((a) => a.model)).toEqual(['gpt-6-luna']);
    expect(lessons(c).offer).toBeUndefined();
    expect(c.users(), 'the question is not in the chat').toHaveLength(2);
  });
  it('offers a rule the user states in so many words when the model hears none, but not after a no', async () => {
    const c = await chat(learn(''));
    await c.send('Write a commit message');
    await c.settled(1);
    await c.send('No, in this project commit messages are in English.');
    await c.settled(2);
    await c.host.until((s) => !!s.aids.lessons.offer, 5000, 'the offer');
    expect(lessons(c).offer).toMatchObject({ text: 'In this project commit messages are in English.', from: 'said', when: expect.stringContaining('commit') });
    expect(lessons(c).list).toEqual([]);
    await act(c, { kind: 'lessonNo' });
    await c.send('No, our commit messages are always English');
    await c.settled(3);
    expect(lessons(c).offer).toBeUndefined();
  });
  it('is off with its switch: nothing is asked and nothing is sent', async () => {
    const c = await chat(learn('Use pnpm'));
    await act(c, { kind: 'lessonAdd', text: 'Tabs, not spaces', all: true });
    await act(c, { kind: 'switch', name: 'lessons', on: false });
    await correct(c);
    expect(c.asks.some(asksLesson)).toBe(false);
    expect(c.asks.some((a) => a.last.includes('Tabs, not spaces'))).toBe(false);
  });
  it('× is a no for good; Undo takes back', async () => {
    const c = await chat(learn('Use pnpm, never npm'));
    await correct(c);
    await act(c, { kind: 'lessonNo' });
    await c.send('No, never npm. I told you.');
    await c.settled(3);
    expect(lessons(c).offer).toBeUndefined();
    const u = await chat(learn('Use pnpm, never npm'));
    await correct(u);
    await act(u, { kind: 'lessonSave', text: 'Use pnpm. Never npm!', all: true });
    expect(lessons(u).list).toMatchObject([{ text: 'Use pnpm. Never npm!', all: true }]);
    await act(u, { kind: 'lessonUndo' });
    expect(lessons(u)).toMatchObject({ list: [], saved: undefined });
  });
  it('never keeps a secret', async () => {
    const key = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2).slice(0, 36)}`;
    const c = await chat(learn(`Use the token ${key}`));
    await correct(c);
    // The model's sentence is not from the message: what the user wrote may be offered, the key never.
    expect(JSON.stringify(c.host.view)).not.toContain(key);
    const own = await chat(learn(''));
    await own.send('Sign in');
    await own.settled(1);
    await own.send(`No, in this project we always use the token ${key}`);
    await own.settled(2);
    expect(JSON.stringify(lessons(own))).not.toContain(key);
    await act(c, { kind: 'lessonAdd', text: `Sign in with ${key}`, all: false });
    expect(lessons(c)).toMatchObject({ list: [], error: expect.stringMatching(/holds a secret/) });
    expect(JSON.stringify([...c.host.state.data])).not.toContain(key);
  });
  it('other projects get only what counts for all; editing moves it; removing all asks first', async () => {
    const c = await chat(learn(''));
    await act(c, { kind: 'lessonAdd', text: 'Only here', all: false });
    await act(c, { kind: 'lessonAdd', text: 'Everywhere', all: true });
    const home = c.ctx.cwd;
    const other = path.join(c.ctx.dir, 'other');
    mkdirSync(other);
    c.ctx.cwd = () => other;
    await act(c, { kind: 'cardOpen' });
    await c.host.until((s) => s.aids.lessons.others === 1, 5000, 'the other project');
    expect(lessons(c).list.map((l) => l.text)).toEqual(['Everywhere']);
    await act(c, { kind: 'lessonEdit', id: lessons(c).list[0].id, text: 'Here instead', all: false });
    c.ctx.cwd = home;
    await act(c, { kind: 'cardOpen' });
    await c.host.until((s) => s.aids.lessons.list[0]?.text === 'Only here', 5000, 'the first project');
    expect(lessons(c).list.map((l) => l.text)).toEqual(['Only here']);
    c.host.confirms.push(false);
    await act(c, { kind: 'lessonsClear' });
    expect(lessons(c).list).toHaveLength(1);
    c.host.confirms.push(true);
    await act(c, { kind: 'lessonsClear' });
    expect(lessons(c)).toMatchObject({ list: [], others: 0 });
  });
  it('keeps to itself until the user switches sync on', async () => {
    const c = await chat(learn(''));
    await act(c, { kind: 'lessonAdd', text: 'Everywhere', all: true });
    expect(c.host.syncedKeys).toEqual([]);
    expect(c.host.state.get('lessons.synced')).toBeUndefined();
    await act(c, { kind: 'lessonsSync', on: true });
    expect(c.host.syncedKeys).toEqual(['lessons.synced']);
    expect(c.host.state.get('lessons.synced')).toMatchObject([{ text: 'Everywhere' }]);
    await act(c, { kind: 'lessonsSync', on: false });
    expect(c.host.syncedKeys).toEqual([]);
    expect(c.host.state.get('lessons.synced')).toBeUndefined();
    expect(lessons(c)).toMatchObject({ sync: false, list: [{ text: 'Everywhere' }] });
  });
});

describe('chat names', () => {
  it("come from the low-cost model, and from the chat's own when that one fails", async () => {
    const c = await chat((a) => (a.model === 'gpt-6-luna' ? 'Refund rounding fix' : 'Here is why.'), { settings: { 'sessions.autoName': true } });
    c.controller.namer.settleMs = 20;
    await c.send('Why does the refund total round the wrong way?');
    await c.host.until((s) => s.sessions[0]?.title === 'Refund rounding fix', 15_000, 'the name');
    expect(c.asks.map((a) => a.model)).toEqual(['gpt-6', 'gpt-6-luna']);
  });
});
