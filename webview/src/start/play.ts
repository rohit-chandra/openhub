import { ANGEL, MAN_DONE, MAN_X, RADII, RELEASE, ballAt, dressAt, manArea, manHeights, sunkAt, takenAt, wingsAt } from './man';
import type { Ball } from './man';
import { COL } from './pile';
import type { Pile } from './pile';

/*
 * His own play in the snow: an angel, a snowman from the snow he stands in, a snowball that lands in
 * the drift again. The avatar plays the move; what it does to the snow is here, on the same clock.
 * Nothing runs by itself: `ground.ts` asks for a picture while `live`.
 */
export type Play = 'angel' | 'man' | 'throw';
export interface PlayGround {
  readonly pile: Pile;
  /** Where he stands, px from the pile's left end. */
  him(): number;
  light(): boolean;
  /** Has him play a move. @returns false when he cannot now */
  act(move: 'snowAngel' | 'packLeft' | 'packRight' | 'tossLeft' | 'tossRight'): boolean;
  /** No word is there: from the pile's left end, and above the box, px. */
  clear(from: number, to: number, up: number): boolean;
  /** Has him jump aside. */
  hop(dx: number, ms: number): void;
  /** He lies on the drift, not behind its edge. */
  before(on: boolean): void;
  /** Something falls out of the view, behind the message box: `draw` paints it with its middle at 0,0. */
  piece(x: number, up: number, r: number, draw: (g: CanvasRenderingContext2D) => void, o: { push: number; delay: number }): void;
  puff(x: number, up: number, k: number, vx?: number, vy?: number, r?: number): void;
  ball(x: number, up: number, vx: number, vy: number, r: number): void;
  changed(): void;
  tell(what: 'angel' | 'manUp' | 'manDown'): void;
}
/** Less snow than this under him is nothing to play with, px. */
const ENOUGH = 9;
/** The angel, px. */
const WIDE = 66;
const TALLEST = 27;
const HOP = 52;
export const BALL_G = 1250;
const BALL_R = 3.6;
/** Where his hand lets go of the ball, from the middle of his feet. */
export const HAND = { x: 18, up: 24 };
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

interface Man {
  x: number;
  side: 1 | -1;
  size: number;
  /** When he began; undefined once it is finished. */
  at?: number;
  /** Where he stands while he builds it. */
  from: number;
  taken: number;
  art?: { canvas: HTMLCanvasElement; day: boolean; sharp: number };
}
interface Mark {
  x: number;
  wide: number;
  /** How high the snow lay when he made it. */
  up: number;
  /** How far his arms went. */
  k: number;
  /** Fresh snow fills it again. */
  a: number;
  /** The columns that still have it. */
  on: boolean[];
}

export class SnowPlay {
  private man: Man | undefined;
  private mark: Mark | undefined;
  /** The angel he makes now. */
  private lying: { at: number; x: number; dx: number; hopped: boolean } | undefined;
  private toss: ReturnType<typeof setTimeout>[] = [];
  private last: Play | undefined;
  private readonly b: Ball = { x: 0, y: 0, r: 0, spin: 0 };

  constructor(private readonly g: PlayGround) {}

  /** For the tests. */
  get state(): { man?: { x: number; size: number; done: boolean; taken: number }; angel?: { x: number; k: number; whole: number }; busy: boolean } {
    const { man: m, mark: a } = this;
    return { man: m && { x: m.x, size: m.size, done: m.at === undefined, taken: m.taken }, angel: a && { x: a.x, k: a.k, whole: a.on.filter(Boolean).length / a.on.length }, busy: this.live };
  }
  /** Something of it moves. */
  get live(): boolean {
    return !!this.lying || this.man?.at !== undefined;
  }
  /** How deep he has sunk in, 0..1. */
  sunk(now: number): number {
    return this.lying ? sunkAt((now - this.lying.at) / 1000) : 0;
  }

  /** He plays, if there is snow and room for it. @param only for the tests @returns what he does */
  begin(now: number, only?: Play, random: () => number = Math.random): Play | undefined {
    const { pile } = this.g, x = this.g.him();
    if (this.live || pile.under(x) < ENOUGH || pile.amount < 0.25) return undefined;
    const all: Play[] = only ? [only] : (['angel', 'man', 'throw'] as const).filter((p) => p !== this.last && !(p === 'man' && this.man));
    for (let left = all; left.length; ) {
      const p = left[Math.min(left.length - 1, Math.floor(random() * left.length))];
      left = left.filter((q) => q !== p);
      if (!(p === 'angel' ? this.angel(x, now) : p === 'man' ? this.raise(x, now) : this.lob(x, random))) continue;
      this.last = p;
      this.g.changed();
      return p;
    }
    return undefined;
  }
  /** The side with more room, if it has this much; clear of what already stands there. */
  private side(x: number, need: number, keep: number): 1 | -1 | undefined {
    const w = this.g.pile.width, room = (s: number): number => (s > 0 ? w - x : x);
    const free = (s: number): boolean => room(s) >= need && this.g.pile.at(x + s * keep) > 4 && ![this.man, this.mark].some((o) => o && (o.x - x) * s > -8 && Math.abs(o.x - (x + s * keep)) < 44);
    const first = room(1) >= room(-1) ? 1 : -1;
    return free(first) ? first : free(-first) ? (-first as 1 | -1) : undefined;
  }

  /* ----- the angel ----- */
  private angel(x: number, now: number): boolean {
    const w = this.g.pile.width, s = w - x > x ? 1 : -1;
    // Room for the arms, and to jump clear of it. Not on top of the snowman.
    if (Math.min(x, w - x) < WIDE / 2 + 4 || (s > 0 ? w - x : x) < HOP + 44 || (this.man && Math.abs(this.man.x - x) < 62) || !this.g.act('snowAngel')) return false;
    this.lying = { at: now, x, dx: s * HOP, hopped: false };
    return true;
  }
  private lie(now: number): void {
    const l = this.lying!, u = (now - l.at) / 1000, { pile } = this.g;
    this.g.before(u > ANGEL.down + 0.15 && u < (ANGEL.hop + ANGEL.lands) / 2);
    if (u >= ANGEL.lies && u < ANGEL.hop) {
      if (this.mark?.x !== l.x) {
        const up = Math.min(TALLEST + 6, pile.under(l.x)), wide = clamp((up - 1) * 3, 54, WIDE);
        this.mark = { x: l.x, up, wide, k: 0, a: 0, on: new Array<boolean>(Math.ceil(wide / COL)).fill(true) };
      }
      this.mark.k = Math.max(this.mark.k, wingsAt(u));
      // It comes out from under him as he moves.
      this.mark.a = clamp((u - ANGEL.lies) / 0.5, 0, 1);
      if (Math.random() < 0.12 && wingsAt(u) > 0.4) this.g.puff(l.x + (Math.random() < 0.5 ? -1 : 1) * 26, this.mark.up * 0.7, 1, 0, -20, 1.6);
    }
    if (u >= ANGEL.hop && !l.hopped) {
      l.hopped = true;
      this.g.hop(l.dx, (ANGEL.lands - ANGEL.hop) * 1000);
    }
    if (u >= ANGEL.lands) {
      this.lying = undefined;
      this.g.tell('angel');
    }
  }
  /** Pressed into the snow: a head, two wings swept by his arms, a skirt swept by his feet. Drawn inside the drift's outline. */
  imprint(d: CanvasRenderingContext2D, ground: number): void {
    const m = this.mark;
    if (!m || m.a <= 0) return;
    const tall = Math.min(TALLEST, m.up - 1), left = m.x - m.wide / 2;
    d.save();
    if (!m.on.every(Boolean)) {
      d.beginPath();
      m.on.forEach((on, i) => on && d.rect(left + i * COL, ground - 90, COL + 0.5, 100));
      d.clip();
    }
    d.translate(m.x, ground - m.up + 2.5);
    d.scale(m.wide / 76, tall / 44);
    // Light on its lower rim, and shade in the hollow.
    for (const [y, color, a] of [[2.4, '#ffffff', 1], [0, '#8496b4', 0.72]] as const) {
      d.globalAlpha = a * m.a;
      d.fillStyle = color;
      d.translate(0, y);
      angel(d, m.k);
      d.translate(0, -y);
    }
    d.restore();
  }

  /* ----- the snowman ----- */
  private raise(x: number, now: number): boolean {
    const { pile } = this.g, s = this.side(x, 62, 36);
    const at = x + s! * MAN_X;
    if (!s || this.man || !this.g.clear(at - 20, at + 20, pile.at(at) + manHeights(1)[2] + 10) || !this.g.act(s > 0 ? 'packRight' : 'packLeft')) return false;
    let near = 0;
    for (let i = -34; i <= 34; i++) near += pile.at(x + s * 18 + i * COL) * COL;
    const size = clamp(Math.sqrt((near * 0.42) / manArea(1)), 0.72, 1);
    this.man = { x: x + s * MAN_X, side: s, size, at: now, from: x, taken: 0 };
    return true;
  }
  private build(now: number): void {
    const m = this.man!, u = (now - m.at!) / 1000, want = manArea(m.size) * takenAt(u);
    // What the balls gain, the drift he stands in loses.
    if (want > m.taken) {
      this.g.pile.take(m.from + m.side * 18, 68, want - m.taken);
      m.taken = want;
      if (Math.random() < 0.1) this.g.puff(m.from + m.side * 24, this.g.pile.at(m.x) + 4, 1, 0, -20, 1.6);
    }
    if (u < MAN_DONE) return;
    m.at = undefined;
    this.g.tell('manUp');
  }
  private balls(m: Man, u: number, d: CanvasRenderingContext2D, which: (i: number) => boolean = () => true): void {
    const dress = dressAt(u), day = this.g.light();
    const at = RADII.map((_, i) => ({ ...ballAt(u, i, m.size, this.b) }));
    if (which(1) && dress > 0) arms(d, m, at[1], dress, day);
    at.forEach((b, i) => {
      if (b.r < 0.6 || !which(i)) return;
      snowball(d, m.side * (b.x - MAN_X), -b.y, b.r, m.side * b.spin, day);
      if (i === 1 && dress > 0) buttons(d, m, b, dress);
    });
    if (which(2) && dress > 0) head(d, m, at[2], dress);
  }
  /** The snowman stands behind the drift, a little sunk in. */
  behind(d: CanvasRenderingContext2D, ground: number, now: number): void {
    const m = this.man;
    if (!m) return;
    const base = ground - this.g.pile.under(m.x) + 4;
    d.save();
    d.translate(m.x, base);
    if (m.at !== undefined) this.balls(m, (now - m.at) / 1000, d);
    else {
      // Finished: painted once, then copied.
      const day = this.g.light(), sharp = Math.min(2, devicePixelRatio || 1), w = 56, h = 64;
      if (!m.art || m.art.day !== day || m.art.sharp !== sharp) {
        const canvas = Object.assign(document.createElement('canvas'), { width: w * sharp, height: h * sharp }), c = canvas.getContext('2d')!;
        c.setTransform(sharp, 0, 0, sharp, (w / 2) * sharp, (h - 4) * sharp);
        this.balls(m, 99, c);
        m.art = { canvas, day, sharp };
      }
      d.drawImage(m.art.canvas, -w / 2, 4 - h, w, h);
    }
    d.restore();
  }
  /** The snow under it is gone: ball by ball it falls behind the message box. */
  private topple(push: number, quiet = false): void {
    const m = this.man;
    if (!m) return;
    this.man = undefined;
    const u = m.at === undefined ? 99 : (performance.now() - m.at) / 1000, up = this.g.pile.under(m.x) - 4;
    // The lowest goes first, and the others follow it down.
    [0, 1, 2].forEach((i) => {
      const b = { ...ballAt(u, i, m.size, this.b) };
      if (b.r < 1.5) return;
      const x = m.x + m.side * (b.x - MAN_X);
      this.g.piece(x, Math.max(0, up) + b.y, i === 1 ? 24 : b.r + 9, (g) => {
        g.translate(-m.side * (b.x - MAN_X), b.y);
        this.balls(m, u, g, (j) => j === i);
      }, { push: push + (1 - i) * m.side * 7, delay: i * 45 });
    });
    this.g.puff(m.x, up + 16, 8, push, -40, 2.4);
    if (!quiet && m.at === undefined) this.g.tell('manDown');
    this.g.changed();
  }

  /* ----- the snowball ----- */
  private lob(x: number, random: () => number): boolean {
    const w = this.g.pile.width, s = this.side(x, 118, 90);
    if (!s) return false;
    const far = clamp((s > 0 ? w - x : x) - 34, 0, 190), dx = HAND.x + (84 - HAND.x) + random() * Math.max(0, far - 84), to = x + s * dx;
    if (far < 84 || [this.man, this.mark].some((o) => o && Math.abs(o.x - to) < 44) || !this.g.act(s > 0 ? 'tossRight' : 'tossLeft')) return false;
    const { pile } = this.g, area = Math.PI * BALL_R ** 2;
    const later = (f: () => void, ms: number): void => void this.toss.push(setTimeout(f, ms));
    later(() => {
      pile.take(x + s * 14, 12, area);
      this.g.puff(x + s * 14, pile.at(x + s * 14), 2, s * 10, -20, 1.6);
      this.g.changed();
    }, 260);
    later(() => {
      const t = 0.42 + dx * 0.001, from = Math.max(0, pile.under(x) - 4) + HAND.up, over = pile.at(to) - from;
      this.g.ball(x + s * HAND.x, from, (s * (dx - HAND.x)) / t, -(over / t + 0.5 * BALL_G * t), BALL_R);
    }, RELEASE * 1000);
    return true;
  }

  /* ----- what happens to it ----- */
  /** A picture is due. */
  frame(now: number): void {
    if (this.lying) this.lie(now);
    if (this.man?.at !== undefined) this.build(now);
    this.g.changed();
  }
  /** Snow broke off between these columns. */
  broke(gone: (column: number) => boolean, push = 0): void {
    const { man: m, mark: a } = this;
    if (a) {
      const first = Math.round((a.x - a.wide / 2) / COL);
      a.on.forEach((_, i) => gone(first + i) && (a.on[i] = false));
      if (!a.on.some(Boolean)) this.mark = undefined;
    }
    if (!m) return;
    const c = Math.round(m.x / COL);
    if ([-3, 0, 3].filter((i) => gone(c + i)).length > 1) this.topple(push);
  }
  /** He came down here. */
  landed(x: number, speed: number): void {
    if (this.mark && speed > 200 && Math.abs(this.mark.x - x) < 40) this.mark = undefined;
    if (this.man && Math.abs(this.man.x - x) < 24) this.topple(0);
  }
  /** Fresh snow, twice a second. */
  snowed(seconds: number): void {
    if (!this.mark || this.lying) return;
    this.mark.a -= seconds / 420;
    if (this.mark.a <= 0) this.mark = undefined;
  }
  /** He was picked up. What he was at stays as it is, half a snowman falls. */
  cancel(): void {
    this.g.before(false);
    this.lying = undefined;
    this.toss.forEach(clearTimeout);
    this.toss = [];
    if (this.man?.at !== undefined) this.topple(0);
  }
  /** The drift goes, and all of it with it. */
  end(): void {
    this.cancel();
    this.topple(0, true);
  }
  /** After `end`, once the slabs are cut: the angel went with them. */
  clear(): void {
    this.mark = undefined;
    this.man = undefined;
  }
  resized(ratio: number): void {
    this.cancel();
    this.mark = undefined;
    if (this.man) this.man.x *= ratio;
  }
  /** The view has changed: a snowman that would stand on words now falls. */
  room(): void {
    const m = this.man;
    if (m && !this.g.clear(m.x - 20, m.x + 20, this.g.pile.at(m.x) + manHeights(m.size)[2] + 10)) this.topple(0, true);
  }
}

function angel(g: CanvasRenderingContext2D, k: number): void {
  for (const m of [-1, 1]) {
    const up = 15 - 11 * k, out = 20 + 12 * k;
    g.beginPath();
    g.moveTo(0, 14);
    g.bezierCurveTo(m * 7, 13, m * (out - 12), up + 1, m * (out - 5), up); // the wing's upper edge
    g.bezierCurveTo(m * (out + 3), up + 1, m * (out + 3), 20, m * (out - 3), 24); // its round tip
    g.bezierCurveTo(m * (out - 12), 27, m * 9, 24, m * 6.5, 24); // back to the waist
    g.bezierCurveTo(m * 8, 30, m * (9 + 8 * k), 35, m * (10 + 9 * k), 38); // the skirt
    g.quadraticCurveTo(m * 8, 43, 0, 42);
    g.closePath();
    g.fill();
  }
  g.beginPath();
  g.ellipse(0, 7.5, 6.2, 6.4, 0, 0, 7);
  g.fill();
}
/** A ball of snow, lit from the upper left whichever way it has rolled. */
export function snowball(g: CanvasRenderingContext2D, x: number, y: number, r: number, spin: number, day: boolean): void {
  g.save();
  g.translate(x, y);
  const s = g.createRadialGradient(-r * 0.35, -r * 0.4, r * 0.1, 0, 0, r * 1.05);
  s.addColorStop(0, '#ffffff');
  s.addColorStop(0.6, day ? '#e9f0f9' : '#e6e9ee');
  s.addColorStop(1, day ? '#9fb6d8' : '#a9b3c3');
  g.fillStyle = s;
  g.beginPath();
  for (let i = 0; i < 18; i++) {
    const a = (i / 18) * Math.PI * 2, q = r * (1 + 0.04 * Math.sin(a * 3 + 1) + 0.03 * Math.sin(a * 5));
    if (i) g.lineTo(Math.cos(a + spin) * q, Math.sin(a + spin) * q);
    else g.moveTo(Math.cos(a + spin) * q, Math.sin(a + spin) * q);
  }
  g.closePath();
  g.fill();
  if (day) {
    g.strokeStyle = 'rgba(108,138,180,.5)';
    g.lineWidth = 0.8;
    g.stroke();
  }
  g.restore();
}
function arms(g: CanvasRenderingContext2D, m: Man, b: Ball, k: number, day: boolean): void {
  g.save();
  g.translate(m.side * (b.x - MAN_X), -b.y);
  g.scale(m.size, m.size);
  g.strokeStyle = day ? '#6b4a2e' : '#a37a55';
  g.lineWidth = 1.5;
  g.lineCap = 'round';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.moveTo(s * 7, -1);
    g.lineTo(s * (7 + 11 * k), -8 * k);
    g.moveTo(s * (4 + 10 * k), -5.5 * k);
    g.lineTo(s * (6 + 12 * k), -3.5 * k);
    g.stroke();
  }
  g.restore();
}
function buttons(g: CanvasRenderingContext2D, m: Man, b: Ball, k: number): void {
  g.fillStyle = '#23262d';
  for (const y of [-1.5, 2.5]) {
    g.beginPath();
    g.arc(m.side * (b.x - MAN_X), -b.y + y * m.size, 0.95 * k * m.size, 0, 7);
    g.fill();
  }
}
/** Eyes, a carrot that points away from him, and a scarf. */
function head(g: CanvasRenderingContext2D, m: Man, b: Ball, k: number): void {
  g.save();
  g.translate(m.side * (b.x - MAN_X), -b.y);
  g.scale(m.size, m.size);
  g.fillStyle = '#23262d';
  for (const s of [-1, 1]) {
    g.beginPath();
    g.arc(s * 2.5, -1.6, 1.15 * k, 0, 7);
    g.fill();
  }
  g.fillStyle = '#f08a3c';
  g.beginPath();
  g.moveTo(0, -0.6);
  g.lineTo(-m.side * 7 * k, 1);
  g.lineTo(0, 1.9);
  g.fill();
  g.strokeStyle = '#d8303a';
  g.lineWidth = 3 * k;
  g.lineCap = 'round';
  g.beginPath();
  g.moveTo(-5.5, 6);
  g.quadraticCurveTo(0, 9, 5.5, 6);
  g.moveTo(m.side * 3, 7.5);
  g.lineTo(m.side * 4.5, 14);
  g.stroke();
  g.restore();
}
