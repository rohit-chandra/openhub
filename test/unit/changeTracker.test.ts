import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Snapshots } from '../../src/core/snapshots';
import type { ChangesState } from '../../src/shared/changes';
import type { ChatMessage } from '../../src/shared/types';
import { ChangeTracker } from '../../src/ui/changeTracker';

/** Windows starts git several times slower, on CI most of all: every wait here is longer there. */
const SLOWER = process.platform === 'win32' ? 8 : 1;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms * SLOWER));

/** Without a repository of its own the folder counts as one only when the temp folder happens to be inside one. */
const plain = existsSync(path.join(os.tmpdir(), '.git')) ? 'git' : 'folder';
const log = { debug() {}, info() {}, warn() {}, error() {} };
let hasGit = true;
try {
  execFileSync('git', ['--version']);
} catch {
  hasGit = false;
}

describe.skipIf(!hasGit)('ChangeTracker: never a wrong Undo', { timeout: 60_000 }, () => {
  let root: string;
  let cwd: string;
  let view: ChangesState | undefined;
  let tracker: ChangeTracker;
  /** Makes the next snapshots take this long before git looks at the files. */
  let slow: number[];
  /** The next snapshots are too late for the message, for certain; all others are waited for, however slow the computer. */
  const late = (...ms: number[]) => {
    slow = ms;
    tracker.waitMs = 300 * SLOWER;
  };
  const inTime = () => (tracker.waitMs = 30_000);
  const file = (f: string) => path.join(cwd, f);
  const write = (f: string, s: string) => writeFileSync(file(f), s);
  const user = (id: string): ChatMessage => ({ id, sessionId: 's', role: 'user', createdAt: 0, parts: [] });

  beforeEach(async () => {
    root = mkdtempSync(path.join(os.tmpdir(), 'oh-tracker-'));
    cwd = path.join(root, 'work');
    mkdirSync(cwd);
    view = undefined;
    slow = [];
    const real = Snapshots.prototype.snapshot;
    vi.spyOn(Snapshots.prototype, 'snapshot').mockImplementation(async function (this: Snapshots, ms?: number) {
      const wait = slow.shift() ?? 0;
      if (wait) await sleep(wait);
      return real.call(this, ms);
    });
    tracker = new ChangeTracker({ log, storageDir: path.join(root, 'storage'), cwd: () => cwd, openDiff: async () => undefined, deleteFile: async (f) => rmSync(f), reviewStatus: () => undefined, notify: () => undefined, changed: (_e, _s, c) => (view = c), turnNumber: () => 1 });
    inTime();
    await tracker.show('direct', 's');
  });
  afterEach(async () => {
    vi.restoreAllMocks();
    // Not the `Sync` one: it would hold up a late snapshot that is still writing here.
    await rm(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  it('a snapshot that came after the agent began is no baseline: the turn says so and offers no Undo', async () => {
    write('a.ts', 'mine\n');
    mkdirSync(file('.git'));
    late(600);
    await tracker.begin('direct', 's', []);
    write('a.ts', 'mine\nagent, early\n');
    await sleep(600); // the late snapshot is done now, with the agent's line in it
    write('a.ts', 'mine\nagent, early\nagent, later\n');
    expect(await tracker.beforeOf('direct', 's')).toBeUndefined();
    await tracker.end('direct', 's', async () => [user('u1')]);
    expect(view!.turns).toMatchObject([{ turnId: 'u1', files: [], untracked: 'git' }]);
    expect(view!.session).toEqual([]);
    await tracker.undo('u1');
    await tracker.undo(undefined);
    expect(readFileSync(file('a.ts'), 'utf8')).toBe('mine\nagent, early\nagent, later\n');
  });

  it('says nothing when a late turn changed no file, and tells a folder without git apart', async () => {
    write('a.ts', '1\n');
    await tracker.begin('direct', 's', []);
    await tracker.end('direct', 's', async () => [user('u0')]);
    late(500);
    await tracker.begin('direct', 's', [user('u0')]);
    await tracker.end('direct', 's', async () => [user('u0'), user('u1')]);
    expect(view).toBeUndefined();
    late(500);
    await tracker.begin('direct', 's', [user('u0'), user('u1')]);
    write('a.ts', '2\n');
    await tracker.end('direct', 's', async () => [user('u0'), user('u1'), user('u2')]);
    expect(view!.turns).toMatchObject([{ turnId: 'u2', untracked: plain }]);
  });

  it("a turn whose closing snapshot was overtaken by the next message does not claim that turn's edits", async () => {
    write('a.ts', '1\n');
    await tracker.begin('direct', 's', []);
    write('a.ts', '2\n');
    late(900, 900);
    const ending = tracker.end('direct', 's', async () => [user('u1')]);
    await tracker.begin('direct', 's', [user('u1')]); // leaves after 300 ms
    write('b.ts', 'made by the second turn\n');
    await ending;
    expect(view!.turns.map((t) => [t.turnId, t.files.length, t.untracked])).toEqual([['u1', 0, plain]]);
  });

  it('keeps an untracked turn out of what the session as a whole takes back', async () => {
    write('a.ts', '1\n');
    await tracker.begin('direct', 's', []);
    write('a.ts', '2\n');
    await tracker.end('direct', 's', async () => [user('u1')]);
    late(500);
    await tracker.begin('direct', 's', [user('u1')]);
    write('b.ts', 'untracked\n');
    await tracker.end('direct', 's', async () => [user('u1'), user('u2')]);
    expect(view!.session.map((f) => f.path)).toEqual(['a.ts']);
    await tracker.undo(undefined);
    expect(readFileSync(file('a.ts'), 'utf8')).toBe('1\n');
    expect(readFileSync(file('b.ts'), 'utf8')).toBe('untracked\n');
  });

  it('uses the snapshot started with Enter as the baseline, and prepares without becoming one', async () => {
    write('a.ts', '1\n');
    tracker.prepare('direct', 's');
    await sleep(200);
    // Written after the preparation and before Enter: the user's, not the agent's.
    write('a.ts', 'user\n');
    const early = tracker.start('direct', 's');
    await early!.tree;
    const taken = vi.mocked(Snapshots.prototype.snapshot).mock.calls.length;
    await tracker.begin('direct', 's', [], early);
    expect(vi.mocked(Snapshots.prototype.snapshot).mock.calls.length).toBe(taken);
    write('a.ts', 'agent\n');
    await tracker.end('direct', 's', async () => [user('u1')]);
    await tracker.undo('u1');
    expect(readFileSync(file('a.ts'), 'utf8')).toBe('user\n');
  });
});
