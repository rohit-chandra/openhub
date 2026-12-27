import { Group, Scene } from 'three';
import { describe, expect, it } from 'vitest';
import { windAt } from '../../src/shared/wind';
import { WIND_SPEED, WindScarf } from '../../webview/src/avatar/windScarf';

const SEEDS = [5, 77, 1234, 40_001];

describe('the wind', () => {
  it('never jumps, dies down before it turns, and blows both ways', () => {
    for (const seed of SEEDS) {
      let was = windAt(0, seed), left = 0, right = 0, turns = 0, strongest = 0;
      const frames = 30 * 60 * 60;
      for (let i = 1; i < frames; i++) {
        const u = windAt((i * 1000) / 60, seed);
        // A sixtieth of a second: under two hundredths of a full wind.
        expect(Math.abs(u - was)).toBeLessThan(0.02);
        if (u * was < 0) turns++;
        if (u < 0) left++;
        else right++;
        strongest = Math.max(strongest, Math.abs(u));
        was = u;
      }
      expect(Math.min(left, right) / frames, `seed ${seed}`).toBeGreaterThan(0.2);
      expect(turns, 'turns in half an hour').toBeGreaterThan(10);
      expect(turns).toBeLessThan(90);
      expect(strongest).toBeGreaterThan(0.85);
      expect(strongest).toBeLessThan(1.15);
    }
  });

  it('is the same for whoever asks at the same moment, and another one in another view', () => {
    expect(windAt(12_345, 9)).toBe(windAt(12_345, 9));
    expect(windAt(12_345, 9)).not.toBe(windAt(12_345, 900));
  });
});

describe('his scarf in the wind', () => {
  const dress = () => {
    const scene = new Scene(), torso = new Group();
    scene.add(torso);
    return { scene, torso, scarf: new WindScarf(scene, torso) };
  };
  /** So many seconds of the same wind, 1 the strongest. @returns the long end, on average over the last second */
  const settle = (wind: number, fps = 60, seconds = 9) => {
    const { scarf } = dress();
    let x = 0, y = 0;
    for (let i = 0; i < seconds * fps; i++) {
      scarf.update(1 / fps, wind * WIND_SPEED, true);
      if (i >= (seconds - 1) * fps) {
        x += scarf.ends[0].x / fps;
        y += scarf.ends[0].y / fps;
      }
    }
    return { x, y };
  };

  it('hangs down without wind, lifts as it grows, and streams to the side it blows to', () => {
    const calm = settle(0), breeze = settle(0.45), gale = settle(1);
    expect(Math.abs(calm.x)).toBeLessThan(0.6);
    expect(calm.y).toBeLessThan(-0.9);
    expect(breeze.y).toBeGreaterThan(calm.y + 0.05);
    expect(gale.y).toBeGreaterThan(breeze.y + 0.2);
    expect(gale.x).toBeGreaterThan(1.6);
    // The other way round it is the same.
    expect(settle(-1).x).toBeLessThan(-1.6);
  });

  it('looks the same whatever the frame rate', () => {
    for (const wind of [0.5, 0.9]) {
      const [slow, fast] = [settle(wind, 30), settle(wind, 144)];
      expect(Math.abs(slow.x - fast.x)).toBeLessThan(0.12);
      expect(Math.abs(slow.y - fast.y)).toBeLessThan(0.12);
    }
  });

  // 72,000 frames: 2 to 4 s, and once 23 on a slow Mac.
  it('never tears, jerks or goes through the message box in ten minutes of gusts and uneven frames', () => {
    for (const uneven of [false, true]) {
      const { scarf } = dress();
      let ms = 0, seed = 7, was = scarf.ends.map((e) => e.clone());
      const worst = { low: Infinity, length: 0, flap: 0 };
      const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      while (ms < 600_000) {
        const dt = uneven ? 0.008 + random() * 0.03 : 1 / 60;
        ms += dt * 1000;
        scarf.update(dt, windAt(ms, 77) * WIND_SPEED, true);
        // The worst of every frame, looked at once: an `expect` for each took longer than the cloth.
        scarf.ends.forEach((e, i) => {
          // Not a number stays one through Math.min and Math.max, and fails below.
          worst.low = Math.min(worst.low, e.y);
          worst.length = Math.max(worst.length, Math.hypot(e.x, e.y + 0.3, e.z + 1));
          worst.flap = Math.max(worst.flap, e.distanceTo(was[i]) / dt);
        });
        was = scarf.ends.map((e) => e.clone());
      }
      expect(worst.low).toBeGreaterThan(-1.03);
      // Not longer than its cloth, from the knot at his neck.
      expect(worst.length).toBeLessThan(2.35);
      // Its fastest flap: he is about 15 px to a unit, so this is a few px in a frame.
      expect(worst.flap).toBeLessThan(22);
    }
  }, 120_000);

  it('comes off without leaving anything behind', () => {
    const { scene, torso, scarf } = dress();
    expect(scene.children.length + torso.children.length).toBe(4);
    scarf.dispose();
    expect([scene.children.length, torso.children.length]).toEqual([1, 0]);
  });
});
