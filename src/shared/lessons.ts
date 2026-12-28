/**
 * Memory (called lessons in the code): what the user taught an agent once, for every engine. A few
 * go with every chat, the others with a message they fit (`memoryPick.ts`). One is offered after a
 * correction, or when the same failure was fixed the same way before. It counts once the user says
 * so, or when they asked for it ("remember that…"). Pure; no `vscode`, no Node.
 */
import { LOOKING, commandFailed, sameCommand } from './circles';
import type { CodeHit, CodeRule } from './codeCheck';
import { commandOfRule } from './ruleCheck';
import type { RunRule } from './ruleCheck';
import { stepCommand, stepKind } from './steps';
import type { ChatMessage, EngineId, ToolPart } from './types';

/** `said`: the user corrected the agent. `fixed`: the same fix twice. `own`: written in the list. `claude`: from Claude Code's own notes. `undid`, `rewrote`, `denied`: they did so three times. */
export type LessonFrom = 'said' | 'fixed' | 'own' | 'claude' | 'undid' | 'rewrote' | 'denied';

/** What Claude Code says a note is about. */
export type ClaudeNoteKind = 'feedback' | 'user' | 'project' | 'reference';

/** One of Claude Code's notes on this project that is not in the memory. */
export interface NoteView {
  id: string;
  kind: ClaudeNoteKind;
  text: string;
  at: number;
  /** A kept rule that says the opposite. */
  against?: string;
}

/** As it is kept. `scope`: `all`, or the project's id (see `LessonStore`). */
export interface Lesson {
  id: string;
  text: string;
  scope: string;
  from: LessonFrom;
  at: number;
  /** When it was last changed or confirmed: the later one wins where two computers differ. */
  changed: number;
  /** Erased: kept for a while without its text, so another computer erases it too. */
  gone?: boolean;
  /** What it is about, in a few words of a request it matters for ("adding a package, package.json"). */
  when?: string;
  /** Goes with every chat. One without this and without `when` does too: it is from before both. */
  always?: boolean;
  /** Offered and not answered: it waits in the list and counts for nothing until it is kept. */
  wait?: boolean;
  /** In "Removed" since then; the user can restore or erase it. */
  out?: number;
  /** A command the rule forbids: OpenHub notices it, or stops it. */
  run?: RunRule;
  /** How the rule is held against code an agent writes. */
  code?: CodeRule;
  /** The file of Claude Code's note it came from. */
  note?: string;
}

export const isAlways = (l: Pick<Lesson, 'always' | 'when'>): boolean => l.always ?? !l.when;

/** As the list shows it. */
export interface LessonView {
  id: string;
  text: string;
  all: boolean;
  from: LessonFrom;
  at: number;
  /** Not confirmed for a long time. */
  old?: boolean;
  always: boolean;
  when?: string;
  run?: RunRule;
  code?: CodeRule;
  /** Went with a message of the open chat. */
  here?: boolean;
  /** The user left it out of the open chat. */
  skipped?: boolean;
  /** It says the opposite of this one, found after it was written. */
  against?: { id: string; text: string };
}

export interface LessonOffer {
  engine: EngineId;
  sessionId: string;
  text: string;
  from: Exclude<LessonFrom, 'own' | 'claude'>;
  /** When the same fix was made before. */
  before?: number;
  when?: string;
  always?: boolean;
  /** The command it forbids. */
  never?: string;
  /** Kept instead of this one, which says the opposite. */
  replaces?: { id: string; text: string };
  /** What the user did that led to it, the oldest first. */
  did?: { title: string; asks: { day: string; text: string }[] };
  /** Once saved, such a command does not run. */
  stop?: boolean;
}

/** A rule that the open chat's reply met: by a command, or by code it wrote. */
export interface RuleMet {
  engine: EngineId;
  sessionId: string;
  id: string;
  text: string;
  command: string;
  /**
   * `broke`: the command ran, or the line is there. `ask`: it was right often enough to stop such
   * commands. `stopped`: it did not run. `askFix`: the same question about code, whether it is
   * always set right. `fixed`: it was, without a question.
   */
  kind: 'broke' | 'ask' | 'stopped' | 'askFix' | 'fixed';
  /** How many commands of the reply, or lines. */
  times: number;
  /** The new line that broke it, and the turn it is from; then `command` is empty. */
  code?: CodeHit & { turnId: string };
}

export interface LessonsState {
  /** What counts here: this project's and those for all projects. */
  list: LessonView[];
  /** Offered, not answered. */
  waiting: LessonView[];
  removed: LessonView[];
  /** A week went by with suggestions nobody looked at. */
  nudge: boolean;
  offer: LessonOffer | undefined;
  /** Just saved, until the next message. `asked`: the user told the agent to remember it. */
  saved: { engine: EngineId; sessionId: string; id: string; all: boolean; asked?: string } | undefined;
  met: RuleMet | undefined;
  /** This many came back from the second copy when OpenHub started. */
  restored?: number;
  sync: boolean;
  /** What "Copy to AGENTS.md" would add; `exists`: the file is there. `done`: lessons were added. */
  share: { add: string[]; exists: boolean; done?: number } | undefined;
  /** Claude Code's notes on this project: how many are not here, and the list once the user looks. `added`: just taken over. */
  notes?: { count: number; list?: NoteView[]; added?: string[] };
  /** The last reply changed files, and what it changed is not known: rules about code were not checked. */
  unchecked?: boolean;
  /** Lessons of other projects are kept too (for "Remove all lessons"). */
  others: number;
  error?: string;
}

export const NO_LESSONS: LessonsState = { list: [], waiting: [], removed: [], nudge: false, met: undefined, offer: undefined, saved: undefined, sync: false, share: undefined, others: 0 };

export type LessonsAction =
  | { kind: 'lessonSave'; text: string; all: boolean }
  | { kind: 'lessonNo' }
  | { kind: 'lessonUndo' }
  | { kind: 'lessonAdd'; text: string; all: boolean }
  /** `check`: how it is held against code; `words` and `files` as typed. */
  | { kind: 'lessonEdit'; id: string; text: string; all: boolean; always?: boolean; check?: { by: CodeRule['by']; words: string; files: string } }
  | { kind: 'lessonKeep'; id: string }
  | { kind: 'lessonRemove'; id: string }
  | { kind: 'lessonRestore'; id: string }
  | { kind: 'lessonErase'; id: string }
  /** Leave it out of the open chat, or take it back in. */
  | { kind: 'lessonSkip'; id: string; on: boolean }
  /** A rule about commands: only warn, or stop them. */
  | { kind: 'lessonStop'; id: string; on: boolean }
  /** A rule about code: only warn, or have it set right each time. */
  | { kind: 'lessonAuto'; id: string; on: boolean }
  /** The line about a rule that was met: have it fixed, it was fine, allow it once, close it. */
  | { kind: 'ruleFix' }
  | { kind: 'ruleFine' }
  | { kind: 'ruleOnce' }
  | { kind: 'ruleClose' }
  | { kind: 'lessonsLooked' }
  /** Claude Code's notes: show them, take some over, put them away, take that back. */
  | { kind: 'notesLook' }
  | { kind: 'notesAdd'; ids: string[] }
  | { kind: 'notesClose' }
  | { kind: 'notesHide' }
  | { kind: 'notesUndo' }
  | { kind: 'lessonsExport' }
  | { kind: 'lessonsImport'; content: string }
  | { kind: 'lessonsClear' }
  | { kind: 'lessonsSync'; on: boolean }
  | { kind: 'lessonsShare' }
  | { kind: 'lessonsShareWrite' }
  | { kind: 'lessonsShareClose' };

/** At most this many go with every chat. */
export const ALWAYS_SENT = 10;
/** Enough for a rule with its example: one that is cut off cannot be followed. */
export const LESSON_CHARS = 300;
export const WHEN_CHARS = 240;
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
const REFUSES = /^(?:nah|no(?! (?:problem|worries|need|rush))|nope|stop|wrong|don['’]?t|do not|never|not\b(?! (?:sure|bad|only|necessarily|to mention|yet)\b)|that['’]?s (?:wrong|not)|please (?:don['’]?t|do not|stop|always|never))\b/i;
/** It states how things are done here. */
const RULE = /\b(?:never|always|(?:this|our|the) (?:project|repo|repository|codebase|team) (?:uses?|needs?|has|doesn['’]?t|does not)|we (?:only |always |never )?(?:use|prefer|don['’]?t|do not)|in (?:this|our) (?:project|repo|repository|codebase|team)|i (?:already )?(?:told|said|asked)|as i said|you should(?:n['’]?t| not) |stop \w+ing|instead of|rather than)\b/i;
/** It asks to be remembered: that counts in a first message too. */
const LASTING = /\b(?:from now on|remember (?:that|to|this)|next time)\b/i;
/** The user tells OpenHub to remember it: no further question. A question about the past is none ("do you remember that…?"). */
const TOLD = /(?:^|[.!\n]\s*|\b(?:please|and|also)[\s,]+)(?:remember (?:that|to|this)|from now on)\b/i;

/** What happened before a message, which needs no language: a change taken back, a reply that was stopped, the same lines written again. */
export interface Signs {
  undid?: boolean;
  stopped?: boolean;
  again?: boolean;
  /** The user said why they denied something. */
  reason?: boolean;
}

const plain = (text: string): string => text.replace(/```[\s\S]*?(?:```|$)/g, ' ').trim();
/** The commonest English words: without any of them the patterns above cannot tell. */
const ENGLISH = /\b(?:the|a|an|is|are|it|this|that|to|of|and|in|for|with|you|i|we|my|on|use|please|not|no|add|fix|make|why|what|how)\b/i;

export const looksEnglish = (t: string): boolean => ENGLISH.test(t);

/** Whether a message is worth asking a model about; `answered`: the agent had said something before it. */
export function maybeLesson(text: string, answered: boolean, signs: Signs = {}): boolean {
  const t = plain(text);
  if (!t || t.length > 3000 || t.startsWith('/')) return false;
  if (LASTING.test(t) || (answered && (REFUSES.test(t) || RULE.test(t)))) return true;
  if (!answered || t.length > 600) return false;
  return !!signs.undid || !!signs.stopped || !!signs.reason || (!!signs.again && !ENGLISH.test(t));
}

export const toldToRemember = (text: string): boolean => TOLD.test(plain(text));

export const LESSON_SYSTEM = 'You decide whether a message teaches a coding agent something it has to know in later chats. Answer with the JSON you are asked for and nothing else.';

const tail = (t: string, n: number): string => (t.length > n ? `…${t.slice(-n)}` : t);

/**
 * How a rule is described, the same whether it comes from a message or was written by hand. No
 * example is a rule: a small model gives an example back as if the user had said it.
 */
const FIELDS = [
  '"when": up to 12 words, separated by commas, that a request would hold when this rule matters: the kind of work, the language or the kind of file, and other usual words for them. In the language of the rule, and in English too.',
  '"always": true only when it matters for nearly every request, whatever it is about. Otherwise false.',
  '"never": the command line program it forbids, as it is typed, or "" when it forbids none.',
  '"replaces": the number of the rule in <kept> that says the opposite, or 0.',
];
const kept = (list: readonly string[]): string => (list.length ? `<kept>\n${list.map((k, i) => `${i + 1}. ${k}`).join('\n')}\n</kept>` : '');

export function lessonRequest(input: { message: string; before: string; kept: readonly string[] }): string {
  return [
    'A user wrote the message below to a coding agent, after the answer above it. Decide first how long it holds.',
    '"this answer": the user wants this one result changed (its length, tone, wording, format, a value, a part left out or added), says what they meant, goes on with the task, or asks something. Most messages are of this kind.',
    '"later chats": the message states a rule, a habit or a fact about how work is done in this project or for this user. A new agent with a different task, which has not seen this answer, would get it wrong without being told.',
    'When unsure, or when a rule in <kept> says it already, it is "this answer". Take only what the user stated; do not guess.',
    'Answer with only a JSON object with these fields, in this order:',
    [
      '"holds": "this answer" or "later chats".',
      '"lesson": "" for "this answer". Otherwise the rule as one plain instruction of at most 40 words, in the language of the message, without names, passwords or addresses of people. Copy every name, command, path, value, format and example of the message exactly as it is typed there: without them the rule cannot be followed.',
      ...FIELDS,
    ].join('\n'),
    input.before.trim() ? `<answer>\n${tail(input.before.trim(), 1500)}\n</answer>` : '',
    `<message>\n${input.message.trim().slice(0, 3000)}\n</message>`,
    kept(input.kept),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** For rules the user wrote themselves, or that are from before OpenHub asked when they matter. */
export function describeRequest(texts: readonly string[]): string {
  return [
    'A user keeps the rules below for coding agents. Say for each when it matters.',
    'Answer with only a JSON object {"rules": […]}. The list has one object for each rule, in the same order, with these fields:',
    FIELDS.join('\n'),
    kept(texts),
  ].join('\n\n');
}

export interface FoundLesson {
  text: string;
  when?: string;
  always?: boolean;
  never?: string;
  /** Its place in the list that was sent along, from 0. */
  replaces?: number;
}

const objectIn = (answer: string): Record<string, unknown> | undefined => {
  const m = /\{[\s\S]*\}/.exec(answer);
  try {
    const o: unknown = m ? JSON.parse(m[0]) : undefined;
    return o && typeof o === 'object' ? (o as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** What a model says beside the lesson is only taken when it can be true. */
function described(o: Record<string, unknown>, text: string, count: number): FoundLesson {
  const when = typeof o.when === 'string' ? cleanLesson(o.when).slice(0, WHEN_CHARS).trim() : '';
  const never = commandOfRule(text, typeof o.never === 'string' ? o.never : undefined);
  const at = Number(o.replaces);
  return { text, ...(when ? { when } : {}), ...(o.always === true ? { always: true } : when ? { always: false } : {}), ...(never ? { never } : {}), ...(Number.isInteger(at) && at >= 1 && at <= count ? { replaces: at - 1 } : {}) };
}

/** The lesson in a model's answer. `count`: how many kept rules it was shown. */
export function parseLesson(answer: string, count = 0): FoundLesson | undefined {
  const o = objectIn(answer);
  if (typeof o?.holds === 'string' && /this answer/i.test(o.holds)) return undefined;
  const text = typeof o?.lesson === 'string' ? cleanLesson(o.lesson) : '';
  return text ? described(o!, text, count) : undefined;
}

/** Whether a model answered, and found no lesson. Without an answer nothing is known. */
export function foundNone(answer: string): boolean {
  const o = objectIn(answer);
  return !!o && ('lesson' in o || 'holds' in o) && !parseLesson(answer);
}

export function parseDescribed(answer: string, texts: readonly string[]): (FoundLesson | undefined)[] {
  const list = objectIn(answer)?.rules;
  if (!Array.isArray(list) || list.length !== texts.length) return [];
  return list.map((o, i) => (o && typeof o === 'object' ? described(o as Record<string, unknown>, texts[i], texts.length) : undefined));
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

export const MEMORY_HEAD = 'From the user\'s memory in OpenHub. Follow this unless the user says otherwise in this chat:';

/** `over`: sent earlier in this chat and not true any more, or left out of this chat by the user. */
export function lessonsForAgent(texts: readonly string[], over: readonly string[] = []): string {
  const list = (l: readonly string[]) => l.map((t) => `- ${t}`).join('\n');
  return [texts.length ? `${MEMORY_HEAD}\n${list(texts)}` : '', over.length ? `From the user's memory in OpenHub, these do not count in this chat any more:\n${list(over)}` : ''].filter(Boolean).join('\n\n');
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
