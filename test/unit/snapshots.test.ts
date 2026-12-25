import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Snapshots } from '../../src/core/snapshots';
import { parseDiff, sessionReview, splitPath, toReview, totals } from '../../src/shared/changes';

const log = { debug() {}, info() {}, warn() {}, error() {} };

describe('parseDiff', () => {
  it('reads counts, statuses and renames from -z output', () => {
    const numstat = ['3\t1\tsrc/a.ts', '0\t0\t', 'old.ts', 'new.ts', '-\t-\tlogo.png', '5\t0\tadded.ts', '0\t7\tgone.ts', ''].join('\0');
    const names = ['M', 'src/a.ts', 'R100', 'old.ts', 'new.ts', 'M', 'logo.png', 'A', 'added.ts', 'D', 'gone.ts', ''].join('\0');
    expect(parseDiff(numstat, names)).toEqual([
      { path: 'src/a.ts', status: 'M', added: 3, removed: 1 },
      { path: 'new.ts', oldPath: 'old.ts', status: 'R', added: 0, removed: 0 },
      { path: 'logo.png', status: 'M', added: 0, removed: 0, binary: true },
      { path: 'added.ts', status: 'A', added: 5, removed: 0 },
      { path: 'gone.ts', status: 'D', added: 0, removed: 7 },
    ]);
  });
  it('handles empty output', () => {
    expect(parseDiff('', '')).toEqual([]);
  });
});

describe('changes helpers', () => {
  const turn = (id: string, files: string[], review: Record<string, 'kept' | 'undone'> = {}) => ({ turnId: id, files: files.map((p) => ({ path: p, status: 'M' as const, added: 2, removed: 1 })), review, at: 0 });
  it('sums, splits and lists what is left to review', () => {
    expect(totals(turn('t', ['a', 'b']).files)).toEqual({ added: 4, removed: 2 });
    expect(splitPath('src/x/vat.ts')).toEqual({ name: 'vat.ts', dir: 'src/x' });
    expect(splitPath('README.md')).toEqual({ name: 'README.md', dir: '' });
    expect(toReview(turn('t', ['a', 'b'], { a: 'kept' })).map((f) => f.path)).toEqual(['b']);
  });
  it('marks a session file only when every turn that touched it was reviewed', () => {
    const turns = [turn('t1', ['a']), turn('t2', ['a', 'b'], { a: 'kept', b: 'undone' })];
    expect(sessionReview(turns, 'a')).toEqual({ turns: ['t1', 't2'], review: undefined });
    expect(sessionReview(turns, 'b')).toEqual({ turns: ['t2'], review: 'undone' });
  });
});

let hasGit = true;
try {
  execFileSync('git', ['--version']);
} catch {
  hasGit = false;
}

describe.skipIf(!hasGit)('Snapshots', () => {
  let root: string;
  let work: string;
  let snaps: Snapshots;
  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'openhub-snap-'));
    work = path.join(root, 'work');
    await fs.mkdir(work);
    snaps = new Snapshots({ storageDir: path.join(root, 'storage'), cwd: work, log, git: 'git' });
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const write = (f: string, s: string) => fs.mkdir(path.dirname(path.join(work, f)), { recursive: true }).then(() => fs.writeFile(path.join(work, f), s));
  const read = (f: string) => fs.readFile(path.join(work, f), 'utf8');

  it('finds what changed between two snapshots, honours .gitignore and leaves no trace in the folder', async () => {
    await write('src/vat.ts', 'a\nb\nc\n');
    await write('old.txt', 'keep me\n');
    await write('.gitignore', 'dist/\n');
    await write('dist/out.js', 'x');
    await write('node_modules/x/index.js', 'x');
    const before = await snaps.snapshot();
    expect(before).toMatch(/^[0-9a-f]{40}/);
    await write('src/vat.ts', 'a\nB\nc\nd\n');
    await write('test/new.test.ts', '1\n2\n');
    await fs.rm(path.join(work, 'old.txt'));
    await write('dist/out.js', 'changed');
    const after = (await snaps.snapshot())!;
    const changes = await snaps.changes(before!, after);
    expect(changes).toEqual(
      expect.arrayContaining([
        { path: 'src/vat.ts', status: 'M', added: 2, removed: 1 },
        { path: 'test/new.test.ts', status: 'A', added: 2, removed: 0 },
        { path: 'old.txt', status: 'D', added: 0, removed: 1 },
      ]),
    );
    expect(changes).toHaveLength(3);
    // No .git was created in the user's folder.
    await expect(fs.stat(path.join(work, '.git'))).rejects.toThrow();
    expect((await snaps.show(before!, 'src/vat.ts'))!.toString()).toBe('a\nb\nc\n');
    expect(await snaps.show(before!, 'test/new.test.ts')).toBeUndefined();
  });

  it('leaves the user own repository alone', async () => {
    execFileSync('git', ['init', '-q'], { cwd: work });
    await write('a.txt', '1\n');
    execFileSync('git', ['add', 'a.txt'], { cwd: work });
    const before = await snaps.snapshot();
    await write('a.txt', '2\n');
    await write('b.txt', 'new\n');
    await snaps.snapshot();
    const status = execFileSync('git', ['status', '--porcelain'], { cwd: work }).toString();
    // a.txt is staged as the user left it (A), the snapshot did not stage the edit or b.txt.
    expect(status).toContain('AM a.txt');
    expect(status).toContain('?? b.txt');
    expect(before).toBeTruthy();
  });

  it('puts files back, keeps the user later lines, and refuses on a conflict', async () => {
    await write('f.ts', 'one\ntwo\nthree\nfour\nfive\nsix\n');
    const before = (await snaps.snapshot())!;
    await write('f.ts', 'one\nTWO\nthree\nfour\nfive\nsix\n');
    await write('made.ts', 'new\n');
    const after = (await snaps.snapshot())!;
    const removed: string[] = [];
    const remove = async (p: string) => {
      removed.push(path.basename(p));
      await fs.rm(p);
    };
    // The agent created made.ts: undoing removes it.
    expect(await snaps.restore('made.ts', before, after, remove)).toBe('restored');
    expect(removed).toEqual(['made.ts']);
    // The user edited another line since: only the agent's line goes back.
    await write('f.ts', 'one\nTWO\nthree\nfour\nfive\nSIX (mine)\n');
    expect(await snaps.restore('f.ts', before, after, remove)).toBe('merged');
    expect(await read('f.ts')).toBe('one\ntwo\nthree\nfour\nfive\nSIX (mine)\n');
    // Same line changed by both: nothing is written.
    await write('f.ts', 'one\nTWO\nthree\nfour\nfive\nsix\n');
    const after2 = (await snaps.snapshot())!;
    await write('f.ts', 'one\nTWO and mine\nthree\nfour\nfive\nsix\n');
    expect(await snaps.restore('f.ts', before, after2, remove)).toBe('conflict');
    expect(await read('f.ts')).toBe('one\nTWO and mine\nthree\nfour\nfive\nsix\n');
  });

  const objects = () => {
    const out = execFileSync('git', ['--git-dir', Snapshots.dirFor(path.join(root, 'storage'), work), 'count-objects', '-v']).toString();
    return Object.fromEntries(out.trim().split(/\r?\n/).map((l) => [l.split(': ')[0], Number(l.split(': ')[1])]));
  };

  it('sets its own repository up with one git start, once', async () => {
    const run = vi.spyOn(Snapshots.prototype as unknown as { run(args: string[]): unknown }, 'run');
    await write('a.txt', 'a\n');
    await snaps.snapshot();
    expect(run.mock.calls.map(([args]) => args.find((a) => /^[a-z]+(-[a-z]+)*$/.test(a)))).toEqual(['init', 'add', 'write-tree']);
    run.mockRestore();
    const dir = Snapshots.dirFor(path.join(root, 'storage'), work);
    const get = (k: string) => execFileSync('git', ['--git-dir', dir, 'config', '--get', k]).toString().trim();
    expect(['core.autocrlf', 'core.safecrlf', 'core.quotepath', 'core.longpaths', 'gc.autoDetach'].map(get)).toEqual(['false', 'false', 'false', 'true', 'false']);
    const before = await fs.readFile(path.join(dir, 'config'), 'utf8');
    await new Snapshots({ storageDir: path.join(root, 'storage'), cwd: work, log, git: 'git' }).snapshot();
    expect(await fs.readFile(path.join(dir, 'config'), 'utf8')).toBe(before);
  });

  it('writes the files of the first snapshot into one pack, and later ones one by one', async () => {
    for (let i = 0; i < 40; i++) await write(`src/f${i}.ts`, `export const v = ${i};\n`);
    await write('empty.txt', '');
    const before = (await snaps.snapshot())!;
    // Loose are only the two folders, and an empty file at most.
    expect(objects()).toMatchObject({ packs: 1 });
    expect(objects().count).toBeLessThanOrEqual(3);
    expect(String(await snaps.show(before, 'src/f7.ts'))).toBe('export const v = 7;\n');
    expect(String(await snaps.show(before, 'empty.txt'))).toBe('');
    await write('src/f7.ts', 'export const v = 8;\n');
    const after = (await snaps.snapshot())!;
    expect(objects()).toMatchObject({ packs: 1 });
    expect(await snaps.changes(before, after)).toEqual([{ path: 'src/f7.ts', status: 'M', added: 1, removed: 1 }]);
    expect(await snaps.patch(before, after, ['src/f7.ts'])).toContain('+export const v = 8;');
    // Another window with the same folder starts from the index that is there.
    const second = new Snapshots({ storageDir: path.join(root, 'storage'), cwd: work, log, git: 'git' });
    expect(await second.snapshot()).toBe(after);
    expect(objects()).toMatchObject({ packs: 1 });
  });

  it('puts line endings back as they were, whatever .gitattributes says, also after an update of OpenHub', async () => {
    await write('.gitattributes', '* text=auto eol=lf\n');
    await write('win.txt', 'one\r\ntwo\r\n');
    await snaps.snapshot();
    // As older versions left it: the file converted, and no attributes of our own.
    const dir = Snapshots.dirFor(path.join(root, 'storage'), work);
    await fs.rm(path.join(dir, 'info', 'attributes'));
    await fs.rm(path.join(dir, 'index'));
    execFileSync('git', ['--git-dir', dir, '--work-tree', work, 'add', '-A', '.'], { cwd: work, stdio: 'ignore' });
    snaps = new Snapshots({ storageDir: path.join(root, 'storage'), cwd: work, log, git: 'git' });
    const before = (await snaps.snapshot())!;
    await write('win.txt', 'one\r\ntwo\r\nthree\r\n');
    const after = (await snaps.snapshot())!;
    expect(await snaps.changes(before, after)).toEqual([{ path: 'win.txt', status: 'M', added: 1, removed: 0 }]);
    expect(await snaps.restore('win.txt', before, after, (f) => fs.rm(f))).toBe('restored');
    expect(await read('win.txt')).toBe('one\r\ntwo\r\n');
  });

  it('writes a short patch of what changed', async () => {
    await write('a.ts', 'x\n');
    const a = (await snaps.snapshot())!;
    await write('a.ts', 'y\n');
    const b = (await snaps.snapshot())!;
    const p = await snaps.patch(a, b, ['a.ts']);
    expect(p).toContain('-x');
    expect(p).toContain('+y');
    expect(await snaps.patch(a, b, ['other.ts'])).toBeUndefined();
  });

  it('gives no snapshot at all when git was cut off, instead of the tree from before', async () => {
    await write('a.ts', 'one\n');
    expect(await snaps.snapshot()).toBeTruthy();
    await write('a.ts', 'my own edit\n');
    // The time limit is over before git starts: its index still says "one".
    const cut = await snaps.snapshot(1);
    // A very fast git may still be done in time: then it has to be the workspace as it is now, never the tree from before.
    if (cut !== undefined) expect((await snaps.show(cut, 'a.ts'))!.toString()).toBe('my own edit\n');
    // And the next one is right again: no lock of the ended git is in the way.
    const now = (await snaps.snapshot())!;
    expect((await snaps.show(now, 'a.ts'))!.toString()).toBe('my own edit\n');
  });

  it('waits while another window holds the index, and removes a lock nobody holds any more', async () => {
    await write('a.ts', 'one\n');
    await snaps.snapshot();
    const store = path.join(root, 'storage', 'snapshots');
    const lock = path.join(store, (await fs.readdir(store))[0], 'index.lock');
    await write('a.ts', 'two\n');
    await fs.writeFile(lock, '');
    setTimeout(() => void fs.rm(lock), 400);
    expect((await snaps.show((await snaps.snapshot())!, 'a.ts'))!.toString()).toBe('two\n');
    // A lock left by a window that was closed in the middle of a snapshot, an hour ago.
    await write('a.ts', 'three\n');
    await fs.writeFile(lock, '');
    const old = new Date(Date.now() - 3600_000);
    await fs.utimes(lock, old, old);
    expect((await snaps.show((await snaps.snapshot())!, 'a.ts'))!.toString()).toBe('three\n');
    // One held for longer than a snapshot may take: none, not an old one.
    await write('a.ts', 'four\n');
    await fs.writeFile(lock, '');
    expect(await snaps.snapshot(300)).toBeUndefined();
  });

  it('tries again when the other window let go of the index right after git was refused', async () => {
    await write('a.ts', 'one\n');
    await snaps.snapshot();
    const store = path.join(root, 'storage', 'snapshots');
    const lock = path.join(store, (await fs.readdir(store))[0], 'index.lock');
    await write('a.ts', 'two\n');
    await fs.writeFile(lock, '');
    // The real git is refused by the lock, which is gone by the time OpenHub looks for it.
    const inner = snaps as unknown as { run(args: string[], opts: object): Promise<{ code: number | null }> };
    const run = inner.run.bind(snaps);
    const adds: (number | null)[] = [];
    inner.run = async (args, opts) => {
      const r = await run(args, opts);
      if (args[0] === 'add') {
        adds.push(r.code);
        await fs.rm(lock, { force: true });
      }
      return r;
    };
    const tree = await snaps.snapshot();
    expect(adds).toEqual([128, 0]);
    expect(tree).toBeTruthy();
    expect((await snaps.show(tree!, 'a.ts'))!.toString()).toBe('two\n');
  });

  it('never answers from an earlier snapshot: every change shows, also after preparing and with another window', async () => {
    const other = new Snapshots({ storageDir: path.join(root, 'storage'), cwd: work, log, git: 'git' });
    const text = async (s: Snapshots) => (await snaps.show((await s.snapshot())!, 'a.ts'))!.toString();
    await write('a.ts', '0');
    await snaps.prepare();
    for (let i = 1; i <= 6; i++) {
      // Same length, so only its date tells git; some of them seen first by the other window.
      await write('a.ts', String(i));
      if (i % 2) expect(await text(other)).toBe(String(i));
      expect(await text(snaps)).toBe(String(i));
      expect(await text(snaps)).toBe(String(i));
      if (i === 4) await snaps.prepare();
    }
    // Back to an earlier content: the same tree as then.
    const six = await snaps.snapshot();
    await write('b.ts', 'x');
    expect(await snaps.snapshot()).not.toBe(six);
    await fs.rm(path.join(work, 'b.ts'));
    expect(await snaps.snapshot()).toBe(six);
  });

  it('refuses a home folder or a drive root', () => {
    expect(Snapshots.usable(os.homedir())).toBe(false);
    expect(Snapshots.usable(path.parse(process.cwd()).root)).toBe(false);
    expect(Snapshots.usable(undefined)).toBe(false);
    expect(Snapshots.usable(work)).toBe(true);
  });
});
