import { rmSync } from 'node:fs';

const BUSY = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);

/**
 * Removes a test's folder, and waits for Windows: it keeps a folder for a moment after the last
 * program in it has ended. `rmSync` has `maxRetries` for that, but on Windows it gives up at once
 * (seen with Node 22.24), so the waiting is done here.
 */
export function removeDir(dir, ms = 5000) {
  const end = Date.now() + ms;
  for (;;) {
    try {
      return rmSync(dir, { recursive: true, force: true });
    } catch (err) {
      if (!BUSY.has(err?.code) || Date.now() >= end) throw err;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
    }
  }
}
