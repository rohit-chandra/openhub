/**
 * How much the falling snow and rain may cost. It watches the time between the browser's frames: when
 * they come late the scene draws less, step by step, and on a computer that still cannot keep up it holds still.
 * It never steps up again by itself: the chat would stutter each time it tried.
 */
export interface Level {
  /** Share of the flakes or drops. */
  share: number;
  /** Pixels drawn for one of the screen's, at most. */
  sharp: number;
  /** Between two pictures, ms. 0: the last picture stays. */
  every: number;
}
export const LEVELS: readonly Level[] = [
  { share: 1, sharp: 1.5, every: 1000 / 30 },
  { share: 0.6, sharp: 1, every: 1000 / 30 },
  { share: 0.35, sharp: 0.75, every: 1000 / 20 },
  { share: 0.35, sharp: 0.75, every: 0 },
];
/** A frame every 16 ms is smooth; the screen of a computer that is late takes twice that and more. */
const LATE_MS = 27;
/** So many frames are looked at together, and this long after the start nothing is held against it: VS Code itself is still busy. */
const LOOK = 75;
const GRACE_MS = 4000;
/** After so many slow looks in a row it steps down. */
const TIMES = 2;

export class Pace {
  private since: number | undefined;
  private last = 0;
  private n = 0;
  private sum = 0;
  private slow = 0;

  constructor(public level = 0) {}
  get now(): Level {
    return LEVELS[this.level];
  }
  /** Drawing went on after a pause: the pause is no late frame. */
  resume(): void {
    this.last = 0;
  }
  /** @returns true when it has just stepped down */
  frame(at: number): boolean {
    this.since ??= at;
    const took = at - this.last, first = !this.last;
    this.last = at;
    // One long gap is the chat at work, not a slow computer.
    if (first || at - this.since < GRACE_MS || took > 250) return false;
    this.sum += took;
    if (++this.n < LOOK) return false;
    const late = this.sum / this.n > LATE_MS;
    this.n = this.sum = 0;
    this.slow = late ? this.slow + 1 : 0;
    if (this.slow < TIMES || this.level >= LEVELS.length - 1) return false;
    this.slow = 0;
    this.level++;
    return true;
  }
}
/** What was found out stays for as long as the view is there: the next start screen begins with it. A small computer begins one step lower. */
let known = typeof navigator !== 'undefined' && (navigator.hardwareConcurrency || 8) <= 2 ? 1 : 0;
export const knownLevel = (): number => known;
export const learn = (level: number): void => void (known = Math.max(known, level));
