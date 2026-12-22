import { execFileSync } from 'node:child_process';
import { mkdtempSync, promises as fs, readdirSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanSnapshots } from '../../src/core/snapshotCleanup';
import { Snapshots } from '../../src/core/snapshots';

const log = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
let root: string;
let work: string;
let storageDir: string;
let dir: string;
let snaps: Snapshots;
beforeEach(async () => {
  root = mkdtempSync(path.join(os.tmpdir(), 'ochub-clean-'));
  work = path.join(root, 'work');
  storageDir = path.join(root, 'storage');
  await fs.mkdir(work, { recursive: true });
  dir = Snapshots.dirFor(storageDir, work);
  snaps = new Snapshots({ storageDir, cwd: work, log, git: 'git' });
});
afterEach(() => fs.rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));

const take = async (text: string) => {
  await fs.writeFile(path.join(work, 'a.txt'), text);
  return (await snaps.snapshot())!;
};
const has = (tree: string) => {
  try {
    execFileSync('git', ['--git-dir', dir, 'cat-file', 'blob', `${tree}:a.txt`], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
};
const changes = async (engine: string, id: string, before: string, after: string) => {
  const file = path.join(storageDir, 'changes', engine, `${id}.json`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, JSON.stringify({ v: 1, turns: [{ turnId: 't', files: [], review: {}, before, after }], session: [], span: {}, lastAfter: after }));
  return file;
};
/** Everything so far was taken a month ago. */
const age = async () => {
  const old = new Date(Date.now() - 30 * 86_400_000);
  for (const f of readdirSync(dir, { recursive: true }) as string[]) await fs.utimes(path.join(dir, f), old, old);
  await fs.writeFile(path.join(dir, 'openhub-recent'), (await fs.readFile(path.join(dir, 'openhub-recent'), 'utf8')).replace(/^\d+/gm, String(+old)));
};
const clean = () => cleanSnapshots({ storageDir, dir, log, git: 'git', force: true });

describe('cleaning up old snapshots', () => {
  it('removes old ones nothing names, keeps what an Undo needs, and Undo still works', async () => {
    const before = await take('before');
    const after = await take('after');
    const orphan = await take('nobody needs this');
    await changes('opencode', 's1', before, after);
    await take('now');
    await new Promise((r) => setTimeout(r, 50));
    await age();
    expect(await clean()).toBe(true);
    expect([has(before), has(after), has(orphan)]).toEqual([true, true, false]);
    await fs.writeFile(path.join(work, 'a.txt'), 'after');
    expect(await snaps.restore('a.txt', before, after, async () => undefined)).toBe('restored');
    expect(await fs.readFile(path.join(work, 'a.txt'), 'utf8')).toBe('before');
    // And again: the refs of the first time are reused, or dropped with their session.
    await fs.rm(path.join(storageDir, 'changes'), { recursive: true });
    await take('later');
    await new Promise((r) => setTimeout(r, 50));
    await age();
    expect(await clean()).toBe(true);
    expect(has(before)).toBe(false);
  });

  it('keeps one taken lately although its files are old: a turn may have just started from it', async () => {
    const first = await take('old content');
    await take('something else');
    await new Promise((r) => setTimeout(r, 50));
    await age();
    await fs.appendFile(path.join(dir, 'openhub-recent'), `${Date.now()} ${first}\n`);
    await clean();
    expect(has(first)).toBe(true);
  });

  it('removes nothing when a list of changes cannot be read', async () => {
    const orphan = await take('x');
    const file = await changes('opencode', 's1', orphan, orphan);
    await fs.writeFile(file, '{"v":1,"turns":[{"bef');
    await take('y');
    await age();
    expect(await clean()).toBe(false);
    expect(has(orphan)).toBe(true);
  });

  it('lets go of the changes of sessions OpenHub has deleted, and only of those', async () => {
    const t = await take('x');
    const gone = await changes('codex', 'deleted', t, t);
    const kept = await changes('codex', 'cli_kept', t, t);
    const theirs = await changes('opencode', 'theirs', t, t);
    await fs.mkdir(path.join(storageDir, 'sessions', 'codex'), { recursive: true });
    await fs.writeFile(path.join(storageDir, 'sessions', 'codex', 'index.json'), JSON.stringify({ version: 2, sessions: [{ scope: '/elsewhere', info: { id: 'cli:kept' } }] }));
    await clean();
    await expect(fs.stat(gone)).rejects.toThrow();
    await fs.stat(kept);
    await fs.stat(theirs);
  });

  it('runs at most once a week, and not the first time', async () => {
    await take('x');
    const go = (now = Date.now()) => cleanSnapshots({ storageDir, dir, log, git: 'git', now });
    expect(await go()).toBe(false);
    expect(await go()).toBe(false);
    expect(await go(Date.now() + 8 * 86_400_000)).toBe(true);
    expect(await go(Date.now() + 9 * 86_400_000)).toBe(false);
  });
});
