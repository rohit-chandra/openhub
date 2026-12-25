/**
 * Noticing a task the user asks for again and again, in different chats and other words. Kept of a
 * request are its words without names of files, numbers and links, the day, and which chat it was
 * in; not the message. Pure; no `vscode`, no Node.
 */
import { typedWords } from './skillJobs';
import type { EngineId } from './types';

export interface Asked {
  words: string[];
  at: number;
  engine: EngineId;
  session: string;
  message: string;
}

/** The third time, in three different chats. */
export const REPEAT_TIMES = 3;
export const REPEAT_DAYS = 30;
const DAY = 86_400_000;
const MAX_ASKED = 300;
/** Fewer say nothing ("fix it", "try again"). */
const MIN_WORDS = 4;
const MAX_CHARS = 600;
/** Weight of the words two requests share, of all their words. */
const ALIKE = 0.35;

const DROP = new Set("a an the and or of to in on for with this that these those is are was be it its my our your i we you me us can could would please do does did how what why when where which who as at by from into if then so not no all any some more up out about also want need now just get will should have has here there thanks ok okay let lets again".split(' '));
const VERBS = 'add|address|audit|build|bump|change|check|clean|commit|convert|create|deploy|describe|document|draft|find|fix|generate|get|give|go over|implement|improve|make|merge|migrate|move|open|prepare|publish|pull|push|rebase|refactor|release|remove|rename|replace|resolve|review|rewrite|run|scan|set up|summari[sz]e|sync|test|translate|turn|update|upgrade|validate|verify|write|new';
const ASKS = new RegExp(`(?:^|[.!?\\n,:]\\s*|\\b(?:please|then|and|now|to|you)\\s+)(?:${VERBS})\\b`, 'i');
const PASTED = /\w*(?:Error|Exception)\b|\bfailed to\b|^FAIL\b|not found|<[a-z][\w-]*[ >]|^You are an? /im;
const QUESTION = /^(?:how|what|why|is|are|can|does|do|should|which|when|where|who)\b/i;

const stem = (w: string): string => w.replace(/ies$/, 'y').replace(/(?:ing|ed|es|s)$/, '');

/** The words that make the task, or nothing when the message is not a request that could come again. */
export function taskWords(text: string): string[] {
  const t = typedWords(text);
  if (!t || t.length > MAX_CHARS || t.startsWith('/') || PASTED.test(t) || QUESTION.test(t) || !ASKS.test(t)) return [];
  const plain = t.replace(/`[^`]*`|https?:\S+|[\w./\\-]*[/\\.][\w./\\-]+|#?\d+/g, ' ').toLowerCase();
  const words: string[] = [];
  const seen = new Set<string>();
  for (const w of plain.match(/\p{L}[\p{L}'-]+/gu) ?? []) {
    const s = stem(w);
    if (DROP.has(w) || seen.has(s)) continue;
    seen.add(s);
    words.push(w);
  }
  return words.length >= MIN_WORDS ? words.slice(0, 40) : [];
}

/** How much two requests are the same, 0 to 1. Words that every request has count less. */
export function alike(a: readonly string[], b: readonly string[]): number {
  const x = new Set(a.map(stem));
  const y = new Set(b.map(stem));
  const w = (s: string) => (COMMON.has(s) ? 0.4 : 1);
  let both = 0;
  let all = 0;
  for (const s of new Set([...x, ...y])) {
    all += w(s);
    if (x.has(s) && y.has(s)) both += w(s);
  }
  return all ? both / all : 0;
}
const COMMON = new Set(['add', 'create', 'make', 'write', 'updat', 'update', 'fix', 'run', 'check', 'change', 'chang', 'code', 'file', 'fil', 'new', 'project', 'use', 'test', 'work'].map(stem));

export const sameTask = (a: readonly string[], b: readonly string[]): boolean => alike(a, b) >= ALIKE;

/** What storage holds, checked: whole entries of the last 30 days. */
export function readAsked(raw: unknown, now: number): Asked[] {
  if (!Array.isArray(raw)) return [];
  return (raw as Partial<Asked>[]).filter((x): x is Asked => !!x && Array.isArray(x.words) && x.words.every((w) => typeof w === 'string') && typeof x.at === 'number' && now - x.at < REPEAT_DAYS * DAY && typeof x.engine === 'string' && typeof x.session === 'string' && typeof x.message === 'string');
}

/** The list with this request; the same task counts once per chat, by its latest message. */
export function withAsked(list: readonly Asked[], a: Asked): Asked[] {
  return [...list.filter((x) => !(x.session === a.session && x.engine === a.engine && sameTask(x.words, a.words))), a].slice(-MAX_ASKED);
}

/** The times this task was asked for, oldest first. */
export function timesOf(list: readonly Asked[], words: readonly string[]): Asked[] {
  return list.filter((x) => sameTask(x.words, words)).sort((a, b) => a.at - b.at);
}

/** Tasks asked for at least twice, the latest first. */
export function repeatedTasks(list: readonly Asked[]): Asked[][] {
  const out: Asked[][] = [];
  const used = new Set<Asked>();
  for (const a of [...list].sort((x, y) => y.at - x.at)) {
    if (used.has(a)) continue;
    const times = timesOf(list, a.words).filter((x) => !used.has(x));
    times.forEach((x) => used.add(x));
    if (times.length > 1) out.push(times);
  }
  return out;
}
