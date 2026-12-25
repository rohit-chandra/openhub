import type { Hold } from '../../../src/shared/startScene';

/**
 * Between Agent Smith (`Roamer.tsx`) and what lies on the message box (`ground.ts`, in a bundle of
 * its own): where he is, and what he stands on. Both sides work without the other.
 */
export interface Him {
  /** The middle of his body and the message box's edge under his feet, in the window's pixels. */
  x: number;
  y: number;
  mode: 'stand' | 'walk' | 'carried' | 'fall';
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
}
export const link: Link = {};
