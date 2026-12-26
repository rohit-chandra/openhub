/**
 * How Agent Smith feels. Good and bad events add up and fade by half in ten minutes. He learns only
 * that a turn ended, that a tool worked or failed, and that he was patted: never what was written or
 * done. Kept in memory, for as long as the view is there.
 */
import { endedWell, turnTools } from './avatarMoves';
import type { MoveState } from './avatarMoves';

export type Feeling = 'calm' | 'happy' | 'proud' | 'down' | 'grumpy' | 'bored' | 'sleepy';
export type Felt = 'worked' | 'failed' | 'ended well' | 'ended';

const HALF_MS = 10 * 60_000;
/** A streak of this many failures puts a small cloud over his head, once. */
export const STREAK = 3;
/** So many pats in so short a time are too many. */
export const PATS = 5;
export const PATS_MS = 7000;
export const GRUMPY_MS = 20_000;
export const BORED_MS = 90_000;

/** Stopped or refused by the user: that is no failure. */
const STOPPED = /\b(abort|cancel|interrupt|reject|denied|declin|refus|stopped by|not allowed|user doesn.t want)/i;

/** What a change of the view state means to him, in order. Opening another session is history, not news. */
export function feltIn(prev: Pick<MoveState, 'sessionId' | 'messages' | 'activity'>, next: Pick<MoveState, 'sessionId' | 'messages' | 'activity'>): Felt[] {
  if (!next.sessionId || prev.sessionId !== next.sessionId || prev.activity === 'idle') return [];
  const out: Felt[] = [];
  if (prev.messages !== next.messages) {
    const was = new Map(turnTools(prev.messages).map((p) => [p.callId, p.status]));
    for (const p of turnTools(next.messages)) {
      // What an agent does further down is the agent's business.
      if (p.parentCallId || was.get(p.callId) === p.status) continue;
      if (p.status === 'completed') out.push('worked');
      // Calls that end in one go with the turn were cut off by Stop.
      else if (p.status === 'error' && next.activity !== 'idle' && !STOPPED.test(p.error ?? '')) out.push('failed');
    }
  }
  if (next.activity === 'idle') out.push(endedWell(next.messages) ? 'ended well' : 'ended');
  return out;
}

export class Feelings {
  private score = 0;
  private seen: number;
  private active: number;
  private grumpyUntil = -Infinity;
  private fails = 0;
  private pats: number[] = [];

  constructor(private readonly now: () => number = Date.now) {
    this.seen = this.active = now();
  }
  private add(v: number): void {
    const t = this.now();
    this.score = Math.max(-4, Math.min(8, this.score * 0.5 ** (Math.max(0, t - this.seen) / HALF_MS) + v));
    this.seen = t;
  }

  /** @returns true when this was the third failure in a row; not again before something works */
  feel(e: Felt): boolean {
    this.active = this.now();
    if (e === 'failed') {
      this.add(-0.8);
      return ++this.fails === STREAK;
    }
    if (e !== 'ended') this.fails = 0;
    if (e === 'ended well') this.add(1);
    return false;
  }
  /** Another session: its failures are counted from here. */
  forget(): void {
    this.fails = 0;
  }
  /** @returns 'enough' for the pat that was one too many, 'grumpy' while he still is */
  pat(): 'liked' | 'enough' | 'grumpy' {
    const t = (this.active = this.now());
    if (t < this.grumpyUntil) return 'grumpy';
    this.pats = [...this.pats.filter((x) => t - x < PATS_MS), t];
    if (this.pats.length >= PATS) {
      this.pats = [];
      this.grumpyUntil = t + GRUMPY_MS;
      return 'enough';
    }
    this.add(this.score < 0 ? 0.5 : 0.15);
    return 'liked';
  }
  /** The user is there. */
  touch(): void {
    this.active = this.now();
  }
  get feeling(): Feeling {
    this.add(0);
    const t = this.now(), hour = new Date(t).getHours();
    if (t < this.grumpyUntil) return 'grumpy';
    if (this.score <= -1.8) return 'down';
    if (hour >= 23 || hour < 5) return 'sleepy';
    if (this.score >= 4.5) return 'proud';
    if (t - this.active > BORED_MS) return 'bored';
    return this.score >= 0.8 ? 'happy' : 'calm';
  }
}
