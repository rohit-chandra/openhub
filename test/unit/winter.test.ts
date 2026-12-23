import { describe, expect, it } from 'vitest';
import { MOVE_NAMES, MOVE_SECONDS, Manners, isDance, moveAllowed } from '../../src/shared/avatarMoves';
import { inWinter, nextWinterChange, winterMove, winterMoveFor } from '../../src/shared/winter';
import { freshExtra, movePose } from '../../webview/src/avatar/moves';
import type { Pose } from '../../webview/src/avatar/moves';

const at = (y: number, m: number, d: number, h = 12) => new Date(y, m - 1, d, h).getTime();

describe('the winter look', () => {
  it('runs from December 15, 2026 to the end of February 28, 2027', () => {
    expect(inWinter(at(2026, 12, 14, 23))).toBe(false);
    expect(inWinter(at(2026, 12, 15, 0))).toBe(true);
    expect(inWinter(at(2027, 1, 20))).toBe(true);
    expect(inWinter(at(2027, 2, 28, 23))).toBe(true);
    expect(inWinter(at(2027, 3, 1, 0))).toBe(false);
    expect(inWinter(at(2027, 12, 20))).toBe(false);
  });

  it('knows when a window that stays open has to change', () => {
    expect(nextWinterChange(at(2026, 12, 14, 0))).toBe(at(2026, 12, 15, 0) - at(2026, 12, 14, 0));
    expect(nextWinterChange(at(2027, 2, 28, 0))).toBe(at(2027, 3, 1, 0) - at(2027, 2, 28, 0));
    expect(nextWinterChange(at(2027, 3, 1, 0))).toBeUndefined();
  });

  const state = (over: object = {}) => ({ engine: 'claude-code', sessionId: 's1', messages: [{}], background: { tasks: [] }, agentsWaitingSince: undefined, changes: { turns: [], session: [] }, ...over }) as unknown as Parameters<typeof winterMoveFor>[0];
  const files = (n: number, status = 'A') => ({ turns: [{ turnId: 't2', files: Array.from({ length: n }, (_, i) => ({ path: `${i}`, status })) }], session: [] });

  it('gives his winter moves their moments', () => {
    expect(winterMove('launch')).toBe('snowball');
    expect(winterMove('bigDance')).toBe('openGift');
    expect(winterMove('pratfall')).toBe('pratfall');
    const task = { tasks: [{ id: 't', kind: 'command', label: 'x', startedAt: 1 }] };
    expect(winterMoveFor(state(), state({ background: task }))).toBe('cocoa');
    expect(winterMoveFor(state({ background: task }), state({ background: { tasks: [...task.tasks, ...task.tasks] } }))).toBeUndefined();
    expect(winterMoveFor(state(), state({ sessionId: undefined, messages: [] }))).toBe('buildSnowman');
    expect(winterMoveFor(state(), state({ sessionId: 's2', background: task }))).toBeUndefined();
    expect(winterMoveFor(state(), state({ changes: files(5) }))).toBe('buildSnowman');
    expect(winterMoveFor(state(), state({ changes: files(4) }))).toBeUndefined();
    expect(winterMoveFor(state(), state({ changes: files(9, 'M') }))).toBeUndefined();
  });

  it('keeps the manners of the other moves', () => {
    expect(isDance('caneDance') && isDance('openGift')).toBe(true);
    expect(moveAllowed('caneDance', 'subtle')).toBe(false);
    expect(moveAllowed('cocoa', 'subtle')).toBe(true);
    expect(moveAllowed('cocoa', 'off')).toBe(false);
    const ctx = { setting: 'all' as const, turn: 't', reduced: true, busy: false };
    expect(new Manners().offer('cocoa', 0, ctx)).toBeUndefined();
  });

  it('starts and ends every winter move in his own pose', () => {
    const rest = (): Pose => ({ yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0, lx: -1, ly: -0.28, lz: 0.22, rx: 1, ry: -0.28, rz: 0.22, rRotZ: 0 });
    for (const m of MOVE_NAMES.slice(-6)) {
      for (const u of [0, MOVE_SECONDS[m]]) {
        const p = rest();
        const e = freshExtra();
        movePose(m, u, p, e);
        for (const k of Object.keys(p) as (keyof Pose)[]) expect(p[k], `${m} at ${u}: ${k}`).toBeCloseTo(rest()[k], 1);
        expect(Math.abs(e.x) + Math.abs(e.y) + Math.abs(Math.sin(e.spin)), `${m} at ${u}`).toBeLessThan(0.05);
      }
    }
  });
});
