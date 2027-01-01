import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

/**
 * A pretend Ollama or LM Studio (the shapes of their documented APIs) that has one model and counts
 * how often it loads it: also for a message that finds it missing, or there with another context.
 */
export interface FakeRuntime {
  baseUrl: string;
  seen: { route: string; body: Record<string, unknown> }[];
  /** The context of every load, in order; `default` when nobody said one. */
  loads: (number | 'default')[];
  /** How long a load takes. */
  loadMs: number;
  loaded: number | 'default' | undefined;
  /** More of what Ollama says about the model's shape. */
  info?: Record<string, unknown>;
  /** Loading fails with this. */
  fail?: string;
  routes(): string[];
  close(): Promise<void>;
}

export async function fakeRuntime(kind: 'ollama' | 'lmstudio', model: string, sizeBytes = 800_000_000): Promise<FakeRuntime> {
  const waiting: Promise<void>[] = [];
  const r: FakeRuntime = { baseUrl: '', seen: [], loads: [], loadMs: 30, loaded: undefined, routes: () => r.seen.map((s) => s.route), close: async () => undefined };
  /** Ollama has one queue: a request that comes while the model loads waits and uses it. LM Studio starts another instance. */
  const need = async (context: number | 'default') => {
    if (kind === 'ollama') await Promise.all(waiting);
    if (r.loaded === context) return;
    r.loads.push(context);
    const load = new Promise<void>((resolve) => setTimeout(resolve, r.loadMs)).then(() => void (r.loaded = context));
    waiting.push(load);
    await load;
  };
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', async () => {
      const body = text ? JSON.parse(text) : {};
      r.seen.push({ route: req.url!, body });
      const json = (v: unknown, status = 200) => res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(v));
      const num = (r.loaded === 'default' ? 4096 : r.loaded) as number | undefined;
      const context = body.options?.num_ctx ?? body.context_length ?? 'default';
      const route = `${kind} ${req.url}`;
      switch (route) {
        case 'ollama /v1/models':
        case 'lmstudio /v1/models':
          return json({ data: [{ id: model }] });
        case 'ollama /api/tags':
          return json({ models: [{ name: model, digest: `${model}-${sizeBytes}`, size: sizeBytes }, { name: 'another:1b', digest: 'another', size: 1 }] });
        case 'ollama /api/show':
          return json({ capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'tiny', 'tiny.context_length': 131_072, ...r.info } });
        case 'ollama /api/ps':
          return json({ models: num ? [{ name: model, context_length: num }] : [] });
        case 'lmstudio /api/v1/models':
          return json({ models: [{ type: 'llm', key: model, size_bytes: sizeBytes, max_context_length: 131_072, loaded_instances: num ? [{ id: model, config: { context_length: num } }] : [] }] });
        case 'ollama /api/generate':
        case 'lmstudio /api/v1/models/load':
          if (r.fail) return json({ error: r.fail }, 500);
          await need(context);
          return json({ done: true });
        case 'ollama /api/chat':
          await need(context);
          return res.end(`${JSON.stringify({ message: { role: 'assistant', content: 'Hello from here' }, done: true, done_reason: 'stop', prompt_eval_count: 40, eval_count: 5 })}\n`);
        case 'ollama /v1/chat/completions':
        case 'lmstudio /v1/chat/completions':
          // No context in this API: LM Studio answers with the instance it has, Ollama with its default.
          if (kind === 'ollama' || r.loaded === undefined) await need('default');
          res.writeHead(200, { 'content-type': 'text/event-stream' });
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'Hello from here' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage: { prompt_tokens: 40, completion_tokens: 5 } })}\n\n`);
          return res.end('data: [DONE]\n\n');
        default:
          return json({ error: 'not found' }, 404);
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  r.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
  r.close = () => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve())));
  return r;
}
