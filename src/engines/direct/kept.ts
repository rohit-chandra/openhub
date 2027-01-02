import type { ToolCall, WireBlock, WireMessage } from './wire';

/**
 * What a model wrote for itself and wants back with the next request: its thinking, and the
 * signatures on it. DeepSeek and Kimi refuse the request after a tool call without the thinking,
 * Gemini 3 without the signature, and Claude goes on from its own thinking blocks. Each is only
 * ever sent to the model that wrote it: another model's is refused, or misleads.
 *
 * https://api-docs.deepseek.com/guides/thinking_mode
 * https://ai.google.dev/gemini-api/docs/thought-signatures
 * https://platform.claude.com/docs/en/build-with-claude/thinking
 * https://openrouter.ai/docs/use-cases/reasoning-tokens
 */
export type Thinking =
  /** `reasoning_content` of an OpenAI-style message; `thinking` in Ollama's own API. */
  | { form: 'text'; text: string }
  /** OpenRouter's `reasoning_details`, as they came. */
  | { form: 'details'; details: ReasoningDetail[] }
  /** One of Anthropic's blocks, `thinking` or `redacted_thinking`, as it came. */
  | { form: 'block'; block: Record<string, unknown> };

export interface ReasoningDetail {
  type?: string;
  text?: string;
  summary?: string;
  index?: number;
  [key: string]: unknown;
}

/** Who wrote it: an address and a model. */
export const writer = (baseUrl: string, model: string): string => `${baseUrl.replace(/\/+$/, '')} ${model}`;

export const isOpenRouter = (baseUrl: string): boolean => /^https?:\/\/(?:[\w-]+\.)*openrouter\.ai(?:[:/]|$)/i.test(baseUrl);

/** The pieces of a stream put together: text that goes on is joined, everything else stays as it is. */
export function joinDetails(list: ReasoningDetail[], next: readonly ReasoningDetail[]): void {
  for (const d of next) {
    const last = list.at(-1);
    const goesOn = last && last.type === d.type && last.index === d.index && (d.type === 'reasoning.text' || d.type === 'reasoning.summary');
    if (!goesOn) {
      list.push({ ...d });
      continue;
    }
    const { text, summary, ...rest } = d;
    Object.assign(last, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== undefined && v !== null)));
    if (text) last.text = (last.text ?? '') + text;
    if (summary) last.summary = (last.summary ?? '') + summary;
  }
}

export const thinkingOf = (m: WireMessage, by: string): Thinking[] => m.blocks.flatMap((b) => (b.type === 'thinking' && b.by === by ? [b.thinking] : []));

/** A signature on a tool call, for the model that put it there. */
export const extraOf = (b: Extract<WireBlock, { type: 'tool_call' }>, by: string): unknown => (b.extra !== undefined && b.by === by ? b.extra : undefined);

/** What to fill in for a message the model did not write, or that is older than this file: `thinking` or `signature`. */
/** `none`: the model refuses its thinking when it is sent back. */
export type Fill = 'thinking' | 'signature' | 'none';
/** Google's own value for a call that another model made. */
const NO_SIGNATURE = { google: { thought_signature: 'skip_thought_signature_validator' } };

const fills = new Map<string, Set<Fill>>();
export const fillsFor = (by: string): ReadonlySet<Fill> => fills.get(by) ?? new Set();

/** A refusal because something the model wants back is missing: what to fill in from now on. Each once per window. */
export function learnFill(by: string, error: string): boolean {
  const wanted = /must be|missing|passed back|required/i.test(error) && !/must (?:not|be removed)/i.test(error);
  const what: Fill | undefined = /thought_?signature/i.test(error) ? 'signature' : /reasoning_(?:content|details)/i.test(error) ? (wanted ? 'thinking' : 'none') : undefined;
  if (!what) return false;
  const known = fills.get(by) ?? new Set<Fill>();
  if (known.has(what)) return false;
  fills.set(by, known.add(what));
  return true;
}

/** Forget what was learned (the tests). */
export const forgetFills = (): void => fills.clear();

export const signed = (extra: unknown, by: string): Record<string, unknown> => (extra !== undefined ? { extra_content: extra } : fillsFor(by).has('signature') ? { extra_content: NO_SIGNATURE } : {});

/** The blocks of a reply for the transcript, in the order they belong in. */
export function replyBlocks(by: string, r: { text: string; toolCalls: ToolCall[]; thinking?: Thinking[]; blocks?: WireBlock[] }): WireBlock[] {
  if (r.blocks) return r.blocks;
  return [
    ...(r.thinking ?? []).map((thinking): WireBlock => ({ type: 'thinking', by, thinking })),
    ...(r.text ? [{ type: 'text' as const, text: r.text }] : []),
    ...r.toolCalls.map((c): WireBlock => ({ type: 'tool_call', id: c.id, name: c.name, args: c.args, ...(c.extra !== undefined ? { extra: c.extra, by } : {}) })),
  ];
}
