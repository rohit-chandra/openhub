import { readFileSync, readdirSync, statSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { RIGS } from '../helpers/backgroundRigs';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, findBin, makeContext, sleep } from '../helpers/context';
import { makeOpencodeProject } from '../helpers/opencodeProject';
import { runCapture } from '../../src/core/process';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { FakeHost } from '../helpers/fakeHost';
import { Terminal, holdCodexThread, otherClaude, tmux, trustForCodex } from '../helpers/otherSide';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * A session that is open in a terminal at the same time: the whole chat (`ChatController`) on the
 * real CLIs, with the CLI's own screen open on the same session in a real terminal.
 * What the webview draws from this state is in `test/ui/suites/elsewhere.mjs`.
 */

interface Chat {
  mock: Mock;
  r: Rig;
  host: FakeHost;
  chat: ChatController;
  close(): Promise<void>;
}

async function open(name: string): Promise<Chat> {
  const rig = RIGS.find((x) => x.name === name)!;
  const id: EngineId = name === 'Claude Code' ? 'claude-code' : name === 'Codex' ? 'codex' : rig.name === 'Grok' ? 'grok' : 'opencode';
  const mock = createMockLlm() as Mock;
  const port = await mock.listen();
  const r = await rig.make(mock, port);
  Object.assign(r.ctx.settings, { defaultEngine: id, 'sessions.autoName': false, suggestNext: false });
  const host = new FakeHost(r.ctx);
  const chat = new ChatController(new Map<EngineId, Engine>([[id, r.engine]]), new UsageLedger(new MemoryStore()), host);
  chat.elsewhere.everyMs = 400;
  await chat.handleMessage({ type: 'ready' });
  await chat.activate();
  await chat.handleMessage({ type: 'setModel', model: r.model });
  await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
  return {
    mock,
    r,
    host,
    chat,
    close: async () => {
      chat.dispose();
      await r.close();
      await mock.close();
    },
  };
}

const words = (h: FakeHost) => h.view!.messages.map((m) => `${m.role}:${m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')}${m.error ? `!${m.error}` : ''}`);
const boxTexts = (h: FakeHost) => h.posted.flatMap((m) => (m.type === 'insertText' ? [m.text] : []));
const asked = (mock: Mock, text: string) => mock.log.filter((l) => /responses|messages|completions/.test(l.path) && JSON.stringify(l.body).includes(text));

const codexBin = await findBin('codex', 'CODEX_BIN');

describe.skipIf(!codexBin)('a Codex session that is open somewhere else (real CLI + mock model)', () => {
  let c: Chat;
  const send = (text: string) => c.chat.handleMessage({ type: 'send', text });
  const state = () => c.host.view!.elsewhere.sessions.find((s) => s.sessionId === c.host.view!.sessionId)?.state;
  const idle = () => c.host.until((v) => v.activity === 'idle', 60_000, 'the reply to end');
  const reply = async (text: string) => {
    await send(text);
    await c.host.until((v) => v.activity === 'idle' && words(c.host).some((w) => w === `assistant:MOCK[mock-small]: ${text}`), 60_000, `the reply to "${text}"`);
  };
  const threadId = () => {
    const files = readdirSync(path.join(c.r.ctx.env!.CODEX_HOME!, 'sessions'), { recursive: true }) as string[];
    const newest = files.filter((f) => f.endsWith('.jsonl')).sort().at(-1)!;
    return /([0-9a-f]{8}-[0-9a-f-]{27})\.jsonl$/.exec(newest)![1];
  };
  const fresh = () => c.chat.handleMessage({ type: 'newSession' });

  beforeAll(async () => {
    c = await open('Codex');
  }, 120_000);
  afterAll(() => c?.close(), 60_000);

  it('gives the message back, says why in words, and leaves the conversation as it was', async () => {
    await reply('first words');
    const before = words(c.host);
    const letGo = await holdCodexThread(codexBin!, c.r.ctx, threadId());
    try {
      await send('refused words');
      await c.host.until((v) => v.activity === 'idle' && v.elsewhere.sessions.length > 0, 60_000, 'the refusal');
      expect(state()).toBe('held');
      expect(words(c.host)).toEqual(before);
      expect(boxTexts(c.host)).toEqual(['refused words']);
      expect(c.host.view!.canRetry).toBe(false);
      // Nothing reached the model, nothing was called finished or failed, and no raw error is shown anywhere.
      expect(asked(c.mock, 'refused words')).toHaveLength(0);
      expect(c.host.alerts).toHaveLength(0);
      expect(JSON.stringify([c.host.errors, c.host.infos, c.host.view!.messages, c.host.view!.notice ?? ''])).not.toMatch(/active writer|exited/);
      // Saved like that too: the refused message is not in the stored conversation.
      expect((await c.r.engine.getMessages(c.host.view!.sessionId!)).map((m) => m.role)).toEqual(['user', 'assistant']);
      await sleep(1500);
      expect(state(), 'still held while the other side has it').toBe('held');
    } finally {
      await letGo();
    }
    await c.host.until((v) => v.elsewhere.sessions.length === 0, 30_000, 'the card to go once the session is free');
    await reply('after it was free');
    expect(asked(c.mock, 'after it was free')).toHaveLength(1);
  }, 180_000);

  it('"Send when free" sends the message once, by itself, when the other side lets go', async () => {
    await fresh();
    await reply('opening question');
    const letGo = await holdCodexThread(codexBin!, c.r.ctx, threadId());
    try {
      await send('second question');
      await c.host.until((v) => v.activity === 'idle' && v.elsewhere.sessions.length > 0, 60_000, 'the refusal');
      await c.chat.handleMessage({ type: 'schedule', text: 'second question', at: Date.now() });
      await sleep(2000);
      expect(c.host.view!.scheduled.map((m) => [m.text, m.queued, m.problem])).toEqual([['second question', true, undefined]]);
      expect(asked(c.mock, 'second question')).toHaveLength(0);
    } finally {
      await letGo();
    }
    await c.host.until(() => words(c.host).includes('assistant:MOCK[mock-small]: second question'), 60_000, 'the waiting message to be answered');
    await idle();
    expect(words(c.host)).toEqual(['user:opening question', 'assistant:MOCK[mock-small]: opening question', 'user:second question', 'assistant:MOCK[mock-small]: second question']);
    expect(c.host.view!.scheduled).toHaveLength(0);
  }, 180_000);

  it('a message from the queue that is refused goes back to the queue, not into the message box', async () => {
    await fresh();
    await reply('queue opening');
    const boxed = boxTexts(c.host).length;
    const letGo = await holdCodexThread(codexBin!, c.r.ctx, threadId());
    try {
      await c.chat.handleMessage({ type: 'schedule', text: 'queue message', at: Date.now() });
      await c.host.until((v) => v.elsewhere.sessions.length > 0 && v.scheduled.length === 1, 60_000, 'the message to be back in the queue');
      expect(boxTexts(c.host)).toHaveLength(boxed);
    } finally {
      await letGo();
    }
    await c.host.until(() => words(c.host).includes('assistant:MOCK[mock-small]: queue message'), 60_000, 'the message to go out');
    await idle();
    expect(asked(c.mock, 'queue message').length).toBe(1);
  }, 180_000);

  it('"Use a copy" goes on in a conversation of its own that knows the original, which stays as it is', async () => {
    await fresh();
    await reply('the original question');
    const original = c.host.view!.sessionId!;
    const thread = threadId();
    const letGo = await holdCodexThread(codexBin!, c.r.ctx, thread);
    try {
      await send('for the copy');
      await c.host.until((v) => v.activity === 'idle' && v.elsewhere.sessions.length > 0, 60_000, 'the refusal');
      await c.chat.handleMessage({ type: 'elsewhere', action: { do: 'copy', text: 'for the copy' } });
      const v = await c.host.until((x) => x.sessionId !== original, 30_000, 'the copy to open');
      expect(v.sessions.find((s) => s.id === v.sessionId)?.title).toBe('the original question (copy)');
      await c.host.until((x) => x.elsewhere.sessions.length === 0 && x.elsewhere.copied?.upTo === x.messages.at(-1)!.id, 30_000, 'the line of the copy, and no card');
      expect(boxTexts(c.host).at(-1)).toBe('for the copy');
      await reply('for the copy');
      // The model was given the original conversation with it, and the reply's tokens are its own.
      expect(JSON.stringify(asked(c.mock, 'for the copy').at(-1)!.body)).toContain('the original question');
      expect(c.host.view!.messages.at(-1)!.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
      await reply('and once more');
      expect(threadId()).not.toBe(thread);
      // The line stays where the copy began, also after coming back to it.
      const copy = c.host.view!.sessionId!;
      await c.chat.handleMessage({ type: 'switchSession', sessionId: original });
      await c.host.until((x) => x.sessionId === original, 30_000, 'the original');
      expect(words(c.host)).toEqual(['user:the original question', 'assistant:MOCK[mock-small]: the original question']);
      expect(c.host.view!.elsewhere.copied).toBeUndefined();
      await c.chat.handleMessage({ type: 'switchSession', sessionId: copy });
      await c.host.until((x) => x.sessionId === copy && !!x.elsewhere.copied, 30_000, 'the copy again');
      expect(words(c.host).filter((w) => w.startsWith('user:'))).toEqual(['user:the original question', 'user:for the copy', 'user:and once more']);
    } finally {
      await letGo();
    }
    // Each conversation is listed once.
    expect(c.host.view!.sessions.filter((s) => s.title.startsWith('the original question'))).toHaveLength(2);
  }, 240_000);

  it('works the same with one `codex exec` per message', async () => {
    c.r.ctx.settings['codex.stream'] = false;
    try {
      await fresh();
      await reply('with exec');
      const letGo = await holdCodexThread(codexBin!, c.r.ctx, threadId());
      const boxed = boxTexts(c.host).length;
      try {
        await send('exec refused');
        await c.host.until((v) => v.activity === 'idle' && v.elsewhere.sessions.length > 0, 60_000, 'the refusal');
        expect(boxTexts(c.host).slice(boxed)).toEqual(['exec refused']);
        expect(words(c.host)).toHaveLength(2);
      } finally {
        await letGo();
      }
      await c.host.until((v) => v.elsewhere.sessions.length === 0, 30_000, 'the session to be free');
      await reply('exec again');
    } finally {
      delete c.r.ctx.settings['codex.stream'];
    }
  }, 180_000);

  it.skipIf(!tmux)("with Codex's own screen in a real terminal, and what was said there shows here afterwards", async () => {
    trustForCodex(c.r.ctx);
    await fresh();
    await reply('hello from the chat');
    const t = new Terminal(codexBin!, ['resume', threadId()], c.r.ctx.cwd()!, { ...c.r.ctx.env, CODEX_HOME: c.r.ctx.env!.CODEX_HOME });
    try {
      await t.see('hello from the chat');
      await sleep(1500);
      await t.say('typed in the terminal');
      await t.see('MOCK[mock-small]: typed in the terminal');
      await send('from the chat meanwhile');
      await c.host.until((v) => v.activity === 'idle' && v.elsewhere.sessions.length > 0, 60_000, 'the refusal');
      await c.chat.handleMessage({ type: 'schedule', text: 'from the chat meanwhile', at: Date.now() });
      await t.say('/quit');
      await sleep(1000);
      // Codex keeps the session for up to a minute after its screen is closed.
      await c.host.until(() => words(c.host).some((w) => w === 'assistant:MOCK[mock-small]: from the chat meanwhile'), 120_000, 'the message to go out after the terminal closed');
      expect(words(c.host).filter((w) => w.startsWith('user:'))).toEqual(['user:hello from the chat', 'user:typed in the terminal', 'user:from the chat meanwhile']);
    } finally {
      t.close();
      // The process Codex leaves behind for its screens.
      try {
        const pid = (JSON.parse(readFileSync(path.join(c.r.ctx.env!.CODEX_HOME!, 'app-server-daemon', 'daemon.pid'), 'utf8')) as { pid?: number }).pid;
        if (pid) process.kill(pid);
      } catch {
        /* none was started */
      }
    }
  }, 300_000);
});

/** Slow enough to be seen working: 150 ms for each piece of the reply. */
const SLOW = `[[slow]] ${Array.from({ length: 60 }, (_, i) => `word${i}`).join(' ')}`;

const claudeBin = await findBin('claude', 'CLAUDE_BIN');

describe.skipIf(!claudeBin)('a Claude Code session that a second Claude Code has open (real CLI + mock model, every system)', () => {
  it('is seen while it works, and the message waits for it', async () => {
    const c = await open('Claude Code');
    let other: ReturnType<typeof otherClaude> | undefined;
    const here = () => c.host.view!.elsewhere.sessions.find((s) => s.sessionId === c.host.view!.sessionId);
    const answered = (text: string) => words(c.host).some((w) => w.startsWith('assistant:MOCK') && w.trimEnd().endsWith(text));
    try {
      await c.chat.handleMessage({ type: 'send', text: 'said here first' });
      await c.host.until((v) => v.activity === 'idle' && answered('said here first'), 60_000, 'the reply');
      const dir = path.join(c.r.ctx.env!.HOME!, '.claude', 'projects');
      const file = (readdirSync(dir, { recursive: true }) as string[]).find((f) => f.endsWith('.jsonl'))!;
      other = otherClaude(claudeBin!, c.r.ctx, /([0-9a-f-]{36})\.jsonl$/.exec(file)![1]);
      other.say(`other side ${SLOW}`);
      await c.host.until(() => here()?.state === 'busy', 60_000, `the other one to be seen working. It said: ${other.out().slice(-600)}`);
      expect(here()!.by, 'one without a screen').toBe('other');
      await c.chat.handleMessage({ type: 'send', text: 'said here second' });
      await c.host.until((v) => v.scheduled.length === 1 || answered('said here second'), 30_000, 'the message to wait');
      expect(answered('said here second')).toBe(false);
      // One without a screen that does nothing is not worth a word, though it still runs.
      await c.host.until(() => !here(), 60_000, 'the other one to be done');
      await c.host.until(() => answered('said here second'), 60_000, 'the message to go out by itself');
      expect(JSON.stringify(asked(c.mock, 'said here second').at(-1)!.body)).toContain('word59');
    } finally {
      await other?.close();
      await c.close();
    }
  }, 240_000);
});

describe.skipIf(!claudeBin || !tmux)("a Claude Code session that is open in Claude Code's own screen (real CLI in a real terminal + mock model)", () => {
  let c: Chat;
  let t: Terminal | undefined;
  const send = (text: string) => c.chat.handleMessage({ type: 'send', text });
  const here = () => c.host.view!.elsewhere.sessions.find((s) => s.sessionId === c.host.view!.sessionId);
  const until = (what: string, f: () => boolean, ms = 60_000) => c.host.until(f, ms, what);
  // Claude Code puts reminders of its own before the text, and the mock model repeats them.
  const answered = (text: string) => words(c.host).some((w) => w.startsWith('assistant:MOCK') && w.trimEnd().endsWith(text));
  const reply = async (text: string) => {
    await send(text);
    await until(`the reply to "${text}"`, () => c.host.view!.activity === 'idle' && answered(text));
  };
  const cliId = () => {
    const dir = path.join(c.r.ctx.env!.HOME!, '.claude', 'projects');
    const files = (readdirSync(dir, { recursive: true }) as string[]).filter((f) => f.endsWith('.jsonl') && !f.includes('subagents'));
    return files.map((f) => ({ f, at: statSync(path.join(dir, f)).mtimeMs })).sort((a, b) => b.at - a.at)[0].f.match(/([0-9a-f-]{36})\.jsonl$/)![1];
  };
  const inTerminal = async (seen: string, id = cliId()) => {
    t = new Terminal(claudeBin!, ['--resume', id], c.r.ctx.cwd()!, c.r.ctx.env!);
    await t.see(seen);
    await until('the chat to know about the terminal', () => here()?.state === 'open');
  };

  beforeAll(async () => {
    c = await open('Claude Code');
  }, 120_000);
  afterEach(async () => {
    t?.close();
    t = undefined;
    await until('the terminal to be gone', () => c.host.view!.elsewhere.sessions.length === 0);
    await c.chat.handleMessage({ type: 'newSession' });
  }, 90_000);
  afterAll(() => c?.close(), 60_000);

  it("says nothing about OpenHub's own process", async () => {
    await reply('alone here');
    await sleep(1500);
    expect(c.host.view!.elsewhere.sessions).toEqual([]);
  }, 90_000);

  it('knows when it is open and when it works, holds a message back meanwhile, and shows what was said there', async () => {
    await reply('begun in the chat');
    await inTerminal('begun in the chat');
    expect(here()).toMatchObject({ state: 'open', by: 'terminal' });
    await t!.say(`terminal ${SLOW}`);
    await until('the terminal to be working', () => here()?.state === 'busy');
    await send('from the chat meanwhile');
    await until('the message to wait', () => c.host.view!.scheduled.length === 1);
    expect(c.host.view!.activity).toBe('idle');
    expect(asked(c.mock, 'from the chat meanwhile')).toHaveLength(0);
    await until('the message to go out by itself', () => answered('from the chat meanwhile'), 90_000);
    const users = words(c.host).filter((w) => w.startsWith('user:'));
    expect(users[0]).toBe('user:begun in the chat');
    expect(users[1]).toContain('terminal');
    expect(users[2]).toBe('user:from the chat meanwhile');
    // The model that answered knew what was said in the terminal.
    expect(JSON.stringify(asked(c.mock, 'from the chat meanwhile').at(-1)!.body)).toContain('word59');
    expect(asked(c.mock, 'from the chat meanwhile').length).toBe(1);
  }, 240_000);

  it('"Send now" does not wait', async () => {
    await reply('before the rush');
    await inTerminal('before the rush');
    await t!.say(`terminal ${SLOW}`);
    await until('the terminal to be working', () => here()?.state === 'busy');
    await c.chat.handleMessage({ type: 'elsewhere', action: { do: 'here' } });
    await send('right now');
    await until('the reply', () => answered('right now'));
    expect(c.host.view!.scheduled).toHaveLength(0);
    expect(t!.screen()).not.toContain('right now');
  }, 180_000);

  it('"Use a copy": both go on, and neither is in the other', async () => {
    await reply('the shared beginning');
    const original = c.host.view!.sessionId!;
    await inTerminal('the shared beginning');
    await c.chat.handleMessage({ type: 'elsewhere', action: { do: 'copy', text: '' } });
    const v = await c.host.until((x) => x.sessionId !== original && !!x.elsewhere.copied, 30_000, 'the copy');
    expect(v.sessions.find((s) => s.id === v.sessionId)?.title).toBe('the shared beginning (copy)');
    expect(v.elsewhere.copied).toEqual({ upTo: v.messages.at(-1)!.id, by: 'terminal' });
    await reply('only in the copy');
    expect(here(), 'the copy is not open in the terminal').toBeUndefined();
    await t!.say('only in the terminal');
    await until('the terminal to be answered', () => asked(c.mock, 'only in the terminal').length > 0 && t!.screen().split('only in the terminal').length > 2);
    expect(JSON.stringify(asked(c.mock, 'only in the terminal').at(-1)!.body)).not.toContain('only in the copy');
    expect(JSON.stringify(asked(c.mock, 'only in the copy').at(-1)!.body)).toContain('the shared beginning');
    await c.chat.handleMessage({ type: 'switchSession', sessionId: original });
    await until('the original with the message from the terminal', () => answered('only in the terminal'));
    expect(words(c.host).join('\n')).not.toContain('only in the copy');
  }, 240_000);

  it('a terminal that moves on to another session, or crashes, is not reported any more', async () => {
    await reply('left behind');
    const id = cliId();
    await inTerminal('left behind', id);
    await t!.say('/clear');
    await until('the session to be free', () => !here());
    t!.close();
    t = undefined;
    await inTerminal('left behind', id);
    const dir = path.join(c.r.ctx.env!.HOME!, '.claude', 'sessions');
    const own = c.host.view!.sessionId;
    for (const f of readdirSync(dir).filter((x) => /^\d+\.json$/.test(x))) {
      const j = JSON.parse(readFileSync(path.join(dir, f), 'utf8')) as { pid: number; entrypoint: string };
      if (j.entrypoint === 'cli') process.kill(j.pid, 'SIGKILL');
    }
    await until('the crashed one to be gone', () => !here());
    expect(c.host.view!.sessionId).toBe(own);
  }, 180_000);
});

const opencode2Bin = await findBin('opencode2', 'OPENCODE2_BIN');

describe.skipIf(!opencode2Bin)('an OpenCode 2 session that another server works in (real CLI + mock model)', () => {
  let c: Chat;
  let service: Terminal | undefined;
  const send = (text: string) => c.chat.handleMessage({ type: 'send', text });
  const here = () => c.host.view!.elsewhere.sessions.find((s) => s.sessionId === c.host.view!.sessionId);
  const until = (what: string, f: () => boolean, ms = 60_000) => c.host.until(f, ms, what);
  const answered = (text: string) => words(c.host).some((w) => w.startsWith('assistant:MOCK') && w.endsWith(`: ${text}`));
  const reply = async (text: string) => {
    await send(text);
    await until(`the reply to "${text}"`, () => c.host.view!.activity === 'idle' && answered(text));
  };

  beforeAll(async () => {
    c = await open('OpenCode 2');
  }, 120_000);
  afterAll(async () => {
    service?.close();
    // `opencode` leaves its background service running: it is ended with the test's own state file.
    try {
      const file = path.join(c.r.ctx.env!.XDG_STATE_HOME!, 'opencode', 'service.json');
      process.kill((JSON.parse(readFileSync(file, 'utf8')) as { pid: number }).pid);
    } catch {
      /* none was started */
    }
    await sleep(500);
    await c?.close();
  }, 60_000);

  it('does not take its own replies for somebody else\'s', async () => {
    const seen: string[] = [];
    const stop = setInterval(() => c.host.view!.elsewhere.sessions.forEach((s) => seen.push(s.state)), 20);
    for (const text of ['first', 'second', 'third']) await reply(`own ${text}`);
    await sleep(1000);
    clearInterval(stop);
    expect(seen).toEqual([]);
  }, 120_000);

  it('does not take a reply of its own that starts while it looks for somebody else\'s', async () => {
    type Client = { get<T>(path: string, ...rest: unknown[]): Promise<T> };
    const v2 = (c.r.engine as unknown as { v2: { client: Client; elsewhere(ids: string[]): Promise<unknown[]> } }).v2;
    const id = c.host.view!.sessionId!;
    const busy = async () => ((t) => (t?.busy ?? 0) > (t?.idle ?? 0))((await v2.client.get<{ data: { time?: { busy?: number; idle?: number } } }>(`api/session/${id}`)).data.time);
    let started = false;
    // The real server, asked as always; only that the reply starts right after the first answer is arranged.
    const client = Object.create(v2.client, {
      get: {
        value: async (path: string, ...rest: unknown[]) => {
          const answer = await v2.client.get(path, ...rest);
          if (path === 'api/session/active' && !started) {
            started = true;
            await send(`own in between ${SLOW}`);
            while (!(await busy())) await sleep(20);
          }
          return answer;
        },
      },
    }) as Client;
    expect(await (Object.create(v2, { client: { value: client } }) as typeof v2).elsewhere([id])).toEqual([]);
    expect(started && (await busy()), 'the reply was being written').toBe(true);
    await until('the reply', () => c.host.view!.activity === 'idle');
  }, 120_000);

  it('holds a message back while the other server writes, sends it after, and the model knows both', async () => {
    const sessionId = c.host.view!.sessionId!;
    const other = runCapture(opencode2Bin!, ['run', '-s', sessionId, `other side ${SLOW}`], { cwd: c.r.ctx.cwd()!, env: { ...c.r.ctx.env!, PWD: c.r.ctx.cwd()! }, timeoutMs: 90_000, input: '' });
    await until('the other side to be working', () => here()?.state === 'busy');
    expect(here()).toMatchObject({ shared: true, by: 'terminal' });
    await send('after the other side');
    await until('the message to wait', () => c.host.view!.scheduled.length === 1);
    expect(asked(c.mock, 'after the other side')).toHaveLength(0);
    expect((await other).code).toBe(0);
    await until('the message to go out by itself', () => answered('after the other side'), 90_000);
    expect(JSON.stringify(asked(c.mock, 'after the other side').at(-1)!.body)).toContain('word59');
    expect(words(c.host).some((w) => w.includes('other side') && w.includes('word59')), 'what was said there shows here').toBe(true);
    await until('nothing to be reported', () => !here());
  }, 240_000);

  it.skipIf(!tmux)("the same with opencode's own screen in a real terminal", async () => {
    service = new Terminal(opencode2Bin!, ['-s', c.host.view!.sessionId!], c.r.ctx.cwd()!, c.r.ctx.env!);
    await service.see('after the other side');
    await sleep(1500);
    await service.say(`typed there ${SLOW}`);
    await until('the terminal to be working', () => here()?.state === 'busy');
    await send('sent from here');
    await until('the message to go out by itself', () => answered('sent from here'), 90_000);
    expect(words(c.host).some((w) => w.startsWith('user:typed there'))).toBe(true);
  }, 240_000);
});

const opencode1Bin = await findBin('opencode', 'OPENCODE_BIN');

describe.skipIf(!opencode1Bin)('OpenCode 1 gives no sign of its terminal (real CLI + mock model)', () => {
  it('nothing is claimed, and nothing gets lost when both write', async () => {
    const mock = createMockLlm() as Mock;
    const project = makeOpencodeProject(await mock.listen());
    const ctx = makeContext({ cwd: project.dir, env: project.env, settings: { 'opencode.path': opencode1Bin, defaultEngine: 'opencode', 'sessions.autoName': false, suggestNext: false } });
    const engine = new OpencodeEngine(ctx);
    const host = new FakeHost(ctx);
    const chat = new ChatController(new Map<EngineId, Engine>([['opencode', engine]]), new UsageLedger(new MemoryStore()), host);
    chat.elsewhere.everyMs = 300;
    try {
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: { providerId: 'mock', modelId: 'mock-small' } });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
      const answered = (text: string) => words(host).some((w) => w.startsWith('assistant:MOCK') && w.includes(text));
      await chat.handleMessage({ type: 'send', text: 'one from the chat' });
      await host.until((v) => v.activity === 'idle' && answered('one from the chat'), 60_000, 'the reply');
      const other = await runCapture(opencode1Bin!, ['run', '-s', host.view!.sessionId!, 'one from the terminal'], { cwd: project.dir, env: { ...project.env, PWD: project.dir }, timeoutMs: 90_000 });
      expect(other.code, other.stderr).toBe(0);
      expect(host.view!.elsewhere.sessions).toEqual([]);
      await chat.handleMessage({ type: 'send', text: 'two from the chat' });
      await host.until((v) => v.activity === 'idle' && answered('two from the chat'), 60_000, 'the second reply');
      expect(JSON.stringify(asked(mock, 'two from the chat').at(-1)!.body)).toContain('one from the terminal');
    } finally {
      chat.dispose();
      await engine.dispose();
      await mock.close();
      await sleep(300);
      project.cleanup();
      ctx.cleanup();
    }
  }, 240_000);
});
