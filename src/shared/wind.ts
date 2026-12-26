/**
 * The wind of the start screen: one number for the whole view, from the clock alone. The sky and
 * Agent Smith are bundles of their own and ask the same clock, so a gust reaches both at once.
 *
 * Like wind near the ground: it keeps a direction for a while, dies down before it turns, and gusts
 * of about 9, 4 and 1.5 seconds ride on it, the slow ones the strongest. No jumps anywhere: the
 * noise is smooth up to its second derivative.
 */
const hash = (n: number): number => {
  let h = Math.imul(n ^ 0x27d4eb2d, 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 15), 0x297a2d39);
  return ((h ^ (h >>> 14)) >>> 0) / 2 ** 32;
};
/** 0..1, smooth, one new value per unit of x. */
export function noise(x: number, row = 0): number {
  const i = Math.floor(x), f = x - i, k = f * f * f * (f * (f * 6 - 15) + 10), a = hash(i + row * 7919), b = hash(i + 1 + row * 7919);
  return a + (b - a) * k;
}
/** Another wind each time the view opens; the same for every bundle in it. */
const SEED = typeof performance === 'undefined' ? 0 : Math.floor(performance.timeOrigin / 1000) % 50_000;

/** @param ms performance.now() @returns -1..1 or a little more: to the left below 0, to the right above */
export function windAt(ms: number, seed = SEED): number {
  const t = ms / 1000 + seed;
  const way = Math.tanh(9 * (noise(t / 26, 1) - 0.5));
  const gust = 0.5 * noise(t / 9, 2) + 0.32 * noise(t / 3.9, 3) + 0.18 * noise(t / 1.5, 4);
  return way * (0.34 + 0.8 * gust);
}
