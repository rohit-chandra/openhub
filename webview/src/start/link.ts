import type { MoveName } from '../../../src/shared/moveNames';
import type { Hold } from '../../../src/shared/startScene';

/**
 * Between Agent Smith (`Roamer.tsx`) and what lies on the message box (`ground.ts`, in a bundle of
 * its own): where he is, and what he stands on. Both sides work without the other.
 */
export interface Him {
  /** The middle of his body and the message box's edge under his feet, in the window's pixels. */
  x: number;
  y: number;
  mode: 'stand' | 'walk' | 'carried' | 'fall' | 'hop';
  el: HTMLElement;
  hold?: Hold;
}
/** What lies on the message box, while something does: snow or water. */
export interface Ground {
  /** Snow is slow to walk in. */
  readonly deep: boolean;
  /** He landed. @param speed px per second */
  land(speed: number): void;
}
export interface Link {
  him?: () => Him | undefined;
  /** He was drawn somewhere else, or his state changed. */
  moved?: () => void;
  ground?: Ground;
  /** A big shooting star: he follows it across. */
  glance?: (dir: 1 | -1, ms: number) => void;
  wave?: () => void;
  /** Everything holds still now, so the wind he feels dies down; or it blows again. */
  becalm?: (on: boolean) => void;
  /** What `becalm` was last told, for an Agent Smith who comes later. */
  calm?: boolean;
  /** Has him play a move by himself: now or not at all. @returns whether he does */
  act?: (move: MoveName) => boolean;
  /** Ends one of these moves, if it plays. */
  stop?: (moves: readonly MoveName[]) => void;
  /** He was patted too much, or is patted while he sulks. */
  sulks?: (what: 'tooMuch' | 'grumpy') => void;
  /** One jump to the side, px, in so many ms. */
  hop?: (dx: number, ms: number) => void;
}
export const link: Link = {};
