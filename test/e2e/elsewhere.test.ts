import { readFileSync, readdirSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { RIGS } from '../helpers/backgroundRigs';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, findBin, sleep } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { Terminal, holdCodexThread, tmux, trustForCodex } from '../helpers/otherSide';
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
  const id: EngineId = name === 'Claude Code' ? 'claude-code' : name === 'Codex' ? 'codex' : 'opencode';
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
      await c.host.until((x) => x.elsewhere.sessions.length === 0 && x.elsewhere.copiedUpTo === x.messages.at(-1)!.id, 30_000, 'the line of the copy, and no card');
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
      expect(c.host.view!.elsewhere.copiedUpTo).toBeUndefined();
      await c.chat.handleMessage({ type: 'switchSession', sessionId: copy });
      await c.host.until((x) => x.sessionId === copy && !!x.elsewhere.copiedUpTo, 30_000, 'the copy again');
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
