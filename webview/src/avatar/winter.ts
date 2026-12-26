/**
 * Agent Smith's winter outfit (hat, scarf, mittens) and the things of his winter moves: a present,
 * a snowball, a mug of cocoa, a candy cane, a small snowman of himself. Made in code, no files.
 *
 * The outfit is made when winter is switched on and taken off with it. What stands still together
 * is one mesh, so he costs about twenty more draw calls. Each prop is made by the first move that
 * needs it. When a move plays is decided in `src/shared/winter.ts`; the poses are in `moves.ts`.
 */
import { BoxGeometry, CapsuleGeometry, CatmullRomCurve3, Color, CylinderGeometry, Group, IcosahedronGeometry, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, Quaternion, SphereGeometry, TorusGeometry, TubeGeometry, Vector3 } from 'three';
import type { Material, Object3D , BufferGeometry} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { MoveName } from './moves';
import { clamp, ease, easeOutBack, env } from './moves';
import { RELEASE } from '../start/man';
import type { ParticleKind, Particles } from './particles';

const RED = '#d8303a';
const WHITE = '#f7f4ee';
const GREEN = '#2f9e62';
const GOLD = '#f2c14e';
const CONFETTI = [RED, GREEN, GOLD, '#ffffff'];
const WINTER_MOVES = new Set<MoveName>(['shakeSnow', 'openGift', 'snowball', 'cocoa', 'caneDance', 'buildSnowman']);
export const isWinterMove = (m: MoveName | undefined): boolean => !!m && WINTER_MOVES.has(m);

const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);

export interface WinterRig {
  scene: Object3D;
  buddy: Group;
  torso: Group;
  handL: Group;
  handR: Group;
  particles: Particles;
}

export interface WinterFrame {
  t: number;
  move: MoveName | undefined;
  /** Seconds since the move started; -1 without one. */
  mu: number;
  /** How the antenna swings: the hat's tip and the scarf's ends follow it. */
  sway: number;
  /** The wind he feels, to his own right: -1..1. */
  wind: number;
  dt: number;
  /** How high he is in a hop. */
  lift: number;
  accent: string;
  /** The colour of his mood, and how much of it the pom-pom shows (his antenna's bulb is under the hat). */
  glow: Color;
  glowK: number;
}

/** A piece of a merged mesh: its shape and where it sits. */
type Piece = [BufferGeometry, (m: Matrix4) => void];

export class WinterOutfit {
  private readonly made: { dispose(): void }[] = [];
  private readonly attached: Object3D[] = [];
  private readonly mats = new Map<string, MeshStandardMaterial>();
  private readonly segments: Group[] = [];
  private readonly ends = new Group();
  /** Angle and speed of the hat's joints and of the scarf's short ends in the wind. */
  private readonly blown = [0, 0, 0, 0, 0].map(() => ({ a: 0, v: 0 }));
  private gale = 0;
  private beat = 0;
  private readonly pom: MeshStandardMaterial;
  private readonly pomWhite = new Color(WHITE);
  private readonly snow: Mesh;
  private gift?: { g: Group; lid: Group };
  private ball?: Mesh;
  private tossed?: Mesh;
  private readonly v = new Vector3();
  private mug?: Group;
  private cane?: Group;
  private snowman?: Group;
  /** Next time each trickle of particles may drop one. */
  private readonly timers = new Map<string, number>();

  constructor(private readonly rig: WinterRig) {
    const hat = this.hang(rig.torso, new Group());
    hat.position.set(0, 0.79, 0);
    hat.rotation.set(-0.12, 0, 0.1);
    const puffs: Piece[] = Array.from({ length: 18 }, (_, i) => {
      const a = (i / 18) * Math.PI * 2;
      return [new SphereGeometry(0.115 + (i % 3) * 0.008, 10, 8), (m) => m.makeTranslation(Math.sin(a) * 0.55, Math.sin(i * 2.4) * 0.012, Math.cos(a) * 0.5)];
    });
    hat.add(this.merged(puffs, WHITE));
    const radius = [0.53, 0.42, 0.3, 0.17, 0.07];
    let parent = hat;
    for (let i = 0; i < 4; i++) {
      const seg = new Group();
      seg.position.y = i ? 0.2 : 0.02;
      seg.add(
        this.merged(
          [
            [new CylinderGeometry(radius[i + 1], radius[i], 0.23, 24), (m) => m.makeScale(1, 1, 0.95).setPosition(0, 0.1, 0)],
            [new SphereGeometry(radius[i + 1], 20, 12), (m) => m.makeTranslation(0, 0.205, 0)],
          ],
          RED,
        ),
      );
      parent.add(seg);
      this.segments.push(seg);
      parent = seg;
    }
    this.pom = this.keep(new MeshStandardMaterial({ color: WHITE, roughness: 1, emissive: new Color(WHITE), emissiveIntensity: 0.16 }));
    const pom = new Mesh(this.keep(new IcosahedronGeometry(0.15, 2)), this.pom);
    pom.position.y = 0.27;
    parent.add(pom);
    this.snow = this.merged([[new SphereGeometry(0.4, 20, 10, 0, Math.PI * 2, 0, 1.25), (m) => m.identity()]], WHITE);
    this.snow.position.set(-0.02, 0.12, 0.05);
    this.snow.visible = false;
    hat.add(this.snow);

    const scarf = this.hang(rig.torso, new Group());
    scarf.position.y = -0.36;
    const stripe = (i: number): Piece => {
      const a = (i / 14) * Math.PI * 2;
      return [new TorusGeometry(0.128, 0.022, 8, 18), (m) => m.makeRotationY(a + Math.PI / 2).setPosition(Math.sin(a) * 0.985, 0, Math.cos(a) * 0.985)];
    };
    const odd = Array.from({ length: 14 }, (_, i) => i).filter((i) => i % 2);
    scarf.add(
      this.merged(
        [
          [new TorusGeometry(0.985, 0.13, 12, 48), (m) => m.makeRotationX(Math.PI / 2).multiply(new Matrix4().makeScale(1, 1, 0.9))],
          [new SphereGeometry(0.17, 14, 10), (m) => m.makeScale(1, 0.85, 0.7).setPosition(0.44, -0.02, 0.98)],
        ],
        RED,
      ),
      this.merged(odd.map(stripe), WHITE),
      this.merged(odd.map((i) => stripe(i - 1)), GREEN),
    );
    this.ends.position.set(0.44, -0.08, 1);
    for (const s of [0, 1]) {
      const end = new Group();
      const fringe: Piece[] = [0, 1, 2, 3].map((f) => [new CapsuleGeometry(0.016, 0.05, 3, 6), (m) => m.makeTranslation(-0.075 + f * 0.05, -0.43 + s * 0.15, 0)]);
      const band: Piece = [new BoxGeometry(0.205, 0.05, 0.076), (m) => m.makeTranslation(0, -0.27 + s * 0.09, 0)];
      end.add(this.merged([[new BoxGeometry(0.2, 0.4 - s * 0.1, 0.07), (m) => m.makeTranslation(0, -0.2 + s * 0.05, 0)]], RED));
      end.add(this.merged(s ? fringe : [...fringe, band], WHITE));
      if (s) end.add(this.merged([band], GREEN));
      end.position.x = s ? 0.1 : -0.06;
      end.rotation.z = s ? 0.3 : -0.12;
      this.ends.add(end);
    }
    scarf.add(this.ends);

    for (const hand of [rig.handL, rig.handR]) {
      this.hang(hand, this.merged([[new SphereGeometry(0.2, 16, 12), (m) => m.identity()]], RED));
      this.hang(hand, this.merged([[new TorusGeometry(0.13, 0.06, 8, 18), (m) => m.makeRotationX(Math.PI / 2).setPosition(0, -0.13, 0)]], WHITE));
    }
  }

  /** One frame, after his pose is set. */
  update(f: WinterFrame): void {
    // How far the wind has a say, and the beat the cloth flaps at: a faster one in a stronger wind.
    const hard = Math.abs(f.wind);
    this.gale = f.wind ? 1 : Math.max(0, this.gale - f.dt * 1.5);
    this.beat += f.dt * Math.PI * 2 * (0.7 + 2.1 * hard);
    /** A damped spring towards where the air holds it: heavier parts follow later. */
    const blow = (i: number, to: number, stiff: number, damp: number): number => {
      const b = this.blown[i], n = Math.max(1, Math.ceil(f.dt / 0.008)), h = f.dt / n;
      for (let j = 0; j < n; j++) {
        b.v += ((to - b.a) * stiff - b.v * damp) * h;
        b.a += b.v * h;
      }
      return b.a;
    };
    this.segments.forEach((seg, i) => {
      // The tip falls to the side and lags behind him.
      seg.rotation.z = i ? -0.36 - i * 0.12 + f.sway * 0.35 * i + Math.sin(f.t * 1.7 + i) * 0.02 : 0;
      if (i) {
        // The cap hangs to one side by its weight; the wind takes it over to its own side and holds it up.
        const hang = -0.36 - i * 0.12, held = -Math.sign(f.wind) * (0.2 + 0.15 * hard), say = Math.min(1, (hard * 1.9) ** 2);
        const flap = Math.sin(this.beat - i * 1.1) * 0.16 * hard * hard * i;
        const a = blow(i, hang + (held - hang) * say * this.gale + flap, 95 - i * 17, 7.5);
        if (this.gale) seg.rotation.z += (a + f.sway * 0.35 * i - seg.rotation.z) * this.gale;
      }
      seg.rotation.x = i ? 0.05 * i + f.lift * 0.3 : 0;
    });
    this.ends.rotation.z = f.sway * 0.6 + Math.sin(f.t * 1.9) * 0.05;
    // The short ends in front: where their weight and the air's push balance, flapping round it.
    const push = Math.atan(f.wind * hard * 2.6) * 0.86, swing = blow(4, push + Math.sin(this.beat * 1.15) * 0.17 * hard * hard, 46, 4.6);
    this.ends.rotation.z += swing * this.gale;
    this.ends.rotation.x = -f.lift * 0.9;
    this.pom.color.copy(this.pomWhite).lerp(f.glow, f.glowK);
    this.pom.emissive.copy(this.pom.color);
    this.pom.emissiveIntensity = 0.16 + 0.5 * f.glowK;

    const at = (m: MoveName): number => (f.move === m && f.mu >= 0 ? f.mu : -1);
    this.shakeSnow(at('shakeSnow'), f.t);
    this.openGift(at('openGift'), f.t);
    this.throwBall(at('snowball'), f.t);
    this.toss(at('tossRight'), at('tossLeft'));
    this.drinkCocoa(at('cocoa'), f.t);
    this.dance(at('caneDance'), f.t, f.accent);
    this.showSnowman(at('buildSnowman'), f.t);
  }

  dispose(): void {
    for (const o of this.attached) o.removeFromParent();
    for (const d of this.made) d.dispose();
    this.made.length = this.attached.length = 0;
  }

  /* --------------------------------------------------------------- moves */

  private shakeSnow(u: number, t: number): void {
    const grown = u < 0 ? 0 : u < 1.05 ? ease(u / 0.9) : 1 - ease((u - 1.05) / 0.35);
    this.snow.visible = grown > 0.02;
    if (u < 0) return;
    this.snow.scale.set(0.6 + 0.4 * grown, Math.max(0.01, 0.4 * grown), 0.55 + 0.4 * grown);
    if (u < 0.95 && this.due('falling', t, 0.06)) this.emit('dot', { x: rand(-0.85, 0.85), y: 2.1, z: 0.3, vy: -1.3, ttl: 0.75, size: 0.09 });
    if (u > 1.05 && u < 1.5 && this.due('shaken', t, 0.03)) for (let i = 0; i < 2; i++) this.emit('dot', { x: rand(-0.45, 0.45), y: 1.1, z: 0.4, vx: rand(-2.2, 2.2), vy: rand(0.8, 2.4), gravity: 5, ttl: 0.8, size: rand(0.08, 0.16) });
  }

  private openGift(u: number, t: number): void {
    const shown = u >= 0 && u < 2.35;
    if (!this.gift && !shown) return;
    const { g, lid } = (this.gift ??= this.makeGift());
    g.visible = shown;
    if (!shown) return;
    const drop = clamp(u / 0.35, 0, 1);
    const land = env(u, 0.35, 0.42, 0.46, 0.65);
    const left = 1 - ease((u - 2.05) / 0.3);
    g.position.y = -1 + (1 - drop * drop) * 2.4;
    g.scale.set(Math.max(0.01, (1 + 0.12 * land) * left), Math.max(0.01, (1 - 0.2 * land) * left), Math.max(0.01, left));
    g.rotation.z = u > 0.7 && u < 1.05 ? Math.sin(u * 60) * 0.05 : 0;
    const pop = clamp((u - 1.05) / 0.9, 0, 1);
    lid.position.set(pop * 0.75, 0.6 + Math.sin(Math.min(1, pop * 1.15) * Math.PI) - pop * 0.5, -pop * 0.2);
    lid.rotation.z = -pop * 2.6;
    if (u > 1.05 && u < 1.5 && this.due('confetti', t, 0.03))
      for (let i = 0; i < 2; i++) this.emit('bit', { x: rand(-0.2, 0.2), y: -0.3, z: 1.2, vx: rand(-1.5, 1.5), vy: rand(2.6, 4.4), ttl: 1.2, size: rand(0.12, 0.22), gravity: 4.4, spin: rand(-8, 8), color: CONFETTI[(Math.random() * CONFETTI.length) | 0] });
    if (u > 1.05 && u < 1.35 && this.due('sparkle', t, 0.06)) this.emit('spark', { x: rand(-0.4, 0.4), y: 0.1, z: 1.2, vy: 1.2, ttl: 0.8, size: 0.3, glow: true, color: '#fff3a8' });
  }

  private throwBall(u: number, t: number): void {
    const shown = u >= 0 && u < 1.2;
    if (!this.ball && !shown) return;
    const ball = (this.ball ??= this.hang(this.rig.buddy, this.merged([[new IcosahedronGeometry(0.2, 2), (m) => m.identity()]], WHITE)));
    ball.visible = shown;
    if (!shown) return;
    if (u < 0.78) {
      // Between his mittens, then in the right one.
      const h = this.rig.handR.position;
      ball.position.set(h.x + (u < 0.5 ? -0.3 : 0.02), h.y + 0.16, h.z + 0.12);
      ball.scale.setScalar(Math.max(0.01, easeOutBack(u / 0.5)) * 1.05);
      return;
    }
    const k = (u - 0.78) / 0.42;
    ball.position.set(0.9 + k * 2.3, 0.85 + Math.sin(k * 2.2) * 0.45, 0.7);
    if (k < 0.95 && this.due('trail', t, 0.03)) this.emit('dot', { x: ball.position.x, y: ball.position.y, z: 0.7, ttl: 0.4, size: 0.09 });
    if (k > 0.85 && this.due('splat', t, 1)) for (let i = 0; i < 12; i++) this.emit('dot', { x: 2.35, y: 0.95, z: 0.7, vx: rand(-2.1, 0.9), vy: rand(-0.9, 2.1), gravity: 4, ttl: 0.6, size: 0.12 });
  }

  /** The ball in his hand, until it flies: from then on it is the snow's (`start/play.ts`). */
  private toss(right: number, left: number): void {
    const u = Math.max(right, left), shown = u >= 0.3 && u < RELEASE;
    if (!this.tossed && !shown) return;
    const ball = (this.tossed ??= this.hang(this.rig.torso, this.merged([[new IcosahedronGeometry(0.2, 2), (m) => m.identity()]], WHITE)));
    ball.visible = shown;
    if (!shown) return;
    const l = this.rig.handL.position, r = this.rig.handR.position, [h, s] = left >= 0 ? [l, -1] : [r, 1], k = ease((u - 0.68) / 0.2);
    // Between his mittens, then on the one that throws.
    ball.position.set((l.x + r.x) / 2, (l.y + r.y) / 2 + 0.06, Math.max(l.z, r.z) + 0.04).lerp(this.v.set(h.x + s * 0.03, h.y + 0.25, h.z), k);
    ball.scale.setScalar(Math.max(0.01, ease((u - 0.3) / 0.3)) * 1.05);
  }

  private drinkCocoa(u: number, t: number): void {
    const k = u < 0 ? 0 : env(u, 0, 0.25, 2.65, 2.9);
    if (!this.mug && k <= 0.02) return;
    const mug = (this.mug ??= this.makeMug());
    mug.visible = k > 0.02;
    if (!mug.visible) return;
    const sip = env(u, 0.9, 1.2, 1.7, 2);
    mug.scale.setScalar(1.25 * k);
    mug.position.set(0, -0.36 + sip * 0.2, 1.24);
    mug.rotation.x = -0.55 * sip;
    if (sip < 0.3 && this.due('steam', t, 0.18)) this.emit('dot', { x: rand(-0.08, 0.08), y: 0, z: 1.3, vx: 0.05, vy: 0.55, ttl: 1.1, size: 0.09, grow: 2.2, color: '#cfd6e2' });
  }

  private dance(u: number, t: number, accent: string): void {
    const k = u < 0 ? 0 : env(u, 0, 0.2, 2.75, 3);
    if (!this.cane && k <= 0.02) return;
    const cane = (this.cane ??= this.makeCane());
    cane.visible = k > 0.02;
    if (!cane.visible) return;
    cane.scale.setScalar(1.15 * k);
    cane.rotation.z = -0.2 + Math.sin(u * 8.4) * 0.3;
    if (this.due('note', t, 0.45)) this.emit('note', { x: 1.1, y: 0.9, vx: 0.2, vy: 0.6, ttl: 1.2, size: 0.3, color: accent });
  }

  private showSnowman(u: number, t: number): void {
    if (!this.snowman && u < 0) return;
    const man = (this.snowman ??= this.makeSnowman());
    man.visible = u >= 0;
    if (u < 0) return;
    man.scale.setScalar(Math.max(0.01, 1.1 * easeOutBack((u - 0.35) / 0.9) * (1 - ease((u - 2.75) / 0.25))));
    if (u < 1.2 && this.due('powder', t, 0.05)) this.emit('dot', { x: rand(1.02, 1.82), y: rand(-0.6, 0.2), z: 0.6, vx: rand(-0.7, 0.7), vy: 1, gravity: 3, ttl: 0.5, size: 0.1 });
  }

  /* --------------------------------------------------------------- props */

  private makeGift(): { g: Group; lid: Group } {
    const g = this.hang(this.rig.buddy, new Group());
    g.position.set(0, -1, 1.15);
    const lid = new Group();
    g.add(this.merged([[new BoxGeometry(0.78, 0.56, 0.62), (m) => m.makeTranslation(0, 0.28, 0)]], GREEN), this.merged([[new BoxGeometry(0.14, 0.57, 0.63), (m) => m.makeTranslation(0, 0.28, 0)]], GOLD), lid);
    const bow = [-1, 1].map((s): Piece => [new TorusGeometry(0.12, 0.035, 8, 20), (m) => m.makeRotationZ(s * 0.5).setPosition(s * 0.12, 0.14, 0)]);
    lid.add(this.merged([[new BoxGeometry(0.86, 0.14, 0.7), (m) => m.identity()]], GREEN), this.merged([[new BoxGeometry(0.145, 0.145, 0.71), (m) => m.identity()], ...bow], GOLD));
    return { g, lid };
  }

  private makeMug(): Group {
    const mug = this.hang(this.rig.torso, new Group());
    const marsh = [-0.06, 0.05].map((x): Piece => [new BoxGeometry(0.08, 0.06, 0.08), (m) => m.makeRotationY(x * 9).setPosition(x, 0.18, x * 0.6)]);
    mug.add(
      this.merged([[new CylinderGeometry(0.19, 0.16, 0.32, 20), (m) => m.identity()], [new TorusGeometry(0.1, 0.03, 8, 18), (m) => m.makeTranslation(0.21, 0, 0)], ...marsh], WHITE),
      this.merged([[new CylinderGeometry(0.165, 0.165, 0.02, 20), (m) => m.makeTranslation(0, 0.155, 0)]], '#6b3a22'),
      this.merged([[new CylinderGeometry(0.186, 0.178, 0.07, 20), (m) => m.identity()]], RED),
    );
    return mug;
  }

  private makeCane(): Group {
    const cane = this.hang(this.rig.handR, new Group());
    cane.position.y = 0.1;
    const curve = new CatmullRomCurve3([new Vector3(0, -0.45, 0), new Vector3(0, 0, 0), new Vector3(0, 0.42, 0), new Vector3(0.06, 0.58, 0), new Vector3(0.2, 0.64, 0), new Vector3(0.33, 0.56, 0), new Vector3(0.36, 0.42, 0)]);
    const stripes = Array.from({ length: 9 }, (_, i): Piece => {
      const u = 0.05 + (i / 8) * 0.9;
      const turn = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), curve.getTangent(u).add(new Vector3(0.35, 0, 0.2)).normalize());
      return [new TorusGeometry(0.052, 0.022, 8, 14), (m) => m.compose(curve.getPoint(u), turn, new Vector3(1, 1, 1))];
    });
    cane.add(this.merged([[new TubeGeometry(curve, 40, 0.06, 10), (m) => m.identity()]], WHITE), this.merged(stripes, RED));
    return cane;
  }

  private makeSnowman(): Group {
    const man = this.hang(this.rig.scene, new Group());
    man.position.set(1.42, -1, 0.35);
    const pair = [-0.07, 0.07];
    const ink = this.keep(new MeshBasicMaterial({ color: '#20232b' }));
    man.add(
      this.merged([[new SphereGeometry(0.3, 18, 14), (m) => m.makeTranslation(0, 0.26, 0)], [new SphereGeometry(0.21, 18, 14), (m) => m.makeTranslation(0, 0.66, 0)], ...pair.map((x): Piece => [new SphereGeometry(0.075, 10, 8), (m) => m.makeTranslation(x * 2, 0.86, 0)])], WHITE),
      this.merged(pair.map((x): Piece => [new SphereGeometry(0.03, 8, 8), (m) => m.makeTranslation(x, 0.7, 0.19)]), ink),
      this.merged([[new CylinderGeometry(0, 0.035, 0.16, 8), (m) => m.makeRotationX(Math.PI / 2).setPosition(0, 0.65, 0.27)]], '#f08a3c'),
      this.merged([[new TorusGeometry(0.17, 0.045, 8, 20), (m) => m.makeRotationX(Math.PI / 2).setPosition(0, 0.5, 0)]], RED),
    );
    return man;
  }

  /* ------------------------------------------------------------- helpers */

  private keep<T extends { dispose(): void }>(x: T): T {
    this.made.push(x);
    return x;
  }

  /** Hung on him; marked so a copy of him (see `props.ts`) does not take it for a part of his body. */
  private hang<T extends Object3D>(on: Object3D, o: T): T {
    o.userData.prop = true;
    on.add(o);
    this.attached.push(o);
    return o;
  }

  /** Pieces of one colour as one mesh. */
  private merged(pieces: Piece[], look: string | Material): Mesh {
    const parts = pieces.map(([geo, place]) => {
      const m = new Matrix4();
      place(m);
      // An icosahedron has no index and the others do: none has one after this.
      const flat = geo.index ? geo.toNonIndexed() : geo.clone();
      geo.dispose();
      return flat.applyMatrix4(m);
    });
    const geometry = this.keep(mergeGeometries(parts));
    for (const p of parts) p.dispose();
    return new Mesh(geometry, typeof look === 'string' ? this.cloth(look) : look);
  }

  private cloth(color: string): MeshStandardMaterial {
    let m = this.mats.get(color);
    if (!m) this.mats.set(color, (m = this.keep(new MeshStandardMaterial({ color, roughness: color === GOLD ? 0.35 : 0.85, emissive: new Color(color), emissiveIntensity: 0.16 }))));
    return m;
  }

  private due(what: string, t: number, every: number): boolean {
    const next = this.timers.get(what) ?? 0;
    // The clock may have started again since.
    if (t < next && next - t <= every) return false;
    this.timers.set(what, t + every);
    return true;
  }

  private emit(kind: ParticleKind, o: Parameters<Particles['emit']>[1] & { color?: string }): void {
    this.rig.particles.emit(kind, { color: '#ffffff', ...o });
  }
}
