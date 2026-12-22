/**
 * A short card about the project: how to test, build and run it, and what lives where. Written
 * once, kept on this machine per project, and sent with the first message of every new chat on any
 * engine, so no agent starts from zero. Pure; no `vscode`, no Node.
 */
export interface CardLine {
  label: string;
  value: string;
  /** `command`: can be tried by running it. `place`: a file or folder. `note`: anything else. */
  kind: 'command' | 'place' | 'note';
  /** What the last check showed. Absent: not checked. */
  check?: 'works' | 'failed' | 'gone' | 'running';
  /** "12 s", "exit 1", "not in package.json any more". */
  said?: string;
}
export interface ProjectCard {
  name: string;
  lines: CardLine[];
  /** When its commands were last run. */
  checkedAt?: number;
}
export interface ProjectCardView {
  card: ProjectCard | undefined;
  busy?: 'writing' | 'checking';
  error?: string;
}

export const CARD_MAX_WORDS = 300;
const MAX_LINES = 24;

const words = (t: string): number => t.split(/\s+/).filter(Boolean).length;

/** The card as the user edits it: a line each, "Label: value". */
export function cardText(card: ProjectCard): string {
  return card.lines.map((l) => `${l.label}: ${l.value}`).join('\n');
}

const RUNS = /^(test|unit tests?|build|lint|types?|type ?check|check|format|run|start|dev|install|e2e|end to end)\b/i;

/** The edited text back as a card. A line that did not change keeps what its check showed. */
export function parseCard(text: string, was: ProjectCard): ProjectCard {
  const lines: CardLine[] = [];
  let left = CARD_MAX_WORDS;
  for (const raw of text.split('\n')) {
    const m = /^\s*[-*]?\s*([^:]{1,60}):\s*(.+?)\s*$/.exec(raw);
    if (!m || lines.length >= MAX_LINES) continue;
    const [label, value] = [m[1].trim(), m[2].slice(0, 400)];
    left -= words(label) + words(value);
    if (left < 0) break;
    const same = was.lines.find((l) => l.label === label && l.value === value);
    lines.push(same ?? { label, value, kind: RUNS.test(label) ? 'command' : /^[\w@.-]+(?:[\\/][\w@.-]*)*$/.test(value) && /[\\/.]/.test(value) ? 'place' : 'note' });
  }
  return { ...was, lines };
}

/** What goes with the first message: every line that is still true, with what the last check showed. */
export function cardForAgent(card: ProjectCard | undefined): string | undefined {
  const lines = (card?.lines ?? []).filter((l) => l.check !== 'gone');
  if (!card || !lines.length) return undefined;
  return `About this project (${card.name}), kept by the user in OpenHub:\n${lines.map((l) => `- ${l.label}: ${l.value}${l.check === 'works' ? ' (checked, works)' : l.check === 'failed' ? ` (failed when last checked: ${l.said ?? 'no reason known'})` : ''}`).join('\n')}`;
}

/** Commands worth trying: they end by themselves and change nothing but build output. */
export function checkable(l: CardLine): boolean {
  return l.kind === 'command' && /^(test|unit tests?|build|lint|types?|type ?check|check)\b/i.test(l.label) && !/\b(watch|serve|dev|start|deploy|publish|release)\b/i.test(l.value);
}

export const PLACES_SYSTEM = 'You describe a code project from its file list. Answer with the JSON you are asked for and nothing else.';

export function placesRequest(name: string, files: readonly string[], readme: string): string {
  return [
    `Below are the files of the project "${name}" and the start of its README. Pick the 4 to 8 folders or files a developer most needs to know, and say in 2 to 5 words what each one holds.`,
    'Answer with only a JSON array: [{"label": "Chat window", "path": "webview/src"}]. Use paths exactly as they are in the list (a folder without its last slash). Do not guess: leave out what the names do not make clear.',
    `<files>\n${files.join('\n')}\n</files>`,
    readme.trim() ? `<readme>\n${readme.trim().slice(0, 4000)}\n</readme>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The places in the model's answer that are really in the list. */
export function parsePlaces(answer: string, files: readonly string[]): CardLine[] {
  const from = answer.indexOf('[');
  const to = answer.lastIndexOf(']');
  if (from < 0 || to < from) return [];
  let list: unknown;
  try {
    list = JSON.parse(answer.slice(from, to + 1));
  } catch {
    return [];
  }
  if (!Array.isArray(list)) return [];
  const known = new Set(files);
  for (const f of files) for (let i = f.lastIndexOf('/'); i > 0; i = f.lastIndexOf('/', i - 1)) known.add(f.slice(0, i));
  const out: CardLine[] = [];
  for (const x of list as { label?: unknown; path?: unknown }[]) {
    if (typeof x?.label !== 'string' || typeof x.path !== 'string') continue;
    const value = x.path.replace(/^\.\//, '').replace(/\/+$/, '');
    const label = x.label.replace(/[\s:]+/g, ' ').trim().slice(0, 60);
    if (label && known.has(value) && !out.some((l) => l.value === value)) out.push({ label, value, kind: 'place' });
  }
  return out.slice(0, 8);
}
