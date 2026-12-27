/** How he turns up: when a session opens, or when he is switched on. */
import { hands } from '../moves';
import type { Act } from './index';
import { GREEN, GREY, GROUND, Group, LEAF, PAPER, RED, Vector3, YELLOW, arc, at, clamp, drop, env, go, mix, pop, rand, rise } from './kit';

/** This far down nothing of him shows. */
const DOWN = 2.75;

const climb: Act = {
  id: 'climb',
  secs: 4,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const peek = go(u, 0.7, 1.05), up = go(u, 2.5, 2.95), grip = 1 - go(u, 2.75, 3.05);
    e.y = -DOWN + (DOWN - 1.02) * peek + 1.02 * up - 0.09 * arc(u, 2.2, 2.55);
    p.lift += 0.26 * arc(u, 2.65, 3.1);
    p.squash += -0.13 * arc(u, 3.05, 3.35) + 0.08 * arc(u, 2.5, 2.9);
    // His hands stay on the edge while the rest of him moves.
    const edge = -0.93 - e.y;
    hands(p, grip, [-1.06, edge, 0.78], [1.06, edge, 0.78]);
    p.yaw = mix(p.yaw, 0, 1);
    e.gx = at(u, 1.2, 1.7) ? -1 : at(u, 1.7, 2.2) ? 1 : 0;
    e.gy = 0;
    e.shade = up;
    e.face = u > 3 ? 'happy' : 'idle';
  },
  make: (k) => () => {
    if (k.crossed(3.06)) k.puff(0, GROUND + 0.08, 0.8, 8);
  },
};

const switchOn: Act = {
  id: 'switchOn',
  secs: 2.6,
  mood: 'idle',
  pose(u, p, e) {
    p.yaw = mix(p.yaw, 0, 1 - go(u, 1.8, 2.4));
    p.lift += 0.1 * arc(u, 1.2, 1.5);
    e.face = u < 1 ? 'sleepy' : u < 1.9 ? 'waiting' : 'happy';
    e.shade = go(u, 0.5, 0.8);
  },
  make(k) {
    // As an old screen does: a dot, a line, the whole picture.
    const b = k.rig.buddy, g = k.group(), line = k.slab(2.4, 0.06, 0.02, 0.03, k.flat('#ffffff', 0.99), 0, 0, 1.2, g);
    k.restore(() => b.scale.set(1, 1, 1));
    return (u) => {
      const wide = go(u, 0.12, 0.42), open = pop(u, 0.45, 0.4), first = u < 0.45;
      b.scale.set(first ? 0.001 : mix(1.15, 1, clamp(open, 0, 1)), first ? 0.001 : Math.max(0.02, open), 1);
      b.position.y = mix(-0.05, b.position.y, clamp(open, 0, 1));
      line.visible = u < 0.85;
      line.scale.x = Math.max(0.04, wide);
      (line.material as unknown as { opacity: number }).opacity = 1 - go(u, 0.5, 0.8);
    };
  },
};

const lift: Act = {
  id: 'lift',
  secs: 5.4,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const rise = go(u, 0.1, 1.2);
    e.y = -DOWN * (1 - rise);
    p.yaw = mix(p.yaw, 0, 1 - go(u, 4.6, 5.2));
    const hi = env(u, 2.6, 2.85, 3.5, 3.8);
    hands(p, hi, [-0.94, -0.3, 0.25], [1.0 + Math.sin(u * 13) * 0.1, 0.62, 0.35]);
    p.squash -= 0.05 * arc(u, 1.15, 1.4);
    e.face = u > 2.4 && u < 4.2 ? 'happy' : undefined;
    e.gx = 0;
    e.gy = 0;
    e.shade = go(u, 4.2, 5);
  },
  make(k) {
    const g = k.group(), steel = k.std('#7a8496', 0.4), door = k.std('#aeb7c6', 0.35);
    k.slab(0.24, 2.7, 0.5, 0.06, steel, -1.36, 0.28, 0.95, g);
    k.slab(0.24, 2.7, 0.5, 0.06, steel, 1.36, 0.28, 0.95, g);
    k.slab(2.96, 0.3, 0.5, 0.08, steel, 0, 1.7, 0.95, g);
    k.box(2.6, 2.7, 0.04, k.flat('#1b1f28'), 0, 0.28, -1.15, g);
    const lamp = k.disc(0.09, k.flat(RED, 0.99), 0, 1.7, 1.22, g);
    const doors = [-1, 1].map((s) => {
      const d = k.slab(1.24, 2.56, 0.06, 0.02, door, s * 0.62, 0.26, 1.12, g);
      k.box(0.03, 2.4, 0.02, k.std('#8b95a6'), -s * 0.58, 0, 0.04, d);
      return d;
    });
    return (u) => {
      const rise = go(u, 0.1, 1.2), open = go(u, 1.5, 2.2), sink = go(u, 4, 5);
      g.position.y = -3.1 * (1 - rise) - 3.1 * sink;
      doors.forEach((d, i) => {
        const s = i ? 1 : -1;
        d.position.x = s * mix(0.62, 1.31, open);
        d.scale.x = mix(1, 0.06, open);
      });
      (lamp.material as unknown as { color: { set(c: string): void } }).color.set(u > 1.4 ? GREEN : RED);
      if (k.crossed(1.42)) k.emit('note', { x: 0.4, y: 1.7, z: 1.3, vy: 0.4, ttl: 0.8, size: 0.3, color: YELLOW });
    };
  },
};

const popWave: Act = {
  id: 'popWave',
  secs: 3.4,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const up = pop(u, 0.1, 0.75), w = env(u, 0.85, 1.1, 2.5, 2.9);
    e.y = -DOWN * (1 - up);
    p.squash += 0.1 * arc(u, 0.1, 0.5) - 0.1 * arc(u, 0.6, 0.9);
    hands(p, w, [-0.98, -0.28, 0.25], [1.1 + Math.sin(u * 13) * 0.16, 0.74, 0.35]);
    p.roll += -0.09 * w;
    e.face = u > 0.6 ? 'happy' : 'excited';
    e.shade = clamp(up, 0, 1);
  },
  make: (k) => () => {
    if (k.crossed(0.4)) k.puff(0, GROUND + 0.05, 0.9, 8);
  },
};

const spring: Act = {
  id: 'spring',
  secs: 4.2,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const y = bob(u);
    e.y = u < 0.35 ? -DOWN * (1 - drop(u, 0, 0.35)) : Math.max(0, y);
    p.squash += u > 0.35 ? clamp(-Math.max(0, -y) * 0.5 + Math.max(0, y) * 0.14, -0.2, 0.12) : 0.1;
    hands(p, clamp(Math.max(0, y) * 1.6, 0, 1), [-1.1, 0.4, 0.2], [1.1, 0.4, 0.2]);
    p.earDroop = mix(p.earDroop, -clamp(y, -1, 1) * 0.5, 0.8);
    e.face = u < 3.2 ? 'excited' : 'happy';
    e.shade = 1 - clamp(y, 0, 1);
  },
  make(k) {
    const g = k.group(), coils = [0, 1, 2, 3, 4].map((i) => k.ring(0.42, 0.055, k.std(i % 2 ? '#8b95a6' : '#c3cad6', 0.35), 0, 0, 0.15, g));
    return (u) => {
      const y = Math.max(0, bob(u));
      coils.forEach((c, i) => {
        c.visible = y > 0.05 && u > 0.2;
        c.position.y = GROUND + 0.04 + (y * (i + 0.5)) / 5;
        c.rotation.x = Math.PI / 2 - 0.2 * clamp(y * 2, 0, 1);
      });
    };
  },
};
const bob = (u: number): number => (u < 0.35 ? 0 : 0.95 * Math.exp(-(u - 0.35) * 1.15) * Math.sin((u - 0.35) * 7.4));

const sproutIn: Act = {
  id: 'sproutIn',
  secs: 5.4,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const up = pop(u, 2.2, 0.8);
    e.y = -DOWN * (1 - up) + 0.02;
    p.yaw = mix(p.yaw, 0, 1 - go(u, 4.8, 5.3));
    const look = env(u, 3.2, 3.5, 4.2, 4.5);
    p.pitch = mix(p.pitch, -0.16, look);
    if (look > 0.4) {
      e.gx = 0;
      e.gy = -1;
    }
    p.squash += -0.1 * arc(u, 2.75, 3.1);
    e.face = u < 3 ? 'sleepy' : u < 3.7 ? 'waiting' : 'happy';
    e.shade = clamp(up, 0, 1);
  },
  make(k) {
    const g = k.group(), ant = k.rig.antenna, top = new Vector3();
    k.restore(() => (ant.visible = true));
    const stem = k.rod(0.045, 0.06, 1, k.std(LEAF), 0, 0.5, 0, g);
    const leaves = [-1, 1].map((s) => {
      const p = new Group();
      g.add(p);
      const l = k.ball(0.3, k.std(s > 0 ? '#6fd07f' : LEAF), s * 0.28, 0.02, 0, p);
      l.scale.set(1, 0.24, 0.55);
      l.rotation.z = s * 0.3;
      return p;
    });
    return (u) => {
      const tall = pop(u, 0.1, 0.9) * 0.62, wide = pop(u, 0.75, 0.6), small = 1 - go(u, 4.3, 4.8), sway = Math.sin(u * 5) * 0.12 * env(u, 1.2, 1.5, 2.2, 2.5);
      // It turns out to grow on his head.
      const onHim = u > 2.2;
      if (onHim) k.rig.torso.localToWorld(top.set(0, 0.9, 0));
      g.position.set(0, onHim ? Math.max(GROUND, top.y) : GROUND, 0.1);
      ant.visible = u > 4.5;
      stem.scale.y = Math.max(0.01, tall * small);
      stem.position.y = (tall * small) / 2;
      leaves.forEach((l, i) => {
        l.position.y = tall * small;
        l.scale.setScalar(Math.max(0.01, wide * small));
        l.rotation.z = sway * (i ? 1 : -1);
      });
      g.rotation.z = sway * 0.5;
      g.visible = small > 0.02;
      if (k.crossed(2.3)) k.puff(0, GROUND + 0.05, 0.9, 8, '#a58c6d');
    };
  },
};

/** Piece by piece from above: feet, body, ears, antenna, hands. */
const buildUp: Act = {
  id: 'buildUp',
  secs: 3.8,
  mood: 'idle',
  pose(u, p, e) {
    p.yaw = mix(p.yaw, 0, 1 - go(u, 3.1, 3.6));
    e.face = u < 2.2 ? 'sleepy' : u < 2.7 ? 'waiting' : 'happy';
    p.squash += -0.09 * arc(u, 0.9, 1.2) - 0.05 * arc(u, 1.75, 1.95);
    p.lift += 0.16 * arc(u, 2.6, 3);
    e.shade = go(u, 0.2, 0.8);
    p.earDroop = mix(p.earDroop, 0, 1);
  },
  make(k) {
    const { torso, squish, handL, handR } = k.rig, feet = squish.children.filter((c) => c !== torso);
    // body, face, ears, antenna, hands: each comes down in its turn and clicks into place.
    const steps: [typeof feet, number][] = [
      [[feet[0]], 0.1],
      [[feet[1]], 0.3],
      [torso.children.slice(0, 2), 0.6],
      [torso.children.slice(2, 4), 1.15],
      [[torso.children[4]], 1.4],
      [[handL, handR], 1.65],
    ];
    const parts = steps.flatMap(([os, t]) => os.map((o) => ({ o, t })));
    k.restore(() =>
      parts.forEach(({ o }) => {
        o.visible = true;
        if (!feet.includes(o) && o !== handL && o !== handR) o.position.y = home.get(o)!;
      }),
    );
    const home = new Map(parts.map(({ o }) => [o, o.position.y]));
    return (u) => {
      for (const { o, t } of parts) {
        const f = clamp((u - t) / 0.3, 0, 1), off = 1.9 * (1 - f * f) + (f === 1 ? 0.12 * arc(u, t + 0.3, t + 0.48) : 0);
        o.visible = f > 0;
        // Hands and feet are set anew each frame, the rest stays where it is put.
        if (feet.includes(o) || o === handL || o === handR) o.position.y += off;
        else o.position.y = home.get(o)! + off;
      }
      if (k.crossed(0.9)) {
        k.puff(0, GROUND + 0.08, 0.9, 8);
        k.rig.impulse(-1.1);
      }
      if (k.crossed(1.95)) k.burst('spark', 0, 0.6, 1.2, 7, k.accent, 1.5, 0.2);
    };
  },
};

const parcel: Act = {
  id: 'parcel',
  secs: 5.6,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const out = pop(u, 2.3, 0.7), step = go(u, 4.1, 4.7);
    e.y = -2.6 * (1 - out) + 0.5 * out * (1 - step);
    p.lift += 0.24 * arc(u, 4.05, 4.6);
    p.squash += 0.09 * arc(u, 2.3, 2.7) - 0.1 * arc(u, 4.65, 4.95);
    hands(p, env(u, 2.35, 2.55, 3.7, 4), [-1.0, 0.72, 0.25], [1.0, 0.72, 0.25]);
    e.face = u < 3.9 ? 'excited' : 'happy';
    e.shade = step;
    p.yaw = mix(p.yaw, 0, 1 - go(u, 5, 5.5));
  },
  make(k) {
    const g = k.group(), card = k.std('#c89b66', 0.85), dark = k.std('#a87e4e', 0.85);
    // Four sides, so he stands in it.
    k.box(2.5, 1.12, 0.08, card, 0, 0.56, 1.5, g);
    k.box(2.5, 1.12, 0.08, dark, 0, 0.56, -1.2, g);
    [-1, 1].forEach((s) => k.box(0.08, 1.12, 2.7, dark, s * 1.21, 0.56, 0.15, g));
    k.box(0.34, 1.13, 0.02, k.std(PAPER), 0, 0.56, 1.55, g);
    k.box(0.5, 0.3, 0.02, k.std(PAPER), 0.78, 0.36, 1.55, g);
    k.box(0.34, 0.05, 0.02, k.flat(GREY), 0.78, 0.42, 1.565, g);
    k.box(0.22, 0.05, 0.02, k.flat(GREY), 0.72, 0.32, 1.565, g);
    const flaps = [-1, 1].map((s) => {
      const p = new Group();
      p.position.set(s * 1.25, 1.12, 0.15);
      g.add(p);
      k.box(1.25, 0.06, 2.78, card, -s * 0.62, 0, 0, p);
      return p;
    });
    return (u) => {
      const up = rise(u, 0.1), gone = go(u, 4.7, 5.3), shake = env(u, 1.1, 1.3, 2, 2.25), open = pop(u, 2.25, 0.35);
      g.position.set(Math.sin(u * 34) * 0.03 * shake, GROUND - 1.5 * (1 - up) - 1.6 * gone + 0.06 * Math.abs(Math.sin(u * 17)) * shake, -0.1);
      g.rotation.z = Math.sin(u * 30) * 0.025 * shake;
      flaps.forEach((f, i) => (f.rotation.z = (i ? -1 : 1) * 2.2 * open));
      if (k.crossed(2.35)) for (let i = 0; i < 12; i++) k.emit('bit', { x: rand(-0.7, 0.7), y: 0.2, z: 1.2, vx: rand(-1.5, 1.5), vy: rand(1.6, 2.9), gravity: 4.4, ttl: 1.2, size: rand(0.13, 0.2), spin: rand(-7, 7), color: ['#ff9ad5', '#ffd166', '#7df29a', '#6cc8ff', '#ffffff'][i % 5] });
    };
  },
};
export const ARRIVALS: Act[] = [popWave, climb, spring, parcel, lift, buildUp, sproutIn, switchOn];
