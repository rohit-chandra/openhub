import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MOVE_SECONDS } from '../../src/shared/moveNames';
import { JUGGLE, freshExtra, juggledBall, jugglingHand, movePose } from '../../webview/src/avatar/moves';
import type { Pose } from '../../webview/src/avatar/moves';
import { ANGEL, MAN_DONE, RADII, ballAt, manArea, manHeights, takenAt, wingsAt } from '../../webview/src/start/man';
import { COL, Pile } from '../../webview/src/start/pile';
import { SnowPlay } from '../../webview/src/start/play';
import type { PlayGround } from '../../webview/src/start/play';

const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const area = (p: Pile): number => p.h.reduce((s, v) => s + v * COL, 0);
const drift = (minutes = 12, width = 700): Pile => {
  const p = new Pile(seeded());
  p.resize(width);
  p.fall(minutes * 60);
  return p;
};

describe('snow that is taken and comes back', () => {
  it('takes as much as is asked for, from there only, and never all of it', () => {
    const p = drift(), was = p.h.slice(), all = area(p);
    expect(p.take(300, 60, 500)).toBeCloseTo(500, 5);
    expect(all - area(p)).toBeCloseTo(500, 5);
    expect(p.h.every((v, i) => v >= 0 && (Math.abs(i * COL - 300) < 66 || v === was[i]))).toBe(true);
    expect(p.take(300, 20, 1e6)).toBeLessThan(1500);
    expect(p.at(300)).toBeGreaterThan(0);
    expect(new Pile().take(10, 10, 10)).toBe(0);
  });
  it('gives it back as a heap', () => {
    const p = drift(), all = area(p);
    p.give(300, 7, 40);
    expect(area(p) - all).toBeCloseTo(40, 5);
    expect(p.sliding).toBeGreaterThan(0);
  });
});

describe('building a snowman', () => {
  it('no ball ever jumps, and each ends on its place on the one below', () => {
    const b = { x: 0, y: 0, r: 0, spin: 0 };
    for (const size of [0.72, 1]) for (let i = 0; i < 3; i++) {
      let last: typeof b | undefined;
      for (let u = 0; u <= MAN_DONE; u += 1 / 60) {
        const now = { ...ballAt(u, i, size, b) };
        if (last && now.r > 1) expect(Math.hypot(now.x - last.x, now.y - last.y), `ball ${i} at ${u}`).toBeLessThan(3);
        if (last) expect(now.r).toBeGreaterThanOrEqual(last.r - 1e-9);
        last = now;
      }
      expect(last!.y).toBeCloseTo(manHeights(size)[i], 3);
      expect(last!.r).toBeCloseTo(RADII[i] * size, 3);
    }
    expect([takenAt(0), takenAt(MAN_DONE)]).toEqual([0, 1]);
  });
});

describe('his play in the snow', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  function field(x = 300, minutes = 12, width = 700) {
    const pile = drift(minutes, width), log: string[] = [], free = { now: true };
    const g: PlayGround = {
      pile, him: () => x, light: () => false,
      act: (m) => (log.push(m), true),
      clear: () => free.now,
      hop: (dx) => void log.push(`hop ${dx}`),
      before: (on) => void log.push(`before ${on}`),
      piece: (_x, _up, r) => void log.push(`piece ${r > 0}`),
      puff: () => undefined,
      ball: (from, up, vx, vy, r) => void log.push(`ball ${JSON.stringify({ from, up, vx, vy, r })}`),
      changed: () => undefined,
      tell: (w) => void log.push(w),
    };
    const p = new SnowPlay(g);
    const run = (s: number, from = 0) => {
      for (let t = from; t <= s; t += 1 / 60) {
        p.frame(performance.now());
        vi.advanceTimersByTime(1000 / 60);
      }
    };
    return { free, pile, p, log, run, count: (w: string) => log.filter((l) => l.startsWith(w)).length };
  }

  it('does nothing without enough snow, room or his consent', () => {
    expect(field(300, 1).p.begin(0)).toBeUndefined();
    expect(field(20).p.begin(0, 'angel')).toBeUndefined();
    const f = field();
    const no = new SnowPlay({ ...(f.p as unknown as { g: PlayGround }).g, act: () => false });
    expect([no.begin(0), no.live, no.state.man]).toEqual([undefined, false, undefined]);
  });

  it('a snowman is made of the snow he stands in, all of it accounted for', () => {
    const f = field(), all = area(f.pile);
    expect(f.p.begin(performance.now(), 'man')).toBe('man');
    expect(f.log).toEqual(['packRight']);
    f.run(MAN_DONE + 0.1);
    const { man } = f.p.state;
    expect(man).toMatchObject({ done: true });
    expect(all - area(f.pile)).toBeCloseTo(manArea(man!.size), 0);
    expect(f.log).toContain('manUp');
    expect(f.p.live).toBe(false);
    // One at a time.
    expect(f.p.begin(performance.now(), 'man')).toBeUndefined();
  });
  it('never stands on words: he does not build it there, and it falls when words come to be there', () => {
    const f = field();
    f.free.now = false;
    expect(f.p.begin(performance.now(), 'man')).toBeUndefined();
    f.free.now = true;
    f.p.begin(performance.now(), 'man');
    f.run(MAN_DONE + 0.1);
    f.p.room();
    expect(f.p.state.man).toBeTruthy();
    f.free.now = false;
    f.p.room();
    expect(f.p.state.man).toBeUndefined();
  });
  it('is smaller when there is less snow', () => {
    const f = field(300, 4);
    f.p.begin(performance.now(), 'man');
    expect(f.p.state.man!.size).toBeLessThan(0.95);
  });

  it('the snowman falls ball by ball when the snow under it breaks, and not when it breaks beside it', () => {
    const f = field();
    f.p.begin(performance.now(), 'man');
    f.run(MAN_DONE + 0.1);
    const c = Math.round(f.p.state.man!.x / COL);
    f.p.broke((i) => i < c - 6);
    expect(f.p.state.man).toBeTruthy();
    f.p.broke((i) => Math.abs(i - c) < 8);
    expect(f.p.state.man).toBeUndefined();
    expect([f.count('piece'), f.count('manDown')]).toEqual([3, 1]);
  });

  it('an angel: he lies, sweeps, jumps clear of it, and it breaks where the snow breaks', () => {
    const f = field();
    expect(f.p.begin(performance.now(), 'angel')).toBe('angel');
    f.run(ANGEL.lands + 0.1);
    expect(f.log).toContain('hop 52');
    expect(f.log.at(-1)).toBe('angel');
    const { angel } = f.p.state;
    expect(angel!.k).toBeGreaterThan(0.95);
    const c = Math.round(angel!.x / COL);
    f.p.broke((i) => i < c);
    expect(f.p.state.angel!.whole).toBeCloseTo(0.5, 1);
    f.p.broke(() => true);
    expect(f.p.state.angel).toBeUndefined();
  });
  it('jumps to the side with room', () => {
    const f = field(600);
    f.p.begin(performance.now(), 'angel');
    f.run(ANGEL.lands);
    expect(f.log).toContain('hop -52');
  });
  it('fresh snow fills the angel again', () => {
    const f = field();
    f.p.begin(performance.now(), 'angel');
    f.run(ANGEL.lands + 0.1);
    f.p.snowed(200);
    expect(f.p.state.angel).toBeTruthy();
    f.p.snowed(300);
    expect(f.p.state.angel).toBeUndefined();
  });

  it('a snowball always comes down in the drift, clear of the snowman and the angel, and never flies high', () => {
    const random = seeded(3);
    for (let i = 0; i < 200; i++) {
      const w = 260 + random() * 700, x = 40 + random() * (w - 80), f = field(x, 12, w);
      if (!f.p.begin(performance.now(), 'throw', random)) continue;
      vi.advanceTimersByTime(MOVE_SECONDS.tossRight * 1000);
      const b = JSON.parse(f.log.find((l) => l.startsWith('ball'))!.slice(5)) as { from: number; up: number; vx: number; vy: number };
      let [bx, up, v] = [b.from, b.up, -b.vy], top = 0;
      while (up > f.pile.at(bx) || v > 0) {
        v -= 1250 / 240;
        up += v / 240;
        bx += b.vx / 240;
        top = Math.max(top, up);
        expect(bx > 0 && bx < f.pile.width, `leaves the drift from ${x} of ${w}`).toBe(true);
      }
      expect(Math.abs(bx - x)).toBeGreaterThan(50);
      expect(top).toBeLessThan(120);
    }
  });

  it('picked up in the middle of it, he leaves nothing half done; at the end all of it goes', () => {
    const f = field();
    f.p.begin(performance.now(), 'man');
    f.run(2);
    f.p.cancel();
    expect([f.p.live, f.p.state.man]).toEqual([false, undefined]);
    f.p.begin(performance.now(), 'throw');
    f.p.end();
    f.p.clear();
    vi.advanceTimersByTime(3000);
    expect(f.count('ball')).toBe(0);
    expect(f.count('manDown')).toBe(0);
  });
});

describe('his moves', () => {
  const pose = (): Pose => ({ yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0, lx: -1, ly: -0.28, lz: 0.22, rx: 1, ry: -0.28, rz: 0.22, rRotZ: 0 });
  const NEW = ['snowAngel', 'tossLeft', 'tossRight', 'packLeft', 'packRight', 'cry', 'juggle', 'hum', 'proud', 'sigh', 'bored'] as const;

  it('no hand goes through his body, and nothing jumps from one picture to the next', () => {
    for (const name of NEW) {
      let last: { p: Pose; x: number; spin: number; tilt: number } | undefined;
      for (let u = 0; u <= MOVE_SECONDS[name]; u += 1 / 60) {
        const p = pose(), e = freshExtra();
        movePose(name, u, p, e);
        // The body is about 1 wide at the hands' height, and slimmer above it.
        for (const [x, y, z] of [[p.lx, p.ly, p.lz], [p.rx, p.ry, p.rz]]) expect((x / 0.9) ** 2 + (y / 0.9) ** 2 + (z / 0.9) ** 2, `${name} at ${u.toFixed(2)}: ${[x, y, z].map((v) => v.toFixed(2))}`).toBeGreaterThan(1);
        const now = { p, x: e.x, spin: e.spin, tilt: e.tiltX };
        if (last) {
          // The pose eases towards these; where he stands and how he leans does not.
          expect(Math.abs(now.x - last.x) + Math.abs(now.tilt - last.tilt), `${name} at ${u}`).toBeLessThan(0.06);
          expect(Math.abs(p.squash - last.p.squash), `${name} at ${u}`).toBeLessThan(0.05);
        }
        last = now;
      }
    }
  });
  it('left is right in a mirror', () => {
    for (const [l, r] of [['packLeft', 'packRight'], ['tossLeft', 'tossRight']] as const) for (const u of [0.4, 0.9, 1.1, 1.6]) {
      const a = pose(), b = pose(), ea = freshExtra(), eb = freshExtra();
      movePose(l, u, a, ea);
      movePose(r, u, b, eb);
      expect([a.yaw, a.roll, a.lx, a.ly, a.lz, a.rx, ea.x, a.squash].map((v) => +v.toFixed(6) + 0)).toEqual([-b.yaw, -b.roll, -b.rx, b.ry, b.rz, -b.lx, -eb.x, b.squash].map((v) => +v.toFixed(6) + 0));
    }
  });
  it('the balls go round without a jump, are caught where a hand is, and stay clear of his eyes', () => {
    const at = { x: 0, y: 0 };
    for (let i = 0; i < 3; i++) {
      let last: { x: number; y: number } | undefined;
      for (let u = 0.3; u < MOVE_SECONDS.juggle; u += 1 / 120) {
        juggledBall(u, i, at);
        if (last) expect(Math.hypot(at.x - last.x, at.y - last.y), `ball ${i} at ${u.toFixed(2)}`).toBeLessThan(0.13);
        // His eyes are about 0.35 to either side and 0.35 up.
        expect(Math.abs(at.y - 0.35) < 0.25 && Math.abs(at.x) < 0.55, `ball ${i} at ${u.toFixed(2)}: ${at.x}, ${at.y}`).toBe(false);
        last = { ...at };
      }
    }
    for (let n = 0; n < JUGGLE.throws; n++) {
      const u = JUGGLE.from + n * JUGGLE.beat + JUGGLE.flight + 0.001, h = 1 - (n % 2), [x, y] = jugglingHand(u, h);
      juggledBall(u, n % 3, at);
      expect(Math.hypot(at.x - (h ? -x : x), at.y - y - 0.22), `throw ${n}`).toBeLessThan(0.15);
    }
  });
  it('his arms sweep three times', () => {
    let peaks = 0;
    for (let u = 0; u < 4; u += 0.02) if (wingsAt(u) > 0.9 && wingsAt(u) >= wingsAt(u - 0.02) && wingsAt(u) > wingsAt(u + 0.02)) peaks++;
    expect(peaks).toBe(3);
  });
});
