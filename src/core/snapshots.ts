import * as crypto from 'node:crypto';
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import type { FileChange } from '../shared/changes';
import { parseDiff } from '../shared/changes';
import type { Logger } from './engine';
import { findExecutable, killTree, spawnCli } from './process';
import { noteSnapshot } from './snapshotCleanup';

/** The limit of a snapshot made ahead: the first one of a very large project reads every file. */
const PREPARE_TIMEOUT_MS = 120_000;
/** No snapshot runs this long, so a lock this old belongs to a git that is gone. */
const STALE_LOCK_MS = PREPARE_TIMEOUT_MS + 30_000;

const ATTRIBUTES = '* -text -ident\n';
const CONFIG = '# OpenHub\n[core]\n\tautocrlf = false\n\tsafecrlf = false\n\tquotepath = false\n\tlongpaths = true\n[gc]\n\tautoDetach = false\n';

/**
 * Snapshots of the workspace, to show what a turn changed and to put files back.
 *
 * A snapshot is a git tree written into a private repository under the extension's storage
 * (`<storageDir>/snapshots/<hash of the folder>`), with its own index, and the workspace as
 * its work tree. The user's own repository, index, branch and stash are never touched, and a
 * folder that is not a repository works too. `.gitignore` files are honoured; `node_modules/`
 * and `.openhub/` are left out as well. Nothing is committed: trees are enough to compare.
 *
 * Every git call has a time limit; when git is missing or a call fails the caller gets
 * `undefined` and simply shows no changes.
 */
export class Snapshots {
  private gitPath: Promise<string | undefined> | undefined;
  private initialized: Promise<boolean> | undefined;
  private readonly dir: string;
  private warned = false;
  /** One git call at a time: two `add -A` on the same index would trip over its lock file. */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly options: {
      storageDir: string;
      cwd: string;
      log: Logger;
      /** An explicit git, for the tests. */
      git?: string;
      timeoutMs?: number;
    },
  ) {
    this.dir = Snapshots.dirFor(options.storageDir, options.cwd);
  }

  static dirFor(storageDir: string, cwd: string): string {
    const key = crypto.createHash('sha256').update(path.resolve(cwd)).digest('hex').slice(0, 16);
    return path.join(storageDir, 'snapshots', key);
  }

  /** OpenHub's repository with the snapshots: only to be read from elsewhere. */
  get repository(): string {
    return this.dir;
  }

  get cwd(): string {
    return this.options.cwd;
  }

  /** A whole home folder or a drive root is too big to snapshot every turn. */
  static usable(cwd: string | undefined): boolean {
    if (!cwd) return false;
    const resolved = path.resolve(cwd);
    if (resolved === path.parse(resolved).root) return false;
    if (resolved === path.resolve(os.homedir())) return false;
    return true;
  }

  /** The last whole snapshot and when it was finished, whoever asked for it. */
  latest: { tree: string; at: number } | undefined;
  private preparing: Promise<void> | undefined;
  /** The tree of the index as it is on disk (its file's stamp): git need not be asked again while that holds. */
  private written: { stamp: string; tree: string } | undefined;

  /**
   * The workspace as it is now: a tree id, or undefined when it could not be taken. Git always
   * looks at every file's date and size again, so the answer never rests on an earlier one.
   */
  async snapshot(timeoutMs = this.options.timeoutMs ?? 20_000): Promise<string | undefined> {
    if (!(await this.init())) return undefined;
    // In one go: another snapshot's `add` in between would make this tree newer than it says.
    const tree = await this.exclusive(() => this.take(timeoutMs));
    if (tree) {
      this.latest = { tree, at: Date.now() };
      // Also when git was not asked for the tree again: the weekly clean-up keeps what is noted here.
      noteSnapshot(this.dir, tree);
    }
    return tree;
  }

  /**
   * Read what changed since the last snapshot ahead of time, so the one a message waits for has
   * little left to do. It is only that: the message still takes its own. One at a time, with a
   * longer limit, as nobody waits for it.
   */
  prepare(): Promise<void> {
    this.preparing ??= this.snapshot(PREPARE_TIMEOUT_MS)
      .then(
        () => undefined,
        () => undefined,
      )
      .finally(() => (this.preparing = undefined));
    return this.preparing;
  }

  /** The first snapshot was cut off: the next one keeps what it had time for. */
  private packCut = false;

  /**
   * The very first snapshot holds every file of the project. As one file each they take git on
   * Windows many times longer than on Linux, so they go into a single pack: that is what git does
   * with files over `core.bigFileThreshold`. Later snapshots hold a few files and stay as they are.
   */
  private async addArgs(): Promise<string[]> {
    const add = ['add', '-A', '--ignore-errors', '.'];
    return this.packCut || (await this.stamp()) ? add : ['-c', 'core.bigFileThreshold=1', ...add];
  }

  private async take(timeoutMs: number): Promise<string | undefined> {
    const until = Date.now() + timeoutMs;
    const args = await this.addArgs();
    let add = await this.run(args, { timeoutMs });
    // Another window on the same folder is taking a snapshot: wait for it. A lock left behind by a
    // git that is gone (VS Code closed in the middle) is removed, or every snapshot would fail from now on.
    // The lock can also be gone again by the time we look: git was refused by it all the same, so that
    // counts too, but only a few times, as a folder git may not write to is refused with the same words.
    let gone = 0;
    while (add.code !== 0 && !add.cut && ((await this.locked()) || (add.stderr.includes('index.lock') && gone++ < 5)) && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 100));
      add = await this.run(await this.addArgs(), { timeoutMs: Math.max(1000, until - Date.now()) });
    }
    // 1: some file could not be read and was left out (--ignore-errors), the rest is there. Anything
    // else (cut off by the time limit, a fatal error) leaves the index as it was before: its tree
    // would be an old picture of the workspace, and an Undo from it would take the user's work back.
    if (add.code !== 0 || add.cut) this.fail('add', add.cut ? `cut off after ${timeoutMs} ms` : add.stderr);
    if (add.cut) {
      await fs.rm(path.join(this.dir, 'index.lock'), { force: true }).catch(() => undefined);
      if (args[0] === '-c') {
        this.packCut = true;
        await this.dropCutPacks();
      }
    }
    if (add.cut || (add.code !== 0 && add.code !== 1)) return undefined;
    const before = await this.stamp();
    if (before && this.written?.stamp === before) return this.written.tree;
    const tree = await this.run(['write-tree'], {});
    if (tree.code !== 0) return this.fail('write-tree', tree.stderr);
    const id = tree.stdout.toString('utf8').trim();
    if (!/^[0-9a-f]{40,64}$/.test(id)) return undefined;
    // Remembered only when the index was the same file before and after (another window shares it).
    this.written = before && before === (await this.stamp()) ? { stamp: before, tree: id } : undefined;
    return id;
  }

  /** What a pack that was cut off leaves behind; git itself would keep it until the next clean-up. */
  private async dropCutPacks(): Promise<void> {
    const packs = path.join(this.dir, 'objects', 'pack');
    for (const name of await fs.readdir(packs).catch(() => [] as string[])) if (name.startsWith('tmp_')) await fs.rm(path.join(packs, name), { force: true }).catch(() => undefined);
  }

  /** Tells one version of the index file from another; git replaces the file whenever it writes it. */
  private async stamp(): Promise<string | undefined> {
    const s = await fs.stat(path.join(this.dir, 'index'), { bigint: true }).catch(() => undefined);
    return s && `${s.ino}:${s.size}:${s.mtimeNs}:${s.ctimeNs}`;
  }

  /** Whether another git holds the index. A lock too old to belong to a running one is removed. */
  private async locked(): Promise<boolean> {
    const lock = path.join(this.dir, 'index.lock');
    const s = await fs.stat(lock).catch(() => undefined);
    if (s && Date.now() - s.mtimeMs > STALE_LOCK_MS) await fs.rm(lock, { force: true }).catch(() => undefined);
    return !!s;
  }

  /** What changed from one tree to the other, optionally only under `paths`. */
  async changes(before: string, after: string, paths?: string[]): Promise<FileChange[] | undefined> {
    if (!(await this.init())) return undefined;
    if (before === after) return [];
    const spec = paths && paths.length ? ['--', ...paths.slice(0, 500)] : [];
    const [num, names] = await Promise.all([this.git(['diff-tree', '-r', '-M', '--numstat', '-z', before, after, ...spec]), this.git(['diff-tree', '-r', '-M', '--name-status', '-z', before, after, ...spec])]);
    if (num.code !== 0 || names.code !== 0) return this.fail('diff-tree', num.stderr.toString() + names.stderr.toString());
    return parseDiff(num.stdout.toString('utf8'), names.stdout.toString('utf8'));
  }

  /** A unified diff between two trees under `paths`, cut at `maxChars`. */
  async patch(before: string, after: string, paths: string[], maxChars = 4000): Promise<string | undefined> {
    if (!(await this.init()) || before === after || paths.length === 0) return undefined;
    const r = await this.git(['diff-tree', '-r', '-M', '-p', '--no-color', '--unified=2', before, after, '--', ...paths.slice(0, 500)]);
    if (r.code !== 0) return this.fail('diff-tree -p', r.stderr);
    const text = r.stdout.toString('utf8').trim();
    if (!text) return undefined;
    return text.length > maxChars ? `${text.slice(0, maxChars)}\n… (cut; ${text.length - maxChars} more characters)` : text;
  }

  /** A file's content in a tree, or undefined when the tree has no such file. */
  async show(tree: string, file: string): Promise<Buffer | undefined> {
    if (!(await this.init())) return undefined;
    const r = await this.git(['cat-file', 'blob', `${tree}:${toGitPath(file)}`]);
    return r.code === 0 ? r.stdout : undefined;
  }

  /**
   * Put a file back to how it was in `before`, undoing what happened up to `after`.
   * - The file is still as `after` left it: it is written back (or removed, when `before` had no such file).
   * - The user changed it since: only the agent's lines are taken back (`git merge-file`), the user's stay.
   *   Where the two overlap nothing is written and `conflict` comes back, for the caller to open the diff.
   */
  async restore(file: string, before: string, after: string, remove: (absolute: string) => Promise<void>): Promise<'restored' | 'merged' | 'conflict' | 'failed'> {
    const absolute = path.join(this.options.cwd, file);
    const [was, became, now] = await Promise.all([this.show(before, file), this.show(after, file), readOrUndefined(absolute)]);
    try {
      if (same(now, became)) {
        if (was === undefined) {
          if (now !== undefined) await remove(absolute);
        } else {
          await fs.mkdir(path.dirname(absolute), { recursive: true });
          await fs.writeFile(absolute, was);
        }
        return 'restored';
      }
      // Changed since the turn. A file that the agent created, or that is gone now, or binary: let the user decide.
      if (was === undefined || now === undefined || became === undefined || isBinary(was) || isBinary(became) || isBinary(now)) return 'conflict';
      const merged = await this.merge(now, became, was);
      if (merged === undefined) return 'conflict';
      await fs.writeFile(absolute, merged);
      return 'merged';
    } catch (err) {
      this.options.log.warn(`Snapshots: could not put back ${file}: ${err instanceof Error ? err.message : String(err)}`);
      return 'failed';
    }
  }

  /** current with the change from base to other applied; undefined on a conflict. */
  private async merge(current: Buffer, base: Buffer, other: Buffer): Promise<Buffer | undefined> {
    const tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'openhub-merge-'));
    try {
      const [c, b, o] = ['current', 'base', 'other'].map((n) => path.join(tmp, n));
      await Promise.all([fs.writeFile(c, current), fs.writeFile(b, base), fs.writeFile(o, other)]);
      const r = await this.git(['merge-file', '-p', '-q', c, b, o], { plain: true });
      // Exit code: the number of conflicts (0 = clean), negative on an error.
      return r.code === 0 ? r.stdout : undefined;
    } finally {
      await fs.rm(tmp, { recursive: true, force: true }).catch(() => undefined);
    }
  }

  private init(): Promise<boolean> {
    this.initialized ??= this.setUp();
    return this.initialized;
  }

  private async setUp(): Promise<boolean> {
    this.gitPath ??= this.options.git ? Promise.resolve(this.options.git) : findExecutable('git');
    const git = await this.gitPath;
    if (!git) {
      this.options.log.info('Snapshots: git was not found, so the chat cannot show which files a turn changed.');
      return false;
    }
    try {
      await fs.mkdir(this.dir, { recursive: true });
      const exists = await fs
        .stat(path.join(this.dir, 'HEAD'))
        .then(() => true)
        .catch(() => false);
      if (!exists) {
        // No template: its sample hooks are a dozen files nobody needs, and slow to write on Windows.
        const r = await this.git(['init', '-q', '--template='], { bare: true });
        if (r.code !== 0) {
          this.fail('init', r.stderr);
          return false;
        }
      }
      // Written here and not with `git config`: that is one more process for each setting, while the
      // first message waits. What stands last in the file counts.
      const config = path.join(this.dir, 'config');
      if (!(await fs.readFile(config, 'utf8')).includes(CONFIG)) await fs.appendFile(config, `\n${CONFIG}`);
      await fs.mkdir(path.join(this.dir, 'info'), { recursive: true });
      await fs.writeFile(path.join(this.dir, 'info', 'exclude'), 'node_modules/\n.openhub/\n');
      // Files are kept byte for byte, whatever the project's .gitattributes says about line endings:
      // an Undo puts back exactly what was there. An index from before this holds converted files.
      const attributes = path.join(this.dir, 'info', 'attributes');
      if ((await fs.readFile(attributes, 'utf8').catch(() => '')) !== ATTRIBUTES) {
        await fs.rm(path.join(this.dir, 'index'), { force: true });
        await fs.writeFile(attributes, ATTRIBUTES);
      }
      return true;
    } catch (err) {
      this.fail('set up', err instanceof Error ? err.message : String(err));
      return false;
    }
  }

  private fail(what: string, stderr: Buffer | string): undefined {
    if (!this.warned) {
      this.warned = true;
      this.options.log.warn(`Snapshots: git ${what} failed: ${stderr.toString().trim().slice(0, 300)}`);
    }
    return undefined;
  }

  private git(args: string[], opts: { timeoutMs?: number; bare?: boolean; plain?: boolean } = {}): Promise<{ code: number | null; stdout: Buffer; stderr: Buffer }> {
    return this.exclusive(() => this.run(args, opts));
  }

  private exclusive<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(job);
    this.chain = run.catch(() => undefined);
    return run;
  }

  /** `cut`: the time limit ended it, whatever its exit code says (on Windows a killed process ends with 1). */
  private async run(args: string[], opts: { timeoutMs?: number; bare?: boolean; plain?: boolean }): Promise<{ code: number | null; stdout: Buffer; stderr: Buffer; cut?: boolean }> {
    const git = await this.gitPath;
    if (!git) return { code: -1, stdout: Buffer.alloc(0), stderr: Buffer.from('git not found') };
    // The user's GIT_* variables (a GIT_DIR or GIT_INDEX_FILE from a hook or a terminal) must not redirect us.
    const env: NodeJS.ProcessEnv = {};
    for (const [k, v] of Object.entries(process.env)) if (!k.toUpperCase().startsWith('GIT_')) env[k] = v;
    env.GIT_OPTIONAL_LOCKS = '0';
    env.GIT_TERMINAL_PROMPT = '0';
    const full = opts.plain ? args : opts.bare ? ['--git-dir', this.dir, ...args] : ['--git-dir', this.dir, '--work-tree', this.options.cwd, ...args];
    return new Promise((resolve) => {
      let child: ReturnType<typeof spawnCli>;
      try {
        child = spawnCli(git, full, { cwd: this.options.cwd, env });
      } catch (err) {
        resolve({ code: -1, stdout: Buffer.alloc(0), stderr: Buffer.from(String(err)) });
        return;
      }
      const out: Buffer[] = [];
      const errs: Buffer[] = [];
      let cut = false;
      const timer = setTimeout(() => {
        cut = true;
        killTree(child);
      }, opts.timeoutMs ?? 15_000);
      child.stdout.on('data', (d: Buffer) => out.push(d));
      child.stderr.on('data', (d: Buffer) => errs.push(d));
      child.on('error', (err) => {
        clearTimeout(timer);
        resolve({ code: -1, stdout: Buffer.concat(out), stderr: Buffer.from(String(err)) });
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(errs), cut });
      });
      child.stdin.on('error', () => undefined);
      child.stdin.end();
    });
  }
}

function toGitPath(p: string): string {
  return p.split(path.sep).join('/');
}

async function readOrUndefined(file: string): Promise<Buffer | undefined> {
  try {
    return await fs.readFile(file);
  } catch {
    return undefined;
  }
}

function same(a: Buffer | undefined, b: Buffer | undefined): boolean {
  if (a === undefined || b === undefined) return a === b;
  return a.equals(b);
}

function isBinary(b: Buffer): boolean {
  return b.subarray(0, 8000).includes(0);
}
