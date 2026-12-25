import { el } from './sky';

const rand = (a: number, b: number): number => a + Math.random() * (b - a);
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
export type Kind = 'side' | 'down' | 'up';
export interface Path {
  kind: Kind;
  dir: 1 | -1;
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}
/**
 * In at one edge of the sky and out at another: side to side, down from the top, or up and out of
 * it. Never the same way twice running. @param tall how far down the sky is free of words
 */
export function pathOf(w: number, tall: number, last: string, random: () => number = Math.random): Path {
  const r = (a: number, b: number): number => a + random() * (b - a);
  for (;;) {
    const dir = random() < 0.5 ? 1 : -1, kind: Kind = random() < 0.5 ? 'side' : random() < 0.7 ? 'down' : 'up';
    if (`${kind}${dir}` === last) continue;
    const side = (x: number): number => (x > 0 ? w + 10 : -10), inner = (a: number, b: number): number => w / 2 - dir * w * r(a, b);
    if (kind === 'side') return { kind, dir, x0: side(-dir), y0: r(0.1, 0.72) * tall, x1: side(dir), y1: r(0.14, 0.94) * tall };
    if (kind === 'down') return { kind, dir, x0: inner(0.05, 0.42), y0: -10, x1: side(dir), y1: r(0.48, 0.94) * tall };
    return { kind, dir, x0: side(-dir), y0: r(0.5, 0.9) * tall, x1: inner(-0.42, -0.05), y1: -10 };
  }
}

/** Shooting stars at random, one at a time; now and then another follows from somewhere else. Never more than two. */
export class ShootingStars {
  private timer: ReturnType<typeof setTimeout> | undefined;
  private more: ReturnType<typeof setTimeout> | undefined;
  private last = '';
  /** @param free how far down the sky is free of words, in px from its top */
  constructor(
    private readonly sky: HTMLElement,
    private readonly o: { awake: () => boolean; free: () => number; big: (dir: 1 | -1, ms: number) => void },
  ) {
    this.next();
  }
  stop(): void {
    clearTimeout(this.timer);
    clearTimeout(this.more);
  }
  private next(): void {
    this.timer = setTimeout(() => {
      if (this.o.awake()) {
        this.shoot(Math.random() < 0.3);
        if (Math.random() < 0.2) this.more = setTimeout(() => this.o.awake() && this.shoot(false), rand(1500, 4000));
      }
      this.next();
    }, clamp(-Math.log(1 - Math.random()) * 13_000, 6000, 40_000));
  }
  /** The browser's own animation moves it, no script per frame. */
  shoot(big: boolean): void {
    const { sky } = this, w = sky.clientWidth, tall = this.o.free();
    if (tall < 40 || sky.querySelectorAll('.meteor').length > 1) return;
    const { kind, dir, x0, y0, x1, y1 } = pathOf(w, tall, this.last);
    this.last = `${kind}${dir}`;
    const a = Math.atan2(y1 - y0, x1 - x0), dist = Math.hypot(x1 - x0, y1 - y0);
    // Near ones are bright and longer; far ones faint and short. All of them take their time.
    const near = big ? 1 : rand(0.3, 0.8), tail = clamp(w * (0.05 + 0.1 * near), 44, big ? 130 : 95), thick = big ? 4.5 : 1.6 + near * 1.6;
    // It flies on while it fades, but never down into the session list.
    const room = Math.sin(a) > 0 ? (tall - thick - 4 - y0) / Math.sin(a) : Infinity;
    const far = Math.max(tail, Math.min(dist + tail + 40, room)), ms = clamp(dist * rand(3.3, 4.5), 2400, 5200) * (far / dist);
    const tint = ['255,255,255', '214,228,255', '255,236,212'][Math.floor(Math.random() * 3)];
    const e = el(`meteor${big ? ' big' : ''}`, `left:${x0}px;top:${y0}px;width:${tail}px;margin-left:${-tail}px;height:${thick}px;margin-top:${-thick / 2}px;--c:${tint}`);
    sky.append(e);
    const at = (offset: number, long: number, bright: number): Keyframe => ({ offset, opacity: bright * (0.45 + 0.55 * near), transform: `rotate(${a}rad) translateX(${far * offset}px) scaleX(${long})` });
    // It comes up out of nothing, glows brighter near the middle and thins away again.
    const flare = rand(0.45, 0.62);
    e.animate([at(0, 0.3, 0), at(0.2, 0.8, 0.6), at(flare, 1, 1), at(0.8, 1, 0.7), at(1, 0.7, 0)], { duration: ms, fill: 'both' }).onfinish = () => e.remove();
    if (!big) return;
    // A big one drops a few sparks. Nothing stays behind in the sky once it has passed.
    for (let i = 0; i < 4; i++) {
      const k = clamp(flare + rand(-0.12, 0.16), 0.2, 0.9), s = el('ember', `left:${x0 + Math.cos(a) * far * k}px;top:${y0 + Math.sin(a) * far * k}px`), on = rand(18, 60);
      sky.append(s);
      s.animate([{ opacity: 1, transform: `translate(0,0) scale(${rand(0.5, 1.2)})` }, { opacity: 0, transform: `translate(${dir * on}px, ${on * 0.16 + rand(5, 17)}px) scale(.2)` }], { duration: rand(700, 1300), delay: ms * k, easing: 'cubic-bezier(.1,.75,.4,1)', fill: 'forwards' }).onfinish = () => s.remove();
    }
    this.o.big(dir, ms);
  }
}
