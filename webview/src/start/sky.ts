import { isSouth, sunAt } from '../../../src/shared/startScene';
import type { Scene } from '../../../src/shared/startScene';
import { MOON_MAP } from './moonMap';

/*
 * The sky of the start screen. Sun, moon and northern lights are painted once each; after that only
 * transform and opacity move, so no script and no layout runs for them.
 */
const south = isSouth(Intl.DateTimeFormat().resolvedOptions().timeZone || '');
const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
const mix = (a: readonly number[], b: readonly number[], k: number): number[] => a.map((v, i) => Math.round(v + (b[i] - v) * k));

/**
 * The moon as it is tonight: lit by the sun from where it stands at this phase (Lommel and Seeliger's
 * law), white, with its seas and craters only just showing. Worked out once, then it is a picture.
 * @param p its age, 0..1 @param paper a light theme
 */
export function moon(p: number, paper: boolean, size = 66): HTMLCanvasElement {
  const c = document.createElement('canvas'), N = 192; c.width = c.height = N; c.style.cssText = `width:${size}px;height:${size}px`;
  const im = new Image();
  im.onload = () => {
    const g = c.getContext('2d', { willReadFrequently: true })!; g.drawImage(im, 0, 0, N, N);
    const px = g.getImageData(0, 0, N, N), q = px.data, sx = Math.sin(p * 2 * Math.PI), sz = -Math.cos(p * 2 * Math.PI), r = N / 2 - 1.5, ash = 0.035 * (1 - (1 + sz) / 2);
    for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
      const i = (y * N + x) * 4, X = (x - N / 2 + 0.5) / r, Y = -(y - N / 2 + 0.5) / r, rr = X * X + Y * Y;
      const edge = clamp((1 - Math.sqrt(rr)) * r + 0.5, 0, 1); if (!edge) { q[i + 3] = 0; continue; }
      const Z = Math.sqrt(Math.max(0, 1 - rr)), albedo = q[i] / 255, nx = X + (q[i + 1] / 255 - 0.5), ny = Y + (q[i + 2] / 255 - 0.5), nz = Math.max(0.02, Z), l = Math.hypot(nx, ny, nz);
      const mu0 = Math.max(0, (nx * sx + nz * sz) / l), mu = nz / l, plain = X * sx + Z * sz, soft = clamp(plain * 14 + 0.6, 0, 1);
      // White, with its seas and craters only just showing; the relief stays a little stronger where day meets night.
      const flat = 0.95 + (albedo - 0.62) * 0.33, light = clamp((2 * mu0) / (mu0 + mu + 1e-4), 0, 1.06), calm = clamp((2 * Math.max(0, plain)) / (Math.max(0, plain) + Z + 1e-4), 0, 1);
      const v = Math.min(1, flat * (0.62 * calm + 0.38 * light) * soft * (0.92 + 0.08 * Z)) ** 0.78 + ash * 0.6;
      // The unlit part is about as dark as the sky around it, and solid: a shooting star, the glow or a cloud behind the moon does not show through it.
      const on = clamp(v * 5, 0, 1), sky = paper ? [109, 115, 136] : [25, 27, 43];
      q[i] = sky[0] * (1 - on) + 253 * Math.min(1, v * 1.01); q[i + 1] = sky[1] * (1 - on) + 253 * Math.min(1, v * 1.01); q[i + 2] = sky[2] * (1 - on) + 255 * Math.min(1, v * 1.01);
      q[i + 3] = 255 * edge;
    }
    if (south) { const t = document.createElement('canvas'); t.width = t.height = N; t.getContext('2d')!.putImageData(px, 0, 0); g.clearRect(0, 0, N, N); g.translate(N, N); g.rotate(Math.PI); g.drawImage(t, 0, 0); } else g.putImageData(px, 0, 0);
  };
  im.src = MOON_MAP;
  return c;
}
/** One curtain of northern lights: rays of green that turn violet as they rise. Small, and stretched by CSS. */
function curtain(seed: number, hue: readonly string[]): HTMLCanvasElement {
  const c = document.createElement('canvas'); c.width = 420; c.height = 200; const g = c.getContext('2d')!;
  for (let x = 0; x < 420; x++) {
    const n = (f: number, o: number): number => Math.sin(x / f + seed * o);
    const base = 142 + 20 * n(58, 1.7) + 9 * n(23, 3.1), tall = 82 + 28 * n(31, 2.3) + 14 * n(7, 5) + 8 * n(2.7, 1);
    const a = clamp(0.52 + 0.24 * n(44, 4.2) + 0.16 * n(5, 2) + 0.08 * n(2.1, 7), 0.05, 1) * Math.sin((Math.PI * x) / 420) ** 0.7;
    const s = g.createLinearGradient(0, base + 12, 0, base - tall);
    s.addColorStop(0, `rgba(${hue[0]},0)`); s.addColorStop(0.14, `rgba(${hue[0]},${0.8 * a})`); s.addColorStop(0.5, `rgba(${hue[1]},${0.36 * a})`); s.addColorStop(1, `rgba(${hue[2]},0)`);
    g.fillStyle = s; g.fillRect(x, 0, 1.4, 200);
  }
  return c;
}
export const el = (cls: string, css = '', kids: Node[] = []): HTMLElement => {
  const e = Object.assign(document.createElement('div'), { className: cls });
  e.style.cssText = css;
  e.append(...kids);
  return e;
};

/** The sun where it stands now, and its glow near the horizon. */
function daylight(now: number, horizon: number): HTMLElement[] {
  const { f } = sunAt(now), out: HTMLElement[] = [];
  const up = f > -0.07 && f < 1.07, height = Math.sin(Math.PI * f); // 0 at the horizon, 1 at noon
  const low = clamp(1 - Math.abs(height) * 1.7, 0, 1) * (up ? 1 : 0);
  const eve = f > 0.5, glow = eve ? [[232, 92, 84], [142, 82, 178]] : [[255, 158, 92], [226, 104, 128]];
  const x = 50 - 43 * Math.cos(Math.PI * clamp(f, -0.05, 1.05)), y = horizon - Math.sign(height) * Math.abs(height) ** 0.72 * (horizon - 52);
  if (low > 0.02) out.push(el('glow', `background:radial-gradient(70% 58% at ${x}% ${horizon + 40}px, rgba(${glow[0]},${0.42 * low}), rgba(${glow[1]},${0.2 * low}) 46%, transparent 82%)`));
  if (up) {
    const tone = mix(eve ? [255, 122, 78] : [255, 164, 92], [255, 226, 150], clamp(height * 1.5, 0, 1)), core = mix([255, 208, 150], [255, 246, 214], clamp(height * 1.5, 0, 1));
    out.push(el(eve ? 'sun eve' : 'sun', `left:${x}%;top:${y}px;background:radial-gradient(closest-side, rgb(${core}) 0 13%, rgba(${core},.96) 15%, rgba(${tone},.62) 17.5%, rgba(${tone},.4) 21%, rgba(${tone},.24) 28%, rgba(${tone},.13) 39%, rgba(${tone},.06) 56%, rgba(${tone},.02) 76%, transparent)`));
  }
  return out;
}

/** The layers of a clear sky. @param horizon the message box's top edge, in px from the sky's top */
export function clearSky(now: number, scene: Scene, horizon: number, width: number): HTMLElement[] {
  const { dark } = sunAt(now), out = daylight(now, horizon);
  if (dark > 0.05) {
    // Many faint stars and few bright ones, white to blue or amber. Seen through more air, a star near the
    // horizon twinkles faster and deeper than one overhead. The faint ones stand still, in one painted layer.
    let q = 7; const rnd = () => (q = (q * 16807) % 2147483647) / 2147483647;
    const tint = ['#ffffff', '#dfe8ff', '#c9d8ff', '#ffe9cf', '#ffd9b0'], faint: string[] = [], bright: HTMLElement[] = [];
    for (let i = 0; i < 64; i++) {
      const a = rnd() * 98 + 1, b = rnd() ** 1.25 * 84, mag = rnd() ** 3.2, c = tint[Math.floor(rnd() * 5)], r = 0.55 + mag * 1.25;
      if (b > 26 && b < 66 && (Math.abs(a - 50) / 100) * width < 175) continue; // not among the words of the session list
      if (i % 5) { faint.push(`radial-gradient(circle at ${a}% ${b}%, ${c}${Math.round(60 + mag * 110).toString(16).padStart(2, '0')} ${r * 0.75}px, transparent ${r * 0.75 + 0.6}px)`); continue; }
      const low2 = b / 84, wide = 1.7 + mag * 1.9;
      bright.push(el(`star t${i % 3}`, `left:${a}%;top:${b}%;width:${wide}px;height:${wide}px;background:${c};--dim:${(0.62 - low2 * 0.42).toFixed(2)};--top:${(0.72 + mag * 0.28).toFixed(2)};animation-duration:${(3.6 - low2 * 1.9 + rnd()).toFixed(2)}s;animation-delay:-${(rnd() * 6).toFixed(2)}s${mag > 0.45 ? `;box-shadow:0 0 5px ${c}` : ''}`));
    }
    out.push(el('night', `opacity:${dark}`, [el('faint', `background:${faint.join(',')}`), ...bright]));
  }
  if (scene.aurora && dark > 0.4) {
    const green: readonly string[] = ['96,255,176', '70,214,190', '150,110,255'], teal: readonly string[] = ['88,236,214', '96,150,255', '196,104,240'];
    out.push(el('aurora', '', [curtain(1.1, green), curtain(2.9, teal), curtain(4.6, green)].map((c, i) => ((c.className = `c${i}`), c))));
  }
  return out;
}
