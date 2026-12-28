/** The animations with things of their own: a list, one entry each. To add one, add its name and length to `src/shared/moveNames.ts` and an entry here. */
import type { ActName } from '../../../../src/shared/moveNames';
import type { Extra, Pose } from '../moves';
import type { Mood, WorkKind } from '../face';
import { STOP_SECONDS } from '../moves';
import { Kit, ease } from './kit';
import type { Cast, Rig } from './kit';
import { AGENTS } from './agents';
import { WORK } from './work';
import { bar } from './bar';
import { THINKS } from './thinks';
import { IDLES } from './idles';
import { ARRIVALS } from './arrivals';
import { IDEAS } from './ideas';

export interface Act {
  id: ActName;
  /** As in `MOVE_SECONDS`. */
  secs: number;
  /** The mood it is drawn for (the gallery shows it in this one). */
  mood?: Mood;
  work?: WorkKind;
  /** More of the scene than his own square, in canvas heights: left and right of him. */
  view?: readonly [number, number];
  /** The same, where it depends on who takes part. */
  viewOf?(cast: Cast): readonly [number, number];
  /** Cut at the edge of the message box: something comes up from behind it. */
  clip?: boolean;
  /** `with`: the helpers at work take part. `own`: it brings them. Its poses are for helpers on his left. */
  crew?: 'with' | 'own';
  pose(u: number, p: Pose, e: Extra): void;
  /** Makes what the animation adds; returns what draws it in each frame. */
  make?(k: Kit): (u: number, dt: number) => void;
}

export const ACTS: readonly Act[] = [...AGENTS, ...WORK, ...THINKS, ...IDLES, ...ARRIVALS, ...IDEAS, bar];
const BY_ID = new Map<string, Act>(ACTS.map((a) => [a.id, a]));
export const actOf = (id: string | undefined): Act | undefined => (id === undefined ? undefined : BY_ID.get(id));

/** One animation while it plays, and while what it brought goes away. */
export class ActRun {
  private readonly kit: Kit;
  private readonly draw?: (u: number, dt: number) => void;
  private u = 0;
  private left = 0;
  private in = 1;
  /** @param from it starts this far in: what it adds comes up at once */
  constructor(
    readonly act: Act,
    rig: Rig,
    accent: string,
    cast: Cast,
    from = 0,
  ) {
    this.kit = new Kit(rig, cast);
    this.kit.accent = accent;
    this.kit.u = from;
    this.draw = act.make?.(this.kit);
    if (from > 0) this.in = 0;
  }
  get view(): readonly [number, number] | undefined {
    return this.act.viewOf?.(this.kit.cast) ?? this.act.view;
  }
  /** How many helpers take part. */
  get people(): number {
    return this.kit.cast.crew?.length ?? this.kit.cast.looks?.length ?? 1;
  }
  /** The helpers at work are in it, and it moves them. */
  get usesCrew(): boolean {
    return !!this.kit.cast.crew;
  }
  frame(u: number, dt: number, accent: string): void {
    this.u = u;
    this.kit.unsize();
    this.kit.tick(u, accent);
    this.draw?.(u, dt);
    this.kit.after(dt);
    if (this.in < 1) {
      this.in = Math.min(1, this.in + dt / STOP_SECONDS);
      this.kit.size(ease(this.in));
    }
  }
  /** Ended before its time: what it added shrinks away. @returns false when it is gone */
  leave(dt: number, accent: string): boolean {
    this.left += dt / STOP_SECONDS;
    if (this.left >= 1) return false;
    this.kit.unsize();
    this.kit.tick(this.u, accent);
    this.draw?.(this.u, 0);
    this.kit.after(dt);
    this.kit.size(1 - ease(this.left));
    return true;
  }
  dispose(): void {
    this.kit.dispose();
  }
}
