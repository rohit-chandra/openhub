import { MAX_SERIES, chartNumber, niceTicks, parseChart } from '../../src/shared/visuals';
import { axisLabels, chartFileName, chartPart, chartRange, chartSvg, linePath, pieRows, pieShare } from '../../src/shared/chartSvg';
import type { ChartSpec } from '../../src/shared/visuals';
import { svgTextPng } from './diagramPicture';
import { copyMenu, pictureDownload } from './pictureMenu';
import type { Drawn } from './pictureMenu';
import { send } from './store';

/**
 * Charts of `openhub-chart` blocks, drawn by the chat itself from the numbers in the block: no
 * model code runs. Everything the model wrote goes in as text (`textContent`), never as markup.
 *
 * The reader can look closer: a box with the values at the pointer, names that hide their series,
 * dragging across to zoom in, the same numbers as lines, bars or a table, a larger size, and a
 * picture to keep. All of it also works from the keyboard, and nothing is told by colour alone.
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

type View = 'line' | 'bar' | 'pie' | 'numbers';

/** What the reader has chosen; the chart is drawn again from it. */
interface Look {
  view: View;
  hidden: Set<number>;
  from: number;
  to: number;
}

/** A value being read: its label and one row per series. `row`: only that series (a bar). */
interface Reading {
  title: string;
  rows: { key: number; name: string; value: string }[];
  /** Where the box goes, in the drawing: the point it stands beside. */
  x: number;
  y: number;
}
type Read = (r: Reading | undefined) => void;

/** With more labels than this a bar chart is drawn as columns: rows of their own would not end. */
const ROWS_MAX = 24;
/** A drag shorter than this many pixels is a click. */
const DRAG_PX = 6;

const readingText = (r: Reading): string => (r.rows.length === 1 && !r.rows[0].name ? `${r.title}: ${r.rows[0].value}` : `${r.title}: ${r.rows.map((x) => `${x.name} ${x.value}`).join(', ')}`);

/** Horizontal bars, one group per label: long names fit, and it works at 300 px. */
function rowBars(spec: ChartSpec, keys: number[], many: boolean, read: Read): HTMLElement {
  const [min, max] = chartRange(spec, true);
  const span = max - min || 1;
  const box = el('div', 'chart-bars');
  spec.labels.forEach((label, i) => {
    const group = el('div', 'chart-group');
    group.append(el('div', 'chart-label', label));
    spec.series.forEach((s, n) => {
      const v = s.values[i];
      if (v === null) return;
      const row = el('button', 'chart-bar') as HTMLButtonElement;
      row.type = 'button';
      const value = chartNumber(v, spec.unit);
      row.setAttribute('aria-label', `${label}${many ? `, ${s.name}` : ''}: ${value}`);
      const track = el('span', 'chart-track');
      const bar = el('i');
      bar.style.background = color(keys[n]);
      bar.style.left = `${((Math.min(0, v) - min) / span) * 100}%`;
      bar.style.width = `${(Math.abs(v) / span) * 100}%`;
      track.append(bar);
      row.append(track, el('span', 'chart-value', value));
      const show = (at?: { clientX: number }) => {
        const outer = box.getBoundingClientRect();
        const r = row.getBoundingClientRect();
        const end = bar.getBoundingClientRect().right;
        read({ title: label, rows: [{ key: keys[n], name: many ? s.name : '', value }], x: (at ? at.clientX : end) - outer.left, y: r.top - outer.top + r.height / 2 });
      };
      row.addEventListener('pointermove', show);
      row.addEventListener('focus', () => show());
      row.addEventListener('click', () => show());
      row.addEventListener('pointerleave', () => read(undefined));
      row.addEventListener('blur', () => read(undefined));
      group.append(row);
    });
    box.append(group);
  });
  return box;
}

/** Lines or columns over an axis. `zoom`: the reader dragged across some of the labels. */
function plotted(spec: ChartSpec, keys: number[], many: boolean, columns: boolean, read: Read, zoom: (from: number, to: number) => void): HTMLElement {
  const ticks = niceTicks(...chartRange(spec, columns));
  const min = ticks[0];
  const span = ticks[ticks.length - 1] - min || 1;
  const count = spec.labels.length;
  const x = (i: number) => (columns ? ((i + 0.5) / count) * 100 : count === 1 ? 50 : (i / (count - 1)) * 100);
  const y = (v: number) => 100 - ((v - min) / span) * 100;
  const box = el('div', 'chart-lines');
  const axis = el('div', 'chart-y');
  for (const t of ticks) {
    const l = el('span', undefined, chartNumber(t, spec.unit));
    l.style.top = `${y(t)}%`;
    axis.append(l);
  }
  axis.style.minWidth = `${Math.max(...ticks.map((t) => chartNumber(t, spec.unit).length))}ch`;
  const plot = el('div', `chart-plot ${columns ? 'columns' : ''}`);
  const art = svg('svg', { viewBox: '0 0 100 100', preserveAspectRatio: 'none', 'aria-hidden': 'true' });
  for (const t of ticks) art.append(svg('line', { class: 'chart-grid', x1: 0, x2: 100, y1: y(t), y2: y(t) }));
  spec.series.forEach((s, n) => {
    if (columns) {
      const wide = (100 / count) * 0.72;
      const one = wide / spec.series.length;
      let d = '';
      s.values.forEach((v, i) => {
        if (v === null) return;
        const left = x(i) - wide / 2 + n * one;
        d += `M${left.toFixed(3)} ${y(0).toFixed(2)}V${y(v).toFixed(2)}H${(left + one * 0.94).toFixed(3)}V${y(0).toFixed(2)}Z`;
      });
      const path = svg('path', { d, class: 'chart-column' });
      path.style.fill = color(keys[n]);
      art.append(path);
      return;
    }
    const path = svg('path', { d: linePath(s.values, x, y), class: 'chart-line' });
    path.style.stroke = color(keys[n]);
    art.append(path);
  });
  plot.append(art);
  const guide = el('i', 'chart-guide');
  guide.hidden = true;
  const band = el('i', 'chart-band');
  band.hidden = true;
  const dots = spec.series.map((_, n) => {
    const dot = el('i', 'chart-dot');
    dot.style.background = color(keys[n]);
    dot.hidden = true;
    return dot;
  });
  plot.append(band, guide, ...dots);

  let at = count - 1;
  const reading = (i: number): Reading => {
    const values = spec.series.map((s) => s.values[i]).filter((v): v is number => v !== null);
    const mine = plot.getBoundingClientRect();
    const outer = box.getBoundingClientRect();
    return {
      title: spec.labels[i],
      rows: spec.series.map((s, n) => ({ key: keys[n], name: many ? s.name : '', value: chartNumber(s.values[i], spec.unit) })),
      x: mine.left - outer.left + (x(i) / 100) * mine.width,
      y: mine.top - outer.top + ((values.length ? Math.min(...values.map(y)) : 50) / 100) * mine.height,
    };
  };
  const show = (i: number | undefined) => {
    guide.hidden = i === undefined || columns;
    if (i !== undefined) {
      at = i;
      guide.style.left = `${x(i)}%`;
      plot.setAttribute('aria-valuenow', String(i));
      plot.setAttribute('aria-valuetext', readingText(reading(i)));
    }
    dots.forEach((dot, n) => {
      const v = i === undefined ? null : spec.series[n].values[i];
      dot.hidden = v === null || columns;
      if (v !== null && i !== undefined) {
        dot.style.left = `${x(i)}%`;
        dot.style.top = `${y(v)}%`;
      }
    });
    read(i === undefined ? undefined : reading(i));
  };
  // One stop for the keyboard: the arrow keys walk along the labels.
  plot.tabIndex = 0;
  plot.setAttribute('role', 'slider');
  plot.setAttribute('aria-label', `${spec.title ?? 'Chart'}: use the arrow keys to read the values${count > 2 ? ', plus to zoom in' : ''}`);
  plot.setAttribute('aria-valuemin', '0');
  plot.setAttribute('aria-valuemax', String(count - 1));
  plot.setAttribute('aria-valuenow', String(at));
  plot.setAttribute('aria-valuetext', readingText(reading(at)));
  const near = (e: PointerEvent): number => {
    const r = plot.getBoundingClientRect();
    const p = Math.max(0, Math.min(0.9999, (e.clientX - r.left) / Math.max(1, r.width)));
    return columns ? Math.floor(p * count) : Math.round(p * (count - 1));
  };
  let drag: { x: number; from: number; moved: boolean } | undefined;
  plot.addEventListener('pointermove', (e) => {
    const i = near(e);
    show(i);
    if (!drag) return;
    drag.moved ||= Math.abs(e.clientX - drag.x) > DRAG_PX;
    band.hidden = !drag.moved || i === drag.from;
    const [a, b] = [Math.min(drag.from, i), Math.max(drag.from, i)];
    const half = columns ? 50 / count : 0;
    band.style.left = `${x(a) - half}%`;
    band.style.width = `${x(b) - x(a) + half * 2}%`;
  });
  plot.addEventListener('pointerdown', (e) => {
    show(near(e));
    // A finger scrolls the chat; it reads values, and zooms with the buttons of the larger size.
    if (e.pointerType === 'touch' || e.button !== 0) return;
    drag = { x: e.clientX, from: near(e), moved: false };
    plot.setPointerCapture?.(e.pointerId);
  });
  const end = (e: PointerEvent) => {
    const d = drag;
    drag = undefined;
    band.hidden = true;
    const i = near(e);
    if (d?.moved && i !== d.from && e.type === 'pointerup') zoom(Math.min(d.from, i), Math.max(d.from, i));
  };
  plot.addEventListener('pointerup', end);
  plot.addEventListener('pointercancel', end);
  plot.addEventListener('pointerleave', () => !drag && document.activeElement !== plot && show(undefined));
  plot.addEventListener('focus', () => show(at));
  plot.addEventListener('blur', () => show(undefined));
  plot.addEventListener('keydown', (e) => {
    if ((e.key === '+' || e.key === '=') && count > 2) {
      e.preventDefault();
      const reach = Math.max(1, Math.floor(count / 4));
      return zoom(Math.max(0, at - reach), Math.min(count - 1, at + reach));
    }
    const next = e.key === 'ArrowLeft' || e.key === 'ArrowDown' ? at - 1 : e.key === 'ArrowRight' || e.key === 'ArrowUp' ? at + 1 : e.key === 'Home' ? 0 : e.key === 'End' ? count - 1 : undefined;
    if (next === undefined) return;
    e.preventDefault();
    show(Math.max(0, Math.min(count - 1, next)));
  });
  const names = el('div', 'chart-x');
  names.setAttribute('aria-hidden', 'true');
  // As many labels as fit the width they have now.
  let drawn = '';
  const label = () => {
    const width = names.clientWidth || 260;
    const list = axisLabels(spec.labels, width);
    if (list.join() === drawn) return;
    drawn = list.join();
    names.textContent = '';
    for (const i of list) {
      const s = el('span', x(i) < 8 && !columns ? 'first' : x(i) > 92 && !columns ? 'last' : undefined, spec.labels[i]);
      s.style.left = `${x(i)}%`;
      names.append(s);
    }
  };
  label();
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(label).observe(names);
  box.append(axis, plot, names);
  return box;
}

/** Shares of a whole: a ring, with every share named beside it. */
function pie(spec: ChartSpec, read: Read): HTMLElement {
  const rows = pieRows(spec);
  const total = rows.reduce((n, r) => n + r.value, 0);
  const box = el('div', 'chart-pie');
  const art = svg('svg', { viewBox: '0 0 42 42', 'aria-hidden': 'true' });
  const legend = el('div', 'chart-shares');
  let from = 0;
  rows.forEach((r, i) => {
    const part = (r.value / total) * 100;
    // A gap between shares, so neighbours are told apart without their colours.
    const gap = rows.length > 1 ? Math.min(0.8, part / 2) : 0;
    const arc = svg('circle', { cx: 21, cy: 21, r: 15.9155, pathLength: 100, 'stroke-dasharray': `${part - gap} ${100 - part + gap}`, 'stroke-dashoffset': 25 - from });
    arc.style.stroke = color(i);
    const value = `${chartNumber(r.value, spec.unit)}, ${pieShare(r.value, total)}`;
    const row = el('button', 'chart-share') as HTMLButtonElement;
    row.type = 'button';
    row.setAttribute('aria-label', `${r.label}: ${value}`);
    row.append(key(i), el('span', undefined, r.label), el('b', undefined, pieShare(r.value, total)));
    const show = (e?: MouseEvent) => {
      const outer = box.getBoundingClientRect();
      const mine = row.getBoundingClientRect();
      read({ title: r.label, rows: [{ key: i, name: '', value }], x: (e?.type === 'pointermove' ? e.clientX : mine.left + 20) - outer.left, y: (e?.type === 'pointermove' ? e.clientY : mine.top) - outer.top });
    };
    for (const t of [arc, row]) {
      t.addEventListener('pointermove', show as EventListener);
      t.addEventListener('click', () => show());
      t.addEventListener('pointerleave', () => read(undefined));
    }
    row.addEventListener('focus', () => show());
    row.addEventListener('blur', () => read(undefined));
    from += part;
    art.append(arc);
    legend.append(row);
  });
  box.append(art, legend);
  return box;
}

function table(spec: ChartSpec): HTMLElement {
  const wrap = el('div', 'chart-table chart-scroll');
  wrap.tabIndex = 0;
  wrap.setAttribute('role', 'region');
  wrap.setAttribute('aria-label', 'The numbers');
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
  return wrap;
}

/** The box with the values, beside the point and inside the drawing. */
function tipFor(stage: HTMLElement): Read {
  const tip = el('div', 'chart-tip');
  tip.hidden = true;
  tip.setAttribute('aria-hidden', 'true');
  stage.append(tip);
  return (r) => {
    tip.hidden = !r;
    if (!r) return;
    tip.textContent = '';
    tip.append(el('div', 'chart-tip-title', r.title));
    for (const row of r.rows) {
      const line = el('div', 'chart-tip-row');
      line.append(key(row.key), el('span', undefined, row.name), el('b', undefined, row.value));
      tip.append(line);
    }
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const left = r.x + 14 + w > stage.clientWidth ? r.x - 14 - w : r.x + 14;
    tip.style.left = `${Math.max(0, Math.min(stage.clientWidth - w, left))}px`;
    tip.style.top = `${Math.max(0, Math.min(stage.clientHeight - h, r.y - h / 2))}px`;
  };
}

/** Draw the chart into `host`. Returns why not, in plain words, when the block is no chart. */
export function mountChart(host: HTMLElement, source: string): string | undefined {
  const parsed = parseChart(source);
  if ('error' in parsed) return parsed.error;
  const spec = parsed;
  const last = spec.labels.length - 1;
  const look: Look = { view: spec.type, hidden: new Set(), from: 0, to: last };
  host.textContent = '';
  host.className = 'chart';
  host.setAttribute('role', 'group');
  host.setAttribute('aria-label', spec.title ?? 'Chart');

  const button = (text: string, title: string, run: () => void, cls = '') => {
    const b = el('button', `chart-btn ${cls}`, text) as HTMLButtonElement;
    b.type = 'button';
    b.title = title;
    b.addEventListener('click', run);
    return b;
  };
  const head = el('div', 'chart-head');
  if (spec.title) head.append(el('div', 'chart-title', spec.title));
  const tools = el('div', 'chart-tools');
  const reset = button('Reset zoom', 'Show the whole chart again', () => zoom(0, last), 'reset');
  const views: [View, string, string][] =
    spec.type === 'pie'
      ? [['pie', 'Shares', 'Show as shares of a whole'], ['bar', 'Bars', 'Show as bars'], ['numbers', 'Numbers', 'Show the numbers']]
      : [...(last > 0 ? ([['line', 'Lines', 'Show as lines']] as [View, string, string][]) : []), ['bar', 'Bars', 'Show as bars'], ['numbers', 'Numbers', 'Show the numbers']];
  const viewButtons = views.map(([view, name, title]) => [view, button(name, title, () => ((look.view = view), draw()))] as const);
  const full = button('Full size', 'Fill the chat with this chart', () => setFull(!host.classList.contains('full')));
  const copy = button('Copy', 'Copy this chart as a picture', () => copyMenu(copy, drawn()));
  const download = button('Download', 'Save this chart as a picture, an SVG or an Excel file', () => pictureDownload(download, drawn()));
  download.setAttribute('aria-haspopup', 'menu');
  tools.append(reset, ...viewButtons.map(([, b]) => b), copy, download, full);
  head.append(tools);

  const legend = el('div', 'chart-legend');
  const drawnSeries = spec.series.slice(0, MAX_SERIES);
  const many = spec.type !== 'pie' && spec.series.length > 1;
  const names = !many
    ? []
    : drawnSeries.map((s, i) => {
        const b = button('', `Hide or show ${s.name}`, () => {
          if (look.hidden.has(i)) look.hidden.delete(i);
          else if (look.hidden.size < drawnSeries.length - 1) look.hidden.add(i);
          draw();
        });
        b.append(key(i), document.createTextNode(s.name));
        legend.append(b);
        return b;
      });

  const stage = el('div', 'chart-stage');
  const extra = many && spec.series.length > MAX_SERIES ? `${spec.series.length - MAX_SERIES} more series are under Numbers.` : '';
  const line = el('div', 'chart-pick');
  const said = el('div', 'chart-said');
  host.append(head, ...(many ? [legend] : []), stage, line, said);

  function zoom(from: number, to: number): void {
    look.from = from;
    look.to = to;
    draw();
    stage.querySelector<HTMLElement>('.chart-plot')?.focus({ preventScroll: true });
  }
  function draw(): void {
    const focused = stage.contains(document.activeElement);
    stage.textContent = '';
    const show = tipFor(stage);
    const read: Read = (r) => {
      show(r);
      said.textContent = r ? readingText(r) : '';
    };
    const part = chartPart(spec, look.from, look.to, look.hidden);
    // The zoom is of the labels the chart shows, so another one on top of it counts from there.
    const closer = (a: number, b: number) => zoom(look.from + a, look.from + b);
    const rows = spec.type !== 'line' && look.view === 'bar' && part.spec.labels.length <= ROWS_MAX;
    stage.prepend(
      look.view === 'numbers' ? table({ ...spec, labels: part.spec.labels, series: spec.series.map((s) => ({ ...s, values: s.values.slice(look.from, look.to + 1) })) }) : look.view === 'pie' ? pie(spec, read) : rows ? rowBars(part.spec, part.keys, many, read) : plotted(part.spec, part.keys, many, look.view === 'bar', read, closer),
    );
    host.dataset.view = look.view;
    for (const [view, b] of viewButtons) b.setAttribute('aria-pressed', String(view === look.view));
    names.forEach((b, i) => b.setAttribute('aria-pressed', String(!look.hidden.has(i))));
    const zoomed = look.from > 0 || look.to < last;
    reset.hidden = !zoomed;
    const hint = look.view === 'numbers' || rows || look.view === 'pie' ? '' : [!zoomed && last > 2 ? 'Drag across the chart to zoom in.' : '', many ? 'Click a name to hide it.' : ''].filter(Boolean).join(' ');
    line.textContent = [spec.note, extra, hint].filter(Boolean).join(' ');
    if (focused) stage.querySelector<HTMLElement>('.chart-plot, .chart-bar, .chart-share, .chart-scroll')?.focus({ preventScroll: true });
  }
  /** The chart as it is now: this view, this zoom, without the hidden series. */
  function picture(): string {
    const css = getComputedStyle(host);
    const v = (name: string, otherwise: string) => css.getPropertyValue(name).trim() || otherwise;
    const ink = { text: css.color, muted: v('--oh-muted', css.color), border: v('--oh-border', '#8888'), background: v('--vscode-sideBar-background', v('--vscode-editor-background', '#1e1e1e')), series: Array.from({ length: MAX_SERIES }, (_, i) => v(`--oh-series-${i + 1}`, '#888')) };
    const part = chartPart(spec, look.from, look.to, look.hidden);
    const view = look.view === 'numbers' ? spec.type : look.view;
    return chartSvg(part.spec, part.keys, view, ink);
  }
  function drawn(): Drawn {
    const name = chartFileName(spec.title);
    const rows = [['', ...spec.series.map((s) => s.name)], ...spec.labels.map((l, i) => [l, ...spec.series.map((s) => (s.values[i] === null || s.values[i] === undefined ? '' : String(s.values[i])))])];
    return { name, png: () => svgTextPng(picture()), svg: picture, more: [['Excel file (the numbers)', () => send({ type: 'saveTable', format: 'xlsx', rows, name })]] };
  }
  function setFull(on: boolean): void {
    host.classList.toggle('full', on);
    // The browser's top layer: a message is a box of its own that would hold a fixed element in.
    if (on) {
      host.popover = 'manual';
      host.showPopover();
    } else {
      host.hidePopover();
      host.popover = null;
    }
    full.textContent = on ? 'Close' : 'Full size';
    full.title = on ? 'Back into the chat (Esc)' : 'Fill the chat with this chart';
    draw();
    full.focus();
  }
  host.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    if (host.classList.contains('full')) setFull(false);
    else if (look.from > 0 || look.to < last) zoom(0, last);
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  draw();
  return undefined;
}
