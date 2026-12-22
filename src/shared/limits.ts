/**
 * Telling a plan limit and a provider outage from any other failed reply, and reading when the
 * limit resets from the engine's own words. Pure; no `vscode`, no Node.
 */

export interface Stopped {
  /** `limit`: the plan, quota or rate limit is used up. `outage`: the provider is overloaded or down. */
  kind: 'limit' | 'outage';
  /** When the limit resets, when the message says so. */
  resetAt?: number;
}

/** Limits of a request or of the conversation: another model would not be the answer, or it is not a plan. */
const NOT_A_PLAN = /context (?:window|length|limit)|maximum context|token limit|output token|prompt is too long|max_tokens|tool rounds|larger than the model|budget|spawn |ENOENT/i;
const LIMIT = /usage limit|hit (?:your|the) (?:[\w-]+ ){0,3}limit|\b(?:5-hour|five-hour|session|daily|weekly|monthly|opus|sonnet|fable|plan) limit|limit reached|rate[ _-]?limit|too many requests|\b429\b|\bquota\b|insufficient_quota|credit balance is too low|out of (?:credits|messages)|premium request/i;
const OUTAGE = /overloaded|(?:status(?: code)?|error|http|failed)\W{0,4}5(?:00|02|03|04|2\d)\b|internal server error|service (?:is )?(?:temporarily )?unavailable|bad gateway|gateway time-?out|at capacity|high demand/i;

/** What stopped a reply, from its error; undefined for every other error. */
export function stoppedBy(error: string | undefined, now = Date.now()): Stopped | undefined {
  if (!error || NOT_A_PLAN.test(error)) return undefined;
  if (LIMIT.test(error)) {
    const resetAt = resetTime(error, now);
    return { kind: 'limit', ...(resetAt ? { resetAt } : {}) };
  }
  return OUTAGE.test(error) ? { kind: 'outage' } : undefined;
}

const UNIT: Record<string, number> = { d: 86_400_000, h: 3_600_000, m: 60_000, s: 1000 };
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** No plan's window is longer than this; anything later was not a reset time. */
const MAX_AHEAD = 35 * 86_400_000;

/**
 * When the limit resets: `…|1767225600` (older Claude Code), "resets 9pm (America/New_York)",
 * "resets Oct 6, 1pm", "try again at 3:05 PM", "try again in 3 hours 42 minutes", "retry after 30s".
 */
export function resetTime(text: string, now = Date.now()): number | undefined {
  const ok = (t: number | undefined) => (t !== undefined && Number.isFinite(t) && t > now && t - now <= MAX_AHEAD ? t : undefined);
  const epoch = /\|(\d{10})(\d{3})?\b/.exec(text);
  if (epoch) return ok(Number(epoch[1]) * 1000);
  const span = /(?:\bin|after|resets in)\s+((?:\d+(?:\.\d+)?\s*(?:days?|d|hours?|hrs?|h|minutes?|mins?|m|seconds?|secs?|s)\b[\s,]*(?:and\s+)?)+)/i.exec(text);
  if (span) {
    let ms = 0;
    for (const m of span[1].matchAll(/(\d+(?:\.\d+)?)\s*([dhms])/gi)) ms += Number(m[1]) * UNIT[m[2].toLowerCase()];
    return ok(now + ms);
  }
  const at = /(?:resets?|try again|available again|until)(?:\s+(?:at|on))?\s+(?:([A-Z][a-z]{2})[a-z]*\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(?:(\d{4})\s+)?(?:at\s+)?)?(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\b\.?(?:\s*\(([A-Za-z_]+(?:\/[A-Za-z_+-]+)*)\))?/i.exec(text);
  if (!at) return undefined;
  const hour = (Number(at[4]) % 12) + (at[6].toLowerCase() === 'p' ? 12 : 0);
  const minute = Number(at[5] ?? 0);
  const zone = at[7];
  const today = parts(now, zone);
  const month = at[1] ? MONTHS.indexOf(at[1].toLowerCase()) : today.month;
  if (month < 0) return undefined;
  const day = at[2] ? Number(at[2]) : today.day;
  let t = moment(at[3] ? Number(at[3]) : today.year, month, day, hour, minute, zone);
  // A bare time that has passed today is tomorrow's; a date that has passed is next year's.
  if (t <= now) t = at[1] ? moment(today.year + 1, month, day, hour, minute, zone) : moment(today.year, today.month, today.day + 1, hour, minute, zone);
  return ok(t);
}

/** Year, month (0-11), day, hour and minute of a time in a zone (this computer's without one). */
function parts(t: number, zone: string | undefined): { year: number; month: number; day: number; hour: number; minute: number } {
  const d = new Date(t);
  const local = { year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), hour: d.getHours(), minute: d.getMinutes() };
  if (!zone) return local;
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: zone, year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', hourCycle: 'h23' }).formatToParts(d).map((x) => [x.type, Number(x.value)]));
    return { year: p.year, month: p.month - 1, day: p.day, hour: p.hour, minute: p.minute };
  } catch {
    return local;
  }
}

function moment(year: number, month: number, day: number, hour: number, minute: number, zone: string | undefined): number {
  if (!zone) return new Date(year, month, day, hour, minute).getTime();
  // The wall clock as if it were UTC, then moved by what the zone is off by at that time (twice, for a clock change).
  const wall = Date.UTC(year, month, day, hour, minute);
  let t = wall;
  for (let i = 0; i < 2; i++) {
    const p = parts(t, zone);
    t += wall - Date.UTC(p.year, p.month, p.day, p.hour, p.minute);
  }
  return t;
}
