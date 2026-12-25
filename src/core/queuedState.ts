import type { BaseStore } from './fileState';

/** An old value can come back until about 200 ms after a write, and later on a busy computer. */
const HELD_MS = 3000;
const AGAIN_MS = 60;
const json = (v: unknown): string => JSON.stringify(v) ?? 'undefined';

/** A value written here a moment ago. */
interface Held {
  value: unknown;
  /** What it was before, as JSON: seeing one of these again means that VS Code brought it back. */
  old: Set<string>;
  until: number;
}

/**
 * VS Code's global state, without the two ways it can lose a value.
 *
 * VS Code holds all of an extension's global state as one object, and replaces that object with
 * whatever the window sends (`ExtensionMemento` in extHostMemento.ts):
 *
 * 1. Every write sends the whole object to the window, which sends it back. A value changed while an
 *    older write is on its way is gone when that one comes back. So one write is on its way at a
 *    time, and what changes meanwhile waits here.
 * 2. The window hands the object to VS Code's main process after 100 ms, and that tells every window
 *    100 ms later, also the one it came from, which takes it without a look at what it has written
 *    since (`acceptExternal` in base/parts/storage). For a moment the old value is back, and a write
 *    in that moment stores it for good. So a value written here is remembered for a while: when VS
 *    Code shows one from before it, this one counts and is written again. A value that is neither
 *    comes from another window, and that one counts.
 *
 * All code must use the same one of these.
 */
export class QueuedState implements BaseStore {
  private readonly waiting = new Map<string, unknown>();
  private readonly held = new Map<string, Held>();
  private running: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly base: BaseStore) {}

  get<T>(key: string): T | undefined {
    if (this.waiting.has(key)) return this.waiting.get(key) as T | undefined;
    return (this.cameBack(key) ? this.held.get(key)!.value : this.base.get(key)) as T | undefined;
  }

  keys(): readonly string[] {
    const keys = new Set([...(this.base.keys?.() ?? []), ...this.held.keys(), ...this.waiting.keys()]);
    return [...keys].filter((k) => this.get(k) !== undefined);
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

  /** VS Code shows a value from before the one written here. */
  private cameBack(key: string): boolean {
    const h = this.held.get(key);
    return !!h && h.old.has(json(this.base.get(key)));
  }

  private async write(): Promise<void> {
    const now = [...this.waiting];
    for (const [k, v] of now) {
      const h = this.held.get(k), old = h?.old ?? new Set<string>();
      if (h) old.add(json(h.value));
      old.add(json(this.base.get(k)));
      old.delete(json(v));
      this.held.set(k, { value: v, old, until: Infinity });
    }
    try {
      // The object goes to the window as a whole: what came back in it is put right in the same go.
      const right = [...this.held].filter(([k]) => !this.waiting.has(k) && this.cameBack(k)).map(([k, h]) => [k, h.value] as const);
      let left: (readonly [string, unknown])[] = [...now, ...right];
      for (let i = 0; left.length && i < 5; i++) {
        if (i) await new Promise((r) => setTimeout(r, AGAIN_MS));
        await Promise.all(left.map(([k, v]) => this.base.update(k, v)));
        left = left.filter(([k]) => this.cameBack(k));
      }
      for (const [k] of now) this.held.get(k)!.until = Date.now() + HELD_MS;
    } catch (err) {
      for (const [k] of now) this.held.delete(k);
      throw err;
    } finally {
      // Changed again meanwhile: the later value stays and goes with the next write.
      for (const [k, v] of now) if (this.waiting.get(k) === v) this.waiting.delete(k);
      this.letGo();
    }
  }

  /** After a while VS Code has settled. A value that is an old one even then is written once more. */
  private letGo(): void {
    if (this.timer || !this.held.size) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      for (const [k, h] of [...this.held]) {
        if (h.until > Date.now()) continue;
        if (this.cameBack(k) && !this.waiting.has(k)) void this.update(k, h.value).catch(() => undefined);
        else this.held.delete(k);
      }
      this.letGo();
    }, HELD_MS);
    this.timer.unref?.();
  }
}
