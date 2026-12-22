import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { atomicWrite } from './atomicFile';

interface Entry {
  mtimeMs: number;
  size: number;
  version: string;
}

/**
 * The version of a CLI, remembered between windows for as long as its executable stays the same
 * (modification time and size), because asking takes a whole start of the program.
 *
 * A version manager's shim (Volta, asdf) does not change when what it starts is updated, so a
 * remembered version is a good guess, not a fact: whoever uses it checks it against what the
 * started program says and calls `forget` when they differ.
 */
export class VersionCache {
  private readonly file: string;

  constructor(storageDir: string) {
    this.file = path.join(storageDir, 'cli-versions.json');
  }

  private async all(): Promise<Record<string, Entry>> {
    try {
      const raw = JSON.parse(await fs.readFile(this.file, 'utf8')) as Record<string, Entry>;
      return raw && typeof raw === 'object' ? raw : {};
    } catch {
      return {};
    }
  }

  async get(exe: string): Promise<string | undefined> {
    const [all, st] = await Promise.all([this.all(), fs.stat(exe).catch(() => undefined)]);
    const e = all[exe];
    return st && e && e.mtimeMs === st.mtimeMs && e.size === st.size && typeof e.version === 'string' ? e.version : undefined;
  }

  async set(exe: string, version: string): Promise<void> {
    if ((await this.get(exe)) === version) return;
    const st = await fs.stat(exe).catch(() => undefined);
    if (!st) return;
    await this.write({ ...(await this.all()), [exe]: { mtimeMs: st.mtimeMs, size: st.size, version } });
  }

  async forget(exe: string): Promise<void> {
    const { [exe]: gone, ...rest } = await this.all();
    if (gone) await this.write(rest);
  }

  private write(all: Record<string, Entry>): Promise<void> {
    return atomicWrite(this.file, JSON.stringify(all)).catch(() => undefined);
  }
}
