/// <reference lib="webworker" />
/**
 * The spelling dictionary, in a thread of its own: loading it takes about a tenth of a second and
 * a list of fixes a few milliseconds, which would show while typing. Nothing leaves this thread
 * but the answers.
 */
import nspell from 'nspell';
import aff from '../../../node_modules/dictionary-en/index.aff';
import dic from '../../../node_modules/dictionary-en/index.dic';
import { bestFixes, isRight } from '../../../src/shared/spelling';

const spell = nspell(aff, dic);
const known = new Map<string, boolean>();
const inDictionary = (w: string): boolean => spell.correct(w);
const right = (w: string): boolean => {
  let r = known.get(w);
  if (r === undefined) known.set(w, (r = isRight(w, inDictionary)));
  if (known.size > 5000) known.clear();
  return r;
};

export type SpellAsk = { id: number; check: string[] } | { id: number; fix: string };
export type SpellAnswer = { id: number; wrong: string[] } | { id: number; fixes: string[] };

self.onmessage = (e: MessageEvent<SpellAsk>) => {
  const m = e.data;
  const answer: SpellAnswer = 'fix' in m ? { id: m.id, fixes: bestFixes(m.fix, spell.suggest(m.fix.toLowerCase()), inDictionary) } : { id: m.id, wrong: m.check.filter((w) => !right(w)) };
  self.postMessage(answer);
};
