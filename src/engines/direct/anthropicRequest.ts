/**
 * What an Anthropic request carries besides the conversation: the marks for the prompt cache and
 * the most tokens the reply may have. Both are the model's or the endpoint's business, so a
 * request that is refused for one of them is mended (`repair`) and the refusal is remembered.
 */

import { isContextOverflow } from './context';

type Body = Record<string, unknown>;
interface Block {
  type?: string;
  cache_control?: unknown;
}

/** Anthropic's own API, where the prompt cache is known to work. */
export function isAnthropicHost(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'anthropic.com' || host.endsWith('.anthropic.com');
  } catch {
    return false;
  }
}

/* ------------------------------------------------------------------ prompt cache */

const MARK = { type: 'ephemeral' };

/**
 * Mark what the next request will send again. The API takes at most four marks: the tools, the
 * system prompt, the end of the conversation, and the end of the user's turn before it, where
 * the last request wrote its cache (a reply with many blocks in between would hide it otherwise).
 */
export function markForCache(body: Body): void {
  const tools = body.tools as Block[] | undefined;
  if (tools?.length) tools[tools.length - 1].cache_control = MARK;
  if (typeof body.system === 'string' && body.system) body.system = [{ type: 'text', text: body.system, cache_control: MARK }];
  const users = (body.messages as { role: string; content: Block[] }[]).filter((m) => m.role === 'user');
  for (const m of users.slice(-2)) m.content[m.content.length - 1].cache_control = MARK;
}

function unmark(body: Body): boolean {
  let had = false;
  const clean = (b: Block) => {
    if (b.cache_control) had = true;
    delete b.cache_control;
  };
  (body.tools as Block[] | undefined)?.forEach(clean);
  for (const m of body.messages as { content: Block[] }[]) m.content.forEach(clean);
  if (Array.isArray(body.system)) {
    had = true;
    body.system = (body.system as { text: string }[]).map((b) => b.text).join('\n\n');
  }
  return had;
}

/** `address model` pairs that refused the marks, in this window. */
const noCache = new Set<string>();
const keyOf = (baseUrl: string, model: string) => `${baseUrl} ${model}`;

/** Refused with the marks and taken without them: do not send them again in this window. */
export function noteCacheRefused(baseUrl: string, model: string): void {
  noCache.add(keyOf(baseUrl, model));
}

export function refusesCache(baseUrl: string, model: string): boolean {
  return noCache.has(keyOf(baseUrl, model));
}

/* ---------------------------------------------------------------------- thinking */

/** Take the thinking blocks out of the conversation; whether there were any. */
function dropThinking(body: Body): boolean {
  let had = false;
  for (const m of body.messages as { role: string; content: Block[] }[]) {
    const rest = m.content.filter((b) => b.type !== 'thinking' && b.type !== 'redacted_thinking');
    if (rest.length === m.content.length) continue;
    had = true;
    m.content = rest;
  }
  if (had) body.messages = (body.messages as { content: Block[] }[]).filter((m) => m.content.length > 0);
  return had;
}

/** Models (`writer`) that refused their thinking, in this window. */
const noThinking = new Set<string>();
export const noteThinkingRefused = (by: string): void => void noThinking.add(by);
export const refusesThinking = (by: string): boolean => noThinking.has(by);

/* -------------------------------------------------------------------- max_tokens */

/** What every request asked for before, and still does where nothing is known about the model. */
const DEFAULT_MAX = 8192;
/** Room for a long answer, and for the thinking that counts toward it. */
const WANTED = 32_000;
const WANTED_DEEP = 64_000;

/** Limits the API itself named when it refused more, in this window. */
const learned = new Map<string, number>();

/**
 * The most tokens Anthropic's models write in one reply, by the model's id (Anthropic's model
 * overview, 21 Dec 2026, and for the retired Claude 3 models their documentation at the time).
 * Undefined for an id that names no known model.
 */
export function modelOutputLimit(model: string): number | undefined {
  const id = model.toLowerCase();
  if (/claude-3-(opus|sonnet|haiku)/.test(id)) return 4096;
  if (/claude-3-5-/.test(id)) return 8192;
  if (/claude-3-7-/.test(id)) return 64_000;
  // claude-opus-4-20250514, claude-opus-4-1, claude-sonnet-4-5-…: a date is not a minor version.
  const m = /claude-(opus|sonnet|haiku|fable|mythos)-(\d{1,2})(?:-(\d{1,2}))?(?!\d)/.exec(id);
  if (!m) return undefined;
  const major = Number(m[2]);
  const minor = Number(m[3] ?? 0);
  if (major > 4 || (major === 4 && minor >= 6)) return 128_000;
  if (major < 4) return undefined;
  return m[1] === 'opus' && minor < 5 ? 32_000 : 64_000;
}

/** `max_tokens` for a request: enough that a long answer is not cut, never more than the model takes. */
export function maxOutputTokens(baseUrl: string, model: string, effort: string | undefined): number {
  // Thinking counts toward max_tokens, so the higher levels need room for it as well as the reply.
  const wanted = effort === 'xhigh' || effort === 'max' ? WANTED_DEEP : WANTED;
  const limit = learned.get(keyOf(baseUrl, model)) ?? modelOutputLimit(model);
  if (limit !== undefined) return Math.min(wanted, limit);
  return effort === 'high' || wanted === WANTED_DEEP ? wanted : DEFAULT_MAX;
}

/* ------------------------------------------------------------------------ repair */

/**
 * Change a refused request so that it can be sent again, and say what was changed; undefined when
 * the refusal is about something else. `error`: the body of the answer.
 */
export function repair(body: Body, error: string, baseUrl: string): 'cache' | 'max' | 'room' | 'thinking' | undefined {
  const key = keyOf(baseUrl, String(body.model));
  const max = Number(body.max_tokens);
  // "max_tokens: 64000 > 32000, which is the maximum allowed number of output tokens for …"
  const over = /max_tokens:?\s*(\d+)\s*>\s*(\d+)/i.exec(error);
  if (over && Number(over[2]) > 0 && Number(over[2]) < max) {
    learned.set(key, Number(over[2]));
    body.max_tokens = Number(over[2]);
    return 'max';
  }
  // "input length and `max_tokens` exceed context limit: 188240 + 21333 > 200000": the conversation
  // fits, the room kept for the answer does not. Less room comes before leaving messages out.
  const room = /exceed context limit:\s*(\d+)\s*\+\s*(\d+)\s*>\s*(\d+)/i.exec(error);
  if (room) {
    const left = Number(room[3]) - Number(room[1]);
    if (left < Math.min(DEFAULT_MAX, max) || left >= max) return undefined;
    body.max_tokens = left;
    return 'room';
  }
  // Refused in other words (a gateway, another vendor's model): what every request asked for before.
  if (/max_tokens/i.test(error) && max > DEFAULT_MAX) {
    learned.set(key, DEFAULT_MAX);
    body.max_tokens = DEFAULT_MAX;
    return 'max';
  }
  // A server that does not want Claude's thinking blocks back, or a signature it does not take any more.
  if (/thinking|signature/i.test(error) && dropThinking(body)) return 'thinking';
  if (/cache_control|cache control|prompt.?caching/i.test(error) || (Array.isArray(body.system) && /\bsystem\b/i.test(error) && /string/i.test(error))) {
    return unmark(body) ? 'cache' : undefined;
  }
  // A gateway or another vendor's server may refuse the marks in words of its own.
  if (!isAnthropicHost(baseUrl) && !isContextOverflow(error) && unmark(body)) return 'cache';
  return undefined;
}
