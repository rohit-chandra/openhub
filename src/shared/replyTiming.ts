/**
 * Where the time from Enter to the first visible words went, in the four stages a user can do
 * something about. Pure: the host measures them (`src/core/turnTiming.ts`), `/doctor` and the
 * reply's info card show them. Only durations are kept, nothing of the conversation.
 */
export interface ReplyStages {
  /** OpenHub's own checks of the message (secrets, budget, sign-in). */
  checks: number;
  /** The message waited for the snapshot of the files, which Undo needs. */
  snapshot: number;
  /** The engine (its start and the session when they were still to be made) and the model, up to the first text. */
  engine: number;
  /** From the first text in OpenHub to its pixels in the chat; absent when the chat was not on screen. */
  show?: number;
}

/** The stages of one reply, by the ids of its messages. */
export interface ReplyTiming {
  ids: string[];
  stages: ReplyStages;
}

/** Newest replies whose stages the chat keeps, in this window only. */
export const REPLY_TIMINGS_KEEP = 40;

export const STAGE_LABELS: Record<keyof ReplyStages, string> = { checks: 'Checks', snapshot: 'File snapshot', engine: 'Engine and model', show: 'Showing the text' };

/** "8 ms", "1.5 s" */
export function stageTime(ms: number): string {
  return ms >= 1000 ? `${(ms / 1000).toFixed(1)} s` : `${Math.round(ms)} ms`;
}

export function stageRows(s: ReplyStages): { key: keyof ReplyStages; label: string; ms: number }[] {
  return (['checks', 'snapshot', 'engine', 'show'] as const).flatMap((key) => (s[key] === undefined ? [] : [{ key, label: STAGE_LABELS[key], ms: s[key] }]));
}

/** An OpenHub stage shorter than this is not worth a word. */
const SLOW_MS = 300;

/** One sentence on what OpenHub itself added. */
export function stageNote(s: ReplyStages): string {
  const slowest = stageRows(s)
    .filter((r) => r.key !== 'engine' && r.ms >= SLOW_MS)
    .sort((a, b) => b.ms - a.ms)[0];
  if (!slowest) return 'Nothing in OpenHub slowed this one.';
  if (slowest.key === 'snapshot') return `The snapshot held this message for ${stageTime(slowest.ms)}. It is prepared ahead from the next one.`;
  if (slowest.key === 'checks') return `OpenHub's checks held this message for ${stageTime(slowest.ms)}.`;
  return `The first words took ${stageTime(slowest.ms)} to appear in the chat.`;
}

/** The stages on one line, for the log and `/doctor`. */
export function stageLine(s: ReplyStages): string {
  return stageRows(s)
    .map((r) => `${r.label.toLowerCase()} ${stageTime(r.ms)}`)
    .join(', ');
}
