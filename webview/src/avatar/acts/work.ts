/** While he works, and when something is out of the ordinary. */
import type { Pose } from '../moves';
import { hands } from '../moves';
import type { Act } from './index';
import { BLUE, DARK, GREEN, GREY, GROUND, Group, PAPER, RED, Vector3, YELLOW, arc, at, clamp, drop, env, go, mix, pop, rand, rise } from './kit';

type G = CanvasRenderingContext2D;
const bar = (g: G, x: number, y: number, w: number, h: number, c: string): void => {
  if (w <= 0.5) return;
  g.fillStyle = c;
  g.beginPath();
  g.roundRect(x, y, w, h, h / 2);
  g.fill();
};
/** A small screen that floats beside him and shows what kind of thing he is doing. Drawn 12 times a second. */
function panel(id: Act['id'], secs: number, work: 'build' | 'edit' | 'search', light: boolean, draw: (g: G, u: number, accent: string) => void): Act {
  return {
    id,
    secs,
    mood: 'working',
    work,
    view: [0.6, 0.9],
    pose(u, p) {
      const look = env(u, 0.3, 0.6, 0.9, 1.2);
      p.yaw = mix(p.yaw, 0.4, look);
    },
    make(k) {
      const g = k.group();
      k.slab(1.86, 1.34, 0.08, 0.14, k.std(light ? '#d7dce5' : '#3a4150'), 0, 0, 0, g);
      const pic = k.picture(1.72, 1.2, 258, 180, g);
      pic.mesh.position.z = 0.05;
      return (u) => {
        const on = pop(u, 0.2, 0.4) * (1 - go(u, secs - 0.4, secs - 0.1));
        g.visible = on > 0.01;
        g.scale.setScalar(Math.max(0.01, on));
        g.position.set(2.2, 0.62 + Math.sin(u * 1.8) * 0.04, 0.2);
        g.rotation.y = -0.28;
        if (g.visible && k.due('screen', 0.08))
          pic.redraw((c) => {
            c.fillStyle = light ? '#f7f8fa' : '#14171d';
            c.beginPath();
            c.roundRect(0, 0, 258, 180, 14);
            c.fill();
            c.save();
            c.clip();
            draw(c, u, k.accent);
            c.restore();
          });
      };
    },
  };
}
const INKS = ['#8ab4f8', '#c7ccd6', '#e2b56b', '#c7ccd6', '#9aa3b2'];
const terminal = panel('scrTerminal', 5.4, 'build', false, (g, u, accent) => {
  g.font = '700 22px ui-monospace, Menlo, Consolas, monospace';
  g.fillStyle = GREEN;
  g.fillText('›', 16, 34);
  const typed = clamp((u - 0.7) / 0.7, 0, 1);
  bar(g, 36, 20, 120 * typed, 12, '#eef1f6');
  if (typed < 1 || Math.floor(u * 3) % 2) bar(g, 40 + 120 * typed, 16, 9, 20, accent);
  for (let i = 0; i < 5; i++) {
    const on = clamp((u - 1.6 - i * 0.42) / 0.15, 0, 1), ok = u > 1.9 + i * 0.42;
    g.globalAlpha = on;
    g.fillStyle = ok ? GREEN : '#59606e';
    g.beginPath();
    g.arc(24, 60 + i * 23, 6, 0, 7);
    g.fill();
    bar(g, 40, 54 + i * 23, [130, 94, 150, 110, 76][i], 11, '#a9b1bf');
    g.globalAlpha = 1;
  }
});
const diff = panel('scrDiff', 5.4, 'edit', false, (g, u) => {
  const rows = [150, 118, 170, 96, 140, 124];
  const out = go(u, 1.3, 1.9), inn = go(u, 2, 2.9);
  rows.forEach((w, i) => {
    const y = 18 + i * 26, hit = i === 2;
    if (hit) {
      g.fillStyle = `rgba(240,97,109,${0.28 * env(u, 0.9, 1.1, 1.7, 2)})`;
      g.fillRect(0, y - 7, 258, 26);
      g.fillStyle = `rgba(79,209,139,${0.28 * go(u, 2, 2.2)})`;
      g.fillRect(0, y - 7, 258, 26);
      bar(g, 30, y, w * (1 - out), 12, u < 0.9 ? '#a9b1bf' : RED);
      bar(g, 30, y, 200 * inn, 12, GREEN);
    } else bar(g, 30 + (i % 3 ? 16 : 0), y, w, 12, INKS[i % 5]);
    bar(g, 10, y + 2, 10, 8, '#454c5a');
  });
});
const reading = panel('scrRead', 5.4, 'search', true, (g, u, accent) => {
  const n = clamp((u - 0.6) / 0.62, 0, 6.4), row = Math.floor(n), up = 25 * go(u, 3, 3.6);
  const w = [176, 204, 150, 190, 120, 200, 164, 188];
  w.forEach((x, i) => {
    const y = 20 + i * 25 - up, on = i === row;
    if (on) {
      g.fillStyle = accent;
      g.globalAlpha = 0.28;
      g.beginPath();
      g.roundRect(12, y - 7, 234, 25, 7);
      g.fill();
      g.globalAlpha = 1;
    }
    bar(g, 24, y, x, 11, on ? '#3c4350' : '#b9c0cb');
  });
});
const web = panel('scrWeb', 5.8, 'search', true, (g, u, accent) => {
  g.fillStyle = '#e4e8ee';
  g.fillRect(0, 0, 258, 30);
  [RED, YELLOW, GREEN].forEach((c, i) => {
    g.fillStyle = c;
    g.beginPath();
    g.arc(16 + i * 15, 15, 5, 0, 7);
    g.fill();
  });
  bar(g, 66, 8, 176, 14, '#ffffff');
  const load = clamp((u - 0.6) / 0.8, 0, 1);
  if (load < 1) bar(g, 0, 28, 258 * load, 4, accent);
  if (load < 1) return;
  g.save();
  g.beginPath();
  g.rect(0, 30, 258, 150);
  g.clip();
  g.translate(0, -96 * go(u, 2.4, 3.4) - 60 * go(u, 3.9, 4.6));
  const sky = g.createLinearGradient(0, 40, 0, 110);
  sky.addColorStop(0, '#7cc3ff');
  sky.addColorStop(1, '#d8efff');
  g.fillStyle = sky;
  g.beginPath();
  g.roundRect(14, 42, 230, 70, 8);
  g.fill();
  g.fillStyle = '#5a9f73';
  g.beginPath();
  g.moveTo(14, 112);
  g.lineTo(80, 66);
  g.lineTo(128, 98);
  g.lineTo(170, 74);
  g.lineTo(244, 112);
  g.fill();
  [200, 220, 176, 210, 120, 216, 190, 204, 140].forEach((w, i) => bar(g, 16, 126 + i * 22, w, 11, i === 4 ? accent : '#b9c0cb'));
  g.restore();
});
const reply = panel('scrReply', 5.4, 'edit', true, (g, u, accent) => {
  const w = [110, 210, 224, 196, 0, 218, 204, 130], done = (u - 0.6) * 260;
  let left = done;
  w.forEach((x, i) => {
    const y = 18 + i * 20, n = clamp(left, 0, x);
    bar(g, 18, y, n, i ? 10 : 13, i ? '#a4acb9' : '#3c4350');
    if (n < x && left > 0) bar(g, 22 + n, y - 3, 7, 17, accent);
    left -= x;
  });
});

/** Hops from key to key on keys as big as he is. */
const bigKeys: Act = {
  id: 'bigKeys',
  secs: 5.2,
  mood: 'idle',
  view: [0.8, 0.8],
  clip: true,
  pose(u, p, e) {
    const s = hopAt(u);
    e.x = s.x;
    e.y = 0.26 * env(u, 0.1, 0.45, 4.6, 5) - 0.1 * s.land;
    p.lift += 0.32 * s.air;
    p.squash += 0.08 * s.air - 0.12 * s.land;
    p.yaw = mix(p.yaw, s.dir * 0.4, s.air);
    hands(p, s.air, [-1.06, 0.4, 0.2], [1.06, 0.4, 0.2]);
    e.feet[0].rx = e.feet[1].rx = 0.4 * s.air;
    e.face = 'happy';
    e.gx = s.dir * 0.6;
    e.gy = 0.7;
    e.shade = 0;
  },
  make(k) {
    const g = k.group();
    const keys = [-1, 0, 1].map((i) => {
      const b = new Group();
      g.add(b);
      b.position.x = i * 1.12;
      k.slab(1.04, 1.1, 0.42, 0.16, k.std('#39404d'), 0, 0, 0, b).rotation.x = -Math.PI / 2;
      k.slab(0.86, 0.92, 0.1, 0.14, k.std('#525b6b'), 0, 0.23, 0, b).rotation.x = -Math.PI / 2;
      const lit = k.slab(1.06, 0.1, 0.05, 0.05, k.flat('#ffffff', 0.99), 0, -0.02, 0.57, b);
      return { b, lit, v: 0 };
    });
    return (u, dt) => {
      const on = env(u, 0, 0.4, 4.7, 5.1), s = hopAt(u);
      keys.forEach((q, i) => {
        const down = s.on === i - 1 && s.air < 0.05 && u > 0.5 ? 1 : 0;
        q.v = mix(q.v, down, 1 - Math.exp(-dt * 22));
        q.b.position.y = GROUND + 0.12 - 0.12 * q.v - 0.7 * (1 - on);
        const m = q.lit.material as unknown as { opacity: number; color: { set(c: string): void } };
        m.color.set(k.accent);
        m.opacity = 0.25 + 0.75 * q.v;
      });
      HOPS.forEach((h, i) => {
        if (i && k.crossed(h[0] + 0.34)) k.emit(i % 2 ? 'code' : 'term', { x: h[1] * 1.12 + 0.75, y: 0.4, z: 0.9, vy: 0.75, vx: 0.15, ttl: 1.1, size: 0.5, color: k.accent });
      });
    };
  },
};
/** When he jumps, and to which key. */
const HOPS: [number, number][] = [[-1, 0], [0.7, 1], [1.25, 0], [1.75, -1], [2.3, 0], [2.75, 1], [3.3, -1], [3.95, 0]];
function hopAt(u: number): { x: number; air: number; land: number; on: number; dir: number } {
  let i = 0;
  while (i + 1 < HOPS.length && u >= HOPS[i + 1][0]) i++;
  const [t, to] = HOPS[i], from = i ? HOPS[i - 1][1] : 0, f = i ? clamp((u - t) / 0.34, 0, 1) : 1;
  return { x: mix(from, to, f) * 1.12, air: i ? Math.sin(f * Math.PI) : 0, land: i ? arc(u, t + 0.32, t + 0.5) : 0, on: f < 1 ? 9 : to, dir: i ? Math.sign(to - from) : 0 };
}

/** The conversation is compacted: line by line pressed into one. */
const PRESS = [1.15, 3.35];
const pressed = (u: number): { h: number; round: number } => {
  const r = u < 2.55 ? 0 : 1, t = PRESS[r], flat = drop(u, t - 0.12, t + 0.05), come = r ? go(u, 2.5, 2.85) : go(u, 0.1, 0.5);
  return { h: come * mix(0.7, 0.16, flat) + (flat === 1 ? 0.1 * Math.exp(-(u - t) * 7) * Math.sin((u - t) * 24) : 0), round: r };
};
const compact: Act = {
  id: 'compact',
  secs: 5.4,
  mood: 'idle',
  view: [0.72, 0.72],
  clip: true,
  pose(u, p, e) {
    const s = pressed(u), t = PRESS[s.round];
    const air = arc(u, t - 0.55, t), hit = arc(u, t, t + 0.25), away = go(u, 4.7, 5);
    e.y = s.h * 0.62 * (1 - away);
    p.lift += 0.27 * air + 0.1 * arc(u, 2.45, 2.85);
    p.squash += 0.07 * air - 0.16 * hit - 0.07 * arc(u, t - 0.8, t - 0.5);
    hands(p, air, [-1.04, 0.45, 0.2], [1.04, 0.45, 0.2]);
    p.yaw = mix(p.yaw, 0, 0.8);
    e.shade = 0;
    e.gy = 0.8;
    e.gx = 0;
    e.face = u > PRESS[1] + 0.2 ? 'happy' : at(u, t - 0.15, t + 0.3) ? 'sleepy' : 'idle';
  },
  make(k) {
    const g = k.group(), rows = [0, 1, 2, 3, 4].map((i) => k.slab(1, 0.15, 0.62, 0.06, k.std(['#8ab4f8', '#e8ebf1', '#e2b56b', '#e8ebf1', '#7fcfa0'][i]), 0, 0, 0, g));
    const one = k.slab(1.9, 0.15, 0.64, 0.06, k.std(k.accent), 0, 0, 0, g), w = [1.5, 1.85, 1.2, 1.7, 1.4];
    return (u) => {
      const s = pressed(u), t = PRESS[s.round], flat = u > t + 0.02;
      const leave = s.round ? go(u, 4.75, 5.2) : 0;
      rows.forEach((m, i) => {
        m.visible = !flat;
        m.scale.x = w[(i + s.round * 2) % 5];
        m.position.set(((i * 37) % 7) * 0.03 - 0.09, GROUND - 0.02 + (i + 0.5) * (s.h / 5), 0.45);
        m.scale.y = Math.max(0.05, s.h / 0.7);
      });
      one.visible = flat;
      one.scale.set(1 + 0.12 * arc(u, t, t + 0.3), Math.max(0.3, s.h / 0.16), 1);
      one.position.set(0, GROUND - 0.02 + s.h / 2 - 0.4 * leave, 0.45);
      if (k.crossed(t)) {
        k.puff(-0.8, GROUND + 0.1, 0.9, 5);
        k.puff(0.8, GROUND + 0.1, 0.9, 5);
      }
    };
  },
};

/** A command that still runs after he has left his desk. */
const background: Act = {
  id: 'background',
  secs: 7,
  mood: 'idle',
  view: [0.6, 0.86],
  clip: true,
  pose(u, p, e) {
    const w = Math.sin(u * 3.6), hum = env(u, 0.8, 1.2, 4.3, 4.6), look = env(u, 4.5, 4.7, 5.6, 6);
    p.roll += w * 0.06 * hum;
    p.yaw = mix(p.yaw, 0.55, look);
    p.pitch += 0.12 * arc(u, 5.1, 5.35);
    if (hum > 0.5) e.face = 'happy';
    if (look > 0.4) {
      e.face = u > 5 ? 'happy' : 'idle';
      e.gx = 0.9;
      e.gy = 0.6;
    }
  },
  make(k) {
    const g = k.group();
    k.slab(1.12, 0.84, 0.1, 0.1, k.std('#4a5262'), 0, 0.72, 0, g);
    k.rod(0.06, 0.06, 0.3, k.std('#4a5262'), 0, 0.2, 0, g);
    k.slab(0.6, 0.07, 0.4, 0.03, k.std('#5d6677'), 0, 0.04, 0, g);
    const pic = k.picture(1, 0.72, 150, 108, g);
    pic.mesh.position.set(0, 0.72, 0.06);
    g.position.set(2, GROUND, 0.2);
    g.rotation.y = -0.25;
    return (u) => {
      const up = rise(u, 0.15) * (1 - go(u, 6, 6.4)), done = u > 4.5;
      g.position.y = GROUND - 1.5 * (1 - up);
      if (k.due('scr', 0.1))
        pic.redraw((c) => {
          c.fillStyle = '#14171d';
          c.fillRect(0, 0, 150, 108);
          if (done) {
            const s = pop(u, 4.5, 0.3);
            c.strokeStyle = GREEN;
            c.lineWidth = 13;
            c.lineCap = c.lineJoin = 'round';
            c.beginPath();
            c.moveTo(75 - 28 * s, 56);
            c.lineTo(75 - 8 * s, 56 + 20 * s);
            c.lineTo(75 + 30 * s, 56 - 22 * s);
            c.stroke();
            return;
          }
          const off = (u * 16) % 20;
          for (let i = 0; i < 7; i++) {
            const n = Math.floor((u * 16) / 20) + i;
            bar(c, 12 + (n % 3 ? 14 : 0), i * 20 - off, 40 + ((n * 47) % 70), 9, n % 4 ? '#8f98a8' : GREEN);
          }
        });
      if (at(u, 1, 4.2) && k.due('note', 0.8)) k.emit('note', { x: -0.95, y: 0.9, z: 0.8, vx: -0.18, vy: 0.55, ttl: 1.4, size: 0.34, color: k.accent, spin: 0.8 });
      if (k.crossed(4.55)) k.burst('spark', 2, -0.2, 0.8, 7, '#b9ffcc', 1, 0.2);
    };
  },
};

/** Rings leave the antenna and break off; then one gets through. */
const offline: Act = {
  id: 'offline',
  secs: 6.6,
  mood: 'idle',
  pose(u, p, e) {
    const up = env(u, 0.3, 0.6, 4.6, 5), tap = env(u, 2.5, 2.75, 3.4, 3.7), ok = env(u, 4.6, 4.8, 6, 6.4);
    p.pitch = mix(p.pitch, -0.14, up);
    p.yaw = mix(p.yaw, 0, up);
    if (up > 0.5) {
      e.gx = 0;
      e.gy = -1;
      e.face = u < 2 ? 'idle' : 'waiting';
    }
    hands(p, tap, [-0.95, -0.28, 0.25], [0.34, 1.16 + Math.sin(u * 24) * 0.1, 0.42]);
    p.ant = mix(p.ant, Math.sin(u * 24) * 0.5, tap);
    p.earDroop = mix(p.earDroop, 0.45, env(u, 1.8, 2.1, 4.5, 4.7));
    p.lift += 0.2 * arc(u, 4.75, 5.15);
    if (ok > 0.4) e.face = 'happy';
  },
  make(k) {
    const g = k.group(), v = new Vector3();
    // Like ((•)): three on either side of the bulb.
    const arcs = [0, 1, 2].flatMap((i) =>
      [0, Math.PI].map((turn) => {
        const m = k.ring(0.3 + i * 0.21, 0.052, k.flat('#ffffff', 0.99), 0, 0, 0.1, g, 1.5);
        m.rotation.z = turn - 0.75;
        m.userData.i = i;
        return m;
      }),
    );
    const no = k.sprite('cross', RED, 0.34, g, 0, 0, 0.3);
    const tries = [0.6, 1.9, 3.4], T = 1.15;
    return (u) => {
      k.rig.bulb.getWorldPosition(v);
      g.position.set(v.x, Math.min(v.y, 1.6), 0);
      const good = u > 4.6;
      const from = good ? 4.6 : ([...tries].reverse().find((t) => u >= t) ?? 99);
      const s = u - from;
      arcs.forEach((m) => {
        const i = m.userData.i as number;
        const on = good ? env(s, i * 0.12, i * 0.12 + 0.12, 1.2, 1.5) : i === 2 ? 0 : env(s, i * 0.24, i * 0.24 + 0.14, 0.62, 0.8);
        m.visible = on > 0.01;
        const mat = m.material as unknown as { opacity: number; color: { set(c: string): void } };
        mat.color.set(good ? GREEN : i === 1 && s > 0.45 ? RED : BLUE);
        mat.opacity = on;
      });
      const x = good ? 0 : pop(s, 0.5, 0.2) * (1 - go(s, 0.9, T));
      no.visible = x > 0.01;
      no.position.set(0.98, 0, 0.4);
      no.scale.setScalar(0.34 * Math.max(0.01, x));
    };
  },
};

/** The limit is reached: asleep on the laptop until the clock rings. */
const usageOut: Act = {
  id: 'usageOut',
  secs: 7.6,
  mood: 'idle',
  view: [0.6, 0.8],
  clip: true,
  pose(u, p, e) {
    const down = env(u, 0.7, 1.3, 5.5, 5.7);
    p.pitch = mix(p.pitch, 0.52, down);
    p.squash += (-0.12 + Math.sin(u * 2) * 0.03) * down;
    p.roll += 0.1 * down;
    p.earDroop = mix(p.earDroop, 0.9, down);
    p.ant = mix(p.ant, 0.9, down);
    p.yaw = mix(p.yaw, 0, Math.max(down, 0.5));
    hands(p, down, [-0.92, -0.62, 0.72], [0.92, -0.62, 0.72]);
    p.lift += 0.38 * arc(u, 5.55, 5.95);
    hands(p, env(u, 5.55, 5.65, 5.9, 6.2), [-1.0, 0.7, 0.2], [1.0, 0.7, 0.2]);
    e.face = down > 0.4 || (u < 0.8 && u > 0.35) ? 'sleepy' : u > 5.5 && u < 6 ? 'excited' : u >= 6 ? 'happy' : undefined;
  },
  make(k) {
    const g = k.group();
    k.disc(0.5, k.flat('#f7f4ee'), 0, 0, 0.09, g);
    k.ring(0.52, 0.09, k.std(k.accent), 0, 0, 0.05, g);
    k.rod(0.52, 0.52, 0.16, k.std(k.accent), 0, 0, 0, g).rotation.x = Math.PI / 2;
    [-1, 1].forEach((s) => k.ball(0.15, k.std(YELLOW), s * 0.36, 0.52, 0, g));
    [-1, 1].forEach((s) => (k.rod(0.04, 0.04, 0.22, k.std(GREY), s * 0.32, -0.56, 0, g).rotation.z = s * 0.4));
    const hand = (w: number, l: number, c: string) => {
      const p = new Group();
      p.position.z = 0.12;
      g.add(p);
      k.box(w, l, 0.02, k.flat(c), 0, l / 2, 0, p);
      return p;
    };
    const min = hand(0.06, 0.38, DARK), hour = hand(0.08, 0.25, DARK);
    return (u) => {
      const up = rise(u, 1.2) * (1 - go(u, 6.6, 7)), ring = env(u, 5, 5.05, 5.9, 6);
      g.visible = up > 0.01;
      g.position.set(1.85, GROUND + 0.68 - 1.6 * (1 - up) + 0.05 * Math.abs(Math.sin(u * 30)) * ring, 0.3);
      g.rotation.z = Math.sin(u * 42) * 0.12 * ring;
      const time = go(u, 1.6, 5) * Math.PI * 6;
      min.rotation.z = -time;
      hour.rotation.z = -time / 12 - 2;
      if (at(u, 1.5, 4.9) && k.due('z', 0.85)) k.emit('zed', { x: 0.55, y: 0.75, z: 1.1, vx: 0.22, vy: 0.5, ttl: 1.7, size: 0.2, grow: 2.1, color: '#c9d0f2' });
      if (ring > 0.5 && k.due('ring', 0.16)) k.emit('streak', { x: 1.85 + rand(-0.6, 0.6), y: 0.45, z: 0.4, vy: 0.8, ttl: 0.25, size: 0.4, color: YELLOW, rot: Math.PI / 2 });
    };
  },
};

/** The same wait, awake: a nightcap, a cocoa, and he nods off for a moment. */
const nightcap: Act = {
  id: 'nightcap',
  secs: 7,
  mood: 'idle',
  pose(u, p, e) {
    const has = env(u, 0.4, 0.8, 6.2, 6.7), sip = env(u, 1.4, 1.75, 2.2, 2.6), nod = env(u, 3.2, 4.6, 4.7, 4.85), up = env(u, 4.8, 4.9, 5.2, 5.6);
    hands(p, has, [-0.3, -0.36 + 0.2 * sip, 1.2], [0.3, -0.36 + 0.2 * sip, 1.2]);
    p.pitch = mix(p.pitch, -0.1, sip);
    p.pitch = mix(p.pitch, 0.34, nod);
    p.roll += 0.12 * nod;
    p.squash += -0.05 * nod + 0.06 * up;
    p.lift += 0.1 * arc(u, 4.78, 5.05);
    p.yaw = mix(p.yaw, 0, has);
    e.face = sip > 0.4 || nod > 0.25 ? 'sleepy' : up > 0.3 ? 'waiting' : u > 2.4 && u < 3.1 ? 'happy' : undefined;
  },
  make(k) {
    const cup = k.group(k.rig.torso), cap = k.group(k.rig.torso), ant = k.rig.antenna;
    k.restore(() => (ant.visible = true));
    k.rod(0.24, 0.2, 0.36, k.std(PAPER), 0, 0, 0, cup);
    k.disc(0.2, k.flat('#6b4128'), 0, 0.185, 0, cup).rotation.x = -Math.PI / 2;
    k.ring(0.12, 0.035, k.std(PAPER), 0.27, 0, 0, cup);
    const c1 = '#5b7fd6', bandm = k.std('#f7f4ee');
    k.ring(0.6, 0.12, bandm, 0, 0, 0, cap).rotation.x = Math.PI / 2;
    const parts = [0, 1, 2, 3].map((i) => {
      const s = k.ball(0.6 - i * 0.13, k.std(i % 2 ? '#dfe6f7' : c1), 0, 0, 0, cap);
      return s;
    });
    const pom = k.ball(0.15, bandm, 0, 0, 0, cap);
    return (u) => {
      const has = pop(u, 0.4, 0.35) * (1 - go(u, 6.25, 6.6)), sip = env(u, 1.4, 1.75, 2.2, 2.6);
      cup.visible = has > 0.01;
      cup.scale.setScalar(Math.max(0.01, has));
      cup.position.set(0, -0.36 + 0.2 * sip, 1.28);
      cup.rotation.x = -0.55 * sip;
      const on = pop(u, 0.1, 0.4) * (1 - go(u, 6.4, 6.8));
      cap.visible = on > 0.01;
      ant.visible = on < 0.3;
      cap.position.set(0, 0.74 + (1 - Math.min(1, on)) * 0.8, 0);
      cap.scale.setScalar(Math.max(0.01, on));
      cap.rotation.z = -0.1;
      const sway = Math.sin(u * 2.2) * 0.06;
      parts.forEach((m, i) => {
        m.position.set(i * i * 0.075 + sway * i * 0.4, 0.1 + i * 0.22 - i * i * 0.02, 0);
        m.scale.set(1, 0.72, 1);
      });
      pom.position.set(0.95 + sway * 1.6, 0.52, 0);
      if (has > 0.9 && k.due('steam', 0.3)) k.emit('dot', { x: rand(-0.08, 0.08), y: 0.05, z: 1.3, vx: 0.05, vy: 0.45, ttl: 1.2, size: 0.09, grow: 2.4, color: '#cfd6e2' });
      if (at(u, 3.8, 4.7) && k.due('z', 0.5)) k.emit('zed', { x: 0.75, y: 0.9, z: 0.9, vx: 0.2, vy: 0.45, ttl: 1.2, size: 0.18, grow: 1.9, color: '#c9d0f2' });
    };
  },
};

/** A no: his head goes from side to side, less and less. */
const refuse: Act = {
  id: 'refuse',
  secs: 2.8,
  mood: 'idle',
  pose(u, p: Pose, e) {
    const on = env(u, 0.1, 0.35, 2.2, 2.7), swing = Math.sin((u - 0.35) * 8.2) * Math.exp(-(u - 0.35) * 0.75) * (u > 0.35 ? 1 : 0);
    p.yaw = mix(p.yaw, swing * 0.62, on);
    p.roll += -swing * 0.05 * on;
    p.pitch = mix(p.pitch, 0.05, on);
    hands(p, on, [0.18, -0.34, 1.16], [-0.18, -0.3, 1.2]);
    p.earDroop = mix(p.earDroop, 0.35, on);
    p.ant = mix(p.ant, -swing * 0.7, on);
    e.bench = 1 - on;
    if (on > 0.4) {
      e.face = 'thinking';
      e.gx = swing;
    }
  },
};
export const WORK: Act[] = [terminal, diff, reading, web, reply, bigKeys, compact, background, offline, usageOut, nightcap, refuse];
