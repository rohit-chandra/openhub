import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BulkChanges } from '../../src/core/bulkChanges';
import { TurnTimer, stagesLine } from '../../src/core/turnTiming';
import { stageNote, stageTime } from '../../src/shared/replyTiming';

describe('where the time went', () => {
  function sent(typed = true) {
    let now = 0;
    const pass = (ms: number) => (now += ms);
    const t = new TurnTimer<'e'>(() => now);
    t.arrive(typed);
    pass(4);
    t.stage('user');
    pass(9000); // the user thinks about "send anyway"
    t.stage('checks');
    pass(5);
    t.stage('snapshot');
    pass(1540);
    t.begin('e', 's');
    pass(2900);
    expect(t.output('text', () => undefined)).toBeDefined();
    expect(t.firstText('m1')).toEqual({ checks: 9, snapshot: 1540, engine: 2900 });
    return { t, pass };
  }

  it('adds up each stage from Enter to the painted text, without the time a question to the user took', () => {
    const { t, pass } = sent();
    pass(60);
    expect(t.painted('other', 1)).toBeUndefined();
    const s = t.painted('m1', 9000 + 9 + 1540 + 2900 + 58)!;
    expect(s).toEqual({ checks: 9, snapshot: 1540, engine: 2900, show: 58 });
    expect(t.painted('m1', 1)).toBeUndefined();
    t.end(() => undefined);
    expect(t.recent().get('e')![0].stages).toEqual(s);
    expect(stagesLine('X', s)).toBe('X: checks 9 ms, file snapshot 1.5 s, engine and model 2.9 s, showing the text 58 ms. The snapshot held this message for 1.5 s. It is prepared ahead from the next one.');
  });

  it('uses its own clock when the chat counted from another Enter, and nothing when nobody was looking', () => {
    const queued = sent(false);
    queued.pass(30);
    expect(queued.t.painted('m1', 999_999)!.show).toBe(30);
    const again = sent();
    again.pass(40);
    // Enter was pressed again meanwhile (a queued message): the chat's count is too short.
    expect(again.t.painted('m1', 200)!.show).toBe(40);
    const hidden = sent();
    hidden.pass(60_000);
    expect(hidden.t.painted('m1', undefined)).toBeUndefined();
  });

  it('says what OpenHub itself added', () => {
    expect(stageNote({ checks: 6, snapshot: 8, engine: 9000, show: 30 })).toBe('Nothing in OpenHub slowed this one.');
    expect(stageNote({ checks: 700, snapshot: 8, engine: 1 })).toMatch(/checks held this message for 700 ms/);
    expect(stageNote({ checks: 0, snapshot: 8, engine: 1, show: 1200 })).toMatch(/took 1\.2 s to appear/);
    expect(stageTime(999.4)).toBe('999 ms');
  });
});

describe('BulkChanges', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('reports a burst once it is over, ignores a few files, and keeps its distance', () => {
    let reports = 0;
    const b = new BulkChanges(() => reports++, { files: 10, quietMs: 1000, everyMs: 60_000 }, () => Date.now());
    for (let i = 0; i < 9; i++) b.note();
    vi.advanceTimersByTime(10_000);
    expect([reports, vi.getTimerCount()]).toEqual([0, 0]);
    b.note();
    vi.advanceTimersByTime(900);
    b.note(); // still changing
    vi.advanceTimersByTime(200);
    expect(reports).toBe(0);
    vi.advanceTimersByTime(1000);
    expect([reports, vi.getTimerCount()]).toEqual([1, 0]);
    // The next burst comes at once: a minute after the last report, not before.
    for (let i = 0; i < 50; i++) b.note();
    vi.advanceTimersByTime(30_000);
    expect(reports).toBe(1);
    vi.advanceTimersByTime(31_000);
    expect(reports).toBe(2);
    b.dispose();
  });
});
