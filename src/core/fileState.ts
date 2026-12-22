import { createHash } from 'node:crypto';
import { promises as fs, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { atomicWrite } from './atomicFile';
import type { KeyValueStore } from './usageLedger';

/** VS Code's own storage: it can also say which keys it has. */
export interface BaseStore extends KeyValueStore {
  keys?(): readonly string[];
}

/** Values that get large: the token usage of every session, and per folder the drafts, the messages for later and the comparisons. */
const LARGE = /^(?:opencodeHub\.usage\.v1|folder:.*:(?:drafts|sendLater|compare\.runs))$/s;

/**
 * VS Code reads all of an extension's stored state at every start and writes it whole on every
 * change, so it is meant for small values. This store keeps the large ones in files of their own
 * (`<dir>/<hash>.json`, owner-only, replaced as a whole) and leaves the rest with VS Code.
 *
 * A value that an earlier version kept with VS Code is read from there until it is next saved,
 * and removed there only once its file is on disk.
 */
export class FileState implements KeyValueStore {
  private memory = new Map<string, unknown>();
  private writes = new Map<string, Promise<void>>();
  private dirty = new Set<string>();

  constructor(private readonly dir: string, private readonly base: BaseStore, private readonly log?: { warn(message: string): void }, private readonly large: RegExp = LARGE) {}

  private file(key: string): string {
    return path.join(this.dir, `${createHash('sha256').update(key).digest('hex').slice(0, 24)}.json`);
  }

  get<T>(key: string): T | undefined {
    if (!this.large.test(key)) return this.base.get<T>(key);
    if (this.memory.has(key)) return this.memory.get(key) as T | undefined;
    let value: unknown;
    try {
      const raw = JSON.parse(readFileSync(this.file(key), 'utf8')) as { key?: string; value?: unknown };
      value = raw.key === key ? raw.value : this.base.get(key);
    } catch {
      value = this.base.get(key);
    }
    this.memory.set(key, value);
    return value as T | undefined;
  }

  /** Resolves once it is on disk. Changes that come while a write runs are written together after it. */
  update(key: string, value: unknown): Promise<void> {
    if (!this.large.test(key)) return Promise.resolve(this.base.update(key, value));
    this.memory.set(key, value);
    this.dirty.add(key);
    const running = this.writes.get(key);
    const next = (running ?? Promise.resolve())
      .catch(() => undefined)
      .then(async () => {
        if (!this.dirty.delete(key)) return;
        const now = this.memory.get(key);
        try {
          if (now === undefined) await fs.rm(this.file(key), { force: true });
          else await atomicWrite(this.file(key), JSON.stringify({ key, value: now }));
        } catch (err) {
          // No file: VS Code's storage is better than losing it.
          this.log?.warn(`Could not save to ${this.dir}: ${err instanceof Error ? err.message : String(err)}`);
          await this.base.update(key, now);
          return;
        }
        if (this.base.get(key) !== undefined) await this.base.update(key, undefined);
      })
      .finally(() => {
        if (this.writes.get(key) === next) this.writes.delete(key);
      });
    this.writes.set(key, next);
    return next;
  }

  async flush(): Promise<void> {
    while (this.writes.size) await Promise.all([...this.writes.values()].map((w) => w.catch(() => undefined)));
  }

  /** Move what an earlier version left with VS Code into files, without waiting for the next change. */
  async moveOut(): Promise<void> {
    for (const key of this.base.keys?.() ?? []) {
      if (!this.large.test(key) || this.base.get(key) === undefined) continue;
      await this.update(key, this.get(key)).catch(() => undefined);
    }
  }

  /** Everything kept for a project folder, here and with VS Code, is removed. */
  async dropFolder(folder: string): Promise<void> {
    const prefix = `folder:${folder}:`;
    // The names of values have no colon: with one it is another folder, whose path goes on.
    const its = (key: string | undefined): key is string => !!key?.startsWith(prefix) && !key.slice(prefix.length).includes(':');
    for (const key of this.base.keys?.() ?? []) if (its(key)) await this.base.update(key, undefined);
    for (const name of await fs.readdir(this.dir).catch(() => [] as string[])) {
      if (!name.endsWith('.json')) continue;
      const file = path.join(this.dir, name);
      try {
        const { key } = JSON.parse(await fs.readFile(file, 'utf8')) as { key?: string };
        if (!its(key)) continue;
        this.memory.delete(key);
        await fs.rm(file, { force: true });
      } catch {
        /* not one of ours to judge */
      }
    }
  }
}

const SEEN_KEY = 'folders.seen';
const DAY = 86_400_000;
/** A folder counts as deleted when it is not there and was last opened this long ago (a drive may only be unplugged). */
export const FOLDER_GONE_DAYS = 90;

/**
 * Note that a folder is open, and drop what is kept for folders that are gone. VS Code shares
 * this storage between this computer, WSL, SSH and containers, so a folder is only looked for on
 * the machine (`machine`) that had it open; one that was never noted is left alone.
 */
export async function dropDeletedFolders(state: FileState, machine: string, here: string | undefined, now = Date.now()): Promise<string[]> {
  const seen = { ...(state.get<Record<string, { on: string; at: number }>>(SEEN_KEY) ?? {}) };
  const gone: string[] = [];
  for (const [folder, s] of Object.entries(seen)) {
    if (folder === here || s.on !== machine || now - s.at < FOLDER_GONE_DAYS * DAY) continue;
    const missing = await fs.stat(folder).then(
      () => false,
      (err: NodeJS.ErrnoException) => err.code === 'ENOENT',
    );
    if (!missing) continue;
    await state.dropFolder(folder);
    delete seen[folder];
    gone.push(folder);
  }
  const known = here ? seen[here] : undefined;
  if (here && (known?.on !== machine || now - known.at > DAY)) seen[here] = { on: machine, at: now };
  else if (!gone.length) return gone;
  await state.update(SEEN_KEY, seen);
  return gone;
}
