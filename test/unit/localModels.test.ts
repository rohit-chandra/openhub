import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { bytesPerToken, contextOf, contextStops, fitOf, gb, gib } from '../../src/shared/localModels';
import { inspectRuntime, loadLocalModel, nativeBase, parseNvidia, unloadLocalModel } from '../../src/core/localRuntimes';
import { streamOllama, toOllamaMessages } from '../../src/engines/direct/ollama';

const GB = 1e9;
const servers: http.Server[] = [];
afterEach(() => {
  for (const s of servers.splice(0)) s.close();
});
/** A server that answers by route, and notes what it was asked. */
async function serve(routes: Record<string, (body: Record<string, unknown>) => unknown>) {
  const seen: { route: string; body: Record<string, unknown> }[] = [];
  const s = http.createServer((req, res) => {
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const body = text ? JSON.parse(text) : {};
      seen.push({ route: req.url!, body });
      const answer = routes[req.url!]?.(body);
      if (answer === undefined) return res.writeHead(404).end('{"error":"not found"}');
      res.end(typeof answer === 'string' ? answer : JSON.stringify(answer));
    });
  });
  servers.push(s);
  s.listen(0, '127.0.0.1');
  await once(s, 'listening');
  return { baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}/v1`, seen };
}

describe('what fits', () => {
  const machine = { memoryBytes: 32 * 1024 ** 3, gpu: { name: 'RTX 4070', memoryBytes: 12 * 1024 ** 3 } };
  it('tells the graphics card, the computer and neither apart', () => {
    expect(fitOf({ sizeBytes: 5 * GB }, 32_768, machine)).toBe('fits');
    expect(fitOf({ sizeBytes: 19 * GB }, 32_768, machine)).toBe('slow');
    expect(fitOf({ sizeBytes: 43 * GB }, 32_768, machine)).toBe('no');
    expect(fitOf({ sizeBytes: 5 * GB }, 32_768, { memoryBytes: 16 * 1024 ** 3 })).toBe('slow');
    expect(fitOf({ sizeBytes: 19 * GB }, 32_768, { memoryBytes: 32 * 1024 ** 3, unified: true })).toBe('fits');
    expect(fitOf({ sizeBytes: 5 * GB }, 32_768, undefined)).toBe('unknown');
    expect(fitOf({ sizeBytes: 0 }, 32_768, machine)).toBe('unknown');
  });
  it('counts the context', () => {
    const m = { sizeBytes: 8 * GB, bytesPerToken: 196_608 };
    expect(fitOf(m, 4096, machine)).toBe('fits');
    expect(fitOf(m, 262_144, machine)).toBe('no');
    expect(bytesPerToken({ 'general.architecture': 'qwen3moe', 'qwen3moe.block_count': 48, 'qwen3moe.attention.head_count': 32, 'qwen3moe.attention.head_count_kv': 4, 'qwen3moe.embedding_length': 2048, 'qwen3moe.attention.key_length': 128 })).toBe(98_304);
    expect(bytesPerToken({ 'general.architecture': 'x' })).toBeUndefined();
  });
  it('offers stops up to what the model was made for', () => {
    expect(contextStops(40_960)).toEqual([4096, 8192, 16_384, 32_768, 40_960]);
    expect(contextStops(2048)).toEqual([2048]);
    expect(contextOf({ maxContext: 262_144 })).toBe(32_768);
    expect(contextOf({ maxContext: 8192 })).toBe(8192);
    expect(contextOf({ maxContext: 262_144, loadedContext: 4096, context: 65_536 })).toBe(65_536);
  });
  it('writes sizes the way people know them', () => {
    expect([gb(19.1 * GB), gb(4.68 * GB), gb(820e6), gib(34_359_738_368), gib(33_512_345_600)]).toEqual(['19 GB', '4.7 GB', '820 MB', '32 GB', '31 GB']);
  });
  it('reads the largest NVIDIA card', () => {
    expect(parseNvidia('NVIDIA GeForce GTX 1650, 4096\r\nNVIDIA GeForce RTX 4070, 12282\n').gpu).toEqual({ name: 'RTX 4070', memoryBytes: 12282 * 1024 ** 2 });
    expect(parseNvidia('NVIDIA-SMI has failed because it could not talk to the driver')).toEqual({});
  });
});

describe('Ollama', () => {
  const show = { capabilities: ['completion', 'tools'], model_info: { 'general.architecture': 'qwen3', 'qwen3.context_length': 40_960, 'qwen3.block_count': 36, 'qwen3.attention.head_count': 32, 'qwen3.attention.head_count_kv': 8, 'qwen3.embedding_length': 4096 } };
  it('lists its models with what is loaded, without cloud and embedding models', async () => {
    const s = await serve({
      '/api/tags': () => ({ models: [{ name: 'qwen3:8b', size: 5.2 * GB, digest: 'a1' }, { name: 'embed', size: 1, digest: 'a2' }, { name: 'big:cloud', size: 1, digest: 'a3', remote_host: 'https://ollama.com' }] }),
      '/api/ps': () => ({ models: [{ name: 'qwen3:8b', context_length: 8192 }] }),
      '/api/show': (b) => (b.model === 'embed' ? { capabilities: ['embedding'] } : show),
    });
    const r = await inspectRuntime('ollama', s);
    expect(r.runtime).toEqual({ id: 'ollama', state: 'running' });
    expect(r.models).toEqual([{ runtime: 'ollama', id: 'qwen3:8b', sizeBytes: 5.2 * GB, maxContext: 40_960, tools: true, loaded: true, loadedContext: 8192, bytesPerToken: 4 * 36 * 8 * 128 }]);
    expect(s.seen.map((x) => x.body.model)).not.toContain('big:cloud');
  });
  it('loads with a context and unloads', async () => {
    const s = await serve({ '/api/generate': () => ({ done: true }) });
    await loadLocalModel('ollama', s, 'qwen3:8b', 32_768);
    await unloadLocalModel('ollama', s, 'qwen3:8b');
    expect(s.seen.map((x) => x.body)).toEqual([{ model: 'qwen3:8b', stream: false, options: { num_ctx: 32_768 } }, { model: 'qwen3:8b', stream: false, keep_alive: 0 }]);
  });
  it('is stopped or missing when nothing answers', async () => {
    const r = await inspectRuntime('ollama', { baseUrl: 'http://127.0.0.1:1/v1' }, { PATH: '' }, '/nonexistent');
    expect(['stopped', 'missing']).toContain(r.runtime.state);
    expect(r.models).toEqual([]);
  });
  it('chats with the chosen context, tools and thinking', async () => {
    const lines = [{ message: { thinking: 'hm' } }, { message: { content: 'Hel' } }, { message: { content: 'lo', tool_calls: [{ function: { name: 'srv__find', arguments: { q: 'x' } } }] } }, { done: true, done_reason: 'stop', prompt_eval_count: 12, eval_count: 5 }];
    const s = await serve({ '/api/chat': () => lines.map((l) => JSON.stringify(l)).join('\n') });
    const said: string[] = [];
    const r = await streamOllama({ baseUrl: s.baseUrl, model: 'qwen3:8b', context: 32_768, system: 'rules', messages: [{ role: 'user', blocks: [{ type: 'text', text: 'hi' }] }], tools: [{ name: 'srv__find', description: 'd', inputSchema: {} }] }, { onText: (d) => said.push(d), onReasoning: (d) => said.push(`(${d})`) });
    expect(said).toEqual(['(hm)', 'Hel', 'lo']);
    expect(r).toMatchObject({ text: 'Hello', toolCalls: [{ name: 'srv__find', args: '{"q":"x"}' }], usage: { input: 12, output: 5 }, stopReason: 'stop' });
    expect(s.seen[0].body).toMatchObject({ options: { num_ctx: 32_768 }, messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'hi' }] });
  });
  it('says why a chat failed, with the status the engine looks for', async () => {
    const s = await serve({});
    await expect(streamOllama({ baseUrl: s.baseUrl, model: 'gone', context: 4096, messages: [] }, { onText: () => undefined, onReasoning: () => undefined })).rejects.toThrow('Chat request failed (404): not found.');
  });
  it('turns the conversation into its own shape', () => {
    expect(toOllamaMessages(undefined, [
      { role: 'assistant', blocks: [{ type: 'tool_call', id: '1', name: 't', args: '{"a":1}' }] },
      { role: 'user', blocks: [{ type: 'tool_result', id: '1', name: 't', text: 'out' }, { type: 'image', mime: 'image/png', data: 'AA' }] },
    ])).toEqual([{ role: 'assistant', content: '', tool_calls: [{ function: { name: 't', arguments: { a: 1 } } }] }, { role: 'tool', tool_name: 't', content: 'out' }, { role: 'user', content: '', images: ['AA'] }]);
  });
});

describe('LM Studio', () => {
  const models = (context?: number) => ({ models: [{ type: 'llm', key: 'openai/gpt-oss-20b', size_bytes: 12 * GB, max_context_length: 131_072, capabilities: { trained_for_tool_use: true }, loaded_instances: context ? [{ id: 'i1', config: { context_length: context } }] : [] }, { type: 'embedding', key: 'nomic' }] });
  it('lists its models', async () => {
    const s = await serve({ '/api/v1/models': () => models(4096) });
    expect((await inspectRuntime('lmstudio', s)).models).toEqual([{ runtime: 'lmstudio', id: 'openai/gpt-oss-20b', sizeBytes: 12 * GB, maxContext: 131_072, tools: true, loaded: true, loadedContext: 4096 }]);
  });
  it('loads again only when the context differs', async () => {
    const s = await serve({ '/api/v1/models': () => models(4096), '/api/v1/models/unload': () => ({}), '/api/v1/models/load': () => ({}) });
    await loadLocalModel('lmstudio', s, 'openai/gpt-oss-20b', 4096);
    expect(s.seen.map((x) => x.route)).toEqual(['/api/v1/models']);
    await loadLocalModel('lmstudio', s, 'openai/gpt-oss-20b', 32_768);
    expect(s.seen.slice(2)).toEqual([{ route: '/api/v1/models/unload', body: { instance_id: 'i1' } }, { route: '/api/v1/models/load', body: { model: 'openai/gpt-oss-20b', context_length: 32_768 } }]);
  });
  it('an older version is asked to update', async () => {
    const s = await serve({});
    expect((await inspectRuntime('lmstudio', s)).runtime).toMatchObject({ state: 'running', problem: expect.stringContaining('0.4') });
  });
});

it('the runtime address without the OpenAI part', () => {
  expect(nativeBase('http://localhost:11434/v1/')).toBe('http://localhost:11434');
  expect(nativeBase('http://box:1234')).toBe('http://box:1234');
});
