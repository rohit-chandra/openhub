import {
  AmbientLight,
  BoxGeometry,
  CanvasTexture,
  CircleGeometry,
  Color,
  CylinderGeometry,
  DirectionalLight,
  Group,
  HemisphereLight,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  WebGLRenderer,
} from 'three';
import { MOOD_COLORS, blinkAt, drawFace } from './face';
import type { Mood, Reaction, WorkKind } from './face';
import { CAMERA, FOOT, WALK, footStep, layout, walkSpeed } from './motion';
import { blobGeometry } from './blob';
import { ACTS, ActRun, actOf } from './acts';
import { BAR, barTime } from '../../../src/shared/moveNames';
import { barView } from '../../../src/shared/juiceBar';
import type { Bar } from '../../../src/shared/juiceBar';
import type { OutfitName } from '../../../src/shared/outfits';
import { Outfit, drawOutfit } from './outfits';
import { Crew, reachOf } from './acts/crew';
import type { CrewAgent } from './acts/crew';
import { lookOf } from './acts/kit';
import type { Rig } from './acts/kit';
import { MOVE_SECONDS, SPLIT_SECONDS, STOP_SECONDS, cloudAt, ease, fadeOut, freshExtra, holdPose, juggledBall, jugglingK, keep, mirror, movePose, resetExtra, singPose, splitPose } from './moves';
import { CALM_MOVES } from '../../../src/shared/moveNames';
import type { MoveName, Pose } from './moves';
import { Particles } from './particles';
import { BALLS, CLOUD_Y, MoveProps, PUFFS } from './props';
import { WinterOutfit } from './winter';
import { WIND_SPEED, WindScarf } from './windScarf';
import { windAt } from '../../../src/shared/wind';
import { DayProps } from './day';
import type { Hold } from './moves';

export type AvatarStyle = 'buddy' | 'dots';

/** `still`: he is dressed for the wind, but everything on the start screen holds still. */
export type Wind = 'blows' | 'still';

export interface AvatarHandle {
  setMood(mood: Mood): void;
  /** Which prop Agent Smith uses while working: typing at the laptop, or a magnifying glass for look-ups. */
  setWork(kind: WorkKind): void;
  setStyle(style: AvatarStyle): void;
  /** A short one-off reaction layered on top of the current mood. */
  react(kind: Reaction): void;
  /** Call when a chunk of text arrives; makes talking livelier for a moment. */
  pulse(): void;
  /**
   * The colour of the model's maker (see providerColors.ts), or undefined for the companion's
   * own teal. The body, the dots and the calm glow take it; moods keep their own glow colours.
   */
  setAccent(color: string | undefined): void;
  /** Walk on the spot, turned towards the left (-1) or the right (1); 0 stops and turns back to the viewer. The host moves the canvas sideways. */
  /** @param wade in snow: slower, and the feet come up higher */
  setWalk(dir: -1 | 0 | 1, wade?: boolean): void;
  /** Held by the pointer and carried: he dangles a little and looks surprised. */
  setCarried(on: boolean): void;
  /** Floating down after being let go: the antenna spins like a small propeller. Turning it off plays the landing squash. */
  /** @param speed how fast he meets the ground, px per second */
  setFalling(on: boolean, speed?: number): void;
  /**
   * Hold the gaze on a point instead of following the pointer: `x` and `y` from -1 (left, up)
   * to 1 (right, down), as the pointer is measured. He stands where he is while it is held
   * (no strolling). Used while a turn waits for background work: calm, looking at the waiting strip.
   */
  setGaze(x: number, y: number): void;
  /** Follow the pointer again. */
  clearGaze(): void;
  /** Something lies over all of him (a panel): he stops drawing until it is gone, and goes on from there. */
  setCovered(on: boolean): void;
  /**
   * Play one of Agent Smith's moves on top of the mood (see `src/shared/avatarMoves.ts` for when).
   * A colour sweep takes `to`, the accent it changes to halfway round (undefined: his own teal);
   * `setAccent` with that colour meanwhile waits for it. Nothing plays with reduced motion.
   */
  play(move: MoveName, opts?: PlayOptions): void;
  /** Ends the move that plays (or only that one); he eases back from where he is. */
  stop?(moves?: readonly MoveName[]): void;
  /** Grumpy: he turns his back until this is taken back. A move that plays turns him round for its time. */
  setTurned?(on: boolean): void;
  /** Sub-agents at work: 0 none, 1 (3+ agents) a glow and a ring on the floor, 2 (6+) a second ring, orbs and rising sparks. */
  setAura(level: number): void;
  /** The sub-agents of the turn: a small helper beside him for each one at work, as many as there is room for (at most 4). */
  setCrew(agents: readonly CrewAgent[]): void;
  /** How much room there is left and right of his middle, in canvas heights. */
  setRoom?(left: number, right: number): void;
  /** Singing into a mic while the user dictates and speaks; `level` (0..1) is the voice, and the mic glows with it. */
  setSinging(on: boolean, level?: number): void;
  /** The winter outfit: hat, scarf and mittens, and what the winter moves show around him. */
  setWinter(on: boolean): void;
  /** What he wears; undefined takes it off. */
  setOutfit?(name: OutfitName | undefined): void;
  /** What he holds for as long as the start screen shows it; undefined puts it away. */
  setHold?(hold: Hold | undefined): void;
  /** A windy start screen (`src/shared/wind.ts`): his scarf streams, his hat blows over, he leans into it. Undefined: he takes the long scarf off. */
  setWind?(wind: Wind | undefined): void;
  /** For the tests: where every shape is now. */
  probe?(): Record<number, [number, number, number, string]>;
  /** For the tests: what the last frame cost. */
  stats?(): { calls: number; triangles: number; geometries: number; textures: number };
  dispose(): void;
  readonly renderer: 'webgl' | '2d';
}

export interface PlayOptions {
  /** A colour sweep: the accent it changes to halfway round. */
  to?: string;
  /** Only a part of the move, in seconds: from here… */
  from?: number;
  /** …to here, where what it added shrinks away. */
  until?: number;
  /** For whom it is: the id of a sub-agent. */
  who?: string;
  /** The looks of the helpers an animation brings along. */
  looks?: readonly number[];
  /** The other session's colour, for letters. */
  color?: string;
  /** The juice bar: what there is room for, what its board says now, … */
  bar?: Bar;
  note?: () => string;
  /** …and that he stays there until something else plays. */
  stay?: boolean;
  /** It goes on from what stands there: nothing comes up again. */
  goesOn?: boolean;
}

interface Options {
  style: AvatarStyle;
  mood: Mood;
  light: boolean;
  /**
   * How wide the canvas should be, in canvas heights, so that what a move draws beside him is not
   * cut: 1 normally, more while helpers stand beside him or a move reaches sideways. `left` of it
   * is on the left of his middle, the rest on the right; the host widens the canvas so that he
   * stays where he is, and shrinks it back. Without this the canvas shows as much as it is wide.
   */
  onReach?: (aspect: number, left: number) => void;
}

/** How long the moves' parts (props, copies, their particles) stay made after the last move. */
const PROPS_IDLE_MS = 30_000;

/** His pace in snow, of his usual one (the host moves him by the same). */
const WADE = 0.7;
/** Canvas width (in heights) a move or the aura levels need. */
const REACH_MOVE = 1.6;

const lerp = (a: number, b: number, k: number): number => a + (b - a) * k;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
/** The companion's own colours, used when no provider colour is set. */
/** Up to this many CSS pixels wide he counts as tiny and is drawn at a higher pixel ratio. */
const TINY = 80;
const OWN = { top: '#62e8d5', bottom: '#27bfae', belly: '#f6fffc', emissive: '#0d5f57', stalk: '#1c8f84', ground: '#8fe3d9' };

/** The body's shades for an accent colour: lighter on top, deeper below, as the teal original is. */
function tones(accent: string | undefined): typeof OWN {
  if (!accent) return OWN;
  const hsl = { h: 0, s: 0, l: 0 };
  new Color(accent).getHSL(hsl);
  const shade = (s: number, l: number) => `#${new Color().setHSL(hsl.h, clamp(hsl.s * s, 0, 1), clamp(l, 0, 1)).getHexString()}`;
  return {
    top: shade(0.95, Math.min(0.74, hsl.l + 0.1)),
    bottom: shade(1, Math.max(0.3, hsl.l - 0.07)),
    belly: shade(0.5, 0.97),
    emissive: shade(0.9, hsl.l * 0.3),
    stalk: shade(0.85, hsl.l * 0.6),
    ground: shade(0.6, 0.74),
  };
}

/** The glow of a mood. At rest and while answering it is the accent; other moods keep their own colour. */
function moodHex(mood: Mood, accent: string | undefined): string {
  return accent && (mood === 'idle' || mood === 'speaking') ? accent : MOOD_COLORS[mood];
}

const CONFETTI = ['#ff9ad5', '#ffd166', '#7df29a', '#6cc8ff', '#a394ff', '#ffffff'];

/**
 * Agent Smith, the chat companion: a small round creature (or a row of dots) rendered with
 * Three.js. It is generated entirely in code, so there are no model or texture files,
 * and falls back to a flat 2D drawing when WebGL is unavailable.
 */
export function mount(canvas: HTMLCanvasElement, options: Options): AvatarHandle {
  try {
    return mountWebgl(canvas, options);
  } catch (err) {
    console.warn('[openhub] WebGL unavailable, using the 2D companion', err);
    return mount2d(canvas, options);
  }
}

function sharedState(canvas: HTMLCanvasElement, options: Options) {
  const s = {
    mood: options.mood,
    work: 'build' as WorkKind,
    style: options.style,
    accent: undefined as string | undefined,
    energy: 0,
    pointerX: 0,
    pointerY: 0,
    /** A gaze held on a point (see `setGaze`); the pointer is not followed while it is set. */
    gaze: undefined as { x: number; y: number } | undefined,
    moodSince: performance.now(),
    reaction: undefined as Reaction | undefined,
    reactionAt: 0,
    /** Walking on the spot towards the left (-1) or the right (1). Only while idle. */
    walk: 0 as -1 | 0 | 1,
    wade: false,
    carried: false,
    falling: false,
    /** Keep drawing until this time even when there is nothing to animate (after a pointer move or a resize). */
    awakeUntil: 0,
    /**
     * Seconds of animation shown since the mood changed. Unlike the wall clock it only counts
     * frames that were drawn, so a slow start cannot make him skip falling asleep.
     */
    moodShown: 0,
    /** Starts the frame loop again when it has stopped; set by runLoop. */
    wake: (): void => undefined,
    visible: true,
    /** False while VS Code keeps the view alive but hidden (retainContextWhenHidden). */
    hostVisible: true,
    /** A panel lies over him: nothing of him can be seen, so nothing is drawn. */
    covered: false,
    disposed: false,
    reduced: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false,
    /** The move playing, and when it started (performance.now). */
    move: undefined as MoveName | undefined,
    moveAt: 0,
    /** Where a colour sweep goes: the accent it applies halfway round (undefined: his own teal). */
    sweep: undefined as { accent: string | undefined } | undefined,
    aura: 0,
    /** The sub-agents of the turn, as last told. */
    agents: [] as readonly CrewAgent[],
    /** When the latest helper came. */
    splitAt: -1e9,
    /** The part of the move that plays, and who takes part. */
    part: {} as PlayOptions,
    /** Goes up with every move that starts. */
    plays: 0,
    sing: false,
    level: 0,
    /** He has turned his back. */
    turned: false,
    /** The width the host was last asked for, and how much of it is left of him (see `Options.onReach`). */
    reach: 1,
    left: 0.5,
  };
  const onPointer = (e: PointerEvent) => {
    const r = canvas.getBoundingClientRect();
    if (!r.width) return;
    s.pointerX = clamp((e.clientX - (r.left + r.width / 2)) / 240, -1, 1);
    s.pointerY = clamp((e.clientY - (r.top + r.height / 2)) / 240, -1, 1);
    nudge();
  };
  /** Something changed that a resting companion should show: draw for a moment. */
  const nudge = () => {
    s.awakeUntil = performance.now() + 300;
    s.wake();
  };
  window.addEventListener('pointermove', onPointer, { passive: true });
  const onHostVisible = (e: Event) => {
    s.hostVisible = (e as CustomEvent<boolean>).detail !== false;
    nudge();
  };
  window.addEventListener('ochub-visible', onHostVisible);
  const onDocVisible = () => nudge();
  document.addEventListener('visibilitychange', onDocVisible);
  const io =
    'IntersectionObserver' in window
      ? new IntersectionObserver((entries) => {
          s.visible = entries.some((e) => e.isIntersecting);
          nudge();
        })
      : undefined;
  io?.observe(canvas);
  /** Wakes him for the next round at the bar. */
  let round: ReturnType<typeof setTimeout> | undefined;
  const cleanup = () => {
    s.disposed = true;
    clearTimeout(round);
    window.removeEventListener('pointermove', onPointer);
    window.removeEventListener('ochub-visible', onHostVisible);
    document.removeEventListener('visibilitychange', onDocVisible);
    io?.disconnect();
  };
  canvas.dataset.mood = s.mood;
  canvas.dataset.style = s.style;

  /* The setters both renderers share. */
  const setMood = (mood: Mood): boolean => {
    if (mood === s.mood) return false;
    s.mood = mood;
    s.moodSince = performance.now();
    s.moodShown = 0;
    canvas.dataset.mood = mood;
    // He only strolls while nothing is going on.
    if (mood !== 'idle') setWalk(0);
    s.wake();
    return true;
  };
  const setWalk = (dir: -1 | 0 | 1, wade = false): void => {
    s.wade = wade;
    const next = dir && s.mood === 'idle' && !s.carried && !s.falling && !s.gaze ? dir : 0;
    s.walk = next;
    canvas.dataset.walk = next === 0 ? 'off' : next < 0 ? 'left' : 'right';
    s.wake();
  };
  const setCarried = (on: boolean): void => {
    s.carried = on;
    canvas.dataset.carried = String(on);
    if (on) setWalk(0);
    s.wake();
  };
  /** @returns true when he has just landed */
  const setFalling = (on: boolean): boolean => {
    const landed = s.falling && !on;
    s.falling = on;
    canvas.dataset.falling = String(on);
    if (on) setWalk(0);
    s.wake();
    return landed;
  };
  const setGaze = (x: number, y: number): void => {
    const next = { x: clamp(x, -1, 1), y: clamp(y, -1, 1) };
    if (s.gaze && s.gaze.x === next.x && s.gaze.y === next.y) return;
    s.gaze = next;
    canvas.dataset.gaze = `${next.x},${next.y}`;
    // Eyes on something: he stays put.
    setWalk(0);
    nudge();
  };
  const setCovered = (on: boolean): void => {
    if (s.covered === on) return;
    s.covered = on;
    nudge();
  };
  const clearGaze = (): void => {
    if (!s.gaze) return;
    s.gaze = undefined;
    canvas.dataset.gaze = 'pointer';
    nudge();
  };
  /* The moves. Their state lives here; each renderer draws it its own way. */
  const play = (move: MoveName, opts: PlayOptions = {}): boolean => {
    if (s.reduced || !(move in MOVE_SECONDS)) return false;
    s.move = move;
    s.moveAt = performance.now() - (opts.from ?? 0) * 1000;
    s.part = opts;
    s.plays++;
    s.sweep = move === 'colourSweep' && 'to' in opts ? { accent: opts.to } : undefined;
    canvas.dataset.move = move;
    s.wake();
    return true;
  };
  /** The move playing now, ended when its time is up. @returns seconds since it started, or -1 */
  const moveTime = (now: number): number => {
    if (!s.move) return -1;
    const u = (now - s.moveAt) / 1000;
    if (s.part.stay) return barTime(u);
    if (u <= (s.part.until ?? MOVE_SECONDS[s.move])) return u;
    // A sweep that was cut short still leaves him in the new colour.
    s.move = undefined;
    s.sweep = undefined;
    canvas.dataset.move = '';
    return -1;
  };
  /** Nothing is drawn until the next round at the bar, or until something else wakes him. */
  const nextRound = (now: number): true => {
    const u = (now - s.moveAt) / 1000 - BAR.up;
    clearTimeout(round);
    round = setTimeout(s.wake, (BAR.round - (u % BAR.round)) * 1000 + 20);
    return true;
  };
  /** Ends a move at once (he is picked up). @returns the accent a colour sweep was going to */
  const stopMove = (): { accent: string | undefined } | undefined => {
    const sweep = s.move === 'colourSweep' ? s.sweep : undefined;
    s.move = undefined;
    s.sweep = undefined;
    canvas.dataset.move = '';
    return sweep;
  };
  const setTurned = (on: boolean): void => {
    if (s.turned === (on && !s.reduced)) return;
    s.turned = on && !s.reduced;
    canvas.dataset.turned = String(s.turned);
    s.wake();
  };
  const setAura = (level: number): void => {
    const next = s.reduced ? 0 : clamp(Math.round(level) || 0, 0, 2);
    if (next === s.aura) return;
    s.aura = next;
    canvas.dataset.aura = String(next);
    s.wake();
  };
  const setCrew = (agents: readonly CrewAgent[]): void => {
    const next = s.reduced ? [] : agents, was = s.agents;
    if (next.length === was.length && next.every((a, i) => a.id === was[i].id && a.state === was[i].state && a.look === was[i].look)) return;
    const running = next.filter((a) => a.state === 'running');
    if (running.some((a) => !was.some((w) => w.id === a.id))) s.splitAt = performance.now();
    s.agents = next;
    canvas.dataset.crew = String(running.length);
    s.wake();
  };
  const setSinging = (on: boolean, level = 0.5): void => {
    const sing = on && !s.reduced;
    s.level = clamp(Number.isFinite(level) ? level : 0, 0, 1);
    if (sing === s.sing) return;
    s.sing = sing;
    canvas.dataset.singing = String(sing);
    s.wake();
  };
  /** Tells the host how wide he needs the canvas, when that changes. */
  const reach = (aspect: number, left = aspect / 2): void => {
    if (aspect === s.reach && left === s.left) return;
    s.reach = aspect;
    s.left = left;
    canvas.dataset.reach = String(aspect);
    options.onReach?.(aspect, left);
  };

  setWalk(0);
  canvas.dataset.carried = 'false';
  canvas.dataset.falling = 'false';
  canvas.dataset.gaze = 'pointer';
  canvas.dataset.reach = '1';
  return { s, cleanup, nudge, setMood, setWalk, setCarried, setFalling, setGaze, clearGaze, setCovered, play, moveTime, nextRound, stopMove, setTurned, setAura, setCrew, setSinging, reach };
}

type Shared = ReturnType<typeof sharedState>['s'];

/** True while he is doing something that should run at the full frame rate. */
const moving = (s: Shared): boolean => s.walk !== 0 || s.carried || s.falling;
/** At the juice bar, and nobody sips now. */
const restsAtBar = (s: Shared, mu: number): boolean => s.move === 'bar' && !!s.part.stay && mu >= BAR.sipped;
/** Where he looks: the held gaze when there is one, else the pointer. */
const lookX = (s: Shared): number => (s.gaze ? s.gaze.x : s.pointerX);
const lookY = (s: Shared): number => (s.gaze ? s.gaze.y : s.pointerY);

/** How long the falling-asleep pose takes to settle; after that a sleeping companion draws nothing. */
const ASLEEP_AFTER = 2;

/**
 * The frame loop. It runs only while there is something to show: it stops when the page, the view
 * or the canvas is hidden, and when `step` says he has come to rest (asleep), and starts again on
 * `s.wake()`. `canvas.dataset.loop` says which, for the tests.
 * @param step draws one frame if it is due; returns true when nothing will change until woken.
 */
function runLoop(canvas: HTMLCanvasElement, s: Shared, step: (now: number) => boolean): () => void {
  let raf = 0;
  const stop = () => {
    if (raf) cancelAnimationFrame(raf);
    raf = 0;
    canvas.dataset.loop = 'off';
  };
  const frame = (now: number) => {
    raf = 0;
    if (s.disposed || document.hidden || !s.visible || !s.hostVisible || s.covered) return stop();
    raf = requestAnimationFrame(frame);
    if (step(now) && now >= s.awakeUntil) stop();
  };
  s.wake = () => {
    if (raf || s.disposed) return;
    raf = requestAnimationFrame(frame);
    canvas.dataset.loop = 'on';
  };
  s.wake();
  return stop;
}

/* ------------------------------------------------------------------ geometry */

/* --------------------------------------------------------------------- WebGL */

function mountWebgl(canvas: HTMLCanvasElement, options: Options): AvatarHandle {
  const renderer = new WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'low-power' });
  renderer.setClearColor(0x000000, 0);
  renderer.outputColorSpace = SRGBColorSpace;
  const shared = sharedState(canvas, options);
  const { s, cleanup } = shared;
  canvas.dataset.renderer = 'webgl';

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA.fov, 1, 0.1, 50);
  
  const sky = new HemisphereLight(0xffffff, OWN.ground, options.light ? 1.5 : 1.3);
  scene.add(sky);
  scene.add(new AmbientLight(0xffffff, 0.35));
  const key = new DirectionalLight(0xffffff, 1.7);
  key.position.set(2.2, 4, 5);
  scene.add(key);

  const disposables: { dispose(): void }[] = [];
  const track = <T extends { dispose(): void }>(x: T): T => (disposables.push(x), x);
  const moodColor = new Color(MOOD_COLORS[s.mood]);
  const targetColor = new Color(MOOD_COLORS[s.mood]);
  const glow = track(new MeshBasicMaterial({ color: moodColor }));

  /* ---- buddy ---- */
  const TOP = new Color(OWN.top);
  const BOTTOM = new Color(OWN.bottom);
  const buddy = new Group();
  scene.add(buddy);
  const squish = new Group(); // squash-and-stretch happens here, pivoting at the feet
  squish.position.y = -1;
  buddy.add(squish);
  const torso = new Group();
  torso.position.y = 1;
  squish.add(torso);

  const skin = track(new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, metalness: 0, emissive: new Color(OWN.emissive), emissiveIntensity: 0.22 }));
  const limb = track(new MeshStandardMaterial({ color: BOTTOM, roughness: 0.62, emissive: new Color(OWN.emissive), emissiveIntensity: 0.22 }));
  // The angular range starts at the back, so the seam of the surface is out of view while he looks at you.
  const bodyGeometry = (belly: string) => blobGeometry(Math.PI, Math.PI * 2, 0, Math.PI, 40, 26, 1, { top: TOP, bottom: BOTTOM, belly: new Color(belly) });
  const body = new Mesh(bodyGeometry(OWN.belly), skin);
  torso.add(body);

  const faceCanvas = document.createElement('canvas');
  faceCanvas.width = 384;
  faceCanvas.height = 256;
  const faceCtx = faceCanvas.getContext('2d')!;
  const faceTexture = track(new CanvasTexture(faceCanvas));
  faceTexture.colorSpace = SRGBColorSpace;
  const face = new Mesh(track(blobGeometry(-1.02, 2.04, 1.22, 1.36, 20, 14, 1.012)), track(new MeshBasicMaterial({ map: faceTexture, transparent: true, depthWrite: false })));
  torso.add(face);

  const earGeo = track(new SphereGeometry(0.27, 16, 12));
  const ears = [-1, 1].map((side) => {
    const pivot = new Group();
    pivot.position.set(side * 0.5, 0.78, -0.02);
    const ear = new Mesh(earGeo, limb);
    ear.position.y = 0.2;
    ear.scale.set(0.82, 1.2, 0.6);
    pivot.add(ear);
    torso.add(pivot);
    return pivot;
  });

  const antenna = new Group();
  antenna.position.set(0, 0.93, 0);
  torso.add(antenna);
  const stalkMat = track(new MeshStandardMaterial({ color: OWN.stalk, roughness: 0.6 }));
  const stalk = new Mesh(track(new CylinderGeometry(0.022, 0.03, 0.5, 8)), stalkMat);
  stalk.position.y = 0.25;
  antenna.add(stalk);
  const bulb = new Mesh(track(new SphereGeometry(0.105, 16, 12)), glow);
  bulb.position.y = 0.55;
  antenna.add(bulb);
  // A little propeller under the bulb; it only unfolds while he floats down.
  const rotorTilt = new Group();
  rotorTilt.position.y = 0.47;
  antenna.add(rotorTilt);
  const rotor = new Group();
  rotorTilt.add(rotor);
  const bladeGeo = track(new SphereGeometry(0.3, 14, 8));
  for (const side of [-1, 1]) {
    const blade = new Mesh(bladeGeo, limb); // his own colour, like the ears and the hands
    blade.position.x = side * 0.33;
    blade.scale.set(1, 0.09, 0.4);
    blade.rotation.x = side * 0.3;
    rotor.add(blade);
  }
  // The blur of the spinning blades, in the colour of the bulb so it shows on dark and on light themes.
  const blurMat = track(new MeshBasicMaterial({ color: moodColor, transparent: true, opacity: 0, depthWrite: false }));
  const blur = new Mesh(track(new CircleGeometry(0.64, 28)), blurMat);
  blur.rotation.x = -Math.PI / 2;
  rotor.add(blur);
  rotorTilt.visible = false;

  const handGeo = track(new SphereGeometry(0.18, 16, 12));
  const handL = new Group();
  const handR = new Group();
  handL.add(new Mesh(handGeo, limb));
  handR.add(new Mesh(handGeo, limb));
  torso.add(handL, handR);

  const footGeo = track(new SphereGeometry(0.27, 16, 10));
  const feet = [-1, 1].map((side) => {
    const foot = new Mesh(footGeo, limb);
    foot.position.set(side * FOOT.x, FOOT.y, FOOT.z);
    foot.scale.set(1.05, 0.5, 1.35);
    squish.add(foot);
    return foot;
  });

  // Props
  const lens = new Group();
  const rimMat = track(new MeshStandardMaterial({ color: 0xd5dbe7, roughness: 0.35, metalness: 0.4 }));
  const ring = new Mesh(track(new TorusGeometry(0.22, 0.04, 8, 28)), rimMat);
  ring.position.y = 0.36;
  const glass = new Mesh(track(new CircleGeometry(0.2, 24)), track(new MeshBasicMaterial({ color: 0xbfe9ff, transparent: true, opacity: 0.28, depthWrite: false })));
  glass.position.y = 0.36;
  const grip = new Mesh(track(new CylinderGeometry(0.035, 0.035, 0.26, 8)), rimMat);
  grip.position.y = 0.04;
  lens.add(ring, glass, grip);
  handR.add(lens);

  // A laptop on the floor in front, its lid towards the viewer so the face stays in view.
  const bench = new Group();
  bench.position.set(0, -0.99, 1.2);
  bench.scale.setScalar(1.15);
  const shell = track(new MeshStandardMaterial({ color: 0xb4bcc9, roughness: 0.38, metalness: 0.45 }));
  const deck = new Mesh(track(new BoxGeometry(0.96, 0.05, 0.56)), shell);
  deck.position.y = 0.025;
  const keys = new Mesh(track(new BoxGeometry(0.8, 0.012, 0.34)), track(new MeshStandardMaterial({ color: 0x151920, roughness: 0.8 })));
  keys.position.set(0, 0.056, -0.04);
  const lid = new Group();
  lid.position.set(0, 0.05, 0.28);
  lid.rotation.x = 0.62;
  const lidPanel = new Mesh(track(new BoxGeometry(0.96, 0.56, 0.035)), shell);
  lidPanel.position.y = 0.28;
  const screen = new Mesh(track(new BoxGeometry(0.86, 0.46, 0.01)), glow);
  screen.position.set(0, 0.28, -0.02);
  const mark = new Mesh(track(new CircleGeometry(0.06, 20)), glow);
  mark.position.set(0, 0.29, 0.019);
  lid.add(lidPanel, screen, mark);
  bench.add(deck, keys, lid);
  buddy.add(bench);

  const shadowOpacity = options.light ? 0.14 : 0.26;
  const shadowMat = track(new MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: shadowOpacity, depthWrite: false }));
  const shadow = new Mesh(track(new CircleGeometry(0.95, 32)), shadowMat);
  shadow.rotation.x = -Math.PI / 2;
  shadow.position.y = -1.01;
  shadow.scale.set(1, 0.5, 1);
  scene.add(shadow);

  /* ---- dots ---- */
  const dots = new Group();
  scene.add(dots);
  const dotGeo = track(new SphereGeometry(0.26, 20, 14));
  const dotMat = track(new MeshStandardMaterial({ color: moodColor, emissive: moodColor, emissiveIntensity: 0.55, roughness: 0.35 }));
  const dotMeshes = Array.from({ length: 5 }, () => {
    const m = new Mesh(dotGeo, dotMat);
    dots.add(m);
    return m;
  });

  const particles = new Particles(scene);
  let outfit: WinterOutfit | undefined;
  let worn: Outfit | undefined;
  let scarf: WindScarf | undefined;
  let windy: Wind | undefined;
  /** How much of the wind reaches him: it comes up and dies down with the scene. */
  let windK = 0;
  /** How far he has the long scarf out. */
  let scarfK = 0;
  let lean = 0;
  let hold: Hold | undefined;
  let day: DayProps | undefined;
  let holdK = 0;
  let holdFrom = 0;

  const applyStyle = () => {
    buddy.visible = s.style === 'buddy';
    shadow.visible = s.style === 'buddy';
    dots.visible = s.style === 'dots';
    canvas.dataset.style = s.style;
    particles.clear();
  };
  applyStyle();

  let frames = 0;
  /** 0: his usual lens; 1: a long one from far away, so helpers at the edge of a wide canvas keep their shape. */
  let long = 0;
  const frameCamera = (w: number, h: number) => {
    const far = 1 + long * 2.6;
    camera.fov = (Math.atan(Math.tan((CAMERA.fov * Math.PI) / 360) / far) * 360) / Math.PI;
    camera.position.set(0, CAMERA.lookY + (CAMERA.y - CAMERA.lookY) * far, CAMERA.z * far);
    camera.lookAt(0, CAMERA.lookY, 0);
    // Off centre while there is more to see on one side. A host that cannot widen shows him in the middle.
    const left = options.onReach ? s.left / s.reach : 0.5, half = Math.max(left, 1 - left), full = half * 2 * w;
    camera.aspect = full / h;
    camera.near = 0.1 + long * 4;
    // His feet stay on the same line whatever the lens.
    const d = CAMERA.z * far - FOOT.z, y = 0.5 - (FOOT.sole - CAMERA.lookY - ((CAMERA.y - CAMERA.lookY) * FOOT.z) / CAMERA.z) / (2 * d * Math.tan((camera.fov * Math.PI) / 360));
    camera.setViewOffset(full, h, (half - left) * w, long ? (y - layout.footline) * h : 0, w, h);
  };
  const resize = () => {
    const w = canvas.clientWidth || 160;
    const h = canvas.clientHeight || 160;
    const dpr = window.devicePixelRatio || 1;
    // Small on-screen size: 1.5× is visually indistinguishable from 2× and a third fewer pixels.
    // Tiny (he lives on the message box at about 60 px): there are so few pixels that drawing at
    // twice the size or more costs nothing, and it keeps the eyes and the outline crisp.
    // Judged by the smaller side: a canvas widened for a move keeps the pixel ratio of his size.
    const side = Math.min(w, h);
    renderer.setPixelRatio(side <= TINY ? clamp(dpr, 2, 3) : Math.min(dpr, side > 120 ? 2 : 1.5));
    renderer.setSize(w, h, false);
    frameCamera(w, h);
    // Setting the size clears the canvas: draw at once so a resize never shows an empty frame.
    if (frames) renderer.render(scene, camera);
    shared.nudge();
  };
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  resize();

  /* ---- animation state (all scalars; nothing is allocated per frame) ---- */
  let last = 0;
  let t = 0; // the animation's own clock: it stands still while the loop does, so nothing jumps on waking
  let walkK = 0;
  let walkPhase = 0;
  let carryK = 0;
  let fallK = 0;
  let airK = 0;
  let floatY = 0;
  let antTilt = 0;
  let yaw = 0;
  let pitch = 0;
  let roll = 0;
  let jiggle = 0;
  let jiggleV = 0;
  let antA = 0;
  let antV = 0;
  let hop = 0;
  let spin = 0;
  let lookAt = 0;
  let lookTarget = 0;
  let nextLook = 3;
  let emitAt = 0;
  let faceAt = -1;
  let faceKey = '';
  let benchK = 0;
  let lensK = 0;

  const impulse = (v: number) => {
    jiggleV += v;
  };

  /* ---- moves (see moves.ts for the poses, props.ts for what they add around him) ---- */
  /** Made the first time a move, the aura, a copy or singing is asked for. */
  let props: MoveProps | undefined;
  /** When the moves last had anything going on; their parts are let go after `PROPS_IDLE_MS` of rest. */
  let propsBusyAt = 0;
  const moveProps = (): MoveProps => (props ??= new MoveProps({ scene, buddy, torso, handL, handR, bulb, bank: particles.bank, impulse, applyAccent: (c) => applyAccent(c, true) }));
  /** The pose targets of the frame, handed to the move maths and read back (one object, reused). */
  const pose: Pose = { yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, rRotZ: 0 };
  const ex = freshExtra();
  /** What he had of a move that was ended early, and since when it goes. */
  const rest = freshExtra();
  let restAt = -1e9;
  let turnK = 0;
  let singK = 0;
  let singFrom = 0;
  /** The animation that plays with things of its own, which play of a move it is, and one that is on its way out. */
  let run: ActRun | undefined;
  let runOf = 0;
  let leaving: ActRun | undefined;
  const rig = (): Rig => ({ scene, buddy, torso, squish, handL, handR, antenna, bulb, bench, particles: particles.bank, impulse, light: options.light });
  const crew = new Crew(rig);
  let told: readonly CrewAgent[] = [];
  /** Starts the animation of the move that plays, and lets go of one that was ended. */
  const followMove = (mu: number): void => {
    if (run && mu >= 0 && s.part.goesOn && s.move === run.act.id) runOf = s.plays;
    if (run && (mu < 0 || runOf !== s.plays)) {
      // To its end it has put everything away itself.
      if (mu < 0 && ended(run)) run.dispose();
      else {
        leaving?.dispose();
        leaving = run;
        if (mu < 0) restAt = performance.now();
      }
      run = undefined;
    }
    const act = mu >= 0 ? actOf(s.move) : undefined;
    if (!act || run) return;
    runOf = s.plays;
    if (act.crew === 'own') crew.dropEnded();
    if (act.crew) crew.pickSide();
    const { minis, target } = act.crew === 'with' ? crew.minis(s.part.who) : { minis: [], target: undefined };
    // For someone who is not there any more it brings that one along.
    const theirs = minis.length > 0 && (target !== undefined || !s.part.who);
    run = new ActRun(act, rig(), s.accent ?? OWN.top, { side: crew.side, looks: (s.part.looks ?? [0, 1, 3]).slice(0, Math.max(1, crew.places)), target, color: s.part.color, bar: s.part.bar, note: s.part.note, ...(theirs ? { crew: minis } : {}) }, s.part.from);
  };
  const ended = (r: ActRun): boolean => s.part.until === undefined && !cutShort && r.act.id === lastMove;
  const lent = (r: ActRun): boolean => r.usesCrew;
  let lastMove: string | undefined;
  let cutShort = false;

  const step = (now: number): boolean => {
    const held = s.carried || s.falling;
    // The move playing, if any (it ends here when its time is up), in seconds since it started.
    const mu = shared.moveTime(now);
    if (s.move) {
      lastMove = s.move;
      cutShort = false;
    }
    followMove(mu);
    if (told !== s.agents && !held) crew.set((told = s.agents));
    const acting = !!s.move || !!leaving || s.sing || singK > 0 || s.aura > 0 || crew.size > 0 || !!props?.showing;
    if (acting) propsBusyAt = now;
    else if (props && now - propsBusyAt > PROPS_IDLE_MS) {
      // Nothing of the moves for a while: give their parts back, the next move makes them again.
      props.dispose();
      props = undefined;
    }
    // A slow move is smooth at the calm rate, and he turns no faster than he looks round.
    const calm = !!s.move && CALM_MOVES.has(s.move) && !s.sing && !s.aura && !crew.size && singK === 0;
    const blowing = (windy === 'blows' || windK > 0 || (!windy && !!scarf)) && document.hasFocus();
    const lively = blowing || (s.mood !== 'idle' && s.mood !== 'sleepy') || moving(s) || walkK > 0.02 || airK > 0.02 || (acting && !calm);
    // 60 fps only while something lively happens; calm states and unfocused windows need far less.
    const budget = !document.hasFocus() && !lively ? 100 : s.reduced ? 100 : s.mood === 'sleepy' && !lively ? 66 : lively || (particles.active > 0 && holdK < 0.5 && !calm) || s.reaction ? 15 : 32;
    if (now - last < budget) return false;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    t += dt;
    s.moodShown += dt;
    const since = (now - s.moodSince) / 1000;
    const still = s.reduced;
    const k = 1 - Math.pow(0.0015, dt);
    s.energy = Math.max(0, s.energy - dt * 1.6);
    // In the air he forgets what he was doing: no laptop, no hopping, just hanging on.
    const mood: Mood = held ? 'idle' : s.mood;
    const rSince = s.reaction ? (now - s.reactionAt) / 1000 : 99;
    if (s.reaction && rSince > 1.1) s.reaction = undefined;

    targetColor.set(moodHex(s.mood, s.accent));
    moodColor.lerp(targetColor, 0.12);
    glow.color.copy(moodColor);
    dotMat.color.copy(moodColor);
    dotMat.emissive.copy(moodColor);

    if (s.style === 'buddy') {
      /* ----- pose targets for the current mood ----- */
      let tYaw = lookX(s) * 0.5;
      let tPitch = lookY(s) * 0.22;
      let tRoll = 0;
      let squash = still ? 0 : Math.sin(t * 2) * 0.018; // breathing
      let lift = 0;
      let earDroop = 0;
      let antTarget = 0;
      let lx = -1.0;
      let ly = -0.28;
      let lz = 0.22;
      let rx = 1.0;
      let ry = -0.28;
      let rz = 0.22;
      let rRotZ = 0;
      const working = mood === 'working';
      const kind = s.work;

      // Occasional glance to the side while nothing is happening.
      if (mood === 'idle' && !still && !moving(s) && !s.gaze) {
        if (t > nextLook) {
          lookTarget = lookTarget === 0 ? rand(-0.5, 0.5) : 0;
          nextLook = t + (lookTarget === 0 ? rand(3.5, 7) : rand(0.8, 1.6));
        }
      } else lookTarget = 0;
      lookAt = lerp(lookAt, lookTarget, k * 0.6);
      tYaw += lookAt;

      switch (mood) {
        case 'listening':
          tPitch = 0.2;
          squash -= 0.02;
          ly = -0.1;
          ry = -0.1;
          lz = rz = 0.55;
          lx = -0.72;
          rx = 0.72;
          break;
        case 'thinking':
          tRoll = 0.14;
          tPitch = -0.12;
          tYaw = -0.18 + Math.sin(t * 0.8) * 0.08;
          rx = 0.5;
          ry = -0.12;
          rz = 0.96; // hand on chin
          antTarget = Math.sin(t * 3) * 0.18;
          break;
        case 'speaking':
          lift = still ? 0 : Math.abs(Math.sin(t * 6)) * 0.035 * (0.4 + s.energy);
          ly = -0.22 + Math.sin(t * 5) * 0.09 * (0.3 + s.energy);
          ry = -0.22 + Math.sin(t * 5 + 2) * 0.09 * (0.3 + s.energy);
          lx = -1.06;
          rx = 1.06;
          break;
        case 'waiting':
          tRoll = 0.16 + Math.sin(t * 2) * 0.04;
          rx = 1.02 + Math.sin(t * 9) * 0.1;
          ry = 0.62;
          rz = 0.3; // waving
          break;
        case 'happy':
        case 'excited': {
          const big = mood === 'excited';
          const dur = big ? 2.6 : 1.3;
          const hopping = since < dur && !still;
          lift = hopping ? Math.abs(Math.sin(since * (big ? 6.2 : 6.6))) * (big ? 0.55 : 0.32) * (1 - (since / dur) * 0.6) : Math.abs(Math.sin(t * 3)) * 0.04;
          ly = ry = hopping ? 0.62 : 0.1;
          lx = -1.02;
          rx = 1.02;
          earDroop = -0.2;
          if (big && hopping && since < 1.05) spin = (since / 1.05) * Math.PI * 2;
          else spin = lerp(spin, 0, 1);
          break;
        }
        case 'sad':
          squash -= 0.07;
          tPitch = 0.22;
          tRoll = Math.sin(t * 1.2) * 0.03;
          earDroop = 1.1;
          antTarget = 1.15;
          ly = ry = -0.42;
          lx = -0.9;
          rx = 0.9;
          break;
        case 'sleepy':
          squash = -0.04 + (still ? 0 : Math.sin(t * 1.3) * 0.03);
          tPitch = 0.16 + (still ? 0 : Math.sin(t * 0.65) * 0.05);
          tRoll = 0.1;
          earDroop = 0.55;
          antTarget = 0.8;
          ly = ry = -0.4;
          tYaw = 0;
          break;
        default:
          break;
      }

      if (working) {
        // Heads down at the laptop: both hands type, and the look-up keeps its magnifying glass.
        tYaw = kind === 'search' ? Math.sin(t * 1.3) * 0.28 : Math.sin(t * 0.9) * 0.07;
        tPitch = 0.2;
        const tap = (phase: number) => (still ? 0 : Math.max(0, Math.sin(t * 17 + phase)) * 0.07);
        if (kind !== 'search') {
          rx = 0.4 + (still ? 0 : Math.sin(t * 5.3) * 0.08);
          ry = -0.72 + tap(1.7);
          rz = 1.08;
        } else {
          rx = 0.5;
          ry = 0.02;
          rz = 1.02; // magnifying glass in front of one eye
          rRotZ = -0.15;
        }
        lx = -0.4 + (still ? 0 : Math.sin(t * 4.1 + 1) * 0.08);
        ly = -0.72 + tap(0);
        lz = 1.08;
      }
      // One-off reactions on top of the mood.
      if (s.reaction === 'poke') {
        tRoll += Math.sin(rSince * 22) * 0.12 * (1 - rSince / 1.1);
      } else if (s.reaction === 'fail') {
        tYaw += Math.sin(rSince * 30) * 0.22 * Math.max(0, 1 - rSince / 0.6);
        squash -= 0.06 * Math.max(0, 1 - rSince / 0.8);
        earDroop = Math.max(earDroop, 0.8 * Math.max(0, 1 - rSince / 1.1));
      } else if (s.reaction === 'success') {
        lift += Math.abs(Math.sin(Math.min(rSince, 0.5) * Math.PI * 2)) * 0.2;
      }

      // The wind now, in the view's own directions. He leans into it, a little later than it comes.
      windK = clamp(windK + ((windy === 'blows' && !still ? 1 : -1) * dt) / 1.6, 0, 1);
      const wind = windK > 0 ? windAt(now) * ease(windK) : 0;
      lean = lerp(lean, wind, 1 - Math.exp(-dt / 0.35));
      tRoll += lean * 0.13;
      if (!outfit) antTarget -= wind * 0.75; // the hat covers it, and has a sway of its own

      // Moves on top of the mood: singing, a copy splitting off, a one-shot move. Not while he is held.
      resetExtra(ex);
      if (s.sing && singK === 0) singFrom = t;
      singK = clamp(singK + ((s.sing && !held ? 1 : -1) * dt) / 0.25, 0, 1);
      const splitU = (now - s.splitAt) / 1000;
      // What he holds goes away while a move plays, and comes back after it.
      if (hold && day?.hold !== hold && holdK < 0.03) {
        day?.dispose();
        day = new DayProps(hold, { torso, handR, particles }, s.accent ?? OWN.top);
        holdFrom = t;
      }
      holdK = clamp(holdK + ((hold && day?.hold === hold && !held && mu < 0 && singK === 0 ? 1 : -1) * dt) / 0.3, 0, 1);
      const posing = !still && !held && (mu >= 0 || singK > 0 || holdK > 0 || splitU < SPLIT_SECONDS);
      if (posing) {
        Object.assign(pose, { yaw: tYaw, pitch: tPitch, roll: tRoll, squash, lift, earDroop, ant: antTarget, lx, ly, lz, rx, ry, rz, rRotZ });
        if (holdK > 0 && day) holdPose(day.hold, t - holdFrom, ease(holdK), pose, ex);
        if (singK > 0) singPose(t - singFrom, ease(singK), pose, ex);
        if (splitU < SPLIT_SECONDS) splitPose(splitU, pose);
        if (mu >= 0 && s.move) movePose(s.move, mu, pose, ex);
        if (run && mu >= 0) {
          const flip = !!run.act.crew && crew.side > 0;
          if (flip) mirror(pose, ex);
          run.act.pose(mu, pose, ex);
          if (flip) mirror(pose, ex);
        }
        ({ yaw: tYaw, pitch: tPitch, roll: tRoll, squash, lift, earDroop, ant: antTarget, lx, ly, lz, rx, ry, rz, rRotZ } = pose);
      }
      if (mu >= 0) keep(ex, rest);
      else if (now - restAt < STOP_SECONDS * 1000 && !held) fadeOut(ex, rest, 1 - ease((now - restAt) / 1000 / STOP_SECONDS));
      turnK = clamp(turnK + ((s.turned && mood === 'idle' && !held && !s.walk && mu < 0 && singK === 0 ? 1 : -1) * dt) / 0.6, 0, 1);
      ex.spin += ease(turnK) * Math.PI;
      /** Moves snap to their poses faster than moods ease into theirs. */
      const km = posing && (mu >= 0 || singK > 0) ? 1 - Math.pow(2e-7, dt) : k;

      /* ----- walking, being carried, floating down: layered on the calm pose, all eased ----- */
      walkK = lerp(walkK, s.walk ? 1 : 0, k);
      if (walkK > 0.004) {
        if (!still) walkPhase += dt * WALK.rate * (s.wade ? WADE : 1);
        const sw = Math.cos(walkPhase); // follows the left foot: 1 in front, -1 behind
        if (s.walk) {
          tYaw = s.walk * WALK.yaw;
          tPitch = 0.06;
        }
        tRoll += sw * 0.07 * walkK; // waddle
        lift += Math.abs(Math.sin(walkPhase)) * 0.05 * walkK;
        // The hands swing against the feet.
        lz = lerp(lz, 0.3 - sw * 0.34, walkK);
        rz = lerp(rz, 0.3 + sw * 0.34, walkK);
        ly = lerp(ly, -0.2, walkK);
        ry = lerp(ry, -0.2, walkK);
      } else walkPhase = 0;
      carryK = lerp(carryK, s.carried && !s.falling ? 1 : 0, k);
      fallK = lerp(fallK, s.falling ? 1 : 0, k);
      airK = lerp(airK, held ? 1 : 0, k);
      const sway = still ? 0 : 1;
      if (s.falling) {
        // Floating down under the propeller: arms out like wings, rocking from side to side.
        tYaw = Math.sin(t * 1.7) * 0.3 * sway;
        tPitch = -0.06;
        tRoll = Math.sin(t * 3.1) * 0.13 * sway;
        lx = -1.14;
        rx = 1.14;
        ly = 0.1 + Math.sin(t * 7) * 0.05 * sway;
        ry = 0.1 + Math.sin(t * 7 + 1.3) * 0.05 * sway;
        lz = rz = 0.12;
        earDroop = -0.25;
      } else if (s.carried) {
        // Hanging from the pointer: arms up, a slow swing that settles into a sway.
        tYaw = s.pointerX * 0.15 + Math.sin(t * 1.3) * 0.1 * sway;
        tPitch = -0.1;
        tRoll = (Math.sin(t * 2.3) * 0.09 + Math.sin(t * 3.7 + 1) * 0.04) * sway;
        lx = -0.98;
        rx = 0.98;
        ly = 0.42 + Math.sin(t * 2.3 + 0.6) * 0.04 * sway;
        ry = 0.42 - Math.sin(t * 2.3 + 0.6) * 0.04 * sway;
        lz = rz = 0.3;
        earDroop = -0.15;
        antTarget = Math.sin(t * 2.3 + 2) * 0.2 * sway;
      }
      squash += 0.06 * carryK + 0.03 * fallK; // hanging stretches him a little
      floatY = lerp(floatY, s.falling ? Math.sin(t * 2.5) * 0.05 * sway : 0, k);

      /* ----- integrate ----- */
      const wasAir = hop > 0.03;
      hop = lerp(hop, lift, Math.min(1, k * 2.2));
      if (wasAir && hop <= 0.03 && lift < 0.03) impulse(-1.1); // landing squash
      // Damped springs give the body and the antenna their wobble.
      jiggleV += (-jiggle * 170 - jiggleV * 9) * dt;
      jiggle += jiggleV * dt;
      antV += ((antTarget - yaw * 0.6 - antA) * 60 - antV * 5) * dt + (yaw - tYaw) * 0.6 * dt;
      antA += antV * dt;

      yaw = lerp(yaw, tYaw, km);
      pitch = lerp(pitch, tPitch, km);
      roll = lerp(roll, tRoll, km);
      const sy = 1 + squash + jiggle * 0.1 + Math.min(0.12, hop * 0.25);
      const sxz = 1 / Math.sqrt(sy);
      squish.scale.set(sxz, sy, sxz);
      buddy.position.y = hop + floatY + ex.y;
      buddy.position.x = ex.x;
      buddy.rotation.set(ex.tiltX, yaw + spin + ex.spin, ex.tiltZ, 'YXZ');
      torso.rotation.set(pitch, 0, roll);
      // The propeller holds the antenna straight.
      antenna.rotation.z = antA * (1 - fallK);
      antTilt = lerp(antTilt, mood === 'sad' || mood === 'sleepy' ? 0.5 : 0, k);
      antenna.rotation.x = antTilt;
      rotorTilt.visible = fallK > 0.02;
      if (rotorTilt.visible) {
        rotorTilt.scale.setScalar(fallK);
        rotorTilt.rotation.x = 0.42 - pitch; // tipped towards the viewer so the disc reads
        rotor.rotation.y = (rotor.rotation.y + dt * 30 * fallK * sway) % (Math.PI * 2);
        blurMat.color.copy(moodColor);
        blurMat.opacity = 0.3 * fallK * sway;
      }
      feet.forEach((foot, i) => {
        const side = i ? 1 : -1;
        const stepK = footStep(walkPhase + (i ? Math.PI : 0));
        const dangle = Math.sin(t * 2.6 + i * 2.4) * sway;
        foot.position.x = side * (FOOT.x - 0.07 * airK);
        foot.position.y = FOOT.y + stepK.lift * WALK.lift * (s.wade ? 2.1 : 1) * walkK - (0.15 + dangle * 0.02) * airK;
        foot.position.z = FOOT.z + stepK.z * WALK.stride * walkK + dangle * 0.09 * airK;
        // Toes up through the swing; toes down while he hangs.
        foot.rotation.x = -stepK.lift * 0.5 * walkK + (0.5 + dangle * 0.15) * airK + ex.feet[i].rx;
        foot.position.x += ex.feet[i].x;
        foot.position.y += ex.feet[i].y;
        foot.position.z += ex.feet[i].z;
      });
      bulb.scale.setScalar(1 + (mood === 'idle' || mood === 'sleepy' ? 0.1 : 0.32) * Math.abs(Math.sin(t * (mood === 'idle' ? 1.3 : mood === 'sleepy' ? 0.7 : 4.2))));
      ears.forEach((ear, i) => {
        const side = i ? 1 : -1;
        ear.rotation.z = lerp(ear.rotation.z, -side * (0.42 + earDroop * 0.9) - wind * 0.34, k);
        ear.rotation.x = lerp(ear.rotation.x, earDroop * 0.25, k);
      });
      handL.position.set(lerp(handL.position.x, lx, km), lerp(handL.position.y, ly, km), lerp(handL.position.z, lz, km));
      handR.position.set(lerp(handR.position.x, rx, km), lerp(handR.position.y, ry, km), lerp(handR.position.z, rz, km));
      handR.rotation.z = lerp(handR.rotation.z, rRotZ, k);
      lensK = lerp(lensK, working && kind === 'search' ? 1 : 0, k);
      lens.scale.setScalar(Math.max(0.001, lensK));
      lens.visible = lensK > 0.02;
      if (posing && ex.bench < 1) {
        // A move puts the laptop away at once, and brings it back as the move ends.
        const want = working ? ex.bench : 0;
        benchK = want < benchK ? want : benchK + (want - benchK) * km;
      } else benchK = lerp(benchK, working ? 1 : 0, k);
      bench.visible = benchK > 0.02;
      bench.scale.setScalar(benchK * 1.15);
      shadow.position.x = buddy.position.x;
      if (props || s.aura || s.sing || (mu >= 0 && !run)) {
        const accent = s.accent ?? OWN.top;
        const sweepTo = s.sweep ? { color: s.sweep.accent ?? OWN.top, accent: s.sweep.accent } : undefined;
        moveProps().update({ t, dt, move: s.move, mu, accent, sweep: sweepTo, aura: s.aura, sing: still ? 0 : ease(singK), level: s.level });
      }
      day?.update(t, t - holdFrom, ease(holdK));
      if (day && !hold && holdK === 0) {
        day.dispose();
        day = undefined;
      }
      // The hat covers the antenna; its propeller comes through when he floats down.
      antenna.visible = (!outfit && !worn?.closed) || rotorTilt.visible;
      worn?.update(t, antA, working);
      scarfK = clamp(scarfK + ((windy && !still ? 1 : windK > 0 ? 0 : -1) * dt) / 0.5, 0, 1);
      if (scarfK > 0) {
        // Walking against it is more wind, walking with it less.
        scarf ??= new WindScarf(scene, torso);
        scarf.update(dt, (wind - s.walk * walkK * 0.12) * WIND_SPEED, !!outfit, ease(scarfK));
      } else if (scarf) {
        scarf.dispose();
        scarf = undefined;
      }
      outfit?.update({ dt, wind: wind * Math.cos(buddy.rotation.y), t, move: s.move, mu: posing ? mu : -1, sway: antA, lift: hop, accent: s.accent ?? OWN.top, glow: moodColor, glowK: mood === 'idle' || mood === 'sleepy' ? 0 : 0.55 });
      const color = s.accent ?? OWN.top;
      crew.update(dt, color, run?.act.crew === 'with' && !!run && lent(run));
      if (mu >= 0) run?.frame(mu, dt, color);
      if (leaving && !leaving.leave(dt, color)) {
        leaving.dispose();
        leaving = undefined;
      }
      shadow.scale.x = 1 - hop * 0.5;
      shadow.scale.y = 0.5 * (1 - hop * 0.5);
      shadowMat.opacity = shadowOpacity * (1 - airK) * ex.shade; // no ground under him in the air

      /* ----- particles ----- */
      if (!still && t > emitAt) {
        if (mood === 'excited' && since < 2.2) {
          emitAt = t + 0.07;
          particles.emit('bit', { x: rand(-0.9, 0.9), y: 1.3, z: rand(0.2, 1), vx: rand(-1.6, 1.6), vy: rand(1.6, 3.2), ttl: 1.3, size: rand(0.14, 0.24), color: CONFETTI[(Math.random() * CONFETTI.length) | 0], gravity: 4.2, spin: rand(-8, 8) });
        } else if (mood === 'happy' && since < 1.3) {
          emitAt = t + 0.16;
          particles.emit('spark', { x: rand(-1.2, 1.2), y: rand(0.4, 1.5), vy: 0.5, ttl: 0.7, size: rand(0.16, 0.28), color: '#fff3a8', glow: true, spin: 3 });
        } else if (working && kind !== 'search' && (mu < 0 || mu > 1.2)) {
          emitAt = t + 0.42;
          particles.emit(kind === 'build' ? 'term' : 'code', { x: (Math.random() < 0.5 ? -1 : 1) * rand(0.95, 1.25), y: rand(-0.3, 0.1), z: 0.9, vx: rand(-0.1, 0.1), vy: rand(0.45, 0.7), ttl: 1.7, size: 0.44, grow: 1.15, color: kind === 'build' ? '#7df29a' : moodColor });
        } else if (mood === 'sleepy' && s.moodShown < ASLEEP_AFTER) {
          // A couple of z's as he nods off; then he sleeps without moving, and the loop stops.
          emitAt = t + 1.5;
          particles.emit('zed', { x: 0.62, y: 1.0, vx: 0.22, vy: 0.42, ttl: 2.4, size: 0.2, grow: 2, color: '#c9d0f2' });
        } else if (mood === 'thinking') {
          emitAt = t + 0.5;
          particles.emit('dot', { x: 0.55 + rand(-0.05, 0.05), y: 1.25, vx: 0.12, vy: 0.55, ttl: 1.4, size: 0.09, grow: 2.4, color: moodColor });
        } else if (mood === 'waiting') {
          emitAt = t + 2.2;
          particles.emit('ask', { x: 0.95, y: 1.25, vy: 0.22, ttl: 1.9, size: 0.42, color: '#ffd166' });
        } else if (mood === 'sad') {
          emitAt = t + 0.9;
          particles.emit('drop', { x: rand(-0.5, 0.5) > 0 ? 0.42 : -0.42, y: 0.1, z: 1.05, vy: -0.2, ttl: 0.9, size: 0.13, color: '#8fd3ff', gravity: 2.2 });
        }
      }

      /* ----- face: redraw only when something on it changes ----- */
      const blink = still ? 1 : blinkAt(t);
      const gazeX = ex.gx ?? clamp(lookX(s) - yaw * 0.5, -1, 1);
      const gazeY = ex.gy ?? lookY(s);
      // Wide eyes while he is carried, stars in them on the way down.
      const look: Mood = s.falling ? 'excited' : s.carried ? 'waiting' : (ex.face ?? (s.reaction === 'poke' ? 'happy' : s.reaction === 'fail' ? 'sad' : mood));
      const animated = look !== 'idle' && look !== 'listening' && look !== 'happy';
      const key2 = `${look}|${blink < 1 ? blink.toFixed(1) : 1}|${gazeX.toFixed(1)}|${gazeY.toFixed(1)}`;
      if (key2 !== faceKey || (animated && !still && t - faceAt > 0.05)) {
        faceKey = key2;
        faceAt = t;
        drawFace(faceCtx, faceCanvas.width, faceCanvas.height, { mood: look, t, gazeX, gazeY, energy: s.energy, blink });
        faceTexture.needsUpdate = true;
      }
    } else {
      /* ----- dots: one formation per mood, positions eased towards it ----- */
      const n = dotMeshes.length;
      const since2 = since;
      for (let i = 0; i < n; i++) {
        const u = i - (n - 1) / 2; // -2..2
        let x = u * 0.72;
        let y = 0.25;
        let z = 0;
        let sc = 1;
        let scY = 1;
        const tt = still ? 0 : t;
        switch (s.mood) {
          case 'idle':
            y += u * u * 0.06 - 0.12 + Math.sin(tt * 1.6 + i * 0.5) * 0.05; // a soft smile that breathes
            break;
          case 'listening':
            y += Math.sin(tt * 6 + i * 0.9) * 0.05 * (1 + s.energy);
            sc = 0.9;
            break;
          case 'thinking': {
            const a = tt * 3 + (i * Math.PI * 2) / n;
            x = Math.cos(a) * 0.95;
            y = 0.25 + Math.sin(a) * 0.95;
            sc = 0.8 + 0.25 * Math.sin(a - tt * 3 + 1.2);
            break;
          }
          case 'speaking':
            scY = 1 + (0.6 + 1.9 * s.energy) * Math.abs(Math.sin(tt * (7 + i * 1.3) + i * 1.7));
            sc = 0.85;
            break;
          case 'working': {
            // A little conveyor: dots travel along a rounded track.
            const a = tt * 4.5 - i * 0.55;
            x = Math.cos(a) * 1.25;
            y = 0.25 + Math.sin(a * 2) * 0.32;
            z = Math.sin(a) * 0.6;
            sc = 0.75 + 0.2 * Math.sin(a);
            break;
          }
          case 'waiting':
            y += Math.max(0, Math.sin(tt * 5 - i * 0.7)) * 0.42;
            break;
          case 'happy':
          case 'excited': {
            const burst = since2 < 0.5 ? 1 + Math.sin((since2 / 0.5) * Math.PI) * 0.9 : 1;
            x = clamp(x * burst, -1.75, 1.75);
            y += Math.abs(u) * Math.abs(u) * 0.11 * 1 - 0.2 + Math.abs(Math.sin(tt * 6 + i)) * (s.mood === 'excited' ? 0.34 : 0.16); // a grin that bounces
            sc = 1.05;
            break;
          }
          case 'sad':
            y += -0.45 + Math.abs(u) * Math.abs(u) * -0.1 + 0.2;
            y -= 0.25;
            sc = 0.82;
            break;
          case 'sleepy':
            sc = 0.7 + 0.18 * Math.sin(tt * 1.2 - i * 0.6);
            y -= 0.2;
            break;
        }
        const d = dotMeshes[i];
        d.position.set(lerp(d.position.x, x, k), lerp(d.position.y, y, k), lerp(d.position.z, z, k));
        d.scale.set(lerp(d.scale.x, sc, k), lerp(d.scale.y, sc * scY, k), lerp(d.scale.z, sc, k));
      }
      dots.rotation.y = lookX(s) * 0.35;
      dots.rotation.x = lookY(s) * 0.2;
      dotMat.emissiveIntensity = s.mood === 'sad' || s.mood === 'sleepy' ? 0.2 : 0.55;
      if (!still && s.mood === 'excited' && since < 2 && t > emitAt) {
        emitAt = t + 0.08;
        particles.emit('bit', { x: rand(-1.4, 1.4), y: 0.8, vx: rand(-1.4, 1.4), vy: rand(1.4, 3), ttl: 1.2, size: rand(0.14, 0.22), color: CONFETTI[(Math.random() * CONFETTI.length) | 0], gravity: 4.2, spin: rand(-8, 8) });
      }
    }

    particles.update(dt);
    // The canvas the host gives him: wider while copies stand beside him or a move reaches sideways.
    const on = (run ?? leaving)?.act, wide = (run ?? leaving)?.view, own = acting || scarf ? REACH_MOVE / 2 : 0.5;
    const cast = Math.max(crew.reach, on?.crew ? reachOf(on.id === 'highFive' ? 1 : (run ?? leaving)!.people) : 0);
    const toLeft = Math.max(wide?.[0] ?? own, crew.side < 0 ? cast : 0), toRight = Math.max(wide?.[1] ?? own, crew.side > 0 ? cast : 0);
    if (s.style !== 'buddy') shared.reach(1);
    else shared.reach(Math.round((toLeft + toRight) * 100) / 100, toLeft);
    const want = cast > 0 || Math.max(wide?.[1] ?? 0, on?.id === 'bar' ? 1 : 0) > 0.7 ? 1 : 0;
    if (Math.abs(long - want) > 0.001) {
      long = lerp(long, want, 1 - Math.pow(0.002, dt));
      if (Math.abs(long - want) <= 0.001) long = want;
      frameCamera(canvas.clientWidth || 160, canvas.clientHeight || 160);
    }
    if (on?.clip || crew.size > 0) {
      // What comes from behind the message box is cut at its edge: a rectangle for the GPU, nothing to compute.
      const h = canvas.clientHeight || 160, foot = Math.round(h * layout.footline);
      renderer.setScissorTest(false);
      renderer.clear();
      renderer.setScissor(0, h - foot, canvas.clientWidth || 160, foot);
      renderer.setScissorTest(true);
    } else renderer.setScissorTest(false);
    renderer.render(scene, camera);
    canvas.dataset.frames = String(++frames);
    // Between two rounds at the bar everyone holds still.
    if (restsAtBar(s, mu) && Math.abs(jiggle) < 0.002 && Math.abs(jiggleV) < 0.02 && particles.active === 0 && !s.reaction && !blowing) return shared.nextRound(now);
    // Asleep and settled: nothing moves until something wakes him, so stop drawing.
    return s.mood === 'sleepy' && windy !== 'blows' && windK === 0 && (scarfK === 0 || scarfK === 1) && !held && !acting && s.moodShown > ASLEEP_AFTER && particles.active === 0 && !s.reaction && walkK < 0.01 && airK < 0.01 && Math.abs(jiggle) < 0.002 && Math.abs(jiggleV) < 0.02;
  };
  const stopLoop = runLoop(canvas, s, step);

  return {
    renderer: 'webgl',
    setMood(mood) {
      if (!shared.setMood(mood)) return;
      spin = 0;
      emitAt = 0;
    },
    setWalk: shared.setWalk,
    setGaze: shared.setGaze,
    clearGaze: shared.clearGaze,
    setCovered: shared.setCovered,
    setCarried(on) {
      if (on) endMove();
      shared.setCarried(on);
    },
    setFalling(on, speed = 0) {
      if (on) endMove();
      if (shared.setFalling(on) && !s.reduced) impulse(-1.5 - speed / 170); // landing squash
    },
    setWork(kind) {
      s.work = kind;
      canvas.dataset.work = kind;
    },
    setStyle(style) {
      s.style = style;
      applyStyle();
      shared.nudge();
    },
    play(move, opts) {
      if (s.style !== 'buddy' || !shared.play(move, opts)) return;
      if (!actOf(move)) moveProps().restart();
    },
    stop(moves) {
      if (!s.move || (moves && !moves.includes(s.move))) return;
      restAt = performance.now();
      endMove();
    },
    probe() {
      const out: Record<number, [number, number, number, string]> = {};
      scene.traverseVisible((o) => {
        if (!(o as Mesh).isMesh) return;
        const m = o.matrixWorld.elements;
        if (Math.hypot(m[0], m[1], m[2]) > 0.06) out[o.id] = [m[12], m[13], m[14], (o as Mesh).geometry.type];
      });
      return out;
    },
    stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, geometries: renderer.info.memory.geometries, textures: renderer.info.memory.textures }),
    setTurned: shared.setTurned,
    setAura: shared.setAura,
    setCrew: shared.setCrew,
    setRoom(left, right) {
      crew.room = [left, right];
    },
    setSinging: shared.setSinging,
    setOutfit(next) {
      if (next === worn?.name) return;
      worn?.dispose();
      worn = next && new Outfit(next, rig());
      canvas.dataset.outfit = next ?? '';
      if (next && !s.reduced) impulse(1.6);
      shared.nudge();
    },
    setHold(next) {
      if (next === hold) return;
      hold = next;
      canvas.dataset.hold = next ?? '';
      s.wake();
    },
    setWind(next) {
      if (next === windy) return;
      windy = next;
      canvas.dataset.wind = next ?? '';
      s.wake();
    },
    setWinter(on) {
      if (on === !!outfit) return;
      props?.dispose();
      props = undefined;
      outfit?.dispose();
      outfit = on ? new WinterOutfit({ scene, buddy, torso, handL, handR, particles }) : undefined;
      canvas.dataset.winter = String(on);
      shared.nudge();
    },
    react(kind) {
      s.reaction = kind;
      s.reactionAt = performance.now();
      canvas.dataset.reaction = kind;
      s.wake();
      if (s.reduced) return;
      if (kind === 'poke') {
        impulse(2.4);
        for (let i = 0; i < 4; i++) particles.emit('heart', { x: rand(-0.7, 0.7), y: rand(0.7, 1.2), vx: rand(-0.3, 0.3), vy: rand(0.6, 1.1), ttl: 1.1, size: rand(0.2, 0.3), color: '#ff7d9c' });
      } else if (kind === 'success') {
        for (let i = 0; i < 5; i++) particles.emit('spark', { x: rand(-1, 1), y: rand(0.5, 1.4), vx: rand(-0.4, 0.4), vy: rand(0.4, 1), ttl: 0.7, size: rand(0.16, 0.26), color: '#b9ffcc', glow: true, spin: 4 });
      } else {
        impulse(-1.6);
        particles.emit('drop', { x: 0.8, y: 0.9, vy: -0.3, ttl: 0.8, size: 0.16, color: '#8fd3ff', gravity: 2 });
      }
    },
    pulse() {
      s.energy = Math.min(1, s.energy + 0.35);
      shared.nudge();
    },
    setAccent(color) {
      applyAccent(color, false);
    },
    dispose() {
      cleanup();
      run?.dispose();
      leaving?.dispose();
      crew.dispose();
      stopLoop();
      ro.disconnect();
      body.geometry.dispose();
      particles.dispose();
      props?.dispose();
      outfit?.dispose();
      worn?.dispose();
      scarf?.dispose();
      day?.dispose();
      for (const d of disposables) d.dispose();
      renderer.dispose();
    },
  };

  /** A move ends early (he is picked up); a colour sweep's new colour is put on at once. */
  function endMove(): void {
    cutShort = true;
    const sweep = shared.stopMove();
    if (sweep) applyAccent(sweep.accent, true);
  }

  /**
   * His colour. While a colour sweep is on its way to `color`, the host's own call with it waits
   * for the sweep to put it on halfway round (`fromSweep`).
   */
  function applyAccent(color: string | undefined, fromSweep: boolean): void {
    if (!fromSweep && s.move === 'colourSweep' && s.sweep && s.sweep.accent === color) return;
    if (color === s.accent) return;
    s.accent = color;
    shared.nudge();
    const c = tones(color);
    TOP.set(c.top);
    BOTTOM.set(c.bottom);
    // The body's gradient is baked into its vertex colours, so the surface is made again.
    body.geometry.dispose();
    body.geometry = bodyGeometry(c.belly);
    limb.color.copy(BOTTOM);
    skin.emissive.set(c.emissive);
    limb.emissive.set(c.emissive);
    stalkMat.color.set(c.stalk);
    sky.groundColor.set(c.ground);
    canvas.dataset.accent = color ?? '';
  }
}

/* ------------------------------------------------------------------ fallback */

/** The juice bar for the 2D fallback: `q` pixels are one unit of the scene, he stands at `cx`. */
function drawBar(g: CanvasRenderingContext2D, q: number, cx: number, foot: number, u: number, bar: Bar, says: string, look: (i: number) => { color: string }): void {
  const up = ease(u / 0.8) * (1 - ease((u - BAR.over - 2.6) / 0.7)), y = foot + 2.4 * q * (1 - up);
  const box = (color: string, x: number, top: number, w: number, tall: number) => {
    g.fillStyle = color;
    g.fillRect(cx + x * q, y - top * q, w * q, tall * q);
  };
  for (const side of [-1, 1]) {
    if (!(side < 0 ? bar.left : bar.right)) continue;
    g.fillStyle = look(side < 0 ? 0 : 1).color;
    g.beginPath();
    g.ellipse(cx + side * 2 * q, y - 0.95 * q, 0.6 * q, 0.55 * q, 0, 0, Math.PI * 2);
    g.fill();
    for (const e of [-1, 1]) {
      g.fillStyle = '#172033';
      g.beginPath();
      g.ellipse(cx + (side * 2 + e * 0.2) * q, y - 1.05 * q, 0.08 * q, 0.13 * q, 0, 0, Math.PI * 2);
      g.fill();
    }
  }
  const from = bar.left ? -2.75 : -1.25, to = bar.right ? 2.75 : 1.25;
  box('#8f5d3b', from + 0.15, 0.62, to - from - 0.3, 0.62);
  box('#cfa468', from, 0.72, to - from, 0.13);
  if (!bar.board) return;
  const x = ((bar.board < 0 ? bar.left : bar.right) ? 4 : 2.6) * bar.board;
  for (const leg of [-1, 0.86]) box('#8f5d3b', x + leg, 1.2, 0.13, 1.2);
  box('#8f5d3b', x - 1.36, 2.5, 2.72, 1.46);
  box('#1f2a2a', x - 1.24, 2.38, 2.48, 1.22);
  g.fillStyle = u > BAR.over ? '#6fe3a5' : '#fff';
  g.font = `800 ${0.62 * q}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(says, cx + x * q, y - 1.75 * q, 2.3 * q);
}

/** The outfit for the 2D fallback, drawn flat: scarf and hat. The body's middle is 0,0 and `r` its size. */
function drawWinter(g: CanvasRenderingContext2D, r: number, sway: number): void {
  g.save();
  g.lineCap = 'round';
  g.strokeStyle = '#d8303a';
  g.lineWidth = r * 0.2;
  g.beginPath();
  g.ellipse(0, r * 0.3, r * 0.96, r * 0.24, 0, 0.12 * Math.PI, 0.88 * Math.PI);
  g.stroke();
  g.beginPath();
  g.moveTo(r * 0.45, r * 0.52);
  g.lineTo(r * (0.5 + sway), r * 0.86);
  g.stroke();
  g.fillStyle = '#d8303a';
  g.beginPath();
  g.moveTo(-r * 0.56, -r * 0.8);
  g.quadraticCurveTo(-r * 0.25, -r * 1.55, r * (0.5 + sway), -r * 1.3);
  g.quadraticCurveTo(r * 0.45, -r * 1.05, r * 0.56, -r * 0.8);
  g.fill();
  g.strokeStyle = '#f7f4ee';
  g.beginPath();
  g.moveTo(-r * 0.54, -r * 0.8);
  g.quadraticCurveTo(0, -r * 0.92, r * 0.54, -r * 0.8);
  g.stroke();
  g.fillStyle = '#f7f4ee';
  g.beginPath();
  g.arc(r * (0.54 + sway), -r * 1.26, r * 0.15, 0, Math.PI * 2);
  g.fill();
  g.restore();
}

function mount2d(canvas: HTMLCanvasElement, options: Options): AvatarHandle {
  const g = canvas.getContext('2d');
  const shared = sharedState(canvas, options);
  const { s, cleanup } = shared;
  canvas.dataset.renderer = '2d';
  const face = document.createElement('canvas');
  face.width = 384;
  face.height = 256;
  const fg = face.getContext('2d');
  let last = 0;
  let t = 0;
  let walkK = 0;
  let carryK = 0;
  let fallK = 0;
  let land = 0;
  let frames = 0;
  // The moves, drawn simply: his pose from the same maths (where he is, tilt, squash, a turn as a
  // narrowing), plain helpers beside him, a glow on the floor for the aura, a mic while he sings. The
  // other props (graph, packet, shield, key, rings, stars, particles) are not drawn here.
  const pose: Pose = { yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0, lx: 0, ly: 0, lz: 0, rx: 0, ry: 0, rz: 0, rRotZ: 0 };
  const ex = freshExtra();
  /** Helpers beside him, one per running sub-agent: how far each is up. */
  const helpers = [0, 0, 0, 0];
  const looks = [0, 0, 0, 0];
  let auraK = 0;
  let singK = 0;
  let singFrom = 0;
  let movePrev = -1;
  let turnK = 0;
  const at = { x: 0, y: 0 };
  let winter = false;
  let worn: OutfitName | undefined;
  const ro = new ResizeObserver(() => shared.nudge());
  ro.observe(canvas);
  const step = (now: number): boolean => {
    if (!g || !fg) return true;
    const acting = !!s.move || s.sing || singK > 0 || s.aura > 0 || auraK > 0.01 || helpers.some((v) => v > 0.01);
    if (now - last < (moving(s) || acting || (turnK > 0 && turnK < 1) ? 30 : 50)) return false;
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (!s.reduced) t += dt;
    s.moodShown += dt;
    const k = 1 - Math.pow(0.0015, dt);
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = (canvas.width = (canvas.clientWidth || 160) * dpr);
    const h = (canvas.height = (canvas.clientHeight || 160) * dpr);
    s.energy = Math.max(0, s.energy - 0.08);
    const since = (now - s.moodSince) / 1000;
    const held = s.carried || s.falling;
    const mood: Mood = held ? 'idle' : s.mood;
    walkK = lerp(walkK, s.walk ? 1 : 0, k);
    carryK = lerp(carryK, s.carried && !s.falling ? 1 : 0, k);
    fallK = lerp(fallK, s.falling ? 1 : 0, k);
    land = lerp(land, 0, k);
    const r = Math.min(w, h) * 0.33;
    // The move's pose, from neutral.
    const mu = shared.moveTime(now);
    if (s.sing && singK === 0) singFrom = t;
    singK = clamp(singK + ((s.sing && !held ? 1 : -1) * dt) / 0.25, 0, 1);
    Object.assign(pose, { yaw: 0, pitch: 0, roll: 0, squash: 0, lift: 0, earDroop: 0, ant: 0 });
    resetExtra(ex);
    const splitU = (now - s.splitAt) / 1000;
    if (!s.reduced && !held) {
      if (singK > 0) singPose(t - singFrom, ease(singK), pose, ex);
      if (splitU < SPLIT_SECONDS) splitPose(splitU, pose);
      if (mu >= 0 && s.move) {
        movePose(s.move, mu, pose, ex);
        actOf(s.move)?.pose(mu, pose, ex);
      }
    }
    const playing = mu >= 0 && !s.reduced && !held ? s.move : undefined;
    turnK = clamp(turnK + ((s.turned && mood === 'idle' && !held && !s.walk && mu < 0 ? 1 : -1) * dt) / 0.6, 0, 1);
    ex.spin += ease(turnK) * Math.PI;
    // The colour sweep's new colour goes on halfway round, as in 3D.
    if (s.move === 'colourSweep' && s.sweep && movePrev < 0.25 && mu >= 0.25) {
      s.accent = s.sweep.accent;
      canvas.dataset.accent = s.accent ?? '';
    }
    movePrev = mu;
    auraK = lerp(auraK, s.aura / 2, k);
    const running = s.agents.filter((a) => a.state === 'running');
    running.slice(0, 4).forEach((a, i) => (looks[i] = a.look));
    for (let i = 0; i < helpers.length; i++) helpers[i] = clamp(helpers[i] + (i < running.length ? dt * 2.5 : -dt * 3), 0, 1);
    const out = helpers.reduce((n, v, i) => (v > 0.01 ? i + 1 : n), 0), own = acting ? REACH_MOVE / 2 : 0.5, toLeft = Math.max(own, reachOf(out));
    const [barLeft, barRight] = s.move === 'bar' ? barView(s.part.bar ?? { left: true, right: true, board: -1 }) : [0, 0];
    if (s.style !== 'buddy') shared.reach(1);
    else shared.reach(Math.round((Math.max(toLeft, barLeft) + Math.max(own, barRight)) * 100) / 100, Math.max(toLeft, barLeft));
    const hopping = (mood === 'happy' || mood === 'excited') && since < 1.6;
    // A bob while walking, a float on the way down.
    const bob = Math.abs(Math.sin(t * WALK.rate)) * r * 0.06 * walkK + Math.sin(t * 2.5) * r * 0.05 * fallK;
    const cy = h * 0.56 - (hopping ? Math.abs(Math.sin(since * 6.4)) * r * 0.3 : 0) + Math.sin(t * 2) * r * 0.02 - bob;
    const cx = (options.onReach ? (w * s.left) / s.reach : w / 2) + s.walk * r * 0.06 * walkK;
    g.clearRect(0, 0, w, h);
    canvas.dataset.frames = String(++frames);
    const rest = s.mood === 'sleepy' && !held && s.moodShown > ASLEEP_AFTER && walkK < 0.01 && carryK < 0.01 && fallK < 0.01 && land < 0.01;
    if (s.style === 'dots') {
      g.fillStyle = moodHex(s.mood, s.accent);
      for (let i = 0; i < 5; i++) {
        g.beginPath();
        g.arc(w / 2 + (i - 2) * r * 0.5, cy + Math.sin(t * 3 + i) * r * 0.12, r * 0.17, 0, Math.PI * 2);
        g.fill();
      }
      return rest;
    }
    const c = tones(s.accent);
    // The aura levels: a glow on the floor under him.
    if (auraK > 0.01) {
      const floor = g.createRadialGradient(cx, h * 0.9, 0, cx, h * 0.9, r * 1.8);
      floor.addColorStop(0, s.accent ?? OWN.top);
      floor.addColorStop(1, 'rgba(0,0,0,0)');
      g.globalAlpha = 0.45 * auraK;
      g.fillStyle = floor;
      g.beginPath();
      g.ellipse(cx, h * 0.9, r * 1.8, r * 0.45, 0, 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    // What is behind the message box is not drawn.
    const foot = Math.round(h * 0.89);
    const behind = actOf(s.move)?.clip || out > 0;
    if (behind) {
      g.save();
      g.beginPath();
      g.rect(0, 0, w, foot);
      g.clip();
    }
    // Helpers, one per running sub-agent, in their own colours.
    helpers.forEach((v, i) => {
      if (v <= 0.01) return;
      const q = r * 0.5, x = cx - (2.2 + i * 1.4) * (h / 4.126), y = foot - q * (0.95 - 2.2 * (1 - ease(v)));
      g.fillStyle = lookOf(looks[i]).color;
      g.beginPath();
      g.ellipse(x, y, q * 1.05, q * 0.95, 0, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#172033';
      for (const e of [-1, 1]) {
        g.beginPath();
        g.ellipse(x + e * q * 0.36, y - q * 0.15, q * 0.14, q * 0.22, 0, 0, Math.PI * 2);
        g.fill();
      }
    });
    g.save();
    // A tilt that sways while he is carried, a waddle while walking, a rock while floating.
    g.translate(cx + ex.x * r, cy - (pose.lift + ex.y) * r);
    g.rotate(Math.sin(t * 2.3) * 0.16 * carryK + Math.sin(t * WALK.rate) * 0.06 * walkK + Math.sin(t * 3.1) * 0.1 * fallK - pose.roll - ex.tiltZ);
    // A turn (a spin) shows as him narrowing and widening again; a squash as him getting shorter.
    g.scale(Math.max(0.15, Math.abs(Math.cos(ex.spin))), 1 + pose.squash);
    if (fallK > 0.02) {
      // The antenna and its dot, going round like a propeller.
      const top = -r * 0.95;
      g.strokeStyle = c.stalk;
      g.lineWidth = Math.max(1, r * 0.05);
      g.beginPath();
      g.moveTo(0, top);
      g.lineTo(0, top - r * 0.3 * fallK);
      g.stroke();
      g.fillStyle = moodHex(s.mood, s.accent);
      g.beginPath();
      g.arc(Math.cos(t * 30) * r * 0.34 * fallK, top - r * 0.3 * fallK + Math.sin(t * 30) * r * 0.07 * fallK, r * 0.1, 0, Math.PI * 2);
      g.fill();
    }
    const grad = g.createLinearGradient(0, -r, 0, r);
    grad.addColorStop(0, c.top);
    grad.addColorStop(1, c.bottom);
    g.fillStyle = grad;
    const stretch = 1 + 0.06 * carryK + 0.03 * fallK - land * 0.12;
    g.beginPath();
    g.ellipse(0, r * (1 - stretch) * 0.97, r * 1.08 * (1 + land * 0.08), r * (mood === 'sad' ? 0.9 : 0.97) * stretch, 0, 0, Math.PI * 2);
    g.fill();
    const look: Mood = s.falling ? 'excited' : s.carried ? 'waiting' : (ex.face ?? mood);
    drawFace(fg, face.width, face.height, { mood: look, t, gazeX: ex.gx ?? (s.walk || lookX(s)), gazeY: ex.gy ?? lookY(s), energy: s.energy, blink: s.reduced ? 1 : blinkAt(t) });
    // With his back to you there is no face.
    if (turnK < 0.5) g.drawImage(face, -r * 0.98 + (s.walk * 2 * walkK + lookX(s) * (1 - walkK)) * r * 0.06, -r * 0.72, r * 1.96, r * 1.3);
    if (winter) drawWinter(g, r, Math.sin(t * 1.7) * 0.05);
    if (worn) drawOutfit(g, worn, r);
    if (playing === 'juggle') {
      const k = jugglingK(mu);
      BALLS.forEach((color, i) => {
        juggledBall(mu, i, at);
        g.fillStyle = color;
        g.beginPath();
        g.arc(at.x * r, -at.y * r * 0.85, r * 0.13 * k, 0, Math.PI * 2);
        g.fill();
      });
    }
    if (playing === 'cry') {
      g.globalAlpha = cloudAt(mu);
      g.fillStyle = '#8d99ad';
      for (const [x, y, , q] of PUFFS) {
        g.beginPath();
        g.arc(x * r, (-CLOUD_Y * 0.75 - y) * r, q * r, 0, Math.PI * 2);
        g.fill();
      }
      g.fillStyle = '#8fc6f4';
      for (let i = 0; mu > 0.9 && i < 5; i++) {
        const k = (mu * 1.5 + i * 0.37) % 1;
        g.beginPath();
        g.ellipse((i - 2) * 0.22 * r, (-1.15 + k * k * 0.9) * r, r * 0.03, r * 0.07, 0, 0, Math.PI * 2);
        g.fill();
      }
      g.globalAlpha = 1;
    }
    if (singK > 0.01) {
      // The mic at his mouth, its head glowing with the voice.
      g.globalAlpha = ease(singK);
      g.fillStyle = '#23262e';
      g.fillRect(r * 0.32, r * 0.1, r * 0.1, r * 0.4);
      g.fillStyle = s.accent ?? OWN.top;
      g.beginPath();
      g.arc(r * 0.37, r * 0.05, r * (0.14 + 0.08 * s.level), 0, Math.PI * 2);
      g.fill();
      g.globalAlpha = 1;
    }
    g.restore();
    if (s.move === 'bar') drawBar(g, h / 4.126, cx, foot, mu, s.part.bar ?? { left: true, right: true, board: -1 }, mu > BAR.over ? 'Back!' : (s.part.note?.() ?? ''), lookOf);
    if (behind) g.restore();
    if (restsAtBar(s, mu) && land < 0.01) return shared.nextRound(now);
    return rest && !acting;
  };
  const stopLoop = runLoop(canvas, s, step);
  return {
    renderer: '2d',
    setMood(mood) {
      shared.setMood(mood);
    },
    setWalk: shared.setWalk,
    setGaze: shared.setGaze,
    clearGaze: shared.clearGaze,
    setCovered: shared.setCovered,
    setCarried(on) {
      if (on) endMove();
      shared.setCarried(on);
    },
    setFalling(on) {
      if (on) endMove();
      if (shared.setFalling(on) && !s.reduced) land = 1; // landing squash
    },
    setWork(kind) {
      s.work = kind;
      canvas.dataset.work = kind;
    },
    setStyle(style) {
      s.style = style;
      canvas.dataset.style = style;
      shared.nudge();
    },
    react(kind) {
      canvas.dataset.reaction = kind;
      shared.nudge();
    },
    pulse() {
      s.energy = Math.min(1, s.energy + 0.35);
      shared.nudge();
    },
    setAccent(color) {
      // A colour sweep on its way to this colour puts it on itself, halfway round.
      if (s.move === 'colourSweep' && s.sweep && s.sweep.accent === color) return;
      s.accent = color;
      canvas.dataset.accent = color ?? '';
      shared.nudge();
    },
    play(move, opts) {
      if (s.style === 'buddy') shared.play(move, opts);
    },
    stop(moves) {
      if (s.move && (!moves || moves.includes(s.move))) endMove();
    },
    setTurned: shared.setTurned,
    setAura: shared.setAura,
    setCrew: shared.setCrew,
    setSinging: shared.setSinging,
    setOutfit(next) {
      if (next === worn) return;
      worn = next;
      canvas.dataset.outfit = next ?? '';
      shared.nudge();
    },
    setWinter(on) {
      if (on === winter) return;
      winter = on;
      canvas.dataset.winter = String(on);
      shared.nudge();
    },
    dispose() {
      cleanup();
      stopLoop();
      ro.disconnect();
    },
  };

  /** A move ends early (he is picked up); a colour sweep's new colour is put on at once. */
  function endMove(): void {
    const sweep = shared.stopMove();
    if (!sweep) return;
    s.accent = sweep.accent;
    canvas.dataset.accent = s.accent ?? '';
  }
}

declare global {
  interface Window {
    OkiAvatar?: {
      mount: typeof mount;
      /** Geometry of the character inside a square canvas, as fractions of the canvas size, so the host can stand him on a line: where the feet touch (from the top), and how wide the body is. */
      layout: { footline: number; bodyWidth: number };
      /** How far he should travel per second while walking so the feet do not slide, in body widths per second. */
      walkSpeed: number;
      /** For the gallery and the tests. */
      acts: typeof ACTS;
    };
  }
}
window.OkiAvatar = { mount, layout, walkSpeed, acts: ACTS };
