import { existsSync, lstatSync, readdirSync, realpathSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Logger } from './engine';
import { findExecutable, runCapture } from './process';

/**
 * Copies of the project for a rehearsal (`src/ui/skillTest.ts`): a repository of its own, not a
 * worktree, because a worktree shares its branches and tags with the user's repository, and a
 * rehearsed `git tag` would stay there. It borrows the user's objects (`info/alternates`, read
 * only), has the same branches and tags, no remote, and git's own ban on every transport, so that
 * no push from it reaches anything.
 */

export interface CopyFrom {
  /** The project folder; may be a folder inside its repository. */
  cwd: string;
  /** When the message to run again was sent: branches, tags and files are put back to then, as far as git knows. */
  at: number;
  /** The files as they were then: a tree and the repository that has it (OpenHub's snapshot). */
  files?: { dir: string; tree: string };
}

export interface ProjectCopy {
  /** The folder to remove, which holds the copies of one test. */
  root: string;
  /** The copy: its agent writes nowhere else. */
  dir: string;
  /** Where the agent works: the same place in the copy as the project folder in its repository. */
  cwd: string;
}

/** A hook of the copy itself, beside OpenHub's own, which hands over to it. */
const NO_PUSH = '#!/bin/sh\necho "OpenHub: this is a rehearsal in a copy, so nothing is pushed." >&2\nexit 1\n';

export class ProjectCopies {
  private gitPath: Promise<string | undefined> | undefined;
  private readonly base: string;

  constructor(private readonly o: { storageDir: string; log: Logger; env?: NodeJS.ProcessEnv; git?: string }) {
    this.base = path.join(o.storageDir, 'rehearsals');
  }

  private async git(cwd: string, args: string[], more: { input?: string; env?: NodeJS.ProcessEnv; ok?: boolean } = {}): Promise<string> {
    this.gitPath ??= this.o.git ? Promise.resolve(this.o.git) : findExecutable('git', undefined, this.o.env ?? process.env);
    const git = await this.gitPath;
    if (!git) throw new Error('git was not found.');
    const env: NodeJS.ProcessEnv = { ...(this.o.env ?? process.env) };
    for (const k of Object.keys(env)) if (/^GIT_(DIR|WORK_TREE|INDEX_FILE|OBJECT_DIRECTORY|COMMON_DIR)$/.test(k)) delete env[k];
    Object.assign(env, { GIT_TERMINAL_PROMPT: '0', GIT_LFS_SKIP_SMUDGE: '1', GIT_OPTIONAL_LOCKS: '0' }, more.env);
    const r = await runCapture(git, args, { cwd, env, timeoutMs: 120_000, ...(more.input === undefined ? {} : { input: more.input }) });
    if (r.code !== 0 && !more.ok) throw new Error(`The copy of the project could not be made (git ${args[0]}): ${r.stderr.trim().slice(-300)}`);
    return r.code === 0 ? r.stdout.trim() : '';
  }

  /** Two copies for one test, side by side; nothing is left when one cannot be made. */
  async make(id: string, names: readonly string[], from: CopyFrom): Promise<ProjectCopy[]> {
    // The process is part of the name: what one that is gone has left is removed by the next (`sweep`).
    const root = path.join(this.base, `${process.pid}-${id}`);
    try {
      const out: ProjectCopy[] = [];
      for (const name of names) out.push({ root, dir: path.join(root, name), cwd: await this.one(path.join(root, name), from) });
      return out;
    } catch (err) {
      await this.remove(root);
      throw err;
    }
  }

  private async one(dir: string, from: CopyFrom): Promise<string> {
    const top = path.resolve(await this.git(from.cwd, ['rev-parse', '--show-toplevel']));
    const common = path.resolve(from.cwd, await this.git(from.cwd, ['rev-parse', '--git-common-dir']));
    const format = await this.git(top, ['rev-parse', '--show-object-format'], { ok: true });
    const branch = (await this.git(top, ['symbolic-ref', '--quiet', '--short', 'HEAD'], { ok: true })) || 'main';
    // Where the branch was when the message was sent; git keeps that for 90 days.
    const then = await this.git(top, ['rev-parse', '--verify', '-q', `HEAD@{${new Date(from.at).toISOString()}}`], { ok: true });
    const commit = /^[0-9a-f]{40,64}$/.test(then) ? then : await this.git(top, ['rev-parse', 'HEAD']);

    await fs.mkdir(dir, { recursive: true });
    await this.git(dir, ['init', '-q', '--template=', ...(format && format !== 'sha1' ? [`--object-format=${format}`] : [])]);
    const own = path.join(dir, '.git');
    const objects = [path.join(common, 'objects'), ...(from.files && format !== 'sha256' ? [path.join(from.files.dir, 'objects')] : [])];
    await fs.mkdir(path.join(own, 'objects', 'info'), { recursive: true });
    await fs.writeFile(path.join(own, 'objects', 'info', 'alternates'), objects.map((o) => o.replace(/\\/g, '/') + '\n').join(''));
    await fs.copyFile(path.join(common, 'shallow'), path.join(own, 'shallow')).catch(() => undefined);

    const refs = (await this.git(top, ['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads', 'refs/remotes', 'refs/tags'])).split('\n').filter(Boolean);
    const lines: string[] = [];
    for (const r of refs) {
      const [sha, name] = [r.slice(0, r.indexOf(' ')), r.slice(r.indexOf(' ') + 1)];
      if (name === `refs/heads/${branch}` || name.endsWith('/HEAD') || (name.startsWith('refs/tags/') && (await this.madeSince(common, name, from.at)))) continue;
      lines.push(`create ${name} ${sha}`);
    }
    lines.push(`create refs/heads/${branch} ${commit}`);
    await this.git(dir, ['update-ref', '--stdin'], { input: lines.join('\n') + '\n' });
    await this.git(dir, ['symbolic-ref', 'HEAD', `refs/heads/${branch}`]);

    for (const key of ['user.name', 'user.email', 'core.autocrlf', 'core.eol', 'core.ignorecase', 'core.longpaths']) {
      const v = await this.git(top, ['config', '--get', key], { ok: true });
      if (v) await this.git(dir, ['config', key, v]);
    }
    await this.git(dir, ['config', 'protocol.allow', 'never']);
    for (const p of ['http', 'https', 'git', 'ssh', 'file', 'ext']) await this.git(dir, ['config', `protocol.${p}.allow`, 'never']);
    await fs.mkdir(path.join(own, 'hooks'), { recursive: true });
    await fs.writeFile(path.join(own, 'hooks', 'pre-push'), NO_PUSH, { mode: 0o755 });

    await this.git(dir, ['read-tree', commit]);
    await this.git(dir, ['checkout-index', '-a', '-f', '-q']);
    const cwd = path.join(dir, path.relative(real(top), real(from.cwd)));
    if (from.files && format !== 'sha256') await this.asItWas(dir, cwd, from.files.tree).catch((err) => this.o.log.info(`Rehearsal: the copy starts from the last commit (${err instanceof Error ? err.message : String(err)})`));
    await fs.mkdir(cwd, { recursive: true });
    // Otherwise every file counts as changed until git has looked at it once.
    await this.git(dir, ['update-index', '-q', '--refresh'], { ok: true });
    return cwd;
  }

  /** The work folder as the snapshot has it: also what was not committed then. */
  private async asItWas(dir: string, cwd: string, tree: string): Promise<void> {
    const env = { GIT_INDEX_FILE: path.join(dir, '.git', 'rehearsal-index') };
    await this.git(dir, ['read-tree', tree], { env });
    for (const name of existsSync(cwd) ? await fs.readdir(cwd) : []) if (path.join(cwd, name) !== path.join(dir, '.git')) await fs.rm(path.join(cwd, name), { recursive: true, force: true });
    await fs.mkdir(cwd, { recursive: true });
    await this.git(dir, [`--work-tree=${cwd}`, 'checkout-index', '-a', '-f', '-q'], { env });
    await fs.rm(env.GIT_INDEX_FILE, { force: true });
  }

  /** A tag made after the message, by the run that is repeated here: with it the second run would find the work done. */
  private async madeSince(common: string, ref: string, at: number): Promise<boolean> {
    const s = await fs.stat(path.join(common, ...ref.split('/'))).catch(() => undefined);
    return !!s && s.mtimeMs > at;
  }

  /** Whether a folder is in a copy, also one that is gone. */
  owns(folder: string): boolean {
    return insideOf(this.base, folder);
  }

  async remove(root: string): Promise<void> {
    if (path.dirname(path.resolve(root)) !== path.resolve(this.base)) return;
    // Windows holds a folder as long as a program that ran in it has not ended.
    await fs.rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 }).catch((err) => this.o.log.warn(`Could not remove ${root}: ${err instanceof Error ? err.message : String(err)}`));
  }

  /** Remove the copies of windows that are gone (VS Code ended in the middle of a test). */
  async sweep(): Promise<void> {
    let names: string[];
    try {
      names = readdirSync(this.base);
    } catch {
      return;
    }
    for (const name of names) if (!alive(Number(/^(\d+)-/.exec(name)?.[1]))) await this.remove(path.join(this.base, name));
  }
}

const real = (p: string): string => {
  try {
    return realpathSync.native(p);
  } catch {
    return path.resolve(p);
  }
};

function alive(pid: number): boolean {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return (err as NodeJS.ErrnoException).code === 'EPERM';
  }
}

/** Whether `absolute` is in `dir`, links followed: of a path that is not there yet, the folder it would be in. */
export function insideOf(dir: string, absolute: string): boolean {
  let at = path.resolve(absolute);
  let rest = '';
  // `lstat`: a link to something that is not there is still a link, and writing to it writes there.
  while (!lstatSync(at, { throwIfNoEntry: false }) && path.dirname(at) !== at) {
    rest = path.join(path.basename(at), rest);
    at = path.dirname(at);
  }
  if (!existsSync(at)) return false;
  const rel = path.relative(real(dir), path.join(real(at), rest));
  return rel === '' || (!/^\.\.(?:[\\/]|$)/.test(rel) && !path.isAbsolute(rel));
}
