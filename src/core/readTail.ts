import { promises as fs } from 'node:fs';

/** The last `max` characters of a text file (at most; whole lines where it was cut), read from its end. */
export async function readTail(file: string, max: number): Promise<string> {
  const handle = await fs.open(file, 'r');
  try {
    const { size } = await handle.stat();
    const length = Math.min(size, max * 4);
    const buffer = Buffer.alloc(length);
    const { bytesRead } = await handle.read(buffer, 0, length, size - length);
    const text = buffer.toString('utf8', 0, bytesRead);
    if (size <= length && text.length <= max) return text;
    const tail = text.slice(-max);
    const line = tail.indexOf('\n');
    return line >= 0 && line < tail.length - 1 ? tail.slice(line + 1) : tail;
  } finally {
    await handle.close();
  }
}
