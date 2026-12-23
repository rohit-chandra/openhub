import { useEffect, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import { looksEnglish, wordsToCheck } from '../../src/shared/spelling';
import type { Word } from '../../src/shared/spelling';
import type { SpellAnswer, SpellAsk } from './spell/worker';
import { send } from './store';

/** The worker, started with the first word typed; undefined when it cannot run here (then nothing is marked). */
let worker: Promise<Worker | undefined> | undefined;
let nextId = 1;
const waiting = new Map<number, (a: SpellAnswer) => void>();

function start(): Promise<Worker | undefined> {
  return (worker ??= new Promise<void>((resolve, reject) => {
    if (window.OhSpell) return resolve();
    const src = document.getElementById('root')?.dataset.spellSrc;
    if (!src) return reject(new Error('its file is not there'));
    const script = document.createElement('script');
    script.src = src;
    script.nonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce ?? '';
    script.onload = () => resolve();
    script.onerror = () => reject(new Error('its file could not be loaded'));
    document.head.append(script);
  })
    .then(() => {
      const url = URL.createObjectURL(new Blob([window.OhSpell!.source], { type: 'text/javascript' }));
      const w = new Worker(url);
      w.onmessage = (e: MessageEvent<SpellAnswer>) => {
        waiting.get(e.data.id)?.(e.data);
        waiting.delete(e.data.id);
      };
      w.onerror = () => {
        for (const done of waiting.values()) done({ id: 0, wrong: [] });
        waiting.clear();
      };
      // Its text is in the worker now.
      window.OhSpell = { source: '' };
      return w;
    })
    .catch((err) => {
      send({ type: 'log', level: 'warn', message: `Spelling is not checked: ${err instanceof Error ? err.message : String(err)}` });
      return undefined;
    }));
}

type Ask<T> = T extends { id: number } ? Omit<T, 'id'> : never;
async function ask(m: Ask<SpellAsk>): Promise<SpellAnswer | undefined> {
  const w = await start();
  if (!w) return undefined;
  const id = nextId++;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    w.postMessage({ ...m, id });
  });
}

export async function fixesFor(word: string): Promise<string[]> {
  const a = await ask({ fix: word });
  return a && 'fixes' in a ? a.fixes : [];
}

/** How long after the last key the words are looked up. */
const PAUSE_MS = 250;
/** The word at the cursor is still being typed; after this long it counts as done. */
const DONE_MS = 1500;

/**
 * The misspelled words of the message box. `mine`: the user's own words; `ignored`: this message's.
 * The word being typed is left alone until the cursor has moved on, or rested.
 */
export function useSpelling(text: string, input: RefObject<HTMLTextAreaElement | null>, on: boolean, mine: readonly string[], ignored: ReadonlySet<string>): Word[] {
  const [wrong, setWrong] = useState<Word[]>([]);
  const seq = useRef(0);
  useEffect(() => {
    const mySeq = ++seq.current;
    if (!on || !text.trim()) {
      if (wrong.length) setWrong([]);
      return;
    }
    const look = async (settled: boolean) => {
      const own = new Set(mine.map((w) => w.toLowerCase()));
      const words = wordsToCheck(text).filter((w) => !own.has(w.text.toLowerCase()) && !ignored.has(w.text.toLowerCase()));
      const a = words.length ? await ask({ check: [...new Set(words.map((w) => w.text))] }) : undefined;
      if (seq.current !== mySeq) return;
      const bad = new Set(a && 'wrong' in a ? a.wrong : []);
      const all = words.filter((w) => bad.has(w.text));
      const caret = input.current === document.activeElement ? (input.current?.selectionStart ?? -1) : -1;
      setWrong(looksEnglish(words.length, all.length) ? all.filter((w) => settled || w.end !== caret) : []);
    };
    const soon = setTimeout(() => void look(false), PAUSE_MS);
    const later = setTimeout(() => void look(true), DONE_MS);
    return () => (clearTimeout(soon), clearTimeout(later));
  }, [text, on, mine, ignored]);
  // Marks belong to the text they were found in: an edit moves or drops them until the next look.
  return wrong.filter((w) => text.slice(w.start, w.end) === w.text);
}
