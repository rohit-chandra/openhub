/**
 * Lessons: what the user taught an agent once, sent with the first message of every new chat on
 * any engine. A lesson is offered after a correction, or when the same failure was fixed the same
 * way before; nothing is kept without a click. Pure; no `vscode`, no Node.
 */
import { LOOKING, commandFailed, sameCommand } from './circles';
import { stepCommand, stepKind } from './steps';
import type { ChatMessage, EngineId, ToolPart } from './types';

/** `said`: the user corrected the agent. `fixed`: the same fix twice. `own`: written in the list. */
export type LessonFrom = 'said' | 'fixed' | 'own';

/** As it is kept. `scope`: `all`, or the project's id (see `LessonStore`). */
export interface Lesson {
  id: string;
  text: string;
  scope: string;
  from: LessonFrom;
  at: number;
  /** When it was last changed or confirmed: the later one wins where two computers differ. */
  changed: number;
  /** Removed: kept for a while without its text, so another computer removes it too. */
  gone?: boolean;
}

/** As the list shows it. */
export interface LessonView {
  id: string;
  text: string;
  all: boolean;
  from: LessonFrom;
  at: number;
  /** Not confirmed for a long time. */
  old?: boolean;
}

export interface LessonOffer {
  engine: EngineId;
  sessionId: string;
  text: string;
  from: 'said' | 'fixed';
  /** When the same fix was made before. */
  before?: number;
}

export interface LessonsState {
  list: LessonView[];
  offer: LessonOffer | undefined;
  /** Just saved, until the next message. */
  saved: { engine: EngineId; sessionId: string; id: string; all: boolean } | undefined;
  sync: boolean;
  /** What "Copy to AGENTS.md" would add; `exists`: the file is there. `done`: lessons were added. */
  share: { add: string[]; exists: boolean; done?: number } | undefined;
  /** Lessons of other projects are kept too (for "Remove all lessons"). */
  others: number;
  error?: string;
}

export const NO_LESSONS: LessonsState = { list: [], offer: undefined, saved: undefined, sync: false, share: undefined, others: 0 };

export type LessonsAction =
  | { kind: 'lessonSave'; text: string; all: boolean }
  | { kind: 'lessonNo' }
  | { kind: 'lessonUndo' }
  | { kind: 'lessonAdd'; text: string; all: boolean }
  | { kind: 'lessonEdit'; id: string; text: string; all: boolean }
  | { kind: 'lessonKeep'; id: string }
  | { kind: 'lessonRemove'; id: string }
  | { kind: 'lessonsClear' }
  | { kind: 'lessonsSync'; on: boolean }
  | { kind: 'lessonsShare' }
  | { kind: 'lessonsShareWrite' }
  | { kind: 'lessonsShareClose' };

/** Sent with a new chat: the first of the project's lessons, then those for all projects. */
export const LESSONS_SENT = 10;
export const LESSON_CHARS = 200;
const OLD_DAYS = 60;
const DAY = 86_400_000;

export const cleanLesson = (t: string): string =>
  t
    .replace(/\s+/g, ' ')
    .replace(/^\s*[-*•]\s+/, '')
    .trim()
    .slice(0, LESSON_CHARS)
    .trim();

/** To compare two lessons: without case, marks and spaces. */
export const lessonKey = (t: string): string => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

export const isOldLesson = (l: Pick<Lesson, 'changed'>, now: number): boolean => now - l.changed > OLD_DAYS * DAY;

/* --------------------------------------------------------- noticing a correction */

/** The message begins by turning something down. */
const REFUSES = /^(?:no(?! (?:problem|worries|need|rush))|nope|stop|wrong|don['’]?t|do not|never|not (?:like )?(?:that|this)|that['’]?s (?:wrong|not)|please (?:don['’]?t|do not|stop|always|never))\b/i;
/** It states how things are done here. */
const RULE = /\b(?:never|always|(?:this|our|the) (?:project|repo|repository|codebase|team) (?:uses?|needs?|has|doesn['’]?t|does not)|we (?:only |always |never )?(?:use|prefer|don['’]?t|do not)|in (?:this|our) (?:project|repo|repository|codebase|team)|i (?:already )?(?:told|said|asked)|as i said|you should(?:n['’]?t| not) |stop \w+ing|instead of|rather than)\b/i;
/** It asks to be remembered: that counts in a first message too. */
const LASTING = /\b(?:from now on|remember (?:that|to|this)|next time)\b/i;

/** Whether a message is worth asking a model about; `answered`: the agent had said something before it. */
export function maybeLesson(text: string, answered: boolean): boolean {
  const t = text.replace(/```[\s\S]*?(?:```|$)/g, ' ').trim();
  if (!t || t.length > 3000 || t.startsWith('/')) return false;
  return LASTING.test(t) || (answered && (REFUSES.test(t) || RULE.test(t)));
}

export const LESSON_SYSTEM = 'You decide whether a message teaches a coding agent something it has to know in later chats. Answer with the JSON you are asked for and nothing else.';

const tail = (t: string, n: number): string => (t.length > n ? `…${t.slice(-n)}` : t);

export function lessonRequest(input: { message: string; before: string; kept: readonly string[] }): string {
  return [
    'A user wrote the message below to a coding agent, after the answer above it. Does the message state a lasting rule or fact about how work is done in this project, or for this user, that a new agent would otherwise get wrong again?',
    'It does not when it only corrects this one task, asks a question, or repeats a rule from <kept>. Take only what the user stated; do not guess. When unsure, it does not.',
    'Answer with only this JSON: {"lesson": "Use pnpm, never npm"}. The lesson is one plain instruction of at most 20 words, in the language of the message, without names, passwords or addresses of people. When there is none: {"lesson": ""}.',
    input.before.trim() ? `<answer>\n${tail(input.before.trim(), 1500)}\n</answer>` : '',
    `<message>\n${input.message.trim().slice(0, 3000)}\n</message>`,
    input.kept.length ? `<kept>\n${input.kept.map((k) => `- ${k}`).join('\n')}\n</kept>` : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export function parseLesson(answer: string): string | undefined {
  const m = /\{[\s\S]*\}/.exec(answer);
  if (!m) return undefined;
  try {
    const { lesson } = JSON.parse(m[0]) as { lesson?: unknown };
    return (typeof lesson === 'string' && cleanLesson(lesson)) || undefined;
  } catch {
    return undefined;
  }
}

/* ------------------------------------------------------- noticing a repeated fix */

export interface Fix {
  /** The command that failed, and the one that made it work. */
  failed: string;
  by: string;
}

/**
 * Commands that failed, and worked again after exactly one other command and no edit: then it is
 * clear what fixed them.
 */
export function plainFixes(turn: readonly ChatMessage[]): Fix[] {
  const out: Fix[] = [];
  let open: { failed: string; between: string[] } | undefined;
  for (const p of turn.flatMap((m) => m.parts.filter((x): x is ToolPart => x.type === 'tool' && !x.sub && !x.parentCallId))) {
    const kind = stepKind(p.tool);
    if (kind === 'edit' && p.status === 'completed') open = undefined;
    if (kind !== 'run' || (p.status !== 'completed' && p.status !== 'error')) continue;
    const command = sameCommand(stepCommand(p.input) ?? p.title ?? '');
    if (!command || LOOKING.test(command)) continue;
    if (commandFailed(p)) open = { failed: command, between: [] };
    else if (p.status !== 'completed') open = undefined;
    else if (open && command === open.failed) {
      if (open.between.length === 1) out.push({ failed: command, by: open.between[0] });
      open = undefined;
    } else open?.between.push(command);
  }
  // A long command, or several in one, does not make a sentence.
  return out.filter((f) => [f.failed, f.by].every((c) => c.length <= 70 && !/[\n;|&<>]/.test(c)));
}

export const fixLesson = (f: Fix): string => cleanLesson(`When ${f.failed} fails, try ${f.by} first`);

/* ------------------------------------------------------------------- sending */

export function lessonsForAgent(texts: readonly string[]): string {
  return `Lessons from earlier chats, kept by the user in OpenHub. Follow them unless the user says otherwise:\n${texts.map((t) => `- ${t}`).join('\n')}`;
}

/* ----------------------------------------------------------------- AGENTS.md */

const HEADING = 'Lessons';

/** Whether an instruction file already says it. */
export function saysIt(content: string, text: string): boolean {
  return ` ${lessonKey(content)} `.includes(` ${lessonKey(text)} `);
}

/** The file with the lessons that are not in it yet, under "## Lessons"; everything else stays as it is. */
export function withLessons(content: string | undefined, texts: readonly string[]): { content: string; added: string[] } {
  const was = content ?? '';
  const added = texts.filter((t) => !saysIt(was, t));
  if (!added.length) return { content: was, added };
  const eol = was.includes('\r\n') ? '\r\n' : '\n';
  const items = added.map((t) => `- ${t}`);
  const lines = was.split(/\r?\n/);
  const at = lines.findIndex((l) => new RegExp(`^##\\s+${HEADING}\\s*$`, 'i').test(l));
  if (at < 0) {
    const head = was.trim() ? was.replace(/\s*$/, '') : '# AGENTS.md';
    return { content: `${[head, '', `## ${HEADING}`, '', ...items].join(eol)}${eol}`, added };
  }
  let end = lines.findIndex((l, i) => i > at && /^#{1,2}\s/.test(l));
  if (end < 0) end = lines.length;
  while (end > at + 1 && !lines[end - 1].trim()) end--;
  lines.splice(end, 0, ...(end === at + 1 ? ['', ...items] : items));
  const next = lines.join(eol);
  return { content: next.endsWith(eol) ? next : next + eol, added };
}
