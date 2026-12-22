/**
 * Prompt caching through OpenRouter. Most of its providers cache by themselves; Claude and
 * Alibaba's Qwen models only do when the request says what to keep
 * (https://openrouter.ai/docs/guides/best-practices/prompt-caching, read 21 Dec 2026).
 */
type Body = Record<string, unknown>;
interface Message {
  role: string;
  content: unknown;
}
const MARK = { type: 'ephemeral' };

function isOpenRouter(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'openrouter.ai' || host.endsWith('.openrouter.ai');
  } catch {
    return false;
  }
}

/** How a model's cache is asked for; undefined for a model that needs nothing. */
export function openRouterCacheKind(baseUrl: string, model: string): 'claude' | 'blocks' | undefined {
  if (!isOpenRouter(baseUrl)) return undefined;
  const id = model.toLowerCase().replace(/^~/, '').replace(/:.*$/, '');
  if (id.startsWith('anthropic/')) return 'claude';
  // The models OpenRouter lists. Dated snapshots (`qwen3.5-plus-02-15`) do not take marks.
  return /^(qwen\/(qwen3-max|qwen-plus|qwen3\.6-plus|qwen3-coder-plus|qwen3-coder-flash)|deepseek\/deepseek-v3\.2)$/.test(id) ? 'blocks' : undefined;
}

function markMessage(m: Message | undefined): void {
  if (!m) return;
  if (typeof m.content === 'string' && m.content) m.content = [{ type: 'text', text: m.content, cache_control: MARK }];
  else if (Array.isArray(m.content)) {
    const text = [...(m.content as { type?: string; cache_control?: unknown }[])].reverse().find((b) => b.type === 'text');
    if (text) text.cache_control = MARK;
  }
}

/** Mark what the next request sends again. Returns how to take the marks off, for a request that is refused with them. */
export function markOpenRouter(body: Body, kind: 'claude' | 'blocks'): () => void {
  const before = JSON.stringify(body.messages);
  const messages = body.messages as Message[];
  markMessage(messages.find((m) => m.role === 'system'));
  // For Claude one field at the top follows the end of the conversation, tool results included.
  if (kind === 'claude') body.cache_control = MARK;
  else for (const m of messages.filter((x) => x.role === 'user').slice(-2)) markMessage(m);
  return () => {
    body.messages = JSON.parse(before);
    delete body.cache_control;
  };
}
