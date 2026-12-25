import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import type { SmallCardProps } from './components/SmallCard';

/**
 * One notice at a time. A notice does not draw itself where it is made: it hands itself in here,
 * and `NoticeStack` (over the message box) draws the most important one, with "+3" for the others.
 */
/** `asks`: the user's Send or a command waits for this answer. */
export type NoticeRank = 'asks' | 'stops' | 'waits' | 'broke' | 'warn' | 'offer';
const ORDER: NoticeRank[] = ['asks', 'stops', 'waits', 'broke', 'warn', 'offer'];

export interface Notice {
  id: string;
  rank: NoticeRank;
  /** What the row behind "+3" shows, and the line itself unless `line` draws it. */
  card: SmallCardProps;
  /** Draws its own line; `more` is the "+3" button to put in it. */
  line?: (more: ComponentChildren) => ComponentChildren;
}

const list = new Map<string, { n: Notice; seq: number }>();
const listeners = new Set<() => void>();
let seq = 0;
const tell = () => listeners.forEach((l) => l());

/** Every notice there is now, the most important first. */
export function notices(): Notice[] {
  return [...list.values()].sort((a, b) => ORDER.indexOf(a.n.rank) - ORDER.indexOf(b.n.rank) || a.seq - b.seq).map((x) => x.n);
}

export function onNotices(fn: () => void): () => void {
  listeners.add(fn);
  return () => void listeners.delete(fn);
}

let ids = 0;
/** Hand in a notice for as long as the component is there and `notice` is given. */
export function useNotice(notice: Omit<Notice, 'id'> | undefined): void {
  const id = useRef('');
  if (!id.current) id.current = `n${++ids}`;
  useLayoutEffect(() => {
    if (notice) list.set(id.current, { n: { ...notice, id: id.current }, seq: list.get(id.current)?.seq ?? ++seq });
    else if (!list.delete(id.current)) return;
    tell();
  });
  // A layout effect: a notice taken away before the first paint would leave its line behind with a plain one.
  useLayoutEffect(
    () => () => {
      if (list.delete(id.current)) tell();
    },
    [],
  );
}
