import { inflateRawSync } from 'node:zlib';

/**
 * Reads ZIP files (Office documents, OpenDocument, archives) from memory. Only what is asked for
 * is unpacked, and never more than `maxBytes` of it: a small file can hold gigabytes of zeros.
 */
export interface ZipEntry {
  name: string;
  size: number;
  packed: number;
  method: number;
  encrypted: boolean;
  offset: number;
}

const END = 0x06054b50;
const CENTRAL = 0x02014b50;
const LOCAL = 0x04034b50;
const MAX_ENTRIES = 20_000;

export const isZip = (b: Buffer): boolean => b.length > 21 && b.readUInt32LE(0) === LOCAL;

/** The list at the end of the file; undefined when there is none. */
export function zipEntries(b: Buffer): ZipEntry[] | undefined {
  let end = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 0xffff); i--) {
    if (b.readUInt32LE(i) === END) {
      end = i;
      break;
    }
  }
  if (end < 0) return undefined;
  const count = b.readUInt16LE(end + 10);
  let at = b.readUInt32LE(end + 16);
  const out: ZipEntry[] = [];
  for (let i = 0; i < Math.min(count, MAX_ENTRIES); i++) {
    if (at + 46 > b.length || b.readUInt32LE(at) !== CENTRAL) break;
    const flags = b.readUInt16LE(at + 8);
    const nameLength = b.readUInt16LE(at + 28);
    const raw = b.subarray(at + 46, at + 46 + nameLength);
    out.push({
      name: raw.toString(flags & 0x800 ? 'utf8' : raw.some((c) => c > 127) ? 'latin1' : 'utf8').replace(/\\/g, '/'),
      size: b.readUInt32LE(at + 24),
      packed: b.readUInt32LE(at + 20),
      method: b.readUInt16LE(at + 10),
      encrypted: (flags & 1) === 1,
      offset: b.readUInt32LE(at + 42),
    });
    at += 46 + nameLength + b.readUInt16LE(at + 30) + b.readUInt16LE(at + 32);
  }
  return out;
}

/** One file of the archive; undefined when it is encrypted, damaged or larger than `maxBytes`. */
export function zipRead(b: Buffer, e: ZipEntry | undefined, maxBytes: number): Buffer | undefined {
  if (!e || e.encrypted || e.offset + 30 > b.length || b.readUInt32LE(e.offset) !== LOCAL) return undefined;
  const start = e.offset + 30 + b.readUInt16LE(e.offset + 26) + b.readUInt16LE(e.offset + 28);
  const data = b.subarray(start, start + e.packed);
  if (e.method === 0) return data.length <= maxBytes ? data : undefined;
  if (e.method !== 8) return undefined;
  try {
    return inflateRawSync(data, { maxOutputLength: maxBytes });
  } catch {
    return undefined;
  }
}
