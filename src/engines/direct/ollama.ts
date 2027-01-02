import { nativeBase } from '../../core/localRuntimes';
import { thinkingOf, writer } from './kept';
import { ProviderError, isDropped, retryAfterRefusal } from './retry';
import type { ChatRequest, StreamHandlers, StreamResult, ToolCall, WireMessage } from './wire';

/**
 * Ollama's own chat API, used when the user chose a context length for a model: the
 * OpenAI-compatible one has no way to say it (https://docs.ollama.com/api/openai-compatibility).
 */
export function toOllamaMessages(system: string | undefined, messages: WireMessage[], by = ''): unknown[] {
  const out: unknown[] = [];
  if (system) out.push({ role: 'system', content: system });
  for (const m of messages) {
    const text = m.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : b.type === 'document' ? [`<attachment name="${b.name}">\n${b.text}\n</attachment>`] : []));
    if (m.role === 'assistant') {
      const calls = m.blocks.flatMap((b) => (b.type === 'tool_call' ? [{ function: { name: b.name, arguments: parse(b.args) } }] : []));
      const thinking = calls.length ? thinkingOf(m, by).flatMap((t) => (t.form === 'text' ? [t.text] : [])).join('') : '';
      out.push({ role: 'assistant', content: text.join(''), ...(thinking ? { thinking } : {}), ...(calls.length ? { tool_calls: calls } : {}) });
      continue;
    }
    for (const b of m.blocks) if (b.type === 'tool_result') out.push({ role: 'tool', tool_name: b.name, content: b.text });
    const images = m.blocks.flatMap((b) => (b.type === 'image' ? [b.data] : []));
    if (text.length || images.length) out.push({ role: 'user', content: text.join('\n\n'), ...(images.length ? { images } : {}) });
  }
  return out;
}

function parse(args: string): Record<string, unknown> {
  try {
    const v: unknown = JSON.parse(args || '{}');
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

interface Chunk {
  error?: string;
  message?: { content?: string; thinking?: string; tool_calls?: { function?: { name?: string; arguments?: unknown } }[] };
  done?: boolean;
  done_reason?: string;
  prompt_eval_count?: number;
  eval_count?: number;
}

export async function streamOllama(req: ChatRequest & { context: number }, handlers: StreamHandlers): Promise<StreamResult> {
  const body = {
    model: req.model,
    messages: toOllamaMessages(req.system, req.messages, writer(req.baseUrl, req.model)),
    stream: true,
    options: { num_ctx: req.context, ...(req.maxTokens ? { num_predict: req.maxTokens } : {}) },
    ...(req.effort ? { think: req.effort } : {}),
    ...(req.tools?.length ? { tools: req.tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.inputSchema } })) } : {}),
  };
  const headers: Record<string, string> = { 'content-type': 'application/json', ...req.headers };
  if (req.apiKey) headers.authorization = `Bearer ${req.apiKey}`;
  const res = await fetch(`${nativeBase(req.baseUrl)}/api/chat`, { method: 'POST', headers, body: JSON.stringify(body), signal: req.signal });
  if (!res.ok || !res.body) {
    const text = await res.text().catch(() => '');
    const said = parse(text).error;
    throw new ProviderError(`Chat request failed (${res.status}): ${typeof said === 'string' ? said : text.slice(0, 600) || res.statusText}.`, res.status, retryAfterRefusal(res.status, res.headers, text));
  }
  const result: StreamResult = { text: '', toolCalls: [], usage: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 } };
  let ended = false;
  let thought = '';
  const onLine = (line: string) => {
    if (!line.trim()) return;
    let c: Chunk;
    try {
      c = JSON.parse(line) as Chunk;
    } catch {
      return;
    }
    if (c.error) throw new Error(c.error);
    if (c.message?.thinking) {
      thought += c.message.thinking;
      handlers.onReasoning(c.message.thinking);
    }
    if (c.message?.content) {
      result.text += c.message.content;
      handlers.onText(c.message.content);
    }
    for (const t of c.message?.tool_calls ?? []) {
      const a = t.function?.arguments;
      const call: ToolCall = { id: `call_${Date.now().toString(36)}_${result.toolCalls.length}`, name: t.function?.name ?? '', args: typeof a === 'string' ? a : JSON.stringify(a ?? {}) };
      if (call.name) result.toolCalls.push(call);
    }
    if (c.done) {
      ended = true;
      result.stopReason = c.done_reason;
      result.usage.input = c.prompt_eval_count ?? 0;
      result.usage.output = c.eval_count ?? 0;
    }
  };
  const decoder = new TextDecoder();
  let buffer = '';
  try {
    for await (const chunk of res.body as unknown as AsyncIterable<Uint8Array>) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let i = buffer.indexOf('\n'); i >= 0; i = buffer.indexOf('\n')) {
        onLine(buffer.slice(0, i));
        buffer = buffer.slice(i + 1);
      }
    }
  } catch (err) {
    if (req.signal?.aborted || !isDropped(err)) throw err;
  }
  onLine(buffer + decoder.decode());
  if (!ended) result.cut = true;
  if (thought) result.thinking = [{ form: 'text', text: thought }];
  return result;
}
