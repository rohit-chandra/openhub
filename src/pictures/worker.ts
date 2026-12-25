import * as fs from 'node:fs';
import * as path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { gunzipSync } from 'node:zlib';
import createCore from 'tesseract.js-core/tesseract-core-simd-lstm';
import type { CheckOptions } from '../shared/secretCheck';
import { secretsIn, wordsOf } from './find';
import type { Word } from './find';
import { cover, decode, forReading } from './image';
import type { Box, Pixels } from './image';

/**
 * The picture reader (bundled as `dist/pictureReader.js`), in a thread of its own: Tesseract's
 * recogniser with its English data, both shipped in `dist/`. Nothing is downloaded, and no picture
 * and no text leaves the computer. See `src/core/pictureCheck.ts`.
 */

export type ReaderRequest = { id: number; bytes: Uint8Array } & ({ job: 'find'; options: CheckOptions } | { job: 'cover'; boxes: Box[] });
export interface Finds {
  width: number;
  height: number;
  count: number;
  kinds: string[];
  boxes: Box[];
  /** There is text, and it could not be made out. */
  blurry: boolean;
}

interface Api {
  Init(data: null, lang: string, mode: number): number;
  SetVariable(name: string, value: string): void;
  SetImageFile(exif: number, angle: number): number;
  Recognize(monitor: null): number;
  GetTSVText(): string;
}
interface Core {
  FS: { writeFile(name: string, data: Uint8Array): void; mkdir(name: string): void };
  TessBaseAPI: new () => Api;
}

let ready: Promise<{ core: Core; api: Api }> | undefined;
async function start(): Promise<{ core: Core; api: Api }> {
  const dir = (workerData as { dir: string }).dir;
  const core = (await (createCore as unknown as (o: object) => Promise<Core>)({ TesseractProgress: () => undefined, wasmBinary: fs.readFileSync(path.join(dir, 'reader.wasm')), print: () => undefined, printErr: () => undefined })) as Core;
  core.FS.writeFile('eng.traineddata', gunzipSync(fs.readFileSync(path.join(dir, 'reader-eng.gz'))));
  const api = new core.TessBaseAPI();
  if (api.Init(null, 'eng', 1) !== 0) throw new Error('the reader did not start');
  api.SetVariable('tessedit_pageseg_mode', '6');
  api.SetVariable('preserve_interword_spaces', '1');
  return { core, api };
}

/** Text of about this height is read best. */
const HEIGHT = 34;
const MAX_READ = 14_000_000;

async function find(bytes: Uint8Array, options: CheckOptions): Promise<Finds> {
  const { core, api } = await (ready ??= start());
  const p = decode(bytes);
  const read = (k: number): Word[] => {
    const f = forReading(p, k);
    core.FS.writeFile('/input', f.file);
    if (api.SetImageFile(1, 0) === 1) throw new Error('the reader could not open the picture');
    api.Recognize(null);
    return wordsOf(api.GetTSVText()).map((w) => ({ ...w, x: w.x / k, y: w.y / k, w: w.w / k, h: w.h / k }));
  };
  const most = Math.sqrt(MAX_READ / (p.width * p.height));
  const first = Math.min(most, p.width <= 1100 ? 3 : 1.5);
  const passes = [read(first)];
  // Text much larger or smaller than expected is read once more at the size that suits it.
  const heights = passes[0].filter((w) => w.sure > 30 && w.text.length > 2).map((w) => w.h).sort((a, b) => a - b);
  const usual = heights[heights.length >> 1];
  const better = Math.min(most, usual ? HEIGHT / usual : first / 2);
  if (Math.max(better / first, first / better) > 1.35) passes.push(read(better));
  const boxes: { kind: string; box: Box }[] = [];
  for (const words of passes)
    for (const f of secretsIn(words, options)) {
      const same = boxes.find((b) => Math.min(b.box.x + b.box.w, f.box.x + f.box.w) - Math.max(b.box.x, f.box.x) > 0 && Math.min(b.box.y + b.box.h, f.box.y + f.box.h) - Math.max(b.box.y, f.box.y) > 0.3 * Math.min(b.box.h, f.box.h));
      if (!same) boxes.push(f);
      else {
        const x = Math.min(same.box.x, f.box.x);
        const y = Math.min(same.box.y, f.box.y);
        same.box = { x, y, w: Math.max(same.box.x + same.box.w, f.box.x + f.box.w) - x, h: Math.max(same.box.y + same.box.h, f.box.y + f.box.h) - y };
      }
    }
  const best = passes.map((w) => w.filter((x) => /[A-Za-z0-9]{2}/.test(x.text))).sort((a, b) => mean(b) - mean(a))[0];
  const pad = (b: Box): Box => ({ x: b.x - b.h * 0.15, y: b.y - b.h * 0.2, w: b.w + b.h * 0.4, h: b.h * 1.4 });
  return { width: p.width, height: p.height, count: boxes.filter((b) => b.kind).length, kinds: [...new Set(boxes.map((b) => b.kind).filter(Boolean))], boxes: boxes.map((b) => pad(b.box)), blurry: !boxes.length && best.length >= 8 && mean(best) < 45 && evenGround(p) > 0.4 && inLines(best) };
}
/** The share of the picture that has one shade: the ground that text stands on. A photo has none, and the reader sees "words" in grass and fur. */
function evenGround(p: Pixels): number {
  const count = new Uint32Array(64);
  const step = Math.max(1, Math.floor((p.width * p.height) / 200_000)) * 4;
  let n = 0;
  for (let i = 0; i < p.width * p.height * 4; i += step, n++) count[(p.data[i] * 3 + p.data[i + 1] * 6 + p.data[i + 2]) / 40 | 0]++;
  let most = 0;
  for (let i = 1; i < 64; i++) most = Math.max(most, count[i - 1] + count[i]);
  return most / n;
}
/** Words of text have about the same height; what is made out of shadows does not. */
function inLines(words: readonly Word[]): boolean {
  const h = words.map((w) => w.h).sort((a, b) => a - b);
  const usual = h[h.length >> 1];
  return h.filter((x) => x > usual * 0.6 && x < usual * 1.6).length >= h.length * 0.6;
}
const mean = (w: readonly Word[]) => (w.length ? w.reduce((n, x) => n + x.sure, 0) / w.length : 0);

parentPort?.on('message', (r: ReaderRequest) => {
  void (async () => {
    try {
      const result = r.job === 'find' ? await find(r.bytes, r.options) : cover(decode(r.bytes), r.boxes);
      parentPort!.postMessage({ id: r.id, result });
    } catch (err) {
      parentPort!.postMessage({ id: r.id, error: err instanceof Error ? err.message : String(err) });
    }
  })();
});
