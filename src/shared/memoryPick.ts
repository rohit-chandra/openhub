/**
 * Which memories go along with a message: the ones that count for every chat, once, and up to five
 * that fit what is asked. Chosen on this computer by words, without a model. Pure; no `vscode`, no
 * Node.
 */
import { ALWAYS_SENT, isAlways, lessonKey } from './lessons';
import type { Lesson } from './lessons';

/** At most this many go along because they fit one message. */
export const FIT_SENT = 5;
/** All memories together in one chat, in characters: about 1,000 tokens. */
export const CHAT_CHARS = 4000;

const DROP = new Set("a an the and or of to in on for with this that these those is are was be it its my our your i you we me us can could would please do does did how what why when where which who as at by from into if then so not no all any some more up out about also want need now just get will should have has here there thanks ok okay let lets again never always use using used must only every each other than them they after before while".split(' '));
const stem = (w: string): string => (w.length < 4 ? w : w.replace(/ies$/, 'y').replace(/(?:ings?|ed|es|s)$/, '').replace(/([^aeiou])\1$/, '$1').replace(/e$/, ''));
/** In nearly every request: such a word alone says nothing about the subject. */
const WEAK = new Set('add change code create file fix make new project run work write update check look thing user app src index main way help explain show answer reply respond please give'.split(' ').map(stem));

type Segments = { segment(t: string): Iterable<{ segment: string; isWordLike?: boolean }> };
let segments: Segments | undefined;
/** Languages without spaces between words. */
const DENSE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}]/u;

/** The words that carry the subject, each by its stem. `refundForm.tsx` counts as its parts too. */
export function subject(text: string): Set<string> {
  const out = new Set<string>();
  const t = text.slice(0, 6000).replace(/https?:\S+/g, ' ').replace(/([\p{Ll}\d])(\p{Lu})/gu, '$1 $2').toLowerCase();
  let words: Iterable<string> = t.match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
  if (DENSE.test(t) && typeof Intl !== 'undefined' && 'Segmenter' in Intl) {
    segments ??= new (Intl as unknown as { Segmenter: new (l?: string, o?: object) => Segments }).Segmenter(undefined, { granularity: 'word' });
    words = [...segments.segment(t)].filter((s) => s.isWordLike).map((s) => s.segment);
  }
  for (const w of words) {
    if (DROP.has(w) || /^\d+$/.test(w) || (w.length < 2 && !DENSE.test(w))) continue;
    out.add(stem(w));
  }
  return out;
}

/** Whether a word says something about the subject. */
export const carries = (word: string): boolean => {
  const s = [...subject(word)];
  return s.length > 0 && !s.every((w) => WEAK.has(w));
};

/** How well a memory fits: the rarer the shared word among the memories, the more it says. */
export function fit(l: Pick<Lesson, 'text' | 'when'>, said: ReadonlySet<string>, common: ReadonlyMap<string, number>, total: number): number {
  let n = 0;
  for (const w of subject(`${l.text} ${l.when ?? ''}`)) {
    if (!said.has(w)) continue;
    n += WEAK.has(w) ? 0.2 : Math.max(0.5, Math.log((1 + total) / (common.get(w) ?? 1)));
  }
  return n;
}
const FITS = 0.5;

/** What a chat was given so far. */
export interface Given {
  /** `id:version` of each, so a changed one goes again. */
  ids: string[];
  chars: number;
  /** Left out of this chat by the user. */
  skip: string[];
  /** How often the conversation was summarized when this was written: a summary may have dropped them. */
  cuts?: number;
}
export const NOTHING: Given = { ids: [], chars: 0, skip: [] };

/** Short, and different when the text is. */
export function versionOf(l: Pick<Lesson, 'id' | 'text'>): string {
  let h = 5381;
  for (const c of l.text) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
  return `${l.id}:${h.toString(36)}`;
}

export interface Picked {
  send: Lesson[];
  /** Of those, the ones that went before with another text. */
  changed: ReadonlySet<string>;
  /** Went before and count no longer: removed since, or left out of this chat. */
  over: Lesson[];
  given: Given;
}

const idOf = (v: string): string => v.slice(0, v.lastIndexOf(':'));

/**
 * `list`: this project's first, newest first, then those for all projects. `about`: the message and
 * what it is about (names of files, the kind of task). `known`: what the engine reads by itself.
 * `any`: a memory by its id, also a removed one.
 */
export function pickMemories(list: readonly Lesson[], about: string, was: Given = NOTHING, known: (text: string) => boolean = () => false, any: (id: string) => Lesson | undefined = (id) => list.find((l) => l.id === id)): Picked {
  const over: Lesson[] = [];
  const ids = was.ids.filter((v) => {
    const l = any(idOf(v));
    if (l && !l.out && !l.wait && !was.skip.includes(l.id)) return true;
    if (l && !over.includes(l)) over.push(l);
    return false;
  });
  const left = list.filter((l) => !was.skip.includes(l.id) && !ids.includes(versionOf(l)));
  // More than fit under "every chat": the rest goes where it fits, so none is never sent.
  const every = new Set(list.filter((l) => isAlways(l) && !was.skip.includes(l.id)).slice(0, ALWAYS_SENT));
  const others = list.filter((l) => !every.has(l));
  const said = subject(about);
  const common = new Map<string, number>();
  for (const l of others) for (const w of subject(`${l.text} ${l.when ?? ''}`)) common.set(w, (common.get(w) ?? 0) + 1);
  const fits = left
    .filter((l) => !every.has(l))
    .map((l, i) => ({ l, i, n: fit(l, said, common, others.length) }))
    .filter((x) => x.n >= FITS)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, FIT_SENT)
    .map((x) => x.l);
  const send: Lesson[] = [];
  const seen = new Set<string>();
  let chars = was.chars;
  for (const l of [...left.filter((l) => every.has(l)), ...fits]) {
    const key = lessonKey(l.text);
    if (seen.has(key) || known(l.text) || chars + l.text.length + 3 > CHAT_CHARS) continue;
    seen.add(key);
    chars += l.text.length + 3;
    send.push(l);
  }
  const before = new Set(ids.map(idOf));
  return { send, changed: new Set(send.filter((l) => before.has(l.id)).map((l) => l.id)), over, given: { ...was, ids: [...ids.filter((v) => !send.some((l) => l.id === idOf(v))), ...send.map(versionOf)], chars } };
}
