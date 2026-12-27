/**
 * Holds what a model learned from a correction against what the user wrote. A small model copies
 * from its instructions, or shortens a rule until the part that matters is gone. Pure; no `vscode`,
 * no Node.
 */
import { LESSON_CHARS, WHEN_CHARS, cleanLesson, looksEnglish } from './lessons';
import type { FoundLesson } from './lessons';
import { carries, subject } from './memoryPick';
import { commandOfRule } from './ruleCheck';

const withoutBlocks = (t: string): string => t.replace(/```[\s\S]*?(?:```|$)/g, ' ');

/** What has to be typed exactly: text in quotes or backticks, paths, flags, calls, names such as `newId` or `user_id`. */
export function exactParts(text: string): string[] {
  const out = new Set<string>();
  const add = (s: string) => {
    const clean = s.trim().replace(/[.,;:!?(]+$/, '');
    if (clean) out.add(clean);
  };
  let t = withoutBlocks(text);
  // An apostrophe inside a word ("don't") opens no quote.
  t = t.replace(/`([^`\n]{1,80})`|"([^"\n]{1,80})"|“([^”\n]{1,80})”|(?<![\p{L}\p{N}])'([^'\n]{1,80})'(?![\p{L}\p{N}])/gu, (_, a?: string, b?: string, c?: string, d?: string) => {
    add(a ?? b ?? c ?? d ?? '');
    return ' ';
  });
  for (const raw of t.split(/\s+/)) {
    const w = raw.replace(/^[([{<,;:]+|[)\]}>,;:!?.]+$/g, '');
    if (w.length < 2) continue;
    if (/^--?[a-z][\w-]*/i.test(w) || /[\p{L}\p{N}_][/_=@\\.(:][\p{L}\p{N}_('"]/u.test(w) || /^\.{0,2}\/\w/.test(w) || /\p{Ll}\p{Lu}/u.test(w) || /^[A-Z]+_[A-Z_]+$/.test(w) || (/\d/.test(w) && /\p{L}[\p{L}\p{N}]*-/u.test(w))) add(w);
  }
  return [...out];
}

const plain = (t: string): string => t.toLowerCase().replace(/["'`“”‘’]+/g, '').replace(/\s+/g, ' ').trim();
/** As a whole: `python:3.13` is not in "python:3.13-slim". */
function has(text: string, part: string): boolean {
  const p = plain(part);
  const word = /[\p{L}\p{N}_]/u;
  for (let at = text.indexOf(p); at >= 0; at = text.indexOf(p, at + 1)) {
    const after = text.slice(at + p.length);
    const cut = (word.test(p[0]) && word.test(text[at - 1] ?? '')) || (word.test(p[p.length - 1]) && /^(?:[\p{L}\p{N}_]|[-.][\p{L}\p{N}])/u.test(after));
    if (!cut) return true;
  }
  return false;
}

/** The message as a rule: without the "No," or "remember that" in front of it. */
export function ownWords(message: string): string {
  let t = cleanLesson(withoutBlocks(message).slice(0, LESSON_CHARS * 2));
  // "Not complete.", "Wrong order.": only turns the answer down.
  t = t.replace(/^(?:(?:that['’]?s )?not (?:quite|right|complete|finished|enough|good|correct|there yet|like (?:this|that)|so [\p{L}]+)|wrong(?: [\p{L}]+)?)[.!:;]\s+(?=\S)/iu, '');
  for (let was = ''; was !== t; ) {
    was = t;
    t = t.replace(/^(?:no|nope|wrong|stop|sorry|please|and|also|but|not (?:like )?(?:that|this)|that['’]?s (?:wrong|not (?:right|it))|(?:please )?remember(?: that| this| to)?|from now on)(?:\s*[,.:;!–—-]+\s*|\s+(?=(?:remember|from now on|please|always|never|we|our|don['’]?t|do not)\b)|(?<=remember that|remember to|from now on)\s+)/i, '');
  }
  return t.charAt(0).toUpperCase() + t.slice(1);
}

/**
 * The lesson as it may be offered, or nothing. Without one word of the message it is not from the
 * message. When a part that has to be typed exactly was lost, the user's own words are the rule.
 */
export function trueToMessage(found: FoundLesson, message: string): FoundLesson | undefined {
  const said = subject(message);
  // A lesson in another language than the message shares no words with it, and can still be right.
  if (said.size && looksEnglish(message) === looksEnglish(found.text) && ![...subject(found.text)].some((w) => said.has(w))) return undefined;
  const kept = plain(found.text);
  const lost = exactParts(message).some((p) => !has(kept, p));
  const own = lost ? ownWords(message) : '';
  if (!own || withoutBlocks(message).replace(/\s+/g, ' ').trim().length > LESSON_CHARS) return found;
  const { never, ...rest } = found;
  const forbids = commandOfRule(own, never);
  return { ...rest, text: own, ...(forbids ? { never: forbids } : {}) };
}

/** About one answer, whatever other words are in it. */
const ONE_ANSWER = /\b(?:this|that) (?:one|time|answer|reply|sentence|text|title|version)\b|\b(?:for now|this once|just once|never ?mind|(?:for|in|on) this (?!project|repo|repository|codebase|code|team|company|app|api)[a-z]+)\b/i;
/** The user tells what happened to them; "I want" and "I prefer" are said of rules too. */
const MY_CASE = /\bi(?:['’]?m|['’]?ve)?\b(?! (?:always |never )?(?:want|prefer|like|expect|write|use|name)\b)/i;
const STANDING = [
  /\b(?:in|for|of|across|throughout) (?:this|our) (?:whole |entire )?(?:project|repo|repository|codebase|code|team|company|app|api)\b/i,
  /\bwe (?:only |always |never |do not |don['’]?t )?(?:use|write|keep|return|call|name|put|prefer|store|log|import|format|test|pin)\b/i,
  /\bwe (?:only|always|never|do not|don['’]?t) (?!have\b|need\b|know\b|want\b|see\b)[a-z]+/i,
  /\bour (?:[\p{L}\p{N}_-]+ ){1,3}(?:are|is|have|has|needs?|starts?|begins?|ends?|uses?|look|goes?|must|should|always|never)\b/iu,
  /\b(?:every|each|all) (?:[\p{L}\p{N}_-]+ ){1,4}(?:must|needs?|has to|have to|should|goes|go|starts?|begins?|ends?|always|never)\b/iu,
  /\b(?:always|never) [a-z]+/i,
];

/** Not one thing the user points at. */
const ANY = "(?!(?:the|this|that|these|those|it|its|they|their|there|here|he|she|his|her|you|your|my|i|we|what|which|who|some|something|both|one|two|three|only|just|please|and|but|so|maybe|now)\\b)";
const SHAPED = "(?:[\\p{L}]+(?:ed|en)|put|kept|set|built|made|held|left|sent|cut|spelt)";
/**
 * Said of things of a kind, without a word such as "always": "colors are given as hsl()", "a table
 * has the column…", "sizes in rem, not px".
 */
const OF_A_KIND = [
  new RegExp(`^${ANY}(?:[\\p{L}\\p{N}./-]+ ){1,3}(?:is|are|isn['’]?t|aren['’]?t) (?:not )?${SHAPED}\\b`, 'iu'),
  new RegExp(`^${ANY}(?:[\\p{L}\\p{N}./-]+ ){0,2}[\\p{L}/-]+s (?:are|have|get|take|need|start|begin|end|go|come|use|return|follow|look like|live|carry|belong) \\S`, 'iu'),
  new RegExp(`^${ANY}(?:[\\p{L}\\p{N}.-]+ ){0,2}[\\p{L}-]+s (?:in|as|with|by|on) [^,.;]{2,40}, (?:not|never|no) `, 'iu'),
  /^(?:the [\p{L}-]+ (?:of|for|in) )?an? (?:[\p{L}\p{N}-]+ ){1,6}(?:has|gets|takes|needs|opens|starts|begins|ends|goes|returns|uses|carries|looks like|is (?:for|written|named|called|given|stored|kept|placed))\b/iu,
  // Where a kind of thing has its place: "logging goes through the logger", "they live under tests/".
  new RegExp(`^(?:it|they|those|these|${ANY}(?:[\\p{L}\\p{N}./-]+ ){0,3}[\\p{L}\\p{N}./-]+) (?:goes|go|lives?|belongs?) (?:in|into|under|through|to|next to|behind)\\b`, 'iu'),
  // "Sentence case for buttons", "no px for font sizes", "for shell scripts it's…".
  /^(?:for (?:all )?(?:[\p{L}-]+ )?[\p{L}-]{3,}s,? |(?:no )?[\p{L}\p{N}!* .-]{2,30} for (?:all )?(?:[\p{L}-]+ )?[\p{L}-]{3,}s\b)/iu,
  /^(?:no )?[^,.;]{2,40} in (?:the |all )?(?:docs|documentation|guides?|readme|commits?|commit messages|comments|copy|reports|tests|migrations|handlers|scripts|prod|production|code)\b/iu,
  new RegExp(`^${ANY}[^,.;]{2,40} (?:are|have|is) [^,.;]{2,40}\\bhere\\b`, 'iu'),
  new RegExp(`^${ANY}[^,.;]{2,30} here (?:is|are)\\b`, 'iu'),
];
/** A sentence without what turns the answer down, whole and from each comma on ("wrong units, prices are…"). */
const clauses = (s: string): string[] => {
  const all = s.split(/,\s+(?:and |but |so )?|:\s+/);
  return [ownWords(s), ...all.map((_, i) => ownWords(all.slice(i).join(', ')))];
};
/** What is wrong with the answer, not how things are done. */
const STATE_NOW = /\b(?:missing|now|still|already|again|wrong|too|failed|broken)\b/i;

/**
 * A rule the user states in so many words ("our tests need…", "in this project", "always…"), taken
 * as it was written. For when the model says that it was about one answer only: a small one does
 * so for every second real rule. English only; the user decides about the offer as always.
 */
export function statedRule(message: string): FoundLesson | undefined {
  const t = withoutBlocks(message).replace(/\s+/g, ' ').trim();
  if (!t || t.length > LESSON_CHARS || /\?["'”’)]*$/.test(t) || ONE_ANSWER.test(t)) return undefined;
  // A quoted "always" is a word that is talked about.
  const said = t.replace(/`[^`]*`|"[^"]*"|“[^”]*”/g, ' … ');
  const parts = said.split(/(?<=[.!;:])\s+/).filter((s) => !MY_CASE.test(s));
  const kinds = parts.flatMap((s) => clauses(s)).filter((c) => !STATE_NOW.test(c));
  if (!parts.some((s) => STANDING.some((r) => r.test(s))) && !kinds.some((c) => OF_A_KIND.some((r) => r.test(c)))) return undefined;
  const text = ownWords(message);
  const never = commandOfRule(text);
  return { text, ...(never ? { never } : {}) };
}

/** Whether a kept rule is about the same: more than half of the words of the shorter one are in the other. */
export function sameMatter(a: string, b: string): boolean {
  const [x, y] = [subject(a), subject(b)].sort((p, q) => p.size - q.size);
  return x.size > 0 && [...x].filter((w) => y.has(w)).length / x.size > 0.5;
}

/** How many words of the corrected request are added to those a model names. */
const FROM_REQUEST = 8;

/**
 * When a lesson matters: what the model says, and what the request was about whose answer was
 * corrected. A model often names other words than the next request of that kind has.
 */
export function whenWith(when: string, request: string): string {
  const have = subject(when);
  const more: string[] = [];
  for (const w of withoutBlocks(request).slice(0, 600).match(/[\p{L}\p{M}\p{N}]+/gu) ?? []) {
    if (more.length >= FROM_REQUEST) break;
    if (!carries(w) || [...subject(w)].every((s) => have.has(s))) continue;
    for (const s of subject(w)) have.add(s);
    more.push(w);
  }
  let out = when.trim();
  for (const w of more) if (out.length + w.length + 2 <= WHEN_CHARS) out += `${out ? ', ' : ''}${w}`;
  return out;
}
