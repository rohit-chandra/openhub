import { describe, expect, it } from 'vitest';
import type { BaseStore } from '../../src/core/fileState';
import { QueuedState } from '../../src/core/queuedState';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * VS Code's global state as it works (1.117 to 1.151): `ExtensionMemento` in the extension host and
 * `MainThreadStorage` in the window, with messages that take their time and keep their order.
 */
class VsCodeState implements BaseStore {
  /** What is really stored, and what a restart brings back. */
  stored = '{}';
  private value: Record<string, unknown> = {};
  private promises = new Map<string, { p: Promise<void>; done: () => void }>();
  private scheduled = false;
  private toWindow: Promise<void> = Promise.resolve();
  private toHost: Promise<void> = Promise.resolve();
  constructor(private readonly slow: () => number) {}

  get<T>(key: string): T | undefined {
    return this.value[key] as T | undefined;
  }
  keys(): readonly string[] {
    return Object.keys(this.value).filter((k) => this.value[k] !== undefined);
  }
  update(key: string, value: unknown): Promise<void> {
    this.value[key] = value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value;
    const had = this.promises.get(key);
    if (had) return had.p;
    let done!: () => void;
    const p = new Promise<void>((r) => (done = r));
    this.promises.set(key, { p, done });
    if (!this.scheduled) {
      this.scheduled = true;
      setTimeout(() => {
        this.scheduled = false;
        const batch = this.promises;
        this.promises = new Map();
        const all = JSON.stringify(this.value);
        this.toWindow = this.toWindow.then(async () => {
          await wait(this.slow());
          this.stored = all;
          // $acceptValue: the whole object comes back and takes the place of the one here; then the write is confirmed.
          this.toHost = this.toHost.then(() => wait(this.slow())).then(() => {
            this.value = JSON.parse(all) as Record<string, unknown>;
            for (const b of batch.values()) b.done();
          });
        });
      }, 0);
    }
    return p;
  }
}

/** Features that save something of their own at moments that have nothing to do with one another. */
async function busy(state: BaseStore, seed: number): Promise<void> {
  let n = seed;
  const rnd = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  await Promise.all(Array.from({ length: 12 }, async (_, i) => {
    await wait(rnd() * 25);
    await state.update(`key${i}`, { i });
  }));
}

describe("VS Code's global state", () => {
  it('loses values that are saved close to one another, and the queue does not', async () => {
    let lost = 0;
    let kept = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const bare = new VsCodeState(() => 4);
      await busy(bare, seed);
      lost += 12 - Object.keys(JSON.parse(bare.stored) as object).length;
      const base = new VsCodeState(() => 4);
      const queued = new QueuedState(base);
      await busy(queued, seed);
      kept += Object.keys(JSON.parse(base.stored) as object).length;
      expect(queued.keys()).toHaveLength(12);
      for (let i = 0; i < 12; i++) expect(queued.get(`key${i}`)).toEqual({ i });
    }
    // The model has the fault of the real thing; without it this test would show nothing.
    expect(lost).toBeGreaterThan(0);
    expect(kept).toBe(12 * 12);
  });

  it('gives back what was just written, the last value wins, and removing removes', async () => {
    const base = new VsCodeState(() => 2);
    const s = new QueuedState(base);
    const list = [1];
    const first = s.update('a', list);
    list.push(2);
    expect(s.get('a')).toEqual([1]);
    const second = s.update('a', 'later');
    void s.update('b', 1);
    expect([s.get('a'), s.keys()]).toEqual(['later', ['a', 'b']]);
    await Promise.all([first, second]);
    expect(JSON.parse(base.stored)).toMatchObject({ a: 'later' });
    const gone = s.update('a', undefined);
    expect([s.get('a'), s.keys()]).toEqual([undefined, ['b']]);
    await gone;
    await s.update('b', 2);
    expect(JSON.parse(base.stored)).toEqual({ b: 2 });
  });

  it('a write that fails is told to the one who asked, and does not stop the next', async () => {
    let fail = true;
    const kept: Record<string, unknown> = {};
    const s = new QueuedState({ get: <T,>(k: string) => kept[k] as T | undefined, update: async (k, v) => { if (fail && k === 'a') throw new Error('disk full'); kept[k] = v; } });
    await expect(s.update('a', 1)).rejects.toThrow('disk full');
    expect(s.get('a')).toBeUndefined();
    // One that waits behind the failed write is written all the same.
    const failed = s.update('a', 1).catch(() => undefined);
    const behind = s.update('b', 1);
    await failed;
    await behind;
    fail = false;
    await s.update('a', 2);
    expect(kept).toEqual({ a: 2, b: 1 });
  });
});
