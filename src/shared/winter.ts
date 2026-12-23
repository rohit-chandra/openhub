import type { MoveName } from './moveNames';
import type { ViewState } from './protocol';

/**
 * The winter look: snow behind the empty start screen, and Agent Smith in a hat, a scarf and
 * mittens with moves of his own. One switch (`opencodeHub.winterLook`), and only on these days,
 * both included, by the clock of the user's computer.
 */
const FROM = new Date(2026, 11, 15).getTime();
const UNTIL = new Date(2027, 2, 1).getTime();

export const inWinter = (now: number = Date.now()): boolean => now >= FROM && now < UNTIL;

/** How long until the look comes or goes by itself, for a window that stays open; undefined once it is over. */
export const nextWinterChange = (now: number = Date.now()): number | undefined => (now < FROM ? FROM - now : now < UNTIL ? UNTIL - now : undefined);

/** This many new files in one turn are worth a snowman. */
export const MANY_FILES = 5;

/** What stands in for one of his everyday moves in winter. */
export const winterMove = (move: MoveName): MoveName => (move === 'launch' ? 'snowball' : move === 'bigDance' ? 'openGift' : move);

type WinterState = Pick<ViewState, 'engine' | 'sessionId' | 'messages' | 'background' | 'agentsWaitingSince' | 'changes'>;

const waits = (s: WinterState): boolean => s.agentsWaitingSince !== undefined || s.background.tasks.length > 0;
const newFiles = (s: WinterState): number => s.changes.turns.at(-1)?.files.filter((f) => f.status === 'A').length ?? 0;

/** The winter moves with moments of their own: a wait begins (cocoa), a new session or many new files (a snowman). */
export function winterMoveFor(prev: WinterState, next: WinterState): MoveName | undefined {
  if (prev.engine !== next.engine) return undefined;
  if (prev.sessionId && !next.sessionId && next.messages.length === 0) return 'buildSnowman';
  if (prev.sessionId !== next.sessionId) return undefined;
  if (prev.changes.turns.at(-1)?.turnId !== next.changes.turns.at(-1)?.turnId && prev.changes !== next.changes && newFiles(next) >= MANY_FILES) return 'buildSnowman';
  if (!waits(prev) && waits(next)) return 'cocoa';
  return undefined;
}
