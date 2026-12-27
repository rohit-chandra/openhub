import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { removeDir } from '../helpers/removeDir.mjs';

/** A folder that a real program has as its own for `ms`: Windows does not let go of it until then. */
async function held(ms: number): Promise<string> {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oh-held-'));
  mkdirSync(path.join(dir, 'in', 'it'), { recursive: true });
  writeFileSync(path.join(dir, 'in', 'it', 'file.txt'), 'x');
  const child = spawn(process.execPath, ['-e', `process.stdout.write('here'); setTimeout(() => {}, ${ms})`], { cwd: dir, stdio: ['ignore', 'pipe', 'ignore'] });
  await new Promise((r) => child.stdout.once('data', r));
  return dir;
}

describe('removing a test’s folder', () => {
  it('waits until the program in it has ended', async () => {
    const dir = await held(1000);
    const from = Date.now();
    removeDir(dir);
    expect(existsSync(dir)).toBe(false);
    // Elsewhere a folder in use can be removed at once.
    if (process.platform === 'win32') expect(Date.now() - from).toBeGreaterThan(300);
  });
  it('gives up after its time and says why, and minds no folder that is gone', async () => {
    expect(() => removeDir(path.join(os.tmpdir(), 'oh-never-there'))).not.toThrow();
    const dir = await held(1500);
    if (process.platform !== 'win32') return removeDir(dir);
    expect(() => removeDir(dir, 200)).toThrow(/EBUSY|EPERM/);
    removeDir(dir);
  });
  it('is not needed for the asynchronous `rm`, which OpenHub uses: that one waits', async () => {
    const dir = await held(1000);
    await rm(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    expect(existsSync(dir)).toBe(false);
  });
});
