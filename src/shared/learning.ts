/**
 * Learning from what the user does: changes they undo or rewrite, commands they deny, a line their
 * own skill lacks, and the effort and the model they usually pick. One time says nothing; the third
 * similar one, in different chats, is a question to the user. Nothing here counts without their
 * click, and allowing something is never learned. Pure; no `vscode`, no Node.
 */
import { cleanLesson } from './lessons';
import { sameTask } from './repeats';
import type { SkillTestView } from './skillTest';
import { readDiff } from './weakened';
import type { EngineId, ModelRef } from './types';

/* --------------------------------------------- undone, rewritten and denied */

export type DidKind = 'undid' | 'rewrote' | 'denied';
export interface Did {
  kind: DidKind;
  at: number;
  /** `engine:session`: three times in one chat are one time. */
  chat: string;
  /** The piece itself, short: what was undone or written instead, or the command. */
  text: string;
  /** The one line that is shown. */
  line: string;
  words: string[];
  /** What kind of change it was, whatever its words: comments, a new document… */
  shapes: string[];
  /** The kind of file (`ts`), or the program of a command. */
  of: string;
}

export const DID_TIMES = 3;
const DID_DAYS = 30;
const MAX_DID = 120;
const DAY = 86_400_000;
const PIECE_CHARS = 700;
const LINE_CHARS = 90;

const COMMENT = /^\s*(?:\/\/|\/\*|\*(?:\s|\/|$)|#(?!include|!|\[|region|\d|[a-z-]+\s*\{)|--\s|<!--|"""|''')/;
const SHAPES: [string, (path: string, line: string) => boolean][] = [
  ['comments', (p, l) => !/\.(?:md|mdx|txt|ya?ml|toml)$/i.test(p) && COMMENT.test(l)],
  ['logging', (_p, l) => /\bconsole\.(?:log|debug|info)\s*\(|^\s*print(?:ln)?!?\s*\(|\blogger?\.(?:debug|info)\s*\(/.test(l)],
  ['error handling', (_p, l) => /^\s*(?:\}\s*)?(?:try\b|catch\b|except\b)/.test(l)],
  ['dependency', (p, l) => /(?:^|\/)(?:package\.json|requirements[^/]*\.txt|pyproject\.toml|Cargo\.toml|go\.mod|Gemfile)$/.test(p) && /["'\w-]+\s*(?:"\s*:|[=><~]=|=|\sv\d)/.test(l)],
  ['import', (_p, l) => /^\s*(?:import\b|from\s+\S+\s+import\b|(?:const|let|var)\s.*\brequire\()/.test(l)],
];
const extOf = (path: string): string => /\.([\w]+)$/.exec(path)?.[1].toLowerCase() ?? path.split('/').pop()!.toLowerCase();
const family = (ext: string): string => ({ tsx: 'ts', mts: 'ts', cts: 'ts', js: 'ts', jsx: 'ts', mjs: 'ts', cjs: 'ts', scss: 'css', less: 'css', mdx: 'md', yml: 'yaml', hpp: 'cpp', cc: 'cpp', h: 'cpp' })[ext] ?? ext;

const STOP = new Set('the a an to of in is it if for and or not this that with from return const let var function import export new null true false undefined none self class def end else async await string number void public private static type interface'.split(' '));
/** The names in a line of code, split where people split them. */
function wordsIn(text: string): string[] {
  const all = text.replace(/([a-z\d])([A-Z])/g, '$1 $2').toLowerCase().match(/\p{L}[\p{L}]+/gu) ?? [];
  return [...new Set(all)].filter((w) => w.length > 2 && !STOP.has(w)).slice(0, 30);
}
const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1).trimEnd()}…` : t);
const bare = (t: string): string => t.replace(/\s+/g, '');

/** One change the user took back, from its diff (agent's lines as `+`). Undefined: nothing worth keeping. */
export function undonePiece(diff: string, chat: string, at: number): Did | undefined {
  for (const f of readDiff(diff)) {
    const lines = f.hunks.flat();
    const was = new Set(lines.filter((l) => l.sign === '-').map((l) => bare(l.text)));
    const added = lines.filter((l) => l.sign === '+' && l.text.trim() && !was.has(bare(l.text))).map((l) => l.text);
    if (!added.length) continue;
    const shapes = SHAPES.filter(([, is]) => added.some((l) => is(f.path, l))).map(([name]) => name);
    if (f.status === 'A') shapes.push(/\.(?:md|mdx|txt|rst)$/i.test(f.path) ? 'new document' : /(?:test|spec)/i.test(f.path) ? 'new test' : 'new file');
    const line = added.find((l) => shapes[0] && SHAPES.find(([n]) => n === shapes[0])?.[1](f.path, l)) ?? added[0];
    return { kind: 'undid', at, chat, of: family(extOf(f.path)), text: clip(`${f.path}\n${added.map((l) => `+ ${l.trim()}`).join('\n')}`, PIECE_CHARS), line: clip(f.status === 'A' && !SHAPES.some(([n]) => n === shapes[0]) ? f.path : line.trim(), LINE_CHARS), words: wordsIn(added.join('\n')), shapes };
  }
  return undefined;
}

/**
 * What the user wrote in place of the agent's own lines. `agent`: the diff of its reply, `user`:
 * of their edits since. Formatting, moved lines and lines the agent did not write do not count.
 */
export function rewrittenPiece(agent: string, user: string, chat: string, at: number): Did | undefined {
  const theirs = new Map(readDiff(agent).map((f) => [f.path, new Set(f.hunks.flat().filter((l) => l.sign === '+' && l.text.trim()).map((l) => bare(l.text)))]));
  const files = readDiff(user);
  // Many files at once are a branch, a formatter or a generator.
  if (files.length > 5) return undefined;
  for (const f of files) {
    const mine = theirs.get(f.path);
    if (!mine || f.status !== 'M') continue;
    for (const hunk of f.hunks) {
      const now = hunk.filter((l) => l.sign === '+' && l.text.trim());
      const gone = hunk.filter((l) => l.sign === '-' && mine.has(bare(l.text)));
      const fresh = now.filter((l) => !hunk.some((o) => o.sign === '-' && bare(o.text) === bare(l.text)));
      if (!gone.length || !fresh.length || bare(gone.map((l) => l.text).join('')) === bare(now.map((l) => l.text).join(''))) continue;
      const out = gone.map((l) => l.text);
      return {
        kind: 'rewrote',
        at,
        chat,
        of: family(extOf(f.path)),
        text: clip(`${f.path}\n${out.map((l) => `- ${l.trim()}`).join('\n')}\n${fresh.map((l) => `+ ${l.text.trim()}`).join('\n')}`, PIECE_CHARS),
        line: clip(`${out[0].trim()} → ${fresh[0].text.trim()}`, LINE_CHARS),
        words: wordsIn([...out, ...fresh.map((l) => l.text)].join('\n')),
        shapes: SHAPES.filter(([, is]) => out.some((l) => is(f.path, l)) && !fresh.some((l) => is(f.path, l.text))).map(([name]) => name),
      };
    }
  }
  return undefined;
}

/** A command the user denied: known by its first two words (`npm publish`). */
export function deniedPiece(command: string, chat: string, at: number): Did | undefined {
  // Codex starts a shell for each command.
  const inner = /^\S*(?:bash|zsh|sh)(?:\.exe)?\s+-l?c\s+(['"])([\s\S]*)\1$/.exec(command.trim())?.[2] ?? command.trim();
  const line = inner.split('\n')[0].trim();
  const [program, next] = line.split(/\s+/);
  if (!program || !/^[\w.@/\\-]+$/.test(program)) return undefined;
  const of = next && /^[a-z][\w:-]*$/i.test(next) ? `${program} ${next}` : program;
  return { kind: 'denied', at, chat, of, text: clip(line, PIECE_CHARS), line: clip(line, LINE_CHARS), words: [], shapes: [] };
}

export function similar(a: Did, b: Did): boolean {
  if (a.kind !== b.kind || a.of !== b.of) return false;
  return a.kind === 'denied' || a.shapes.some((s) => b.shapes.includes(s)) || (a.words.length > 2 && b.words.length > 2 && sameTask(a.words, b.words));
}

export function readDid(raw: unknown, now: number): Did[] {
  if (!Array.isArray(raw)) return [];
  const str = (v: unknown): v is string => typeof v === 'string';
  return (raw as Partial<Did>[]).filter((d): d is Did => !!d && (d.kind === 'undid' || d.kind === 'rewrote' || d.kind === 'denied') && typeof d.at === 'number' && now - d.at < DID_DAYS * DAY && [d.chat, d.text, d.line, d.of].every(str) && Array.isArray(d.words) && Array.isArray(d.shapes));
}
/** The same thing counts once per chat, by its latest time. */
export const withDid = (list: readonly Did[], d: Did): Did[] => [...list.filter((x) => !(x.chat === d.chat && similar(x, d))), d].slice(-MAX_DID);
/** The last three of its kind, when there are three. */
export function thirdTime(list: readonly Did[], d: Did): Did[] | undefined {
  const same = list.filter((x) => x !== d && similar(x, d)).sort((a, b) => a.at - b.at);
  return same.length >= DID_TIMES - 1 ? [...same.slice(1 - DID_TIMES), d] : undefined;
}

export const DID_SYSTEM = 'You find what a user does not want a coding agent to write. Answer with the JSON you are asked for and nothing else.';
export function didRequest(three: readonly Did[], kept: readonly string[]): string {
  const undid = three[0].kind === 'undid';
  return [
    undid ? 'A coding agent made the changes below in different chats, and each time the user took them back. The lines the agent had added begin with "+".' : 'A coding agent wrote the lines that begin with "-" in different chats, and each time the user replaced them by hand with the lines that begin with "+".',
    'Say whether the same reason explains all of them. If you cannot name one thing they have in common, or it is only that they are about the same part of the program, there is no rule. When unsure, there is none.',
    'Answer with only a JSON object with these fields, in this order:',
    '"common": what all of them have in common, in a few words, or "".\n"rule": "" when there is no rule. Otherwise one plain instruction of at most 20 words that would have prevented all of them. It is about how code is written, not about these files.',
    three.map((d, i) => `<change number="${i + 1}">\n${d.text}\n</change>`).join('\n'),
    kept.length ? `Rules the user has already, which need no second one:\n${kept.slice(0, 20).map((k) => `- ${k}`).join('\n')}` : '',
  ].filter(Boolean).join('\n\n');
}

const objectIn = (answer: string): Record<string, unknown> | undefined => {
  try {
    const o: unknown = JSON.parse(/\{[\s\S]*\}/.exec(answer)?.[0] ?? '');
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};
export function parseDidRule(answer: string): string | undefined {
  const o = objectIn(answer);
  if (!o || typeof o.common !== 'string' || !o.common.trim() || typeof o.rule !== 'string') return undefined;
  const rule = cleanLesson(o.rule);
  return rule && rule.split(' ').length <= 30 ? rule : undefined;
}
export const denyRule = (d: Did): string => `Never run \`${d.of}\``;

/* --------------------------------------------------- a line for an own skill */

export const SKILL_LINE_SYSTEM = 'You decide whether a user\'s message shows that the instructions of a skill lack something. Answer with the JSON you are asked for and nothing else.';
export function skillLineRequest(steps: string, message: string): string {
  return [
    'An agent followed the skill below. Then the user wrote the message under it.',
    'Decide whether the message says that a step was forgotten or done wrong, so that the skill has to say it from now on. A new wish, a question, thanks, or something that holds for this one time only is no reason to change the skill. When unsure, it is none.',
    'Answer with only a JSON object with these fields, in this order:',
    '"lacks": true or false.\n"line": "" when nothing is lacking. Otherwise the one step to add, as a plain instruction of at most 25 words. Take commands, names and paths exactly as they are typed.\n"after": the number of the line in <skill> after which it belongs, or 0 for the beginning.',
    `<skill>\n${steps.split('\n').map((l, i) => `${i + 1}| ${l}`).join('\n')}\n</skill>`,
    `<message>\n${message.trim().slice(0, 1500)}\n</message>`,
  ].join('\n\n');
}
export function parseSkillLine(answer: string, steps: string): { line: string; after: number } | undefined {
  const o = objectIn(answer);
  if (o?.lacks !== true || typeof o.line !== 'string') return undefined;
  const line = o.line.replace(/\s+/g, ' ').replace(/^\s*(?:[-*]|\d+[.)|])\s*/, '').trim();
  const n = steps.split('\n').length;
  const after = Number(o.after);
  if (!line || line.length > 240 || bare(steps.toLowerCase()).includes(bare(line.toLowerCase()))) return undefined;
  return { line, after: Number.isInteger(after) && after >= 0 && after <= n ? after : n };
}

const NUMBERED = /^(\s*)(\d+)([.)])\s+/;
/** The steps with one more line, in the list's own form; the numbers after it move on. */
export function withSkillLine(steps: string, { line, after }: { line: string; after: number }): string {
  const lines = steps.split('\n');
  let at = after;
  // Not between a step and what belongs to it.
  while (at > 0 && at < lines.length && /^\s{2,}\S/.test(lines[at])) at++;
  const near = [...lines.slice(0, at).reverse(), ...lines.slice(at)].find((l) => NUMBERED.test(l) || /^\s*[-*]\s+/.test(l));
  const n = near && NUMBERED.exec(near);
  if (!n) return [...lines.slice(0, at), near ? `${/^\s*[-*]\s+/.exec(near)![0]}${line}` : line, ...lines.slice(at)].join('\n');
  const before = lines.slice(0, at).filter((l) => NUMBERED.exec(l)?.[1] === n[1]);
  const number = before.length ? Number(NUMBERED.exec(before.at(-1)!)![2]) + 1 : Number(n[2]);
  let next = number;
  let on = true;
  const rest = lines.slice(at).map((l) => {
    const m = NUMBERED.exec(l);
    // Only the list the line went into: another one that starts over keeps its numbers.
    if (!m || m[1] !== n[1] || !on) return l;
    if (Number(m[2]) !== next) return (on = false), l;
    next++;
    return l.replace(NUMBERED, `${m[1]}${next}${m[3]} `);
  });
  return [...lines.slice(0, at), `${n[1]}${number}${n[3]} ${line}`, ...rest].join('\n');
}

export interface DiffLine {
  sign: '+' | '-' | ' ';
  text: string;
}
/** The new line with the one before and after it. */
export function skillDiff(steps: string, next: string, line: string): DiffLine[] {
  const now = next.split('\n');
  const at = now.findIndex((l, i) => l.endsWith(line) && steps.split('\n')[i] !== l);
  const same = (i: number): DiffLine[] => (now[i]?.trim() ? [{ sign: ' ', text: now[i] }] : []);
  return at < 0 ? [] : [...same(at - 1), { sign: '+', text: now[at] }, ...same(at + 1)];
}

export interface SkillVersion {
  at: number;
  what: string;
  when: string;
  steps: string;
}
export const MAX_VERSIONS = 10;
export function readVersions(raw: unknown): SkillVersion[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<SkillVersion>[]).filter((v): v is SkillVersion => !!v && typeof v.at === 'number' && [v.what, v.when, v.steps].every((x) => typeof x === 'string')).slice(-MAX_VERSIONS);
}

/* ------------------------------------------------ the usual effort and model */

/** How the kinds of work are called in "High effort for reviews". */
export const JOB_NAMES: Record<string, string> = { ci: 'CI fixes', comments: 'review comments', conflicts: 'merge conflicts', security: 'security checks', pr: 'pull requests', commit: 'commits', review: 'reviews', e2e: 'end-to-end tests', tdd: 'test-first work', tests: 'tests', diagram: 'diagrams', sql: 'SQL', perf: 'performance work', spec: 'specs', tickets: 'tickets', docs: 'documentation', docker: 'Docker files', xlsx: 'spreadsheets', docx: 'Word documents', pptx: 'slides', pdf: 'PDFs', mcp: 'MCP servers', frontend: 'page designs', a11y: 'accessibility', meeting: 'meeting notes', refactor: 'refactoring', debug: 'debugging' };

export interface EffortPick {
  job: string;
  effort: string;
}
export const HABIT_OF = 10;
export const HABIT_MIN = 8;
const MAX_PICKS = 200;
export const readPicks = (raw: unknown): EffortPick[] => (Array.isArray(raw) ? (raw as Partial<EffortPick>[]).filter((p): p is EffortPick => !!p && typeof p.job === 'string' && typeof p.effort === 'string') : []);
export const withPick = (list: readonly EffortPick[], p: EffortPick): EffortPick[] => [...list, p].slice(-MAX_PICKS);

/** The effort picked for a kind of work 8 of the last 10 times. Not when the user picks it for everything: then it says nothing about this work. */
export function usualEffort(list: readonly EffortPick[], job: string): { effort: string; times: number; of: number } | undefined {
  const mine = list.filter((p) => p.job === job).slice(-HABIT_OF);
  const last = mine.at(-1)?.effort;
  const times = mine.filter((p) => p.effort === last).length;
  if (!last || times < HABIT_MIN) return undefined;
  const others = list.filter((p) => p.job !== job).slice(-HABIT_OF);
  return others.length && others.every((p) => p.effort === last) ? undefined : { effort: last, times, of: mine.length };
}

export interface ModelUse extends ModelRef {
  effort?: string;
}
const MAX_USES = 20;
const USES_MIN = 3;
export const readUses = (raw: unknown): ModelUse[] => (Array.isArray(raw) ? (raw as Partial<ModelUse>[]).filter((u): u is ModelUse => !!u && typeof u.providerId === 'string' && typeof u.modelId === 'string' && (u.effort === undefined || typeof u.effort === 'string')) : []);
export const withUse = (list: readonly ModelUse[], u: ModelUse): ModelUse[] => [...list, u].slice(-MAX_USES);

/**
 * The model the user works with, over all projects: most of the last 20 messages, and at least
 * three. `there`: the models that can be picked now. With the effort it had most often.
 */
export function usualModel(list: readonly ModelUse[], there: readonly ModelRef[]): ModelUse | undefined {
  const uses = list.filter((u) => there.some((m) => m.providerId === u.providerId && m.modelId === u.modelId));
  const count = <T>(xs: readonly T[], k: (x: T) => string): [string, number] | undefined => {
    const n = new Map<string, number>();
    // From the end: of two that are used as often, the one used last.
    for (const x of [...xs].reverse()) n.set(k(x), (n.get(k(x)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1])[0];
  };
  const id = (u: ModelRef) => `${u.providerId}\n${u.modelId}`;
  const top = count(uses, id);
  if (!top || top[1] < USES_MIN || top[1] * 2 <= list.length) return undefined;
  const mine = uses.filter((u) => id(u) === top[0]);
  const effort = count(mine, (u) => u.effort ?? '')?.[0];
  return { providerId: mine[0].providerId, modelId: mine[0].modelId, ...(effort ? { effort } : {}) };
}

/* ---------------------------------------------------------------- the view */

interface At {
  engine: EngineId;
  sessionId: string;
}
export interface HabitView {
  job: string;
  /** "High effort for reviews" */
  text: string;
  at: number;
}
export interface LearnState {
  /** The user just denied this command: they can say why. */
  denied?: At & { command: string };
  /** A line their own skill lacks. */
  skill?: At & { id: string; name: string; line: string; diff: DiffLine[]; /** It can be tested first; otherwise why not. */ test?: true; noTest?: string };
  /** The line is tested, or was, and the user has not decided yet (`skillTest.ts`). */
  test?: SkillTestView;
  /** The skill was changed, until the next message. */
  changed?: At & { id: string; name: string };
  habit?: At & { job: string; title: string; effort: string };
  /** The usual effort went with this message. */
  used?: At & { job: string; text: string };
  habits: HabitView[];
  /** A newer version of the model in use is out (`src/ui/newerModel.ts`). `to` and `from`: names as the message box shows them. */
  newer?: { engine: EngineId; key: string; from: string; to: string; note: string };
  /** The user switched to it, until the next message. */
  moved?: { engine: EngineId; sessionId: string | undefined; from: string; text: string };
  error?: string;
}
export const NO_LEARN: LearnState = { habits: [] };

export type LearnAction =
  | { kind: 'denyWhy'; text: string }
  | { kind: 'denyClose' }
  | { kind: 'skillLineAdd' }
  | { kind: 'skillLineEdit' }
  | { kind: 'skillLineRemember' }
  | { kind: 'skillLineNo' }
  | { kind: 'skillLineUndo' }
  | { kind: 'skillTest' }
  | { kind: 'skillTestStop' }
  | { kind: 'skillTestAdd' }
  | { kind: 'skillTestLeave' }
  | { kind: 'skillTestBeside' }
  | { kind: 'skillBack'; id: string; at: number }
  | { kind: 'habitYes' }
  | { kind: 'habitLater' }
  | { kind: 'habitNever' }
  | { kind: 'habitStop'; job: string }
  | { kind: 'newerSwitch' }
  | { kind: 'newerKeep' }
  | { kind: 'newerLater' }
  | { kind: 'newerNever' }
  | { kind: 'newerBack' };
