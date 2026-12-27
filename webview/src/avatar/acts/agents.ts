/** Messages: to the sub-agents beside him (`crew.ts`), from them, and to another session. */
import type { Extra, Pose } from '../moves';
import { hands } from '../moves';
import type { Act } from './index';
import type { Kit} from './kit';
import { GREEN, GROUND, Group, Mini, PAPER, PaperPlane, Vector3, YELLOW, arc, at, clamp, env, go, lookOf, mix, pop, rise, sheet } from './kit';
import { MAX_CREW, placeOf } from './crew';
import { drawFace } from '../face';
import { CircleGeometry } from 'three';

const VIEW: [number, number] = [0.62, 0.62];
/** The helpers at work, or, when none is there, some it brings along. */
const crew = (k: Kit): Mini[] => {
  if (k.cast.crew?.length) return k.cast.crew;
  const g = k.group();
  return (k.cast.looks ?? [0, 1, 3]).slice(0, MAX_CREW).map((l, i) => new Mini(k, g, lookOf(l).color, lookOf(l).hat, placeOf(i, k.cast.side)));
};
const targetOf = (k: Kit, minis: readonly Mini[]): number => clamp(k.cast.target ?? minis.length - 1, 0, minis.length - 1);
/** Those at work are there already; those it brought come up at the start and go down at the end. */
const here = (k: Kit, u: number, i: number, secs: number): number => (k.cast.crew?.length ? 1 : rise(u, 0.05 + i * 0.12, 0.6) * (1 - go(u, secs - 0.5 + i * 0.05, secs - 0.1)));
/** He looks over to them. The poses are for helpers on his left; on the right they are mirrored. */
const over = (p: Pose, e: Extra, k: number, yaw = -0.62): void => {
  p.yaw = mix(p.yaw, yaw, k);
  p.pitch = mix(p.pitch, 0.02, k);
  if (k > 0.5) {
    e.gx = -0.9;
    e.gy = 0.2;
  }
};
/** A mini's hands when it holds a page up. */
const catchAt = (m: Mini, out: Vector3): Vector3 => out.set(m.x, GROUND + 0.62, m.z + 0.72);

function thrower(k: Kit): { draw(u: number, take: number, thr: number): void; from: Vector3; plane: PaperPlane } {
  const g = k.group(), page = sheet(k, g, 0.5, 0.62), plane = new PaperPlane(k, g, 0.92), a = new Vector3(), b = new Vector3(), from = new Vector3();
  return {
    from,
    plane,
    draw(u, take, thr) {
      // A sheet comes up between his hands, folds, and is a plane.
      k.hand(true, a);
      k.hand(false, b);
      const fold = go(u, take + 0.35, take + 0.75);
      page.visible = at(u, take, take + 0.75);
      page.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 + 0.24, Math.max(a.z, b.z) + 0.12);
      const s = pop(u, take, 0.3);
      page.scale.set(s * (1 - 0.95 * fold), s * (1 - 0.35 * fold), s);
      page.rotation.z = -0.5 * fold;
      if (u < thr) {
        plane.size(pop(u, take + 0.62, 0.25));
        const r = go(u, take + 0.75, thr - 0.12);
        plane.g.position.set(mix((a.x + b.x) / 2, a.x, r), mix((a.y + b.y) / 2 + 0.22, a.y + 0.2, r), mix(1.4, a.z + 0.1, r));
        plane.point(k.cast.side, 0.18 + 0.25 * r);
        from.copy(plane.g.position);
      }
    },
  };
}
/** His side of a throw to the left with his right hand. */
function throwPose(u: number, take: number, thr: number, p: Pose, e: Extra): void {
  const fold = env(u, take, take + 0.2, take + 0.75, take + 1), wind = env(u, take + 0.8, thr - 0.12, thr - 0.08, thr + 0.02), out = env(u, thr - 0.12, thr + 0.12, thr + 0.35, thr + 0.75);
  e.bench = 1 - env(u, take - 0.25, take, thr + 0.6, thr + 1);
  hands(p, fold, [-0.26, -0.2, 1.16], [0.26, -0.2, 1.16]);
  p.pitch = mix(p.pitch, 0.12, fold);
  p.yaw = mix(p.yaw, 0, fold);
  p.yaw = mix(p.yaw, -0.2, wind);
  hands(p, wind, [-0.95, -0.1, 0.5], [1.12, 0.72, 0.1]);
  p.squash -= 0.06 * wind;
  p.yaw = mix(p.yaw, -0.75, out);
  hands(p, out, [-0.95, -0.25, 0.1], [0.45, 0.62, 1.12]);
  p.squash += 0.05 * out;
  p.roll += 0.08 * out;
}

function plane(all: boolean): Act {
  const TAKE = 0.7, THROW = 1.85, secs = 6.2;
  const lands = (i: number) => THROW + 1.15 + i * (all ? 0.22 : 0);
  const LAST = lands(2);
  return {
    id: all ? 'planeAll' : 'plane',
    secs,
    mood: 'working',
    work: 'edit',
    view: VIEW,
    crew: 'with',
    clip: true,
    pose(u, p, e) {
      throwPose(u, TAKE, THROW, p, e);
      const watch = env(u, THROW, THROW + 0.2, LAST + 0.9, LAST + 1.3);
      over(p, e, watch);
      const glad = env(u, LAST + 0.2, LAST + 0.35, LAST + 0.9, LAST + 1.1);
      p.lift += 0.1 * arc(u, LAST + 0.3, LAST + 0.6);
      e.face = u < TAKE - 0.2 || u > LAST + 1.3 ? undefined : glad > 0.5 ? 'happy' : 'idle';
    },
    make(k) {
      const minis = crew(k), t = thrower(k), to = new Vector3(), whom = targetOf(k, minis);
      const planes = all ? minis.map((_, i) => (i ? new PaperPlane(k, k.group(), 0.92) : t.plane)) : [t.plane];
      const pages = minis.map((m) => sheet(k, k.held(m), 0.95, 1.15));
      return (u) => {
        t.draw(u, TAKE, THROW);
        planes.forEach((pl, j) => {
          const i = all ? j : whom;
          const start = THROW + (all ? j * 0.06 : 0), end = lands(i), s = (u - start) / (end - start);
          if (u < start) return void (j && pl.size(0));
          if (s >= 1) return pl.size(0);
          pl.size(1);
          catchAt(minis[i], to);
          pl.fly(t.from, to, all ? 0.75 + 0.18 * i : 1.05, s < 1 ? 1 - (1 - s) ** 1.25 : 1);
        });
        minis.forEach((m, i) => {
          const mine = all || i === whom, L = mine ? lands(i) : 99, gets = env(u, L - 0.3, L, L + 1.15, L + 1.4), read = env(u, L, L + 0.18, L + 1.1, L + 1.35);
          const fly = u > THROW && u < LAST ? clamp((u - THROW) / (LAST - THROW), 0, 1) : -1;
          // They look up as it passes over them.
          const near = fly >= 0 && i <= (all ? minis.length : whom) ? clamp(1 - Math.abs(fly * (whom + 1) - i - 0.5) / 1.4, 0, 1) : 0;
          pages[i].visible = read > 0.01;
          pages[i].scale.setScalar(Math.max(0.01, read));
          m.pose({ up: here(k, u, i, secs), type: 1 - Math.max(gets, near > 0.2 ? 0.4 : 0), holds: gets, lap: 1 - 0.999 * gets, hop: 0.16 * arc(u, L + 0.95, L + 1.25), yaw: (gets ? 0.12 : 0.25 * near) * -k.cast.side, face: read > 0.5 ? (u > L + 0.8 ? 'happy' : 'idle') : near > 0.3 || gets > 0.3 ? 'idle' : 'working', gx: read > 0.5 ? Math.sin(u * 5) * 0.4 : (0.8 - fly * 1.2) * -k.cast.side, gy: read > 0.5 ? 0.9 : -0.9 });
          if (mine && k.crossed(L)) k.burst('spark', m.x, GROUND + 0.75, 1.1, 5, '#ffffff', 0.7, 0.14);
        });
      };
    },
  };
}

/** The answer comes back the same way. */
const planeBack: Act = {
  id: 'planeBack',
  secs: 5.4,
  mood: 'working',
  work: 'edit',
  view: VIEW,
    crew: 'with',
  clip: true,
  pose(u, p, e) {
    const up = env(u, 1.9, 2.3, 2.7, 3), read = env(u, 2.7, 2.95, 4.2, 4.5);
    over(p, e, env(u, 0.9, 1.3, 2.7, 3), -0.5);
    e.bench = 1 - env(u, 1.7, 2.1, 4.3, 4.7);
    hands(p, up, [-0.86, 0.72, 0.72], [0.4, 0.62, 1.12]);
    hands(p, read, [-0.36, -0.3, 1.16], [0.36, -0.3, 1.16]);
    p.lift += 0.24 * arc(u, 2.45, 2.85);
    p.pitch = mix(p.pitch, 0.1, read);
    p.yaw = mix(p.yaw, 0, read);
    e.face = u < 1.1 || u > 4.6 ? undefined : u > 3.6 ? 'happy' : 'idle';
    if (read > 0.5) {
      e.gx = Math.sin(u * 5) * 0.4;
      e.gy = 0.9;
    }
  },
  make(k) {
    const minis = crew(k), whom = targetOf(k, minis), pl = new PaperPlane(k, k.group(), 0.92), from = new Vector3(), to = new Vector3(), a = new Vector3(), b = new Vector3();
    const page = sheet(k, k.group(), 0.72, 0.9), small = sheet(k, k.held(minis[whom]), 0.95, 1.15);
    return (u) => {
      const m = minis[whom], fold = env(u, 0.45, 0.65, 1.35, 1.6);
      minis.forEach((x, i) => x.pose({ up: here(k, u, i, 5.4), type: i === whom ? 1 - fold : 1, holds: i === whom ? env(u, 0.45, 0.65, 1.2, 1.4) : 0, arms: i === whom ? env(u, 1.2, 1.35, 1.6, 1.9) : 0, lap: i === whom ? 1 - 0.999 * fold : 1, hop: i === whom ? 0.16 * arc(u, 1.25, 1.6) + 0.18 * arc(u, 3.6, 3.95) : 0, face: i === whom && (fold > 0.4 || at(u, 3.4, 4.2)) ? 'happy' : 'working', gx: -0.8 * k.cast.side }));
      small.visible = at(u, 0.5, 1.15);
      small.scale.set(pop(u, 0.5, 0.25) * (1 - 0.9 * go(u, 0.85, 1.15)) + 0.01, pop(u, 0.5, 0.25) + 0.01, 1);
      from.set(m.x - 0.3 * k.cast.side, GROUND + 0.95, 0.7);
      k.hand(false, a);
      if (u < 2.65) to.set(0.9 * k.cast.side, 1.05, 1.2);
      const s = clamp((u - 1.4) / 1.25, 0, 1);
      pl.size(at(u, 1.05, 2.68) ? pop(u, 1.05, 0.2) : 0);
      if (s > 0) pl.fly(from, to, 0.6, 1 - (1 - s) ** 1.25);
      else {
        pl.g.position.copy(from);
        pl.point(-k.cast.side, 0.3);
      }
      const read = env(u, 2.68, 2.95, 4.15, 4.4);
      page.visible = read > 0.01;
      k.hand(true, b);
      page.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.06, 1.42);
      page.scale.setScalar(Math.max(0.01, read * 0.86));
      if (k.crossed(2.68)) k.burst('spark', to.x, to.y, 1.3, 6, '#ffffff', 0.8, 0.16);
      if (k.crossed(3.6)) k.emit('check', { x: 0, y: 1.55, z: 1.2, vy: 0.35, ttl: 1, size: 0.5, grow: 1.15, color: GREEN });
    };
  },
};

/** The two of them on each other's screen, taking turns. */
const call: Act = {
  id: 'call',
  secs: 6.4,
  mood: 'working',
  work: 'edit',
  view: VIEW,
    crew: 'with',
  clip: true,
  pose(u, p, e) {
    const on = env(u, 0.5, 0.8, 5.4, 5.8), mine = at(u, 0.9, 2.4) || at(u, 4, 5.2);
    e.bench = 1 - on;
    over(p, e, on, -0.42);
    hands(p, on, [-0.98, -0.3, 0.3], [0.98, mine ? 0.05 + Math.sin(u * 7) * 0.16 : -0.3, 0.55]);
    p.roll += Math.sin(u * 5) * 0.03 * on;
    if (on > 0.4) e.face = mine ? 'speaking' : u > 3.4 ? 'happy' : 'listening';
    if (!mine) p.pitch += 0.1 * (arc(u, 2.9, 3.15) + arc(u, 3.3, 3.55)) * on;
  },
  make(k) {
    const minis = crew(k), whom = targetOf(k, minis), m = minis[whom], g = k.group();
    // A round picture over each: who they hear.
    const bubble = (x: number, y: number, r: number, color: string) => {
      const b = new Group();
      g.add(b);
      b.position.set(x, y, 0.9);
      k.disc(r * 1.12, k.flat(color), 0, 0, 0, b);
      const pic = k.picture(r * 2, r * 2, 128, 128, b);
      pic.mesh.position.z = 0.02;
      const wave = k.ring(r * 1.18, 0.025, k.flat(color, 0.99), 0, 0, 0, b);
      return { b, pic, wave };
    };
    const his = bubble(0.98 * k.cast.side, 1.5, 0.42, m.color), its = bubble(m.x, GROUND + 1.95, 0.36, '#ffffff');
    const f = document.createElement('canvas');
    f.width = 192;
    f.height = 128;
    const fg = f.getContext('2d')!;
    const face = (pic: (typeof his)['pic'], color: string, talks: boolean, t: number) =>
      pic.redraw((c) => {
        c.save();
        c.beginPath();
        c.arc(64, 64, 63, 0, 7);
        c.clip();
        c.fillStyle = '#20242c';
        c.fillRect(0, 0, 128, 128);
        c.fillStyle = color;
        c.beginPath();
        c.ellipse(64, 76, 56, 54, 0, 0, 7);
        c.fill();
        c.restore();
        drawFace(fg, 192, 128, { mood: talks ? 'speaking' : 'idle', t, gazeX: 0, gazeY: 0, energy: 0.9, blink: 1 });
        c.drawImage(f, 6, 38, 116, 77);
      });
    return (u) => {
      const on = env(u, 0.6, 0.85, 5.3, 5.6), mine = at(u, 0.9, 2.4) || at(u, 4, 5.2);
      minis.forEach((x, i) => x.pose({ up: here(k, u, i, 6.4), type: i === whom ? 1 - on : 1, wave: i === whom && !mine ? 0.7 * env(u, 2.5, 2.7, 3.7, 3.9) : 0, face: i === whom && on > 0.4 ? (mine ? 'listening' : 'speaking') : 'working', roll: i === whom ? Math.sin(u * 5) * 0.05 * on : 0, gx: -0.6 * k.cast.side }));
      for (const [b, talks] of [[his, !mine], [its, mine]] as const) {
        b.b.visible = on > 0.01;
        b.b.scale.setScalar(Math.max(0.01, on * (1 + (talks ? 0.03 * Math.sin(u * 12) : 0))));
        const w = (u * 1.4) % 1;
        b.wave.visible = talks;
        b.wave.scale.setScalar(1 + 0.4 * w);
        (b.wave.material as unknown as { opacity: number }).opacity = 0.7 * (1 - w);
      }
      if (on > 0.01 && k.due('faces', 0.1)) {
        face(his.pic, m.color, !mine, u);
        face(its.pic, k.accent, mine, u);
      }
    };
  },
};

/** A ring in the other session's colour, with that session's Agent Smith in it. */
function letter(out: boolean): Act {
  const RX = 2.2, RY = 0.06;
  return {
    id: out ? 'letterOut' : 'letterIn',
    secs: 6,
    mood: 'idle',
    view: [0.62, 0.98],
    pose(u, p, e) {
      const turn = env(u, 0.4, 0.8, 5, 5.5), give = env(u, 1.3, 1.6, 2.5, 2.9), take = env(u, 2.1, 2.4, 2.8, 3), read = env(u, 2.9, 3.2, 4.5, 4.8);
      e.x = -0.35 * turn;
      p.yaw = mix(p.yaw, 0.6, turn);
      if (turn > 0.5) {
        e.gx = 0.8;
        e.gy = 0.1;
      }
      if (out) {
        hands(p, env(u, 0.8, 1.05, 1.3, 1.6), [-0.95, -0.28, 0.3], [0.55, -0.1, 1.1]);
        hands(p, give, [-0.95, -0.28, 0.3], [0.72, 0.02, 1.25]);
        e.face = u > 3.4 && u < 5.2 ? 'happy' : undefined;
        hands(p, env(u, 4.1, 4.3, 5, 5.3), [-0.95, -0.28, 0.3], [1.12 + Math.sin(u * 13) * 0.12, 0.7, 0.35]);
      } else {
        hands(p, take, [-0.95, -0.28, 0.3], [0.72, 0.02, 1.25]);
        hands(p, read, [-0.36, -0.3, 1.16], [0.36, -0.3, 1.16]);
        p.yaw = mix(p.yaw, 0.08, read);
        p.pitch = mix(p.pitch, 0.1, read);
        if (read > 0.5) {
          e.gx = Math.sin(u * 5) * 0.4;
          e.gy = 0.9;
        }
        e.face = u > 4 && u < 5.2 ? 'happy' : u < 2.2 && u > 0.6 ? 'waiting' : undefined;
      }
    },
    make(k) {
      const other = k.cast.color ?? YELLOW, g = k.group();
      g.position.set(RX, RY, -0.1);
      const dark = k.disc(1, k.flat('#1a1d26'), 0, 0, -0.35, g), rim = k.ring(1, 0.07, k.flat(other), 0, 0, 0, g), wave = k.ring(1, 0.03, k.flat(other, 0.99), 0, 0, 0.02, g);
      const m = new Mini(k, g, other, 'none', 0, -0.3, 0.52);
      const env3 = k.group();
      k.slab(0.62, 0.44, 0.03, 0.05, k.std(PAPER), 0, 0, 0, env3);
      const flap = k.mesh(new CircleGeometry(0.3, 3), k.std('#d5cebf'), 0, 0.13, 0.018, env3);
      flap.rotation.z = -Math.PI / 2;
      flap.scale.set(0.8, 1.02, 1);
      k.disc(0.065, k.flat(out ? k.accent : other), 0, 0, 0.03, env3);
      const page = sheet(k, k.group(), 0.72, 0.9), a = new Vector3(), b = new Vector3(), from = new Vector3(), to = new Vector3();
      return (u) => {
        const open = pop(u, 0.35, 0.45) * (1 - go(u, 5.25, 5.6));
        g.visible = open > 0.01;
        g.scale.setScalar(Math.max(0.01, open));
        dark.scale.setScalar(0.98);
        rim.rotation.z = u;
        // The glass gives as the letter goes through.
        const thru = 2.15, w = clamp((u - thru) / 0.7, 0, 1);
        wave.visible = w > 0 && w < 1;
        wave.scale.setScalar(0.2 + 0.8 * w);
        (wave.material as unknown as { opacity: number }).opacity = 1 - w;
        rim.scale.set(1 + 0.05 * Math.sin((u - thru) * 22) * (w > 0 ? 1 - w : 0), 1 - 0.05 * Math.sin((u - thru) * 22) * (w > 0 ? 1 - w : 0), 1);
        const itReads = out ? env(u, 2.6, 2.8, 4.1, 4.3) : 0, has = out ? env(u, 2.0, 2.3, 4.1, 4.3) : env(u, 0.7, 0.9, 1.9, 2.3);
        m.pose({ up: 1, lap: 0, holds: has, wave: out ? env(u, 4.2, 4.4, 5.1, 5.25) : env(u, 3.9, 4.1, 5, 5.2), face: (out ? u > 3.4 : u > 3.4) ? 'happy' : 'idle', gx: itReads > 0.5 ? Math.sin(u * 5) * 0.4 : -0.8, gy: itReads > 0.5 ? 0.8 : 0 });
        m.g.position.y = -0.8;
        k.hand(true, a);
        const inside = to.set(RX, RY - 0.42, 0.35);
        const s = out ? go(u, 1.75, 2.4) : go(u, 1.7, 2.4);
        from.set(a.x + 0.12, a.y + 0.2, a.z + 0.12);
        const show = out ? pop(u, 0.85, 0.25) * (1 - go(u, 2.75, 2.95)) : pop(u, 0.75, 0.25) * (1 - go(u, 2.9, 3.1));
        env3.visible = show > 0.01;
        env3.scale.setScalar(Math.max(0.01, show) * mix(1, 0.72, out ? s : 1 - s));
        const c = out ? s : 1 - s;
        env3.position.set(mix(from.x, inside.x, c), mix(from.y, inside.y, c) + 0.2 * Math.sin(c * Math.PI), mix(from.z, inside.z, c));
        env3.rotation.z = 0.1 * Math.sin(u * 3);
        const read = out ? 0 : env(u, 3, 3.25, 4.5, 4.75);
        page.visible = read > 0.01;
        k.hand(false, b);
        page.position.set((a.x + b.x) / 2, (a.y + b.y) / 2 - 0.06, 1.42);
        page.scale.setScalar(Math.max(0.01, read * 0.86));
        if (k.crossed(0.45)) k.burst('spark', RX, RY, 0.4, 8, other, 1.4, 0.18);
      };
    },
  };
}

const highFive: Act = {
  id: 'highFive',
  secs: 3.6,
  mood: 'idle',
  crew: 'own',
  view: VIEW,
  clip: true,
  pose(u, p, e) {
    const lean = env(u, 0.7, 1.05, 1.9, 2.3), slap = env(u, 1.05, 1.22, 1.5, 1.8);
    over(p, e, lean, -0.55);
    hands(p, lean, [-1.0, 0.35, 0.65], [0.98, -0.3, 0.2]);
    hands(p, slap, [-1.22, 0.42, 0.62], [0.98, -0.2, 0.2]);
    p.squash -= 0.08 * arc(u, 0.85, 1.1);
    p.roll += 0.1 * slap;
    p.lift += 0.16 * arc(u, 1.9, 2.3);
    e.face = u > 0.6 && u < 3.2 ? 'happy' : undefined;
  },
  make(k) {
    const look = lookOf(k.cast.looks?.[0] ?? 1), S = k.cast.side, m = new Mini(k, k.group(), look.color, look.hat, 2.15 * S, 0.3, 0.6), v = new Vector3();
    return (u) => {
      m.pose({ up: rise(u, 0.15, 0.55) * (1 - go(u, 3, 3.4)), lap: 0, arms: env(u, 0.75, 0.95, 1.4, 1.7) + env(u, 1.9, 2, 2.5, 2.7), hop: 0.5 * arc(u, 0.95, 1.5) + 0.2 * arc(u, 1.95, 2.3), squash: -0.12 * arc(u, 0.75, 0.98), face: 'happy', roll: 0.14 * S * env(u, 1, 1.15, 1.4, 1.6) });
      if (k.crossed(1.22)) {
        k.hand(false, v);
        k.burst('spark', v.x + 0.15 * S, v.y, 1.2, 9, '#ffe066', 1.6, 0.26);
      }
    };
  },
};

/** The steps of a workflow: one card, handed on from one to the next, and done. */
const relay: Act = {
  id: 'relay',
  secs: 5.6,
  mood: 'idle',
  view: VIEW,
    crew: 'own',
  clip: true,
  pose(u, p, e) {
    over(p, e, env(u, 0.4, 0.8, 3.2, 3.6), -0.55);
    const get = env(u, 2.7, 3, 3.3, 3.6), show = env(u, 3.4, 3.65, 4.8, 5.1);
    hands(p, get, [-1.08, 0.05, 0.75], [0.3, -0.05, 1.1]);
    hands(p, show, [-0.42, 0.72, 0.95], [0.42, 0.72, 0.95]);
    p.lift += 0.2 * arc(u, 3.5, 3.9);
    e.face = u > 3.2 && u < 5.1 ? 'happy' : undefined;
  },
  make(k) {
    const minis = crew(k), N = minis.length, g = k.group(), a = new Vector3(), b = new Vector3();
    k.slab(0.6, 0.6, 0.07, 0.12, k.std('#ffffff'), 0, 0, 0, g);
    const bars = [0, 1, 2].map((i) => k.slab(0.42, 0.09, 0.03, 0.04, k.flat(minis[Math.max(0, N - 1 - i)].color), 0, 0.17 - i * 0.17, 0.05, g));
    return (u) => {
      const s = clamp((u - 0.9) / (2.16 / N), 0, N), n = Math.floor(s), f = s - n, hopT = go(f, 0.45, 1);
      const spot = (i: number, out: Vector3) => {
        if (i < N) return out.set(minis[N - 1 - i].x, GROUND + 0.78, 0.85);
        k.hand(false, out);
        out.z += 0.25;
        return out;
      };
      spot(n, a);
      spot(Math.min(N, n + 1), b);
      g.visible = u > 0.5 && u < 5.3;
      const show = env(u, 3.4, 3.65, 4.8, 5.1);
      g.scale.setScalar(Math.max(0.01, pop(u, 0.5, 0.3) * (1 - go(u, 5, 5.3)) * (1 + 0.35 * show)));
      g.position.set(mix(a.x, b.x, hopT), mix(a.y, b.y, hopT) + 0.45 * Math.sin(hopT * Math.PI), mix(a.z, b.z, hopT));
      if (show > 0) g.position.lerp(b.set(0, 1.32, 1.1), show);
      g.rotation.z = -Math.sin(hopT * Math.PI) * 0.35;
      bars.forEach((m, i) => (m.scale.x = Math.max(0.01, go(s, (i / 3) * N + 0.02, (i / 3) * N + 0.4))));
      minis.forEach((m, i) => {
        const turn = N - 1 - i, has = env(s, turn - 0.35, turn, turn + 0.5, turn + 0.85);
        m.pose({ up: here(k, u, i, 5.6), type: 1 - has, holds: has, lap: 1 - 0.999 * has, hop: 0.12 * arc(s, turn + 0.4, turn + 0.9) + (u > 3.5 ? 0.16 * arc(u, 3.55 + i * 0.12, 3.95 + i * 0.12) : 0), arms: env(u, 3.5, 3.7, 4.3, 4.6), face: has > 0.4 || u > 3.5 ? 'happy' : 'working', yaw: -0.35 * k.cast.side * has });
      });
      if (k.crossed(3.65)) k.burst('spark', 0, 1.35, 1.2, 8, '#ffe9a8', 1.3, 0.22);
    };
  },
};

export const AGENTS: Act[] = [plane(false), planeBack, plane(true), call, relay, highFive, letter(true), letter(false)];
