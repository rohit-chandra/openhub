import { useLayoutEffect, useRef, useState } from 'preact/hooks';

/**
 * Only the end of a long conversation is drawn when it opens; older messages are added in
 * groups as the reader scrolls up to them, above what is on screen and without moving it.
 *
 * Nothing is left out of reach: whatever looks for a message on the page (find-in-chat,
 * bookmarks, the agent map, "select all", the Home key) asks here first, and the groups it
 * needs are drawn before it looks. The messages themselves are all in the view state, so copy,
 * quote and export never depended on what is drawn.
 */

/** Rows per group. */
export const GROUP = 40;
/** A conversation opens with at least this many rows (fewer only when it has fewer). */
const OPEN_ROWS = 20;
/** Older messages are added once the reader is this close to the first one drawn (or two views away, in a tall one). */
const AHEAD_PX = 1500;
/** Further from the end than a reply being followed ever is: the reader is somewhere else. */
const AWAY_PX = 160;
/** This many groups appearing at once are a conversation being opened, not a reply being written. */
const OPENED_GROUPS = 3;

export interface Group<T> {
  /** Stays with the group for as long as the session is open, also when older rows are put before it. */
  key: number;
  rows: T[];
}

/**
 * `rows` in groups of `GROUP`, each group the same object as last time unless one of its rows
 * changed. A reply that is being written changes size many times a second. In one flat list
 * every such change makes the browser walk all the messages before it; in groups it walks the
 * reply's own group and the handful of groups. The groups are memoized where they are drawn.
 */
export function groupRows<T extends { id: string }[]>(rows: T[], previous: Group<T>[]): Group<T>[] {
  // Rows put before the first one (an engine that sends the newest page first) get groups of their own.
  const origin = previous.find((g) => g.key === 0)?.rows[0]?.[0]?.id;
  const at = origin === undefined ? 0 : Math.max(0, rows.findIndex((r) => r[0].id === origin));
  const groups: Group<T>[] = [];
  const old = new Map(previous.map((g) => [g.key, g]));
  const add = (key: number, start: number, end: number) => {
    const kept = old.get(key);
    const same = !!kept && kept.rows.length === end - start && kept.rows.every((r, i) => r === rows[start + i]);
    groups.push(same ? kept : { key, rows: rows.slice(start, end) });
  };
  for (let key = -Math.ceil(at / GROUP); key < 0; key++) add(key, Math.max(0, at + key * GROUP), at + (key + 1) * GROUP);
  for (let key = 0; at + key * GROUP < rows.length; key++) add(key, at + key * GROUP, Math.min(rows.length, at + (key + 1) * GROUP));
  return groups;
}

/** The first group drawn when a conversation opens. */
export function openingGroup(groups: readonly Group<unknown>[]): number {
  let i = groups.length - 1;
  for (let rows = groups[i]?.rows.length ?? 0; i > 0 && rows < OPEN_ROWS; rows += groups[i].rows.length) i--;
  return groups[i]?.key ?? 0;
}

interface Drawn {
  /** Draw one more group of older messages. False when all of them are drawn. */
  more(): boolean;
  all(): void;
  /** Draw back to the message with this id. */
  back(messageId: string): void;
  leave(): void;
}
/** The conversation on screen, when there is one. */
let current: Drawn | undefined;

/** Draw one more group of older messages; false when the whole conversation is on the page. */
export const drawOlder = (): boolean => current?.more() ?? false;
/** Make sure this message is on the page (in the next frame), wherever in the conversation it is. */
export const drawMessage = (messageId: string): void => current?.back(messageId);

/** The view was taken away from the end (to a search match): a reply being written must not pull it back. */
export const leaveEnd = (): void => current?.leave();

type Rows = { id: string }[];

/**
 * How far back the conversation is drawn: groups with a key below the returned `from` are not.
 * `follow`: whether the view stays at the end (see `useFollowEnd`); adding older messages must
 * not send a reader who was taken elsewhere (a bookmark, a search) back there. `lastTop`: where
 * the view itself last scrolled to, so its scroll handler can tell its own moves from the reader's.
 */
export function useOlder(groups: Group<Rows>[], sessionId: string | undefined, scroller: { current: HTMLElement | null }, follow: { current: boolean }, lastTop: { current: number }): { from: number; whole: boolean; onScroll: () => void } {
  const [, redraw] = useState(0);
  const drawn = useRef({ from: 0, sessionId: undefined as string | undefined, count: 0 });
  const d = drawn.current;
  const opening = openingGroup(groups);
  if (d.count === 0 || d.sessionId !== sessionId || (follow.current && groups.length - d.count >= OPENED_GROUPS)) d.from = opening;
  d.from = Math.min(d.from, opening);
  d.sessionId = sessionId;
  d.count = groups.length;
  const first = groups[0]?.key ?? 0;

  const latest = useRef(groups);
  latest.current = groups;
  /** Where the first group on the page was before older ones were put above it. */
  const held = useRef<{ el: Element; top: number } | undefined>(undefined);

  const drawFrom = (key: number): boolean => {
    const to = Math.max(key, latest.current[0]?.key ?? 0);
    if (to >= d.from) return false;
    const el = scroller.current?.querySelector('.messages-chunk');
    if (el && !held.current) held.current = { el, top: el.getBoundingClientRect().top };
    d.from = to;
    redraw((n) => n + 1);
    return true;
  };
  const near = () => {
    const el = scroller.current;
    // Not laid out (a hidden view): there is no telling how close the reader is.
    if (!el || el.clientHeight === 0 || el.scrollTop >= Math.max(AHEAD_PX, el.clientHeight * 2)) return;
    const away = el.scrollHeight - el.scrollTop - el.clientHeight > AWAY_PX;
    if (drawFrom(d.from - 1) && away) follow.current = false;
  };

  // Before the browser paints: what was on screen stays exactly where it was.
  useLayoutEffect(() => {
    const el = scroller.current;
    const h = held.current;
    held.current = undefined;
    if (el && h?.el.isConnected) {
      const moved = h.el.getBoundingClientRect().top - h.top;
      if (Math.abs(moved) > 0.5) el.scrollTop += moved;
      // Not a scroll of the reader's, nor an arrival at the end.
      lastTop.current = el.scrollTop;
    }
    near();
  }, [d.from, sessionId, groups.length, first]);

  useLayoutEffect(() => {
    const api: Drawn = {
      more: () => drawFrom(d.from - 1),
      all: () => void drawFrom(-Infinity),
      back: (id) => {
        const group = latest.current.find((g) => g.rows.some((r) => r.some((m) => m.id === id)));
        if (group && drawFrom(group.key)) follow.current = false;
      },
      leave: () => void (follow.current = false),
    };
    current = api;
    // Select all takes in the whole conversation, and Home goes to its beginning: both act on what is on the page.
    const key = (e: KeyboardEvent) => {
      const typing = e.target instanceof Element && !!e.target.closest('textarea, input, select');
      if (!typing && (e.key === 'Home' || ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === 'a'))) api.all();
    };
    window.addEventListener('keydown', key, true);
    return () => {
      window.removeEventListener('keydown', key, true);
      if (current === api) current = undefined;
    };
  }, []);

  return { from: d.from, whole: d.from <= first, onScroll: near };
}
