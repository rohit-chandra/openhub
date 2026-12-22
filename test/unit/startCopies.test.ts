import { mkdtempSync, promises as fs } from 'node:fs';
import { rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { StartCopies, chatCopy } from '../../src/core/startCopies';
import { UsageLedger } from '../../src/core/usageLedger';
import { maskSecrets } from '../../src/shared/secretScan';
import type { ChatMessage, EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { SlowEngine } from '../helpers/slowEngine';

const TOKEN = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2).slice(0, 36)}`;
/** Made up, and put together here so that secret scanners do not take it for a real one. */
const SAMPLE = ['Xk92', 'mfQz81', 'Lp0'].join('!');
const clean = (t: string) => maskSecrets(t).text;
const said = (m: ChatMessage) => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

const undo: (() => unknown)[] = [];
afterEach(async () => {
  for (const f of undo.splice(0).reverse()) await f();
}, 60_000);
/** Not the `Sync` one: it would hold up the git that still has the folder open, and Windows cannot delete it before that ends. */
const remove = (dir: string) => rm(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });

const user = (id: string, text: string): ChatMessage => ({ id, sessionId: 's', role: 'user', createdAt: 1, parts: [{ id: `p${id}`, type: 'text', text }] });

describe('the copy of the last chat', () => {
  it('keeps the newest messages, within its size, without images and with nothing left running', async () => {
    const many = Array.from({ length: 200 }, (_, i) => user(`m${i}`, `message ${i} ${'x'.repeat(5_000)}`));
    const small = await chatCopy(many, clean);
    expect(small.at(-1)!.id).toBe('m199');
    expect(small.length).toBeLessThanOrEqual(40);
    expect(JSON.stringify(small).length).toBeLessThan(310_000);

    const tool: ChatMessage = {
      id: 'a',
      sessionId: 's',
      role: 'assistant',
      createdAt: 2,
      parts: [
        { id: 't', type: 'tool', tool: 'bash', callId: 'c', status: 'running', input: { command: 'cat .env' }, output: 'y'.repeat(100_000) },
        { id: 'f', type: 'file', filename: 'shot.png', mime: 'image/png', url: `data:image/png;base64,${'A'.repeat(9000)}` },
      ],
    };
    const [copy] = await chatCopy([tool], clean);
    expect(copy.parts[0]).toMatchObject({ status: 'error', input: { command: 'cat .env' } });
    expect(JSON.stringify(copy).length).toBeLessThan(6_000);
    expect(JSON.stringify(copy)).not.toContain('base64');
  });

  it('masks secrets wherever they stand: text, tool input under its key, output, titles', async () => {
    const message: ChatMessage = {
      id: 'a',
      sessionId: 's',
      role: 'assistant',
      createdAt: 2,
      error: `failed with ${TOKEN}`,
      parts: [
        { id: '1', type: 'text', text: `use ${TOKEN} now` },
        { id: '2', type: 'tool', tool: 'http', callId: 'c', status: 'completed', title: `GET ${TOKEN}`, input: { headers: { authorization: `Bearer ${TOKEN}` }, password: SAMPLE }, output: `${'z'.repeat(15_990)}${TOKEN}` },
      ],
    };
    const text = JSON.stringify(await chatCopy([message], clean));
    expect(text).not.toContain(TOKEN.slice(0, 12));
    expect(text).not.toContain(SAMPLE);
  });

  it('is kept per workspace and engine, only for the conversation it was made of, and goes when that is deleted', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-copy-'));
    undo.push(() => remove(dir));
    const info = { id: 's', engine: 'codex' as const, title: `Fix ${TOKEN}`, createdAt: 1, updatedAt: 1 };
    const a = new StartCopies(dir, clean, async () => undefined);
    a.saveChat('codex', '/work/a', info, [user('m', 'hello')]);
    a.saveSessions('codex', '/work/a', [info]);
    await a.flush();
    const b = new StartCopies(dir, clean, async () => undefined);
    expect((await b.chat('codex', '/work/a', 's'))?.messages).toHaveLength(1);
    expect((await b.sessions('codex', '/work/a'))[0].title).not.toContain(TOKEN);
    expect(await b.chat('codex', '/work/b', 's')).toBeUndefined();
    expect(await b.chat('claude-code', '/work/a', 's')).toBeUndefined();
    expect(await b.chat('codex', '/work/a', 'other')).toBeUndefined();
    await b.forget('codex', '/work/a', 's');
    expect(await b.chat('codex', '/work/a', 's')).toBeUndefined();
  });
});

/* -------------------------------------------------------------- the chat */

interface Window {
  engine: SlowEngine;
  other: SlowEngine;
  host: FakeHost;
  controller: ChatController;
}

/** One VS Code window on the same storage; `state` is what VS Code keeps between windows. */
async function open(ctx: TestContext, state: MemoryStore, slow: boolean): Promise<Window> {
  const engine = new SlowEngine(ctx, 'direct', slow);
  const other = new SlowEngine(ctx, 'codex', false);
  const host = new FakeHost(ctx);
  host.state = state;
  const controller = new ChatController(new Map<EngineId, SlowEngine>([['direct', engine], ['codex', other]]), new UsageLedger(new MemoryStore()), host);
  await controller.handleMessage({ type: 'ready' });
  undo.push(() => controller.dispose());
  return { engine, other, host, controller };
}

async function close(w: Window): Promise<void> {
  w.controller.windowClosing();
  await w.controller.flush();
  w.controller.dispose();
  await w.engine.dispose();
  await w.other.dispose();
}

async function firstWindow(text = 'first question'): Promise<{ ctx: TestContext; state: MemoryStore; ids: string[]; sessionId: string }> {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'ochub-proj-'));
  undo.push(() => remove(cwd));
  const ctx = makeContext({ cwd, settings: { defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false } });
  undo.push(() => ctx.cleanup());
  const state = new MemoryStore();
  const w = await open(ctx, state, false);
  await w.controller.activate();
  await w.controller.handleMessage({ type: 'send', text });
  const v = await w.host.until((s) => s.activity === 'idle' && s.messages.length === 2 && !!s.messages[1].completedAt, 10_000, 'first reply');
  await close(w);
  return { ctx, state, ids: v.messages.map((m) => m.id), sessionId: v.sessionId! };
}

describe('starting with the last chat', () => {
  it('shows it before the engine is ready, and sends a message written meanwhile exactly once', async () => {
    const { ctx, state, ids, sessionId } = await firstWindow();
    const w = await open(ctx, state, true);
    const started = w.controller.activate();
    const early = await w.host.until((s) => s.messages.length > 0, 5_000, 'the copy');
    expect(early).toMatchObject({ loading: true, sessionId });
    expect(early.messages.map((m) => m.id)).toEqual(ids);
    expect(early.sessions.find((s) => s.id === sessionId)?.title).toBeTruthy();
    // The copy may be there even before the engine was asked to start.
    await expect.poll(() => w.engine.status().state, { timeout: 5_000 }).toBe('starting');

    await w.controller.handleMessage({ type: 'send', text: 'second question' });
    expect(w.host.view!.scheduled).toMatchObject([{ text: 'second question', sessionId, queued: true }]);
    await sleep(100);
    expect(w.engine.prompts).toEqual([]);

    const sizes: number[] = [];
    const post = w.host.post.bind(w.host);
    w.host.post = (m) => (post(m), void sizes.push(w.host.view!.messages.length));
    w.engine.ready();
    await started;
    const v = await w.host.until((s) => s.activity === 'idle' && s.messages.length === 4 && !!s.messages[3].completedAt, 10_000, 'the queued message');
    await sleep(700);
    expect(w.engine.prompts).toEqual([{ sessionId, text: 'second question' }]);
    expect(v.messages.map(said)).toEqual(['first question', 'echo: first question', 'second question', 'echo: second question']);
    expect(new Set(v.messages.map((m) => m.id)).size).toBe(4);
    expect(v.scheduled).toEqual([]);
    // The engine's history took the copy's place in one step: the chat was never empty on the way.
    expect(Math.min(...sizes)).toBe(2);
    await close(w);
  });

  it('writes no secret into the copy, also one the user chose to send', async () => {
    const { ctx, state } = await firstWindow('hello');
    const w = await open(ctx, state, false);
    await w.controller.activate();
    await w.controller.handleMessage({ type: 'send', text: `use ${TOKEN}`, secrets: [{ value: TOKEN, action: 'send' }] });
    await w.host.until((s) => s.activity === 'idle' && s.messages.length === 4 && !!s.messages[3].completedAt, 10_000, 'reply');
    expect(w.engine.prompts[0].text).toContain(TOKEN);
    await close(w);
    const dir = path.join(ctx.storageDir, 'last-chat');
    const names = await fs.readdir(dir);
    expect(names.some((n) => n.endsWith('.chat.json'))).toBe(true);
    for (const n of names) expect(await fs.readFile(path.join(dir, n), 'utf8')).not.toContain(TOKEN);
  });

  it('keeps the message, and says why, when the engine cannot start', async () => {
    const { ctx, state } = await firstWindow();
    const w = await open(ctx, state, true);
    w.engine.available = false;
    const started = w.controller.activate();
    await w.host.until((s) => s.messages.length > 0, 5_000, 'the copy');
    await w.controller.handleMessage({ type: 'send', text: 'later' });
    w.engine.ready();
    await started;
    await w.host.until((s) => !!s.scheduled[0]?.problem, 5_000, 'the reason');
    expect(w.host.view!.scheduled).toMatchObject([{ text: 'later', problem: 'It is not installed.' }]);
  });

  it('opens another session picked meanwhile instead of the last one', async () => {
    const { ctx, state, sessionId } = await firstWindow();
    const before = await open(ctx, state, false);
    const second = await before.engine.createSession('Another');
    await close(before);
    const w = await open(ctx, state, true);
    const started = w.controller.activate();
    await w.host.until((s) => s.sessionId === sessionId, 5_000, 'the copy');
    const picked = w.controller.handleMessage({ type: 'switchSession', sessionId: second.id });
    w.engine.ready();
    await Promise.all([started, picked]);
    expect(w.host.view!.sessionId).toBe(second.id);
  });

  it('leaves the chosen effort alone when a message was queued before the models were known', async () => {
    const { ctx, state } = await firstWindow();
    state.update('effort.direct', 'high');
    await fs.rm(path.join(ctx.storageDir, 'catalog'), { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
    const w = await open(ctx, state, true);
    const started = w.controller.activate();
    await w.host.until((s) => s.messages.length > 0, 5_000, 'the copy');
    await w.controller.handleMessage({ type: 'send', text: 'go' });
    w.engine.ready();
    await started;
    await w.host.until((s) => s.messages.length === 4, 10_000, 'sent');
    expect(state.get('effort.direct')).toBe('high');
  });
});

describe('other engines\' history', () => {
  it('is not read when a chat opens, and is read for the history and the welcome screen', async () => {
    const { ctx, state } = await firstWindow();
    const w = await open(ctx, state, false);
    const theirs = await w.other.createSession('Codex work');
    let reads = 0;
    const list = w.other.listSessions.bind(w.other);
    w.other.listSessions = () => (reads++, list());
    await w.controller.activate();
    await sleep(50);
    expect(reads).toBe(0);
    await w.controller.handleMessage({ type: 'newSession' });
    await w.host.until((s) => s.otherSessions.some((x) => x.id === theirs.id), 5_000, 'the welcome screen');
    expect(reads).toBe(1);
    await w.controller.handleMessage({ type: 'sessionsRefresh' });
    expect(reads).toBe(2);
    // After a switch the lists trade places at once.
    await w.controller.handleMessage({ type: 'setEngine', engine: 'codex' });
    expect(w.host.view!.sessions.map((s) => s.id)).toEqual([theirs.id]);
    expect(w.host.view!.otherSessions.every((s) => s.engine === 'direct')).toBe(true);
    expect(w.host.view!.otherSessions).toHaveLength(1);
  });
});
