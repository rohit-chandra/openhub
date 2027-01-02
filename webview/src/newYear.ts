/**
 * Happy New Year: fireworks over the greeting, once, the first time the start screen is opened in the
 * first days of 2027. Drawn on a canvas in the sky over the title, so that nothing bursts behind a word.
 */
const DARK = ['#ffb86b', '#8ab4ff', '#ff8fb8', '#8be0b0', '#ffe27a', '#c9a2ff'];
const LIGHT = ['#d9730d', '#2f6fdb', '#d1346f', '#1f8f5a', '#b38600', '#7a46c9'];
/** When each one starts, in milliseconds, and where across the window. */
const SHOW: [at: number, x: number, size: number][] = [[250, 0.17, 1], [900, 0.83, 1.1], [1500, 0.5, 0.7], [2300, 0.3, 0.9], [2600, 0.72, 0.8], [3500, 0.12, 0.8], [3900, 0.9, 1], [4700, 0.45, 1], [5200, 0.2, 1.1], [5350, 0.8, 1.1], [5500, 0.52, 0.8]];
const RISE = 620;
const LIVE = 1700;

interface Spark { a: number; v: number; r: number }

/** @returns takes them away at once */
export function fireworks(sky: HTMLElement, title: Element): () => void {
  const canvas = document.createElement('canvas');
  canvas.className = 'fireworks';
  const box = sky.getBoundingClientRect();
  const width = box.width, height = Math.max(0, title.getBoundingClientRect().top - box.top - 6);
  // Too low a window has no sky over the title.
  if (height < 60) return () => undefined;
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  canvas.width = width * dpr;
  canvas.height = height * dpr;
  Object.assign(canvas.style, { position: 'absolute', left: '0', top: '0', width: `${width}px`, height: `${height}px` });
  sky.append(canvas);
  const g = canvas.getContext('2d')!;
  const colors = document.body.classList.contains('vscode-light') ? LIGHT : DARK;
  const shells = SHOW.map(([at, x, size], i) => {
    const R = Math.min(64, height * 0.42, width * 0.15) * size;
    const top = R + 6, low = Math.max(top, height - R * 1.25);
    const sparks: Spark[] = Array.from({ length: 30 }, (_, n) => ({ a: (n / 30) * Math.PI * 2 + Math.random() * 0.12, v: n % 3 === 0 ? 0.55 : 0.86 + Math.random() * 0.14, r: 1.3 + Math.random() * 0.9 }));
    return { at, x: Math.min(width - R - 4, Math.max(R + 4, x * width)), y: top + (low - top) * ((i * 0.618) % 1), R, sparks, color: colors[i % colors.length], inner: colors[(i + 2) % colors.length] };
  });
  let frame = 0, looked = 0;
  const from = performance.now();
  const draw = (now: number) => {
    const t = now - from;
    // The title moves when the panel's size or the list under it changes: the fireworks stay over it.
    if (now - looked > 200) {
      looked = now;
      const room = title.isConnected ? title.getBoundingClientRect().top - sky.getBoundingClientRect().top - 6 : 0;
      canvas.style.clipPath = room < height ? `inset(0 0 ${height - Math.max(0, room)}px 0)` : '';
    }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, width, height);
    g.lineCap = 'round';
    let more = false;
    for (const s of shells) {
      const u = t - s.at;
      if (u > RISE + LIVE) continue;
      more = true;
      if (u < 0) continue;
      if (u < RISE) {
        // Up, slower and slower, with a short tail.
        const at = (k: number) => height - (height - s.y) * (1 - (1 - k) ** 2.2);
        const k = u / RISE;
        g.strokeStyle = s.color;
        g.globalAlpha = 0.9 * (1 - k * 0.5);
        g.lineWidth = 1.7;
        g.beginPath();
        g.moveTo(s.x, at(Math.max(0, k - 0.16)));
        g.lineTo(s.x, at(k));
        g.stroke();
        continue;
      }
      const p = (u - RISE) / LIVE;
      const out = (q: number) => 1 - (1 - Math.max(0, q)) ** 3.4;
      if (p < 0.12) {
        const glow = g.createRadialGradient(s.x, s.y, 0, s.x, s.y, s.R * 0.8);
        glow.addColorStop(0, s.color);
        glow.addColorStop(1, 'transparent');
        g.globalAlpha = 0.5 * (1 - p / 0.12);
        g.fillStyle = glow;
        g.fillRect(s.x - s.R, s.y - s.R, s.R * 2, s.R * 2);
      }
      for (const k of s.sparks) {
        const d = s.R * k.v, fall = s.R * 0.22 * p * p;
        const a = out(p) * d, b = out(p - 0.17) * d;
        const alpha = (1 - p) ** 0.9 * (p > 0.55 ? 0.65 + 0.35 * Math.sin(now / 45 + k.a * 9) : 1);
        g.globalAlpha = Math.max(0, alpha);
        g.strokeStyle = g.fillStyle = k.v < 0.6 ? s.inner : s.color;
        g.lineWidth = k.r;
        g.beginPath();
        g.moveTo(s.x + Math.cos(k.a) * b, s.y + Math.sin(k.a) * b + fall * 0.8);
        g.lineTo(s.x + Math.cos(k.a) * a, s.y + Math.sin(k.a) * a + fall);
        g.stroke();
        g.beginPath();
        g.arc(s.x + Math.cos(k.a) * a, s.y + Math.sin(k.a) * a + fall, k.r * 0.95, 0, 7);
        g.fill();
      }
    }
    g.globalAlpha = 1;
    if (more) frame = requestAnimationFrame(draw);
    else canvas.remove();
  };
  frame = requestAnimationFrame(draw);
  return () => {
    cancelAnimationFrame(frame);
    canvas.remove();
  };
}
