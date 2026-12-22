import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { DirectEngine } from '../../src/engines/direct/engine';
import { McpManager } from '../../src/mcp/manager';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';

/** The chat with a pretend Ollama (the shapes of its documented API). */
let cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

async function ollama() {
  const seen: { route: string; body: Record<string, unknown> }[] = [];
  let loaded = false;
  const server = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const body = text ? JSON.parse(text) : {};
      seen.push({ route: req.url!, body });
      const json = (v: unknown) => res.end(JSON.stringify(v));
      switch (req.url) {
        case '/api/version':
          return json({ version: '0.99.0' });
        case '/api/tags':
          return json({ models: [{ name: 'tiny:1b', digest: 'local-models-test', size: 800_000_000, details: { family: 'tiny' } }] });
        case '/api/show':
          return json({ capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'tiny', 'tiny.context_length': 131_072 } });
        case '/api/ps':
          return json({ models: loaded ? [{ name: 'tiny:1b', context_length: 32_768 }] : [] });
        case '/api/generate':
          loaded = body.keep_alive !== 0;
          return json({ done: true });
        case '/v1/models':
          return json({ data: [{ id: 'tiny:1b' }] });
        case '/api/chat':
          res.write(`${JSON.stringify({ message: { role: 'assistant', content: 'Hello from ' } })}\n`);
          return res.end(`${JSON.stringify({ message: { role: 'assistant', content: 'here' }, done: true, done_reason: 'stop', prompt_eval_count: 40, eval_count: 5 })}\n`);
        default:
          return res.writeHead(404).end('{"error":"not found"}');
      }
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  cleanups.push(() => new Promise((r) => server.close(r)));
  return { seen, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1` };
}

async function chat(settings: Record<string, unknown>) {
  const ctx = makeContext({ settings: { defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false, ...settings } });
  const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
  const engine = new DirectEngine(ctx, mcp);
  const host = new FakeHost(ctx);
  const controller = new ChatController(new Map<EngineId, Engine>([['direct', engine]]), new UsageLedger(new MemoryStore()), host);
  cleanups.push(async () => {
    controller.dispose();
    await engine.dispose();
    await mcp.dispose();
    ctx.cleanup();
  });
  await controller.handleMessage({ type: 'ready' });
  await controller.activate();
  return { ctx, host, controller };
}

it('lists a local model, loads it with the chosen context, and chats with that context', async () => {
  const o = await ollama();
  const { ctx, host, controller } = await chat({ providers: [{ id: 'ollama', name: 'Ollama', type: 'openai-compatible', baseUrl: o.baseUrl }] });
  // Nothing about loading is asked before the sheet is opened.
  expect(o.seen.map((s) => s.route)).not.toContain('/api/tags');

  await controller.handleMessage({ type: 'localModels', action: { kind: 'open' } });
  const open = await host.until((s) => s.localModels.models.length === 1, 10_000, 'the local model');
  expect(open.panel?.name).toBe('localModels');
  expect(open.localModels.models[0]).toMatchObject({ runtime: 'ollama', id: 'tiny:1b', tools: true, loaded: false, maxContext: 131_072 });

  await controller.handleMessage({ type: 'localModels', action: { kind: 'use', runtime: 'ollama', id: 'tiny:1b', context: 32_768 } });
  const used = await host.until((s) => s.model?.modelId === 'tiny:1b' && s.panel.name === 'none', 10_000, 'the model in the chat');
  expect(used.localModels.error).toBeUndefined();
  expect(ctx.settings['localModels.contextLength']).toEqual({ 'ollama/tiny:1b': 32_768 });
  expect(o.seen.find((s) => s.route === '/api/generate')?.body).toMatchObject({ model: 'tiny:1b', options: { num_ctx: 32_768 } });

  await controller.handleMessage({ type: 'send', text: 'hello' });
  const done = await host.until((s) => s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 20_000, 'the reply');
  expect(JSON.stringify(done.messages)).toContain('Hello from here');
  expect(o.seen.find((s) => s.route === '/api/chat')?.body).toMatchObject({ model: 'tiny:1b', options: { num_ctx: 32_768 } });
}, 60_000);

/** The same against a real Ollama (CI's "Local models" job): `OLLAMA_MODEL` names a small model it has. */
const REAL = process.env.OLLAMA_MODEL;
it.skipIf(!REAL)('works with a real Ollama: reads the model, loads it with the chosen context, chats, unloads', async () => {
  const id = REAL!;
  const base = process.env.OLLAMA_URL || 'http://127.0.0.1:11434';
  const running = async () => ((await (await fetch(`${base}/api/ps`)).json()) as { models: { name: string; context_length?: number }[] }).models;
  const { host, controller } = await chat({ providers: [{ id: 'ollama', name: 'Ollama', type: 'openai-compatible', baseUrl: `${base}/v1` }] });
  await controller.handleMessage({ type: 'localModels', action: { kind: 'open' } });
  const open = await host.until((s) => s.localModels.models.some((m) => m.id === id), 30_000, 'the real model');
  const model = open.localModels.models.find((m) => m.id === id)!;
  expect(open.localModels.runtimes.find((r) => r.id === 'ollama')).toMatchObject({ state: 'running' });
  expect(model.sizeBytes).toBeGreaterThan(10_000_000);
  expect(model.maxContext).toBeGreaterThan(4096);
  expect(model.bytesPerToken, 'the memory a token of context takes').toBeGreaterThan(0);

  // Not the size Ollama starts with by itself, so the number can only come from here.
  const context = 6144;
  await controller.handleMessage({ type: 'localModels', action: { kind: 'use', runtime: 'ollama', id, context } });
  const used = await host.until((s) => s.localModels.error !== undefined || (s.model?.modelId === id && s.panel.name === 'none'), 180_000, 'the model in the chat');
  expect(used.localModels.error).toBeUndefined();
  expect(await running()).toMatchObject([{ name: id, context_length: context }]);

  await controller.handleMessage({ type: 'send', text: 'Say hello.' });
  const done = await host.until((s) => s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 240_000, 'the reply');
  const reply = done.messages.find((m) => m.role === 'assistant')!;
  expect(reply.error).toBeUndefined();
  expect(reply.usage?.input).toBeGreaterThan(0);
  expect(reply.usage?.output).toBeGreaterThan(0);
  // Another context would have made Ollama load the model again.
  expect(await running()).toMatchObject([{ name: id, context_length: context }]);

  await controller.handleMessage({ type: 'localModels', action: { kind: 'unload', runtime: 'ollama', id } });
  const deadline = Date.now() + 30_000;
  while ((await running()).length && Date.now() < deadline) await new Promise((r) => setTimeout(r, 500));
  expect(await running()).toEqual([]);
}, 600_000);
