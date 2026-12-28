/**
 * When a plan's limit is reached Agent Smith waits at a juice bar with a board that says how long.
 * Pure: until when (`waitsUntil`), what the board says (`leftLabel`), and what there is room for
 * (`barFor`). `webview/src/companionMoves.ts` asks, `webview/src/avatar/acts/bar.ts` draws.
 */
import type { ViewState } from './protocol';
import { stoppedBy } from './limits';

export type BarState = Pick<ViewState, 'engine' | 'sessionId' | 'messages' | 'activity'> & { replyTools: Pick<ViewState['replyTools'], 'backup'> };

/**
 * When the open chat can go on, if a plan limit stopped its last reply and the engine said when it
 * starts over. Undefined without such a time, once it has passed, and as soon as anything goes on.
 */
export function waitsUntil(s: BarState, now: number): number | undefined {
  const last = s.messages.at(-1);
  if (!s.sessionId || s.activity !== 'idle' || last?.role !== 'assistant' || !last.error) return undefined;
  // "In 3 hours" counts from when it was said, also when the chat is opened again later.
  const said = last.completedAt ?? last.createdAt, stopped = stoppedBy(last.error, said);
  if (stopped?.kind !== 'limit') return undefined;
  const card = s.replyTools.backup.cards.find((c) => c.engine === s.engine && c.sessionId === s.sessionId && c.kind === 'limit');
  const at = card?.resetAt ?? stopped.resetAt;
  return at !== undefined && at > now ? at : undefined;
}

/** "4 min", "1h 05m", "2d 3h": rounded up, so it never says less than is left. */
export function leftLabel(until: number, now: number): string {
  const m = Math.max(1, Math.ceil((until - now) / 60_000));
  if (m < 60) return `${m} min`;
  if (m < 24 * 60) return `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m`;
  const h = Math.ceil(m / 60);
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

/** What stands beside him: a helper left and right, and the board on one side (0: no room for it). */
export interface Bar {
  left: boolean;
  right: boolean;
  board: -1 | 0 | 1;
}
/** How far the counter reaches from his middle, with a helper on that side and without, and with the board after it; in canvas heights. */
export const BAR_REACH = { helper: 0.7, bare: 0.34, board: 1.32, boardBare: 0.98 } as const;

/** As much of the bar as there is room for, left and right of him in canvas heights. The board comes first, on the side with more room. */
export function barFor(left: number, right: number): Bar {
  const side = left >= right ? -1 : 1, wide = Math.max(left, right), narrow = Math.min(left, right);
  const board = wide >= BAR_REACH.boardBare;
  const near = board ? wide >= BAR_REACH.board : wide >= BAR_REACH.helper, far = narrow >= BAR_REACH.helper;
  return { left: side < 0 ? near : far, right: side < 0 ? far : near, board: board ? side : 0 };
}
/** The part of the scene the bar needs, left and right of him. */
export function barView(b: Bar): [number, number] {
  const reach = (helper: boolean, board: boolean) => (board ? (helper ? BAR_REACH.board : BAR_REACH.boardBare) : helper ? BAR_REACH.helper : BAR_REACH.bare);
  return [Math.max(0.5, reach(b.left, b.board < 0)), Math.max(0.5, reach(b.right, b.board > 0))];
}
