import { existsSync } from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import type { Box } from '../pictures/image';
import type { Finds, ReaderRequest } from '../pictures/worker';
import type { CheckOptions } from '../shared/secretCheck';
import type { Logger } from './engine';

/** Reading takes well under a second; a picture that takes this long is not read. */
const READ_MS = 20_000;
/** The reader needs some 200 MB while it is there, so it goes when no picture came for a while. */
const IDLE_MS = 90_000;

/** Reads pictures for secrets and covers them, in a thread that starts with the first picture. */
export class PictureCheck {
  private worker: Worker | undefined;
  private seq = 0;
  private readonly waiting = new Map<number, { resolve(v: unknown): void; reject(e: Error): void }>();
  private idle: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly distDir: string, private readonly log: Logger, private readonly idleMs = IDLE_MS) {}

  /** Whether the reader's files are there (a build without them has none). */
  get available(): boolean {
    return existsSync(path.join(this.distDir, 'pictureReader.js')) && existsSync(path.join(this.distDir, 'reader.wasm'));
  }

  find(bytes: Uint8Array, options: CheckOptions): Promise<Finds> {
    return this.ask<Finds>({ job: 'find', bytes, options: { deep: true, extraPatterns: options.extraPatterns, ignore: options.ignore, known: options.known, allowed: options.allowed } });
  }

  async cover(bytes: Uint8Array, boxes: Box[]): Promise<Buffer> {
    return Buffer.from(await this.ask<Uint8Array>({ job: 'cover', bytes, boxes }));
  }

  private start(): Worker {
    if (this.worker) return this.worker;
    const w = new Worker(path.join(this.distDir, 'pictureReader.js'), { workerData: { dir: this.distDir }, stdout: true, stderr: true });
    w.unref();
    w.on('message', (m: { id: number; result?: unknown; error?: string }) => {
      const p = this.waiting.get(m.id);
      this.waiting.delete(m.id);
      if (m.error !== undefined) p?.reject(new Error(m.error));
      else p?.resolve(m.result);
    });
    const gone = (why: string) => {
      if (this.worker === w) this.worker = undefined;
      const all = [...this.waiting.values()];
      this.waiting.clear();
      for (const p of all) p.reject(new Error(why));
    };
    w.on('error', (err) => (this.log.warn(`Picture reader: ${err.message}`), gone(err.message)));
    w.on('exit', () => gone('the reader ended'));
    return (this.worker = w);
  }

  private ask<T>(request: Omit<Extract<ReaderRequest, { job: 'find' }>, 'id'> | Omit<Extract<ReaderRequest, { job: 'cover' }>, 'id'>): Promise<T> {
    clearTimeout(this.idle);
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.waiting.delete(id);
        void this.worker?.terminate();
        reject(new Error('reading the picture took too long'));
      }, READ_MS);
      const done = () => {
        clearTimeout(timer);
        if (this.waiting.size === 0) {
          this.idle = setTimeout(() => this.stop(), this.idleMs);
          this.idle.unref?.();
        }
      };
      this.waiting.set(id, { resolve: (v) => (done(), resolve(v as T)), reject: (e) => (done(), reject(e)) });
      try {
        this.start().postMessage({ id, ...request });
      } catch (err) {
        this.waiting.delete(id);
        clearTimeout(timer);
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  /** Whether the reader is in memory now. */
  get running(): boolean {
    return !!this.worker;
  }

  private stop(): void {
    const w = this.worker;
    this.worker = undefined;
    void w?.terminate();
  }

  dispose(): void {
    clearTimeout(this.idle);
    this.stop();
  }
}
