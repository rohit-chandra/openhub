import type { WireMessage } from './wire';

/**
 * Keeping a long Direct BYOK conversation inside the model's context window.
 *
 * The extension does not know every model's window, so by default it sends the whole
 * conversation and reacts when the provider says it no longer fits: room is made
 * (`longChat.ts`) and the request is sent again. `opencodeHub.direct.maxContextTokens` sets a
 * budget up front instead, which is useful for local servers that cut the prompt silently.
 */

/** Rough size of a transcript in tokens: about four characters per token, images counted flat. */
export function estimateTokens(messages: WireMessage[]): number {
  let chars = 0;
  let images = 0;
  for (const m of messages) {
    chars += 16; // role and message framing
    for (const b of m.blocks) {
      if (b.type === 'text') chars += b.text.length;
      else if (b.type === 'image') images++;
      else if (b.type === 'document') chars += b.text.length;
      else if (b.type === 'thinking') chars += JSON.stringify(b.thinking).length;
      else if (b.type === 'tool_call') chars += b.name.length + b.args.length + 24;
      else chars += b.name.length + b.text.length + 24;
    }
  }
  return Math.ceil(chars / 4) + images * 1000;
}

/** Whether a provider's error says the request was larger than the model's context window. */
export function isContextOverflow(err: unknown): boolean {
  const text = err instanceof Error ? err.message : String(err ?? '');
  return (
    /context[ _-]?(length|window|size|limit)|maximum context|context overflow|context_length_exceeded/i.test(text) ||
    /prompt is too long|too many (input )?tokens|input is too long|reduce the length|request too large|too large for model/i.test(text) ||
    /(token count|tokens?|input length).{0,80}exceeds?/i.test(text) ||
    // Copilot: "Message exceeds token limit.", `model_max_prompt_tokens_exceeded`.
    /exceeds? (?:the )?(?:model'?s? )?token limit|max_prompt_tokens/i.test(text) ||
    /\(413\)/.test(text)
  );
}

/**
 * Indexes where a turn starts: a user message with something the user said. One with tool results
 * belongs to the turn before it, also when a message sent meanwhile or a picture is with them, and
 * must never be separated from the tool calls it answers.
 */
export function turnStarts(messages: WireMessage[]): number[] {
  const out: number[] = [];
  messages.forEach((m, i) => {
    if (m.role === 'user' && !m.blocks.some((b) => b.type === 'tool_result') && m.blocks.some((b) => b.type === 'text' || b.type === 'image' || b.type === 'document')) out.push(i);
  });
  return out;
}

/**
 * First index to send so that the rest fits in `budget` tokens, never earlier than `from`
 * and never later than the start of the newest turn (which is always sent whole).
 */
export function startForBudget(messages: WireMessage[], budget: number, from = 0): number {
  const starts = turnStarts(messages).filter((i) => i >= from);
  if (starts.length === 0) return from;
  for (const i of starts) if (estimateTokens(messages.slice(i)) <= budget) return i;
  return starts[starts.length - 1];
}

const NO_RESULT = 'This call has no result: the reply was stopped before it ended.';

/**
 * The transcript as every provider takes it, whatever a stopped or cut reply left in it: each tool
 * call has a result and each result its call, and no answer is empty (a model that was cut off
 * while it was still thinking). Also for conversations saved before this existed.
 */
export function mended(messages: WireMessage[]): WireMessage[] {
  const out: WireMessage[] = [];
  let open = new Map<string, string>();
  const close = (m?: WireMessage) => {
    const answered = new Set(m?.blocks.flatMap((b) => (b.type === 'tool_result' ? [b.id] : [])));
    const missing = [...open].flatMap(([id, name]) => (answered.has(id) ? [] : [{ type: 'tool_result' as const, id, name, text: NO_RESULT, isError: true }]));
    const known = open;
    open = new Map();
    if (!m) {
      if (missing.length) out.push({ role: 'user', blocks: missing });
      return;
    }
    const blocks = m.blocks.filter((b) => b.type !== 'tool_result' || known.has(b.id));
    if (!missing.length && blocks.length === m.blocks.length) out.push(m);
    else if (missing.length || blocks.length) out.push({ ...m, blocks: [...missing, ...blocks] });
  };
  for (const m of messages) {
    if (m.role === 'user') {
      close(m);
      continue;
    }
    if (!m.blocks.some((b) => b.type === 'tool_call' || (b.type === 'text' && b.text.trim()))) continue;
    if (open.size) close();
    out.push(m);
    open = new Map(m.blocks.flatMap((b) => (b.type === 'tool_call' ? [[b.id, b.name] as const] : [])));
  }
  if (open.size) close();
  return out;
}
