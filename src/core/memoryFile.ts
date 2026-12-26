import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Lesson } from '../shared/lessons';
import { atomicWrite } from './atomicFile';

const FILE = 'memory.jsonl';
const DAILY = 'daily';
const DAY = 86_400_000;
const DAYS = 7;
const WEEKS = 4;
/** Old lines are dropped once there are this many more than memories. */
const SLACK = 400;

const sum = (body: string): string => createHash('sha256').update(body).digest('hex').slice(0, 16);
const line = (l: Lesson): string => {
  const body = JSON.stringify(l);
  return `{"sum":"${sum(body)}","entry":${body}}\n`;
};

/** The whole lines of a file, oldest first. A line that was cut off or changed by hand has a wrong sum and is left out. */
export function readLines(text: string): { entries: unknown[]; bad: number } {
  const entries: unknown[] = [];
  let bad = 0;
  for (const l of text.split('\n')) {
    if (!l.trim()) continue;
    const m = /^\{"sum":"([0-9a-f]{16})","entry":(.*)\}\r?$/.exec(l);
    if (m && sum(m[2]) === m[1]) entries.push(JSON.parse(m[2]));
    else bad++;
  }
  return { entries, bad };
}

/** Which daily copies stay: the last seven days, and one of each of the four weeks before. */
export function staleDays(names: readonly string[], now: number): string[] {
  const days = names.flatMap((n) => {
    const at = /^(\d{4}-\d{2}-\d{2})\.jsonl$/.exec(n)?.[1];
    return at ? [{ n, age: Math.floor((now - Date.parse(`${at}T00:00:00Z`)) / DAY) }] : [];
  });
  const keep = new Set<string>();
  const weeks = new Set<number>();
  for (const d of days.sort((a, b) => a.age - b.age)) {
    if (d.age < DAYS) keep.add(d.n);
    else {
      const week = Math.floor((d.age - DAYS) / 7);
      if (week < WEEKS && !weeks.has(week)) {
        weeks.add(week);
        keep.add(d.n);
      }
    }
  }
  return days.filter((d) => !keep.has(d.n)).map((d) => d.n);
}

/**
 * The second copy of the user's memory, in their home folder: a log that is only added to, each line
 * with a checksum, and a copy a day. It is there when VS Code's own state is not (reset, damaged,
 * another profile). Only `erase` takes a text out of it, and then out of every copy.
 */
export class MemoryFile {
  private readonly file: string;
  private readonly days: string;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(private readonly dir: string) {
    this.file = path.join(dir, FILE);
    this.days = path.join(dir, DAILY);
  }

  /** One write at a time, in order; one that failed does not hold up the next. */
  private then<T>(f: () => Promise<T>): Promise<T> {
    const next = this.queue.then(f, f);
    this.queue = next.catch(() => undefined);
    return next;
  }

  /** Everything the file has, a memory once for each change. Damaged or gone: the newest copy a day helps out. */
  load(): Promise<{ entries: unknown[]; lines: number; bad: number; from: 'file' | 'copy' | 'none' }> {
    return this.then(async () => {
      const text = await fs.readFile(this.file, 'utf8').catch(() => undefined);
      const own = readLines(text ?? '');
      if (text !== undefined && !own.bad) return { entries: own.entries, lines: own.entries.length, bad: 0, from: 'file' as const };
      for (const name of (await this.names()).reverse()) {
        const copy = readLines(await fs.readFile(path.join(this.days, name), 'utf8').catch(() => ''));
        if (copy.entries.length) return { entries: [...copy.entries, ...own.entries], lines: own.entries.length, bad: own.bad, from: 'copy' as const };
      }
      return { entries: own.entries, lines: own.entries.length, bad: own.bad, from: own.entries.length ? ('file' as const) : ('none' as const) };
    });
  }

  private async names(): Promise<string[]> {
    return (await fs.readdir(this.days).catch(() => [] as string[])).filter((n) => /^\d{4}-\d{2}-\d{2}\.jsonl$/.test(n)).sort();
  }

  add(list: readonly Lesson[], now = Date.now()): Promise<void> {
    if (!list.length) return Promise.resolve();
    return this.then(async () => {
      await fs.mkdir(this.dir, { recursive: true, mode: 0o700 });
      await this.today(now);
      const h = await fs.open(this.file, 'a+', 0o600);
      try {
        // A line that a crash cut off must not swallow the next one.
        const { size } = await h.stat();
        const last = size ? (await h.read(Buffer.alloc(1), 0, 1, size - 1)).buffer.toString() : '\n';
        await h.appendFile((last === '\n' ? '' : '\n') + list.map(line).join(''), 'utf8');
        await h.sync();
      } finally {
        await h.close();
      }
    });
  }

  /** Before the first change of a day, how it was. */
  private async today(now: number): Promise<void> {
    const copy = path.join(this.days, `${new Date(now).toISOString().slice(0, 10)}.jsonl`);
    const text = await fs.readFile(this.file, 'utf8').catch(() => '');
    if (!text || (await fs.stat(copy).catch(() => undefined))) return;
    await atomicWrite(copy, text);
    for (const old of staleDays(await this.names(), now)) await fs.rm(path.join(this.days, old), { force: true });
  }

  /** The log with one line for each memory. */
  rewrite(list: readonly Lesson[]): Promise<void> {
    return this.then(() => atomicWrite(this.file, list.map(line).join('')));
  }

  static tooLong(lines: number, memories: number): boolean {
    return lines > memories + SLACK;
  }

  /** Take erased memories out of every copy. True when one still had a text. */
  erase(ids: ReadonlySet<string>): Promise<boolean> {
    if (!ids.size) return Promise.resolve(false);
    return this.then(async () => {
      let found = false;
      for (const f of [this.file, ...(await this.names()).map((n) => path.join(this.days, n))]) {
        const text = await fs.readFile(f, 'utf8').catch(() => '');
        if (!text) continue;
        const { entries } = readLines(text);
        const kept = (entries as Lesson[]).filter((l) => !(ids.has(l.id) && l.text));
        // A damaged line may hold the text too: with something to erase, only whole lines stay.
        if (kept.length === entries.length && ![...ids].some((id) => text.split('\n').some((x) => x.includes(`"${id}"`) && !readLines(x).entries.length))) continue;
        found = true;
        await atomicWrite(f, kept.map(line).join(''));
      }
      return found;
    });
  }
}
