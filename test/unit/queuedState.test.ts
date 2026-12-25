import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BaseStore } from '../../src/core/fileState';
import { QueuedState } from '../../src/core/queuedState';

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * VS Code's global state as it works (1.117 to 1.151): `ExtensionMemento` in the extension host, the
 * window (`MainThreadStorage` and `Storage`), and the main process (`StorageDatabaseChannel`), with
 * messages that take their time and keep their order.
 */
class VsCodeState implements BaseStore {
  /** What is really stored, and what a restart brings back: the main process has it. */
  stored = '{}';
  /** The window's copy, and what it has not handed on yet. */
  private cache = '{}';
  private insert: string | undefined;
  private flushing = false;
  private telling: ReturnType<typeof setTimeout> | undefined;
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
          this.set(all);
          this.toHost = this.toHost.then(() => wait(this.slow())).then(() => batch.forEach((b) => b.done()));
        });
      }, 0);
    }
    return p;
  }
  /** `Storage.set` in the window: it tells the extension host, and hands it to the main process after 100 ms. */
  private set(all: string): void {
    if (this.cache === all) return;
    this.cache = this.insert = all;
    this.accept(all);
    if (this.flushing) return;
    this.flushing = true;
    setTimeout(() => {
      this.flushing = false;
      this.stored = this.insert!;
      this.insert = undefined;
      // The main process tells every window what it has, 100 ms after the last change.
      clearTimeout(this.telling);
      this.telling = setTimeout(() => this.external(this.stored), 100);
    }, 100);
  }
  /** `acceptExternal`: taken as it is, also when the window has something newer. */
  external(all: string): void {
    if (this.cache === all) return;
    this.cache = all;
    this.accept(all);
  }
  /** `$acceptValue`: the whole object comes back and takes the place of the one in the extension host. */
  private accept(all: string): void {
    this.toHost = this.toHost.then(() => wait(this.slow())).then(() => void (this.value = JSON.parse(all) as Record<string, unknown>));
  }
}

/** Features that save something of their own at moments that have nothing to do with one another. */
async function busy(state: BaseStore, seed: number, within: number): Promise<void> {
  let n = seed;
  const rnd = () => (n = (n * 1103515245 + 12345) % 2147483648) / 2147483648;
  await Promise.all(Array.from({ length: 12 }, async (_, i) => {
    await wait(rnd() * within);
    await state.update(`key${i}`, { i });
  }));
}

describe("VS Code's global state", () => {
  // The clock is the test's: the same on every computer, however busy.
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());
  const settle = () => vi.advanceTimersByTimeAsync(15_000);

  it.each([['at almost the same moment', 25], ['while older ones come back from the main process', 1500]])('loses values that are saved %s, and the queue does not', async (_, within) => {
    let lost = 0;
    for (let seed = 1; seed <= 40; seed++) {
      const bare = new VsCodeState(() => 4);
      void busy(bare, seed, within);
      await settle();
      lost += 12 - Object.keys(JSON.parse(bare.stored) as object).length;
      const base = new VsCodeState(() => 4);
      const queued = new QueuedState(base);
      void busy(queued, seed, within);
      await settle();
      expect(Object.keys(JSON.parse(base.stored) as object), `seed ${seed}`).toHaveLength(12);
      expect(queued.keys()).toHaveLength(12);
      for (let i = 0; i < 12; i++) expect(queued.get(`key${i}`)).toEqual({ i });
    }
    // The model has the faults of the real thing; without them this test would show nothing.
    expect(lost).toBeGreaterThan(0);
  });

  it('never shows an older value again after a newer one was saved', async () => {
    for (let gap = 60; gap <= 400; gap += 20) {
      const base = new VsCodeState(() => 4);
      const s = new QueuedState(base);
      void s.update('list', ['a']);
      await vi.advanceTimersByTimeAsync(gap);
      void s.update('list', ['a', 'b']);
      for (let i = 0; i < 100; i++) {
        expect(s.get('list'), `${gap} ms apart, ${i * 5} ms later`).toEqual(['a', 'b']);
        await vi.advanceTimersByTimeAsync(5);
      }
      await settle();
      expect(JSON.parse(base.stored)).toEqual({ list: ['a', 'b'] });
    }
  });

  it('what another window saves counts, also a moment after this one saved', async () => {
    const base = new VsCodeState(() => 4);
    const s = new QueuedState(base);
    void s.update('list', ['a']);
    await vi.advanceTimersByTimeAsync(400);
    base.external(JSON.stringify({ list: ['a', 'from another window'] }));
    await vi.advanceTimersByTimeAsync(20);
    expect(s.get('list')).toEqual(['a', 'from another window']);
    await settle();
    expect(s.get('list')).toEqual(['a', 'from another window']);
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
    await settle();
    await Promise.all([first, second]);
    expect(JSON.parse(base.stored)).toMatchObject({ a: 'later' });
    const gone = s.update('a', undefined);
    expect([s.get('a'), s.keys()]).toEqual([undefined, ['b']]);
    await settle();
    await gone;
    void s.update('b', 2);
    await settle();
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
