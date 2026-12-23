import { MAX_SERIES, chartNumber, niceTicks } from './visuals';
import type { ChartSpec } from './visuals';

/** A chart as a picture of its own, for Save: the same numbers and colours as in the chat, as SVG text. Pure. */

export interface ChartInk {
  text: string;
  muted: string;
  border: string;
  background: string;
  series: string[];
}

export type ChartView = 'line' | 'bar';

const esc = (s: string): string => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`).replace(/[^\t\n\r\x20-\uFFFD\u{10000}-\u{10FFFF}]/gu, '');
const n2 = (n: number): string => String(Math.round(n * 100) / 100);

/** The lowest and highest number of the shown series; bars, and lines near it, start at zero. */
export function chartRange(spec: ChartSpec, fromZero: boolean): [number, number] {
  let min = Infinity;
  let max = -Infinity;
  for (const s of spec.series) {
    for (const v of s.values) {
      if (v === null) continue;
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
  }
  if (min === Infinity) return [0, 1];
  return fromZero || (min >= 0 && min < max * 0.6) ? [Math.min(0, min), Math.max(0, max)] : [min, max];
}

/** The part of a chart that is on screen: some of its labels, without the hidden series. `keys`: each series' place in the whole, which is its colour. */
export function chartPart(spec: ChartSpec, from: number, to: number, hidden: ReadonlySet<number>): { spec: ChartSpec; keys: number[] } {
  const keys = spec.series.map((_, i) => i).filter((i) => i < MAX_SERIES && !hidden.has(i));
  return { keys, spec: { ...spec, labels: spec.labels.slice(from, to + 1), series: keys.map((i) => ({ name: spec.series[i].name, values: spec.series[i].values.slice(from, to + 1) })) } };
}

/** Which labels to name under an axis `width` px wide: evenly spaced, the first and the last included when they fit. */
export function axisLabels(labels: readonly string[], width: number, charPx = 6.2): number[] {
  if (labels.length <= 1) return labels.length ? [0] : [];
  const longest = Math.min(24, Math.max(...labels.map((l) => l.length)));
  const fit = Math.max(2, Math.floor(width / (longest * charPx + 14)));
  if (fit >= labels.length) return labels.map((_, i) => i);
  const every = Math.ceil((labels.length - 1) / (fit - 1));
  const out: number[] = [];
  for (let i = 0; i < labels.length; i += every) out.push(i);
  return out;
}

export function chartSvg(whole: ChartSpec, keys: readonly number[], view: ChartView | 'pie', ink: ChartInk): string {
  const W = 900;
  const H = 500;
  const legend = view !== 'pie' && whole.series.length > 1;
  const top = 24 + (whole.title ? 26 : 0) + (legend ? 24 : 0);
  const out: string[] = [];
  const text = (x: number, y: number, s: string, a: { anchor?: string; fill?: string; size?: number; bold?: boolean } = {}) =>
    out.push(`<text x="${n2(x)}" y="${n2(y)}" fill="${a.fill ?? ink.text}" font-size="${a.size ?? 13}"${a.anchor ? ` text-anchor="${a.anchor}"` : ''}${a.bold ? ' font-weight="600"' : ''}>${esc(s)}</text>`);
  if (whole.title) text(24, 34, whole.title, { size: 17, bold: true });
  if (legend) {
    let x = 24;
    whole.series.forEach((s, i) => {
      if (x > W - 90) return;
      out.push(`<rect x="${n2(x)}" y="${top - 21}" width="10" height="10" rx="2" fill="${ink.series[keys[i]]}"/>`);
      text(x + 16, top - 12, s.name, { fill: ink.muted });
      x += 38 + s.name.length * 7.2;
    });
  }
  const foot = whole.note ? 30 : 8;
  if (whole.note) text(24, H - 14, whole.note.length > 130 ? `${whole.note.slice(0, 129)}…` : whole.note, { fill: ink.muted, size: 12 });

  if (view === 'pie') {
    const rows = pieRows(whole);
    const total = rows.reduce((n, r) => n + r.value, 0);
    let at = 0;
    const r = 120;
    const cx = 190;
    const cy = top + 20 + r;
    rows.forEach((row, i) => {
      const share = row.value / total;
      out.push(`<circle cx="${cx}" cy="${cy}" r="${r - 26}" fill="none" stroke="${ink.series[i]}" stroke-width="52" pathLength="100" stroke-dasharray="${n2(Math.max(0.2, share * 100 - (rows.length > 1 ? 0.6 : 0)))} 100" stroke-dashoffset="${n2(25 - at)}"/>`);
      at += share * 100;
      const y = top + 30 + i * 28;
      out.push(`<rect x="370" y="${y - 10}" width="11" height="11" rx="2" fill="${ink.series[i]}"/>`);
      text(390, y, row.label.length > 50 ? `${row.label.slice(0, 49)}…` : row.label);
      text(W - 24, y, `${chartNumber(row.value, whole.unit)} · ${pieShare(row.value, total)}`, { anchor: 'end', fill: ink.muted });
    });
  } else {
    const ticks = niceTicks(...chartRange(whole, view === 'bar'));
    const min = ticks[0];
    const span = ticks[ticks.length - 1] - min || 1;
    const left = 24 + Math.max(...ticks.map((t) => chartNumber(t, whole.unit).length)) * 7.4;
    const w = W - left - 24;
    const h = H - top - foot - 34;
    const y = (v: number) => top + 8 + h - ((v - min) / span) * h;
    const count = whole.labels.length;
    const x = (i: number) => left + (view === 'bar' ? ((i + 0.5) / count) * w : count === 1 ? w / 2 : (i / (count - 1)) * w);
    for (const t of ticks) {
      out.push(`<path d="M${n2(left)} ${n2(y(t))}H${n2(left + w)}" stroke="${ink.border}" fill="none"/>`);
      text(left - 8, y(t) + 4, chartNumber(t, whole.unit), { anchor: 'end', fill: ink.muted, size: 12 });
    }
    for (const i of axisLabels(whole.labels, w, 7)) text(x(i), top + h + 28, whole.labels[i].length > 24 ? `${whole.labels[i].slice(0, 23)}…` : whole.labels[i], { anchor: 'middle', fill: ink.muted, size: 12 });
    const bar = (w / count) * 0.72;
    whole.series.forEach((s, k) => {
      const c = ink.series[keys[k]];
      if (view === 'bar') {
        const one = bar / whole.series.length;
        s.values.forEach((v, i) => v !== null && out.push(`<rect x="${n2(x(i) - bar / 2 + k * one)}" y="${n2(Math.min(y(v), y(0)))}" width="${n2(Math.max(0.5, one * 0.94))}" height="${n2(Math.max(1, Math.abs(y(v) - y(0))))}" fill="${c}"/>`));
      } else {
        out.push(`<path d="${linePath(s.values, x, y)}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round"/>`);
        // A number alone between two gaps has no line to show it.
        s.values.forEach((v, i) => v !== null && (s.values[i - 1] ?? null) === null && (s.values[i + 1] ?? null) === null && out.push(`<circle cx="${n2(x(i))}" cy="${n2(y(v))}" r="4" fill="${c}"/>`));
      }
    });
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="system-ui, 'Segoe UI', sans-serif"><rect width="100%" height="100%" fill="${ink.background}"/>${out.join('')}</svg>\n`;
}

/** The line through the numbers; a missing one is a gap, not a guess. */
export function linePath(values: readonly (number | null)[], x: (i: number) => number, y: (v: number) => number): string {
  let d = '';
  let pen = false;
  values.forEach((v, i) => {
    if (v === null) return void (pen = false);
    d += `${pen ? 'L' : 'M'}${n2(x(i))} ${n2(y(v))}`;
    pen = true;
  });
  return d;
}

export function pieRows(spec: ChartSpec): { label: string; value: number }[] {
  const rows = spec.labels.map((label, i) => ({ label, value: spec.series[0].values[i] ?? 0 })).filter((r) => r.value > 0);
  return rows.length > MAX_SERIES ? [...rows.slice(0, MAX_SERIES - 1), { label: `Other (${rows.length - MAX_SERIES + 1})`, value: rows.slice(MAX_SERIES - 1).reduce((n, r) => n + r.value, 0) }] : rows;
}
export const pieShare = (v: number, total: number): string => `${((v / total) * 100).toFixed(v / total < 0.1 ? 1 : 0)}%`;

/** `Response time by route` → `response-time-by-route`. */
export const chartFileName = (title: unknown): string => (typeof title === 'string' ? title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) : '') || 'chart';
