/** How often notices come. Pure: the host keeps the memory, the webview decides what to draw. */

export interface NoticesView {
  /** The one offer of a day: which, and the day (`2026-12-24`, this computer's own). */
  offer?: { key: string; day: string };
}

/** Closed with ×: how often, and when last. */
export type ClosedNotices = Record<string, { n: number; day: string }>;

export function dayOf(at = Date.now()): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** Closed once: not again that day. Closed twice: never again (it stays in its panel). */
export function stillClosed(closed: ClosedNotices | undefined, key: string, today = dayOf()): boolean {
  const c = closed?.[key];
  return !!c && (c.n >= 2 || c.day === today);
}

export function closeNotice(closed: ClosedNotices | undefined, key: string, today = dayOf()): ClosedNotices {
  const next = { ...closed, [key]: { n: (closed?.[key]?.n ?? 0) + 1, day: today } };
  // The newest hundred are enough.
  return Object.fromEntries(Object.entries(next).sort((a, b) => (a[1].day < b[1].day ? 1 : -1)).slice(0, 100));
}

export const offerKey = (label: string): string => label.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 60);

/** At most one offer a day: another one waits until tomorrow. */
export function mayOffer(v: NoticesView, key: string, today = dayOf()): boolean {
  return !v.offer || v.offer.day !== today || v.offer.key === key;
}
