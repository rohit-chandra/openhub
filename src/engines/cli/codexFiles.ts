import { promises as fs } from 'node:fs';
import type { Dirent } from 'node:fs';
import * as path from 'node:path';
import type { CliSession } from '../../core/localEngine';
import { codexHome } from './cliHistory';

/** Size and time of each file, to tell whether any of them changed. A missing file has a stamp too. */
export async function stampFiles(files: string[]): Promise<string> {
  const stamps = await Promise.all(files.map((f) => fs.stat(f).then((s) => `${f}:${s.mtimeMs}:${s.size}`, () => `${f}:-`)));
  return stamps.join('\n');
}

/** What Codex reads once per process: its config, sign-in, rules and hooks, whatever the project. */
export function homeFiles(env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string[] {
  const home = codexHome(env);
  return [...['config.toml', 'auth.json', 'hooks.json', 'AGENTS.md', 'AGENTS.override.md', path.join('rules', 'default.rules')].map((f) => path.join(home, f)), ...(platform === 'win32' ? [] : ['/etc/codex/config.toml'])];
}

/** Config files of a project, in its folder and every folder above it: they can name MCP servers too. */
export function projectFiles(cwd: string | undefined): string[] {
  if (!cwd) return [];
  const out: string[] = [];
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    out.push(path.join(dir, '.codex', 'config.toml'));
    if (path.dirname(dir) === dir) return out;
  }
}

/**
 * Finds the file Codex keeps a conversation in (`sessions/<date>/rollout-…-<id>.jsonl`) and
 * remembers it, so looking whether a conversation went on in a terminal reads the state of one
 * file. Listing every conversation instead takes longer the more of them there are.
 */
export class CodexSessionFiles {
  private known = new Map<string, string>();

  constructor(private readonly env: () => NodeJS.ProcessEnv) {}

  /** The file of a conversation, as Codex itself or a listing said. */
  note(id: string, file: string): void {
    // On Windows Codex names it in the long form (`\\\\?\\C:\\…`), which not every file function takes.
    this.known.set(id, file.replace(/^\\\\\?\\(?=[A-Za-z]:\\)/, ''));
  }

  /** The conversation as it is on disk now, or undefined when Codex has no file of it. */
  async get(id: string): Promise<CliSession | undefined> {
    const known = this.known.get(id);
    const found = (known && (await this.stat(id, known))) || undefined;
    if (found) return found;
    this.known.delete(id);
    const file = await findRollout(path.join(codexHome(this.env()), 'sessions'), id);
    if (!file) return undefined;
    this.known.set(id, file);
    return this.stat(id, file);
  }

  private async stat(id: string, file: string): Promise<CliSession | undefined> {
    try {
      const s = await fs.stat(file);
      return s.isFile() && s.size > 0 ? { cliId: id, file, title: 'Codex session', createdAt: s.birthtimeMs || s.mtimeMs, updatedAt: s.mtimeMs, size: s.size } : undefined;
    } catch {
      return undefined;
    }
  }
}

/** Looks at file names only, newest folders first (they are named by date). */
async function findRollout(dir: string, id: string, depth = 0): Promise<string | undefined> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return undefined;
  }
  const file = entries.find((e) => e.isFile() && e.name.startsWith('rollout-') && e.name.endsWith(`-${id}.jsonl`));
  if (file) return path.join(dir, file.name);
  if (depth >= 4) return undefined;
  for (const e of entries.filter((x) => x.isDirectory()).sort((a, b) => b.name.localeCompare(a.name))) {
    const found = await findRollout(path.join(dir, e.name), id, depth + 1);
    if (found) return found;
  }
  return undefined;
}
