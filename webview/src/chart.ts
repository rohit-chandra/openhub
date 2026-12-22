import { MAX_SERIES, chartNumber, niceTicks, parseChart } from '../../src/shared/visuals';
import type { ChartSpec } from '../../src/shared/visuals';

/**
 * Charts of `openhub-chart` blocks, drawn by the chat itself from the numbers in the block: no
 * model code runs. Everything the model wrote goes in as text (`textContent`), never as markup.
 *
 * Each value is readable without colour and without a mouse: bars and points are named, the line
 * under the chart says what is picked, and a table with every number is one click away.
 */
const SVG = 'http://www.w3.org/2000/svg';

function el(tag: string, cls?: string, text?: string): HTMLElement {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text !== undefined) e.textContent = text;
  return e;
}
function svg(tag: string, attrs: Record<string, string | number>): SVGElement {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  return e;
}
const color = (i: number): string => `var(--oh-series-${i + 1})`;
const key = (i: number): HTMLElement => {
  const k = el('i', 'chart-key');
  k.style.background = color(i);
  return k;
};

type Pick = (text: string | undefined) => void;

function range(spec: ChartSpec, fromZero: boolean): [number, number] {
  const all = spec.series.slice(0, MAX_SERIES).flatMap((s) => s.values.filter((v): v is number => v !== null));
  const min = Math.min(...all);
  const max = Math.max(...all);
  return fromZero || (min >= 0 && min < max * 0.6) ? [Math.min(0, min), Math.max(0, max)] : [min, max];
}

/** Horizontal bars, one group per label: long names fit, and it works at 300 px. */
function bars(spec: ChartSpec, pick: Pick): HTMLElement {
  const [min, max] = range(spec, true);
  const span = max - min || 1;
  const box = el('div', 'chart-bars');
  const series = spec.series.slice(0, MAX_SERIES);
  spec.labels.forEach((label, i) => {
    const group = el('div', 'chart-group');
    group.append(el('div', 'chart-label', label));
    series.forEach((s, n) => {
      const v = s.values[i];
      if (v === null) return;
      const row = el('button', 'chart-bar') as HTMLButtonElement;
      row.type = 'button';
      const name = `${label}${series.length > 1 ? `, ${s.name}` : ''}: ${chartNumber(v, spec.unit)}`;
      row.setAttribute('aria-label', name);
      const track = el('span', 'chart-track');
      const bar = el('i');
      bar.style.background = color(n);
      bar.style.left = `${((Math.min(0, v) - min) / span) * 100}%`;
      bar.style.width = `${(Math.abs(v) / span) * 100}%`;
      track.append(bar);
      row.append(track, el('span', 'chart-value', chartNumber(v, spec.unit)));
      row.addEventListener('mouseenter', () => pick(name));
      row.addEventListener('focus', () => pick(name));
      row.addEventListener('click', () => pick(name));
      row.addEventListener('mouseleave', () => pick(undefined));
      group.append(row);
    });
    box.append(group);
  });
  return box;
}

function lines(spec: ChartSpec, pick: Pick): HTMLElement {
  const ticks = niceTicks(...range(spec, false));
  const min = ticks[0];
  const span = ticks[ticks.length - 1] - min || 1;
  const count = spec.labels.length;
  const x = (i: number) => (count === 1 ? 50 : (i / (count - 1)) * 100);
  const y = (v: number) => 100 - ((v - min) / span) * 100;
  const series = spec.series.slice(0, MAX_SERIES);
  const box = el('div', 'chart-lines');
  const axis = el('div', 'chart-y');
  for (const t of ticks) {
    const l = el('span', undefined, chartNumber(t, spec.unit));
    l.style.top = `${y(t)}%`;
    axis.append(l);
  }
  axis.style.minWidth = `${Math.max(...ticks.map((t) => chartNumber(t, spec.unit).length))}ch`;
  const plot = el('div', 'chart-plot');
  const art = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const t of ticks) art.append(svg('line', { class: 'chart-grid', x1: 0, x2: 100, y1: y(t), y2: y(t) }));
  series.forEach((s, n) => {
    // A missing number is a gap, not a guess.
    let d = '';
    let pen = false;
    s.values.forEach((v, i) => {
      if (v === null) return void (pen = false);
      d += `${pen ? 'L' : 'M'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`;
      pen = true;
    });
    const path = svg('path', { d, class: 'chart-line' });
    path.style.stroke = color(n);
    art.append(path);
  });
  plot.append(art);
  const guide = el('i', 'chart-guide');
  guide.hidden = true;
  const dots = series.map((_, n) => {
    const dot = el('i', 'chart-dot');
    dot.style.background = color(n);
    dot.hidden = true;
    return dot;
  });
  plot.append(guide, ...dots);
  let at = count - 1;
  const say = (i: number) => `${spec.labels[i]}: ${series.map((s) => `${series.length > 1 ? `${s.name} ` : ''}${chartNumber(s.values[i], spec.unit)}`).join(', ')}`;
  const show = (i: number | undefined) => {
    guide.hidden = i === undefined;
    if (i !== undefined) {
      at = i;
      guide.style.left = `${x(i)}%`;
      plot.setAttribute('aria-valuenow', String(i));
      plot.setAttribute('aria-valuetext', say(i));
    }
    dots.forEach((dot, n) => {
      const v = i === undefined ? null : series[n].values[i];
      dot.hidden = v === null;
      if (v !== null && i !== undefined) {
        dot.style.left = `${x(i)}%`;
        dot.style.top = `${y(v)}%`;
      }
    });
    pick(i === undefined ? undefined : say(i));
  };
  // One stop for the keyboard: the arrow keys walk along the labels.
  plot.tabIndex = 0;
  plot.setAttribute('role', 'slider');
  plot.setAttribute('aria-label', `${spec.title ?? 'Line chart'}: use the arrow keys to read the values`);
  plot.setAttribute('aria-valuemin', '0');
  plot.setAttribute('aria-valuemax', String(count - 1));
  plot.setAttribute('aria-valuenow', String(at));
  plot.setAttribute('aria-valuetext', say(at));
  const near = (e: PointerEvent) => {
    const r = plot.getBoundingClientRect();
    show(Math.max(0, Math.min(count - 1, Math.round(((e.clientX - r.left) / Math.max(1, r.width)) * (count - 1)))));
  };
  plot.addEventListener('pointermove', near);
  plot.addEventListener('pointerdown', near);
  plot.addEventListener('pointerleave', () => document.activeElement !== plot && show(undefined));
  plot.addEventListener('focus', () => show(at));
  plot.addEventListener('blur', () => show(undefined));
  plot.addEventListener('keydown', (e) => {
    const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? at - 1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : undefined;
    if (next === undefined) return;
    e.preventDefault();
    show(Math.max(0, Math.min(count - 1, next)));
  });
  const names = el('div', 'chart-x');
  names.setAttribute('aria-hidden', 'true');
  const shown = count <= 1 ? [0] : [...new Set([0, Math.round((count - 1) / 2), count - 1])];
  for (const i of shown) names.append(el('span', undefined, spec.labels[i]));
  box.append(axis, plot, names);
  return box;
}

/** Shares of a whole: a ring, with every share named beside it. */
function pie(spec: ChartSpec, pick: Pick): HTMLElement {
  let rows = spec.labels.map((label, i) => ({ label, value: spec.series[0].values[i] ?? 0 })).filter((r) => r.value > 0);
  if (rows.length > MAX_SERIES) rows = [...rows.slice(0, MAX_SERIES - 1), { label: `Other (${rows.length - MAX_SERIES + 1})`, value: rows.slice(MAX_SERIES - 1).reduce((n, r) => n + r.value, 0) }];
  const total = rows.reduce((n, r) => n + r.value, 0);
  const box = el('div', 'chart-pie');
  const art = svg('svg', { viewBox: '0 0 42 42', 'aria-hidden': 'true' });
  const legend = el('div', 'chart-shares');
  let from = 0;
  const share = (v: number) => `${((v / total) * 100).toFixed(v / total < 0.1 ? 1 : 0)}%`;
  rows.forEach((r, i) => {
    const part = (r.value / total) * 100;
    // A gap between shares, so neighbours are told apart without their colours.
    const gap = rows.length > 1 ? Math.min(0.8, part / 2) : 0;
    const arc = svg('circle', { cx: 21, cy: 21, r: 15.9155, pathLength: 100, 'stroke-dasharray': `${part - gap} ${100 - part + gap}`, 'stroke-dashoffset': 25 - from });
    arc.style.stroke = color(i);
    const name = `${r.label}: ${chartNumber(r.value, spec.unit)}, ${share(r.value)}`;
    const row = el('button', 'chart-share') as HTMLButtonElement;
    row.type = 'button';
    row.setAttribute('aria-label', name);
    row.append(key(i), el('span', undefined, r.label), el('b', undefined, share(r.value)));
    for (const t of [arc, row]) {
      t.addEventListener('mouseenter', () => pick(name));
      t.addEventListener('click', () => pick(name));
      t.addEventListener('mouseleave', () => pick(undefined));
    }
    row.addEventListener('focus', () => pick(name));
    from += part;
    art.append(arc);
    legend.append(row);
  });
  box.append(art, legend);
  return box;
}

function table(spec: ChartSpec): HTMLElement {
  const box = el('details', 'chart-table');
  box.append(el('summary', undefined, 'Show the numbers'));
  const wrap = el('div', 'chart-scroll');
  const t = el('table');
  const head = el('tr');
  head.append(el('th', undefined, ''), ...spec.series.map((s) => el('th', undefined, s.name)));
  t.append(head);
  spec.labels.forEach((label, i) => {
    const row = el('tr');
    const th = el('th', undefined, label);
    th.setAttribute('scope', 'row');
    row.append(th, ...spec.series.map((s) => el('td', undefined, s.values[i] === null ? '' : chartNumber(s.values[i], spec.unit))));
    t.append(row);
  });
  wrap.append(t);
  box.append(wrap);
  return box;
}

/** Draw the chart into `host`. Returns why not, in plain words, when the block is no chart. */
export function mountChart(host: HTMLElement, source: string): string | undefined {
  const spec = parseChart(source);
  if ('error' in spec) return spec.error;
  host.textContent = '';
  host.className = 'chart';
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', spec.title ?? 'Chart');
  if (spec.title) host.append(el('div', 'chart-title', spec.title));
  const more = spec.type !== 'pie' && spec.series.length > MAX_SERIES;
  if (spec.type !== 'pie' && spec.series.length > 1) {
    const legend = el('div', 'chart-legend');
    spec.series.slice(0, MAX_SERIES).forEach((s, i) => {
      const item = el('span');
      item.append(key(i), document.createTextNode(s.name));
      legend.append(item);
    });
    host.append(legend);
  }
  const rest = [spec.note, more ? `${spec.series.length - MAX_SERIES} more series are in the numbers below.` : ''].filter(Boolean).join(' ');
  const line = el('div', 'chart-pick', rest);
  line.setAttribute('aria-live', 'polite');
  const pick: Pick = (text) => {
    line.textContent = text ?? rest;
    line.classList.toggle('on', text !== undefined);
  };
  host.append(spec.type === 'bar' ? bars(spec, pick) : spec.type === 'line' ? lines(spec, pick) : pie(spec, pick), line, table(spec));
  return undefined;
}
