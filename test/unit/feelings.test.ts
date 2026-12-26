import { describe, expect, it } from 'vitest';
import type { MoveState } from '../../src/shared/avatarMoves';
import { BORED_MS, Feelings, GRUMPY_MS, PATS, PATS_MS, feltIn } from '../../src/shared/feelings';
import type { ChatMessage, ToolPart } from '../../src/shared/types';
import { kindsFor } from '../../webview/src/start/remarks';

const noon = new Date(2027, 0, 5, 12).getTime();
const at = (from = noon) => {
  let now = from;
  const f = new Feelings(() => now);
  return { f, wait: (ms: number) => (now += ms), many: (n: number, what: Parameters<Feelings['feel']>[0]) => Array.from({ length: n }, () => f.feel(what)) };
};

describe('how he feels', () => {
  it('good and bad events add up, and fade by half in ten minutes', () => {
    const a = at();
    expect(a.f.feeling).toBe('calm');
    a.f.feel('ended well');
    expect(a.f.feeling).toBe('happy');
    a.many(5, 'ended well');
    expect(a.f.feeling).toBe('proud'); // 6
    a.wait(5 * 60_000);
    a.f.touch();
    expect(a.f.feeling).toBe('happy'); // 4.2
    a.wait(35 * 60_000);
    a.f.touch();
    expect(a.f.feeling).toBe('calm');
    a.many(3, 'failed');
    expect(a.f.feeling).toBe('down');
    a.wait(10 * 60_000);
    a.f.touch();
    expect(a.f.feeling).toBe('calm');
  });

  it('a pat cheers him up a little when he is down', () => {
    const a = at();
    a.many(3, 'failed');
    a.f.pat();
    a.f.pat();
    expect(a.f.feeling).toBe('calm');
  });

  it('five pats in a few seconds are too many, for twenty seconds', () => {
    const a = at();
    const pats = Array.from({ length: PATS }, () => (a.wait(500), a.f.pat()));
    expect(pats).toEqual(['liked', 'liked', 'liked', 'liked', 'enough']);
    expect(a.f.feeling).toBe('grumpy');
    expect(a.f.pat()).toBe('grumpy');
    a.wait(GRUMPY_MS);
    expect(a.f.feeling).not.toBe('grumpy');
    expect(a.f.pat()).toBe('liked');
    // Spread out they are welcome.
    for (let i = 0; i < 12; i++) expect((a.wait(PATS_MS / 3), a.f.pat())).toBe('liked');
  });

  it('is bored when nothing happens for ninety seconds, and sleepy after eleven', () => {
    const a = at();
    a.wait(BORED_MS + 1);
    expect(a.f.feeling).toBe('bored');
    a.f.touch();
    expect(a.f.feeling).toBe('calm');
    expect(at(new Date(2027, 0, 5, 22, 59).getTime()).f.feeling).toBe('calm');
    expect(at(new Date(2027, 0, 5, 23).getTime()).f.feeling).toBe('sleepy');
    expect(at(new Date(2027, 0, 5, 4, 59).getTime()).f.feeling).toBe('sleepy');
    expect(at(new Date(2027, 0, 5, 5).getTime()).f.feeling).toBe('calm');
  });

  it('the third failure in a row counts once, until something works again', () => {
    const a = at();
    expect(a.many(7, 'failed')).toEqual([false, false, true, false, false, false, false]);
    a.f.feel('ended'); // a turn that ended badly does not end the streak
    expect(a.many(3, 'failed')).toEqual([false, false, false]);
    a.f.feel('worked');
    expect(a.many(3, 'failed')).toEqual([false, false, true]);
    a.f.forget();
    expect(a.many(3, 'failed')).toEqual([false, false, true]);
  });
});

describe('what he learns of a change', () => {
  const user: ChatMessage = { id: 'u', sessionId: 's', role: 'user', createdAt: 1, parts: [] };
  const tool = (id: string, status: ToolPart['status'], more: Partial<ToolPart> = {}): ToolPart => ({ id, type: 'tool', tool: 'bash', callId: id, status, input: {}, ...more });
  const state = (activity: MoveState['activity'], tools: ToolPart[], sessionId = 's') => ({ sessionId, activity, messages: [user, { id: 'a', sessionId, role: 'assistant' as const, createdAt: 2, parts: tools }] });

  it('tools that worked and failed in the open turn, each once, and how it ended', () => {
    const a = state('busy', [tool('1', 'running'), tool('2', 'running')]), b = state('busy', [tool('1', 'error', { error: 'Exit code 2' }), tool('2', 'completed')]);
    expect(feltIn(a, b)).toEqual(['failed', 'worked']);
    expect(feltIn(b, { ...b, messages: [...b.messages] })).toEqual([]);
    expect(feltIn(b, { ...b, activity: 'idle' })).toEqual(['ended well']);
    const bad = state('busy', [tool('1', 'error')]);
    expect(feltIn(bad, { ...bad, activity: 'idle' })).toEqual(['ended']);
  });

  it('opening another session, a refusal, Stop and what a sub-agent does are no news', () => {
    const a = state('busy', [tool('1', 'running'), tool('2', 'running'), tool('3', 'running')]);
    const failed = (more: Partial<ToolPart> = {}) => [tool('1', 'error', more), tool('2', 'error', more), tool('3', 'error', more)];
    expect(feltIn(a, state('busy', failed(), 'other'))).toEqual([]);
    expect(feltIn(a, state('busy', failed({ error: 'The user rejected permission to use this tool' })))).toEqual([]);
    expect(feltIn(a, state('busy', failed({ parentCallId: 'agent' })))).toEqual([]);
    expect(feltIn(a, state('idle', failed({ error: 'x' })))).toEqual(['ended']);
    expect(feltIn({ ...a, activity: 'idle' }, state('idle', failed()))).toEqual([]);
  });
});

describe('which lines go with a mood', () => {
  const friday = new Date(2027, 0, 8, 12).getTime();
  it('the meme lines only when they are on, and never when things go badly', () => {
    for (const f of ['calm', 'happy', 'proud', 'down', 'grumpy', 'bored', 'sleepy'] as const) {
      expect(kindsFor(f, friday, false)).not.toContain('meme');
      expect(kindsFor(f, friday, true).includes('meme')).toBe(f !== 'down' && f !== 'grumpy');
      expect(kindsFor(f, friday, false).includes('friday')).toBe(f !== 'down' && f !== 'grumpy');
      expect(kindsFor(f, noon, true)).not.toContain('friday');
    }
  });
});
