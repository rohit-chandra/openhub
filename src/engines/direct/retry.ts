/**
 * When a provider is busy or the line drops, before anything of the reply has arrived: whether
 * asking again makes sense, and when. Two more tries, a second and about three seconds later, or
 * when the provider says. A limit that lasts longer than the user would wait is told at once.
 */
export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status: number,
    /** Wait this long before asking again; undefined: asking again does not help. */
    readonly retryMs: number | undefined,
  ) {
    super(message);
    this.name = 'ProviderError';
  }
}

export const MAX_RETRIES = 2;
/** Longer than this nobody wants to look at a spinner: the error, and the backup model, are better. */
export const MAX_WAIT_MS = 30_000;
/** Busy, or a gateway that did not reach the model. 529 is Anthropic's "overloaded". */
const BUSY = new Set([408, 429, 502, 503, 504, 529]);
/** A 429 that no waiting cures: the account has no credit, or the day's or month's share is used up. */
const USED_UP = /insufficient_quota|billing|credit balance|payment|out of credits|(?:per|this) (?:day|week|month)|daily|weekly|monthly|PerDay/i;
/** The same, unless the provider says that it is over in seconds (Google calls every limit a quota). */
const LASTS = /usage limit|quota|\b(?:in|after) (?:about )?(?:\d+|an?) (?:minutes?|hours?|days?)\b/i;
/** The connection broke. Not: refused, or a name that does not exist (nothing is there to answer). */
const DROPPED = new Set(['ECONNRESET', 'ETIMEDOUT', 'EPIPE', 'EAI_AGAIN', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT', 'UND_ERR_HEADERS_TIMEOUT', 'UND_ERR_BODY_TIMEOUT']);

/** How long the provider asks to wait: the header (seconds or a date), or Google's words in the body. */
function askedWait(headers: Headers, body: string, now: number): number | undefined {
  const ms = Number(headers.get('retry-after-ms') ?? NaN);
  if (Number.isFinite(ms) && ms >= 0) return ms;
  const after = headers.get('retry-after');
  if (after) {
    const seconds = Number(after);
    if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
    const date = Date.parse(after);
    if (!Number.isNaN(date)) return Math.max(0, date - now);
  }
  const said = /"retryDelay"\s*:\s*"([\d.]+)s"/.exec(body) ?? /(?:try again|retry) in ([\d.]+) ?s/i.exec(body);
  return said ? Number(said[1]) * 1000 : undefined;
}

/** For a refused request: how long to wait before the next try, undefined when there should be none. */
export function retryAfterRefusal(status: number, headers: Headers, body: string, now = Date.now()): number | undefined {
  if (!BUSY.has(status) || (status === 429 && USED_UP.test(body))) return undefined;
  const asked = askedWait(headers, body, now);
  if (asked === undefined) return status === 429 && LASTS.test(body) ? undefined : 0;
  return asked > MAX_WAIT_MS ? undefined : asked;
}

const codeOf = (err: unknown): string | undefined => {
  const e = err as { code?: unknown; cause?: unknown } | null | undefined;
  return typeof e?.code === 'string' ? e.code : e?.cause ? codeOf(e.cause) : undefined;
};
export const isDropped = (err: unknown): boolean => DROPPED.has(codeOf(err) ?? '') || (err instanceof TypeError && /terminated/i.test(err.message));

/** How long to wait before try number `tried` + 1; undefined when this error should be shown. */
export function waitBefore(err: unknown, tried: number, random = Math.random()): number | undefined {
  if (tried >= MAX_RETRIES) return undefined;
  const asked = err instanceof ProviderError ? err.retryMs : isDropped(err) ? 0 : undefined;
  if (asked === undefined) return undefined;
  // Not everyone at the same moment.
  return Math.max(asked, (tried === 0 ? 1000 : 3000) * (0.8 + random * 0.4));
}

export const busyText = (provider: string, err: unknown): string => (err instanceof ProviderError ? `${provider} is busy, trying again` : `No connection to ${provider}, trying again`);

/** Resolves early when the user stops the reply. */
export function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) return resolve();
    const done = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener('abort', done, { once: true });
  });
}
