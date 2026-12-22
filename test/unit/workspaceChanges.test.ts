import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { WorkspaceChanges } from '../../src/shared/protocol';
import { WorkspaceChangesReader, parseStatus } from '../../src/ui/workspaceChanges';

const made: string[] = [];
const folder = () => {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'ohub-uncommitted-')));
  made.push(dir);
  return dir;
};
afterEach(() => made.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', '-c', 'core.autocrlf=false', ...args], { cwd, stdio: 'pipe' });
const repo = () => {
  const dir = folder();
  git(dir, 'init', '-q');
  mkdirSync(path.join(dir, 'pkg'));
  writeFileSync(path.join(dir, 'a.txt'), 'one\ntwo\n');
  writeFileSync(path.join(dir, 'pkg', 'b.txt'), 'b\n');
  git(dir, 'add', '-A');
  git(dir, 'commit', '-qm', 'first');
  return dir;
};
const log = { info() {}, warn() {}, error() {}, debug() {} };

function reader(cwd: string | undefined, o: { wanted?: () => boolean; git?: string } = {}) {
  const said: (WorkspaceChanges | undefined)[] = [];
  let next: (() => void) | undefined;
  const r = new WorkspaceChangesReader({ log, cwd: () => cwd, wanted: o.wanted ?? (() => true), git: o.git, changed: (c) => (said.push(c), next?.()) });
  const read = async () => {
    const got = new Promise<void>((resolve) => (next = resolve));
    r.shown(0);
    await got;
    return said[said.length - 1];
  };
  return { r, said, read };
}

describe('uncommitted changes of the folder', () => {
  it('counts changed, staged and new files with their lines, and nothing when all is committed', async () => {
    const dir = repo();
    const { r, read } = reader(dir);
    expect(await read()).toBeUndefined();
    writeFileSync(path.join(dir, 'a.txt'), 'one\n2\nthree\n');
    writeFileSync(path.join(dir, 'pkg', 'b.txt'), 'B\n');
    git(dir, 'add', 'pkg/b.txt');
    mkdirSync(path.join(dir, 'new dir'));
    writeFileSync(path.join(dir, 'new dir', 'ü c.txt'), 'x\ny');
    writeFileSync(path.join(dir, 'pic.bin'), Buffer.from([1, 0, 10, 10]));
    expect(await read()).toEqual({ files: 4, added: 5, removed: 2 });
    r.dispose();
  });

  it('counts only below the open folder, and leaves the index alone', async () => {
    const dir = repo();
    writeFileSync(path.join(dir, 'a.txt'), 'changed\n');
    writeFileSync(path.join(dir, 'pkg', 'new.txt'), '1\n2\n');
    const { r, read } = reader(path.join(dir, 'pkg'));
    expect(await read()).toEqual({ files: 1, added: 2, removed: 0 });
    r.dispose();
  });

  it('counts the files of a repository without a commit', async () => {
    const dir = folder();
    git(dir, 'init', '-q');
    writeFileSync(path.join(dir, 'a.txt'), 'x\n');
    const { r, read } = reader(dir);
    expect(await read()).toEqual({ files: 1 });
    r.dispose();
  });

  it('says nothing without a repository, without git, for the home folder and without a folder', async () => {
    const plain = folder();
    writeFileSync(path.join(plain, 'a.txt'), 'x');
    for (const [cwd, bin] of [[plain, undefined], [repo(), path.join(plain, 'no-such-git')], [os.homedir(), undefined], [path.parse(plain).root, undefined], [undefined, undefined]] as const) {
      const { r, read } = reader(cwd, { git: bin });
      expect(await read()).toBeUndefined();
      r.dispose();
    }
  });

  it('is not read while nobody would see it, nor again and again where there is no repository', async () => {
    const hidden = reader(repo(), { wanted: () => false });
    hidden.r.shown(0);
    const plain = reader(folder());
    await plain.read();
    plain.r.touched(0);
    await new Promise((r) => setTimeout(r, 150));
    expect(hidden.said).toEqual([]);
    expect(plain.said).toHaveLength(1);
    hidden.r.dispose();
    plain.r.dispose();
  });

  it('reads the old name of a renamed file as part of the same file', () => {
    expect(parseStatus('R  new.ts\0old.ts\0?? a b.ts\0 M c.ts\0')).toEqual({ files: 3, fresh: ['a b.ts'] });
    expect(parseStatus('')).toEqual({ files: 0, fresh: [] });
  });
});
