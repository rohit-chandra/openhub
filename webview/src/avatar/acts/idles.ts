/** Small things to do while he waits for you: each a few quiet seconds, and he ends as he began. */
import { hands } from '../moves';
import type { Act } from './index';
import { BLUE, GREY, GROUND, Group, LEAF, PAPER, RED, Vector3, WOOD, YELLOW, arc, at, clamp, env, go, mix, pop, rand, sheet } from './kit';

const yawn: Act = {
  id: 'yawn',
  secs: 3.4,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.3, 1.1, 1.9, 2.5);
    p.squash += 0.09 * k - 0.05 * arc(u, 2.4, 2.9);
    p.pitch = mix(p.pitch, -0.2, k);
    p.roll += 0.06 * k;
    hands(p, k, [-0.98, -0.3, 0.2], [0.62, -0.12, 0.98]);
    p.earDroop = mix(p.earDroop, 0.5, k);
    e.face = k > 0.25 ? 'sleepy' : u > 2.4 && u < 2.9 ? 'waiting' : undefined;
  },
  make(k) {
    // His open mouth, on his face.
    const m = k.ball(0.17, k.flat('#5a2230'), 0, 0, 0, k.group(k.rig.torso));
    const t = k.ball(0.1, k.flat('#ff8fa8'), 0, -0.07, 0.03, m);
    t.scale.set(1.1, 0.6, 1);
    return (u) => {
      const o = env(u, 0.45, 1.1, 1.8, 2.3);
      m.visible = o > 0.03;
      m.position.set(0, -0.2, 1.05);
      m.scale.set(0.75 + 0.35 * o, Math.max(0.05, 1.25 * o), 0.35);
    };
  },
};

const stretch: Act = {
  id: 'stretch',
  secs: 3.6,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.3, 0.9, 2.3, 2.8), side = Math.sin((u - 0.9) * 3.4) * env(u, 0.9, 1.2, 2, 2.3);
    p.squash += -0.07 * arc(u, 0, 0.45) + 0.14 * k - 0.07 * arc(u, 2.7, 3.2);
    hands(p, k, [-0.5, 0.98, 0.2], [0.5, 0.98, 0.2]);
    p.roll += side * 0.17;
    p.pitch = mix(p.pitch, -0.1, k);
    e.feet[0].rx += 0.3 * k;
    e.feet[1].rx += 0.3 * k;
    e.face = k > 0.4 ? 'sleepy' : u > 2.7 ? 'happy' : undefined;
  },
};

const book: Act = {
  id: 'book',
  secs: 7,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.2, 0.55, 6.2, 6.6), laugh = env(u, 5, 5.1, 5.7, 5.9);
    hands(p, k, [-0.52, -0.3, 1.14], [0.52, -0.3, 1.14]);
    hands(p, arc(u, 2.6, 3.1) + arc(u, 4.2, 4.7), [-0.52, -0.3, 1.14], [0.1, -0.12, 1.3]);
    p.pitch = mix(p.pitch, 0.14, k);
    p.yaw = mix(p.yaw, 0, k);
    p.lift += 0.05 * Math.abs(Math.sin(u * 14)) * laugh;
    if (k > 0.5) {
      e.gx = ((u * 0.55) % 1) * 1.4 - 0.7;
      e.gy = 0.95;
      e.face = laugh > 0.4 ? 'happy' : 'idle';
    }
  },
  make(k) {
    const g = k.group(k.rig.torso), cover = k.std('#4c7bd9'), page = k.std(PAPER);
    for (const s of [-1, 1]) {
      const h = new Group();
      g.add(h);
      k.slab(0.56, 0.68, 0.04, 0.04, cover, s * 0.28, 0, -0.03, h);
      sheet(k, h, 0.52, 0.62).position.set(s * 0.27, 0, 0.012);
      h.rotation.y = s * -0.35;
    }
    const leaf = new Group();
    g.add(leaf);
    k.slab(0.5, 0.6, 0.012, 0.03, page, 0.26, 0, 0.03, leaf);
    return (u) => {
      const on = pop(u, 0.2, 0.4) * (1 - go(u, 6.2, 6.6));
      g.visible = on > 0.01;
      g.scale.setScalar(Math.max(0.01, on));
      g.position.set(0, -0.2, 1.3);
      g.rotation.x = -0.12;
      const f = go(u, 2.65, 3.1) || 0, f2 = go(u, 4.25, 4.7);
      const turn = u < 3.4 ? f : f2;
      leaf.visible = turn > 0 && turn < 1;
      leaf.rotation.y = -0.35 - turn * (Math.PI - 0.7);
    };
  },
};

const butterfly: Act = {
  id: 'butterfly',
  secs: 7,
  mood: 'idle',
  view: [0.6, 0.7],
  pose(u, p, e) {
    const f = fly(u), sits = env(u, 2.7, 2.9, 4.6, 4.8);
    const k = env(u, 0.3, 0.7, 6, 6.6);
    p.yaw = mix(p.yaw, clamp(f.x * 0.42, -0.7, 0.7), k * (1 - sits * 0.7));
    p.pitch = mix(p.pitch, -0.12, k);
    e.gx = clamp(f.x * 0.8, -1, 1) * k;
    e.gy = -0.95 * k;
    p.squash -= 0.015 * sits;
    e.face = sits > 0.5 ? 'happy' : 'idle';
    hands(p, env(u, 5, 5.3, 6, 6.4), [-0.98, -0.28, 0.25], [1.05 + Math.sin(u * 12) * 0.1, 0.62, 0.35]);
  },
  make(k) {
    const g = k.group(), v = new Vector3(), was = new Vector3();
    k.rod(0.035, 0.035, 0.3, k.std('#33405c'), 0, 0, 0, g).rotation.x = Math.PI / 2;
    const wings = [-1, 1].map((s) => {
      const w = new Group();
      g.add(w);
      const a = k.disc(0.24, k.flat('#ffa63d'), s * 0.22, 0, -0.06, w), b = k.disc(0.16, k.flat('#ffd166'), s * 0.17, 0, 0.16, w);
      for (const m of [a, b]) {
        m.rotation.x = -Math.PI / 2;
        m.material = k.keep((m.material as unknown as { clone(): typeof m.material }).clone() as never);
        (m.material as unknown as { side: number }).side = 2;
      }
      return w;
    });
    let beat = 0;
    return (u, dt) => {
      const f = fly(u), sits = env(u, 2.7, 2.9, 4.6, 4.8);
      k.rig.bulb.getWorldPosition(v);
      g.position.set(mix(f.x, v.x, sits), mix(f.y, Math.min(v.y + 0.16, 1.85), sits), mix(0.8, v.z + 0.1, sits));
      beat += dt * mix(30, 6, sits);
      const open = 0.5 + 0.5 * Math.sin(beat);
      wings.forEach((w, i) => (w.rotation.z = (i ? 1 : -1) * (0.15 + open * 1.15)));
      g.rotation.set(0.75, 0, clamp((was.x - g.position.x) * 6, -0.5, 0.5));
      was.copy(g.position);
      g.scale.setScalar(1.15);
    };
  },
};
/** Its way through the air: in from the right, a rest on his antenna, out to the left. */
function fly(u: number): { x: number; y: number } {
  const come = go(u, 0, 2.8), leave = go(u, 4.7, 6.9);
  return { x: 2.7 * (1 - come) - 3.2 * leave + Math.sin(u * 2.3) * 0.3 * (1 - come * (1 - leave)), y: 1.65 + 0.5 * leave + 0.22 * Math.sin(u * 3.7) };
}

const sit: Act = {
  id: 'sit',
  secs: 6.4,
  mood: 'idle',
  pose(u, p, e) {
    const k = pop(u, 0.3, 0.45) * (1 - go(u, 5.4, 5.9));
    e.y = -0.1 * k;
    p.squash -= 0.09 * k;
    p.lift += 0.12 * arc(u, 0.2, 0.5) + 0.14 * arc(u, 5.45, 5.85);
    for (const i of [0, 1]) {
      e.feet[i].z += 0.42 * k;
      e.feet[i].y += 0.2 * k + 0.05 * Math.sin(u * 3 + i * 2) * k;
      e.feet[i].x += (i ? 1 : -1) * 0.08 * k;
      e.feet[i].rx += -1.0 * k + 0.18 * Math.sin(u * 3 + i * 2) * k;
    }
    hands(p, clamp(k, 0, 1), [-1.05, -0.6, 0.1], [1.05, -0.6, 0.1]);
    p.pitch = mix(p.pitch, -0.08, clamp(k, 0, 1));
    p.yaw = mix(p.yaw, Math.sin(u * 0.9) * 0.3, clamp(k, 0, 1));
    e.face = u > 2 && u < 5 ? 'happy' : undefined;
  },
};

const sneeze: Act = {
  id: 'sneeze',
  secs: 3.8,
  mood: 'idle',
  pose(u, p, e) {
    const a = arc(u, 0.4, 0.9), b = env(u, 0.95, 1.55, 1.62, 1.72), out = env(u, 1.66, 1.75, 1.95, 2.5);
    p.squash += 0.04 * a + 0.1 * b - 0.17 * out;
    p.pitch += -0.1 * a - 0.24 * b + 0.42 * out;
    p.earDroop = mix(p.earDroop, -0.4, Math.max(b, 0));
    hands(p, Math.max(b, out), [-0.94, 0, 0.55], [0.94, 0, 0.55]);
    p.lift += 0.12 * arc(u, 1.7, 1.95);
    const wipe = env(u, 2.4, 2.6, 3, 3.3);
    hands(p, wipe, [-0.98, -0.28, 0.25], [0.12 + Math.sin(u * 16) * 0.08, -0.08, 1.2]);
    e.face = a > 0.3 || b > 0.1 || out > 0.1 ? 'sleepy' : wipe > 0.3 ? 'happy' : u > 2 && u < 2.4 ? 'waiting' : undefined;
  },
  make: (k) => () => {
    if (!k.crossed(1.7)) return;
    for (let i = 0; i < 9; i++) k.emit('dot', { x: rand(-0.15, 0.15), y: -0.12, z: 1.35, vx: rand(-1.4, 1.4), vy: rand(-0.3, 0.7), ttl: 0.55, size: rand(0.06, 0.13), grow: 1.7, color: '#dbe6f5' });
    k.rig.impulse(-1.4);
  },
};

const balance: Act = {
  id: 'balance',
  secs: 5.2,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.3, 0.7, 4.2, 4.6), w = Math.sin(u * 3.1) * (0.5 + 0.5 * go(u, 2, 3.8));
    e.feet[0].y += 0.42 * k;
    e.feet[0].z += 0.18 * k;
    e.feet[0].x += -0.1 * k;
    e.feet[0].rx += 0.5 * k;
    e.tiltZ = (-0.1 + w * 0.13) * k;
    e.x = (0.12 - w * 0.1) * k;
    hands(p, k, [-1.2, 0.22 + w * 0.3, 0.1], [1.2, 0.22 - w * 0.3, 0.1]);
    p.lift += 0.1 * arc(u, 4.3, 4.7);
    e.face = u < 2.4 ? undefined : u < 4.2 ? 'waiting' : 'happy';
  },
};

const BOUNCE = 0.62;
const ball: Act = {
  id: 'ball',
  secs: 5.6,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.4, 0.7, 4.7, 5.1), f = (((u - 0.9) / BOUNCE) % 1 + 1) % 1, y = 4 * f * (1 - f);
    p.yaw = mix(p.yaw, 0.35, k);
    hands(p, k, [-0.98, -0.28, 0.25], [1.12, mix(-0.5, -0.02, 1 - Math.abs(f - 0.0) > 0.5 ? 1 - f * 2 : f * 2 - 1), 0.62]);
    p.squash += 0.02 * Math.sin(f * Math.PI * 2) * k;
    e.gx = 0.8 * k;
    e.gy = mix(0.9, 0.1, y) * k;
    e.face = u > 4 && u < 5 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group();
    k.ball(0.24, k.std(RED), 0, 0, 0, g);
    k.ring(0.242, 0.03, k.std(PAPER), 0, 0, 0, g).rotation.set(0.4, Math.PI / 2 - 0.3, 0);
    return (u) => {
      const come = go(u, 0.05, 0.75), leave = go(u, 4.7, 5.3), n = (u - 0.9) / BOUNCE, f = ((n % 1) + 1) % 1;
      // Down from his hand, off the ground, and back up into it.
      const y = Math.abs(f - 0.5) * 2, h = 1 - (1 - y) ** 0.0 * 0 - (1 - y ** 2) * 1;
      const hop = env(u, 0.75, 0.95, 4.5, 4.7);
      g.position.set(1.42 + 1.9 * (1 - come) + 2.2 * leave, GROUND + 0.24 + 0.72 * (y ** 2 < 0 ? h : 1 - (1 - y) ** 2) * hop, 0.55);
      g.rotation.z = -(come + leave) * 7 - u;
      const flat = clamp(1 - y * 9, 0, 1) * hop;
      g.scale.set(1 + 0.16 * flat, 1 - 0.22 * flat, 1 + 0.16 * flat);
      g.visible = leave < 1;
    };
  },
};

const sprout: Act = {
  id: 'sprout',
  secs: 7.4,
  mood: 'idle',
  view: [0.6, 0.72],
  pose(u, p, e) {
    const k = env(u, 0.3, 0.7, 6.4, 6.9), pour = env(u, 0.7, 1, 2.1, 2.4);
    p.yaw = mix(p.yaw, 0.55, k);
    p.pitch = mix(p.pitch, 0.2 - 0.2 * go(u, 3, 4.4), k);
    p.squash -= 0.05 * k * (1 - go(u, 3, 4.4));
    hands(p, pour, [-0.95, -0.28, 0.3], [0.86, 0.2, 1.05]);
    e.gx = 0.8 * k;
    e.gy = mix(0.95, 0.1, go(u, 3, 4.6)) * k;
    p.lift += 0.14 * arc(u, 4.7, 5) + 0.12 * arc(u, 5.05, 5.35);
    e.face = u > 4.5 && u < 6.4 ? 'happy' : k > 0.5 ? 'idle' : undefined;
  },
  make(k) {
    const g = k.group(), can = k.group(), v = new Vector3();
    g.position.set(1.95, GROUND, 0.55);
    const stem = k.rod(0.035, 0.05, 1, k.std(LEAF), 0, 0.5, 0, g);
    const head = new Group();
    g.add(head);
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3, m = k.ball(0.15, k.std('#ff9ac6'), Math.cos(a) * 0.19, Math.sin(a) * 0.19, 0, head);
      m.scale.z = 0.45;
    }
    k.ball(0.13, k.std(YELLOW), 0, 0, 0.06, head);
    const leaves = [-1, 1].map((s) => {
      const l = k.ball(0.2, k.std('#6fd07f'), 0, 0, 0, g);
      l.scale.set(1, 0.28, 0.6);
      l.userData.s = s;
      return l;
    });
    k.slab(0.42, 0.36, 0.3, 0.08, k.std(BLUE), 0, 0, 0, can);
    k.rod(0.04, 0.06, 0.42, k.std(BLUE), 0.32, 0.08, 0, can).rotation.z = -0.95;
    k.ring(0.15, 0.03, k.std(BLUE), -0.24, 0.04, 0, can);
    return (u) => {
      const tall = (0.12 * pop(u, 1.5, 0.4) + 0.82 * go(u, 2.2, 4.4)) * (1 - go(u, 6.7, 7.2)), bloom = pop(u, 4.4, 0.5) * (1 - go(u, 6.6, 7)), sway = Math.sin(u * 2) * 0.05;
      stem.scale.y = Math.max(0.01, tall);
      stem.position.y = tall / 2;
      g.rotation.z = sway;
      head.position.set(0, tall + 0.05, 0.05);
      head.scale.setScalar(Math.max(0.01, bloom));
      leaves.forEach((l, i) => {
        const s = l.userData.s as number, on = pop(u, 2.6 + i * 0.5, 0.6) * (1 - go(u, 6.6, 7));
        l.position.set(s * 0.17 * on, tall * (0.35 + i * 0.2), 0);
        l.rotation.z = s * 0.45;
        l.scale.set(Math.max(0.01, on), 0.28 * Math.max(0.01, on), 0.6 * Math.max(0.01, on));
      });
      const has = env(u, 0.6, 0.85, 2.2, 2.45), pour = env(u, 0.95, 1.15, 1.95, 2.1);
      k.hand(true, v);
      can.visible = has > 0.02;
      can.position.set(v.x + 0.16, v.y + 0.12, v.z + 0.1);
      can.scale.setScalar(Math.max(0.01, has));
      can.rotation.z = -0.55 * pour;
      if (pour > 0.6 && k.due('water', 0.06)) k.emit('drop', { x: v.x + 0.62, y: v.y + 0.02, z: v.z + 0.1, vx: 0.25, vy: -0.4, gravity: 3.6, ttl: 0.55, size: 0.12, color: '#8fc6f4' });
      if (k.crossed(4.5)) k.burst('spark', 1.95, GROUND + 1, 0.9, 7, '#ffd9ec', 0.9, 0.18);
    };
  },
};

const music: Act = {
  id: 'music',
  secs: 6.4,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.6, 0.9, 5.4, 5.9), b = Math.abs(Math.sin(u * 5.4));
    p.squash -= 0.055 * b * k;
    p.roll += Math.sin(u * 2.7) * 0.11 * k;
    p.yaw = mix(p.yaw, Math.sin(u * 2.7) * 0.16, k);
    p.pitch += 0.1 * b * k;
    hands(p, k, [-0.98, -0.42 + 0.14 * Math.sin(u * 5.4), 0.55], [0.98, -0.42 - 0.14 * Math.sin(u * 5.4), 0.55]);
    e.feet[1].rx -= 0.34 * b * k;
    e.face = k > 0.4 ? (u % 3 < 1.6 ? 'sleepy' : 'happy') : undefined;
  },
  make(k) {
    const g = k.group(k.rig.torso), band = k.std('#2b2f3a', 0.4);
    k.ring(1.12, 0.07, band, 0, 0, 0, g, Math.PI);
    [-1, 1].forEach((s) => {
      k.ball(0.32, band, s * 1.1, 0, 0.12, g).scale.set(0.5, 1.1, 1);
      k.ball(0.24, k.std(YELLOW), s * 1.2, 0, 0.14, g).scale.set(0.5, 1.1, 1);
    });
    return (u) => {
      const on = pop(u, 0.15, 0.45) * (1 - go(u, 5.7, 6.1));
      g.visible = on > 0.01;
      g.position.set(0, 0.14 + 1 * (1 - clamp(on, 0, 1)), 0);
      g.scale.setScalar(mix(0.6, 1, clamp(on, 0, 1)));
      if (at(u, 0.9, 5.4) && k.due('n', 0.55)) {
        const s = Math.sin(u * 9) > 0 ? 1 : -1;
        k.emit('note', { x: s * 1.25, y: 0.55, z: 0.7, vx: s * 0.22, vy: 0.65, ttl: 1.3, size: 0.33, color: s > 0 ? k.accent : '#ffffff', spin: 1 });
      }
    };
  },
};

const leaf: Act = {
  id: 'leaf',
  secs: 6,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const land = 2.6, look = env(u, 0.3, 0.6, 2.5, 2.7), up = env(u, 2.8, 3, 4, 4.3), shake = env(u, 4.4, 4.5, 4.9, 5.1), f = fall(u);
    p.pitch = mix(p.pitch, -0.14, Math.max(look, up));
    e.gx = look > 0.4 ? clamp(f.x, -1, 1) : 0;
    e.gy = Math.max(look, up) > 0.4 ? -1 : undefined;
    p.squash -= 0.04 * arc(u, land, land + 0.3);
    p.yaw = mix(p.yaw, Math.sin(u * 30) * 0.45, shake);
    p.roll += Math.sin(u * 30 + 1) * 0.1 * shake;
    e.face = up > 0.4 ? 'waiting' : u > 4.9 ? 'happy' : 'idle';
  },
  make(k) {
    const g = k.group(), v = new Vector3(), l = k.ball(0.34, k.std('#e8903a'), 0, 0, 0, g);
    l.scale.set(1, 0.12, 0.62);
    const rib = k.rod(0.02, 0.02, 0.86, k.std('#a85f1f'), 0.08, 0.03, 0, g);
    rib.rotation.z = Math.PI / 2;
    return (u) => {
      const f = fall(u);
      k.rig.torso.localToWorld(v.set(0.3, 0.92, 0.3));
      const on = go(u, 2.4, 2.65), off = go(u, 4.7, 5.6);
      g.position.set(mix(f.x, v.x, on) + 1.7 * off, mix(f.y, v.y + 0.04, on) - 2.1 * off * off + 0.35 * arc(u, 4.7, 5.2), mix(0.6, v.z, on) + 0.5 * off);
      g.rotation.set(0.85, u * 0.5 * (1 - on), mix(Math.sin(u * 3.4) * 0.6, -0.15, on) - off * 3);
      g.scale.setScalar(1 - go(u, 5.4, 5.8) || 0.01);
    };
  },
};
const fall = (u: number): { x: number; y: number } => ({ x: 0.25 + Math.sin(u * 3.4) * 0.75 * (1 - go(u, 1.6, 2.6)), y: mix(2.5, 1.08, clamp(u / 2.6, 0, 1)) + 0.12 * Math.cos(u * 6.8) * (1 - go(u, 1.8, 2.5)) });

const peek: Act = {
  id: 'peek',
  secs: 5.6,
  mood: 'idle',
  clip: true,
  pose(u, p, e) {
    const down = go(u, 0.3, 0.7), eyes = pop(u, 1.4, 0.6), hide = go(u, 3, 3.35), up = pop(u, 3.8, 0.7);
    const y = u < 1.4 ? -2.75 * down : u < 3 ? -2.75 + 1.7 * eyes : u < 3.8 ? -1.05 - 1.7 * hide : -2.75 * (1 - up);
    e.y = y;
    p.squash += -0.08 * arc(u, 0.1, 0.4) + 0.1 * arc(u, 3.8, 4.2) - 0.09 * arc(u, 4.25, 4.55);
    p.yaw = mix(p.yaw, 0, 1);
    const grip = env(u, 1.35, 1.6, 2.95, 3.1);
    hands(p, grip, [-1.06, -0.93 - y, 0.78], [1.06, -0.93 - y, 0.78]);
    hands(p, env(u, 3.95, 4.1, 4.8, 5.1), [-1.0, 0.7, 0.25], [1.0, 0.7, 0.25]);
    e.gx = at(u, 1.8, 2.2) ? -1 : at(u, 2.2, 2.7) ? 1 : 0;
    e.gy = 0;
    e.shade = clamp(1 + y / 2, 0, 1);
    e.face = u > 3.7 ? 'happy' : 'idle';
  },
};

const scratch: Act = {
  id: 'scratch',
  secs: 3.2,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.2, 0.5, 2.3, 2.7);
    hands(p, k, [-0.98, -0.28, 0.25], [0.74 + Math.sin(u * 21) * 0.05, 0.82 + Math.sin(u * 21) * 0.08, 0.36]);
    p.roll += 0.12 * k;
    p.pitch = mix(p.pitch, -0.06, k);
    p.earDroop += Math.sin(u * 21) * 0.1 * k;
    if (k > 0.4) {
      e.face = 'thinking';
      e.gx = -0.6;
      e.gy = -0.8;
    }
  },
};

const turnRound: Act = {
  id: 'turnRound',
  secs: 5,
  mood: 'idle',
  pose(u, p, e) {
    const a = go(u, 0.3, 1.1), b = go(u, 3.3, 4.1), w = env(u, 0.3, 0.5, 0.9, 1.1) + env(u, 3.3, 3.5, 3.9, 4.1), look = env(u, 1.5, 1.8, 2.8, 3.1);
    e.spin = (a + b) * Math.PI;
    e.feet[0].y += 0.09 * Math.max(0, Math.sin(u * 14)) * w;
    e.feet[1].y += 0.09 * Math.max(0, -Math.sin(u * 14)) * w;
    hands(p, look, [-0.8, -0.3, -0.62], [0.8, -0.3, -0.62]);
    p.roll += 0.1 * Math.sin((u - 1.5) * 2.4) * look;
    p.pitch -= 0.1 * look;
    p.yaw = mix(p.yaw, 0, Math.max(a, 0) * (1 - go(u, 4.2, 4.8)));
    e.face = u > 4 ? 'happy' : 'idle';
  },
};

const gum: Act = {
  id: 'gum',
  secs: 4.8,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.2, 0.5, 2.9, 3);
    p.squash += 0.03 * Math.sin(u * 11) * env(u, 0.1, 0.2, 0.8, 0.9) + 0.05 * env(u, 0.9, 2.6, 2.9, 3);
    p.yaw = mix(p.yaw, 0, 0.9);
    p.pitch = mix(p.pitch, -0.06, k);
    const wipe = env(u, 3.4, 3.6, 4.1, 4.4);
    hands(p, wipe, [-0.98, -0.28, 0.25], [0.2 + Math.sin(u * 14) * 0.12, -0.12, 1.18]);
    e.gx = 0;
    e.gy = u < 3 ? 0.8 : 0;
    e.face = u < 2.95 ? 'idle' : u < 3.5 ? 'waiting' : 'happy';
    p.earDroop = mix(p.earDroop, -0.5, env(u, 2.95, 3.02, 3.2, 3.5));
  },
  make(k) {
    const g = k.group(k.rig.torso), b = k.ball(1, k.keep(k.std('#ff7fb2', 0.25).clone()), 0, 0, 0, g);
    const m = b.material as { transparent: boolean; opacity: number };
    m.transparent = true;
    m.opacity = 0.9;
    const shine = k.ball(0.14, k.flat('#ffffff', 0.85), -0.4, 0.45, 0.72, b);
    shine.scale.set(1, 1.3, 0.5);
    return (u) => {
      const r = u < 2.95 ? 0.5 * (0.2 * go(u, 0.8, 1.1) + 0.45 * go(u, 1.2, 1.9) + 0.5 * go(u, 2, 2.8)) * (1 + 0.03 * Math.sin(u * 26) * go(u, 2.5, 2.9)) : 0;
      b.visible = r > 0.02;
      b.scale.setScalar(Math.max(0.01, r));
      g.position.set(0, -0.2, 0.98 + r * 0.92);
      if (k.crossed(2.95)) {
        k.burst('dot', 0, -0.2, 1.5, 10, '#ff7fb2', 1.7, 0.2);
        k.rig.impulse(-0.8);
      }
    };
  },
};

const sweep: Act = {
  id: 'sweep',
  secs: 6,
  mood: 'idle',
  view: [0.62, 0.72],
  pose(u, p, e) {
    const k = env(u, 0.2, 0.5, 5.1, 5.5), w = Math.sin((u - 0.6) * 4.2) * env(u, 0.6, 0.9, 4.2, 4.6);
    p.yaw = mix(p.yaw, 0.45 + w * 0.12, k);
    p.roll += -0.05 * k - w * 0.05;
    hands(p, k, [-1, -0.36, 0.42], [0.92 + w * 0.2, -0.1, 0.86]);
    e.x = -0.22 * k;
    p.pitch = mix(p.pitch, 0.1, k);
    e.gx = 0.7 * k;
    e.gy = 0.85 * k;
    e.face = u > 4.4 && u < 5.4 ? 'happy' : 'idle';
  },
  make(k) {
    const g = k.group(), b = new Vector3(), d = new Vector3();
    k.rod(0.045, 0.045, 1.9, k.std(WOOD), 0, 0, 0, g);
    k.slab(0.46, 0.16, 0.22, 0.05, k.std(RED), 0, -0.98, 0, g);
    k.slab(0.56, 0.34, 0.2, 0.06, k.std('#e9c46a'), 0, -1.2, 0, g);
    const bits = k.group(), motes = [0, 1, 2, 3, 4].map((i) => k.box(0.1, 0.05, 0.1, k.std(i % 2 ? GREY : '#c9ced8'), 0, 0, 0, bits));
    return (u) => {
      const on = pop(u, 0.15, 0.4) * (1 - go(u, 5.15, 5.5)), w = Math.sin((u - 0.6) * 4.2) * env(u, 0.6, 0.9, 4.2, 4.6);
      k.hand(true, b);
      d.set(1.45 + 0.42 * w, GROUND + 0.02, 0.9);
      g.visible = on > 0.02;
      // The brush stays on the ground, and the stick goes through his hand.
      const lean = Math.atan2(d.x - b.x, b.y - d.y), long = 1.26;
      g.position.set(d.x - Math.sin(lean) * long, d.y + Math.cos(lean) * long, 0.95);
      g.rotation.z = lean;
      g.scale.setScalar(Math.max(0.01, on) * 0.92);
      motes.forEach((m, i) => {
        const s = go(u, 0.8 + i * 0.12, 4 + i * 0.16);
        m.position.set(0.95 + i * 0.12 + s * 2.4, GROUND + 0.05 + 0.1 * Math.abs(Math.sin(u * 8 + i * 2)) * (s > 0 && s < 1 ? 1 : 0), 0.7 + (i % 3) * 0.12);
        m.rotation.y = u * 2 + i;
        m.visible = u > 0.2 && s < 0.98;
      });
      if (at(u, 0.9, 4.2) && w > 0.85 && k.due('dust', 0.3)) k.puff(1.95, GROUND + 0.08, 0.9, 4);
    };
  },
};
export const IDLES: Act[] = [butterfly, book, music, sprout, ball, gum, sit, leaf, peek, sweep, yawn, stretch, sneeze, balance, scratch, turnRound];
