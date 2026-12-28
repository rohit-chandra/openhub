import { describe, expect, it } from 'vitest';
import { BAR_REACH, barFor, barView, leftLabel, waitsUntil } from '../../src/shared/juiceBar';
import type { BarState } from '../../src/shared/juiceBar';
import { BAR, barTime } from '../../src/shared/moveNames';
import { OUTFITS, OUTFIT_LABELS, outfitFor, outfitName } from '../../src/shared/outfits';
import pkg from '../../package.json';

const MIN = 60_000, HOUR = 60 * MIN, said = Date.UTC(2026, 11, 27, 18, 0);
const chat = (error: string | undefined, over: Partial<BarState> = {}, cards: object[] = []): BarState =>
  ({ engine: 'claude-code', sessionId: 's', activity: 'idle', messages: [{ id: 'u', sessionId: 's', role: 'user', createdAt: said - MIN, parts: [] }, { id: 'a', sessionId: 's', role: 'assistant', createdAt: said - MIN, completedAt: said, parts: [], error }], replyTools: { backup: { cards } }, ...over }) as unknown as BarState;
const LIMIT = "You've hit your session limit. Try again in 3 hours 42 minutes";

describe('waitsUntil', () => {
  const end = said + 3 * HOUR + 42 * MIN;
  it('is the time the engine named, counted from when it was said', () => {
    expect(waitsUntil(chat(LIMIT), said + 1000)).toBe(end);
    // The chat is opened again an hour later: still the same time.
    expect(waitsUntil(chat(LIMIT), said + HOUR)).toBe(end);
  });
  it('is over when the time has come, also in a chat from last week', () => {
    expect(waitsUntil(chat(LIMIT), end)).toBeUndefined();
    expect(waitsUntil(chat(LIMIT), said + 7 * 24 * HOUR)).toBeUndefined();
  });
  it('is nothing without a limit, or without a time', () => {
    for (const e of [undefined, 'You have hit your weekly limit.', '529 overloaded', 'command failed']) expect(waitsUntil(chat(e), said + 1000)).toBeUndefined();
  });
  it('is over as soon as something goes on', () => {
    expect(waitsUntil(chat(LIMIT, { activity: 'busy' }), said + 1000)).toBeUndefined();
    const c = chat(LIMIT);
    expect(waitsUntil({ ...c, messages: [...c.messages, { id: 'u2', sessionId: 's', role: 'user', createdAt: said, parts: [] }] }, said + 1000)).toBeUndefined();
    expect(waitsUntil(chat(LIMIT, { sessionId: undefined }), said + 1000)).toBeUndefined();
  });
  it('goes by the card of this chat, not by one of another', () => {
    const card = { engine: 'claude-code', sessionId: 's', kind: 'limit', resetAt: said + HOUR };
    expect(waitsUntil(chat(LIMIT, {}, [card]), said + 1000)).toBe(said + HOUR);
    expect(waitsUntil(chat(LIMIT, {}, [{ ...card, sessionId: 'x' }, { ...card, engine: 'codex' }]), said + 1000)).toBe(end);
  });
});

describe('leftLabel', () => {
  it('never says less than is left', () => {
    const l = (ms: number) => leftLabel(said + ms, said);
    expect([l(1), l(MIN), l(MIN + 1), l(59 * MIN + 1), l(72 * MIN), l(65 * MIN), l(24 * HOUR), l(51 * HOUR), l(50 * HOUR + 1)]).toEqual(['1 min', '1 min', '2 min', '1h 00m', '1h 12m', '1h 05m', '1d 0h', '2d 3h', '2d 3h']);
  });
});

describe('barFor', () => {
  it('has the board on the side with more room, and leaves out what does not fit', () => {
    expect(barFor(5, 0.9)).toEqual({ left: true, right: true, board: -1 });
    expect(barFor(0.8, 5)).toEqual({ left: true, right: true, board: 1 });
    expect(barFor(1.1, 0.5)).toEqual({ left: false, right: false, board: -1 });
    expect(barFor(0.9, 0.5)).toEqual({ left: true, right: false, board: 0 });
    expect(barFor(0.5, 0.5)).toEqual({ left: false, right: false, board: 0 });
  });
  it('never needs more than there is', () => {
    for (let l = 0.5; l < 3; l += 0.07)
      for (let r = 0.5; r < 3; r += 0.07) {
        const [a, b] = barView(barFor(l, r));
        expect(a <= l + 1e-9 && b <= r + 1e-9, `${l} ${r}`).toBe(true);
      }
    expect(barView({ left: true, right: true, board: -1 })).toEqual([BAR_REACH.board, BAR_REACH.helper]);
  });
});

describe('barTime', () => {
  it('comes up once, has a round a minute, and rests in between without a jump', () => {
    expect(barTime(1)).toBe(1);
    expect(barTime(5)).toBe(5);
    for (const u of [12, 30, 61]) expect(barTime(u)).toBe(BAR.sipped);
    expect(barTime(BAR.round + BAR.up + 2)).toBeCloseTo(BAR.up + 2);
    for (let u = 0; u < 4 * 3600; u += 13.7) expect(barTime(u)).toBeLessThan(BAR.over);
  });
});

describe('outfits', () => {
  it('are the ones the setting offers', () => {
    const p = pkg.contributes.configuration as unknown as { properties?: Record<string, { enum?: string[] }> } | { properties: Record<string, { enum?: string[] }> }[];
    const all = Object.assign({}, ...(Array.isArray(p) ? p : [p]).map((x) => x.properties)) as Record<string, { enum?: string[] }>;
    expect(all['opencodeHub.avatar.outfit'].enum).toEqual(['none', ...OUTFITS]);
    expect(Object.keys(OUTFIT_LABELS)).toEqual([...OUTFITS]);
  });
  it('a project has its own only with the switch on, and "none" is a pick too', () => {
    expect(outfitName('ninja')).toBeUndefined();
    expect(outfitFor('chef', false, 'pirate')).toBe('chef');
    expect(outfitFor('chef', true, 'pirate')).toBe('pirate');
    expect(outfitFor('chef', true, undefined)).toBe('chef');
    expect(outfitFor('chef', true, 'none')).toBeUndefined();
    expect(outfitFor('none', true, 'ninja')).toBeUndefined();
  });
});
