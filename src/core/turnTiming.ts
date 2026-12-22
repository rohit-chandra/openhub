import type { ReplyStages } from '../shared/replyTiming';
import { stageLine, stageNote } from '../shared/replyTiming';

/**
 * How long a reply takes to start, per engine: from the moment a message is handed to the
 * engine to the engine's first event, its first output of any kind and its first text. One
 * plain line per reply goes to the log, and `/doctor` shows the last reply and an average.
 * A message sent from the chat is also timed by stage, from Enter to
 * the first words on screen (`ReplyStages`). Nothing but numbers and the engine's own short note
 * is kept: no text of the conversation.
 */

export interface TurnTiming {
  /** Milliseconds from handing the message over to the engine's first event about the session. */
  firstEventMs?: number;
  /** ... to the first thing the reply showed: thinking, a tool call or text. */
  firstOutputMs?: number;
  /** ... to the first text of the reply. */
  firstTextMs?: number;
  /** ... to the end of the reply. */
  totalMs?: number;
  /** The engine's own note on how the reply started ("process reused; CLI ready after 3 ms"). */
  note?: string;
  /** From Enter to the first visible words, by stage; only for a reply that had text. */
  stages?: ReplyStages;
}

/** The stages of a message on its way, as they add up; `user`: a question OpenHub asked, which is nobody's delay. */
export type Stage = 'checks' | 'snapshot' | 'engine' | 'user';

/** The longest a first text may take to appear; anything later was a chat nobody had on screen. */
const SHOW_MAX_MS = 10_000;

/** The line for the log and `/doctor`: where the time went. */
export function stagesLine(label: string, s: ReplyStages): string {
  return `${label}: ${stageLine(s)}. ${stageNote(s)}`;
}

/** How many replies per engine the average is taken over. */
export const TIMING_KEEP = 5;

/** The line for the log: what a user waited for, in plain words. */
export function timingLine(label: string, t: TurnTiming): string {
  const head = t.firstTextMs !== undefined ? `first text after ${t.firstTextMs} ms` : t.firstOutputMs !== undefined ? `no text; first output after ${t.firstOutputMs} ms` : `no output${t.totalMs !== undefined ? `; ended after ${t.totalMs} ms` : ''}`;
  const details: string[] = [];
  if (t.note) details.push(t.note);
  if (t.firstEventMs !== undefined) details.push(`engine answered after ${t.firstEventMs} ms`);
  if (t.firstTextMs !== undefined && t.firstOutputMs !== undefined && t.firstOutputMs < t.firstTextMs) details.push(`first output after ${t.firstOutputMs} ms`);
  return `${label}: ${head}${details.length ? ` (${details.join('; ')})` : ''}`;
}

/** The average time to first text of the replies that had text; undefined when none had. */
export function averageFirstText(turns: TurnTiming[]): { ms: number; count: number } | undefined {
  const with_ = turns.filter((t) => t.firstTextMs !== undefined);
  if (with_.length === 0) return undefined;
  return { ms: Math.round(with_.reduce((n, t) => n + t.firstTextMs!, 0) / with_.length), count: with_.length };
}

/** The line for `/doctor`, or undefined when the engine has not answered a message yet. */
export function doctorTimingLine(label: string, turns: TurnTiming[]): string | undefined {
  const last = turns[turns.length - 1];
  if (!last) return undefined;
  const avg = averageFirstText(turns);
  return `${timingLine(label, last)}${avg && avg.count > 1 ? `. Average of the last ${avg.count}: first text after ${avg.ms} ms` : ''}`;
}

interface Way {
  typed: boolean;
  at: number;
  since: number;
  stage: Stage;
  spent: Record<Stage, number>;
}

function spend(way: Way, now: number, next: Stage): void {
  way.spent[way.stage] += now - way.since;
  way.since = now;
  way.stage = next;
}

/** Measures the reply that is starting, for one chat. Cheap: a few comparisons per event while a reply runs. */
export class TurnTimer<E extends string = string> {
  private open: { engine: E; sessionId: string; at: number; timing: TurnTiming; logged: boolean; way?: Way } | undefined;
  /** The message on its way to the engine, from Enter on. */
  private way: Way | undefined;
  /** The reply whose first text is not reported as painted yet. */
  private unseen: { timing: TurnTiming; way: Way; messageId: string; at: number } | undefined;
  private history = new Map<E, TurnTiming[]>();

  constructor(private readonly now: () => number = Date.now) {}

  /** The user sent a message (`typed`: just now, in the chat), or a queued one's turn has come. */
  arrive(typed = false): void {
    const at = this.now();
    this.way = { typed, at, since: at, stage: 'checks', spent: { checks: 0, snapshot: 0, engine: 0, user: 0 } };
  }

  /** Whether a message is on its way and being timed. */
  get underway(): boolean {
    return !!this.way;
  }

  /** The message goes on to another stage. */
  stage(next: Stage): void {
    if (this.way) spend(this.way, this.now(), next);
  }

  /** The message will not be sent now (it was refused, or it waits in the queue). */
  leave(): void {
    this.way = undefined;
  }

  /** A message is being handed to the engine. */
  begin(engine: E, sessionId: string): void {
    this.stage('engine');
    this.open = { engine, sessionId, at: this.now(), timing: {}, logged: false, way: this.way };
    this.way = undefined;
  }

  /** The reply's first text came, in this message: its stages up to the screen are known. */
  firstText(messageId: string): ReplyStages | undefined {
    const o = this.open;
    if (!o?.way || o.timing.stages) return undefined;
    spend(o.way, this.now(), 'engine');
    const { checks, snapshot, engine } = o.way.spent;
    o.timing.stages = { checks, snapshot, engine };
    this.unseen = { timing: o.timing, way: o.way, messageId, at: this.now() };
    return o.timing.stages;
  }

  /**
   * The chat painted the first text of a message. `sinceEnter`: its own count from the last Enter
   * (one clock, the chat's), which also has the way in and out of the chat; used when it fits.
   * Returns the completed stages, once, and only for the reply that is waited for.
   */
  painted(messageId: string, sinceEnter: number | undefined): ReplyStages | undefined {
    const u = this.unseen;
    if (!u || u.messageId !== messageId) return undefined;
    this.unseen = undefined;
    const here = this.now() - u.at;
    if (here > SHOW_MAX_MS) return undefined;
    const there = u.way.typed && sinceEnter !== undefined ? sinceEnter - (u.at - u.way.at) : -1;
    // The report took a moment to come back here, so the chat's own count is never more than a little above this one.
    u.timing.stages = { ...u.timing.stages!, show: there >= 0 && there <= here + 100 ? there : here };
    return u.timing.stages;
  }

  /** Whether a reply of this engine and session is being measured (so callers can skip work when not). */
  watching(engine: E, sessionId: string | undefined): boolean {
    return !!this.open && this.open.engine === engine && this.open.sessionId === sessionId;
  }

  /** Any event of the engine about the session. */
  event(): void {
    if (this.open && this.open.timing.firstEventMs === undefined) this.open.timing.firstEventMs = this.now() - this.open.at;
  }

  /**
   * The reply showed something. Returns the finished timing when this was its first text (the
   * moment to write the log line), otherwise undefined.
   */
  output(kind: 'text' | 'other', note: () => string | undefined): TurnTiming | undefined {
    const o = this.open;
    if (!o || o.logged) return undefined;
    const ms = this.now() - o.at;
    o.timing.firstOutputMs ??= ms;
    if (kind !== 'text') return undefined;
    o.timing.firstTextMs = ms;
    o.timing.note = note();
    o.logged = true;
    return o.timing;
  }

  /** The reply is over. Returns the timing when no line was written for it yet (it never showed text). */
  end(note: () => string | undefined): TurnTiming | undefined {
    const o = this.open;
    if (!o) return undefined;
    this.open = undefined;
    o.timing.totalMs = this.now() - o.at;
    const list = [...(this.history.get(o.engine) ?? []), o.timing].slice(-TIMING_KEEP);
    this.history.set(o.engine, list);
    if (o.logged) return undefined;
    o.timing.note = note();
    return o.timing;
  }

  /** The message never reached the engine. */
  cancel(): void {
    this.open = undefined;
    this.way = undefined;
  }

  /** The last replies of each engine, oldest first. */
  recent(): Map<E, TurnTiming[]> {
    return this.history;
  }
}
