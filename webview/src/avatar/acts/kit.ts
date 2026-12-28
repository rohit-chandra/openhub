/**
 * What the new animations are made of: small shapes in code, each made when an animation starts
 * and given back when it ends. No picture or model files, and nothing runs between animations.
 */
import { BoxGeometry, BufferAttribute, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry, ExtrudeGeometry, Group, Mesh, MeshBasicMaterial, MeshStandardMaterial, PlaneGeometry, Shape, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, TorusGeometry, Vector3 } from 'three';
import type { Material, Object3D, Scene } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { blobGeometry } from '../blob';
import { drawFace } from '../face';
import type { Mood } from '../face';
import { clamp, ease, easeOutBack, env, mix } from '../moves';
import { Particles } from '../particles';
import type { EmitOptions, ParticleKind, TextureBank } from '../particles';
import type { Bar } from '../../../../src/shared/juiceBar';

export { clamp, ease, easeOutBack, env, mix, Group, Mesh, Vector3, Color };
export type { Object3D };

export interface Rig {
  scene: Scene;
  buddy: Group;
  torso: Group;
  squish: Group;
  handL: Group;
  handR: Group;
  antenna: Group;
  bulb: Object3D;
  bench: Group;
  particles: TextureBank;
  impulse(v: number): void;
  /** A light theme: what is white on a dark one needs a colour there. */
  light: boolean;
}
/** Who takes part in an animation with helpers, and which side of him they stand on. */
export interface Cast {
  /** The helpers at work now; without them the animation brings its own. */
  crew?: Mini[];
  /** Looks of the helpers it brings, the nearest first. */
  looks?: readonly number[];
  /** Whom it is for (a place in `crew`, or in `looks`). */
  target?: number;
  /** Another session's colour, for letters. */
  color?: string;
  /** What stands at the juice bar, and what its board says now. */
  bar?: Bar;
  note?: () => string;
  side: Side;
}
/** -1: to his left on screen, 1: to his right. */
export type Side = -1 | 1;

export const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
/** Up and back down between a and b. */
export const arc = (u: number, a: number, b: number): number => Math.sin(clamp((u - a) / (b - a), 0, 1) * Math.PI);
export const at = (u: number, a: number, b: number): boolean => u >= a && u < b;
/** 0..1 between a and b, eased. */
export const go = (u: number, a: number, b: number): number => ease((u - a) / (b - a));
/** Faster and faster, as things fall. */
export const drop = (u: number, a: number, b: number): number => clamp((u - a) / (b - a), 0, 1) ** 2;
/** Pops up with a small overshoot. */
export const pop = (u: number, a: number, len = 0.3): number => (u <= a ? 0 : easeOutBack((u - a) / len));
/** Up from behind the message box: quick, soft at the end, never past its place. */
export const rise = (u: number, a: number, len = 0.55): number => 1 - (1 - clamp((u - a) / len, 0, 1)) ** 3;
/** A ball that comes to rest: lower and lower bounces after `a`. */
export const settle = (u: number, a: number, h = 1): number => (u <= a ? 0 : h * Math.exp(-(u - a) * 5) * Math.abs(Math.cos((u - a) * 9)));

const ON_LIGHT: Record<string, string> = { '#ffffff': '#a9bde6', '#dfe6f2': '#8c9cba', '#eef1f7': '#c3cfe6', '#f4f1ea': '#e4dccb', '#b9ffcc': '#4fc07c', '#ffe066': '#e0a800', '#c9d0f2': '#7f8bc0', '#c9d0e0': '#a3adc2', '#dbe6f5': '#93abd0', '#eef4fb': '#b3c6e2', '#fff3a8': '#e0a800', '#cfd6e2': '#94a0b8' };
export const GROUND = -1.02;
export const PAPER = '#f4f1ea', GREY = '#8d95a3', DARK = '#20242c', STEEL = '#b4bcc9', GREEN = '#4fd18b', RED = '#f0616d', YELLOW = '#ffd166', BLUE = '#5db4ff', WOOD = '#c79a63', LEAF = '#58b368';

export class Kit {
  accent = '#D97757';
  u = 0;
  private prev = -1;
  private readonly made: { dispose(): void }[] = [];
  private readonly put: Object3D[] = [];
  private readonly mats = new Map<string, Material>();
  private readonly timers = new Map<string, number>();
  private readonly undo: (() => void)[] = [];
  private fx?: Particles;

  constructor(
    readonly rig: Rig,
    readonly cast: Cast = { side: -1 },
  ) {}
  /** White things take a colour on a light theme. */
  tone(color: string): string {
    return this.rig.light ? (ON_LIGHT[color] ?? color) : color;
  }

  /* ---- time */
  /** True in the one frame that passes `at`. */
  crossed(t: number): boolean {
    return this.prev < t && this.u >= t;
  }
  due(key: string, every: number): boolean {
    if ((this.timers.get(key) ?? -1) > this.u) return false;
    this.timers.set(key, this.u + every);
    return true;
  }
  tick(u: number, accent: string): void {
    this.prev = this.u === 0 && u > 0 && this.prev < 0 ? -1 : this.u;
    this.u = u;
    this.accent = accent;
  }
  after(dt: number): void {
    this.fx?.update(dt);
  }
  private shown = 1;
  /** Everything it added is this large (1: as made): how an animation that starts or ends midway comes and goes. */
  size(k: number): void {
    k = Math.max(0.001, k);
    if (k === this.shown) return;
    for (const o of this.put) o.scale.multiplyScalar(k / this.shown);
    this.shown = k;
  }
  /** Before a frame sets the sizes itself. */
  unsize(): void {
    this.size(1);
  }

  /* ---- materials: one per colour, shared */
  keep<T extends { dispose(): void }>(x: T): T {
    this.made.push(x);
    return x;
  }
  /** Lit, like his body. */
  std(color: string, rough = 0.6): MeshStandardMaterial {
    color = this.tone(color);
    const key = `s${color}${rough}`;
    let m = this.mats.get(key) as MeshStandardMaterial | undefined;
    if (!m) this.mats.set(key, (m = this.keep(new MeshStandardMaterial({ color, roughness: rough, emissive: new Color(color), emissiveIntensity: 0.16 }))));
    return m;
  }
  /** Flat light. A see-through one is not shared: its opacity is its own. */
  flat(color: string, opacity = 1): MeshBasicMaterial {
    if (opacity < 1) return this.keep(new MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false }));
    const key = `f${color}`;
    let m = this.mats.get(key) as MeshBasicMaterial | undefined;
    if (!m) this.mats.set(key, (m = this.keep(new MeshBasicMaterial({ color }))));
    return m;
  }

  /* ---- shapes */
  mesh(geo: BufferGeometry, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    const m = new Mesh(this.keep(geo), mat);
    m.position.set(x, y, z);
    parent?.add(m);
    return m;
  }
  ball(r: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    return this.mesh(new SphereGeometry(r, 18, 14), mat, x, y, z, parent);
  }
  box(w: number, h: number, d: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    return this.mesh(new BoxGeometry(w, h, d), mat, x, y, z, parent);
  }
  /** A box with round corners. */
  slab(w: number, h: number, d: number, r: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    return this.mesh(slabGeometry(w, h, d, r), mat, x, y, z, parent);
  }
  rod(r0: number, r1: number, h: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    return this.mesh(new CylinderGeometry(r0, r1, h, 16), mat, x, y, z, parent);
  }
  ring(r: number, tube: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D, arcLen = Math.PI * 2): Mesh {
    return this.mesh(new TorusGeometry(r, tube, 10, 48, arcLen), mat, x, y, z, parent);
  }
  disc(r: number, mat: Material, x = 0, y = 0, z = 0, parent?: Object3D): Mesh {
    return this.mesh(new CircleGeometry(r, 36), mat, x, y, z, parent);
  }
  sprite(kind: ParticleKind, color: string, size: number, parent: Object3D, x = 0, y = 0, z = 0): Sprite {
    const s = new Sprite(this.keep(new SpriteMaterial({ map: this.rig.particles.get(kind), color, transparent: true, depthWrite: false })));
    s.scale.set(size, size, 1);
    s.position.set(x, y, z);
    parent.add(s);
    return s;
  }
  /** A small picture that is drawn again only when it changes (`redraw`). */
  picture(w: number, h: number, pw: number, ph: number, parent?: Object3D): { mesh: Mesh; redraw(draw: (g: CanvasRenderingContext2D) => void): void } {
    const c = document.createElement('canvas');
    c.width = pw;
    c.height = ph;
    const g = c.getContext('2d')!, map = this.keep(new CanvasTexture(c));
    map.colorSpace = SRGBColorSpace;
    const mesh = this.mesh(new PlaneGeometry(w, h), this.keep(new MeshBasicMaterial({ map, transparent: true, depthWrite: false })), 0, 0, 0, parent);
    return {
      mesh,
      redraw: (draw) => {
        g.clearRect(0, 0, pw, ph);
        draw(g);
        map.needsUpdate = true;
      },
    };
  }
  /** A group in a helper's hands, gone with this animation. */
  held(m: Mini): Group {
    return this.group(m.hold);
  }
  /** A group in the scene, or on a part of him. */
  group(parent: Object3D = this.rig.scene): Group {
    const g = new Group();
    g.userData.prop = true;
    parent.add(g);
    this.put.push(g);
    return g;
  }
  /** Something of his that an animation changes and that is put back at its end. */
  restore(f: () => void): void {
    this.undo.push(f);
  }
  /** Where a hand is, in the scene. */
  hand(right: boolean, out: Vector3): Vector3 {
    return (right === this.cast.side < 0 ? this.rig.handR : this.rig.handL).getWorldPosition(out);
  }

  /* ---- particles */
  emit(kind: ParticleKind, o: EmitOptions): void {
    (this.fx ??= new Particles(this.rig.scene, 40, this.rig.particles, false)).emit(kind, this.rig.light && typeof o.color === 'string' ? { ...o, color: this.tone(o.color) } : o);
  }
  burst(kind: ParticleKind, x: number, y: number, z: number, n: number, color: string, speed = 1.2, size = 0.2): void {
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + rand(-0.2, 0.2);
      this.emit(kind, { x, y, z, vx: Math.cos(a) * speed * rand(0.7, 1.1), vy: Math.sin(a) * speed * rand(0.7, 1.1), ttl: 0.65, size: size * rand(0.7, 1.1), color, spin: 5 });
    }
  }
  puff(x: number, y: number, z: number, n = 6, color = '#c9d0e0'): void {
    for (let i = 0; i < n; i++) {
      const s = i % 2 ? 1 : -1;
      this.emit('dot', { x: x + s * rand(0.1, 0.4), y: y + rand(0, 0.12), z, vx: s * rand(0.4, 1.1), vy: rand(0.15, 0.5), ttl: 0.6, size: rand(0.1, 0.18), grow: 1.8, color });
    }
  }

  dispose(): void {
    for (const f of this.undo) f();
    this.fx?.dispose();
    for (const o of this.put) o.removeFromParent();
    for (const d of this.made) d.dispose();
  }
}

export function slabGeometry(w: number, h: number, d: number, r: number): BufferGeometry {
  const s = new Shape(), x = w / 2, y = h / 2;
  r = Math.min(r, x, y);
  s.moveTo(-x + r, -y);
  s.lineTo(x - r, -y);
  s.quadraticCurveTo(x, -y, x, -y + r);
  s.lineTo(x, y - r);
  s.quadraticCurveTo(x, y, x - r, y);
  s.lineTo(-x + r, y);
  s.quadraticCurveTo(-x, y, -x, y - r);
  s.lineTo(-x, -y + r);
  s.quadraticCurveTo(-x, -y, -x + r, -y);
  const g = new ExtrudeGeometry(s, { depth: d, bevelEnabled: false, curveSegments: 5 });
  g.translate(0, 0, -d / 2);
  return g;
}

/* -------------------------------------------------------------------------- paper */

/** A sheet with lines on it, one mesh. */
export function sheet(k: Kit, parent: Object3D, w = 0.62, h = 0.78): Group {
  const g = new Group();
  parent.add(g);
  k.slab(w, h, 0.02, 0.05, k.std(PAPER), 0, 0, 0, g);
  const bars = [0.3, 0.14, -0.02, -0.18].map((y, i) => new BoxGeometry(w * [0.42, 0.68, 0.68, 0.5][i], h * 0.055, 0.012).translate(w * [-0.13, 0, 0, -0.09][i], h * y, 0.016));
  k.mesh(mergeGeometries(bars)!, k.flat('#a7adb8'), 0, 0, 0, g);
  for (const b of bars) b.dispose();
  return g;
}

/** A folded paper plane, nose along +x. Both sides are drawn, so any turn shows it. */
export function planeGeometry(): BufferGeometry {
  const n = [0.55, 0, 0], l = [-0.4, 0.07, 0.36], r = [-0.4, 0.07, -0.36], c = [-0.4, 0.0, 0], f = [-0.36, -0.2, 0];
  const tris = [n, c, l, n, r, c, n, f, c];
  const all = [...tris];
  for (let i = 0; i < tris.length; i += 3) all.push(tris[i], tris[i + 2], tris[i + 1]);
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(all.flat()), 3));
  g.computeVertexNormals();
  return g;
}

export class PaperPlane {
  readonly g = new Group();
  private readonly tip = new Group();
  private readonly a = new Vector3();
  private readonly b = new Vector3();
  constructor(
    private readonly k: Kit,
    parent: Object3D,
    size = 1,
  ) {
    const m = k.mesh(planeGeometry(), k.std('#ffffff', 0.8), 0, 0, 0, this.tip);
    m.scale.setScalar(size);
    this.tip.rotation.x = 0.75;
    this.g.add(this.tip);
    this.g.visible = false;
    parent.add(this.g);
  }
  /** One smooth curve: up out of the hand, a long glide with a small dip, down to who it is for. */
  private along(from: Vector3, to: Vector3, high: number, s: number, out: Vector3): void {
    const e = s < 0 ? 0 : s > 1 ? 1 : s;
    out.set(mix(from.x, to.x, e), mix(from.y, to.y, e) + high * 4 * e * (1 - e) * (1 - 0.35 * e) + 0.09 * Math.sin(e * Math.PI * 3) * Math.sin(e * Math.PI), mix(from.z, to.z, e) + 0.5 * Math.sin(e * Math.PI));
  }
  fly(from: Vector3, to: Vector3, high: number, s: number, trail = true): void {
    this.along(from, to, high, s, this.a);
    this.along(from, to, high, Math.min(1, s + 0.03), this.b);
    if (s > 0.97) {
      this.along(from, to, high, s - 0.03, this.b);
      this.b.set(2 * this.a.x - this.b.x, 2 * this.a.y - this.b.y, 0);
    }
    this.g.position.copy(this.a);
    this.point(this.b.x - this.a.x, this.b.y - this.a.y, Math.sin(s * Math.PI * 2) * 0.35);
    if (trail && this.k.due('trail', 0.045)) this.k.emit('dot', { x: this.a.x, y: this.a.y, z: this.a.z - 0.1, ttl: 0.7, size: 0.055, grow: 0.4, color: '#dfe6f2' });
  }
  point(dx: number, dy: number, roll = 0): void {
    const left = dx < 0;
    this.g.scale.x = Math.abs(this.g.scale.y) * (left ? -1 : 1);
    this.g.rotation.z = Math.atan2(dy, Math.abs(dx)) * (left ? -1 : 1);
    this.tip.rotation.x = 0.75 + roll;
  }
  size(s: number): void {
    this.g.visible = s > 0.01;
    this.g.scale.set(Math.sign(this.g.scale.x) * s, s, s);
  }
}

/* ------------------------------------------------------------------------ helpers */

const tint = (g: BufferGeometry, color: string): BufferGeometry => {
  const c = new Color(color), n = g.getAttribute('position').count, a = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(a, i * 3);
  g.setAttribute('color', new BufferAttribute(a, 3));
  if (!g.index) g.setIndex([...Array(n).keys()]);
  return g;
};
/** The sub-agents' looks, one for each picture of the agents card (`webview/src/agents/0.webp` to `8.webp`). */
export const LOOKS = [
  { color: '#4c9ff5', hat: 'cap' },
  { color: '#a37bf2', hat: 'phones' },
  { color: '#3fbf7a', hat: 'glasses' },
  { color: '#ef6b9d', hat: 'beret' },
  { color: '#f0b33f', hat: 'hard' },
  { color: '#35c9cf', hat: 'none' },
  { color: '#9ccb3b', hat: 'glasses' },
  { color: '#6a6df0', hat: 'navy' },
  { color: '#f2625c', hat: 'mint' },
] as const;
export type Hat = (typeof LOOKS)[number]['hat'];
export const lookOf = (i: number): (typeof LOOKS)[number] => LOOKS[((Math.floor(i) % LOOKS.length) + LOOKS.length) % LOOKS.length];

function hatParts(hat: Hat): BufferGeometry[] {
  if (hat === 'cap') return [tint(new SphereGeometry(0.74, 16, 8, 0, Math.PI * 2, 0, 1.25).scale(1, 0.62, 1).translate(0, 0.52, 0), '#23477f'), tint(new CylinderGeometry(0.42, 0.42, 0.06, 16).scale(1, 1, 0.9).translate(0.28, 0.66, 0.72), '#1b3763')];
  if (hat === 'glasses') return [-1, 1].map((s) => tint(new TorusGeometry(0.27, 0.035, 8, 22).rotateY(s * 0.32).translate(s * 0.32, 0.26, 1.02), '#33261f'));
  if (hat === 'phones' || hat === 'mint') return [tint(new TorusGeometry(0.98, 0.07, 8, 24, Math.PI).translate(0, 0.16, 0), '#2b2536'), ...[-1, 1].map((s) => tint(new SphereGeometry(0.24, 12, 10).scale(0.6, 1.1, 1).translate(s * 1.04, 0.12, 0.06), hat === 'mint' ? '#4fe08a' : '#ffc24b'))];
  if (hat === 'beret' || hat === 'navy') return [tint(new SphereGeometry(0.6, 16, 10).scale(1.15, 0.36, 1).rotateZ(-0.2).translate(0.12, 0.92, 0.05), hat === 'navy' ? '#1f2370' : '#7d1f43')];
  if (hat === 'hard') return [tint(new SphereGeometry(0.72, 16, 8, 0, Math.PI * 2, 0, 1.3).scale(1, 0.72, 1).translate(0, 0.5, 0), '#ff7a2e'), tint(new CylinderGeometry(0.84, 0.84, 0.06, 20).translate(0, 0.66, 0.08), '#e9651c')];
  return [];
}

/** What a helper does in a frame. */
export interface MiniPose {
  /** 0 down behind the message box, 1 up. */
  up?: number;
  hop?: number;
  squash?: number;
  roll?: number;
  yaw?: number;
  face?: Mood;
  gx?: number;
  gy?: number;
  /** 0..1: hands on the laptop, typing. */
  type?: number;
  /** 0..1: arms up. */
  arms?: number;
  /** Hands in front, holding something. */
  holds?: number;
  /** 0..1: waves with its right hand. */
  wave?: number;
  /** The laptop, 0 none. */
  lap?: number;
  mark?: 'work' | 'ok' | 'fail';
  t?: number;
}

const MINI = 0.52;
/**
 * A sub-agent as a small Agent Smith. Body, ears, feet and hat are one mesh, so each helper is
 * six draws; its face is a small picture that is drawn again only when it changes.
 */
export class Mini {
  readonly g = new Group();
  private readonly squish = new Group();
  private readonly turn = new Group();
  private readonly hl: Mesh;
  private readonly hr: Mesh;
  private readonly lap = new Group();
  private readonly mark: Mesh;
  private readonly ok: Sprite;
  private readonly no: Sprite;
  private readonly face;
  private key = '';
  readonly hold = new Group();
  constructor(
    private readonly k: Kit,
    parent: Object3D,
    readonly color: string,
    hat: Hat,
    readonly x: number,
    readonly z = 0.1,
    private readonly size = MINI,
  ) {
    const hsl = { h: 0, s: 0, l: 0 };
    new Color(color).getHSL(hsl);
    const shade = (d: number) => new Color().setHSL(hsl.h, hsl.s, clamp(hsl.l + d, 0, 1));
    const top = shade(0.08), low = shade(-0.09), limb = `#${low.getHexString()}`;
    const parts = [
      blobGeometry(Math.PI, Math.PI * 2, 0, Math.PI, 26, 16, 1, { top, bottom: low, belly: new Color().setHSL(hsl.h, hsl.s * 0.5, 0.96) }).translate(0, 1, 0),
      ...[-1, 1].map((s) => tint(new SphereGeometry(0.27, 12, 9).scale(0.82, 1.2, 0.6).translate(0, 0.2, 0).rotateZ(-s * 0.42).translate(s * 0.5, 1.78, -0.02), limb)),
      ...[-1, 1].map((s) => tint(new SphereGeometry(0.27, 12, 8).scale(1.05, 0.5, 1.35).translate(s * 0.44, 0.06, 0.3), limb)),
      tint(new CylinderGeometry(0.03, 0.035, 0.5, 6).translate(0, 2.18, 0), limb),
      tint(new SphereGeometry(0.12, 10, 8).translate(0, 2.46, 0), `#${top.getHexString()}`),
      ...hatParts(hat).map((h) => h.translate(0, 1, 0)),
    ];
    const skin = k.keep(new MeshStandardMaterial({ vertexColors: true, roughness: 0.62, emissive: new Color(color).multiplyScalar(0.3), emissiveIntensity: 0.4 }));
    k.mesh(mergeGeometries(parts)!, skin, 0, 0, 0, this.turn);
    for (const p of parts) p.dispose();
    this.face = k.picture(1, 1, 192, 128);
    this.face.mesh.geometry = k.keep(blobGeometry(-1.02, 2.04, 1.22, 1.36, 14, 10, 1.014));
    this.face.mesh.position.y = 1;
    this.turn.add(this.face.mesh);
    const lm = k.std(limb);
    this.hl = k.ball(0.19, lm, 0, 0, 0, this.turn);
    this.hr = k.ball(0.19, lm, 0, 0, 0, this.turn);
    // A laptop like his, lid to the viewer.
    const shell = [new BoxGeometry(0.96, 0.05, 0.56).translate(0, 0.025, 0), new BoxGeometry(0.96, 0.56, 0.035).translate(0, 0.28, 0).rotateX(0.62).translate(0, 0.05, 0.28)];
    k.mesh(mergeGeometries(shell)!, k.std('#b4bcc9', 0.4), 0, 0, 0, this.lap);
    for (const p of shell) p.dispose();
    const lid = new Group();
    lid.position.set(0, 0.05, 0.28);
    lid.rotation.x = 0.62;
    this.mark = k.disc(0.08, k.flat(color), 0, 0.29, 0.021, lid);
    this.ok = k.sprite('check', '#2fbf71', 0.42, lid, 0, 0.29, 0.05);
    this.no = k.sprite('cross', '#e5404e', 0.36, lid, 0, 0.29, 0.05);
    for (const s of [this.ok, this.no]) {
      s.material.depthTest = false;
      s.renderOrder = 3;
    }
    this.lap.add(lid);
    this.lap.position.set(0, 0.01, 1.2);
    this.turn.add(this.lap, this.hold);
    this.hold.position.set(0, 0.85, 1.3);
    this.squish.add(this.turn);
    this.g.add(this.squish);
    this.g.position.set(x, GROUND, z);
    this.g.scale.setScalar(size);
    this.g.visible = false;
    parent.add(this.g);
  }
  pose(p: MiniPose): void {
    const up = p.up ?? 1, t = p.t ?? this.k.u;
    this.g.visible = up > 0.01;
    if (!this.g.visible) return;
    this.g.position.y = GROUND - (1 - up) * 2.7 * this.size + (p.hop ?? 0);
    const sy = 1 + (p.squash ?? 0) + Math.sin(t * 2.2 + this.x) * 0.015;
    this.squish.scale.set(1 / Math.sqrt(sy), sy, 1 / Math.sqrt(sy));
    this.turn.rotation.set(0, p.yaw ?? 0, p.roll ?? 0);
    const type = p.type ?? 0, arms = p.arms ?? 0, holds = p.holds ?? 0, wave = p.wave ?? 0;
    const tap = (o: number) => Math.max(0, Math.sin(t * 15 + o + this.x * 3)) * 0.08 * type;
    const place = (m: Mesh, s: number, w: number): void => {
      let x = 1.02 * s, y = 0.72, z = 0.22;
      x = mix(x, 0.4 * s, type);
      y = mix(y, 0.27, type) + tap(s);
      z = mix(z, 1.1, type);
      x = mix(x, 0.34 * s, holds);
      y = mix(y, 0.72, holds);
      z = mix(z, 1.12, holds);
      x = mix(x, 1.0 * s, arms);
      y = mix(y, 1.62, arms);
      z = mix(z, 0.2, arms);
      x = mix(x, (1.1 + Math.sin(t * 12) * 0.14) * s, w);
      y = mix(y, 1.72, w);
      z = mix(z, 0.3, w);
      m.position.set(x, y, z);
    };
    place(this.hl, -1, 0);
    place(this.hr, 1, wave);
    const lap = p.lap ?? 1;
    this.lap.visible = lap > 0.02;
    this.lap.scale.setScalar(Math.max(0.01, lap) * 1.15);
    const mark = p.mark ?? 'work';
    this.mark.visible = mark === 'work';
    this.ok.visible = mark === 'ok' && lap > 0.5;
    this.no.visible = mark === 'fail' && lap > 0.5;
    const mood = p.face ?? (type > 0.5 ? 'working' : 'idle');
    const gx = p.gx ?? 0, gy = p.gy ?? 0, blink = (t + this.x * 1.7) % 3.4 < 0.12 && (t + this.x * 1.7) > 0 ? 0.1 : 1;
    const key = `${mood}|${gx.toFixed(1)}|${gy.toFixed(1)}|${blink}|${mood === 'speaking' ? Math.floor(t * 10) : 0}`;
    if (key !== this.key) {
      this.key = key;
      this.face.redraw((g) => drawFace(g, 192, 128, { mood, t, gazeX: gx, gazeY: gy, energy: 0.8, blink }));
    }
  }
  /** Where its hands are when it holds something up, in the scene. */
  lap3(out: Vector3, y = 1.5): Vector3 {
    return out.set(this.x, GROUND + y * this.size, this.z + 1.1 * this.size);
  }
}
