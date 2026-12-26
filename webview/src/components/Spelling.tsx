import type { RefObject } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { Word } from '../../../src/shared/spelling';
import { fixesFor } from '../spelling';
import { send } from '../store';
import '../styles/spelling.css';

const COPIED = ['fontFamily', 'fontSize', 'fontWeight', 'fontVariantLigatures', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'whiteSpace', 'wordBreak', 'overflowWrap', 'tabSize', 'direction', 'textAlign'] as const;

/**
 * Wavy lines under the misspelled words: a textarea cannot mark a part of its text, so an
 * invisible copy of the text lies over it and carries only the lines.
 */
export function SpellMarks({ input, text, words, open }: { input: RefObject<HTMLTextAreaElement | null>; text: string; words: Word[]; open: number | undefined }) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number; style: Record<string, string> }>();
  const inner = useRef<HTMLDivElement>(null);
  // After the message box has sized itself to the text (its own layout effect runs after this one).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const measure = () => {
      const cs = getComputedStyle(el);
      const style: Record<string, string> = {};
      for (const k of COPIED) style[k] = cs[k];
      // The text area's own width without its scroll bar, so the lines break at the same words.
      setBox({ top: el.offsetTop, left: el.offsetLeft, width: el.clientWidth + parseFloat(cs.borderLeftWidth) * 2, height: el.offsetHeight, style });
      follow();
    };
    const follow = () => {
      if (inner.current) inner.current.style.transform = `translateY(${-el.scrollTop}px)`;
    };
    measure();
    const ro = typeof ResizeObserver === 'undefined' ? undefined : new ResizeObserver(measure);
    ro?.observe(el);
    el.addEventListener('scroll', follow, { passive: true });
    return () => (ro?.disconnect(), el.removeEventListener('scroll', follow));
  }, [text, words.length > 0]);
  if (!box || !words.length) return null;
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  for (const w of words) {
    parts.push(text.slice(at, w.start));
    parts.push(
      <mark key={w.start} data-at={w.start} class={open === w.start ? 'open' : ''}>
        {w.text}
      </mark>,
    );
    at = w.end;
  }
  parts.push(`${text.slice(at)}\u200b`);
  return (
    <div class="spell-marks" aria-hidden="true" style={{ top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px` }}>
      <div ref={inner} style={{ ...box.style, borderStyle: 'solid', borderColor: 'transparent' }}>
        {parts}
      </div>
    </div>
  );
}

/** What the open list does with a key; true when the key was for it. */
export interface SpellKeys {
  (e: KeyboardEvent): boolean;
}

/** Over a misspelled word that was clicked (or reached with F7): what it may have been, and two ways to say it is right. */
export function SpellMenu({ word, box, keys, onFix, onIgnore, onClose }: { word: Word; box: RefObject<HTMLElement | null>; keys: { current: SpellKeys | undefined }; onFix: (fix: string) => void; onIgnore: () => void; onClose: () => void }) {
  const [fixes, setFixes] = useState<string[]>();
  const [index, setIndex] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<{ left: number; bottom: number }>();
  useEffect(() => {
    let gone = false;
    setFixes(undefined);
    setIndex(0);
    void fixesFor(word.text).then((f) => !gone && setFixes(f));
    return () => void (gone = true);
  }, [word.text, word.start]);
  useLayoutEffect(() => {
    const mark = box.current?.querySelector(`.spell-marks [data-at="${word.start}"]`)?.getBoundingClientRect();
    const outer = box.current?.getBoundingClientRect();
    if (!mark || !outer) return;
    const width = root.current?.offsetWidth ?? 210;
    setPlace({ left: Math.max(0, Math.min(mark.left - outer.left - 8, outer.width - width)), bottom: outer.bottom - Math.max(mark.top, outer.top) + 4 });
  }, [word.start, fixes]);
  const rows: { label: string; run: () => void; fix?: boolean }[] = [
    ...(fixes ?? []).map((f) => ({ label: f, run: () => onFix(f), fix: true })),
    { label: 'Add to my dictionary', run: () => (send({ type: 'spellAdd', word: word.text }), onClose()) },
    { label: 'Ignore in this message', run: onIgnore },
  ];
  keys.current = (e) => {
    if (e.key === 'Escape') return onClose(), true;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') return setIndex((index + (e.key === 'ArrowDown' ? 1 : rows.length - 1)) % rows.length), true;
    // Only a fix is taken with Enter without having been picked: a word without one is sent as it is.
    if ((e.key === 'Enter' || e.key === 'Tab') && !e.shiftKey && !e.ctrlKey && !e.metaKey && fixes && (fixes.length > 0 || index > 0)) return rows[index].run(), true;
    return false;
  };
  useEffect(() => () => void (keys.current = undefined), []);
  // The cursor stays in the message box while the arrow keys walk this list: say which row they are on.
  useEffect(() => {
    const input = box.current?.querySelector('textarea');
    input?.setAttribute('aria-activedescendant', `oh-spell-${index}`);
    return () => input?.removeAttribute('aria-activedescendant');
  }, [index, rows.length]);
  return (
    <div class="spell-menu" ref={root} role="listbox" aria-label={`Spelling of ${word.text}`} style={place ? { left: `${place.left}px`, bottom: `${place.bottom}px` } : { visibility: 'hidden' }}>
      {fixes === undefined && <div class="spell-none">Looking it up…</div>}
      {fixes?.length === 0 && <div class="spell-none">No suggestion</div>}
      {rows.map((r, i) => (
        <button type="button" key={r.label} id={`oh-spell-${i}`} role="option" tabIndex={-1} aria-selected={i === index} class={`spell-row ${r.fix ? 'fix' : ''} ${i === index ? 'on' : ''} ${!r.fix && i === (fixes?.length ?? 0) ? 'first' : ''}`} onPointerDown={(e) => e.preventDefault()} onMouseEnter={() => setIndex(i)} onClick={r.run}>
          <span>{r.label}</span>
          {r.fix && i === index && <kbd>Enter</kbd>}
        </button>
      ))}
    </div>
  );
}
