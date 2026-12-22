import http from 'node:http';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OpencodeV2 } from '../../src/engines/opencode/v2';
import type { BackupCard } from '../../src/shared/backup';
import type { ChatMessage, EngineId } from '../../src/shared/types';
import { Backup } from '../../src/ui/backup';
import type { BackupHost } from '../../src/ui/backup';
import { PromptSize, readProjectOff } from '../../src/ui/promptSize';
import type { PromptSizeHost } from '../../src/ui/promptSize';
import { MemoryStore } from '../helpers/context';

const log = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };

describe('a large first request is offered once', () => {
  const usage = (read: number) => ({ input: 10, output: 5, reasoning: 0, cacheRead: read - 10, cacheWrite: 0, cost: 0 });
  const turn = (read: number, users = 1): ChatMessage[] => [
    ...Array.from({ length: users }, (_, i): ChatMessage => ({ id: `u${i}`, sessionId: 's', role: 'user', createdAt: 0, parts: [{ id: 'p', type: 'text', text: 'x'.repeat(400) }] })),
    { id: 'a', sessionId: 's', role: 'assistant', createdAt: 0, completedAt: 1, calls: 1, usage: usage(read), parts: [] },
  ];
  const make = () => {
    const state = new MemoryStore();
    const offers: (number | undefined)[] = [];
    const size = new PromptSize({ log, state, offer: (o: { tokens: number } | undefined) => offers.push(o?.tokens) } as unknown as PromptSizeHost);
    return { state, offers, size };
  };

  it('without the message itself, not for a small one, and not after it was dismissed', async () => {
    const { offers, size, state } = make();
    await size.turnEnded('opencode', 's', turn(12_000), undefined);
    expect(offers).toEqual([]);
    expect(state.get('promptSize.first')).toMatchObject({ opencode: { tokens: 11_900 } });
    await size.turnEnded('opencode', 's', turn(361_000), undefined);
    expect(offers).toEqual([360_900]);
    // The second message of a chat says nothing about a new one.
    await size.turnEnded('opencode', 's', turn(361_000, 2), undefined);
    expect(offers).toHaveLength(1);
    await size.dismissOffer('opencode');
    await size.turnEnded('opencode', 's', turn(361_000), undefined);
    expect(offers).toEqual([360_900, undefined]);
    await size.turnEnded('codex', 's', turn(361_000), undefined);
    expect(offers.at(-1)).toBe(360_900);
  });

  it('makes no number up when a picture was attached', async () => {
    const { state, size } = make();
    await size.turnEnded('opencode', 's', turn(361_000), { text: 'x', attachments: [{ id: 'i', kind: 'image', name: 'a.png', mime: 'image/png' }] });
    expect(state.get('promptSize.first')).toBeUndefined();
  });

  it('Direct BYOK and Copilot share their switches', async () => {
    const state = new MemoryStore();
    state.update('promptSize.off', { direct: { mcp: ['a'], skills: true } });
    expect(readProjectOff(state, 'vscode-lm')).toEqual({ mcp: ['a'], skills: true });
    expect(readProjectOff(state, 'codex')).toEqual({ mcp: [], skills: false });
  });
});

describe('when the backup is offered', () => {
  const make = (started = true) => {
    let cards: BackupCard[] = [];
    const notes: string[] = [];
    let moved = 0;
    const engine = { id: 'codex', status: () => ({ engine: 'codex', state: started ? 'ready' : 'unavailable', detail: 'Codex CLI not found.' }), account: { mode: () => 'subscription', status: async () => ({ engine: 'codex', mode: 'subscription', signedIn: true, billing: 'subscription' }) } } as unknown as Engine;
    const claude = { id: 'claude-code', account: { mode: () => 'subscription' } } as unknown as Engine;
    const backup = new Backup({
      log,
      config: () => ({ engine: 'codex', provider: 'codex', model: 'gpt-6', name: 'GPT-6' }),
      engines: new Map<EngineId, Engine>([['codex', engine], ['claude-code', claude]]),
      open: () => ({ engine: 'claude-code', sessionId: 's', busy: false, model: { providerId: 'claude-code', modelId: 'opus' }, messages: [] }),
      providerName: () => 'Anthropic',
      show: (b: { cards: BackupCard[] }) => (cards = b.cards),
      notify: (_: string, t: string) => notes.push(t),
      startEngine: async () => started,
      holdQueue: () => undefined,
      continueElsewhere: async () => void moved++,
      send: async () => undefined,
    } as unknown as BackupHost);
    return { backup, cards: () => cards, notes, moved: () => moved };
  };
  const tick = () => new Promise((r) => setTimeout(r, 5));

  it('says whose plan ran out, and that the backup is part of a plan', async () => {
    const { backup, cards } = make();
    backup.failed('claude-code', 's', "You've hit your session limit · resets 9pm");
    await tick();
    expect(cards()).toMatchObject([{ title: 'Claude plan limit reached', billing: 'subscription', target: { name: 'GPT-6' } }]);
    // The same failure told twice (an event and the reply's own error) is one card.
    backup.failed('claude-code', 's', "You've hit your session limit · resets 9pm");
    expect(cards()).toHaveLength(1);
    backup.sent('claude-code', 's', { text: 'again', attachments: [] });
    expect(cards()).toEqual([]);
  });

  it('while the engine tries again: only for a used-up plan, and gone when the reply came', () => {
    const { backup, cards } = make();
    backup.failed('claude-code', 's', 'Retrying (attempt 2): Overloaded', true);
    backup.failed('claude-code', 's', 'Retrying (attempt 2): Rate limit exceeded', true);
    expect(cards()).toEqual([]);
    backup.failed('claude-code', 's', 'Retrying (attempt 1): usage limit reached', true);
    expect(cards()).toHaveLength(1);
    backup.succeeded('claude-code', 's');
    expect(cards()).toEqual([]);
  });

  it('stays where it is when the backup cannot start', async () => {
    const { backup, cards, notes, moved } = make(false);
    backup.sent('claude-code', 's', { text: 'do it', attachments: [] });
    backup.failed('claude-code', 's', 'usage limit reached');
    await tick();
    expect(cards()[0].billing).toBe('unknown');
    await backup.continue(cards()[0].id);
    expect(moved()).toBe(0);
    expect(cards()[0].status).toBe('offer');
    expect(notes[0]).toContain('Your chat is as it was.');
  });
});

describe('a second opinion on OpenCode 2', () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  it('is asked in an empty session with the chosen model, which is removed again', async () => {
    const calls: string[] = [];
    const server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        calls.push(`${req.method} ${req.url!.split('?')[0]} ${body}`);
        res.writeHead(200, { 'content-type': 'application/json' });
        const p = req.url!.split('?')[0];
        res.end(JSON.stringify(p.endsWith('/generate') ? { data: { text: '[]', tokens: { input: 5, output: 1 } } } : p === '/api/session' && req.method === 'POST' ? { data: { id: 'scratch', title: 't', time: { created: 1, updated: 1 } } } : { data: {} }));
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => (server.closeAllConnections(), server.close());
    const v2 = new OpencodeV2({ baseUrl: `http://127.0.0.1:${(server.address() as { port: number }).port}`, directory: '/work' }, true, () => undefined, log);
    const answer = await v2.suggestTitle('chat', { model: { providerId: 'openai', modelId: 'gpt-6' }, text: 'review this', system: 'Only read.', apart: true });
    expect(answer).toMatchObject({ text: '[]', model: { providerId: 'openai', modelId: 'gpt-6' } });
    expect(calls.map((c) => c.split(' ').slice(0, 2).join(' '))).toEqual(['POST /api/session', 'POST /api/session/scratch/model', 'POST /api/session/scratch/generate', 'DELETE /api/session/scratch']);
    expect(calls.join('\n')).not.toContain('session/chat');
  });
});
