import http from 'node:http';
import type { AddressInfo } from 'node:net';

type Body = { messages: Record<string, unknown>[]; tools?: { name?: string; function?: { name: string } }[]; model: string; [key: string]: unknown };
export type Answer = (res: http.ServerResponse, body: Body) => void;

const head = (res: http.ServerResponse, type = 'text/event-stream') => res.writeHead(200, { 'content-type': type });
const data = (o: unknown) => `data: ${JSON.stringify(o)}\n\n`;
const delta = (d: unknown, finish: string | null = null) => data({ choices: [{ index: 0, delta: d, finish_reason: finish }] });
/** Take the connection down in the middle of an answer, as a proxy or a lost network does. */
const drop = (res: http.ServerResponse) => setTimeout(() => res.destroy(), 30);

export const say = (text: string): Answer => (res) => {
  head(res);
  res.end(delta({ content: text }) + delta({}, 'stop') + 'data: [DONE]\n\n');
};
/** One OpenAI-style answer from its pieces; `end` false: the connection breaks after them. */
export const pieces = (list: unknown[], finish = 'stop', end = true): Answer => (res) => {
  head(res);
  res.write(list.map((d) => delta(d)).join(''));
  if (!end) return drop(res);
  res.end(delta({}, finish) + 'data: [DONE]\n\n');
};
export const toolPiece = (name: string, args: string, more: object = {}, index = 0) => ({ tool_calls: [{ index, id: `c_${name}_${index}_${args.length}`, type: 'function', function: { name, arguments: args }, ...more }] });
export const refuse = (status: number, message: string, headers: Record<string, string> = {}): Answer => (res) => {
  res.writeHead(status, { 'content-type': 'application/json', ...headers });
  res.end(JSON.stringify({ error: { message } }));
};
/** Anthropic's stream from its events. */
export const events = (list: { type: string; [key: string]: unknown }[], end = true): Answer => (res) => {
  head(res);
  res.write(list.map((e) => `event: ${e.type}\n${data(e)}`).join(''));
  if (!end) return drop(res);
  res.end();
};
/** Ollama's own lines. */
export const lines = (list: unknown[], end = true): Answer => (res) => {
  head(res, 'application/x-ndjson');
  res.write(list.map((l) => `${JSON.stringify(l)}\n`).join(''));
  if (!end) return drop(res);
  res.end();
};

/**
 * A provider that answers each request with the next entry of `script`, whatever is asked, and
 * keeps what it received: for what real providers do wrong, or want back, on the wire.
 */
export async function scriptedLlm() {
  const script: Answer[] = [];
  const got: { path: string; body: Body; at: number }[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => (raw += c));
    req.on('end', () => {
      const body = JSON.parse(raw || '{}') as Body;
      got.push({ path: req.url ?? '', body, at: Date.now() });
      const next = script.shift();
      if (next) next(res, body);
      else refuse(500, 'the script has no more answers')(res, body);
    });
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, script, got, close: () => new Promise<void>((r) => (server.closeAllConnections(), server.close(() => r()))) };
}
