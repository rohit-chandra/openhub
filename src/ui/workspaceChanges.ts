import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Logger } from '../core/engine';
import { Snapshots } from '../core/snapshots';
import { Worktrees } from '../core/worktrees';
import type { WorkspaceChanges } from '../shared/protocol';

const TIMEOUT_MS = 8000;
/** Files not known to git yet are read to count their lines; past these limits only the files are counted. */
const MAX_NEW_FILES = 200;
const MAX_NEW_BYTES = 1024 * 1024;

export interface WorkspaceChangesHost {
  log: Logger;
  cwd(): string | undefined;
  /** Whether anything shows the answer now: the welcome screen of a trusted folder. */
  wanted(): boolean;
  changed(changes: WorkspaceChanges | undefined): void;
  /** An explicit git, for the tests. */
  git?: string;
}

/**
 * How many files of the project folder have changes that are not committed, for the welcome
 * screen's "Review 4 changed files". Read with the user's git, only while that screen shows, and
 * never for a home folder or a drive. Without git or a repository there is simply nothing to show.
 */
export class WorkspaceChangesReader {
  private readonly git: Worktrees;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private running = false;
  private again = false;
  private disposed = false;
  /** The folder git could not read (no repository, no git): not asked again for every file that changes. */
  private without: string | undefined;
  /** How long the last reading took: a big repository is read less often. */
  private tookMs = 0;

  constructor(private readonly host: WorkspaceChangesHost) {
    this.git = new Worktrees({ log: host.log, git: host.git, env: { ...process.env, GIT_OPTIONAL_LOCKS: '0' } });
  }

  /** The welcome screen shows: read soon, also in a folder that had no repository before. */
  shown(waitMs = 300): void {
    this.without = undefined;
    this.soon(waitMs);
  }

  /** Files changed. A burst is read once; while files keep changing, every `waitMs`. */
  touched(waitMs = 1500): void {
    if (this.without !== undefined && this.without === this.host.cwd()) return;
    this.soon(Math.max(waitMs, this.tookMs * 10));
  }

  private soon(waitMs: number): void {
    if (this.disposed || this.timer || !this.host.wanted()) return;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.read();
    }, waitMs);
  }

  private async read(): Promise<void> {
    if (this.running) {
      this.again = true;
      return;
    }
    if (this.disposed || !this.host.wanted()) return;
    this.running = true;
    const from = Date.now();
    try {
      const cwd = this.host.cwd();
      const changes = Snapshots.usable(cwd) ? await this.count(cwd!) : undefined;
      if (!this.disposed && cwd === this.host.cwd()) this.host.changed(changes);
    } catch (err) {
      this.host.log.debug(`Uncommitted changes: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.running = false;
      this.tookMs = Date.now() - from;
      if (this.again) {
        this.again = false;
        this.soon(300);
      }
    }
  }

  private async count(cwd: string): Promise<WorkspaceChanges | undefined> {
    const status = await this.git.git(cwd, ['status', '--porcelain=v1', '-z', '--untracked-files=all', '--', '.'], TIMEOUT_MS);
    if (status.code !== 0) {
      this.without = cwd;
      return undefined;
    }
    const { files, fresh } = parseStatus(status.stdout);
    if (files === 0) return undefined;
    // Staged or not. A repository without a commit has no HEAD to compare with.
    const diff = await this.git.git(cwd, ['diff', '--numstat', '--no-ext-diff', '--no-textconv', 'HEAD', '--', '.'], TIMEOUT_MS);
    if (diff.code !== 0) return { files };
    let added = 0;
    let removed = 0;
    for (const line of diff.stdout.split('\n')) {
      const m = /^(\d+)\t(\d+)\t/.exec(line);
      if (m) [added, removed] = [added + Number(m[1]), removed + Number(m[2])];
    }
    if (fresh.length > MAX_NEW_FILES) return { files };
    // `git status` names paths from the repository's top, which is not always the open folder.
    const top = await this.git.git(cwd, ['rev-parse', '--show-toplevel'], TIMEOUT_MS);
    if (fresh.length && top.code !== 0) return { files };
    for (const file of fresh) {
      const lines = await countLines(path.join(top.stdout.trim(), file));
      if (lines === undefined) return { files };
      added += lines;
    }
    return { files, added, removed };
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
  }
}

/** The files `git status --porcelain -z` names, and which of them git does not know yet. */
export function parseStatus(out: string): { files: number; fresh: string[] } {
  const fresh: string[] = [];
  let files = 0;
  const entries = out.split('\0');
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    if (e.length < 4) continue;
    files++;
    if (e.startsWith('??')) fresh.push(e.slice(3));
    // A renamed or copied file is followed by its old name.
    if (/[RC]/.test(e.slice(0, 2))) i++;
  }
  return { files, fresh };
}

/** A new file's lines as git would count them: none for a binary file; undefined when it is too big to look. */
async function countLines(file: string): Promise<number | undefined> {
  const stat = await fs.lstat(file).catch(() => undefined);
  if (!stat?.isFile()) return 0;
  if (stat.size > MAX_NEW_BYTES) return undefined;
  const data = await fs.readFile(file).catch(() => undefined);
  if (!data?.length || data.subarray(0, 8000).includes(0)) return 0;
  let lines = data[data.length - 1] === 10 ? 0 : 1;
  for (const b of data) if (b === 10) lines++;
  return lines;
}
