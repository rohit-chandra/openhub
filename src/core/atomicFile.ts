import { promises as fs } from 'node:fs';
import * as path from 'node:path';

/** Owner-only access on macOS and Linux (Windows ignores modes; the user's profile folder is already private). */
const FILE_MODE = 0o600;
const DIR_MODE = 0o700;
let seq = 0;

/**
 * Write a file so that a reader (or a crash) sees either the old content or all of the new one:
 * into a file next to it, then renamed over it. `content` can come in pieces, for a large file
 * that is put together a piece at a time.
 */
export async function atomicWrite(file: string, content: string | Iterable<string> | AsyncIterable<string>): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true, mode: DIR_MODE });
  const tmp = `${file}.${process.pid}.${++seq}.tmp`;
  try {
    if (typeof content === 'string') await fs.writeFile(tmp, content, { encoding: 'utf8', mode: FILE_MODE });
    else {
      const fh = await fs.open(tmp, 'w', FILE_MODE);
      try {
        for await (const piece of content) await fh.writeFile(piece, 'utf8');
      } finally {
        await fh.close();
      }
    }
    await fs.rename(tmp, file);
  } catch (err) {
    await fs.rm(tmp, { force: true }).catch(() => undefined);
    throw err;
  }
}

/** Let everything else that waits (the editor, other extensions, a reply's words) go first. */
export const breathe = (): Promise<void> => new Promise((r) => setImmediate(r));

/** For long work on the main thread: `await slice()` gives way when `ms` have been used up since it last did. */
export function slicer(ms = 8): () => Promise<void> | undefined {
  let since = performance.now();
  return () => {
    if (performance.now() - since < ms) return undefined;
    return breathe().then(() => void (since = performance.now()));
  };
}
