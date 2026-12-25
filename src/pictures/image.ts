import jpeg from 'jpeg-js';
import { PNG } from 'pngjs';

/** A picture in memory: RGBA, eight bits each. */
export interface Pixels {
  width: number;
  height: number;
  data: Uint8Array;
}

/** A part of a picture, in its own pixels. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Larger ones are not read: a screenshot of three 4K screens is 25 million. */
export const MAX_PIXELS = 40_000_000;

export function pictureKind(bytes: Uint8Array): 'png' | 'jpeg' | undefined {
  if (bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) return 'png';
  if (bytes[0] === 0xff && bytes[1] === 0xd8) return 'jpeg';
  return undefined;
}

/** PNG and JPEG. The chat turns other kinds into PNG before they get here. */
export function decode(bytes: Uint8Array): Pixels {
  const kind = pictureKind(bytes);
  const b = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (kind === 'png') {
    if (b.readUInt32BE(16) * b.readUInt32BE(20) > MAX_PIXELS) throw new Error('the picture is too large');
    const p = PNG.sync.read(b);
    return { width: p.width, height: p.height, data: p.data };
  }
  if (kind === 'jpeg') return jpeg.decode(b, { useTArray: true, maxResolutionInMP: MAX_PIXELS / 1e6, maxMemoryUsageInMB: 512, tolerantDecoding: true });
  throw new Error('not a PNG or JPEG picture');
}

/** Grey, dark text on light ground, stretched to the full range and scaled by `k`: how the reader sees best. As a PGM file. */
export function forReading(p: Pixels, k: number): { file: Uint8Array; width: number; height: number } {
  const n = p.width * p.height;
  const grey = new Uint8Array(n);
  const count = new Uint32Array(256);
  let sum = 0;
  for (let i = 0, j = 0; i < n; i++, j += 4) {
    const a = p.data[j + 3] / 255;
    const v = Math.round((0.299 * p.data[j] + 0.587 * p.data[j + 1] + 0.114 * p.data[j + 2]) * a + 255 * (1 - a));
    grey[i] = v;
    count[v]++;
    sum += v;
  }
  // The darkest and lightest hundredth do not count.
  let lo = 0;
  let hi = 255;
  for (let c = 0; lo < 255 && (c += count[lo]) < n / 100; ) lo++;
  for (let c = 0; hi > 0 && (c += count[hi]) < n / 100; ) hi--;
  if (hi - lo < 24) [lo, hi] = [0, 255];
  const invert = sum / n < 110;
  const map = Uint8Array.from({ length: 256 }, (_, v) => {
    const s = Math.max(0, Math.min(255, Math.round(((v - lo) * 255) / (hi - lo))));
    return invert ? 255 - s : s;
  });
  const width = Math.max(1, Math.round(p.width * k));
  const height = Math.max(1, Math.round(p.height * k));
  const head = Buffer.from(`P5\n${width} ${height}\n255\n`, 'latin1');
  const file = new Uint8Array(head.length + width * height);
  file.set(head);
  const cols = new Int32Array(width);
  const fx = new Float32Array(width);
  for (let x = 0; x < width; x++) {
    const sx = Math.max(0, Math.min(p.width - 1.001, (x + 0.5) / k - 0.5));
    cols[x] = Math.floor(sx);
    fx[x] = sx - cols[x];
  }
  // Smaller: each point is the mean of the ones it stands for. Larger: between its four neighbours.
  const step = Math.floor(1 / k);
  for (let y = 0, o = head.length; y < height; y++) {
    const sy = Math.max(0, Math.min(p.height - 1.001, (y + 0.5) / k - 0.5));
    const y0 = Math.floor(sy);
    const fy = sy - y0;
    const r0 = y0 * p.width;
    const r1 = Math.min(p.height - 1, y0 + 1) * p.width;
    for (let x = 0; x < width; x++, o++) {
      const x0 = cols[x];
      if (step >= 2) {
        let s = 0;
        let c = 0;
        for (let yy = y0; yy < Math.min(p.height, y0 + step); yy++) for (let xx = x0; xx < Math.min(p.width, x0 + step); xx++, c++) s += map[grey[yy * p.width + xx]];
        file[o] = s / c;
        continue;
      }
      const x1 = Math.min(p.width - 1, x0 + 1);
      const top = map[grey[r0 + x0]] * (1 - fx[x]) + map[grey[r0 + x1]] * fx[x];
      const low = map[grey[r1 + x0]] * (1 - fx[x]) + map[grey[r1 + x1]] * fx[x];
      file[o] = top * (1 - fy) + low * fy + 0.5;
    }
  }
  return { file, width, height };
}

/** The picture with the boxes painted black, as a new PNG: no layer under them, and nothing the old file said about itself. */
export function cover(p: Pixels, boxes: readonly Box[]): Buffer {
  const png = new PNG({ width: p.width, height: p.height });
  Buffer.from(p.data.buffer, p.data.byteOffset, p.width * p.height * 4).copy(png.data);
  for (const b of boxes) {
    const x0 = Math.max(0, Math.floor(b.x));
    const x1 = Math.min(p.width, Math.ceil(b.x + b.w));
    for (let y = Math.max(0, Math.floor(b.y)); y < Math.min(p.height, Math.ceil(b.y + b.h)); y++)
      for (let x = x0; x < x1; x++) {
        const i = (y * p.width + x) * 4;
        png.data[i] = png.data[i + 1] = png.data[i + 2] = 17;
        png.data[i + 3] = 255;
      }
  }
  return PNG.sync.write(png);
}
