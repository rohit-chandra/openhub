import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { atomicWrite } from '../../core/atomicFile';
import { scanSecrets } from '../../shared/secretScan';

/** What the start of a CLI's conversation file says: its project, title and date. */
export interface Head {
  mtimeMs: number;
  size: number;
  cwd?: string;
  title?: string;
  createdAt?: number;
  /** False for a file that is not a conversation of the user's (a sub-agent's, an empty one). */
  usable: boolean;
  /** The CLI's id of the conversation, where the file says it (Codex). */
  id?: string;
}

/** Raise it when what is read from a file changes. */
const VERSION = 1;
const MAX_ENTRIES = 20_000;
const SAVE_AFTER_MS = 1500;

/**
 * What was read from the CLIs' conversation files, by path, also between windows. An entry counts
 * only while the file has the modification time and size it was read at; anything else is read again.
 *
 * On disk it is OpenHub's own file. A title is the start of the user's first message, so one with
 * a secret in it is not written: that file is simply read again in the next window.
 */
export class HeadCache {
  private known = new Map<string, Head>();
  private file: string | undefined;
  private loaded: Promise<void> | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private writing: Promise<void> = Promise.resolve();

  /** Keep the entries in `<dir>/cli-history.json` from now on. The first folder given counts. */
  use(dir: string): void {
    this.file ??= path.join(dir, 'cli-history.json');
  }

  load(): Promise<void> {
    if (!this.file) return Promise.resolve();
    this.loaded ??= fs.readFile(this.file, 'utf8').then(
      (text) => {
        const raw = JSON.parse(text) as { v?: number; heads?: Record<string, Head> };
        if (raw.v !== VERSION || !raw.heads) return;
        for (const [file, head] of Object.entries(raw.heads)) if (head && typeof head.mtimeMs === 'number' && !this.known.has(file)) this.known.set(file, head);
      },
    ).catch(() => undefined);
    return this.loaded;
  }

  get(file: string, stat: { mtimeMs: number; size: number }): Head | undefined {
    const head = this.known.get(file);
    return head && head.mtimeMs === stat.mtimeMs && head.size === stat.size ? head : undefined;
  }

  set(file: string, head: Head): void {
    this.known.set(file, head);
    this.changed();
  }

  /** The files that are there in the places `covers` names have all been seen: forget the ones that are gone. */
  keepOnly(covers: (file: string) => boolean, seen: ReadonlySet<string>): void {
    let gone = false;
    for (const file of this.known.keys()) if (!seen.has(file) && covers(file)) gone = this.known.delete(file) || gone;
    if (gone) this.changed();
  }

  private changed(): void {
    if (!this.file || this.timer) return;
    this.timer = setTimeout(() => void this.flush(), SAVE_AFTER_MS);
    this.timer.unref?.();
  }

  flush(): Promise<void> {
    if (this.timer) clearTimeout(this.timer);
    const due = !!this.timer;
    this.timer = undefined;
    const file = this.file;
    if (due && file) {
      this.writing = this.writing.then(async () => {
        const kept = [...this.known].slice(-MAX_ENTRIES).filter(([, h]) => !h.title || scanSecrets(h.title).length === 0);
        await atomicWrite(file, JSON.stringify({ v: VERSION, heads: Object.fromEntries(kept) })).catch(() => undefined);
      });
    }
    return this.writing;
  }

  /** Forget everything in memory (tests: a new window). */
  clear(): void {
    this.known.clear();
    this.loaded = undefined;
    this.file = undefined;
  }
}

/** `run` over every item, at most `width` at a time; results in the items' order. */
export async function pooled<T, R>(items: readonly T[], width: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out = new Array<R>(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(width, items.length) }, async () => {
      for (let i = next++; i < items.length; i = next++) out[i] = await run(items[i]);
    }),
  );
  return out;
}
