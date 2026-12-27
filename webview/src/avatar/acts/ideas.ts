/** New ones, from what developers do with OpenHub all day. */
import { hands } from '../moves';
import type { Act } from './index';
import { BLUE, DARK, GREEN, GROUND, Group, PAPER, RED, Vector3, WOOD, YELLOW, arc, at, clamp, drop, env, go, mix, pop, rand, rise, sheet } from './kit';

const bug: Act = {
  id: 'bug',
  secs: 5.8,
  mood: 'idle',
  view: [0.62, 0.86],
  clip: true,
  pose(u, p, e) {
    const see = env(u, 0.4, 0.7, 1.5, 1.8), raise = env(u, 1.3, 1.65, 2.15, 2.27), hit = env(u, 2.2, 2.34, 3.3, 3.7), show = env(u, 3.6, 3.9, 4.9, 5.3);
    p.yaw = mix(p.yaw, 0.6, Math.max(see, raise, hit));
    e.gx = see > 0.3 || raise > 0.3 ? 0.9 : hit > 0.4 ? 0.8 : 0;
    e.gy = show > 0.4 ? -0.4 : 0.7;
    hands(p, raise, [-0.95, 0.1, 0.6], [0.78, 0.5, 0.72]);
    p.squash += 0.08 * raise - 0.13 * arc(u, 2.28, 2.6);
    e.x = 0.24 * hit;
    p.lift += 0.2 * arc(u, 1.95, 2.3);
    hands(p, hit, [0.1, -0.28, 1.18], [0.98, -0.42, 0.82]);
    p.pitch = mix(p.pitch, 0.22, hit);
    hands(p, show, [-0.98, -0.3, 0.25], [1.05, -0.05, 0.62]);
    p.lift += 0.18 * arc(u, 3.75, 4.1);
    e.face = u < 2.4 ? 'idle' : u > 3.3 ? 'happy' : 'waiting';
  },
  make(k) {
    const net = k.group(), v = new Vector3(), was = new Vector3(), to = new Vector3(), b = k.group();
    k.rod(0.04, 0.05, 1.25, k.std(WOOD), 0, 0.62, 0, net);
    k.ring(0.42, 0.04, k.std('#dfe5ee'), 0, 1.66, 0, net);
    const bag = k.ball(0.41, k.flat('#e8eef8', 0.32), 0, 1.66, -0.12, net);
    bag.scale.set(1, 1, 0.75);
    [0, 1, 2].forEach((i) => (k.ring(0.4 - i * 0.03, 0.01, k.flat('#ffffff', 0.6), 0, 1.66, -0.1 - i * 0.12, net).rotation.y = 0));
    const shell = k.ball(0.24, k.std(RED), 0, 0.16, 0, b);
    shell.scale.set(1.15, 0.78, 0.9);
    k.ball(0.14, k.std(DARK), -0.27, 0.14, 0, b);
    [[0.05, 0.27, 0.12], [-0.08, 0.2, 0.2], [0.17, 0.2, 0.15]].forEach(([x, y, z]) => k.ball(0.045, k.flat(DARK), x, y, z, b));
    const legs = [-0.12, 0.02, 0.16].map((x) => k.box(0.04, 0.16, 0.04, k.std(DARK), x, 0.04, 0.2, b));
    return (u) => {
      const run = clamp((u - 0.3) / 1.9, 0, 1), caught = u > 2.32, show = env(u, 3.6, 3.9, 9, 10), end = go(u, 5, 5.4);
      const x = 3.6 - 1.75 * run + Math.sin(run * 14) * 0.12;
      const wind = env(u, 1.3, 1.65, 2.15, 2.3), hit = go(u, 2.12, 2.36), on = pop(u, 0.8, 0.4) * (1 - end);
      k.hand(true, v);
      net.visible = on > 0.01;
      net.scale.setScalar(Math.max(0.01, on * 0.88));
      net.position.set(v.x, v.y - 0.05, v.z + 0.05);
      net.rotation.z = mix(mix(-0.25, 0.35, wind), mix(-1.95, -0.12, show), hit);
      net.rotation.x = mix(0, 0.1, hit);
      if (!caught) b.position.set(x, GROUND, 0.75);
      else {
        // It sits in the net and looks about.
        const a = net.rotation.z;
        const into = go(u, 2.32, 2.62);
        if (into === 0 || k.crossed(2.33)) was.copy(b.position);
        b.position.set(net.position.x - Math.sin(a) * 1.66 * net.scale.x, net.position.y + Math.cos(a) * 1.66 * net.scale.x - 0.16 + 0.03 * Math.sin(u * 16) * (u < 3.4 ? 1 : 0.4), net.position.z + 0.02);
        if (into < 1) b.position.lerpVectors(was, to.copy(b.position), into);
      }
      b.scale.setScalar(Math.max(0.01, u < 0.25 ? 0 : 1 - end));
      b.rotation.z = caught ? Math.sin(u * 7) * 0.2 : Math.sin(u * 22) * 0.05;
      legs.forEach((l, i) => (l.rotation.z = Math.sin(u * 30 + i * 2) * 0.5));
      if (k.crossed(2.33)) k.puff(2, GROUND + 0.08, 1, 6);
      if (k.crossed(3.9)) {
        k.emit('check', { x: 1.85, y: 1.9, z: 0.9, vy: 0.12, ttl: 1.1, size: 0.42, color: GREEN });
      }
    };
  },
};

const fire: Act = {
  id: 'fire',
  secs: 6.4,
  mood: 'idle',
  view: [0.62, 0.82],
  clip: true,
  pose(u, p, e) {
    const panic = env(u, 0.7, 0.85, 1.7, 1.9), spray = env(u, 2, 2.25, 4, 4.3), done = env(u, 4.4, 4.7, 5.6, 6);
    p.yaw = mix(p.yaw, 0.6, Math.max(panic, spray));
    hands(p, panic, [-0.95, 0.55 + Math.sin(u * 22) * 0.15, 0.3], [0.95, 0.55 - Math.sin(u * 22) * 0.15, 0.3]);
    p.lift += 0.1 * Math.abs(Math.sin(u * 11)) * panic;
    hands(p, spray, [0.02, -0.34, 1.16], [0.86, -0.1, 0.98]);
    e.x = -0.3 * env(u, 0.6, 0.9, 4.4, 4.9) - 0.03 * Math.sin(u * 40) * spray;
    p.roll += 0.06 * spray;
    hands(p, done, [-1, -0.36, 0.42], [0.2 + Math.sin(u * 7) * 0.1, 0.42, 1.0]);
    e.gx = Math.max(panic, spray) > 0.3 ? 0.9 : undefined;
    e.gy = Math.max(panic, spray) > 0.3 ? 0.6 : undefined;
    e.face = panic > 0.3 ? 'excited' : spray > 0.3 ? 'thinking' : done > 0.3 ? 'happy' : undefined;
  },
  make(k) {
    const lap = k.group(), ext = k.group(), v = new Vector3(), steel = k.std('#b4bcc9', 0.4);
    k.box(1, 0.05, 0.6, steel, 0, 0.03, 0, lap);
    const lid = new Group();
    lid.position.set(0, 0.05, -0.28);
    lid.rotation.x = -0.25;
    lap.add(lid);
    k.box(1, 0.66, 0.04, steel, 0, 0.33, 0, lid);
    const scr = k.box(0.88, 0.54, 0.01, k.flat(RED, 0.99), 0, 0.33, 0.026, lid);
    const mark = k.sprite('cross', '#ffffff', 0.34, lid, 0, 0.33, 0.06), ok = k.sprite('check', '#ffffff', 0.4, lid, 0, 0.33, 0.06);
    k.rod(0.17, 0.17, 0.5, k.std(RED), 0, 0, 0, ext);
    k.ball(0.17, k.std(RED), 0, 0.25, 0, ext);
    k.box(0.12, 0.12, 0.12, k.std(DARK), 0, 0.44, 0, ext);
    k.rod(0.06, 0.1, 0.3, k.std(DARK), 0.2, 0.42, 0, ext).rotation.z = Math.PI / 2;
    return (u) => {
      const up = rise(u, 0.1) * (1 - go(u, 5.7, 6.1)), burn = env(u, 0.55, 0.9, 2.7, 3.9), out = u > 3.9;
      lap.position.set(1.95, GROUND - 1.1 * (1 - up), 0.35);
      lap.rotation.y = -0.3;
      (scr.material as unknown as { color: { set(c: string): void } }).color.set(out ? '#2fbf71' : RED);
      mark.visible = !out && up > 0.8;
      ok.visible = out && up > 0.8;
      ok.scale.setScalar(0.4 * Math.max(0.01, pop(u, 3.9, 0.3)));
      if (burn > 0.05 && k.due('fl', 0.05)) {
        const s = rand(0.34, 0.62) * (0.35 + 0.65 * burn);
        k.emit('flame', { x: 1.95 + rand(-0.36, 0.36), y: GROUND + 0.42, z: 0.75, vy: rand(1.1, 1.9) * (0.5 + 0.5 * burn), ttl: 0.5, size: s, grow: 0.35, color: Math.random() < 0.45 ? '#ffd166' : '#ff7a3c' });
      }
      const has = pop(u, 1.85, 0.3) * (1 - go(u, 4.2, 4.5));
      k.hand(true, v);
      ext.visible = has > 0.01;
      ext.scale.setScalar(Math.max(0.01, has));
      ext.position.set(v.x - 0.08, v.y - 0.32, v.z + 0.12);
      ext.rotation.z = -0.12;
      if (at(u, 2.3, 3.9) && k.due('foam', 0.05)) k.emit('dot', { x: v.x + 0.3, y: v.y + 0.12, z: v.z + 0.15, vx: rand(2, 2.7), vy: rand(-0.7, -0.2), ttl: 0.5, size: rand(0.12, 0.2), grow: 2.4, color: '#eef4fb' });
      if (at(u, 3.9, 5) && k.due('sm', 0.35)) k.emit('dot', { x: 1.95, y: GROUND + 0.75, z: 0.7, vy: 0.5, ttl: 1.1, size: 0.12, grow: 2.4, color: '#8b94a4' });
    };
  },
};

const queued: Act = {
  id: 'queued',
  secs: 6.4,
  mood: 'working',
  work: 'edit',
  pose(u, p, e) {
    const up = env(u, 0.25, 0.5, 0.95, 1.15), tuck = env(u, 1.05, 1.3, 1.5, 1.8), give = env(u, 4, 4.3, 5, 5.4);
    e.bench = 1 - env(u, 0.15, 0.3, 1.5, 1.9) - env(u, 3.7, 4, 5.4, 5.8);
    hands(p, up, [-0.95, -0.28, 0.3], [0.82, 0.72, 0.72]);
    p.pitch = mix(p.pitch, -0.14, up);
    p.lift += 0.18 * arc(u, 0.6, 0.95);
    hands(p, tuck, [-0.95, -0.28, 0.3], [1.02, -0.1, -0.42]);
    hands(p, give, [-0.42, -0.24, 1.2], [0.42, -0.24, 1.2]);
    p.yaw = mix(p.yaw, 0, Math.max(up, give));
    e.face = at(u, 0.2, 1.7) ? 'happy' : u > 3.8 && u < 5.5 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group(), v = new Vector3(), b = new Vector3(), was = new Vector3();
    sheet(k, g, 0.7, 0.52);
    return (u, dt) => {
      k.hand(true, v);
      k.hand(false, b);
      const fall = drop(u, 0.15, 0.85), give = env(u, 4, 4.3, 9, 10), back = u > 1.4 && u < 3.95, fly = go(u, 5, 5.5);
      const s = pop(u, 0.1, 0.2) * (1 - fly);
      g.visible = s > 0.01;
      g.scale.setScalar(Math.max(0.01, s));
      if (u < 0.85) g.position.set(mix(1.1, v.x, fall), mix(2.6, v.y + 0.15, fall), mix(0.6, v.z + 0.15, fall));
      else if (give > 0) g.position.set((v.x + b.x) / 2, (v.y + b.y) / 2 + 0.02 + 1.2 * fly, 1.42 - 0.6 * fly);
      else g.position.set(v.x + (back ? 0.12 : 0), v.y + (back ? 0.2 : 0.15), v.z + (back ? -0.05 : 0.15));
      // While he works on, a corner of it looks out behind him.
      if (back) {
        const settle = go(u, 1.7, 2.1);
        g.position.set(mix(g.position.x, 0.92, settle), mix(g.position.y, 0.02, settle), mix(g.position.z, -0.62, settle));
      }
      // Wherever it is to be, it gets there softly.
      if (u > 0.9) g.position.copy(was.lerp(g.position, 1 - Math.exp(-dt * (u > 5 ? 40 : at(u, 3.9, 4.3) ? mix(4, 13, (u - 3.9) / 0.4) : 13))));
      else was.copy(g.position);
      g.rotation.z = mix(u < 0.85 ? Math.sin(u * 8) * 0.5 : back ? -0.42 : -0.1, 0, give);
      if (k.crossed(5.1)) k.burst('spark', 0, 0.9, 1.3, 7, '#ffffff', 1.2, 0.2);
    };
  },
};

/** Two branches: he pulls them together, and they close into one. */
const merge: Act = {
  id: 'merge',
  secs: 5.6,
  mood: 'idle',
  view: [0.82, 0.82],
  pose(u, p, e) {
    const k = env(u, 0.4, 0.8, 4.3, 4.8), pull = env(u, 1.1, 1.9, 3, 3.3), strain = env(u, 1.3, 1.6, 2.3, 2.5);
    hands(p, k, [mix(-1.12, -0.5, pull), mix(0.05, -0.42, pull), mix(0.5, 1.12, pull)], [mix(1.12, 0.5, pull), mix(0.05, -0.42, pull), mix(0.5, 1.12, pull)]);
    p.squash += -0.07 * strain;
    p.roll += Math.sin(u * 34) * 0.018 * strain;
    p.yaw = mix(p.yaw, 0, k);
    p.lift += 0.24 * arc(u, 3.2, 3.6);
    hands(p, env(u, 3.2, 3.4, 4.2, 4.5), [-1.0, 0.7, 0.25], [1.0, 0.7, 0.25]);
    e.face = strain > 0.3 ? 'thinking' : u > 2.6 && u < 4.8 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group(), N = 15;
    const beads = [0, 1].map((s) => Array.from({ length: N }, () => k.ball(0.09, k.keep(k.std(s ? '#ffa24d' : BLUE).clone()), 0, 0, 0, g)));
    const knot = k.sprite('cross', RED, 0.5, g, 0, -0.44, 1.55), one = k.sprite('check', GREEN, 0.55, g, 0, 1.75, 1);
    return (u) => {
      const on = pop(u, 0.2, 0.5), end = go(u, 4.5, 5), close = go(u, 1.6, 2.6);
      beads.forEach((row, s) =>
        row.forEach((m, i) => {
          // Both lines come from the sides; the beads close from the outside in.
          const f = i / (N - 1), x = mix(-2.45, 2.45, f), mid = Math.abs(f - 0.5) * 2, z = clamp(close * 1.8 - (1 - mid) * 0.8, 0, 1);
          const y0 = s ? -0.08 : -0.8, y = mix(y0, -0.44, ease2(z)) + 0.05 * Math.sin(u * 3 + i) * (1 - z);
          m.position.set(x, y + (z === 1 ? 0.16 * arc(u, 2.6 + i * 0.03, 2.95 + i * 0.03) : 0), mix(1.0, 1.42, 1 - mid * mid));
          m.scale.setScalar(Math.max(0.01, clamp(on * 2 - Math.abs(f - 0.5), 0, 1) * (1 - end)) * (s && z === 1 ? 0.01 : z === 1 ? 1.3 : 1));
          const mat = m.material as unknown as { color: { set(c: string): void }; emissive: { set(c: string): void } };
          if (!s) {
            mat.color.set(u > 2.75 ? GREEN : BLUE);
            mat.emissive.set(u > 2.75 ? GREEN : BLUE);
          }
        }),
      );
      const x = pop(u, 0.7, 0.3) * (1 - go(u, 2.1, 2.4));
      knot.visible = x > 0.01;
      knot.scale.setScalar(Math.max(0.01, 0.46 * x));
      const c = pop(u, 3.25, 0.3) * (1 - go(u, 4.5, 4.8));
      one.visible = c > 0.01;
      one.scale.setScalar(Math.max(0.01, 0.55 * c));
      if (k.crossed(2.7)) k.burst('spark', 0, -0.44, 1.6, 9, '#b9ffcc', 1.8, 0.22);
    };
  },
};
const ease2 = (x: number): number => x * x * (3 - 2 * x);

const install: Act = {
  id: 'install',
  secs: 6.4,
  mood: 'idle',
  view: [0.62, 0.8],
  clip: true,
  pose(u, p, e) {
    const k = env(u, 0.2, 0.5, 5.4, 5.8), carry = env(u, 0.4, 0.6, 3.6, 3.8);
    const n = 0.5 - 0.5 * Math.cos(((u - 0.5) / 0.8) * Math.PI * 2);
    p.yaw = mix(p.yaw, 0.45, k);
    hands(p, carry, [-0.98, -0.32, 0.35], [0.82, mix(0.62, -0.1, n), 0.95]);
    p.pitch = mix(p.pitch, mix(-0.12, 0.08, n), carry);
    const steady = env(u, 3.8, 4, 4.7, 4.9);
    hands(p, steady, [-0.98, 0.1, 0.4], [0.95, 0.32 + Math.sin(u * 16) * 0.05, 0.8]);
    e.gx = 0.8 * k;
    e.gy = mix(0.2, -0.8, go(u, 0.5, 3.6)) * k;
    e.face = steady > 0.3 ? 'waiting' : u > 4.8 ? 'happy' : undefined;
    p.lift += 0.14 * arc(u, 4.95, 5.25);
  },
  make(k) {
    const g = k.group();
    const cols = ['#c89b66', '#d9b07c', '#b98a55', '#d9b07c'], size = [0.72, 0.62, 0.54, 0.42];
    let y = 0;
    const boxes = cols.map((c, i) => {
      const b = new Group(), s = size[i];
      g.add(b);
      k.box(s, s * 0.8, s * 0.8, k.std(c, 0.85), 0, (s * 0.8) / 2, 0, b);
      k.box(s * 0.18, s * 0.81, s * 0.81, k.std(PAPER), 0, (s * 0.8) / 2, 0, b);
      const at0 = { b, y, t: 0.5 + i * 0.8 };
      y += s * 0.8;
      return at0;
    });
    const bar = k.group();
    k.slab(1, 0.14, 0.05, 0.07, k.std('#3a4150'), 0, 0, 0, bar);
    const fill = k.slab(1, 0.14, 0.06, 0.07, k.flat(GREEN), 0, 0, 0.01, bar);
    return (u) => {
      const end = go(u, 5.5, 6), wob = Math.sin(u * 9) * 0.05 * env(u, 3.6, 3.75, 4.5, 4.9);
      g.position.set(1.9, GROUND - 2.4 * end, 0.3);
      boxes.forEach(({ b, y: h, t }, i) => {
        const f = drop(u, t, t + 0.42);
        b.visible = u > t;
        b.position.set(wob * i * 1.4 + (i % 2 ? 0.05 : -0.04), mix(2.6, h, f), 0);
        b.rotation.y = 0.35 + i * 0.5;
        b.rotation.z = -wob * (i + 1) * 0.7;
        const land = arc(u, t + 0.42, t + 0.62);
        b.scale.set(1 + 0.1 * land, 1 - 0.14 * land, 1 + 0.1 * land);
        if (k.crossed(t + 0.42)) k.puff(1.9, GROUND + h + 0.05, 0.8, 4);
      });
      const on = pop(u, 0.3, 0.3) * (1 - go(u, 5.3, 5.6)), done = clamp((u - 0.6) / 3.1, 0, 1);
      bar.visible = on > 0.01;
      bar.scale.setScalar(Math.max(0.01, on));
      bar.position.set(-0.05, 1.92, 0.8);
      fill.scale.x = Math.max(0.05, done);
      fill.position.x = -(1 - done) / 2;
    };
  },
};

/** A lesson is kept: he writes a card and files it. */
const memory: Act = {
  id: 'memory',
  secs: 6,
  mood: 'idle',
  view: [0.62, 0.8],
  clip: true,
  pose(u, p, e) {
    const write = env(u, 0.4, 0.7, 2, 2.3), put = env(u, 2.3, 2.7, 3.2, 3.5), pat = env(u, 3.9, 4.1, 4.8, 5.1);
    hands(p, write, [-0.42, -0.24, 1.14], [0.18 + Math.sin(u * 15) * 0.1, -0.12 + Math.sin(u * 23) * 0.03, 1.32]);
    p.pitch = mix(p.pitch, 0.14, write);
    p.yaw = mix(p.yaw, 0, write);
    p.yaw = mix(p.yaw, 0.6, Math.max(put, pat));
    hands(p, put, [-0.95, -0.28, 0.3], [0.98, 0.22, 0.88]);
    hands(p, pat, [-0.95, -0.28, 0.3], [1.02, -0.02 + 0.1 * Math.abs(Math.sin(u * 10)), 0.82]);
    e.gx = write > 0.4 ? Math.sin(u * 5) * 0.3 : Math.max(put, pat) > 0.4 ? 0.8 : undefined;
    e.gy = write > 0.4 ? 0.9 : Math.max(put, pat) > 0.4 ? 0.5 : undefined;
    e.face = u > 3.6 && u < 5.4 ? 'happy' : 'idle';
  },
  make(k) {
    const box = k.group(), card = k.group(), pen = k.group(), v = new Vector3(), l = new Vector3();
    k.box(0.9, 0.62, 0.06, k.std('#6f7de0'), 0, 0.31, 0.32, box);
    k.box(0.9, 0.62, 0.06, k.std('#5563c9'), 0, 0.31, -0.32, box);
    [-1, 1].forEach((s) => k.box(0.06, 0.62, 0.6, k.std('#5563c9'), s * 0.42, 0.31, 0, box));
    k.slab(0.36, 0.14, 0.03, 0.04, k.std(PAPER), 0, 0.34, 0.36, box);
    [0, 1, 2].forEach((i) => k.slab(0.74, 0.3, 0.03, 0.04, k.std(['#f4f1ea', '#ffe3a3', '#cfe8ff'][i]), 0, 0.6 + i * 0.02, -0.18 + i * 0.1, box));
    k.slab(0.72, 0.5, 0.03, 0.05, k.std('#ffe3a3'), 0, 0, 0, card);
    const lines = [0.12, -0.02, -0.14].map((y, i) => k.box(0.5 - i * 0.08, 0.05, 0.01, k.flat('#8d7a4c'), 0, y, 0.025, card));
    k.rod(0.035, 0.035, 0.46, k.std(k.accent), 0, 0.23, 0, pen);
    k.rod(0.035, 0.005, 0.1, k.std(DARK), 0, -0.05, 0, pen);
    return (u) => {
      const up = rise(u, 1.4) * (1 - go(u, 5.2, 5.7)), s = go(u, 2.75, 3.3), has = pop(u, 0.55, 0.3);
      box.position.set(1.95, GROUND - 1.3 * (1 - up), 0.3);
      box.rotation.y = -0.3;
      box.scale.y = 1 - 0.06 * arc(u, 3.25, 3.5);
      k.hand(true, v);
      k.hand(false, l);
      card.visible = u > 0.55 && u < 3.3;
      card.scale.setScalar(Math.max(0.01, has));
      const hold = go(u, 2.05, 2.4);
      card.position.set(mix(l.x + 0.42, v.x + 0.1, hold), mix(l.y + 0.12, v.y + 0.2, hold), mix(1.32, v.z + 0.15, hold));
      if (s > 0) card.position.set(mix(card.position.x, 1.95, s), mix(card.position.y, GROUND + 0.45, s) + 0.35 * Math.sin(s * Math.PI), mix(card.position.z, 0.35, s));
      lines.forEach((m, i) => {
        const w = go(u, 0.7 + i * 0.42, 1.08 + i * 0.42);
        m.scale.x = Math.max(0.01, w);
        m.position.x = -((0.5 - i * 0.08) * (1 - w)) / 2;
      });
      const wr = env(u, 0.4, 0.6, 2, 2.15);
      pen.visible = wr > 0.02;
      pen.scale.setScalar(Math.max(0.01, wr));
      pen.position.set(v.x, v.y + 0.02, v.z + 0.12);
      pen.rotation.z = -0.5;
      if (k.crossed(3.3)) k.burst('spark', 1.95, GROUND + 0.8, 0.9, 7, '#ffe066', 1, 0.2);
    };
  },
};

const rocket: Act = {
  id: 'rocket',
  secs: 5.8,
  mood: 'idle',
  view: [0.62, 0.8],
  clip: true,
  pose(u, p, e) {
    const press = env(u, 1.5, 1.75, 1.95, 2.2), away = env(u, 2.3, 2.6, 4.2, 4.7);
    p.yaw = mix(p.yaw, 0.55, env(u, 0.3, 0.6, 4.2, 4.7));
    hands(p, press, [-0.95, -0.28, 0.3], [0.5, -0.45, 1.2]);
    p.squash -= 0.08 * press;
    hands(p, away, [-0.98, -0.28, 0.25], [0.86, 0.86 + Math.sin(u * 10) * 0.08, 0.5]);
    p.pitch = mix(p.pitch, -0.22, away);
    p.lift += 0.1 * Math.abs(Math.sin(u * 8)) * env(u, 3, 3.2, 4, 4.3);
    e.gx = 0.75 * env(u, 0.3, 0.6, 4.2, 4.7);
    e.gy = mix(0.4, -1, go(u, 2.4, 3.2)) * env(u, 0.3, 0.6, 4.2, 4.7);
    e.face = away > 0.3 ? 'excited' : u > 4.4 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group();
    const hull = k.ball(0.32, k.std('#f1f4f9', 0.35), 0, 0.72, 0, g);
    hull.scale.set(1, 1.9, 1);
    const nose = k.ball(0.2, k.std(k.accent), 0, 1.22, 0, g);
    nose.scale.set(1, 1.05, 1);
    k.ball(0.12, k.std(BLUE, 0.2), 0, 0.85, 0.25, g);
    [-1, 0, 1].forEach((s) => k.slab(0.2, 0.4, 0.06, 0.08, k.std(k.accent), s * 0.32, 0.28, s ? 0 : 0.28, g));
    return (u) => {
      const up = rise(u, 0.1, 0.7), T = 2.25, f = clamp((u - T) / 1.15, 0, 1), y = 4.4 * f * f * f + 0.35 * f, shake = env(u, 1.95, 2.1, 2.7, 3);
      g.position.set(1.95 + Math.sin(u * 60) * 0.022 * shake, GROUND - 1.9 * (1 - up) + y, 0.2);
      g.rotation.z = -0.05 * f;
      g.visible = f < 1;
      if (at(u, 2, T + 1.05) && k.due('fl', 0.04)) k.emit('flame', { x: g.position.x + rand(-0.06, 0.06), y: g.position.y + 0.08, z: 0.35, vy: -1.4, ttl: 0.32, size: rand(0.34, 0.5), grow: 0.4, color: Math.random() < 0.5 ? '#ffd166' : '#ff7a3c' });
      if (at(u, 2, 2.9) && k.due('sm', 0.07)) {
        const s = Math.random() < 0.5 ? -1 : 1;
        k.emit('dot', { x: 1.95 + s * 0.2, y: GROUND + 0.1, z: 0.6, vx: s * rand(0.4, 1.2), vy: rand(0.05, 0.3), ttl: 1, size: rand(0.16, 0.26), grow: 2.2, color: '#c9d0e0' });
      }
    };
  },
};

const sign: Act = {
  id: 'sign',
  secs: 5,
  mood: 'idle',
  pose(u, p, e) {
    const k = env(u, 0.3, 0.65, 4.2, 4.6), tap = env(u, 1.6, 1.8, 3.2, 3.4);
    hands(p, k, [-0.98, -0.32, 0.35], [1.06, 0.12 + 0.06 * Math.sin(u * 4), 0.62]);
    p.roll += 0.07 * k;
    p.yaw = mix(p.yaw, 0, k);
    e.feet[0].rx -= 0.35 * Math.max(0, Math.sin(u * 9)) * tap;
    e.face = tap > 0.4 ? 'waiting' : k > 0.4 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group(k.rig.handR);
    k.rod(0.04, 0.04, 1.1, k.std(WOOD), 0, 0.3, 0.1, g);
    const b = new Group();
    b.position.set(0, 1.0, 0.14);
    g.add(b);
    k.slab(0.86, 0.6, 0.07, 0.12, k.std(YELLOW), 0, 0, 0, b);
    k.sprite('ask', '#3a2c05', 0.56, b, 0, 0, 0.08);
    return (u) => {
      const on = pop(u, 0.25, 0.4) * (1 - go(u, 4.2, 4.5));
      g.visible = on > 0.01;
      g.scale.setScalar(Math.max(0.01, on));
      g.rotation.z = -0.12 + Math.sin(u * 4) * 0.07;
    };
  },
};

const kite: Act = {
  id: 'kite',
  secs: 7,
  mood: 'idle',
  view: [0.62, 0.95],
  pose(u, p, e) {
    const k = env(u, 0.3, 0.8, 6, 6.6), w = Math.sin(u * 1.9);
    p.yaw = mix(p.yaw, 0.45, k);
    hands(p, k, [0.3, -0.34 + 0.06 * w, 1.1], [0.9, 0.42 + 0.12 * w, 0.8]);
    p.roll += (0.09 + 0.03 * w) * k;
    p.pitch = mix(p.pitch, -0.16, k);
    e.x = -0.3 * k + 0.05 * w * k;
    e.feet[0].rx += 0.2 * k;
    e.gx = 0.8 * k;
    e.gy = -0.8 * k;
    p.earDroop = mix(p.earDroop, 0.2 + 0.2 * w, k);
    e.face = u > 1.4 && u < 6 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group(), v = new Vector3(), a = k.slab(0.62, 0.62, 0.03, 0.03, k.std(k.accent), 0, 0, 0, g);
    a.rotation.z = Math.PI / 4;
    a.scale.set(1, 1, 1);
    k.box(0.03, 0.86, 0.02, k.std(PAPER), 0, 0, 0.03, g);
    k.box(0.86, 0.03, 0.02, k.std(PAPER), 0, 0, 0.03, g);
    const tail = [0, 1, 2, 3].map((i) => k.slab(0.17, 0.09, 0.02, 0.03, k.std([YELLOW, '#ff9ac6', BLUE, YELLOW][i]), 0, 0, 0));
    const t = k.group(), s = k.group();
    t.add(...tail);
    // The string: short straight pieces along a curve, moved, never made again.
    const M = 9, piece = Array.from({ length: M }, () => k.box(1, 0.018, 0.018, k.flat('#cfd6e2'), 0, 0, 0, s)), p0 = new Vector3(), p1 = new Vector3();
    return (u) => {
      const up = go(u, 0.3, 1.9), down = go(u, 6, 6.8), on = pop(u, 0.2, 0.3) * (1 - go(u, 6.5, 6.9));
      const x = mix(1.3, 2.45, up) + 0.3 * Math.sin(u * 1.35) * up, y = mix(0, 1.62, up) + 0.17 * Math.sin(u * 2.3 + 1) * up - 1.6 * down;
      g.position.set(x, y, 0.2);
      g.rotation.z = -0.35 + 0.24 * Math.sin(u * 1.9);
      g.scale.setScalar(Math.max(0.01, on * 0.95));
      tail.forEach((m, i) => {
        const d = 0.55 + i * 0.2;
        m.position.set(x - 0.1 + 0.05 * i + Math.sin(u * 4 - i * 0.9) * 0.08 * (i + 1) * 0.6 + d * 0.3, y - d, 0.18);
        m.rotation.z = 0.4 * Math.sin(u * 4 - i * 0.9) + (i % 2 ? 0.5 : -0.5);
        m.scale.setScalar(Math.max(0.01, on));
      });
      k.hand(true, v);
      const pt = (f: number, o: Vector3) => o.set(mix(v.x, x, f), mix(v.y + 0.05, y, f) - 0.3 * Math.sin(f * Math.PI) * (1 - 0.3 * Math.sin(u * 1.9)), mix(v.z + 0.15, 0.2, f));
      s.visible = on > 0.5;
      piece.forEach((m, i) => {
        pt(i / M, p0);
        pt((i + 1) / M, p1);
        m.position.set((p0.x + p1.x) / 2, (p0.y + p1.y) / 2, (p0.z + p1.z) / 2);
        m.scale.x = Math.hypot(p1.x - p0.x, p1.y - p0.y) + 0.01;
        m.rotation.z = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      });
    };
  },
};

const telescope: Act = {
  id: 'telescope',
  secs: 7,
  mood: 'idle',
  view: [0.62, 0.85],
  clip: true,
  pose(u, p, e) {
    const k = env(u, 0.6, 1, 4, 4.3), wow = env(u, 4.2, 4.4, 6, 6.4);
    p.yaw = mix(p.yaw, 0.62, Math.max(k, wow * 0.7));
    p.pitch = mix(p.pitch, 0.04, k);
    hands(p, k, [-0.98, -0.34, 0.35], [0.95, 0.02 + 0.04 * Math.sin(u * 2), 0.8]);
    p.squash -= 0.05 * k;
    hands(p, wow, [-0.95, -0.2, 0.3], [0.82, 0.82, 0.55]);
    p.pitch = mix(p.pitch, -0.2, wow);
    p.lift += 0.16 * arc(u, 4.3, 4.65);
    e.gx = 0.8 * Math.max(k, wow);
    e.gy = -0.9 * wow;
    e.face = wow > 0.3 ? 'excited' : k > 0.4 ? 'idle' : undefined;
  },
  make(k) {
    const g = k.group(), tube = new Group(), dark = k.std('#3c4660', 0.4), brass = k.std('#d8b15a', 0.35);
    g.add(tube);
    tube.position.y = 1.02;
    k.rod(0.15, 0.12, 0.9, dark, 0, 0.12, 0, tube);
    k.rod(0.19, 0.19, 0.12, brass, 0, 0.58, 0, tube);
    k.rod(0.07, 0.07, 0.24, brass, 0, -0.42, 0, tube);
    [-1, 0, 1].forEach((s) => {
      const l = k.rod(0.03, 0.035, 1.02, k.std(WOOD), s * 0.2, 0.5, s ? 0.05 : -0.2, g);
      l.rotation.z = s * 0.38;
    });
    const stars = k.group(), pts = [[-1.5, 1.95], [-0.95, 1.55], [0.75, 2.0], [1.5, 1.35], [2.6, 1.9], [2.95, 1.1], [-1.7, 1.2]].map(([x, y], i) => k.sprite('spark', i % 3 ? '#dfe8ff' : '#ffe9a8', 0.16, stars, x, y, -0.6));
    return (u) => {
      const up = rise(u, 0.2, 0.7) * (1 - go(u, 6.2, 6.7)), night = env(u, 0.2, 1, 6, 6.8);
      g.position.set(1.72, GROUND - 1.9 * (1 - up), 0.55);
      tube.rotation.z = -0.72 + 0.07 * Math.sin(u * 1.4) * env(u, 1, 1.4, 3.6, 4);
      pts.forEach((s, i) => {
        s.scale.setScalar(Math.max(0.001, night * (0.13 + 0.06 * Math.sin(u * 2.2 + i * 1.7))));
      });
      if (at(u, 3.9, 4.7) && k.due('shoot', 0.016)) {
        const f = (u - 3.9) / 0.8;
        k.emit('dot', { x: mix(0.2, 3.1, f), y: mix(2.15, 1.35, f), z: -0.4, ttl: 0.55, size: 0.11, grow: 0.1, color: '#ffffff' });
      }
    };
  },
};
export const IDEAS: Act[] = [bug, fire, merge, queued, install, memory, rocket, sign, kite, telescope];
