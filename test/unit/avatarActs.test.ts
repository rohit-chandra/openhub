import { describe, expect, it } from 'vitest';
import { PARTS } from '../../src/shared/actTriggers';
import { ACT_NAMES, MOVE_SECONDS } from '../../src/shared/moveNames';
import { ACTS, actOf } from '../../webview/src/avatar/acts';
import { MAX_CREW, fitting, placeOf, reachOf } from '../../webview/src/avatar/acts/crew';
import { freshExtra, resetExtra } from '../../webview/src/avatar/moves';
import type { Pose } from '../../webview/src/avatar/moves';

const rest = (): Pose => ({ yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0, lx: -1, ly: -0.28, lz: 0.22, rx: 1, ry: -0.28, rz: 0.22, rRotZ: 0 });

describe('the animations with things of their own', () => {
  it('has one for every name, as long as the name says', () => {
    expect(ACTS.map((a) => a.id).sort()).toEqual([...ACT_NAMES].sort());
    for (const a of ACTS) expect(a.secs, a.id).toBe(MOVE_SECONDS[a.id]);
    expect(actOf('commit')).toBeUndefined();
  });
  it('gives a pose that is a number everywhere, and leaves him as he was at the end', () => {
    for (const a of ACTS) {
      const e = freshExtra();
      for (let u = 0; u <= a.secs; u += 1 / 60) {
        const p = rest();
        resetExtra(e);
        a.pose(u, p, e);
        for (const v of [...Object.values(p), e.x, e.y, e.spin, e.tiltX, e.tiltZ, ...e.feet.flatMap((f) => Object.values(f))]) expect(Number.isFinite(v), `${a.id} at ${u}`).toBe(true);
        expect(p.squash, `${a.id} at ${u}`).toBeGreaterThan(-0.6);
      }
      const p = rest();
      resetExtra(e);
      a.pose(a.secs, p, e);
      const turns = e.spin / (Math.PI * 2);
      expect(Math.abs(e.x) + Math.abs(e.y) + Math.abs(e.tiltX) + Math.abs(e.tiltZ) + Math.abs(turns - Math.round(turns)), a.id).toBeLessThan(0.06);
      expect(Math.abs(p.squash) + Math.abs(p.lift), a.id).toBeLessThan(0.03);
    }
  });
  it('is never cut where something is in the air: the parts lie inside their animation', () => {
    for (const [id, part] of Object.entries(PARTS) as [keyof typeof PARTS, { from?: number; until?: number }][]) {
      expect(part.from ?? 1, id).toBeLessThan(MOVE_SECONDS[id]);
      expect(part.until ?? 1, id).toBeLessThan(MOVE_SECONDS[id]);
    }
  });
});

describe('room for helpers', () => {
  it('takes as many as fit, on the side they stand', () => {
    expect([0, 0.6, 0.75, 1.1, 1.45, 1.8, 9].map(fitting)).toEqual([0, 0, 1, 2, 3, 4, MAX_CREW]);
    expect(reachOf(0)).toBe(0);
    expect(placeOf(2, 1)).toBe(-placeOf(2, -1));
  });
});
