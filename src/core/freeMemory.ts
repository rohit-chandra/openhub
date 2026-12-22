import * as os from 'node:os';
import { runCapture } from './process';

export interface MemoryNow {
  available: number;
  total: number;
}

/**
 * How much memory programs can still get. macOS counts files it could let go of at any moment as
 * used, so there `vm_stat` is asked. Undefined when it cannot be told.
 */
export async function memoryNow(platform: NodeJS.Platform = process.platform): Promise<MemoryNow | undefined> {
  const total = os.totalmem();
  if (platform !== 'darwin') return { available: os.freemem(), total };
  const res = await runCapture('/usr/bin/vm_stat', [], { timeoutMs: 3000 });
  const available = vmStatAvailable(res.stdout);
  return available === undefined ? undefined : { available, total };
}

/** Free, inactive, speculative and purgeable pages of `vm_stat`, in bytes. */
export function vmStatAvailable(text: string): number | undefined {
  const page = Number(/page size of (\d+) bytes/.exec(text)?.[1]);
  const pages = ['free', 'inactive', 'speculative'].map((n) => Number(new RegExp(`Pages ${n}:\\s+(\\d+)`).exec(text)?.[1]));
  return page > 0 && pages.every(Number.isFinite) ? page * pages.reduce((a, b) => a + b, 0) : undefined;
}

const GB = 1024 ** 3;

/** Less than an eighth is left, or less than 1.5 GB: time to give some back. */
export function memoryIsLow(now: MemoryNow | undefined): boolean {
  return !!now && now.available < Math.max(now.total / 8, Math.min(1.5 * GB, now.total / 4));
}
