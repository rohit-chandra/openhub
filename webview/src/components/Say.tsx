import { h } from 'preact';
import type { ComponentChildren, HTMLAttributes } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { announce } from '../announcer';
import type { SayOptions } from '../announcer';
import { LONG_STEP_MS, Speaker } from '../spoken';
import type { Said } from '../spoken';
import { store } from '../store';

/** The last words of a reply may arrive a moment after the engine says it is idle. */
const SETTLE_MS = 300;

/** Tells a screen reader `text`, when it appears and when it changes. Draws nothing. `wait`: once it has stood still for that long (a count while the user types). */
export function Say({ text, wait = 0, now, again }: { text: string | undefined; wait?: number } & SayOptions) {
  useEffect(() => {
    if (!text) return;
    if (!wait) return announce(text, { now, again });
    const id = setTimeout(() => announce(text, { now, again }), wait);
    return () => clearTimeout(id);
  }, [text]);
  return null;
}

/** An element whose words are told when it appears and when they change: what `role="status"` (or, with `now`, `role="alert"`) would do, through the one announcer. */
export function Spoken({ as = 'div', now, wait, children, ...rest }: { as?: 'div' | 'span' | 'p'; now?: boolean; wait?: number; children?: ComponentChildren } & HTMLAttributes<HTMLElement>) {
  const el = useRef<HTMLElement>(null);
  const said = useRef('');
  useEffect(() => {
    const text = el.current?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
    if (text === said.current) return;
    const tell = () => ((said.current = text), announce(text, { now }));
    if (!wait) return tell();
    const id = setTimeout(tell, wait);
    return () => clearTimeout(id);
  });
  return h(as, { ...rest, ref: el } as HTMLAttributes<HTMLElement>, children);
}

/** Tells what happens in the open conversation (see `spoken.ts`). One for the chat view. */
export function useConversationSpeaker(): void {
  useEffect(() => {
    const speaker = new Speaker();
    let settle: ReturnType<typeof setTimeout> | undefined;
    let long: ReturnType<typeof setTimeout> | undefined;
    const tell = (list: Said[]) => list.forEach((x) => announce(x.text, { now: x.now }));
    const steps = () => {
      clearTimeout(long);
      const x = speaker.long(Date.now());
      if (typeof x === 'number') long = setTimeout(steps, Math.min(x + 5, LONG_STEP_MS));
      else if (x) tell([x]);
    };
    const look = () => {
      tell(speaker.next(store.state));
      steps();
      clearTimeout(settle);
      if (speaker.settling) settle = setTimeout(() => tell(speaker.settle()), SETTLE_MS);
    };
    look();
    const stop = store.subscribe(look);
    return () => (stop(), clearTimeout(settle), clearTimeout(long));
  }, []);
}
