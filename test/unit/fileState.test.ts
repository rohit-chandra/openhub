import { mkdtempSync, promises as fs, readdirSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FOLDER_GONE_DAYS, FileState, dropDeletedFolders } from '../../src/core/fileState';
import { UsageLedger, folderScopedState } from '../../src/core/usageLedger';
import { MemoryStore } from '../helpers/context';

class Memento extends MemoryStore {
  keys = () => [...this.data.keys()];
}

let root: string;
let base: Memento;
const store = () => new FileState(path.join(root, 'state'), base);
const files = () => {
  try {
    return readdirSync(path.join(root, 'state'));
  } catch {
    return [];
  }
};
beforeEach(() => {
  root = mkdtempSync(path.join(os.tmpdir(), 'ochub-state-'));
  base = new Memento();
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const DRAFTS = 'folder:/work/app:drafts';
const USAGE = 'opencodeHub.usage.v1';

describe('large values in files of their own', () => {
  it('keeps the usage of an earlier version, and takes it out of VS Code\'s storage once it is on disk', async () => {
    const usage = { input: 5, output: 7, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 };
    const record = (l: UsageLedger, messageId: string) => l.record({ engine: 'codex', sessionId: 's', messageId, model: { providerId: 'p', modelId: 'm' }, usage });
    const old = new UsageLedger(base);
    record(old, 'm1');
    await old.flush();
    expect(base.get(USAGE)).toBeDefined();

    const state = store();
    const ledger = new UsageLedger(state);
    expect(ledger.summary().total.output).toBe(7);
    record(ledger, 'm2');
    await ledger.flush();
    expect(base.get(USAGE)).toBeUndefined();
    expect(new UsageLedger(store()).summary().total.output).toBe(14);
  });

  it('moves the rest out at the start, and leaves small values where they are', async () => {
    base.update(DRAFTS, { a: { text: 'unsent', at: 1 } });
    base.update('folder:/work/app:engine', 'codex');
    const state = store();
    await state.moveOut();
    expect(base.keys()).toEqual(['folder:/work/app:engine']);
    const project = folderScopedState(store(), undefined, () => '/work/app');
    expect(project.get('drafts')).toEqual({ a: { text: 'unsent', at: 1 } });
    expect(project.get('engine')).toBe('codex');
  });

  it('the last of many quick changes is what is kept, also when a file cannot be written', async () => {
    const state = store();
    for (let i = 0; i < 50; i++) void state.update(DRAFTS, { i });
    await state.flush();
    expect(store().get(DRAFTS)).toEqual({ i: 49 });
    expect(files()).toHaveLength(1);

    rmSync(path.join(root, 'state'), { recursive: true });
    await fs.writeFile(path.join(root, 'state'), 'a file where the folder should be');
    await state.update(DRAFTS, { i: 'kept' });
    expect(base.get(DRAFTS)).toEqual({ i: 'kept' });
  });

  it('reads VS Code\'s copy when the file is damaged and there is one', async () => {
    const state = store();
    await state.update(DRAFTS, 1);
    await fs.writeFile(path.join(root, 'state', files()[0]), '{"key"');
    base.update(DRAFTS, 'older');
    expect(store().get(DRAFTS)).toBe('older');
  });
});

describe('folders that were deleted', () => {
  it('lose what was kept for them, only on the machine that had them and after a long time', async () => {
    const state = store();
    const gone = path.join(root, 'gone');
    const there = path.join(root, 'there');
    await fs.mkdir(there);
    const old = Date.now() - (FOLDER_GONE_DAYS + 1) * 86_400_000;
    for (const [folder, on, at] of [[gone, 'me', old], [there, 'me', old], ['/wsl/gone', 'wsl', old], [`${gone}2`, 'me', Date.now()]] as const) {
      await state.update(`folder:${folder}:drafts`, folder);
      await state.update(`folder:${folder}:engine`, folder);
      const seen = state.get<object>('folders.seen') ?? {};
      await state.update('folders.seen', { ...seen, [folder]: { on, at } });
    }
    await state.update(`folder:${gone}:x:drafts`, 'another folder');
    expect(await dropDeletedFolders(state, 'me', '/work/app')).toEqual([gone]);
    const next = store();
    expect(next.get(`folder:${gone}:drafts`)).toBeUndefined();
    expect(next.get(`folder:${gone}:engine`)).toBeUndefined();
    expect(next.get(`folder:${gone}:x:drafts`)).toBe('another folder');
    for (const f of [there, '/wsl/gone', `${gone}2`]) expect([next.get(`folder:${f}:drafts`), next.get(`folder:${f}:engine`)]).toEqual([f, f]);
    expect(Object.keys(next.get<object>('folders.seen')!)).toContain('/work/app');
  });
});
