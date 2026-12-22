import { promptTokens } from './pricing';
import type { ChatMessage, EngineId, ModelRef } from './types';

/**
 * Prompt caching: a provider keeps what a conversation repeats with every step, and charges a
 * fraction for reading it again. Every engine uses it by default. This is about the cases where
 * the user, or something on their computer, switched it off.
 *
 * This file must stay free of `vscode` and Node imports.
 */

/** Claude Code's switches: one for every model, and one per model family. */
export const CLAUDE_CACHE_VAR = 'DISABLE_PROMPT_CACHING';
const FAMILIES = ['opus', 'sonnet', 'haiku', 'fable', 'mythos'];
export const CLAUDE_CACHE_VARS = [CLAUDE_CACHE_VAR, ...FAMILIES.map((f) => `${CLAUDE_CACHE_VAR}_${f.toUpperCase()}`)];

/** Whether Claude Code reads a variable's value as "yes". */
export const isOn = (value: unknown): boolean => /^(1|true|yes|on)$/i.test(String(value ?? '').trim());

/** The switches, of those that are on, that count for a model: `claude-opus-5-6` or its alias `opus`. */
export function claudeSwitchesFor(on: readonly string[], model: string | undefined): string[] {
  const family = FAMILIES.find((f) => (model ?? '').toLowerCase().includes(f));
  return on.filter((name) => name === CLAUDE_CACHE_VAR || (family && name === `${CLAUDE_CACHE_VAR}_${family.toUpperCase()}`));
}

/** What an engine says when caching is off for a model. */
export interface CacheOff {
  /** What switched it off: a variable, or a setting. */
  names: string[];
  /** Where it is set, in words that go after "is set": "in ~/.claude/settings.json". */
  where: string;
  /** What "Turn caching on" adds to `opencodeHub.promptCaching.keepOn`: this engine, or one provider of it. */
  keepOn: string;
  /** The provider still caches by itself, only less well (OpenAI without a cache key). */
  partly?: boolean;
}

/** `opencodeHub.promptCaching.keepOn`: where caching stays on whatever switches it off. `direct/gateway`, `opencode/openai`, `claude-code`. */
export const KEEP_ON_KEY = 'promptCaching.keepOn';
export const keepOnEntry = (engine: EngineId, provider?: string): string => (provider ? `${engine}/${provider}` : engine);
export const keepsOn = (list: unknown, entry: string): boolean => Array.isArray(list) && list.includes(entry);

/** The providers of opencode in the list. */
export const keptOpencodeProviders = (list: unknown): string[] =>
  (Array.isArray(list) ? list : []).filter((x): x is string => typeof x === 'string' && x.startsWith('opencode/')).map((x) => x.slice('opencode/'.length)).filter(Boolean);

/**
 * AI SDK packages with which opencode sends a cache key by itself, so that `setCacheKey: false`
 * takes something away. With the others (Anthropic's marks, for one) that option changes nothing.
 */
const KEYED = /@ai-sdk\/(openai|azure|xai|mistral|deepinfra|cerebras)$|venice-ai-sdk-provider$/;
export const sendsCacheKey = (pkg: string | undefined, providerId: string): boolean => (pkg ? KEYED.test(pkg) : /^(openai|azure|xai|mistral|deepinfra|cerebras|venice)$/.test(providerId));

/** The card in the chat. */
export interface CacheOffCard extends Omit<CacheOff, 'keepOn'> {
  /** Absent when nothing OpenHub can overrule is behind it (`seen`). */
  keepOn?: string;
  /** No switch was found: this many long replies in a row read nothing from the cache. `names` is empty. */
  seen?: number;
  engine: EngineId;
  /** Display name of the model in use. */
  model: string;
  /** USD per million tokens: a normal input token, and one read from the cache. */
  price?: { input: number; cacheRead: number };
  /** The replies use a plan's limits, not money per token. */
  plan: boolean;
}

/** Tells one reason from another, so "Keep it off" is remembered for this one only. */
export const cacheOffKey = (c: Pick<CacheOffCard, 'engine' | 'names' | 'where'>): string => `${c.engine}|${c.where}|${[...c.names].sort().join(',')}`;

const dollars = (n: number) => `$${n < 0.1 ? String(Number(n.toFixed(4))) : n.toFixed(2)}`;

/** Why it matters, in one or two sentences, for the model in use. */
export function cacheOffCost(c: Pick<CacheOffCard, 'model' | 'price' | 'plan' | 'partly'>): string {
  if (c.partly) return 'The provider can still cache by itself, but it finds your conversation there less often, so long chats can cost more and start later.';
  if (c.plan) return "Every step sends the whole conversation again at full weight, so your plan's limits run out much faster.";
  const every = 'Every step pays full price for the whole conversation again.';
  if (!c.price || !(c.price.cacheRead > 0) || c.price.cacheRead >= c.price.input) return every;
  return `${every} On ${c.model} that is ${dollars(c.price.input)} per million tokens instead of ${dollars(c.price.cacheRead)}.`;
}

/** Replies in a row that must have missed the cache, and how long each prompt must be, before the chat says so. */
export const SEEN_REPLIES = 3;
const LONG_PROMPT = 20_000;
/** Providers keep a cache at least five minutes after its last use; a later reply may miss it for good reason. */
const KEPT_MS = 5 * 60_000;

/**
 * Whether caching looks off in what was billed, for engines and gateways that have no switch to
 * read: the last replies of a conversation had long prompts, came right after each other on the
 * same model, and not one token was read from the cache or written to it. The caller checks that
 * the model has a price for cached input, so that a provider without a cache is never reported.
 * Counts that were only estimated say nothing about the cache.
 */
export function cacheLooksOff(messages: readonly ChatMessage[], model: ModelRef & { resolvedId?: string }): boolean {
  const last = messages.filter((m) => m.role === 'assistant' && !m.shell).slice(-SEEN_REPLIES);
  if (last.length < SEEN_REPLIES) return false;
  // An engine may name the model behind an entry such as "Default" in its replies.
  const ran = last[0].model?.modelId;
  if (ran !== model.modelId && ran !== model.resolvedId && model.modelId !== 'default') return false;
  return last.every((m, i) => {
    const u = m.usage;
    if (!u || u.estimated || m.error || !m.completedAt || m.model?.providerId !== model.providerId || m.model.modelId !== ran) return false;
    if (u.cacheRead || u.cacheWrite || promptTokens(u) < LONG_PROMPT) return false;
    return i === 0 || m.createdAt - last[i - 1].completedAt! < KEPT_MS;
  });
}

/** Notices about the setup that the chat shows until the user answers them. */
export interface AdviceView {
  cacheOff: CacheOffCard | undefined;
  /** "Remind me tomorrow" on the card about a sign-in that ends soon: hidden until then (epoch ms). */
  signInSnoozedUntil: number | undefined;
}
export type AdviceAction = 'cacheOn' | 'cacheKeep' | 'cacheDismiss' | 'signInLater';

const DAY = 86_400_000;
/** How long before the end of a sign-in the chat says so. */
export const SIGN_IN_NOTICE_MS = 3 * DAY;

/** Whether to say that a sign-in ends soon. Once it has ended the usual sign-in card takes over. */
export function signInEndsSoon(expiresAt: number | undefined, snoozedUntil: number | undefined, now: number): boolean {
  if (!expiresAt || expiresAt <= now || expiresAt - now > SIGN_IN_NOTICE_MS) return false;
  return !snoozedUntil || snoozedUntil <= now;
}

/** "in 2 days", "tomorrow", "in 5 hours", "in 20 minutes". Days are counted on the calendar. */
export function endsIn(expiresAt: number, now: number): string {
  const midnight = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((midnight(expiresAt) - midnight(now)) / DAY);
  if (days > 1) return `in ${days} days`;
  if (days === 1) return 'tomorrow';
  const minutes = Math.max(1, Math.round((expiresAt - now) / 60_000));
  if (minutes < 60) return `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`;
  const hours = Math.round(minutes / 60);
  return `in ${hours} ${hours === 1 ? 'hour' : 'hours'}`;
}
