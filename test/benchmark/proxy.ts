import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { LESSON_SYSTEM } from '../../src/shared/lessons';

/** One request of OpenHub to the model, as it was sent. */
export interface Call {
  /** OpenHub's own question whether a correction holds for later, or a message of the chat. */
  kind: 'learn' | 'chat';
  status: number;
  input: number;
  output: number;
  ms: number;
  error?: string;
}

/**
 * Between OpenHub and the model: passes everything on unchanged, counts tokens as the model's server
 * reports them, and says when nothing is under way. The key is added here, so it is in no settings
 * file, no log and no result.
 */
export async function countingProxy(upstream: string, key: string | undefined): Promise<{ url: string; calls: Call[]; quiet(ms: number): Promise<void>; close(): Promise<void> }> {
  const calls: Call[] = [];
  let open = 0;
  let last = Date.now();
  const base = upstream.replace(/\/+$/, '');
  const server = http.createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (d: Buffer) => parts.push(d));
    req.on('end', async () => {
      const body = Buffer.concat(parts).toString('utf8');
      const counts = req.method === 'POST';
      const at = Date.now();
      open++;
      let status = 0;
      let answer = '';
      let error: string | undefined;
      try {
        const r = await fetch(base + req.url!.replace(/^\/v1/, ''), { method: req.method, headers: { 'content-type': 'application/json', ...(key ? { authorization: `Bearer ${key}` } : {}) }, ...(counts ? { body } : {}) });
        status = r.status;
        res.writeHead(status, { 'content-type': r.headers.get('content-type') ?? 'application/json' });
        const decoder = new TextDecoder();
        if (r.body) for await (const chunk of r.body as unknown as AsyncIterable<Uint8Array>) {
          answer += decoder.decode(chunk, { stream: true });
          res.write(chunk);
        }
        if (status >= 400) error = answer.slice(0, 300);
      } catch (err) {
        error = err instanceof Error ? `${err.message} ${String((err as { cause?: unknown }).cause ?? '')}`.trim() : String(err);
        if (!res.headersSent) res.writeHead(502, { 'content-type': 'application/json' });
        res.write(JSON.stringify({ error: { message: error } }));
      }
      res.end();
      last = Date.now();
      open--;
      // The last count is the one for the whole answer.
      const count = (name: string) => Number([...answer.matchAll(new RegExp(`"${name}"\\s*:\\s*(\\d+)`, 'g'))].pop()?.[1] ?? 0);
      if (counts) calls.push({ kind: body.includes(LESSON_SYSTEM) ? 'learn' : 'chat', status, input: count('prompt_tokens'), output: count('completion_tokens'), ms: last - at, ...(error ? { error } : {}) });
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`,
    calls,
    async quiet(ms) {
      const from = Date.now();
      while (open > 0 || Date.now() - Math.max(last, from) < ms) await new Promise((r) => setTimeout(r, 25));
    },
    close: () => new Promise((r) => {
      server.closeAllConnections();
      server.close(() => r());
    }),
  };
}
