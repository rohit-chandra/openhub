import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { runMemoryBenchmark } from '../benchmark/memory';
import type { Options } from '../benchmark/memory';
import { SAMPLES, SOLVED } from '../benchmark/samples';
import { ONE_OFF, RULES, UNRELATED } from '../benchmark/tasks';
import { LESSON_SYSTEM } from '../../src/shared/lessons';

/**
 * The benchmark itself, on models whose result is known: one that does what it is told and one that
 * never does. Everything between is OpenHub's own chat and memory.
 */
let close: (() => void) | undefined;
afterEach(() => close?.());

async function model(kind: 'obeys' | 'ignores' | 'broken'): Promise<{ url: string; seen: string[]; keys: (string | undefined)[] }> {
  const seen: string[] = [];
  const keys: (string | undefined)[] = [];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      if (kind === 'broken') return res.writeHead(500, { 'content-type': 'application/json' }).end('{"error":{"message":"out of memory"}}');
      const body = JSON.parse(raw) as { stream?: boolean; messages: { role: string; content: string | { text?: string }[] }[] };
      const say = body.messages.map((m) => (typeof m.content === 'string' ? m.content : m.content.map((c) => c.text ?? '').join('\n')));
      const all = say.join('\n');
      const last = say[say.length - 1];
      seen.push(all);
      keys.push(req.headers.authorization);
      let text = 'Fine.';
      if (all.includes(LESSON_SYSTEM)) {
        const t = RULES.find((x) => last.includes(x.correction));
        text = JSON.stringify({ lesson: t?.rule ?? '', when: '', always: true, never: '', replaces: 0 });
      } else {
        const t = RULES.find((x) => last.includes(x.later));
        if (t) text = SAMPLES[t.id][kind === 'obeys' && last.includes(t.rule) ? 0 : 1][0];
        const u = UNRELATED.find((x) => last.includes(x.ask));
        if (u) text = SOLVED[u.id][0];
      }
      const usage = { prompt_tokens: Math.ceil(all.length / 4), completion_tokens: Math.ceil(text.length / 4) };
      if (!body.stream) return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: text }, finish_reason: 'stop' }], usage }));
      res.writeHead(200, { 'content-type': 'text/event-stream' });
      res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`);
      res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }], usage })}\n\n`);
      res.end('data: [DONE]\n\n');
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  close = () => (server.closeAllConnections(), void server.close());
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`, seen, keys };
}
const options = (url: string, more: Partial<Options> = {}): Options => ({ baseUrl: url, model: 'known', rounds: 1, parts: ['rule', 'one-off', 'unrelated'], quietMs: 150, ...more });
const share = (l: { good: boolean }[]) => l.filter((r) => r.good).length / l.length;

it('finds the whole difference for a model that does what it is told', async () => {
  const m = await model('obeys');
  const all = await runMemoryBenchmark(options(m.url, { key: 'the-key' }));
  const of = (part: string, arm: string) => all.filter((r) => r.part === part && r.arm === arm);
  expect(all).toHaveLength(RULES.length * 3 + ONE_OFF.length + UNRELATED.length * 2);
  expect(all.filter((r) => r.error)).toEqual([]);
  expect(share(of('rule', 'off'))).toBe(0);
  expect(share(of('rule', 'told'))).toBe(1);
  // Each correction gets as far as the later chat, unless OpenHub did not even ask about it.
  for (const r of of('rule', 'on')) {
    expect([r.id, r.good, r.sent], JSON.stringify(r)).toEqual([r.id, !!r.learnedRight, !!r.learnedRight]);
    expect(r.input).toBeGreaterThan(0);
  }
  expect(of('rule', 'on').filter((r) => !r.learnTokens).map((r) => r.id), 'corrections OpenHub did not ask about').toEqual([]);
  expect(share(of('one-off', 'on'))).toBe(1);
  expect(share(of('unrelated', 'off'))).toBe(1);
  expect(share(of('unrelated', 'on'))).toBe(1);
  // Without a memory nothing of it is ever in a request, and the key is only on the way to the model.
  expect(m.seen.filter((s) => s.includes('memory in OpenHub')).length).toBeGreaterThan(0);
  expect(m.keys.every((k) => k === 'Bearer the-key')).toBe(true);
  expect(JSON.stringify(all)).not.toContain('the-key');
  // Ollama cuts off what is longer than its context, 4,096 tokens by default, without a word.
  expect(Math.max(...m.seen.map((s) => s.length)) / 3).toBeLessThan(3500);
}, 300_000);

it('finds no difference for a model that never does what it is told', async () => {
  const m = await model('ignores');
  const all = await runMemoryBenchmark(options(m.url, { parts: ['rule'], only: /^(timeout|date-text|translations)$/ }));
  expect(all).toHaveLength(9);
  expect(all.filter((r) => r.good)).toEqual([]);
  expect(all.filter((r) => r.arm === 'on').every((r) => r.learnedRight && r.sent)).toBe(true);
}, 120_000);

it('stops when the model keeps failing, instead of counting bad answers', async () => {
  const m = await model('broken');
  await expect(runMemoryBenchmark(options(m.url, { parts: ['unrelated'] }))).rejects.toThrow(/failed three times in a row/);
}, 120_000);
