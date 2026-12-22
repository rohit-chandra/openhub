import { watch } from 'node:fs';
import type { FSWatcher } from 'node:fs';
import * as path from 'node:path';
import type { Disposable } from './emitter';

/**
 * Tell when a file is written, made or replaced, a moment after the last write. Its folder is
 * watched, because programs replace such files rather than write into them. Where the folder is
 * not there, or the system cannot watch it, nothing is ever told: keep a slow check as well.
 */
export function watchFile(file: string, changed: () => void, settleMs = 120): Disposable {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: FSWatcher | undefined;
  const name = path.basename(file).toLowerCase();
  try {
    watcher = watch(path.dirname(file), { persistent: false }, (_event, what) => {
      // Some systems do not say which file it was.
      if (what && String(what).toLowerCase() !== name) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(changed, settleMs);
    });
    watcher.on('error', () => watcher?.close());
  } catch {
    /* the slow check does it */
  }
  return {
    dispose: () => {
      if (timer) clearTimeout(timer);
      watcher?.close();
    },
  };
}
