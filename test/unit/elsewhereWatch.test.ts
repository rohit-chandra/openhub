import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { NOTHING_ELSEWHERE } from '../../src/shared/elsewhere';
import type { ElsewhereView, SessionElsewhere } from '../../src/shared/elsewhere';
import { Elsewhere } from '../../src/ui/elsewhere';

/** When the chat looks, reads and lets messages go. The real programs are in `test/e2e/elsewhere.test.ts`. */
describe('watching what is open somewhere else', () => {
  let found: SessionElsewhere[];
  let view: ElsewhereView;
  let session: string;
  let shown: boolean;
  let waiting: string[];
  let asks: number;
  const did: string[] = [];
  let e: Elsewhere;
  const engine = { id: 'claude-code', status: () => ({ state: 'ready' }), elsewhere: async () => (asks++, structuredClone(found)) } as unknown as Engine;
  const tick = (ms = 4000) => vi.advanceTimersByTimeAsync(ms);

  beforeEach(() => {
    vi.useFakeTimers();
    [found, view, session, shown, waiting, asks] = [[], NOTHING_ELSEWHERE, 's1', true, [], 0];
    did.length = 0;
    e = new Elsewhere({
      log: { debug() {}, info() {}, warn() {}, error() {} },
      state: { get: () => undefined, update: () => undefined },
      open: () => ({ engine, sessionId: session, idle: true, visible: shown }),
      waiting: () => waiting,
      view: () => view,
      set: (patch) => void (view = { ...view, ...patch }),
      freed: () => void did.push('freed'),
      read: () => void did.push('read'),
      title: () => 'T',
      lastMessage: () => 'm',
      openCopy: async () => undefined,
      notify: () => undefined,
    });
    e.viewChanged();
  });
  afterEach(() => {
    e.dispose();
    vi.useRealTimers();
  });

  it('does not read a session again that nobody else has', async () => {
    await tick(20_000);
    expect(did).toEqual([]);
  });
  it('reads one that is open there twice after it is opened here: its last answer may still be on its way to the file', async () => {
    found = [{ sessionId: 's1', state: 'open', since: 1 }];
    await tick(20_000);
    expect(did).toEqual(['read', 'read']);
  });
  it('notices a reply so short that it was never seen as one', async () => {
    found = [{ sessionId: 's1', state: 'open', since: 1 }];
    await tick(12_000);
    did.length = 0;
    found = [{ sessionId: 's1', state: 'open', since: 2 }];
    await tick(12_000);
    expect(did).toEqual(['freed', 'read', 'read']);
  });
  it('holds messages back while it works there, until the user goes on or it is done', async () => {
    found = [{ sessionId: 's1', state: 'busy', since: 1 }];
    await tick(200);
    expect(e.holds('claude-code', 's1')).toBe(true);
    expect(e.holds('codex', 's1')).toBe(false);
    await e.handle({ do: 'here' });
    expect(e.holds('claude-code', 's1')).toBe(false);
    found = [{ sessionId: 's1', state: 'open', since: 2 }];
    await tick();
    found = [{ sessionId: 's1', state: 'busy', since: 3 }];
    await tick();
    expect(e.holds('claude-code', 's1'), 'the next reply there is a new question').toBe(true);
  });
  it('rests while the chat is hidden, unless a message waits', async () => {
    shown = false;
    await tick(20_000);
    expect(asks).toBe(0);
    waiting = ['s1'];
    e.changed();
    await tick(20_000);
    expect(asks).toBeGreaterThan(3);
  });
  it('a closed card stays closed until the other side has let go', async () => {
    found = [{ sessionId: 's1', state: 'open', since: 1 }];
    await tick(200);
    await e.handle({ do: 'close' });
    found = [{ sessionId: 's1', state: 'open', since: 2 }];
    await tick();
    expect(view.closed).toEqual(['s1']);
    found = [];
    await tick();
    expect(view.closed).toEqual([]);
  });
});
