import { afterEach, describe, expect, it } from 'vitest';
import { LocalWarmUp } from '../../src/engines/direct/warmUp';
import type { WarmUpHost } from '../../src/engines/direct/warmUp';
import { inspectRuntime } from '../../src/core/localRuntimes';
import { fakeRuntime } from '../helpers/fakeRuntimes';
import type { FakeRuntime } from '../helpers/fakeRuntimes';

const open: FakeRuntime[] = [];
afterEach(async () => {
  for (const r of open.splice(0)) await r.close();
});
async function runtime(...args: Parameters<typeof fakeRuntime>): Promise<FakeRuntime> {
  const r = await fakeRuntime(...args);
  open.push(r);
  return r;
}
function warmUp(more: Partial<WarmUpHost> = {}) {
  const shown: (string | undefined)[] = [];
  const quiet = () => undefined;
  const w = new LocalWarmUp({ log: { debug: quiet, info: quiet, warn: quiet, error: quiet }, config: (_k, f) => f, env: () => ({}), loading: (m) => shown.push(m && `${m.providerId}/${m.modelId}`), battery: async () => false, machine: async () => ({ memoryBytes: 16 * 1024 ** 3 }), ...more });
  return { w, shown, done: (kind: string, model: string) => w.settled(kind, model, new AbortController().signal) };
}

describe('loading a model while the user writes', () => {
  it('the label of an earlier model does not end that of a later one', async () => {
    const slow = await runtime('ollama', 'slow:1b');
    const later = await runtime('ollama', 'later:1b');
    slow.loadMs = 150;
    later.loadMs = 400;
    const { w, shown, done } = warmUp();
    w.start('ollama', slow, 'slow:1b', undefined);
    await new Promise((r) => setTimeout(r, 50));
    w.start('ollama', later, 'later:1b', undefined);
    await done('ollama', 'slow:1b');
    expect(shown).toEqual(['ollama/slow:1b', 'ollama/later:1b']);
    await done('ollama', 'later:1b');
    expect(shown.at(-1)).toBeUndefined();
  });

  it('loads when it cannot be told whether the computer runs on battery, or what fits', async () => {
    const r = await runtime('ollama', 'tiny:1b');
    const { w, done } = warmUp({ battery: async () => undefined, machine: async () => Promise.reject(new Error('no')) });
    w.start('ollama', r, 'tiny:1b', 2048);
    await done('ollama', 'tiny:1b');
    expect(r.loads).toEqual([2048]);
  });

  it('counts the chosen context when it looks whether the model fits', async () => {
    // 8 GB of weights fit into 16 GB; with the room 131,072 tokens take for this model's shape they do not.
    const info = { 'general.architecture': 'x', 'x.block_count': 48, 'x.attention.head_count': 32, 'x.attention.head_count_kv': 4, 'x.embedding_length': 4096 };
    for (const [context, loads] of [[131_072, []], [4096, [4096]]] as const) {
      const r = await runtime('ollama', `shaped-${context}`, 8e9);
      r.info = info;
      const { w, done } = warmUp();
      w.start('ollama', r, `shaped-${context}`, context);
      await done('ollama', `shaped-${context}`);
      expect(r.loads).toEqual(loads);
    }
  });

  it('leaves a provider alone that is neither Ollama nor LM Studio, also on this computer', async () => {
    const r = await runtime('ollama', 'tiny:1b');
    const { w } = warmUp();
    w.start('vllm', r, 'tiny:1b', undefined);
    await new Promise((x) => setTimeout(x, 80));
    expect(r.seen).toEqual([]);
  });
});

describe('looking at one model', () => {
  it('asks for the details of that one only, also by its short name', async () => {
    const r = await runtime('ollama', 'short:latest');
    const found = await inspectRuntime('ollama', r, {}, '/nowhere', 'short');
    expect(found.models.map((m) => m.id)).toEqual(['short:latest']);
    expect(r.seen.filter((s) => s.route === '/api/show').map((s) => s.body.model)).toEqual(['short:latest']);
    expect((await inspectRuntime('ollama', r, {}, '/nowhere', 'gone')).models).toEqual([]);
    expect((await inspectRuntime('ollama', r, {}, '/nowhere')).models).toHaveLength(2);
  });
});
