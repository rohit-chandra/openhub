import type { BaseStore } from './fileState';

/**
 * VS Code's global state, without the way it can lose a value.
 *
 * VS Code holds all of an extension's global state as one object. Every write sends the whole
 * object to the window, and the window sends it back, which *replaces* the object here
 * (`ExtensionMemento` in extHostMemento.ts). A value changed while an older write is on its way is
 * gone from the object when that write comes back, and the next write then stores the object
 * without it. Two features that save something at the same moment are enough.
 *
 * So one write is on its way at a time, and what changes meanwhile waits here and is read from
 * here. VS Code sends the object back before it says that the write is done, so nothing that is
 * overwritten was newer. All code must use the same one of these.
 */
export class QueuedState implements BaseStore {
  private readonly waiting = new Map<string, unknown>();
  private running: Promise<void> | undefined;

  constructor(private readonly base: BaseStore) {}

  get<T>(key: string): T | undefined {
    return this.waiting.has(key) ? (this.waiting.get(key) as T | undefined) : this.base.get<T>(key);
  }

  keys(): readonly string[] {
    const keys = new Set(this.base.keys?.() ?? []);
    for (const [k, v] of this.waiting) if (v === undefined) keys.delete(k);
    else keys.add(k);
    return [...keys];
  }

  /** Resolves once VS Code has this value, or a later one of the same key. */
  async update(key: string, value: unknown): Promise<void> {
    // A copy, as VS Code makes one: what the caller changes afterwards is not part of it.
    this.waiting.set(key, value !== null && typeof value === 'object' ? JSON.parse(JSON.stringify(value)) : value);
    while (this.waiting.has(key)) {
      try {
        await (this.running ??= this.write().finally(() => (this.running = undefined)));
      } catch (err) {
        // The write of something else failed while this one waited: it still has its turn.
        if (!this.waiting.has(key)) throw err;
      }
    }
  }

  private async write(): Promise<void> {
    const now = [...this.waiting];
    try {
      await Promise.all(now.map(([k, v]) => this.base.update(k, v)));
    } finally {
      // Changed again meanwhile: the later value stays and goes with the next write.
      for (const [k, v] of now) if (this.waiting.get(k) === v) this.waiting.delete(k);
    }
  }
}
