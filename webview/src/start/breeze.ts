import { noise, windAt } from '../../../src/shared/wind';
import { Pace, knownLevel, learn } from './pace';
import { el } from './sky';
import { clouds } from './storm';

/*
 * A windy day: what the wind carries shows it. Dry leaves that tumble, dust, and thin lines of air
 * that wave along, loop round an eddy or curl up at their end. Everything is pushed by the same wind as Agent Smith's
 * scarf (`src/shared/wind.ts`) and catches up with it by its weight; nothing has a path of its own.
 */
interface Leaf { x: number; y: number; vx: number; vy: number; a: number; va: number; f: number; vf: number; size: number; deep: number; colour: string }
interface Mote { x: number; y: number; vx: number; vy: number; deep: number }
/** A line of air. `turns`: how often it loops on its way; `curl`: it winds itself up at the end. */
interface Thread { x: number; y: number; age: number; life: number; row: number; dir: number; pace: number; up: number; turns: number; from: number; curl: boolean; way: number[] }

const LEAVES = 11, MOTES = 34, THREADS = 6;
/** Px a second in a wind of strength 1. */
const FAST = 330;
const COLOURS = ['#c98a3c', '#b5642c', '#d9a94e', '#9c5a2e', '#8f7a3a'];
const rand = (lo: number, hi: number): number => lo + Math.random() * (hi - lo);
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export class Breeze {
  private readonly canvas = Object.assign(document.createElement('canvas'), { className: 'weather' });
  private readonly g = this.canvas.getContext('2d')!;
  private readonly high: HTMLElement;
  private readonly low: HTMLElement;
  private leaves: Leaf[] = [];
  private motes: Mote[] = [];
  private threads: Thread[] = [];
  private raf = 0;
  private last = 0;
  private readonly pace = new Pace(knownLevel());
  /** Pictures drawn, for the tests. */
  frames = 0;
  private drift = Math.random() * 4000;
  private aloft: number;
  private w = 0;
  private h = 0;

  /** @param box left, right and top edge of the message box, from the sky's corner */
  constructor(into: HTMLElement, private readonly o: { light: () => boolean; box: () => [number, number, number] }, night: boolean) {
    this.high = el('cloud blown', `--map:url(${clouds(night ? '92,104,130' : '168,180,198', 0.5)})`);
    this.low = el('cloud blown near', `--map:url(${clouds(night ? '72,82,106' : '140,154,174', 0.54)})`);
    this.aloft = windAt(performance.now());
    into.append(this.high, this.low, this.canvas);
  }

  /** For the tests. */
  get state(): { leaves: { x: number; y: number }[]; lines: { x: number; y: number; turns: number; curl: boolean; way: number[] }[]; clouds: number; wind: number } {
    return { wind: windAt(performance.now()), leaves: this.leaves.map(({ x, y }) => ({ x, y })), lines: this.threads.map(({ x, y, turns, curl, way }) => ({ x, y, turns, curl, way: way.slice() })), clouds: this.high.getBoundingClientRect().left };
  }

  run(on: boolean): void {
    cancelAnimationFrame(this.raf);
    this.pace.resume();
    this.last = performance.now();
    this.raf = on ? requestAnimationFrame(this.frame) : 0;
    // Opened while another window is active: it holds still, but the sky is not empty.
    if (!on && !this.frames) this.paint(this.last, 0);
  }
  dispose(): void {
    this.run(false);
    this.canvas.remove();
  }
  private readonly frame = (now: number): void => {
    this.raf = requestAnimationFrame(this.frame);
    // Fast things look jerky at thirty pictures a second: every frame, unless the computer is late.
    if (this.pace.frame(now)) learn(this.pace.level);
    const { every } = this.pace.now;
    if (!every) return cancelAnimationFrame(this.raf);
    if (this.pace.level && now - this.last < every - 4) return;
    const dt = clamp((now - this.last) / 1000, 0, 0.05);
    this.last = now;
    this.paint(now, dt);
  };

  /** The air at a place: the wind, slower near the ground, and eddies that travel with it. */
  private air(x: number, y: number, now: number, u: number): [number, number] {
    const t = now / 1000, k = Math.abs(u), up = 0.72 + 0.4 * (1 - y / this.h);
    const eddy = (row: number): number => noise((x - this.drift * 0.6) / 170 + 1000, row + Math.floor(y / 90)) * (1 - ((y / 90) % 1)) + noise((x - this.drift * 0.6) / 170 + 1000, row + Math.floor(y / 90) + 1) * ((y / 90) % 1);
    return [u * FAST * up * (0.8 + 0.4 * eddy(20)), (eddy(60) - 0.5) * 210 * k + Math.sin(t * 0.7 + x * 0.006) * 16 * k];
  }
  private upwind(u: number): number {
    return u > 0 ? -30 : this.w + 30;
  }

  /** The picture so many seconds later, drawn at once, for the tests. */
  step(seconds: number): void {
    this.paint(performance.now(), seconds);
  }
  private paint(now: number, dt: number): void {
    const r = Math.min(this.pace.level ? 1 : 2, devicePixelRatio || 1), w = this.canvas.clientWidth, h = this.canvas.clientHeight, g = this.g;
    if (!w || !h) return;
    if (w !== this.w || h !== this.h || this.canvas.width !== Math.round(w * r)) {
      const first = !this.w;
      [this.w, this.h] = [w, h];
      this.canvas.width = Math.round(w * r);
      this.canvas.height = Math.round(h * r);
      if (first) this.fill();
    }
    const u = windAt(now), light = this.o.light(), box = this.o.box();
    this.drift += u * FAST * dt;
    // High up the air is heavy and slow to change: clouds take many seconds to follow.
    this.aloft += (u - this.aloft) * (1 - Math.exp(-dt / 7));
    this.slide(this.high, 15, dt);
    this.slide(this.low, 27, dt);
    g.setTransform(r, 0, 0, r, 0, 0);
    g.clearRect(0, 0, w, h);
    this.drawThreads(now, dt, u, light);
    this.drawMotes(now, dt, u, light);
    this.drawLeaves(now, dt, u, box);
    this.frames++;
  }
  private slide(e: HTMLElement & { at?: number }, speed: number, dt: number): void {
    // The picture repeats after half its width: it can go on for ever, either way.
    const at = ((((e.at ?? Math.random() * this.w) + this.aloft * speed * dt) % this.w) + this.w) % this.w;
    e.at = at;
    e.style.transform = `translate3d(${(at - this.w).toFixed(2)}px,0,0)`;
  }
  /** Quieter behind the words. */
  private words(x: number, y: number): number {
    const side = clamp((Math.abs(x - this.w / 2) - 120) / 90, 0, 1), row = clamp((y / this.h - 0.24) * 12, 0, 1) * clamp((0.66 - y / this.h) * 12, 0, 1);
    return 1 - row * (1 - side) * 0.72;
  }

  private fill(): void {
    const u = windAt(performance.now());
    this.leaves = Array.from({ length: Math.ceil(LEAVES * this.pace.now.share) }, (_, i) => ({ x: rand(0, this.w), y: rand(0, this.h * 0.8), vx: u * 200, vy: 0, a: rand(0, 6), va: rand(-2, 2), f: rand(0, 6), vf: rand(2, 5), size: rand(3.6, 6.2), deep: rand(0.65, 1), colour: COLOURS[i % COLOURS.length] }));
    this.motes = Array.from({ length: Math.ceil(MOTES * this.pace.now.share) }, () => ({ x: rand(0, this.w), y: rand(0, this.h), vx: u * 250, vy: 0, deep: rand(0.4, 1) }));
    this.threads = Array.from({ length: Math.ceil(THREADS * this.pace.now.share) }, () => this.thread(rand(0, 2.6)));
  }
  private thread(wait: number): Thread {
    const u = windAt(performance.now()), dir = u < 0 ? -1 : 1, kind = Math.random();
    // It starts on the side the wind comes from, so that there is room for its way.
    return { x: this.w / 2 - dir * rand(0.05, 0.58) * this.w, y: rand(this.h * 0.08, this.h * 0.84), age: -wait, life: rand(3, 4.4), row: rand(0, 100), dir, pace: rand(0.85, 1.15), up: Math.random() < 0.75 ? -1 : 1, turns: kind < 0.4 ? 1 : kind < 0.52 ? 2 : 0, from: rand(0.26, 0.42), curl: kind > 0.7, way: [] };
  }

  /** One step of a line. @param left of this picture's time, so that the steps lie one after the other */
  private go(s: Thread, dt: number, left: number, u: number): void {
    const f = clamp((s.age - left + dt) / s.life, 0, 1), age = f * s.life, tau = Math.PI * 2, soft = (k: number): number => { const c = clamp(k, 0, 1); return c * c * c * (c * (c * 6 - 15) + 10); };
    // Its heading: a long gentle wave, a full turn or two where it meets an eddy, a spiral as it dies.
    let way = Math.sin(age * 1.5 + s.row) * 0.3 + Math.sin(age * 2.7 + s.row * 2) * 0.12;
    if (s.turns) way += s.up * tau * s.turns * soft((f - s.from) / (0.24 + 0.14 * s.turns));
    if (s.curl) { const e = clamp((f - 0.46) / 0.54, 0, 1); way += s.up * tau * 1.7 * e * e * (0.6 + 0.4 * e); }
    const pace = (70 + 150 * Math.abs(u)) * s.pace * (s.curl ? 1 - 0.62 * soft((f - 0.45) / 0.5) : 1);
    // What it has drawn drifts on with the air.
    for (let j = 0; j < s.way.length; j += 2) s.way[j] += u * 26 * dt;
    s.x += (Math.cos(way) * s.dir * pace + u * 26) * dt;
    s.y += Math.sin(way) * pace * dt;
    const m = s.way.length;
    if (!m || Math.hypot(s.x - s.way[m - 2], s.y - s.way[m - 1]) > 3.2) s.way.push(s.x, s.y);
  }

  private drawThreads(now: number, dt: number, u: number, light: boolean): void {
    const g = this.g, hard = Math.abs(u);
    g.lineCap = 'butt';
    g.strokeStyle = light ? '#5d7391' : '#dbe7f7';
    this.threads.forEach((s, i) => {
      s.age += dt;
      if (s.age < 0) return;
      // The wind has turned: a line the old way ends soon.
      if (u * s.dir < 0.03) s.age += dt * 2.5;
      if (s.age > s.life) return void (this.threads[i] = this.thread(rand(0.1, 1.4)));
      // In steps of a sixtieth, so that a curl stays round on a computer that draws fewer pictures.
      for (let left = dt; left > 1e-6; left -= 1 / 60) this.go(s, Math.min(left, 1 / 60), left, u);
      while (s.way.length > 150) s.way.splice(0, 2);
      const n = s.way.length / 2, seen = Math.min(1, s.age / 0.7, (s.life - s.age) / 0.9) * clamp((hard - 0.05) * 3, 0, 1);
      if (n < 6 || seen < 0.02) return;
      // In pieces, thin at both ends: each piece a curve through the middle of its points.
      for (let j = 2; j < n - 2; j += 2) {
        const x = s.way[j * 2], y = s.way[j * 2 + 1], along = Math.sin((Math.PI * j) / n) ** 0.8;
        g.globalAlpha = 0.4 * seen * along * this.words(x, y);
        g.lineWidth = 0.5 + 1.1 * along;
        g.beginPath();
        g.moveTo((s.way[j * 2 - 4] + s.way[j * 2 - 2]) / 2, (s.way[j * 2 - 3] + s.way[j * 2 - 1]) / 2);
        g.quadraticCurveTo(s.way[j * 2 - 2], s.way[j * 2 - 1], (s.way[j * 2 - 2] + x) / 2, (s.way[j * 2 - 1] + y) / 2);
        g.quadraticCurveTo(x, y, (x + s.way[j * 2 + 2]) / 2, (y + s.way[j * 2 + 3]) / 2);
        g.stroke();
      }
    });
    g.globalAlpha = 1;
  }

  private drawMotes(now: number, dt: number, u: number, light: boolean): void {
    const g = this.g;
    g.strokeStyle = light ? '#6f7f92' : '#cfd9e6';
    for (const m of this.motes) {
      const [ax, ay] = this.air(m.x, m.y, now, u), k = 1 - Math.exp(-dt * 5);
      m.vx += (ax * m.deep * 1.1 - m.vx) * k;
      m.vy += (ay * m.deep + 9 - m.vy) * k;
      m.x += m.vx * dt;
      m.y += m.vy * dt;
      if (m.x < -40 || m.x > this.w + 40) { m.x = this.upwind(u); m.y = rand(0, this.h); }
      if (m.y > this.h + 10) m.y = -8; else if (m.y < -10) m.y = this.h + 8;
      g.globalAlpha = 0.34 * m.deep * this.words(m.x, m.y);
      g.lineWidth = 0.7 + 0.8 * m.deep;
      g.beginPath();
      g.moveTo(m.x, m.y);
      // As long as an eye sees a fast speck in a fiftieth of a second.
      g.lineTo(m.x - m.vx * 0.02 - 0.1, m.y - m.vy * 0.02);
      g.stroke();
    }
    g.globalAlpha = 1;
  }

  private drawLeaves(now: number, dt: number, u: number, [left, right, top]: [number, number, number]): void {
    const g = this.g;
    for (const l of this.leaves) {
      const [ax, ay] = this.air(l.x, l.y, now, u), rx = ax * l.deep - l.vx, ry = ay * l.deep - l.vy, face = 0.45 + 0.55 * Math.abs(Math.cos(l.f));
      // The flat side catches more air than the edge, so a tumbling leaf speeds up and slows down.
      const drag = (2.1 * face * 5) / l.size, rel = Math.hypot(rx, ry);
      l.vx += (rx * drag + Math.sin(l.f) * rel * 0.5) * dt;
      l.vy += (ry * drag + 92 - Math.cos(l.f) * rel * 0.34) * dt;
      l.x += l.vx * dt;
      l.y += l.vy * dt;
      l.va += ((rel * 0.016 + l.vx * 0.012) * Math.sign(l.vx || 1) - l.va) * (1 - Math.exp(-dt * 1.6));
      l.vf += (1.2 + rel * 0.022 + Math.abs(l.vx) * 0.012 - l.vf) * (1 - Math.exp(-dt * 1.4));
      // On the message box it slides and turns, until a gust takes it along.
      const lie = top - l.size * 0.45;
      if (l.x > left + 6 && l.x < right - 6 && l.y > lie && l.y < lie + 26) {
        l.y = lie;
        l.vy = -Math.abs(l.vy) * 0.3 - (Math.abs(u) > 0.62 ? 60 * Math.abs(u) : 0);
        l.vx *= Math.exp(-dt * 3.2);
        l.vf *= Math.exp(-dt * 3);
      }
      l.a += l.va * dt;
      l.f += l.vf * dt;
      if (l.x < -40 || l.x > this.w + 40 || l.y > this.h + 20) { l.x = this.upwind(u) + rand(-8, 8); l.y = rand(-0.05, 0.7) * this.h; l.vx = ax * 0.5; l.vy = 0; }
      const flat = Math.cos(l.f), s = l.size;
      g.save();
      g.translate(l.x, l.y);
      g.rotate(l.a);
      g.scale(1, Math.sign(flat || 1) * Math.max(0.16, Math.abs(flat)));
      g.globalAlpha = (0.55 + 0.35 * l.deep) * this.words(l.x, l.y);
      g.fillStyle = l.colour;
      g.beginPath();
      g.moveTo(-s, 0);
      g.bezierCurveTo(-s * 0.4, -s * 0.8, s * 0.5, -s * 0.62, s * 1.05, 0);
      g.bezierCurveTo(s * 0.5, s * 0.62, -s * 0.4, s * 0.8, -s, 0);
      g.fill();
      g.strokeStyle = flat > 0 ? 'rgba(60,34,14,.55)' : 'rgba(255,226,170,.3)';
      g.lineWidth = 0.6;
      g.beginPath();
      g.moveTo(-s * 1.45, 0);
      g.lineTo(s * 0.8, 0);
      g.stroke();
      g.restore();
    }
  }
}
