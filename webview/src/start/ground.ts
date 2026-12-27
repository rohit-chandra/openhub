import { clearOf } from './bubble';
import type { Him, Link } from './link';
import { COL, PEAK, Pile, corner } from './pile';
import type { Thrown } from './pile';
import { BALL_G, SnowPlay, snowball } from './play';
import type { Play } from './play';

/*
 * What lies on the message box: snow that piles up, or a film of water in the rain. Nothing runs
 * while it lies still: a frame loop exists only while something moves.
 */
const OVER = 4;
const LAP = 8;
const TALL = 96;
/** Room for what flies up from the box, and for what falls past its edge. */
const FX = { up: 230 };
/** How far a press reaches on either side, and how much further a long one gets, px. */
const REACH = 24;
const WIDER = 27;
/** It breaks in bites: held still the hole gets this much wider at a time, drawn along the snow the pointer goes at least this far. */
const BITE = 9;
const ALONG = 15;
const G = BALL_G;
/** His play in the snow. */
const PLAYS = ['snowAngel', 'packLeft', 'packRight', 'tossLeft', 'tossRight'] as const;
/** Broken snow falls a little slower: it is light. */
const SNOW_G = 760;
/** A free fall as an easing: the way fallen grows with the square of the time. */
const FALL = 'cubic-bezier(.3333,0,.6667,.3333)';
/** Pieces in the air at once, at most. */
const PIECES = 48;
/** The box's round corners reach this far down at most, and the snow goes down with them. */
const ROUND = 16;
/** The snow lies on the box's border, not above it. */
const REST = 1;
/** The drift's canvas below the box's edge. */
const UNDER = LAP + ROUND + 4;
/** No message box is this narrow: the view is being hidden or shown. */
const NARROW = 120;
/** One footprint every step length of his walk. */
const STEP = 6.2;
/** Notices over the message box: he stands on them, and no snow lies there. */
const CARDS = ':scope > :is(.small-card, .bg-tray)';
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const rand = (a: number, b: number): number => a + Math.random() * (b - a);

interface Bit extends Pick<Thrown, 'x' | 'vx' | 'vy' | 'r' | 'lump'> {
  y: number;
  /** Which way up a lump is, and how fast it turns. */
  turn?: number;
  spin?: number;
  life: number;
  water?: boolean;
  /** Falls past the box instead of landing on it. */
  off?: boolean;
  /** Lands back in the snow. */
  ball?: boolean;
  /** His snowball: it lands in the drift, or falls past the box. */
  thrown?: boolean;
}

export class GroundLayer {
  readonly pile = new Pile();
  /** The message box in the window, with a few px on either side. */
  origin = { x: 0, y: 0 };
  private width = 0;
  /** The message box's own corner radius. */
  private round = 10;
  private readonly drift = Object.assign(document.createElement('canvas'), { className: 'drift' });
  private readonly fx = Object.assign(document.createElement('canvas'), { className: 'snow-fx' });
  private readonly hit = Object.assign(document.createElement('div'), { className: 'drift-hit' });
  private readonly d = this.drift.getContext('2d')!;
  private readonly f = this.fx.getContext('2d')!;
  private readonly grain = grain();
  /** What the snow looks like, painted once: a drift is this, cut to its outline. */
  private readonly snow = document.createElement('canvas');
  private snowFor = '';
  private pieces = 0;
  private bits: Bit[] = [];
  /** From the message box down to the end of the view. */
  private below = 60;
  /** The button is held: where the pointer is, and whether it is on the snow. */
  private press: { x: number; on: boolean; at: number; since: number; half: number } | undefined;
  private raf = 0;
  private last = 0;
  private dirty = true;
  private lift = 0;
  private rise = 0;
  private lean = 0;
  private walked = 0;
  private lastX: number | undefined;
  private foot = 0;
  /** The water: how deep it stands, and its waves as a row of springs that pull on each other. */
  film = 2.4;
  private sea: number[] = [];
  private pull: number[] = [];
  private wet = 0;
  private readonly ro = new ResizeObserver(() => this.measure());
  /** A notice comes between the box and him. */
  private readonly seen = new MutationObserver(() => this.measure());
  private readonly tick = setInterval(() => this.every(), 500);
  private readonly root: HTMLElement;
  private readonly box: HTMLElement;
  private readonly app: Element;
  running = true;
  readonly play: SnowPlay;
  /** A notice is on the box: nothing lies on it now. */
  covered = false;
  /** What is in the air, for the tests. */
  get flying(): { x: number; y: number; lump: boolean; thrown: boolean }[] {
    return this.bits.map((b) => ({ x: b.x, y: b.y, lump: !!b.lump, thrown: !!b.thrown }));
  }
  /** Pieces that are falling, for the tests. */
  get falling(): number {
    return this.pieces;
  }
  /** Frames drawn, for the tests. */
  frames = 0;

  constructor(
    readonly kind: 'snow' | 'rain',
    front: HTMLElement,
    /** Behind the message box: whatever falls past it falls there, never over its words. */
    private readonly back: HTMLElement,
    private readonly link: Link,
    private readonly o: { light: () => boolean; shape: () => void; hard: () => number; landed: (kind: 'snow' | 'rain', speed: number) => void; played: (what: 'angel' | 'manUp' | 'manDown') => void },
  ) {
    this.root = front;
    this.app = front.closest('.app')!;
    this.box = this.app.querySelector<HTMLElement>('.input-box')!;
    this.play = new SnowPlay({
      pile: this.pile,
      him: () => this.himX(),
      light: o.light,
      act: (move) => !!link.act?.(move),
      clear: (from, to, up) => clearOf(this.origin.x + from, this.origin.y - up, this.origin.x + to, this.origin.y),
      hop: (dx, ms) => link.hop?.(dx, ms),
      before: (on) => link.him?.()?.el.parentElement?.classList.toggle('in-snow', on),
      piece: (x, up, r, draw, p) => this.fallen(x, up, r, draw, p),
      puff: (x, up, k, vx, vy, r) => this.puff(this.origin.x + x, this.origin.y - up, k, vx, vy, r),
      ball: (x, up, vx, vy, r) => {
        this.bits.push({ x: this.origin.x + x, y: this.origin.y - up, vx, vy, r, life: 1, thrown: true, turn: 0, spin: vx / 22 });
        this.wake();
      },
      changed: () => {
        this.dirty = true;
        this.wake();
      },
      tell: o.played,
    });
    front.append(this.hit, this.drift);
    back.append(this.fx);
    window.addEventListener('pointerdown', this.onDown);
    window.addEventListener('pointermove', this.onMove, { passive: true });
    for (const e of ['pointerup', 'pointercancel', 'blur']) window.addEventListener(e, this.onUp);
    // The text cursor stays in the message box, and nothing gets selected on the way.
    this.hit.addEventListener('mousedown', (e) => e.preventDefault());
    this.ro.observe(this.box);
    this.ro.observe(front);
    this.seen.observe(this.app, { childList: true });
    this.measure();
    link.moved = () => this.moved();
    this.stand(true);
    this.wake();
  }

  /** How high what lies there stands over the box's top edge at x px of the window (below it at the round corners). Beside the box: nothing. */
  topAt(x: number): number | undefined {
    if (this.covered || x < this.origin.x + OVER || x > this.origin.x + this.width - OVER) return undefined;
    return (this.kind === 'snow' ? this.pile.at(x - this.origin.x) : this.film - 0.5) - this.floor(x - this.origin.x);
  }
  /** How far the box's own surface lies under its top edge at x px of the pile: its round corners. */
  private floor(x: number): number {
    return corner(Math.min(x - OVER, this.width - OVER - x), this.round);
  }
  /** Where the snow's surface and its underside are drawn at a column. */
  private surface(i: number, h: number): number {
    return TALL + this.floor(i * COL) + (h > 0.3 ? 0 : REST) - h;
  }
  private base(i: number, h: number): number {
    return TALL + REST + this.floor(i * COL) + this.lap(i, h);
  }
  /**
   * The drift breaks into slabs that fall past the box and out of the view. The browser moves them by
   * itself, so the chat may be busy meanwhile.
   */
  private shed(): void {
    this.link.stop?.(PLAYS);
    this.play.end();
    if (this.kind !== 'snow' || this.pile.amount < 0.01) {
      this.play.clear();
      return this.pile.clear();
    }
    const was = this.pile.h.slice(), n = was.length, now = new Array<number>(n).fill(0), mid = rand(0.3, 0.7) * n;
    let ms = 0;
    this.pile.clear();
    for (let i = 0, cut = 0; i < n; ) {
      let to = Math.min(n, i + Math.round(rand(26, 62)));
      if (n - to < 14) to = n;
      const next = to === n ? 0 : rand(-7, 7);
      // It gives way at one place, and the crack runs outwards.
      ms = Math.max(ms, this.drop(was, now, i, to, { delay: (Math.abs((i + to) / 2 - mid) / n) * 190 + rand(0, 30), cuts: [cut, next] }));
      cut = next;
      i = to;
    }
    this.play.clear();
    this.falls = Math.max(this.falls, performance.now() + ms);
    this.dirty = true;
  }
  /** When the last slab is out of the view. */
  private falls = 0;
  /**
   * The first message is sent, or the switch goes off.
   * @returns how long the snow still falls, ms
   */
  leave(): number {
    this.press = undefined;
    this.stand(false);
    if (this.kind === 'snow') this.shed();
    else this.drift.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' });
    // He comes down with what he stood on.
    const him = this.link.him?.()?.el;
    if (him && this.lift > 0.5) {
      him.classList.add('off-snow');
      him.style.setProperty('--on-snow', '0px');
      him.style.setProperty('--lean', '0rad');
      setTimeout(() => him.classList.remove('off-snow'), 420);
    }
    this.lift = this.rise = this.lean = 0;
    this.left = true;
    // A snowball in the air goes on, past the box and out of the view.
    this.bits = this.bits.filter((b) => b.thrown);
    this.dirty = true;
    this.running = true;
    this.wake();
    return Math.max(0, this.falls - performance.now());
  }
  private left = false;

  /** The snow between two outlines, from one column to another, falls out of the view in one piece. @returns how long that takes, ms */
  private drop(was: number[], now: number[], from: number, to: number, o: { delay?: number; cuts?: [number, number]; push?: number } = {}): number {
    const tall = Math.max(...was.slice(from, to));
    let much = 0;
    for (let i = from; i < to; i++) much += (was[i] - now[i]) * COL;
    // A sliver would look like a thread: the crumbs and the powder show it.
    if (much < 40 || this.pieces >= PIECES) return 0;
    const [a, b] = o.cuts ?? [0, 0], pad = 9, x0 = from * COL - pad, w = (to - from) * COL + pad * 2, r = Math.min(2, devicePixelRatio || 1);
    const c = document.createElement('canvas'), g = c.getContext('2d')!, frame = this.back.getBoundingClientRect(), up = tall + 3, h = up + UNDER;
    c.className = 'snow-piece';
    size(c, g, this.origin.x - frame.left + x0, this.origin.y - frame.top - up, w, h, r);
    g.translate(-x0, up - TALL);
    g.beginPath();
    g.moveTo(from * COL + a, this.surface(from, was[from]));
    for (let i = from; i < to; i++) g.lineTo(i * COL + (i === from ? a : 0), this.surface(i, was[i]));
    g.lineTo(to * COL + b, this.surface(to - 1, was[to - 1]));
    // Down to what stays, or over the edge when nothing does.
    const under = (i: number): number => (now[i] < 1 ? this.base(i, was[i]) : this.surface(i, now[i]));
    g.lineTo(to * COL - b, under(to - 1));
    for (let i = to - 1; i >= from; i -= 2) g.lineTo(i * COL, under(i));
    g.lineTo(from * COL - a, under(from));
    g.closePath();
    g.clip();
    g.drawImage(this.texture(), 0, 0, this.width, TALL + UNDER);
    this.play.imprint(g, TALL);
    return this.letGo(c, up + w * 0.35, o);
  }
  /** Something of his that stood on the snow, painted with its middle at 0,0. */
  private fallen(x: number, up: number, r: number, draw: (g: CanvasRenderingContext2D) => void, o: { push: number; delay: number }): void {
    if (this.pieces >= PIECES) return;
    const c = document.createElement('canvas'), g = c.getContext('2d')!, frame = this.back.getBoundingClientRect();
    c.className = 'snow-piece';
    size(c, g, this.origin.x - frame.left + x - r, this.origin.y - frame.top - up - r, r * 2, r * 2, Math.min(2, devicePixelRatio || 1));
    g.translate(r, r);
    draw(g);
    this.falls = Math.max(this.falls, performance.now() + this.letGo(c, up + r * 2, o));
  }
  /** A free fall behind the box and out of the view, whichever way it has turned. @returns how long that takes, ms */
  private letGo(c: HTMLCanvasElement, from: number, o: { delay?: number; push?: number }): number {
    this.back.append(c);
    this.pieces++;
    const way = this.below + from + 12, ms = Math.sqrt((2 * way) / SNOW_G) * 1000;
    const done = (): void => {
      if (!c.isConnected) return;
      c.remove();
      this.pieces--;
    };
    const fall = c.animate([{ transform: 'none' }, { transform: `translate3d(${(o.push ?? 0) + rand(-10, 10)}px,${way}px,0) rotate(${rand(-0.34, 0.34)}rad)` }], { duration: ms, delay: o.delay ?? 0, easing: FALL, fill: 'both' });
    fall.onfinish = fall.oncancel = done;
    return ms + (o.delay ?? 0);
  }
  dispose(): void {
    this.play.cancel();
    this.stand(false);
    window.removeEventListener('pointerdown', this.onDown);
    window.removeEventListener('pointermove', this.onMove);
    for (const e of ['pointerup', 'pointercancel', 'blur']) window.removeEventListener(e, this.onUp);
    this.link.moved = undefined;
    cancelAnimationFrame(this.raf);
    this.raf = -1;
    clearInterval(this.tick);
    this.ro.disconnect();
    this.seen.disconnect();
    for (const e of [this.hit, this.drift, this.fx, ...this.back.querySelectorAll('.snow-piece')]) e.remove();
    const el = this.link.him?.()?.el;
    el?.style.removeProperty('--on-snow');
    el?.style.removeProperty('--lean');
  }

  private stand(on: boolean): void {
    if (!on || this.covered) {
      this.link.ground = undefined;
      return;
    }
    const deep = (): boolean => this.kind === 'snow' && this.pile.under(this.himX()) > 8;
    this.link.ground = { get deep() { return deep(); }, land: (v) => this.land(v) };
  }
  private himX(him = this.link.him?.()): number {
    return (him?.x ?? -999) - this.origin.x;
  }

  measure(): void {
    if (this.raf === -1 || this.left) return;
    const frame = this.root.getBoundingClientRect(), b = this.box.getBoundingClientRect(), w = b.width + OVER * 2;
    // Hidden, or squeezed flat for a moment: the snow would come back in steps.
    if (b.width < NARROW) return;
    this.origin = { x: b.left - OVER, y: b.top };
    this.round = Math.min(ROUND, parseFloat(getComputedStyle(this.box).borderTopLeftRadius) || 0);
    const covered = !!this.app.querySelector(CARDS);
    if (covered !== this.covered) {
      this.covered = covered;
      // A notice comes to lie there: it takes the snow off with it.
      if (covered) this.shed();
      this.root.classList.toggle('covered', covered);
      this.stand(true);
    }
    if (Math.abs(w - this.width) > 1) {
      if (this.width) this.play.resized(w / this.width);
      this.width = w;
      this.pile.resize(w, OVER);
      const cells = Math.floor(w / 4) + 1;
      this.sea = new Array<number>(cells).fill(0);
      this.pull = new Array<number>(cells).fill(0);
    }
    const r = Math.min(2, devicePixelRatio || 1), x = this.origin.x - frame.left, y = this.origin.y - frame.top;
    size(this.drift, this.d, x, y - TALL, w, TALL + UNDER, r);
    this.below = Math.max(60, frame.height - y);
    const behind = this.back.getBoundingClientRect();
    size(this.fx, this.f, frame.left - behind.left, this.origin.y - behind.top - FX.up, frame.width, FX.up + this.below, Math.min(1.5, r));
    this.play.room();
    this.dirty = true;
    this.wake();
  }
  /** Twice a second is plenty: how it piles up is far too slow to see. */
  private every(): void {
    if (!this.running || this.covered || this.left || document.hidden) return;
    if (this.kind === 'snow') {
      this.pile.fall(0.5);
      this.play.snowed(0.5);
    } else {
      // The water follows the rain, and now and then a drop gathers at a corner and lets go.
      const hard = this.o.hard();
      this.film += (1.8 + 2.4 * hard - this.film) * 0.08;
      if (Math.random() < 0.05 + 0.22 * hard) this.bits.push({ x: this.origin.x + (Math.random() < 0.5 ? OVER - 1 : this.width - OVER + 1), y: this.origin.y + 9, vx: 0, vy: 12, r: rand(1.1, 1.7), life: 1, water: true, off: true });
    }
    this.dirty = true;
    this.wake();
  }

  /* ----- him ----- */
  private goal(him: Him | undefined): number {
    if (!him || this.kind !== 'snow' || this.covered) return 0;
    const g = this.pile.under(this.himX(him));
    return Math.max(0, (g - 4) * (1 - 0.85 * this.play.sunk(performance.now())));
  }
  private moved(): void {
    const him = this.link.him?.();
    if (!him || this.covered) return;
    const x = him.x;
    if (him.mode === 'carried') this.play.cancel();
    if (him.mode === 'walk' && this.lastX !== undefined) {
      this.walked += Math.abs(x - this.lastX);
      if (this.walked >= STEP) {
        this.walked %= STEP;
        this.foot = 1 - this.foot;
        const dir = Math.sign(x - this.lastX) || 1, at = x + dir * 5;
        if (this.kind === 'snow') {
          this.pile.dent(at - this.origin.x, 3.4, 3.2 + this.foot);
          const h = this.topAt(at) ?? 0;
          if (h > 6) this.puff(at - dir * 4, this.origin.y - h, 2, -dir * 45, -28, 1.7);
        } else {
          this.ripple(at, 0.9);
          this.splash(at, 95, 3, dir * 22);
        }
        this.dirty = true;
      }
    }
    this.lastX = x;
    if (this.kind === 'rain') this.dirty = true; // the umbrella goes with him
    this.wake();
  }
  private land(v: number): void {
    const x = this.link.him?.()?.x ?? 0;
    if (this.kind === 'snow') for (const t of this.pile.stomp(x - this.origin.x, v)) this.throw(t, true);
    if (this.kind === 'snow') this.play.landed(x - this.origin.x, v);
    else {
      this.ripple(x, -v / 26);
      this.splash(x, v * 0.95, Math.round(clamp(v / 9, 10, 44)));
    }
    this.rise = -v * 0.25;
    this.dirty = true;
    this.wake();
    this.o.landed(this.kind, v);
  }
  private place(dt: number): void {
    const him = this.link.him?.();
    if (!him) return;
    const to = this.goal(him);
    // At rest and off by less than half a pixel, as when it snows on: there at once. The spring would take
    // several pictures for it, after every flake, and never quite arrive.
    const there = him.mode === 'stand' && Math.abs(to - this.lift) < 0.5 && Math.abs(this.rise) < 2;
    if (there || him.mode === 'fall' || him.mode === 'carried') {
      this.lift = to;
      this.rise = 0;
    } else for (let i = 0; i < 3; i++) {
      // A damped spring: his weight follows the ground without a jolt.
      this.rise += ((to - this.lift) * 420 - this.rise * 34) * (dt / 3);
      this.lift += this.rise * (dt / 3);
    }
    const x = him.x, slope = him.mode === 'walk' && this.kind === 'snow' ? Math.atan(((this.topAt(x + 10) ?? 0) - (this.topAt(x - 10) ?? 0)) / 20) : 0;
    this.lean += (clamp(-slope * 0.8, -0.26, 0.26) - this.lean) * Math.min(1, dt * 9);
    him.el.style.setProperty('--on-snow', `${(-this.lift).toFixed(2)}px`);
    him.el.style.setProperty('--lean', `${this.lean.toFixed(3)}rad`);
  }

  /* ----- the pointer: a click, a long press, and drawing it along the snow ----- */
  private onSnow(x: number, y: number): boolean {
    return this.kind === 'snow' && !this.covered && x > this.origin.x && x < this.origin.x + this.width && y < this.origin.y + LAP && y > this.origin.y - Math.max(12, (this.topAt(x) ?? 0) + 10);
  }
  private readonly onDown = (e: PointerEvent): void => {
    const on = e.target === this.hit;
    // Pressed on something of its own (a button, a word, him): that has the pointer until it lets go.
    if (e.button !== 0 || this.kind !== 'snow' || (!on && (e.target as Element).closest?.('button, a, input, textarea, [role], .composer, .roamer-layer'))) return;
    this.press = { x: e.clientX, on, at: e.clientX, since: performance.now(), half: REACH };
    if (on) this.crack(e.clientX, e.clientX);
  };
  private readonly onMove = (e: PointerEvent): void => {
    const p = this.press;
    if (!p) return;
    if (!(e.buttons & 1)) return this.onUp();
    const on = this.onSnow(e.clientX, e.clientY);
    if (on && (!p.on || Math.abs(e.clientX - p.at) >= ALONG)) {
      this.crack(p.on ? p.at : e.clientX, e.clientX);
      p.at = e.clientX;
      p.half = REACH;
    }
    if (Math.abs(p.x - e.clientX) > 2 || on !== p.on) p.since = performance.now();
    p.x = e.clientX;
    p.on = on;
  };
  private readonly onUp = (): void => void (this.press = undefined);
  /** All of it between two places of the pointer: a quick move leaves nothing standing in between. */
  private crack(from: number, to: number, half?: number): void {
    const steps = Math.max(1, Math.ceil(Math.abs(to - from) / 16)), was = this.pile.h.slice(), n = was.length;
    for (let i = 1; i <= steps; i++) for (const t of this.pile.crack(from + ((to - from) * i) / steps - this.origin.x, half)) this.throw(t);
    // What is gone now comes down as it was: every stretch of it in one piece.
    for (let i = 0; i < n; i++) {
      if (was[i] - this.pile.h[i] < 0.6) continue;
      let j = i;
      while (j < n && was[j] - this.pile.h[j] >= 0.6) j++;
      this.drop(was, this.pile.h, i, j, { push: ((to - from) / steps) * 1.5 });
      i = j;
    }
    // Last: the pieces above took their part of the angel along.
    this.play.broke((c) => was[c] - this.pile.h[c] > 0.6, ((to - from) / steps) * 1.5);
    this.dirty = true;
    this.wake();
  }
  /** He plays in it by himself. @returns what he does, or undefined when there is no snow or no room for it */
  amuse(only?: Play): Play | undefined {
    const him = this.link.him?.();
    if (this.kind !== 'snow' || !this.running || this.left || this.covered || this.press || him?.mode !== 'stand') return undefined;
    return this.play.begin(performance.now(), only);
  }
  private throw(t: Thrown, ball = false): void {
    if (this.bits.length > 600) return;
    const lump = t.lump ? { lump: true, off: true, turn: rand(0, 6.3), spin: rand(-5, 5) } : {};
    this.bits.push({ x: this.origin.x + t.x, y: this.origin.y - t.up, vx: t.vx, vy: t.vy, r: t.r, life: rand(0.45, 1), ball, ...lump });
  }
  private puff(x: number, y: number, k: number, vx = 0, vy = 0, r = 2.6): void {
    for (let i = 0; i < k && this.bits.length < 400; i++) this.bits.push({ x: x + rand(-4, 4), y: y + rand(-4, 4), vx: vx + rand(-90, 90), vy: vy + rand(-150, 10), r: rand(0.8, r), life: rand(0.45, 0.95) });
  }

  /* ----- water ----- */
  private ripple(x: number, v: number): void {
    const c = Math.round((x - this.origin.x) / 4);
    for (let i = c - 3; i <= c + 3; i++) if (this.pull[i] !== undefined) this.pull[i] += v * 26 * Math.cos(((i - c) / 3.5) * (Math.PI / 2));
    this.wet = 3;
    this.wake();
  }
  /** Thunder: the whole film trembles. */
  tremble(k: number): void {
    for (let i = 0; i < this.pull.length; i++) this.pull[i] += rand(-9, 9) * k;
    this.wet = 3;
    this.wake();
  }
  private splash(x: number, v: number, k: number, push = 0): void {
    for (let i = 0; i < k; i++) {
      const a = rand(0.85, 1.4), q = v * rand(0.45, 1), s = i % 2 ? 1 : -1;
      this.bits.push({ x: x + s * rand(3, 9), y: this.origin.y - 3, vx: s * Math.cos(a) * q + push, vy: -Math.sin(a) * q, r: rand(0.7, 1.9), life: 1.1, water: true });
    }
    this.wake();
  }
  private waves(dt: number): void {
    // The wave equation: each cell is pulled to its neighbours, back to level, and loses speed.
    const { sea, pull } = this, m = sea.length, step = dt / 4;
    let live = 0;
    for (let s = 0; s < 4; s++) {
      for (let i = 0; i < m; i++) pull[i] += ((sea[Math.max(0, i - 1)] + sea[Math.min(m - 1, i + 1)] - 2 * sea[i]) * 1500 - sea[i] * 26 - pull[i] * 2.6) * step;
      for (let i = 0; i < m; i++) live = Math.max(live, Math.abs((sea[i] = clamp(sea[i] + pull[i] * step, -this.film + 0.6, 15))));
    }
    this.wet = live > 0.12 || this.wet > 2.6 ? this.wet - dt * 0.4 : 0;
    if (this.wet <= 0) {
      this.wet = 0;
      sea.fill(0);
      pull.fill(0);
    }
    this.dirty = true;
  }

  /* ----- the loop: only while something moves ----- */
  private wake(): void {
    if (this.raf) return;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.frame);
  }
  private readonly frame = (now: number): void => {
    const dt = Math.min(0.04, (now - this.last) / 1000);
    this.last = now;
    this.frames++;
    const p = this.press, half = p?.on ? REACH + Math.floor(Math.min(WIDER, (now - p.since) / 45) / BITE) * BITE : 0;
    if (p && half > p.half) {
      p.half = half;
      this.crack(p.x, p.x, half);
    }
    if (this.pile.sliding > 0) {
      this.pile.slide(dt);
      this.dirty = true;
    }
    if (this.play.live) this.play.frame(now);
    if (this.wet) this.waves(dt);
    const { x: left, y: edge } = this.origin;
    for (const b of this.bits) {
      // Powder is slowed by the air; drops and clumps mostly fall free.
      b.vy += (b.water || b.ball || b.thrown ? G : b.lump ? SNOW_G : 620) * dt;
      b.vx *= 1 - (b.thrown ? 0 : b.water ? 0.3 : b.ball || b.lump ? 0.8 : 1.6) * dt;
      b.x += b.vx * dt;
      b.y += b.vy * dt;
      if (b.thrown) {
        b.turn! += b.spin! * dt;
        const x = b.x - left, top = this.left || x < 0 || x > this.width ? -99 : this.pile.at(x);
        if (b.vy > 0 && top > 0 && b.y > edge - top) {
          b.life = 0;
          this.pile.give(x, 7, Math.PI * b.r ** 2);
          this.puff(b.x, edge - top, 7, b.vx * 0.15, -45, 2);
          this.dirty = true;
        } else if (b.y > edge + this.below + b.r * 2) b.life = 0;
        continue;
      }
      if (b.lump) {
        b.turn! += b.spin! * dt;
        if (b.y > edge + this.below + b.r * 2) b.life = 0;
        continue;
      }
      b.life -= dt;
      if (b.off || b.vy <= 0 || b.x < left || b.x > left + this.width) continue;
      if (b.water && b.y > edge - 4 && b.y < edge + 14) {
        b.life = 0;
        this.ripple(b.x, -0.12 * b.r);
      } else if (b.ball && this.pile.at(b.x - left) > 0 && b.y > edge - this.pile.at(b.x - left)) {
        b.life = 0;
        this.pile.h[Math.floor((b.x - left) / COL)] += b.r * 0.5;
        this.dirty = true;
      }
    }
    this.bits = this.bits.filter((b) => b.life > 0);
    if (this.dirty) {
      this.drawGround();
      this.outline();
      this.o.shape();
      this.dirty = false;
    }
    this.drawBits();
    if (!this.left) this.place(dt);
    const moving = this.bits.length || this.play.live || this.press?.on || this.pile.sliding > 0 || this.wet || (!this.left && Math.abs(this.lift - this.goal(this.link.him?.())) > 0.15) || Math.abs(this.rise) > 2;
    if (this.raf !== -1) this.raf = moving ? requestAnimationFrame(this.frame) : 0;
  };

  /* ----- drawing ----- */
  /** Where a click lands on snow: its outline, not the box around it. */
  private outline(): void {
    if (this.kind !== 'snow' || this.pile.amount < 0.06) return void (this.hit.style.display = 'none');
    const frame = this.root.getBoundingClientRect(), pts = [`${OVER}px ${TALL + this.round}px`], n = this.pile.h.length;
    for (let i = OVER / COL; i < n - OVER / COL; i += i < 12 || i > n - 14 ? 1 : 4) pts.push(`${i * COL}px ${Math.min(TALL + this.floor(i * COL), this.surface(i, this.pile.h[i]) - 1).toFixed(1)}px`);
    pts.push(`${this.width - OVER}px ${TALL + this.round}px`);
    for (let i = n - OVER / COL - 1; i >= OVER / COL; i -= i < 12 || i > n - 14 ? 1 : 8) pts.push(`${i * COL}px ${(TALL + this.floor(i * COL)).toFixed(1)}px`);
    this.hit.style.cssText = `left:${this.origin.x - frame.left}px;top:${this.origin.y - TALL - frame.top}px;width:${this.width}px;height:${TALL + this.round}px;clip-path:polygon(${pts.join(',')})`;
  }
  private path(): void {
    const { d } = this, { h } = this.pile, n = h.length;
    // Finer at the ends, where it goes down with the box's round corners.
    const first = OVER / COL, last = n - 1 - first, step = (i: number): number => (i < 14 || i > n - 16 ? 1 : 2);
    d.beginPath();
    // A soft lip at either end: it leans over the round corner and closes on the box's side.
    const lip = (side: 1 | -1): number => clamp(h[side > 0 ? last - 4 : first + 4] / 14, 0, 1);
    const [a, b] = [first + 1, last - 1], [l, r] = [lip(-1), lip(1)], end = TALL + REST + this.round;
    d.moveTo(OVER + 0.4, end + 1.5 * l);
    d.bezierCurveTo(OVER - 2.2 * l, end - 3 * l, a * COL - 2.4 * l, this.surface(a, h[a]) + 4 * l, a * COL, this.surface(a, h[a]));
    for (let i = a; i < b; i += step(i)) {
      const j = Math.min(b, i + step(i));
      d.quadraticCurveTo(i * COL, this.surface(i, h[i]), ((i + j) * COL) / 2, (this.surface(i, h[i]) + this.surface(j, h[j])) / 2);
    }
    d.lineTo(b * COL, this.surface(b, h[b]));
    d.bezierCurveTo(b * COL + 2.4 * r, this.surface(b, h[b]) + 4 * r, this.width - OVER + 2.2 * r, end - 3 * r, this.width - OVER - 0.4, end + 1.5 * r);
    // Back along the round corner itself.
    for (let e = 0.5; this.width - OVER - e > b * COL; e += 0.5) d.lineTo(this.width - OVER - e, TALL + REST + corner(e, this.round));
    // It hangs over the box's edge a little.
    for (let i = b; i >= a; i -= step(i)) d.lineTo(i * COL, this.base(i, h[i]));
    for (let e = a * COL - OVER; e > 0; e -= 0.5) d.lineTo(OVER + e, TALL + REST + corner(e, this.round));
    d.closePath();
  }
  /** How far snow of this height hangs over the edge there: not at all while it is thin. */
  private lap(i: number, h: number): number {
    return LAP * (0.55 + 0.3 * Math.sin((i * COL) / 43) + 0.15 * Math.sin((i * COL) / 19 + 2)) * clamp((h - 2) / 9, 0, 1) * clamp((Math.min(i * COL, this.width - i * COL) - OVER) / 30, 0, 1);
  }
  /** Light from above, soft blue hollows between the humps, and the grain: painted again only for another width or theme. */
  private texture(): HTMLCanvasElement {
    const day = this.o.light(), r = Math.min(2, devicePixelRatio || 1), key = `${this.width} ${r} ${day}`;
    if (key === this.snowFor) return this.snow;
    this.snowFor = key;
    const h = TALL + UNDER, d = this.snow.getContext('2d')!;
    this.snow.width = this.width * r;
    this.snow.height = h * r;
    d.setTransform(r, 0, 0, r, 0, 0);
    const g = d.createLinearGradient(0, TALL - PEAK, 0, TALL + LAP);
    g.addColorStop(0, day ? '#ffffff' : '#f4f4f3');
    g.addColorStop(0.5, day ? '#eaf1fa' : '#e6e7e9');
    g.addColorStop(1, day ? '#b9cbe3' : '#bcc3ce');
    d.fillStyle = g;
    d.fillRect(0, 0, this.width, h);
    for (let x = 40; x < this.width; x += 118) {
      const s = d.createRadialGradient(x, TALL + 2, 2, x, TALL + 2, 52);
      s.addColorStop(0, 'rgba(130,146,174,.2)');
      s.addColorStop(1, 'rgba(126,150,190,0)');
      d.fillStyle = s;
      d.fillRect(x - 60, TALL - 40, 120, 60);
    }
    d.fillStyle = d.createPattern(this.grain, 'repeat')!;
    d.fillRect(0, 0, this.width, h);
    return this.snow;
  }
  private drawGround(): void {
    const { d } = this;
    d.clearRect(0, 0, this.width, TALL + UNDER);
    if (this.covered) return;
    if (this.kind === 'rain') return this.sea.length ? this.drawWater() : undefined;
    const most = Math.max(...this.pile.h);
    if (most < 0.3) return;
    const day = this.o.light();
    this.play.behind(d, TALL, performance.now());
    // The shadow under it: the same outline a little lower, without a blur to work out in every frame.
    d.save();
    d.globalAlpha = Math.min(1, most / 6);
    for (const [y, a] of [[1, 0.2], [2, 0.13], [3, 0.07]]) {
      d.setTransform(1, 0, 0, 1, 0, 0);
      const r = this.drift.width / this.width;
      d.setTransform(r, 0, 0, r, 0, y * r);
      this.path();
      d.fillStyle = day ? `rgba(60,84,120,${a})` : `rgba(0,0,0,${a * 1.5})`;
      d.fill();
    }
    d.restore();
    d.save();
    this.path();
    d.clip();
    d.drawImage(this.texture(), 0, 0, this.width, TALL + UNDER);
    this.play.imprint(d, TALL);
    d.restore();
    if (!day) return;
    this.path();
    d.strokeStyle = 'rgba(108,138,180,.55)';
    d.lineWidth = 1;
    d.stroke();
  }
  /** The water lies on the box's edge, follows its round corners and thins out to both ends. */
  private drawWater(): void {
    const { d, sea, film, width: w } = this, from = OVER + 1.5, to = w - OVER - 1.5, end = sea.length - 1, pts: [number, number, number][] = [];
    for (let x = from; ; x = Math.min(to, x + (x < from + 26 || x > to - 26 ? 1 : 4))) {
      const e = Math.min(x - from, to - x), k = e >= 24 ? 1 : Math.sin((Math.PI / 2) * (e / 24)) ** 0.8, c = clamp((x / w) * end, 0, end), i = Math.floor(c), wave = sea[i] + ((sea[i + 1] ?? sea[i]) - sea[i]) * (c - i);
      pts.push([x, TALL + this.floor(x) + 0.5, Math.max(0, film + wave) * k]);
      if (x >= to) break;
    }
    const top = (): void => {
      d.beginPath();
      pts.forEach(([x, y, t], i) => (i ? d.lineTo(x, y - t) : d.moveTo(x, y - t)));
    };
    top();
    for (let i = pts.length - 1; i >= 0; i--) d.lineTo(pts[i][0], pts[i][1] + 0.6);
    d.closePath();
    const day = this.o.light(), g = d.createLinearGradient(0, TALL - film - 1, 0, TALL + 3);
    g.addColorStop(0, day ? 'rgba(120,160,206,.55)' : 'rgba(188,212,238,.42)');
    g.addColorStop(1, day ? 'rgba(96,138,188,.3)' : 'rgba(110,142,180,.2)');
    d.fillStyle = g;
    d.fill();
    // Light on the surface, strongest in the middle and gone at the ends.
    const l = d.createLinearGradient(from, 0, to, 0), c = day ? '70,110,162' : '232,243,255';
    for (const [at, v] of [[0, 0], [0.03, 0.25], [0.18, 0.5], [0.34, 0.32], [0.52, 0.62], [0.7, 0.34], [0.86, 0.52], [0.97, 0.22], [1, 0]]) l.addColorStop(at, `rgba(${c},${v})`);
    top();
    d.strokeStyle = l;
    d.lineWidth = 0.9;
    d.stroke();
  }
  private wiped: [number, number, number, number] | undefined;
  private drawBits(): void {
    const { f } = this, frame = this.root.getBoundingClientRect(), day = this.o.light();
    // Only where something was drawn is wiped, and with nothing in the air the layer is not there at all.
    if (this.wiped) f.clearRect(...this.wiped);
    this.wiped = undefined;
    const none = !this.bits.length;
    if (none !== this.fx.hidden) this.fx.hidden = none;
    if (none) return;
    let [l, t, rt, bt] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const b of this.bits) {
      const q = b.r * 2.6 + 2;
      l = Math.min(l, b.x - q);
      t = Math.min(t, b.y - q);
      rt = Math.max(rt, b.x + q);
      bt = Math.max(bt, b.y + q);
    }
    this.wiped = [l - frame.left, t - (this.origin.y - FX.up), rt - l, bt - t];
    f.save();
    f.translate(-frame.left, -(this.origin.y - FX.up));
    for (const b of this.bits) {
      f.globalAlpha = clamp(b.life / 0.35, 0, 1);
      f.fillStyle = b.water ? (day ? '#4f7fb8' : '#c4defa') : day ? '#a9bfdf' : '#f1f4f8';
      if (b.thrown) {
        snowball(f, b.x, b.y, b.r, b.turn!, day);
        continue;
      }
      if (b.lump) {
        lump(f, b, day);
        continue;
      }
      f.beginPath();
      // A flying drop is drawn out along its way.
      if (b.water) f.ellipse(b.x, b.y, b.r * (1 + Math.min(1.4, Math.hypot(b.vx, b.vy) / 260)), b.r * 0.8, Math.atan2(b.vy, b.vx), 0, 7);
      else f.arc(b.x, b.y, b.r, 0, 7);
      f.fill();
    }
    f.restore();
  }
}

/** A broken piece of snow: round, a little uneven, and lit from above whichever way it has turned. */
function lump(f: CanvasRenderingContext2D, b: Bit, day: boolean): void {
  const g = f.createLinearGradient(0, b.y - b.r, 0, b.y + b.r);
  g.addColorStop(0, day ? '#fdfeff' : '#f6f7f8');
  g.addColorStop(1, day ? '#a9bfdf' : '#b4bcc9');
  f.fillStyle = g;
  const at = Array.from({ length: 8 }, (_, i) => {
    const a = b.turn! + (i / 8) * Math.PI * 2, r = b.r * (1 + 0.13 * Math.sin(i * 2.4 + b.r * 9));
    return [b.x + Math.cos(a) * r, b.y + Math.sin(a) * r];
  });
  f.beginPath();
  at.forEach(([x, y], i) => {
    const [nx, ny] = at[(i + 1) % 8], mx = (x + nx) / 2, my = (y + ny) / 2;
    if (!i) f.moveTo((at[7][0] + x) / 2, (at[7][1] + y) / 2);
    f.quadraticCurveTo(x, y, mx, my);
  });
  f.closePath();
  f.fill();
  if (!day) return;
  f.strokeStyle = 'rgba(108,138,180,.5)';
  f.lineWidth = 0.7;
  f.stroke();
}
function size(c: HTMLCanvasElement, g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  c.width = w * r;
  c.height = h * r;
  c.style.cssText = `left:${x}px;top:${y}px;width:${w}px;height:${h}px`;
  g.setTransform(r, 0, 0, r, 0, 0);
}
function grain(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  for (let i = 0; i < 900; i++) {
    g.fillStyle = Math.random() < 0.55 ? 'rgba(96,116,150,.13)' : 'rgba(255,255,255,.7)';
    g.fillRect(Math.random() * 128, Math.random() * 128, 1, 1);
  }
  return c;
}
