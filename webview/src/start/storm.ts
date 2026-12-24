/* Clouds, and lightning now and then. */
const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const maps: Record<string, string> = {};
/** Cloud as summed noise, repeating sideways so that it can drift for ever. */
export function clouds(tint: string, lift = 0.44): string {
  const key = tint + lift; if (maps[key]) return maps[key];
  const w = 512, h = 150, c = document.createElement('canvas'); c.width = w; c.height = h;
  const g = c.getContext('2d')!, im = g.createImageData(w, h), lat = Array.from({ length: 4096 }, () => Math.random()), rgb = tint.split(',').map(Number);
  const val = (x: number, y: number, p: number): number => { const a = Math.floor(x), b = Math.floor(y), u = x - a, v = y - b, s = u * u * (3 - 2 * u), t = v * v * (3 - 2 * v), q = (i: number, j: number): number => lat[((((i % p) + p) % p) + j * 67 + p * 31) & 4095]; return (q(a, b) * (1 - s) + q(a + 1, b) * s) * (1 - t) + (q(a, b + 1) * (1 - s) + q(a + 1, b + 1) * s) * t; };
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    let n = 0, amp = 0.5, p = 5; for (let o = 0; o < 6; o++) { n += amp * val((x / w) * p, (y / h) * p * 0.62 + o * 3, p); p *= 2; amp *= 0.52; }
    const fall = 1 - y / h, a = Math.max(0, Math.min(1, (n - lift + fall * 0.16) * 3.1)) * Math.min(1, fall * 2.1), k = 0.72 + n * 0.5, i = (y * w + x) * 4;
    im.data[i] = rgb[0] * k; im.data[i + 1] = rgb[1] * k; im.data[i + 2] = rgb[2] * k; im.data[i + 3] = a * 255;
  }
  g.putImageData(im, 0, 0); return (maps[key] = c.toDataURL());
}
/** A bolt: a channel that feels its way down in short steps, and side branches that die out. */
function bolt(w: number, h: number, x0: number): HTMLCanvasElement {
  const c = document.createElement('canvas'), q = 2; c.width = w * q; c.height = h * q; c.className = 'bolt';
  const g = c.getContext('2d')!; g.scale(q, q); g.lineCap = g.lineJoin = 'round';
  const paths: [number[][], number, number][] = [];
  const walk = (x: number, y: number, a: number, reach: number, wide: number, depth: number): void => {
    const p = [[x, y]]; let gone = 0;
    while (gone < reach && y < h) { const s = rand(3, 13); a += rand(-0.8, 0.8); a += (Math.PI / 2 - a) * (depth ? 0.12 : 0.3); x += Math.cos(a) * s; y += Math.sin(a) * s; gone += s; p.push([x, y]); if (depth < 3 && Math.random() < (depth ? 0.05 : 0.085)) walk(x, y, a + rand(0.4, 1.05) * (Math.random() < 0.5 ? -1 : 1), reach * rand(0.12, 0.36) * (1 - (y / h) * 0.4), wide * 0.45, depth + 1); }
    paths.push([p, wide, depth]);
  };
  walk(x0, h * 0.07, Math.PI / 2, h * rand(1.2, 1.6), 1.7, 0);
  for (const [glow, k] of [[13, 0.16], [5, 0.4], [0, 1]]) for (const [p, wide, depth] of paths) {
    g.beginPath(); p.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    const dim = [1, 0.5, 0.3, 0.2][depth]; g.strokeStyle = glow ? `rgba(150,170,255,${k * dim})` : `rgba(244,246,255,${dim})`; g.lineWidth = wide * (glow ? 1 + glow * 0.5 : 0.7); g.stroke();
  }
  return c;
}
/** Two strokes down one channel and a glow that dies away. Never more than two flashes in a second. */
export const LIGHT: [number, number][] = [[0, 0], [0.03, 1], [0.13, 0.22], [0.2, 0.12], [0.24, 0.72], [0.36, 0.3], [0.62, 0.1], [1, 0]];
export const MS = 620;
const level = (u: number): number => { for (let i = 1; i < LIGHT.length; i++) if (u <= LIGHT[i][0]) { const [a, p] = LIGHT[i - 1], [b, q] = LIGHT[i]; return p + ((u - a) / (b - a)) * (q - p); } return 0; };
const frames = (k: number): Keyframe[] => LIGHT.map(([offset, v]) => ({ offset, opacity: v * k }));

export interface Strike {
  near: boolean;
  /** Milliseconds until the thunder: sound covers a kilometre in about three seconds. */
  delay: number;
}
/** Lightning at random, at least eight seconds apart, beside the words and never bright over them. */
export class Storm {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private pulses: { t0: number; k: number }[] = [];
  private sky: HTMLElement | undefined;
  constructor(
    private readonly awake: () => boolean,
    private readonly onStrike: (s: Strike) => void,
  ) {}
  run(sky: HTMLElement): void {
    this.sky = sky;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => {
      if (this.awake()) this.strike();
      if (this.sky) this.run(this.sky);
    }, Math.min(45_000, Math.max(8000, -Math.log(1 - Math.random()) * 15_000)));
  }
  stop(): void {
    clearTimeout(this.timer);
    this.sky = undefined;
  }
  /** How bright the air is at this moment, 0..1. */
  light(now: number): number {
    return this.pulses.reduce((s, p) => s + (now - p.t0 < MS ? p.k * level((now - p.t0) / MS) : 0), 0);
  }
  strike(near = Math.random() < 0.45): void {
    const sky = this.sky;
    const lit = sky?.querySelector<HTMLElement>('.cloud.lit');
    const air = sky?.querySelector<HTMLElement>('.air');
    if (!sky || !lit || !air) return;
    const w = sky.clientWidth, x = Math.random() < 0.5 ? rand(0.08, 0.27) * w : rand(0.73, 0.93) * w;
    for (const e of [lit, air]) e.style.setProperty('--x', `${(x / w) * 100}%`);
    lit.animate(frames(near ? 0.8 : 0.6), { duration: MS });
    air.animate(frames(near ? 0.7 : 0.3), { duration: MS });
    if (near) {
      const b = bolt(w, sky.clientHeight * 0.9, x);
      sky.append(b);
      b.animate(frames(0.9), { duration: MS, fill: 'forwards' }).onfinish = () => b.remove();
    }
    this.pulses = [{ t0: performance.now(), k: near ? 0.8 : 0.3 }];
    const km = near ? rand(0.6, 1.4) : rand(2, 4);
    this.onStrike({ near, delay: (km / 0.343) * 1000 });
  }
}
