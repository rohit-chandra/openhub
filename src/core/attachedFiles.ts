import { createHash } from 'node:crypto';
import { promises as fs, realpathSync } from 'node:fs';
import * as path from 'node:path';

/** The folder of the copies, inside OpenHub's storage. */
export const attachedFolder = (storageDir: string): string => path.join(storageDir, 'attachments');

/**
 * The path with its full names. Windows can shorten a folder ("C:\\Users\\ROHITC~1"), and Claude Code
 * asks before it reads a path like that, wherever it is.
 */
export const fullPath = (p: string): string => {
  if (process.platform !== 'win32') return p;
  try {
    return realpathSync.native(p);
  } catch {
    return p;
  }
};

const MAX_FOLDER_BYTES = 1024 * 1024 * 1024;
const KEEP_MS = 60 * 86_400_000;

/**
 * A name that every system can store: Windows refuses `:`, `?` and names like `CON`, and a path
 * separator would leave the folder. macOS writes `é` as two characters; one is what the rest expect.
 */
export function safeFileName(name: string): string {
  // eslint-disable-next-line no-control-regex
  let n = (name.split(/[\\/]/).pop() ?? '').normalize('NFC').replace(/[<>:"|?*\u0000-\u001f\u007f]/g, '_').replace(/[. ]+$/, '').trim();
  if (/^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(n)) n = `_${n}`;
  if (n.length > 120) {
    const ext = path.extname(n).slice(0, 12);
    n = n.slice(0, 120 - ext.length) + ext;
  }
  return n || 'file';
}

/**
 * Files that came into the chat as content: from the computer's file window, a drop or a paste.
 *
 * The chat runs where VS Code's window is, the engines run where the project is. With WSL, SSH or a
 * container these are two machines, and a path of one means nothing on the other. So the bytes are
 * written here, next to the engines, and the attachment names this copy. Each file has a folder of
 * its own, named after its content, so it keeps its own name and the same file is stored once.
 */
export class AttachedFiles {
  constructor(private readonly dir: string) {}

  async keep(name: string, bytes: Uint8Array): Promise<string> {
    const folder = path.join(this.dir, createHash('sha256').update(bytes).digest('hex').slice(0, 24));
    const file = path.join(folder, safeFileName(name));
    await fs.mkdir(folder, { recursive: true, mode: 0o700 });
    const same = await fs.stat(file).catch(() => undefined);
    if (same?.size === bytes.length) await fs.utimes(file, new Date(), new Date()).catch(() => undefined);
    else await fs.writeFile(file, bytes, { mode: 0o600 });
    return fullPath(file);
  }

  has(file: string): boolean {
    const rel = path.relative(fullPath(this.dir), fullPath(file));
    return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
  }

  /** Removes one copy: what went out instead of it had its secrets taken out. Files of the user are never touched. */
  async drop(file: string): Promise<void> {
    if (this.has(file)) await fs.rm(path.dirname(file), { recursive: true, force: true }).catch(() => undefined);
  }

  /** Copies that were not used for 60 days go, and the oldest ones while there is more than 1 GB. */
  async prune(now = Date.now()): Promise<void> {
    const found: { folder: string; at: number; size: number }[] = [];
    for (const f of await fs.readdir(this.dir).catch(() => [] as string[])) {
      if (!/^[0-9a-f]{24}$/.test(f)) continue;
      const folder = path.join(this.dir, f);
      const stats = await Promise.all((await fs.readdir(folder).catch(() => [] as string[])).map((n) => fs.stat(path.join(folder, n)).catch(() => undefined)));
      found.push({ folder, at: Math.max(0, ...stats.map((s) => s?.mtimeMs ?? 0)), size: stats.reduce((n, s) => n + (s?.size ?? 0), 0) });
    }
    let total = 0;
    for (const f of found.sort((a, b) => b.at - a.at)) if ((total += f.size) > MAX_FOLDER_BYTES || now - f.at > KEEP_MS) await fs.rm(f.folder, { recursive: true, force: true }).catch(() => undefined);
  }
}
