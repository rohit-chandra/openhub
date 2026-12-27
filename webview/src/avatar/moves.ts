/**
 * Agent Smith's moves as pose maths: for a move and the time since it started, how the pose
 * targets of his current mood change (`movePose`), and the same for singing (`singPose`). No
 * Three.js and no DOM, so it can be tested; the props and particles around him are `props.ts`.
 * Which move plays when is decided in `src/shared/avatarMoves.ts`.
 */
import { MOVE_SECONDS } from '../../../src/shared/moveNames';
import type { MoveName } from '../../../src/shared/moveNames';
import { ANGEL, MAN_LOOK, ballAt, sunkAt, wingsAt } from '../start/man';
import type { Ball } from '../start/man';

export { MOVE_SECONDS };

/** The faces a move puts on (a few of the moods' faces, see face.ts); named here so this file needs no DOM types. */
export type MoveFace = 'thinking' | 'excited' | 'happy' | 'sad' | 'waiting' | 'sleepy' | 'speaking' | 'idle' | 'working' | 'listening';
export type { MoveName };

/** The pose targets of the current frame; a move adds to them or replaces them. */
export interface Pose {
  yaw: number;
  pitch: number;
  roll: number;
  squash: number;
  lift: number;
  earDroop: number;
  ant: number;
  lx: number;
  ly: number;
  lz: number;
  rx: number;
  ry: number;
  rz: number;
  rRotZ: number;
}

/** Applied after the springs, without easing: where he is, extra turns and tilts, the face. */
export interface Extra {
  x: number;
  y: number;
  spin: number;
  tiltX: number;
  tiltZ: number;
  /** 0 hides the laptop while the move plays, 1 leaves it as the mood has it. */
  bench: number;
  /** 0 takes his shadow off the floor. */
  shade: number;
  face?: MoveFace;
  /** Where he looks, -1..1 each; without it he follows the pointer. */
  gx?: number;
  gy?: number;
  /** Offsets added to each foot: [left, right]. */
  feet: [{ x: number; y: number; z: number; rx: number }, { x: number; y: number; z: number; rx: number }];
}

export function freshExtra(): Extra {
  return {
    x: 0,
    y: 0,
    spin: 0,
    tiltX: 0,
    tiltZ: 0,
    bench: 1,
    shade: 1,
    face: undefined,
    feet: [
      { x: 0, y: 0, z: 0, rx: 0 },
      { x: 0, y: 0, z: 0, rx: 0 },
    ],
  };
}

/** Back to no change, in place (called every frame, so nothing is allocated). */
export function resetExtra(e: Extra): void {
  e.x = e.y = e.spin = e.tiltX = e.tiltZ = 0;
  e.bench = e.shade = 1;
  e.face = e.gx = e.gy = undefined;
  for (const f of e.feet) f.x = f.y = f.z = f.rx = 0;
}

export const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
export const ease = (x: number): number => {
  const t = clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};
/** 0 before a, up to 1 by b, held, down to 0 from c to d. */
export const env = (u: number, a: number, b: number, c: number, d: number): number => (u < b ? ease((u - a) / (b - a)) : u < c ? 1 : 1 - ease((u - c) / (d - c)));
export const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
/** Overshoots a little past 1 and settles: a pop. */
export const easeOutBack = (x: number): number => {
  const t = clamp(x, 0, 1);
  const c = 1.9;
  return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2);
};

/** Hands to a place, blended by k. */
export function hands(p: Pose, k: number, l: [number, number, number], r: [number, number, number]): void {
  p.lx = mix(p.lx, l[0], k);
  p.ly = mix(p.ly, l[1], k);
  p.lz = mix(p.lz, l[2], k);
  p.rx = mix(p.rx, r[0], k);
  p.ry = mix(p.ry, r[1], k);
  p.rz = mix(p.rz, r[2], k);
}

/** Left for right, in place: a move to the left is the one to the right, seen in a mirror. */
export function mirror(p: Pose, e: Extra): void {
  [p.lx, p.rx] = [-p.rx, -p.lx];
  [p.ly, p.ry] = [p.ry, p.ly];
  [p.lz, p.rz] = [p.rz, p.lz];
  p.yaw = -p.yaw;
  p.roll = -p.roll;
  e.x = -e.x;
  e.spin = -e.spin;
  e.tiltZ = -e.tiltZ;
  if (e.gx !== undefined) e.gx = -e.gx;
  const [a, b] = e.feet;
  for (const k of ['x', 'y', 'z', 'rx'] as const) [a[k], b[k]] = k === 'x' ? [-b[k], -a[k]] : [b[k], a[k]];
}

/** px on the message box for one unit of his, at the depth of his body. */
const PX = 14.5;
const held: Ball = { x: 0, y: 0, r: 0, spin: 0 };
const next: Ball = { x: 0, y: 0, r: 0, spin: 0 };
/** A hand at a place beside him, never inside his body. */
function reach(p: Pose, e: Extra, right: boolean, k: number, x: number, y: number, z: number): void {
  const c = Math.cos(p.yaw), s = Math.sin(p.yaw), wx = x - e.x;
  let lx = wx * c - z * s, lz = wx * s + z * c;
  const far = Math.hypot(lx, lz), to = clamp(far, 1.08, 1.34) / (far || 1);
  lx *= to;
  lz *= to;
  if (right) hands(p, k, [p.lx, p.ly, p.lz], [lx, y, lz]);
  else hands(p, k, [lx, y, lz], [p.rx, p.ry, p.rz]);
}
/** On its way from one place to another a hand goes round him, not through. */
function around(p: Pose): void {
  const l = Math.max(1, 0.94 / Math.hypot(p.lx, p.ly, p.lz)), r = Math.max(1, 0.94 / Math.hypot(p.rx, p.ry, p.rz));
  p.lx *= l;
  p.ly *= l;
  p.lz *= l;
  p.rx *= r;
  p.ry *= r;
  p.rz *= r;
}
/** Builds a snowman on his right; `start/man.ts` says where each ball is. */
function packPose(u: number, p: Pose, e: Extra): void {
  const work = env(u, 0, 0.35, MAN_LOOK - 0.2, MAN_LOOK + 0.15), look = env(u, MAN_LOOK, MAN_LOOK + 0.3, 5.6, 6);
  // The ball he is at, and over to the next once one is in its place.
  const b = ballAt(u, 0, 1, held);
  for (const [i, since] of [[1, 1.55], [2, 3.15]] as const) {
    const k = ease((u - since) / 0.3), n = ballAt(u, i, 1, next);
    b.x = mix(b.x, n.x, k);
    b.y = mix(b.y, n.y, k);
    b.r = mix(b.r, n.r, k);
  }
  e.bench = 0;
  // He leans over to it, and straightens up as he lifts a ball.
  const low = 1 - clamp((b.y - 8) / 24, 0, 1);
  e.x = 0.3 * work;
  p.yaw = mix(p.yaw, 0.75, work);
  p.yaw = mix(p.yaw, 0.5, look);
  p.pitch = mix(p.pitch, 0.02 + 0.2 * low, work);
  p.roll += -(0.04 + 0.1 * low) * work;
  p.squash += (-0.09 * low + 0.03 * (1 - low)) * work;
  const x = b.x / PX, y = clamp(-1.02 + b.y / PX, -0.62, 1.15), r = b.r / PX;
  // One hand on either side of the ball; they pat it while it is being rolled.
  const pat = Math.sin(u * 11) * 0.07;
  reach(p, e, false, work, x - r * 0.4, y + 0.1 + pat, 0.95);
  reach(p, e, true, work, x + r * 0.2, y + 0.1 - pat, 0.35);
  // Then hands on his hips.
  hands(p, look, [-0.99, -0.36, 0.42], [0.99, -0.36, 0.42]);
  p.pitch = mix(p.pitch, -0.08, look);
  p.squash += 0.03 * look;
  around(p);
  e.face = u > MAN_LOOK ? 'happy' : undefined;
}
/** Scoops up snow on his right, presses it into a ball and lobs it that way. */
function tossPose(u: number, dur: number, p: Pose, e: Extra): void {
  const scoop = env(u, 0, 0.22, 0.3, 0.5), press = env(u, 0.32, 0.5, 0.68, 0.84), wind = env(u, 0.7, 0.95, 0.98, 1.1), thr = env(u, 1, 1.13, 1.25, dur);
  e.bench = 0;
  p.yaw = mix(p.yaw, 0.4, scoop);
  p.pitch = mix(p.pitch, 0.24, scoop);
  p.squash += -0.12 * scoop - 0.05 * wind + 0.05 * thr;
  hands(p, scoop, [-0.98, -0.2, 0.3], [0.86, -0.72, 0.72]);
  hands(p, press, [-0.26 + Math.sin(u * 26) * 0.04, -0.3, 1.14], [0.28 - Math.sin(u * 26) * 0.04, -0.28, 1.14]);
  hands(p, wind, [-0.92, 0, 0.82], [1.12, 0.62, -0.3]);
  hands(p, thr, [-0.99, -0.24, 0.1], [1.1, 0.42, 0.7]);
  p.yaw = mix(p.yaw, -0.2, wind);
  p.yaw = mix(p.yaw, 0.5, thr);
  p.roll += 0.12 * wind - 0.09 * thr;
  around(p);
  e.feet[0].y += 0.07 * wind;
  e.face = u > 1.1 ? 'happy' : undefined;
}

/** His trick. A ball leaves one hand every `BEAT` and is in the air for `FLIGHT`; each hand has one now and then none. */
export const JUGGLE = { from: 0.7, beat: 0.46, flight: 0.66, throws: 7, inner: 0.76, outer: 1.1, low: -0.3, top: 1.6, z: 0.8 } as const;
const throwAt = (n: number): number => JUGGLE.from + n * JUGGLE.beat;
/** Where hand `h` (0 right, 1 left) is: out for the catch, down and in for the throw. @returns x outwards, y */
export function jugglingHand(u: number, h: number): [number, number] {
  const { beat, flight, throws, inner, outer, low } = JUGGLE, round = beat * 2;
  const last = throwAt(throws - 1 - ((throws - 1 - h) % 2)), first = throwAt(h);
  if (u <= first) return [mix(outer, inner, ease((u - first + 0.4) / 0.4)), low - 0.14 * Math.sin(clamp((u - first + 0.4) / 0.4, 0, 1) * Math.PI)];
  const n = Math.min(last, first + Math.floor((u - first) / round) * round), at = u - n;
  // The ball it catches was thrown a beat before by the other hand.
  const caught = flight - beat, still = n === last;
  if (at < caught) return [mix(inner, outer, ease(at / caught)), low + 0.05 * Math.sin((at / caught) * Math.PI)];
  if (still) return [outer, low - 0.1 * Math.sin(clamp((at - caught) / 0.35, 0, 1) * Math.PI)];
  const k = (at - caught) / (round - caught);
  return [mix(outer, inner, ease(k)), low - 0.16 * Math.sin(k * Math.PI)];
}
/** Where ball `i` is, over the hands and never in front of his face. */
export function juggledBall(u: number, i: number, out: { x: number; y: number }): void {
  const { flight, throws, low, top } = JUGGLE;
  let n = -1;
  for (let t = i; t < throws; t += 3) if (u >= throwAt(t)) n = t;
  const from = (n < 0 ? i : n) % 2, side = (h: number): number => (h ? -1 : 1), at = n < 0 ? Infinity : u - throwAt(n);
  if (at < flight) {
    const a = jugglingHand(throwAt(n), from), b = jugglingHand(throwAt(n) + flight, 1 - from), k = at / flight;
    out.x = mix(side(from) * a[0], side(1 - from) * b[0], k);
    out.y = mix(a[1], b[1], k) + 4 * k * (1 - k) * (top - low) + 0.22;
    return;
  }
  const h = n < 0 ? from : 1 - from, [x, y] = jugglingHand(u, h);
  // The right hand starts with two, and one hand ends with two: side by side.
  const two = n < 0 ? (i === 2 ? 1 - ease((u - throwAt(0)) / 0.25) : i === 0 ? -1 + ease((u - throwAt(0) + 0.25) / 0.25) : 0) : n === throws - 1 || n === throws - 3 ? (n === throws - 1 ? -1 : 1) * ease((u - throwAt(throws - 1) - flight + 0.12) / 0.12) : 0;
  out.x = side(h) * (x + two * 0.12);
  out.y = y + 0.22;
}
export const jugglingK = (u: number): number => env(u, 0.05, 0.4, MOVE_SECONDS.juggle - 0.4, MOVE_SECONDS.juggle - 0.05);

/** The cloud over his head: it drifts in, rains, and thins away. @returns 0..1 */
export const cloudAt = (u: number): number => env(u, 0.05, 0.7, 4.3, 4.95);

/** Keeps what he has of a move now, for `fadeOut`. */
export function keep(from: Extra, to: Extra): void {
  to.x = from.x;
  to.y = from.y;
  to.spin = from.spin;
  to.tiltX = from.tiltX;
  to.tiltZ = from.tiltZ;
  from.feet.forEach((f, i) => Object.assign(to.feet[i], f));
}
/** What is left of a move that was ended early goes back within this long. */
export const STOP_SECONDS = 0.35;
/** Adds what he had of a move when it was ended, less and less. */
export function fadeOut(e: Extra, was: Extra, k: number): void {
  e.x += was.x * k;
  e.y += was.y * k;
  e.tiltX += was.tiltX * k;
  e.tiltZ += was.tiltZ * k;
  // The rest of a turn, the short way.
  e.spin += Math.atan2(Math.sin(was.spin), Math.cos(was.spin)) * k;
  e.feet.forEach((f, i) => {
    f.x += was.feet[i].x * k;
    f.y += was.feet[i].y * k;
    f.z += was.feet[i].z * k;
    f.rx += was.feet[i].rx * k;
  });
}

/**
 * Sets the pose for one frame of a move.
 * @param u seconds since the move started
 */
export function movePose(name: MoveName, u: number, p: Pose, e: Extra): void {
  const dur = MOVE_SECONDS[name];
  const all = env(u, 0, 0.12, dur - 0.18, dur); // in and out of every move
  switch (name) {
    case 'powerUp': {
      // Crouch and charge, burst up with the shades going on, settle into work.
      const charge = env(u, 0, 0.25, 0.62, 0.72);
      const burst = env(u, 0.62, 0.72, 0.9, 1.2);
      const shake = Math.sin(u * 70) * 0.05 * charge;
      p.squash += -0.15 * charge + 0.12 * burst;
      p.pitch = mix(p.pitch, 0.18, charge);
      p.roll += shake;
      p.yaw = mix(p.yaw, 0, Math.max(charge, burst)) + shake * 0.6;
      p.earDroop = mix(p.earDroop, -0.35, Math.max(charge, burst));
      hands(p, charge, [-0.86, -0.52, 0.38], [0.86, -0.52, 0.38]); // fists at the sides
      hands(p, burst, [-1.22, 0.52, 0.2], [1.22, 0.52, 0.2]); // arms flung out
      p.lift += 0.22 * burst;
      p.ant = mix(p.ant, Math.sin(u * 40) * 0.25, charge);
      e.face = u < 0.66 ? 'thinking' : u < 1.0 ? 'excited' : undefined;
      e.bench = ease((u - 1.0) / 0.4);
      break;
    }
    case 'victory': {
      const right = env(u, 0.0, 0.25, 0.4, 0.6);
      const left = env(u, 0.45, 0.65, 0.85, 1.05);
      e.x = 0.32 * right - 0.32 * left;
      p.roll += -0.12 * right + 0.12 * left;
      e.bench = 1 - all;
      e.face = 'happy';
      // Side steps: the trailing foot lifts and lands.
      const stepR = Math.sin(clamp((u - 0.0) / 0.5, 0, 1) * Math.PI);
      const stepL = Math.sin(clamp((u - 0.45) / 0.5, 0, 1) * Math.PI);
      e.feet[0].y += 0.12 * stepR;
      e.feet[1].y += 0.12 * stepL;
      // Arm pump with the right hand, the left on the hip.
      const pump = u < 1.1 ? 0.45 + Math.abs(Math.sin(u * 9)) * 0.45 : 0.62;
      hands(p, all, [-0.72, -0.25, 0.12], [0.95, pump, 0.35]);
      const spin = ease((u - 1.05) / 0.45);
      e.spin = spin * Math.PI * 2;
      p.lift += Math.sin(clamp((u - 1.05) / 0.45, 0, 1) * Math.PI) * 0.3;
      // Final pose: both arms up.
      hands(p, env(u, 1.5, 1.62, dur - 0.18, dur), [-1.0, 0.65, 0.2], [1.0, 0.65, 0.2]);
      p.yaw = mix(p.yaw, 0, all);
      break;
    }
    case 'bigDance': {
      // Moonwalk: faces right, glides left; one heel up, swapping; then two spins and a pose.
      const glide = clamp(u / 1.8, 0, 1);
      const walking = env(u, 0, 0.15, 1.7, 1.85);
      e.bench = 1 - all;
      e.face = u < 2.2 ? 'happy' : 'excited';
      e.x = mix(0.7, -0.7, glide) * env(u, 0, 0.15, 2.6, 3.0);
      p.yaw = mix(p.yaw, 0.95, walking);
      p.roll += -0.05 * walking;
      p.pitch = mix(p.pitch, -0.08, walking);
      const beat = Math.floor(u / 0.45) % 2;
      const inBeat = (u % 0.45) / 0.45;
      const heel = Math.sin(inBeat * Math.PI) * walking;
      const up = beat === 0 ? 0 : 1;
      const down = 1 - up;
      e.feet[up].y += 0.1 * heel;
      e.feet[up].rx += -0.55 * heel;
      e.feet[up].z += 0.08 * heel;
      e.feet[down].z += -0.2 * heel; // the flat foot slides back
      hands(p, walking, [-0.98, -0.32, -0.1 + Math.sin(u * 7) * 0.12], [0.98, -0.32, 0.5 - Math.sin(u * 7) * 0.12]);
      const spin = ease((u - 1.85) / 0.5);
      e.spin = spin * Math.PI * 4;
      p.yaw = mix(p.yaw, 0, clamp((u - 1.8) / 0.2, 0, 1));
      p.lift += Math.sin(clamp((u - 1.85) / 0.5, 0, 1) * Math.PI) * 0.18;
      const pose = env(u, 2.35, 2.5, dur - 0.15, dur);
      hands(p, pose, [-0.72, -0.18, 0.08], [0.62, 0.9, 0.5]); // hand on hip, the other pointing up
      p.roll += 0.16 * pose;
      p.squash += 0.04 * pose;
      break;
    }
    case 'commit': {
      // Points at a small git graph beside his head; a new commit dot pops on, he nods.
      const point = env(u, 0.05, 0.25, 1.0, 1.3);
      e.bench = 1 - all;
      hands(p, point, [-0.92, -0.3, 0.3], [1.08, 0.75, 0.6]);
      p.yaw = mix(p.yaw, 0.3, point);
      p.pitch = mix(p.pitch, -0.12, point) + 0.16 * env(u, 0.45, 0.52, 0.56, 0.7);
      p.squash += -0.04 * env(u, 0.45, 0.5, 0.55, 0.7);
      e.face = u > 0.48 ? 'happy' : undefined;
      break;
    }
    case 'launch': {
      const wind = env(u, 0, 0.3, 0.33, 0.42);
      const throwK = env(u, 0.33, 0.45, 0.7, 0.95);
      e.bench = 1 - all;
      hands(p, wind, [-0.9, -0.2, 0.4], [1.05, -0.38, -0.35]);
      hands(p, throwK, [-0.95, -0.25, 0.3], [0.7, 1.0, 0.7]);
      p.yaw = mix(p.yaw, 0.45, wind);
      p.yaw = mix(p.yaw, -0.25, throwK);
      p.squash += -0.08 * wind + 0.05 * throwK;
      p.lift += 0.12 * env(u, 0.36, 0.46, 0.5, 0.7);
      p.pitch = mix(p.pitch, -0.2, throwK);
      e.face = u > 0.45 ? 'happy' : 'thinking';
      break;
    }
    case 'pratfall': {
      const trip = env(u, 0, 0.1, 0.12, 0.2);
      const down = env(u, 0.12, 0.42, 1.0, 1.25);
      e.bench = 1 - all;
      p.yaw += Math.sin(u * 50) * 0.2 * trip;
      e.tiltX = -0.75 * down;
      e.tiltZ = 1.05 * down;
      e.y = -0.42 * down;
      e.x = 0.25 * down;
      const flail = u < 0.5 ? Math.sin(u * 30) * 0.3 : 0;
      hands(p, down, [-1.1, 0.35 + flail, 0.3], [1.1, 0.45 - flail, 0.3]);
      e.feet[0].y += 0.12 * down;
      e.feet[1].y += 0.2 * down;
      e.feet[0].rx += 0.5 * down;
      e.feet[1].rx += 0.7 * down;
      p.earDroop = mix(p.earDroop, 0.9, down);
      // Hops back up.
      p.lift += Math.sin(clamp((u - 1.1) / 0.3, 0, 1) * Math.PI) * 0.28;
      e.face = u > 0.2 && u < 1.15 ? 'sad' : u >= 1.15 ? 'happy' : undefined;
      break;
    }
    case 'halt': {
      const out = env(u, 0, 0.14, 0.55, dur);
      e.bench = 1 - all;
      hands(p, out, [-0.92, -0.3, 0.25], [0.28, 0.12, 1.42]);
      p.pitch = mix(p.pitch, -0.06, out);
      p.yaw = mix(p.yaw, 0, out);
      p.squash += -0.03 * out;
      p.earDroop = mix(p.earDroop, -0.3, out);
      e.face = 'thinking';
      break;
    }
    case 'pocketKey': {
      const reach = env(u, 0.05, 0.25, 0.36, 0.5);
      const tuck = env(u, 0.36, 0.5, 0.82, 1.0);
      e.bench = 1 - all;
      hands(p, reach, [-0.95, -0.28, 0.25], [0.62, 0.62, 0.62]);
      hands(p, tuck, [-0.95, -0.28, 0.25], [0.32, -0.36 + (u > 0.6 ? Math.abs(Math.sin((u - 0.6) * 22)) * 0.07 : 0), 1.02]);
      p.pitch = mix(p.pitch, -0.2, reach);
      p.pitch = mix(p.pitch, 0.12, tuck);
      e.face = u > 0.5 ? 'happy' : 'waiting';
      break;
    }
    case 'deepBreath': {
      const float = env(u, 0, 0.35, 1.15, 1.5);
      const inhale = env(u, 0.25, 0.7, 0.8, 1.2);
      e.bench = 1 - all;
      e.y = 0.32 * float;
      p.squash += 0.07 * inhale - 0.02;
      p.pitch = mix(p.pitch, 0.04, float);
      p.yaw = mix(p.yaw, 0, float);
      hands(p, float, [-0.62, -0.48, 0.78], [0.62, -0.48, 0.78]); // hands on the knees
      for (const i of [0, 1]) {
        const side = i ? 1 : -1;
        e.feet[i].x += -side * 0.16 * float;
        e.feet[i].y += 0.22 * float;
        e.feet[i].z += 0.32 * float;
        e.feet[i].rx += 0.4 * float;
      }
      p.earDroop = mix(p.earDroop, 0.3, float);
      e.face = 'sleepy';
      break;
    }
    case 'colourSweep': {
      e.spin = ease(u / 0.5) * Math.PI * 2;
      p.lift += Math.sin(clamp(u / 0.5, 0, 1) * Math.PI) * 0.12;
      p.squash += -0.03 * all;
      break;
    }
    case 'rewind': {
      const k = 1 - Math.pow(1 - clamp(u / 0.6, 0, 1), 3); // fast, then slowing
      e.spin = -k * Math.PI * 3;
      p.lift += Math.sin(clamp(u / 0.6, 0, 1) * Math.PI) * 0.15;
      hands(p, all, [-1.15, 0.1, 0.2], [1.15, 0.1, 0.2]);
      e.face = u > 0.55 ? 'happy' : 'excited';
      break;
    }
    case 'sweat': {
      const glance = env(u, 0.05, 0.2, 0.55, 0.7);
      const scratch = env(u, 0.45, 0.6, 0.85, 1.0);
      p.yaw = mix(p.yaw, -0.45, glance);
      p.pitch = mix(p.pitch, 0.25, glance);
      p.roll += Math.sin(u * 45) * 0.02 * glance;
      hands(p, scratch, [p.lx, p.ly, p.lz], [0.7, 0.82 + Math.sin(u * 40) * 0.05, 0.2]);
      p.earDroop = mix(p.earDroop, 0.45, all);
      e.face = 'waiting';
      break;
    }
    case 'shakeSnow': {
      // Snow settles on his hat, he shivers, and shakes it off.
      const cold = env(u, 0.2, 0.5, 0.95, 1.05);
      const sh = env(u, 1.0, 1.08, 1.4, 1.6);
      e.bench = 1 - all;
      hands(p, cold, [-0.5, -0.28, 0.85], [0.5, -0.28, 0.85]);
      p.roll += Math.sin(u * 55) * 0.025 * cold;
      p.squash += -0.05 * cold;
      p.pitch = mix(p.pitch, -0.12, env(u, 0.1, 0.3, 0.8, 1.0));
      p.yaw = mix(p.yaw, Math.sin(u * 34) * 0.75, sh);
      p.roll += Math.sin(u * 34 + 1) * 0.16 * sh;
      hands(p, sh, [-1.15, 0.0, 0.2], [1.15, 0.0, 0.2]);
      p.earDroop = mix(p.earDroop, 0.6, cold);
      e.face = u < 1.0 ? 'waiting' : u < 1.5 ? 'excited' : 'happy';
      break;
    }
    case 'openGift': {
      // A present drops in front of him; he looks, the lid flies off, he jumps.
      const look = env(u, 0.3, 0.5, 0.95, 1.05);
      const joy = env(u, 1.05, 1.2, 2.1, 2.4);
      e.bench = 1 - all;
      p.pitch = mix(p.pitch, 0.24, look);
      hands(p, look, [-0.62, -0.3, 1.0], [0.62, -0.3, 1.0]);
      hands(p, joy, [-1.0, 0.68, 0.25], [1.0, 0.68, 0.25]);
      p.lift += Math.abs(Math.sin((u - 1.05) * 6.5)) * 0.3 * joy;
      p.yaw = mix(p.yaw, 0, all);
      e.face = u < 0.4 ? 'waiting' : u < 1.05 ? 'thinking' : 'excited';
      break;
    }
    case 'snowball': {
      // Rolls a snowball between his mittens and throws it to the right.
      const roll = env(u, 0, 0.12, 0.45, 0.55);
      const wind = env(u, 0.48, 0.62, 0.72, 0.78);
      const thr = env(u, 0.76, 0.84, 1.1, 1.4);
      e.bench = 1 - all;
      hands(p, roll, [-0.2 + Math.sin(u * 30) * 0.05, -0.28 + Math.sin(u * 30) * 0.06, 1.12], [0.3, -0.28 - Math.sin(u * 30) * 0.06, 1.12]);
      hands(p, wind, [-0.8, 0.1, 0.7], [0.95, 0.55, -0.25]);
      hands(p, thr, [-0.95, -0.2, 0.1], [1.05, 0.5, 0.75]);
      p.yaw = mix(p.yaw, -0.35, wind);
      p.yaw = mix(p.yaw, 0.6, thr);
      p.roll += 0.14 * wind - 0.12 * thr;
      p.squash += -0.07 * wind + 0.04 * thr;
      e.face = u < 0.76 ? 'thinking' : 'happy';
      break;
    }
    case 'wave': {
      // Hello: one hand up, three waves.
      const up = env(u, 0, 0.25, 1.55, dur);
      e.bench = 1 - all;
      hands(p, up, [p.lx, p.ly, p.lz], [1.12 + Math.sin(u * 13) * 0.16, 0.72, 0.35]);
      p.roll += (-0.08 + Math.sin(u * 6.5) * 0.03) * up;
      p.lift += Math.sin(clamp(u / 0.3, 0, 1) * Math.PI) * 0.12;
      e.face = 'happy';
      break;
    }
    case 'snowAngel': {
      // Lets himself fall back into the snow, sweeps his arms and feet, and jumps aside.
      const lie = sunkAt(u), wings = wingsAt(u), fall = Math.sin(clamp(u / ANGEL.lies, 0, 1) * Math.PI);
      const crouch = env(u, ANGEL.up, ANGEL.hop - 0.04, ANGEL.hop - 0.02, ANGEL.hop + 0.1), air = Math.sin(clamp((u - ANGEL.hop) / (ANGEL.lands - ANGEL.hop), 0, 1) * Math.PI), land = env(u, ANGEL.lands - 0.03, ANGEL.lands + 0.08, ANGEL.lands + 0.1, ANGEL.lands + 0.4);
      e.bench = 0;
      e.tiltX = -0.3 * lie;
      e.shade = 1 - lie;
      p.yaw = mix(p.yaw, 0, all);
      p.pitch = mix(p.pitch, -0.12, lie);
      p.squash += 0.04 * fall - 0.12 * crouch + 0.07 * air - 0.12 * land;
      hands(p, lie, [mix(-1.12, -0.98, wings), mix(-0.42, 0.72, wings), 0.05], [mix(1.12, 0.98, wings), mix(-0.42, 0.72, wings), 0.05]);
      hands(p, Math.max(crouch, 0), [-1.02, -0.45, 0.1], [1.02, -0.45, 0.1]);
      hands(p, air, [-1.08, 0.42, 0.2], [1.08, 0.42, 0.2]);
      for (const i of [0, 1]) {
        e.feet[i].x += (i ? 1 : -1) * (0.04 + 0.26 * wings) * lie;
        e.feet[i].y += 0.1 * lie + 0.1 * air;
        e.feet[i].rx += -0.5 * lie + 0.35 * air;
      }
      e.face = u > ANGEL.down && u < 4.7 ? 'happy' : undefined;
      break;
    }
    case 'packRight':
      packPose(u, p, e);
      break;
    case 'packLeft':
      mirror(p, e);
      packPose(u, p, e);
      mirror(p, e);
      break;
    case 'tossRight':
      tossPose(u, dur, p, e);
      break;
    case 'tossLeft':
      mirror(p, e);
      tossPose(u, dur, p, e);
      mirror(p, e);
      break;
    case 'cry': {
      // A small cloud of his own: he looks up at it, then lets it rain.
      const up = env(u, 0.35, 0.7, 1.0, 1.4), wet = env(u, 1.0, 1.5, 4.2, 4.8);
      e.bench = 1 - env(u, 0, 0.3, 4.6, 5);
      p.yaw = mix(p.yaw, 0, all);
      p.pitch = mix(p.pitch, -0.2, up);
      p.pitch = mix(p.pitch, 0.16, wet);
      p.squash += (-0.08 + Math.sin(u * 2.6) * 0.012) * wet;
      p.earDroop = mix(p.earDroop, 1, wet);
      p.ant = mix(p.ant, -0.7, wet);
      p.roll += Math.sin(u * 1.5) * 0.025 * wet;
      hands(p, wet, [-0.92, -0.44, 0.4], [0.92, -0.44, 0.4]);
      e.face = u < 0.4 ? undefined : u < 1.05 ? 'waiting' : u < 4.7 ? 'sad' : undefined;
      break;
    }
    case 'juggle': {
      // Three balls, two hands, eyes up. `props.ts` puts the hands and the balls where `jugglingHand` says.
      const k = jugglingK(u), a = jugglingHand(u, 1), b = jugglingHand(u, 0);
      e.bench = 0;
      hands(p, k, [-a[0], a[1], JUGGLE.z], [b[0], b[1], JUGGLE.z]);
      p.yaw = mix(p.yaw, 0, all);
      p.pitch = mix(p.pitch, -0.1, k);
      p.roll += Math.sin((u - JUGGLE.from) * (Math.PI / JUGGLE.beat)) * 0.02 * k;
      p.squash += Math.sin((u - JUGGLE.from) * ((2 * Math.PI) / JUGGLE.beat)) * 0.01 * k;
      e.face = u > throwAt(JUGGLE.throws - 1) + JUGGLE.flight ? 'happy' : undefined;
      break;
    }
    case 'hum': {
      const w = Math.sin(u * 4.2);
      e.bench = 0;
      p.roll += w * 0.08 * all;
      p.yaw = mix(p.yaw, w * 0.12, all);
      p.squash += -Math.abs(w) * 0.02 * all;
      p.earDroop = mix(p.earDroop, w * 0.15, all);
      hands(p, all, [-0.98, -0.26 + w * 0.05, 0.4], [0.98, -0.26 - w * 0.05, 0.4]);
      e.feet[1].rx += -0.22 * Math.max(0, Math.sin(u * 8.4)) * all;
      e.face = 'happy';
      break;
    }
    case 'proud': {
      const k = env(u, 0, 0.4, dur - 0.5, dur);
      e.bench = 0;
      hands(p, k, [-1.0, -0.36, 0.42], [1.0, -0.36, 0.42]); // on his hips
      p.squash += (0.05 + Math.sin(u * 2.4) * 0.01) * k;
      p.pitch = mix(p.pitch, -0.12, k);
      p.yaw = mix(p.yaw, Math.sin((u - 0.4) * 1.9) * 0.3, k);
      p.earDroop = mix(p.earDroop, -0.25, k);
      e.face = 'happy';
      break;
    }
    case 'sigh': {
      const inn = env(u, 0.1, 0.7, 0.8, 1.2), out = env(u, 0.8, 1.4, 1.9, dur);
      e.bench = 0;
      p.squash += 0.05 * inn - 0.07 * out;
      p.pitch = mix(p.pitch, 0.18, out);
      p.earDroop = mix(p.earDroop, 0.9, out);
      p.ant = mix(p.ant, 0.7, out);
      hands(p, out, [-0.92, -0.42, 0.35], [0.92, -0.42, 0.35]);
      e.face = u > 0.7 && u < dur - 0.3 ? 'sad' : undefined;
      break;
    }
    case 'bored': {
      const left = env(u, 0.1, 0.5, 1.1, 1.5), right = env(u, 1.3, 1.8, 2.5, dur), tap = env(u, 0.2, 0.4, 2.7, 3);
      e.bench = 0;
      p.yaw = mix(p.yaw, -0.4, left);
      p.yaw = mix(p.yaw, 0.4, right);
      p.roll += 0.06 * left - 0.06 * right;
      p.pitch = mix(p.pitch, -0.05, Math.max(left, right));
      hands(p, tap, [-1.0, -0.36, 0.42], [1.0, -0.36, 0.42]);
      e.feet[1].rx += -0.32 * Math.max(0, Math.sin(u * 9)) * tap;
      break;
    }
    case 'cocoa': {
      // A mug in both hands, one sip, and a warm sigh.
      const hold = env(u, 0, 0.25, 2.6, 2.9);
      const sip = env(u, 0.9, 1.2, 1.7, 2.0);
      const ahh = env(u, 1.9, 2.1, 2.5, 2.7);
      e.bench = 1 - all;
      hands(p, hold, [-0.3, -0.36 + sip * 0.2, 1.2], [0.3, -0.36 + sip * 0.2, 1.2]);
      p.pitch = mix(p.pitch, -0.1, sip);
      p.squash += 0.04 * ahh;
      p.roll += Math.sin(u * 2.4) * 0.03 * hold;
      p.yaw = mix(p.yaw, 0, hold);
      e.face = u < 0.9 ? undefined : u < 1.85 ? 'sleepy' : 'happy';
      break;
    }
    case 'caneDance': {
      // Hops from foot to foot with a candy cane, and turns once.
      const w = Math.sin(u * 8.4);
      e.x = w * 0.2 * all;
      p.roll += -w * 0.13 * all;
      p.yaw = mix(p.yaw, w * 0.25, all);
      p.lift += Math.abs(Math.cos(u * 8.4)) * 0.14 * all;
      hands(p, all, [-0.98, 0.1 - w * 0.25, 0.3], [1.0, 0.15 + w * 0.12, 0.45]);
      e.feet[w > 0 ? 0 : 1].y += 0.12 * Math.abs(w) * all;
      e.spin = ease((u - 2.1) / 0.55) * Math.PI * 2;
      e.bench = 1 - all;
      e.face = 'happy';
      break;
    }
    case 'buildSnowman': {
      // Pats a small snowman of himself into shape and shows it.
      const work = env(u, 0, 0.2, 1.15, 1.35);
      const proud = env(u, 1.3, 1.5, 2.7, 3);
      e.bench = 1 - all;
      e.x = -0.55 * env(u, 0, 0.25, 2.7, 3);
      p.yaw = mix(p.yaw, 0.6, work);
      hands(p, work, [0.1, -0.3 + Math.sin(u * 20) * 0.12, 1.1], [1.1, -0.3 - Math.sin(u * 20) * 0.12, 0.8]);
      p.yaw = mix(p.yaw, 0.18, proud);
      hands(p, proud, [-0.72, -0.22, 0.1], [1.12, 0.35, 0.35]);
      p.roll += -0.06 * proud;
      e.face = u < 1.3 ? 'thinking' : 'happy';
      break;
    }
    case 'danceRobot': {
      // Stiff, on the beat: each beat snaps to the next pose.
      const beat = Math.floor(u / 0.25);
      const poses: [number, number, number, number, number, number, number][] = [
        // lx ly lz rx ry rz yaw
        [-1.0, 0.25, 0.2, 0.95, -0.35, 0.3, 0.35],
        [-1.0, 0.25, 0.2, 1.0, 0.25, 0.2, 0.35],
        [-0.95, -0.35, 0.3, 1.0, 0.25, 0.2, -0.35],
        [-0.55, 0.05, 0.85, 0.55, 0.05, 0.85, 0],
        [-1.0, 0.25, 0.2, 0.95, -0.35, 0.3, -0.35],
        [-1.0, -0.35, 0.3, 1.0, 0.25, 0.2, 0.35],
        [-0.55, 0.05, 0.85, 0.55, 0.05, 0.85, 0],
        [-1.0, 0.6, 0.2, 1.0, 0.6, 0.2, 0],
      ];
      const q = poses[Math.min(beat, poses.length - 1)];
      hands(p, all, [q[0], q[1], q[2]], [q[3], q[4], q[5]]);
      p.yaw = mix(p.yaw, q[6], all);
      p.roll += (beat % 2 ? 0.06 : -0.06) * all;
      p.squash += (u % 0.25 < 0.06 ? -0.04 : 0) * all;
      e.bench = 1 - all;
      e.face = 'happy';
      break;
    }
    case 'danceTwist': {
      const w = Math.sin(u * 13);
      p.yaw = mix(p.yaw, w * 0.55, all);
      p.roll += -w * 0.1 * all;
      p.squash += (-0.06 + Math.abs(Math.cos(u * 13)) * 0.03) * all;
      e.x = Math.sin(u * 6.5) * 0.18 * all;
      hands(p, all, [-1.05, 0.05 + w * 0.2, 0.3], [1.05, 0.05 - w * 0.2, 0.3]);
      for (const i of [0, 1]) e.feet[i].rx += Math.sin(u * 13 + i * Math.PI) * 0.25 * all;
      e.bench = 1 - all;
      e.face = 'happy';
      break;
    }
    case 'danceFloss': {
      const w = Math.sin(u * 11);
      const behind = Math.cos(u * 11);
      e.x = -w * 0.16 * all;
      p.roll += w * 0.07 * all;
      hands(p, all, [-0.45 + w * 0.6, -0.42, 0.4 + behind * 0.7], [0.45 + w * 0.6, -0.42, 0.4 - behind * 0.7]);
      p.yaw = mix(p.yaw, 0, all);
      e.bench = 1 - all;
      e.face = 'excited';
      break;
    }
  }
}

/**
 * Singing while the user dictates: the mic in his right hand at his mouth, swaying to the beat.
 * @param u seconds since he started singing
 * @param k 0..1, how far he is into the pose (eased in and out by the renderer)
 */
export function singPose(u: number, k: number, p: Pose, e: Extra): void {
  const beat = Math.sin(u * 5.2);
  e.bench = Math.min(e.bench, 1 - k);
  if (k > 0.5) e.face = 'speaking';
  hands(p, k, [-1.08, 0.18 + 0.22 * Math.sin(u * 2.6 + 1), 0.35 + 0.1 * Math.cos(u * 2.6)], [0.42, -0.14, 1.1]);
  p.roll += beat * 0.08 * k;
  p.yaw = mix(p.yaw, Math.sin(u * 2.6) * 0.18, k);
  p.pitch = mix(p.pitch, -0.08, k);
  p.squash += -Math.abs(Math.sin(u * 5.2)) * 0.035 * k;
  p.earDroop = mix(p.earDroop, -0.15 + beat * 0.12, k);
  e.feet[beat > 0 ? 0 : 1].y += 0.05 * Math.abs(beat) * k;
}

/** What he can hold on the start screen for as long as it is open. */
export type { Hold } from '../../../src/shared/startScene';
import type { Hold } from '../../../src/shared/startScene';

/**
 * Holding something, on top of his calm pose. A state, not a move: he keeps his calm frame rate.
 * @param u seconds since he took it, @param k 0..1, how far he has it up
 */
export function holdPose(hold: Hold, u: number, k: number, p: Pose, e: Extra): void {
  if (hold === 'umbrella') {
    hands(p, k, [-0.98, -0.3, 0.25], [0.6, 0.02, 1.0]);
    p.pitch = mix(p.pitch, -0.1 * env(u % 9, 5.5, 6, 7.5, 8), k); // a look up at the rain now and then
    return;
  }
  if (hold === 'lantern') {
    const yawn = env(u % 14, 6, 6.6, 8, 8.6);
    hands(p, k, [mix(-0.98, -0.3, yawn), mix(-0.3, 0, yawn), mix(0.25, 1.05, yawn)], [1.12, 0.05, 0.5]);
    p.pitch = mix(p.pitch, -0.12, yawn * k);
    p.squash += 0.05 * yawn * k;
    if (yawn > 0.4 && k > 0.5) e.face = 'sleepy';
    return;
  }
  const sip = sipAt(u);
  hands(p, k, [-0.3, -0.36 + sip * 0.2, 1.2], [0.3, -0.36 + sip * 0.2, 1.2]);
  p.pitch = mix(p.pitch, -0.1, sip * k);
  if (sip > 0.4 && k > 0.5) e.face = 'sleepy';
  else if ((u % 8) > 4.6 && (u % 8) < 6.2) e.face = 'happy';
}
/** A sip every eight seconds. */
export const sipAt = (u: number): number => env(u % 8, 3, 3.4, 4.2, 4.6);

/** The small pop as a helper comes up beside him (a new sub-agent). @param u seconds since */
export function splitPose(u: number, p: Pose): void {
  const pop = env(u, 0, 0.08, 0.15, 0.45);
  p.squash += 0.06 * pop;
  p.lift += 0.08 * pop;
}

/** How long the split pop lasts. */
export const SPLIT_SECONDS = 0.6;
