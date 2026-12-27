/** Lost in thought: now and then, when a think takes long. */
import { TubeGeometry, Curve } from 'three';
import { hands } from '../moves';
import type { Act } from './index';
import type { Kit} from './kit';
import { Vector3, arc, env, go, mix, pop, rand, rise } from './kit';

const CLOUD = '#eef1f7', INK = '#6c7484';
/** His thought: a soft cloud with three dots, beside his head. */
function thought(k: Kit) {
  const g = k.group(), m = k.std(CLOUD, 0.9);
  [[-0.38, 0, 0.27], [0, 0.08, 0.36], [0.38, 0, 0.28], [-0.16, -0.12, 0.26], [0.18, -0.12, 0.27]].forEach(([x, y, r]) => (k.ball(r, m, x, y, 0, g).scale.z = 0.6));
  const dots = [-1, 0, 1].map((i) => k.ball(0.085, k.flat(INK), i * 0.26, -0.01, 0.3, g));
  const tail = [k.ball(0.1, m), k.ball(0.06, m)];
  const t = k.group();
  t.add(...tail);
  tail[0].position.set(0.88, 1.02, 0.4);
  tail[1].position.set(0.72, 0.84, 0.5);
  return { g, dots, tail: t };
}
const TX = 1.35, TY = 1.5;

const bonk: Act = {
  id: 'bonk',
  secs: 4.4,
  mood: 'working',
  work: 'edit',
  pose(u, p, e) {
    const hits = [0.9, 1.6, 2.3];
    let down = 0;
    for (const h of hits) down = Math.max(down, Math.pow(arc(u, h - 0.42, h + 0.42), 2.4));
    const lie = env(u, 2.3, 2.4, 3.3, 3.7), k = Math.max(down, lie);
    p.pitch = mix(p.pitch, 0.62, k);
    p.squash -= 0.1 * k;
    p.yaw = mix(p.yaw, 0, 0.9);
    hands(p, 1 - go(u, 3.6, 4), [-0.92, -0.56, 0.7], [0.92, -0.56, 0.7]);
    p.ant = mix(p.ant, k * 0.8, 0.8);
    e.face = u < 0.4 ? undefined : u > 3.8 ? undefined : lie > 0.3 ? 'sad' : k > 0.4 ? 'sleepy' : 'thinking';
  },
  make: (k) => () => {
    for (const h of [0.9, 1.6, 2.3])
      if (k.crossed(h)) {
        k.burst('spark', 0, -0.35, 1.6, 6, '#ffe066', 1.1, 0.22);
        k.emit(h > 2 ? 'code' : 'term', { x: rand(-0.4, 0.4), y: 0, z: 1.5, vx: rand(-0.9, 0.9), vy: 1.5, gravity: 2.4, ttl: 1.1, size: 0.42, spin: 2, color: k.accent });
      }
  },
};

const slowSpin: Act = {
  id: 'slowSpin',
  secs: 5.2,
  mood: 'thinking',
  pose(u, p, e) {
    const k = env(u, 0, 0.4, 4.8, 5.2), step = Math.sin(u * 9);
    e.spin = go(u, 0.4, 4.7) * Math.PI * 4;
    e.feet[0].y += 0.07 * Math.max(0, step) * k;
    e.feet[1].y += 0.07 * Math.max(0, -step) * k;
    p.roll += step * 0.03 * k;
    e.face = 'thinking';
  },
  make(k) {
    const g = k.group(), dots = [0, 1, 2].map((i) => k.ball(0.13, k.std(['#f0528f', '#f7c948', '#35d399'][i]), 0, 0, 0, g));
    return (u) => {
      const on = pop(u, 0.2, 0.4) * (1 - go(u, 4.7, 5.05));
      dots.forEach((d, i) => {
        const a = -go(u, 0.3, 4.8) * Math.PI * 7 + (i * Math.PI * 2) / 3;
        d.position.set(Math.sin(a) * 1.42, 0.62 + Math.sin(u * 2.4 + i * 2) * 0.14, Math.cos(a) * 0.9);
        d.scale.setScalar(Math.max(0.01, on));
      });
    };
  },
};

/** The thread of his thought: out of the cloud and round and round him. */
class Thread extends Curve<Vector3> {
  override getPoint(s: number, out = new Vector3()): Vector3 {
    if (s < 0.16) {
      const f = s / 0.16;
      return out.set(mix(TX - 0.2, 0.62, f), mix(TY - 0.1, 0.78, f), mix(0.35, 0.62, f) + 0.25 * Math.sin(f * Math.PI));
    }
    const f = (s - 0.16) / 0.84, a = 0.8 + f * Math.PI * 7.4, y = 0.78 - f * 1.12 + Math.sin(a * 0.5) * 0.12;
    const r = Math.sqrt(Math.max(0.1, 1.26 - y * y * 0.55)) * 1.04;
    return out.set(Math.sin(a) * r, y, Math.cos(a) * r);
  }
}
const tangle: Act = {
  id: 'tangle',
  secs: 5.6,
  mood: 'thinking',
  view: [0.6, 0.66],
  pose(u, p, e) {
    const tied = env(u, 1.6, 2.1, 3.6, 4), w = Math.sin(u * 13) * env(u, 2.2, 2.4, 3.4, 3.7);
    p.yaw = mix(p.yaw, Math.sin(u * 4) * 0.25, env(u, 0.6, 1, 2, 2.2));
    hands(p, tied, [-0.86, -0.36, 0.42], [0.86, -0.36, 0.42]);
    p.roll += w * 0.09;
    p.yaw = mix(p.yaw, w * 0.35, tied);
    p.squash += 0.05 * tied;
    p.lift += 0.18 * arc(u, 3.6, 4);
    e.face = u < 0.8 ? 'thinking' : u < 2 ? 'waiting' : u < 3.7 ? 'sad' : u < 5 ? 'happy' : undefined;
    if (u > 0.8 && u < 2) {
      e.gx = Math.sin(u * 7);
      e.gy = 0.3;
    }
  },
  make(k) {
    const th = thought(k), body = k.group(k.rig.buddy), geo = new TubeGeometry(new Thread(), 260, 0.05, 6), m = k.mesh(geo, k.std('#f7c948'), 0, 0, 0, body), n = geo.index!.count;
    return (u) => {
      const on = pop(u, 0, 0.35) * (1 - go(u, 5.1, 5.5)), out = go(u, 0.7, 2.2), back = go(u, 3.65, 4.7);
      th.g.position.set(TX, TY + Math.sin(u * 2) * 0.03, 0);
      th.g.scale.setScalar(Math.max(0.01, on * 0.92));
      th.tail.visible = on > 0.5;
      th.dots.forEach((d, i) => d.scale.setScalar(Math.max(0.01, 1 - go(out * 3, i, i + 0.8) + go(back * 3, i, i + 0.8))));
      // Pulled out and wound back: only how much of it is drawn changes.
      geo.setDrawRange(0, Math.floor((n * out * (1 - back)) / 36) * 36);
      m.visible = out > 0 && back < 1;
    };
  },
};

const balloon: Act = {
  id: 'balloon',
  secs: 5.2,
  mood: 'thinking',
  view: [0.6, 0.7],
  pose(u, p, e) {
    for (const t of [0.9, 1.8, 2.7]) {
      p.squash += 0.07 * arc(u, t - 0.4, t) - 0.08 * arc(u, t, t + 0.5);
      p.pitch += -0.12 * arc(u, t, t + 0.5);
    }
    p.yaw = mix(p.yaw, 0.42, env(u, 0.3, 0.6, 3.5, 3.8));
    hands(p, env(u, 0.5, 0.8, 3.2, 3.4), [-0.6, 0.08, 1.0], [0.72, 0.12, 0.98]);
    p.lift += 0.16 * arc(u, 3.55, 3.85);
    p.earDroop = mix(p.earDroop, -0.4, env(u, 3.5, 3.6, 3.9, 4.3));
    e.face = u < 0.6 ? 'thinking' : u < 3.5 ? 'listening' : u < 4.4 ? 'waiting' : 'happy';
    if (u < 3.5) {
      e.gx = 0.7;
      e.gy = -0.8;
    }
  },
  make(k) {
    const th = thought(k);
    return (u) => {
      const full = 0.72 + 0.3 * go(u, 0.9, 1.4) + 0.34 * go(u, 1.8, 2.3) + 0.4 * go(u, 2.7, 3.2), again = pop(u, 4.2, 0.35) * (1 - go(u, 4.85, 5.15)), whole = u < 3.5;
      const q = 1 + 0.025 * Math.sin(u * 40) * go(u, 3, 3.4), s = whole ? pop(u, 0, 0.35) * full * q : again * 0.8;
      th.g.position.set(TX - 0.08 + (whole ? (full - 0.7) * 0.18 : 0), TY + (whole ? -(full - 0.7) * 0.12 : 0), 0);
      th.g.scale.setScalar(Math.max(0.01, s));
      th.g.visible = s > 0.02;
      th.tail.visible = whole;
      if (k.crossed(3.5)) {
        for (let i = 0; i < 11; i++) {
          const a = (i / 11) * Math.PI * 2;
          k.emit('dot', { x: TX + Math.cos(a) * 0.6, y: TY - 0.1 + Math.sin(a) * 0.4, z: 0.4, vx: Math.cos(a) * 1.5, vy: Math.sin(a) * 1.2 + 0.3, gravity: 1.2, ttl: 0.75, size: rand(0.12, 0.24), grow: 0.4, color: CLOUD });
        }
        k.rig.impulse(-1);
      }
    };
  },
};

/** Tells a rubber duck what is wrong, and hears the answer himself. */
const duck: Act = {
  id: 'duck',
  secs: 7,
  mood: 'thinking',
  view: [0.6, 0.72],
  clip: true,
  pose(u, p, e) {
    const talk = env(u, 0.7, 1, 4.1, 4.4), aha = env(u, 4.7, 4.85, 6, 6.4);
    p.yaw = mix(p.yaw, 0.62, env(u, 0.3, 0.7, 4.3, 4.7));
    p.pitch = mix(p.pitch, 0.12, talk);
    p.roll = mix(p.roll, 0, talk);
    hands(p, talk, [-0.95, -0.15 + Math.sin(u * 4.2) * 0.22, 0.6], [0.8, 0.05 + Math.sin(u * 4.2 + 1.8) * 0.25, 0.95]);
    p.lift += 0.03 * Math.abs(Math.sin(u * 6)) * talk + 0.34 * arc(u, 4.75, 5.2);
    hands(p, aha, [-0.95, -0.2, 0.3], [0.66, 0.92, 0.6]);
    e.face = aha > 0.3 ? 'excited' : u > 4.2 && u < 4.75 ? 'waiting' : talk > 0.4 ? 'speaking' : undefined;
    if (talk > 0.4) {
      e.gx = 0.85;
      e.gy = 0.7;
    }
  },
  make(k) {
    const g = k.group(), y = k.std('#ffd23f', 0.45);
    const b = k.ball(0.42, y, 0, 0.36, 0, g);
    b.scale.set(1.22, 0.82, 0.95);
    const tail = k.ball(0.2, y, 0.48, 0.52, 0, g);
    tail.scale.set(1, 0.6, 0.7);
    const head = k.group(g);
    k.ball(0.29, y, 0, 0, 0, head);
    const bill = k.ball(0.13, k.std('#ff8a3c'), -0.3, -0.05, 0.06, head);
    bill.scale.set(1.3, 0.5, 0.9);
    [-0.02, 0.2].forEach((z, i) => k.ball(0.05, k.flat('#1d2230'), -0.2 + i * 0.08, 0.07, 0.19 + z * 0.3, head));
    const bulb = k.sprite('spark', '#ffe066', 0.7, k.group(), 0.05, 1.98, 0.8);
    return (u) => {
      const up = rise(u, 0.1) * (1 - go(u, 6.3, 6.8)), nod = arc(u, 2, 2.35) + arc(u, 3.2, 3.5), squeak = arc(u, 4.35, 4.7);
      g.position.set(1.92, GROUND0 - 1.4 * (1 - up), 0.5);
      g.scale.set(1 + 0.12 * squeak, 1 - 0.2 * squeak, 1);
      g.rotation.z = Math.sin(u * 1.7) * 0.04;
      head.position.set(-0.24, 0.86 - nod * 0.05, 0.05);
      head.rotation.z = 0.3 * nod;
      if (k.crossed(4.5)) k.emit('note', { x: 1.5, y: 0.35, z: 0.9, vx: -0.1, vy: 0.7, ttl: 0.9, size: 0.34, color: '#ffd23f' });
      const s = pop(u, 4.75, 0.3) * (1 - go(u, 5.9, 6.2));
      bulb.visible = s > 0.01;
      bulb.scale.setScalar(Math.max(0.01, s * 0.62));
      bulb.material.rotation = u * 0.8;
    };
  },
};
const GROUND0 = -1.02;
export const THINKS: Act[] = [bonk, slowSpin, tangle, balloon, duck];
