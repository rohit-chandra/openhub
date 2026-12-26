/**
 * The snow on the message box, as a height for each 2 px column. Pure code: how it piles up, slides,
 * takes a footprint, a landing, or breaks under the pointer. Drawing it is `ground.ts`.
 */
export const COL = 2;
/** The deepest it gets, and the room above that a landing may push it up to. */
export const PEAK = 34;
const MOST = 70;
/** It starts bare, and a full drift takes about ten minutes. */
const PX_PER_S = PEAK / 600;
/** The ends, where the box's corners are: snow rounds off there, and none stays on the last, steep bit. */
const END = 32;
const BARE = 1;
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));

/** How far a round corner of radius `r` lies under the top edge, `e` px from the side. */
export const corner = (e: number, r: number): number => (e >= r ? 0 : r - Math.sqrt(Math.max(0, r ** 2 - (r - Math.max(0, e)) ** 2)));

export interface Thrown {
  /** px from the pile's left end, and above the box. */
  x: number;
  up: number;
  vx: number;
  vy: number;
  r: number;
  /** A piece that broke off: it falls past the box, out of the view. */
  lump?: boolean;
}

export class Pile {
  h: number[] = [];
  want: number[] = [];
  private owed = 0;
  /** Slopes still slide for this many seconds. */
  sliding = 0;

  constructor(private readonly random: () => number = Math.random) {}
  private rand(a: number, b: number): number {
    return a + this.random() * (b - a);
  }
  get width(): number {
    return this.h.length * COL;
  }
  /** The view was resized: the same snow over the new width. */
  resize(width: number, over = 0): void {
    const n = Math.max(8, Math.floor(width / COL)), old = this.h;
    this.want = Array.from({ length: n }, (_, i) => {
      const x = i * COL, side = Math.min(x, width - x) - over - BARE;
      // Nothing holds on the steep end of the corner.
      const round = side <= 0 ? 0 : side >= END ? 1 : Math.max(0, 1 - ((END - side) / END) ** 2) ** 0.72;
      return clamp(0.8 + 0.12 * Math.sin(x / 71 + 1.3) + 0.07 * Math.sin(x / 37 + 4.1) + 0.03 * Math.sin(x / 17 + 2.2), 0.6, 1) * PEAK * round;
    });
    this.h = Array.from({ length: n }, (_, i) => {
      if (!old.length || !this.want[i]) return 0;
      const at = (i / (n - 1)) * (old.length - 1), a = Math.floor(at);
      return old[a] + ((old[a + 1] ?? old[a]) - old[a]) * (at - a);
    });
  }
  /** 0 bare, 1 a full drift. */
  get amount(): number {
    return this.h.reduce((s, v) => s + v, 0) / (this.want.reduce((s, v) => s + v, 0) || 1);
  }
  at(x: number): number {
    return this.h[clamp(Math.floor(x / COL), 0, this.h.length - 1)] ?? 0;
  }
  /** The ground under both feet. */
  under(x: number): number {
    let t = 0;
    for (let i = -9; i <= 9; i += 3) t += this.at(x + i);
    return t / 7;
  }

  /** Flake by flake; nothing else ever adds snow. */
  fall(seconds: number): void {
    const { h, want } = this, n = h.length;
    this.owed += PX_PER_S * this.width * seconds;
    while (this.owed > 0) {
      const size = this.rand(1.4, 4.4);
      this.owed -= size;
      const c = Math.floor(this.random() * n);
      if (!want[c]) continue;
      // Less stays where it is already deep; a little more in a hollow, out of the wind.
      const near = ((h[c - 9] ?? 0) + (h[c + 9] ?? 0)) / 2;
      const stays = 1 - h[c] / want[c] + (h[c] < near - 2 ? 0.25 : 0);
      if (this.random() > stays * 1.6) continue;
      // A flake settles over a few px: no column ever jumps.
      const w = size > 3 ? 5 : 3, sum = w + 1;
      for (let i = -w; i <= w; i++) if (want[c + i]) h[c + i] += (size / COL) * ((1 - Math.abs(i) / (w + 1)) / sum);
    }
    // Fresh snow evens out its own small bumps.
    for (let i = 1; i < n - 1; i++) {
      const m = (h[i - 1] + h[i + 1]) / 2 - h[i];
      if (Math.abs(m) < 1.6) h[i] += m * 0.12;
    }
  }
  /** Snow is taken from around a place, most from its middle, and never all of it. @returns how much, px² */
  take(x: number, half: number, much: number): number {
    const c = Math.floor(x / COL), reach = Math.ceil(half / COL), share = (i: number): number => 0.5 + 0.5 * Math.cos((Math.PI * (i - c)) / (reach + 1));
    let sum = 0;
    for (let i = c - reach; i <= c + reach; i++) if (this.h[i] > 0) sum += this.h[i] * share(i) * COL;
    if (sum <= 0) return 0;
    const k = Math.min(0.9, much / sum);
    for (let i = c - reach; i <= c + reach; i++) if (this.h[i] > 0) this.h[i] -= this.h[i] * share(i) * k;
    return k * sum;
  }
  /** A ball of snow comes down: its snow is a small heap, which slides flat. */
  give(x: number, half: number, much: number): void {
    const c = Math.floor(x / COL), reach = Math.ceil(half / COL);
    let sum = 0;
    for (let i = c - reach; i <= c + reach; i++) if (this.h[i] !== undefined) sum += 1 + Math.cos((Math.PI * (i - c)) / (reach + 1));
    for (let i = c - reach; i <= c + reach; i++) if (this.h[i] !== undefined) this.h[i] = Math.min(MOST, this.h[i] + (much / COL) * ((1 + Math.cos((Math.PI * (i - c)) / (reach + 1))) / sum));
    this.sliding = Math.max(this.sliding, 0.8);
  }
  /** A footprint. */
  dent(x: number, wide: number, deep: number): void {
    const c = Math.floor(x / COL), w = Math.ceil((wide * 1.6) / COL);
    for (let i = c - w; i <= c + w; i++) if (this.h[i] > 4) this.h[i] = Math.max(4, this.h[i] - deep * Math.exp(-((((i - c) * COL) / wide) ** 2)));
  }
  /**
   * The pointer is pressed on it: the snow there breaks off, and only that. Lumps fall, powder flies.
   * Called again while the button is held, a little wider each time.
   * @param half how far it reaches on either side, px
   */
  crack(x: number, half = 24): Thrown[] {
    const c = Math.floor(x / COL), reach = Math.ceil(half / COL), out: Thrown[] = [];
    let loose = 0;
    for (let i = c - reach; i <= c + reach; i++) {
      const was = this.h[i];
      if (!(was > 0)) continue;
      const q = Math.abs(i - c) / reach, left = was - was * (q < 0.55 ? 1 : 1 - ((q - 0.55) / 0.45) ** 2);
      loose += (was - left) * COL;
      this.h[i] = left;
      if (was - left > 3 && i % 3 === 0) out.push({ x: i * COL + this.rand(-3, 3), up: was * this.rand(0.3, 0.9), vx: (i - c) * 3 + this.rand(-60, 60), vy: this.rand(-150, -10), r: this.rand(0.8, 2.4) });
      // Crumbs; most of it falls in one piece (`ground.ts`).
      while (loose > 70) {
        const r = this.rand(1.8, 4);
        loose -= r * r * 11;
        out.push({ x: i * COL + this.rand(-8, 4), up: Math.max(r * 0.6, was * this.rand(0.15, 0.85)), vx: (i - c) * 1.6 + this.rand(-16, 16), vy: this.rand(-50, 10), r, lump: true });
      }
    }
    this.sliding = 1.2;
    return out;
  }
  /**
   * He lands with speed v (px/s): a hollow under him; part of what was there is pressed, part is
   * pushed up as a rim, part flies off.
   */
  stomp(x: number, v: number): Thrown[] {
    const { h } = this, was = this.at(x), out: Thrown[] = [];
    if (was < 4) return out;
    const drop = (v * v) / 2800, deep = Math.min(was * 0.86, 3 + drop * 0.24), half = 15 + drop * 0.05, c = Math.floor(x / COL), reach = Math.ceil((half * 1.7) / COL);
    let moved = 0;
    for (let i = c - reach; i <= c + reach; i++) {
      if (!(h[i] > 0)) continue;
      const q = Math.abs((i - c) * COL) / half, cut = Math.min(h[i] - 2, deep * (q < 0.75 ? 1 : Math.max(0, 1 - (q - 0.75) / 0.75) ** 1.5));
      if (cut > 0) {
        h[i] -= cut;
        moved += cut * COL;
      }
    }
    const rim = half * 1.95, soft = 12, share = (moved * 0.45) / 2 / (soft * Math.sqrt(Math.PI));
    for (let i = 0; i < h.length; i++) for (const s of [-1, 1]) {
      const dx = i * COL - (c * COL + s * rim);
      if (Math.abs(dx) < 38 && h[i] > 0) h[i] = Math.min(MOST, h[i] + share * Math.exp(-((dx / soft) ** 2)));
    }
    for (let k = Math.round(clamp((moved * 0.25) / 5, 4, 50)); k > 0; k--) {
      const s = this.random() < 0.5 ? -1 : 1, a = this.rand(0.6, 1.3), q = v * this.rand(0.16, 0.5);
      out.push({ x: x + s * this.rand(half * 0.5, half), up: was, vx: s * Math.cos(a) * q, vy: -Math.sin(a) * q, r: this.rand(0.8, 3.1) });
    }
    this.sliding = 1.6;
    return out;
  }
  /** Fresh snow holds up to about 40 degrees; steeper, it slides until it does not. */
  slide(dt: number): void {
    const { h } = this, most = COL * 0.85, w = this.width;
    let live = false;
    for (let k = 0; k < 3; k++) for (let i = 1; i < h.length; i++) {
      const g = h[i] - h[i - 1];
      if (Math.abs(g) <= most || Math.min(h[i], h[i - 1]) <= 0.5 || i * COL <= 26 || i * COL >= w - 26) continue;
      const m = (Math.abs(g) - most) * Math.min(0.24, dt * 5) * Math.sign(g);
      h[i] -= m;
      h[i - 1] += m;
      live = true;
    }
    this.sliding = live ? Math.max(0, this.sliding - dt) : 0;
  }
  clear(): void {
    this.h.fill(0);
  }
}
