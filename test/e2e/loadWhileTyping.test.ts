import { networkInterfaces } from 'node:os';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { DirectEngine } from '../../src/engines/direct/engine';
import { LocalWarmUp } from '../../src/engines/direct/warmUp';
import type { WarmUpHost } from '../../src/engines/direct/warmUp';
import { McpManager } from '../../src/mcp/manager';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext, sleep } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { fakeRuntime } from '../helpers/fakeRuntimes';
import type { FakeRuntime } from '../helpers/fakeRuntimes';

/** A local model is loaded while the message is written: what the user's Ollama or LM Studio is asked, and when. */
let cleanups: (() => Promise<unknown> | unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

type Kind = 'ollama' | 'lmstudio';
const MODEL = 'tiny:1b';
const GIB = 1024 ** 3;

async function runtime(kind: Kind, size?: number): Promise<FakeRuntime> {
  const r = await fakeRuntime(kind, MODEL, size);
  cleanups.push(() => r.close());
  return r;
}

async function chat(kind: Kind, baseUrl: string, more: { context?: number; settings?: Record<string, unknown>; battery?: boolean } = {}) {
  const ctx = makeContext({
    settings: {
      defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false,
      providers: [{ id: kind, name: kind, type: 'openai-compatible', baseUrl }],
      ...(more.context ? { 'localModels.contextLength': { [`${kind}/${MODEL}`]: more.context } } : {}),
      ...more.settings,
    },
  });
  const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
  const engine = new DirectEngine(ctx, mcp);
  // The computer the tests run on must not decide: a laptop on battery, a small machine.
  Object.assign((engine.warmUp as unknown as { h: WarmUpHost }).h, { battery: async () => more.battery ?? false, machine: async () => ({ memoryBytes: 16 * GIB }) });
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
  await controller.handleMessage({ type: 'setModel', model: { providerId: kind, modelId: MODEL } });
  await host.until((s) => !s.loading && s.model?.modelId === MODEL, 10_000, 'the model');
  const shown = () => host.posted.flatMap((m) => (m.type === 'patch' && 'modelLoading' in m.patch ? [m.patch.modelLoading?.modelId] : []));
  const type = () => controller.handleMessage({ type: 'composing' });
  const send = async () => {
    await controller.handleMessage({ type: 'send', text: 'hello' });
    const done = await host.until((s) => s.activity === 'idle' && s.messages.some((m) => m.role === 'assistant' && !!m.completedAt), 20_000, 'the reply');
    expect(JSON.stringify(done.messages)).toContain('Hello from here');
  };
  return { ctx, host, controller, shown, type, send };
}
/** Long enough for everything that would be asked to have been asked. */
const settle = () => sleep(400);
/** Requests about the runtime's models that only loading ahead makes. */
const LOOKS = ['/api/ps', '/api/tags', '/api/generate', '/api/v1/models', '/api/v1/models/load'];
const looked = (r: FakeRuntime) => r.routes().filter((x) => LOOKS.includes(x));

describe.each([
  ['ollama', 32_768],
  ['ollama', undefined],
  ['lmstudio', 32_768],
] as const)('%s with a context of %s', (kind, context) => {
  it('is loaded once while the user writes, with the context the message uses, and not again for the message', async () => {
    const r = await runtime(kind);
    r.loadMs = 250;
    const c = await chat(kind, r.baseUrl, { context });
    // Opening the chat and choosing the model ask nothing about loading.
    await settle();
    expect(looked(r)).toEqual([]);

    await c.type();
    await c.host.until((s) => s.modelLoading?.modelId === MODEL, 5000, '"getting ready"');
    expect(c.host.view!.modelLoading).toEqual({ providerId: kind, modelId: MODEL });
    // Written on, cleared and begun again meanwhile: still one load.
    await c.type();
    await c.host.until((s) => !s.modelLoading, 5000, 'the model to be there');
    expect(r.loads).toEqual([context ?? 'default']);
    expect(r.routes().some((x) => x.includes('chat'))).toBe(false);

    await c.type();
    await settle();
    await c.send();
    expect(r.loads).toEqual([context ?? 'default']);
    expect(c.shown()).toEqual([MODEL, undefined]);
    // How long it stays is left to the runtime, as with a message.
    expect(JSON.stringify(r.seen)).not.toMatch(/keep_alive|ttl/);
  });

  it('is loaded once when Send comes before it is there', async () => {
    const r = await runtime(kind);
    r.loadMs = 600;
    const c = await chat(kind, r.baseUrl, { context });
    await c.type();
    await c.host.until((s) => !!s.modelLoading, 5000, '"getting ready"');
    await c.send();
    expect(r.loads).toEqual([context ?? 'default']);
    await c.host.until((s) => !s.modelLoading, 5000, 'the label to go');
  });
});

it('stops waiting for LM Studio when the user stops the reply', async () => {
  const r = await runtime('lmstudio');
  r.loadMs = 5000;
  const c = await chat('lmstudio', r.baseUrl, { context: 8192 });
  await c.type();
  await c.host.until((s) => !!s.modelLoading, 5000, '"getting ready"');
  await c.controller.handleMessage({ type: 'send', text: 'hello' });
  await c.host.until((s) => s.activity !== 'idle', 5000, 'the reply to begin');
  await sleep(200);
  const at = Date.now();
  await c.controller.handleMessage({ type: 'abort' });
  await c.host.until((s) => s.activity === 'idle', 3000, 'the stop');
  expect(Date.now() - at).toBeLessThan(2000);
  await settle();
  expect(r.routes()).not.toContain('/v1/chat/completions');
  expect(r.loads).toEqual([8192]);
});

describe('nothing is loaded ahead', () => {
  const never = async (r: FakeRuntime, c: Awaited<ReturnType<typeof chat>>) => {
    await c.type();
    await settle();
    expect(r.loads).toEqual([]);
    expect(c.shown()).toEqual([]);
  };

  it('when the model is loaded already, whatever its context', async () => {
    const r = await runtime('ollama');
    r.loaded = 8192;
    await never(r, await chat('ollama', r.baseUrl, { context: 32_768 }));
    expect(r.routes()).not.toContain('/api/generate');
  });

  it('when it would not fit', async () => {
    const r = await runtime('ollama', 60e9);
    const c = await chat('ollama', r.baseUrl);
    await never(r, c);
    expect(c.ctx.logs.join('\n')).toMatch(/too big for this computer/);
  });

  it('on battery', async () => {
    const r = await runtime('ollama');
    await never(r, await chat('ollama', r.baseUrl, { battery: true }));
  });

  it('with the setting off: not even a question', async () => {
    const r = await runtime('ollama');
    await never(r, await chat('ollama', r.baseUrl, { settings: { 'localModels.loadWhileTyping': false } }));
    expect(looked(r)).toEqual([]);
  });

  it('for LM Studio without a chosen context, which would then stay loaded for good', async () => {
    const r = await runtime('lmstudio');
    await never(r, await chat('lmstudio', r.baseUrl));
    expect(looked(r)).toEqual([]);
  });

  it('in a folder the user does not trust', async () => {
    const r = await runtime('ollama');
    const c = await chat('ollama', r.baseUrl);
    c.host.trusted = false;
    await never(r, c);
    expect(looked(r)).toEqual([]);
  });

  it('for a model on another computer: its address is not asked', async () => {
    const asked: string[] = [];
    const real = globalThis.fetch;
    globalThis.fetch = (async (url: string) => (asked.push(String(url)), new Response('{}'))) as typeof fetch;
    cleanups.push(() => void (globalThis.fetch = real));
    const own = Object.values(networkInterfaces()).flat().find((a) => a?.family === 'IPv4' && !a.internal)?.address;
    for (const host of ['192.168.1.20', 'ollama.example.com', 'box.local', ...(own ? [own] : [])]) {
      const warm = new LocalWarmUp({ log: makeLog(), config: (_k, f) => f, env: () => ({}), loading: () => asked.push('label'), battery: async () => false });
      for (const kind of ['ollama', 'lmstudio']) warm.start(kind, { baseUrl: `http://${host}:11434/v1` }, MODEL, 8192);
    }
    await sleep(100);
    expect(asked).toEqual([]);
  });
});
const makeLog = () => ({ debug() {}, info() {}, warn() {}, error() {} });

it('a load that fails is only in the log, and the message itself says what is wrong or works', async () => {
  const r = await runtime('ollama');
  r.fail = 'model requires more system memory';
  const c = await chat('ollama', r.baseUrl);
  await c.type();
  await settle();
  expect(c.shown()).toEqual([MODEL, undefined]);
  expect(c.ctx.logs.join('\n')).toMatch(/not loaded ahead of the message: model requires more system memory/);
  expect(c.host.errors).toEqual([]);
  expect(c.host.view!.notice).toBeUndefined();
  await c.send();
});
