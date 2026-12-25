import { execFileSync } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Worktrees } from '../../src/core/worktrees';
import type { WorktreeInfo } from '../../src/shared/worktree';

const log = { debug() {}, info() {}, warn() {}, error() {} };
let hasGit = true;
try {
  execFileSync('git', ['--version']);
} catch {
  hasGit = false;
}

describe.skipIf(!hasGit)('what a worktree changed, with real git', () => {
  let root: string;
  let trees: Worktrees;
  let wt: WorktreeInfo;
  /** Every git call on the worktree: its first word and how it ended. */
  let calls: [string, number | null][];
  let adding: number;
  let mostAdding: number;

  beforeEach(async () => {
    root = await fs.mkdtemp(path.join(os.tmpdir(), 'openhub-wt-'));
    const cwd = path.join(root, 'app');
    await fs.mkdir(cwd);
    const git = (...args: string[]) => execFileSync('git', args, { cwd });
    git('init', '-q', '-b', 'main');
    git('config', 'user.email', 'test@example.com');
    git('config', 'user.name', 'Test');
    await fs.writeFile(path.join(cwd, 'a.txt'), 'a\n');
    git('add', '.');
    git('commit', '-qm', 'first');
    trees = new Worktrees({ log });
    wt = await trees.add({ cwd, title: 'Counting', fallback: 'x', engine: 'direct', sessionId: 's' });
    calls = [];
    adding = mostAdding = 0;
    const real = trees.git.bind(trees);
    trees.git = async (dir, args, ms) => {
      if (args[0] === 'add') mostAdding = Math.max(mostAdding, ++adding);
      const r = await real(dir, args, ms);
      if (args[0] === 'add') adding--;
      calls.push([args[0], r.code]);
      return r;
    };
    for (let i = 0; i < 20; i++) await fs.writeFile(path.join(wt.path, `new${i}.txt`), 'x\n');
  });
  afterEach(async () => {
    await fs.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });
  const lockFile = () => path.join(execFileSync('git', ['rev-parse', '--absolute-git-dir'], { cwd: wt.path }).toString().trim(), 'index.lock');

  it('is counted by two at the same moment without one shutting the other out', async () => {
    // The controller and a comparison both count when an agent's turn ends.
    const both = await Promise.all([trees.stats(wt), trees.stats(wt), trees.changedFiles(wt)]);
    expect([both[0].files, both[1].files, both[2].length]).toEqual([20, 20, 20]);
    expect(mostAdding).toBe(1);
    expect(calls.filter(([, code]) => code !== 0)).toEqual([]);
  });

  it('waits for a command of the agent that still holds the index', async () => {
    const lock = lockFile();
    await fs.writeFile(lock, '');
    const count = trees.stats(wt);
    await new Promise((r) => setTimeout(r, 400));
    await fs.rm(lock);
    expect((await count).files).toBe(20);
  });

  it('says that it could not count, instead of "nothing changed"', async () => {
    trees.git = async () => ({ code: 128, stdout: '', stderr: 'fatal: disk full' });
    await expect(trees.stats(wt)).rejects.toThrow('disk full');
    await expect(trees.changedFiles(wt)).rejects.toThrow('disk full');
  });
});
