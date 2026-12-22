/**
 * Live visuals: a reply can hold a drawing that moves (`openhub-visual`: HTML, CSS and
 * JavaScript run in a sealed frame, see `webview/src/visual/`) or a chart OpenHub draws itself
 * from a few numbers (`openhub-chart`: JSON, see `webview/src/chart.ts`).
 *
 * The model is told about them only with a message that asks for something visual, after a
 * marker the chat does not show, so every other message costs nothing. They are only code
 * blocks, so they work with every engine. No `vscode`, no Node.
 */
import { VISUAL_MARKER, addedInstructionsAt } from './htmlPreview';

export const LIVE_LANG = 'openhub-visual';
export const CHART_LANG = 'openhub-chart';

const first = (lang: string | undefined): string => (lang ?? '').trim().split(/\s+/)[0].toLowerCase();
export const isLiveLang = (lang: string | undefined): boolean => first(lang) === LIVE_LANG;
export const isChartLang = (lang: string | undefined): boolean => first(lang) === CHART_LANG;

const CHART_LINES = [
  `For a chart of numbers, write ONE fenced code block whose language is \`${CHART_LANG}\` with JSON only; the chat draws it: {"type":"bar"|"line"|"pie","title":"…","unit":"ms","labels":["…"],"series":[{"name":"…","values":[1,2]}],"note":"where the numbers come from"}. Use real numbers only, never made-up ones.`,
];
const LIVE_LINES = [
  `For a drawing, animation, simulation or 3D model, write ONE fenced code block whose language is \`${LIVE_LANG}\` with a self-contained HTML fragment: markup, a <style> and a <script>. It runs in the chat in a sealed frame.`,
  'Available: canvas, SVG, sliders and buttons, and three.js as the global THREE (with THREE.OrbitControls). Not available: the network, other libraries, storage, eval, workers, sound, BigInt.',
  'Attach events with addEventListener. Animate with requestAnimationFrame (about 30 frames a second); no loop may run longer than a second. Let the picture answer sliders and dragging by itself.',
  'It is shown in a side bar 300 to 700 px wide: use the full width, a height of about 300 px, resize with the window, transparent background. Colours: openhub.colors.text, .muted, .border, .background, .blue, .orange, .aqua, .yellow, .magenta, .green, .violet, .red.',
];
const IMAGE_LINE = 'If the user wants an image file (a photo, an illustration) and you have a tool that makes images, use it. If you have none, say so in one sentence and offer a drawing instead; never claim to have made an image.';

/** What the model is told with a message that asks for something visual. */
export function visualInstructions(live: boolean): string {
  return ['The chat can show visuals in your reply. Use one only if it helps with what was asked, with a sentence of text before it; if the request is about code in the project, just do that work.', ...CHART_LINES, ...(live ? LIVE_LINES : []), IMAGE_LINE].join('\n');
}

const ASK = String.raw`(?:show|draw|make|create|give|render|generate|build|sketch|produce|explain|present|display|see|need|want|add)`;
const THING = String.raw`(?:charts?|graphs?|plots?|diagrams?|animations?|simulations?|visuals?|visuali[sz]ations?|illustrations?|infographics?|pictures?|drawings?|images?|sketch|3-?d(?:\s+\w+){0,2})`;
const PATTERNS = [
  /\b(?:visuali[sz]e|illustrate|animate|simulate)\b/,
  /\bdraw\s+(?:me|us|a|an|the|how|it|this|that|what|two|three)\b/,
  new RegExp(String.raw`\b${ASK}\b(?:\W+[\w'-]+){0,6}?\W+${THING}\b`),
  /^(?:please\s+|can you\s+|could you\s+)?(?:chart|plot|graph|sketch|diagram)\s+\w/,
  /\b(?:as|with|in)\s+an?\s+(?:interactive\s+|animated\s+|live\s+|bar\s+|line\s+|pie\s+)*(?:chart|graph|plot|diagram|animation|simulation|visual|picture|drawing)\b/,
  /\bin\s+3-?d\b/,
  /\bshow\s+me\s+(?:visually|how\b.*\b(?:works?|moves?|spins?|turns?|looks?|spreads?))/,
];
/** Work on code that only mentions something visual: a component, a bug, a file, a library. */
const ABOUT_CODE = [
  /\b(?:component|endpoint|class|function|method|module|props?|unit tests?|tests?|lint|typescript|css|refactor|rename|bug|crash(?:es)?|stack trace|dockerfile|docker|sql|migration|pull request|commit)\b/,
  /\b(?:graph\s*(?:ql|database|traversal)|call graph|dependency graph|draw calls?|knowledge graph|langgraph)\b/,
  /(?:^|\s)(?:\.{0,2}\/)?[\w-]+(?:\/[\w.-]+)+\.\w{1,5}\b/,
  /\b[\w-]+\.(?:tsx?|jsx?|py|css|html|java|go|rs|vue|svelte|cs)\b/,
];

/** Whether a message asks for something to look at, so the model is told what the chat can draw. */
export function wantsVisual(message: string): boolean {
  // Code and quoted output say nothing about what is asked.
  const text = message.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`]*`/g, ' ').slice(0, 4000).toLowerCase().trim();
  if (/\blive visual\b/.test(text)) return true;
  if (!text || !PATTERNS.some((p) => p.test(text))) return false;
  // "Show me a diagram of how this function works" still asks for a picture.
  return !ABOUT_CODE.some((p) => p.test(text)) || /\b(?:visuali[sz]e|illustrate|show me|draw me|explain)\b/.test(text);
}

/** The message as it is sent: with the instructions when it asks for something visual, else untouched. */
export function withVisualInstructions(message: string, live: boolean): string {
  if (addedInstructionsAt(message) !== -1 || !wantsVisual(message)) return message;
  return `${message}\n\n${VISUAL_MARKER}\n${visualInstructions(live)}`;
}

/* ------------------------------------------------------------------ charts */

export interface ChartSeries {
  name: string;
  /** `null`: no number for that label. */
  values: (number | null)[];
}
export interface ChartSpec {
  type: 'bar' | 'line' | 'pie';
  title?: string;
  unit?: string;
  note?: string;
  labels: string[];
  series: ChartSeries[];
}

/** Colours are never cycled: at most this many series are drawn, the others stay in the table. */
export const MAX_SERIES = 8;
const MAX_LABELS = 500;

const str = (v: unknown, max = 200): string | undefined => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : typeof v === 'number' ? String(v) : undefined);
const num = (v: unknown): number | null => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** Read a chart's JSON. Model output, so everything is checked; `error` says what is wrong in plain words. */
export function parseChart(source: string): ChartSpec | { error: string } {
  if (source.length > 200_000) return { error: 'the chart has too much data' };
  let raw: unknown;
  try {
    raw = JSON.parse(source);
  } catch {
    return { error: 'its data is not valid JSON' };
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { error: 'its data is not a chart' };
  const r = raw as Record<string, unknown>;
  const kind = String(r.type ?? 'bar').toLowerCase();
  const type = kind === 'line' || kind === 'area' ? 'line' : kind === 'pie' || kind === 'donut' || kind === 'doughnut' || kind === 'share' ? 'pie' : kind === 'bar' || kind === 'column' ? 'bar' : undefined;
  if (!type) return { error: `"${kind.slice(0, 30)}" is not a chart OpenHub draws (bar, line and pie are)` };
  let labels: string[];
  let series: ChartSeries[];
  if (Array.isArray(r.data) && !r.series) {
    const rows = (r.data as unknown[]).filter((d): d is Record<string, unknown> => !!d && typeof d === 'object');
    labels = rows.map((d) => str(d.label ?? d.name) ?? '');
    series = [{ name: str(r.unit) ?? 'Value', values: rows.map((d) => num(d.value)) }];
  } else {
    labels = Array.isArray(r.labels) ? r.labels.map((l) => str(l) ?? '') : [];
    series = (Array.isArray(r.series) ? r.series : [])
      .filter((s): s is Record<string, unknown> => !!s && typeof s === 'object')
      .map((s, i) => ({ name: str(s.name) ?? `Series ${i + 1}`, values: (Array.isArray(s.values) ? s.values : Array.isArray(s.data) ? s.data : []).map(num) }));
  }
  if (labels.length === 0 || series.length === 0) return { error: 'it has no labels or no values' };
  if (labels.length > MAX_LABELS || series.length > 50) return { error: 'the chart has too much data' };
  series = series.map((s) => ({ name: s.name, values: labels.map((_, i) => s.values[i] ?? null) }));
  if (!series.some((s) => s.values.some((v) => v !== null))) return { error: 'it has no numbers' };
  if (type === 'pie') {
    if (series.length > 1) return { error: 'a pie chart shows one series of numbers' };
    if (series[0].values.some((v) => v !== null && v < 0)) return { error: 'a pie chart cannot show negative numbers' };
    if (series[0].values.reduce<number>((n, v) => n + (v ?? 0), 0) <= 0) return { error: 'its numbers add up to nothing' };
  }
  return { type, title: str(r.title), unit: str(r.unit, 20), note: str(r.note, 400), labels, series };
}

/** Round steps for an axis that covers `min` to `max`, zero included for bars. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (!(max > min)) max = min + (Math.abs(min) || 1);
  const rough = (max - min) / count;
  const pow = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * pow).find((s) => s >= rough) ?? 10 * pow;
  const out: number[] = [];
  const from = Math.floor(min / step);
  const to = Math.ceil(max / step);
  for (let i = from; i <= to && out.length < 50; i++) out.push(Number((i * step).toPrecision(12)));
  return out;
}

export const chartNumber = (n: number | null, unit?: string): string => {
  if (n === null) return 'no number';
  const s = n.toLocaleString(undefined, { maximumFractionDigits: Math.abs(n) >= 100 ? 1 : 3 });
  return !unit ? s : unit === '%' ? `${s}%` : /^[$€£₹¥]$/.test(unit) ? `${n < 0 ? '-' : ''}${unit}${s.replace(/^-/, '')}` : `${s} ${unit}`;
};
