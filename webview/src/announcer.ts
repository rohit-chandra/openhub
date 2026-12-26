/**
 * The one place that speaks to a screen reader. Two live regions on the page, one polite and one that
 * interrupts; nothing else in the chat is a live region, so nothing is said twice and a reply being
 * written is not read word by word. What is said and when: `spoken.ts` for the conversation, `Say`
 * and `Spoken` (`components/Say.tsx`) for something a part of the view has to tell.
 */

/** How long a text stays on the page after it was said: a reader that browses the page must not trip over old news. */
const KEEP_MS = 5000;
/** The same words again within this time are one announcement, wherever they come from. */
const AGAIN_MS = 1000;

export interface SayOptions {
  /** Interrupts what is being read: only for errors, and for what stopped the user's message. */
  now?: boolean;
  /** Not again within this many milliseconds. */
  again?: number;
  /** What makes two texts the same announcement, when it is not the words. */
  key?: string;
}

let regions: { polite: HTMLElement; now: HTMLElement } | undefined;
const said = new Map<string, number>();

function region(live: 'polite' | 'assertive'): HTMLElement {
  const el = document.createElement('div');
  el.className = 'sr-only';
  el.dataset.announcer = live;
  el.setAttribute('aria-live', live);
  // Each text is an element of its own, added and never changed: readers queue those one after the other.
  el.setAttribute('aria-relevant', 'additions');
  document.body.append(el);
  return el;
}

/** The regions have to be there, empty, before the first text: a region that appears together with its text is not read. */
export function startAnnouncer(): void {
  regions ??= { polite: region('polite'), now: region('assertive') };
}

export function announce(text: string, o: SayOptions = {}): void {
  const words = text.replace(/\s+/g, ' ').trim();
  if (!words) return;
  const at = Date.now();
  for (const [t, until] of said) if (until <= at) said.delete(t);
  const key = o.key ?? words;
  if (said.has(key)) return;
  said.set(key, at + (o.again ?? AGAIN_MS));
  startAnnouncer();
  const line = document.createElement('p');
  line.textContent = words;
  regions![o.now ? 'now' : 'polite'].append(line);
  setTimeout(() => line.remove(), KEEP_MS);
}
