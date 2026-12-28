import { createHash } from 'node:crypto';
import { LESSON_CHARS, WHEN_CHARS, cleanLesson, lessonKey } from '../shared/lessons';
import type { Lesson, LessonFrom } from '../shared/lessons';
import { MemoryFile } from './memoryFile';
import { findExecutable, runCapture } from './process';
import { readCodeRule } from '../shared/codeCheck';
import type { RunRule } from '../shared/ruleCheck';
import type { KeyValueStore } from './usageLedger';

const KEY = 'lessons.v1';
/** The copy VS Code's Settings Sync carries, while the user has that switched on. */
export const SYNCED_KEY = 'lessons.synced';
/** How long a removed lesson is remembered as removed, for a computer that was off meanwhile. */
const GONE_MS = 180 * 86_400_000;
/** VS Code reads its whole state at every start: past this, the memories changed longest ago are only in the file. */
const IN_STATE = 500;

const hash = (t: string): string => createHash('sha256').update(t).digest('hex').slice(0, 16);

/**
 * `git@github.com:Owner/App.git` and `https://user:token@github.com/owner/app` → `github.com/owner/app`.
 * Undefined for a remote on this computer: its path means nothing elsewhere.
 */
export function remoteName(url: string): string | undefined {
  const u = url.trim();
  const m = /^[a-z][a-z0-9+.-]*:\/\/(?:[^@/]*@)?([^/:]+)(?::\d+)?\/(.+)$/i.exec(u) ?? /^(?:[^@/\\]+@)([^/:\\]+):(?!\\)(.+)$/.exec(u);
  if (!m || /^file:/i.test(u)) return undefined;
  const path = m[2].replace(/\/+$/, '').replace(/\.git$/i, '').replace(/^\/+/, '');
  return path ? `${m[1]}/${path}`.toLowerCase() : undefined;
}

/**
 * What a folder's lessons are kept under. The same repository has the same id on every computer
 * (and in its worktrees); a folder without a remote has only its path.
 */
export async function projectScopes(cwd: string): Promise<{ scope: string; folder: string }> {
  const folder = `f:${hash(cwd)}`;
  const git = await findExecutable('git').catch(() => undefined);
  if (!git) return { scope: folder, folder };
  const ask = async (args: string[]) => {
    const r = await runCapture(git, args, { cwd, timeoutMs: 5_000 }).catch(() => undefined);
    return r?.code === 0 ? r.stdout.trim() : '';
  };
  let url = await ask(['remote', 'get-url', 'origin']);
  if (!url) {
    const first = (await ask(['remote'])).split(/\r?\n/)[0];
    if (first) url = await ask(['remote', 'get-url', first]);
  }
  const name = url ? remoteName(url) : undefined;
  if (!name) return { scope: folder, folder };
  // A project inside a larger repository is one of its own.
  const inside = (await ask(['rev-parse', '--show-prefix'])).replace(/\/$/, '');
  return { scope: `p:${hash(inside ? `${name}//${inside}` : name)}`, folder };
}

function readRun(raw: unknown): RunRule | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<RunRule>;
  if (typeof r.never !== 'string' || !r.never) return undefined;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  const fine = Array.isArray(r.fine) ? r.fine.filter((x): x is string => typeof x === 'string' && !!x).slice(-20) : [];
  return { never: r.never, ...(r.stop === true ? { stop: true } : {}), ...(n(r.right) ? { right: n(r.right) } : {}), ...(n(r.met) ? { met: n(r.met) } : {}), ...(fine.length ? { fine } : {}), ...(r.asked === true ? { asked: true } : {}) };
}

/** What comes back from storage may be older, or from another computer: only whole lessons count. */
function read(raw: unknown): Lesson[] {
  if (!Array.isArray(raw)) return [];
  const out: Lesson[] = [];
  for (const x of raw as Partial<Lesson>[]) {
    if (!x || typeof x.id !== 'string' || typeof x.scope !== 'string' || typeof x.changed !== 'number') continue;
    const text = typeof x.text === 'string' ? cleanLesson(x.text) : '';
    if (!x.gone && !text) continue;
    const from: LessonFrom = (['said', 'fixed', 'claude', 'undid', 'rewrote', 'denied'] as const).find((f) => f === x.from) ?? 'own';
    const base = { id: x.id, scope: x.scope, from, at: typeof x.at === 'number' ? x.at : x.changed, changed: x.changed };
    if (x.gone) {
      out.push({ ...base, text: '', gone: true });
      continue;
    }
    const when = typeof x.when === 'string' ? cleanLesson(x.when).slice(0, WHEN_CHARS) : '';
    const run = readRun(x.run);
    const code = readCodeRule(x.code);
    out.push({ ...base, text, ...(when ? { when } : {}), ...(typeof x.always === 'boolean' ? { always: x.always } : {}), ...(x.wait === true ? { wait: true } : {}), ...(typeof x.out === 'number' ? { out: x.out } : {}), ...(run ? { run } : {}), ...(code ? { code } : {}), ...(typeof x.note === 'string' && x.note ? { note: x.note.slice(0, 200) } : {}) });
  }
  return out;
}

/** Both lists as one: the later change of each lesson wins, and a removal is a change. */
export function mergeLessons(a: readonly Lesson[], b: readonly Lesson[], now = Date.now()): Lesson[] {
  const by = new Map<string, Lesson>();
  for (const l of [...a, ...b]) {
    const was = by.get(l.id);
    if (!was || l.changed > was.changed || (l.changed === was.changed && l.gone && !was.gone)) by.set(l.id, l);
  }
  return [...by.values()].filter((l) => !l.gone || now - l.changed < GONE_MS).sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1));
}

/**
 * The memories, in two places. VS Code's own state is shared by every window of this computer, WSL
 * and remote ones too, and an uninstall leaves it. The file in the home folder (`MemoryFile`) is
 * there when that state is not, and holds every memory, also those too many for the state. At the
 * start both are put together, memory by memory, and each gets what it lacks.
 *
 * With sync on, a third copy goes to the user's other computers. Settings Sync replaces a whole
 * value, so what it brings is merged in and never taken over.
 */
export class LessonStore {
  private disk: Lesson[] = [];
  private fileWorks = false;

  constructor(
    private readonly state: KeyValueStore,
    private readonly syncOn: () => boolean,
    private readonly syncKeys: (keys: string[]) => void,
    private readonly file?: MemoryFile,
    private readonly warn: (text: string) => void = () => undefined,
  ) {}

  /** VS Code keeps the synced keys per version of an extension, so they are named at every start. Returns how many memories the state had lost. */
  async start(): Promise<number> {
    const had = read(this.state.get(KEY));
    let lost = 0;
    if (this.file) {
      try {
        const f = await this.file.load();
        this.disk = mergeLessons(read(f.entries), []);
        this.fileWorks = true;
        if (f.bad) this.warn(`Memory: ${f.bad} damaged ${f.bad === 1 ? 'line' : 'lines'} in the copy in your home folder. What they held comes from the other copy.`);
        // With nothing at all in the state, this is a computer that lost it, or a new profile.
        if (this.state.get(KEY) === undefined) lost = this.disk.filter((l) => !l.gone && !l.out && !l.wait).length;
        const all = this.all();
        const missing = notIn(this.disk, all);
        await this.file.erase(new Set(all.filter((l) => l.gone).map((l) => l.id)));
        if (f.from === 'copy' || f.bad || MemoryFile.tooLong(f.lines, all.length)) await this.file.rewrite(all);
        else await this.file.add(missing);
        this.disk = all;
      } catch (err) {
        this.fileWorks = false;
        this.warn(`Memory: no second copy in your home folder (${err instanceof Error ? err.message : String(err)}).`);
      }
    }
    if (this.syncOn()) this.syncKeys([SYNCED_KEY]);
    else if (this.state.get(SYNCED_KEY) !== undefined) {
      await this.state.update(SYNCED_KEY, undefined);
      this.syncKeys([]);
    }
    if (this.syncOn() || had.length || this.disk.length) await this.change((l) => l);
    return lost;
  }

  /** Read anew each time: another window or computer may have changed them. */
  private all(): Lesson[] {
    return mergeLessons(mergeLessons(read(this.state.get(KEY)), this.syncOn() ? read(this.state.get(SYNCED_KEY)) : []), this.disk);
  }

  private here(scope: string, which: (l: Lesson) => boolean): Lesson[] {
    const list = this.all().filter((l) => !l.gone && which(l)).reverse();
    const seen = new Set<string>();
    return [...list.filter((l) => l.scope === scope), ...list.filter((l) => l.scope === 'all')].filter((l) => !seen.has(lessonKey(l.text)) && !!seen.add(lessonKey(l.text)));
  }

  /** What counts in a project: its own, newest first, then those for all projects. One text counts once. */
  list(scope: string): Lesson[] {
    return this.here(scope, (l) => !l.out && !l.wait);
  }

  waiting(scope: string): Lesson[] {
    return this.here(scope, (l) => !!l.wait && !l.out);
  }

  /** The last one removed first. */
  removed(scope: string): Lesson[] {
    return this.here(scope, (l) => !!l.out).sort((a, b) => b.out! - a.out!);
  }

  get(id: string): Lesson | undefined {
    return this.all().find((l) => l.id === id && !l.gone);
  }

  /** How many memories other projects have. */
  others(scope: string): number {
    return this.all().filter((l) => !l.gone && l.scope !== scope && l.scope !== 'all').length;
  }

  private last: Promise<void> = Promise.resolve();
  /** One after the other: each reads the whole list and writes it back, so two at once would lose one of them. */
  private change(f: (list: Lesson[]) => Lesson[]): Promise<void> {
    const mine = this.last.then(() => this.write(f));
    this.last = mine.catch(() => undefined);
    return mine;
  }

  private async write(f: (list: Lesson[]) => Lesson[]): Promise<void> {
    const was = this.all();
    const next = mergeLessons(read(f(was)), []);
    if (this.file && this.fileWorks) {
      const now = notIn(this.disk, next);
      try {
        await this.file.add(now);
        const erased = now.filter((l) => l.gone);
        if (erased.length) await this.file.erase(new Set(erased.map((l) => l.id)));
        this.disk = next;
      } catch (err) {
        this.fileWorks = false;
        this.warn(`Memory: the copy in your home folder could not be written (${err instanceof Error ? err.message : String(err)}).`);
      }
    }
    const kept = this.fileWorks && next.length > IN_STATE ? new Set([...next].sort((a, b) => b.changed - a.changed).slice(0, IN_STATE)) : undefined;
    const state = kept ? next.filter((l) => kept.has(l)) : next;
    if (!same(state, this.state.get(KEY))) await this.state.update(KEY, state);
    if (!this.syncOn()) return;
    // A folder without a remote has only a path, which means nothing on another computer.
    const away = state.filter((l) => !l.scope.startsWith('f:'));
    if (!same(away, this.state.get(SYNCED_KEY))) await this.state.update(SYNCED_KEY, away);
  }

  async put(l: Lesson): Promise<void> {
    await this.change((list) => [...list.filter((x) => x.id !== l.id), { ...l, text: l.text.slice(0, LESSON_CHARS) }]);
  }

  /** Change some of a memory; nothing when it is gone. */
  async patch(id: string, p: Partial<Lesson>, now = Date.now()): Promise<void> {
    await this.change((list) => list.map((l) => (l.id === id && !l.gone ? { ...l, ...p, changed: Math.max(now, l.changed + 1) } : l)));
  }

  /** The same text in the same place, which two computers may have learned on their own. */
  private twins(list: readonly Lesson[], id: string): (l: Lesson) => boolean {
    const it = list.find((l) => l.id === id);
    return (l) => !!it && !l.gone && (l.id === id || (l.scope === it.scope && !!l.out === !!it.out && lessonKey(l.text) === lessonKey(it.text)));
  }

  /** Into "Removed": it counts for nothing, and can come back. */
  async remove(id: string, now = Date.now()): Promise<void> {
    await this.change((list) => {
      const mine = this.twins(list, id);
      return list.map((l) => (mine(l) ? { ...l, out: now, changed: Math.max(now, l.changed + 1) } : l));
    });
  }

  async restore(id: string, now = Date.now()): Promise<void> {
    await this.patch(id, { out: undefined }, now);
  }

  /** For good: the text goes from every copy. */
  async erase(id: string, now = Date.now()): Promise<void> {
    await this.change((list) => {
      const mine = this.twins(list, id);
      return list.map((l) => (mine(l) ? gone(l, now) : l));
    });
  }

  async clear(now = Date.now()): Promise<void> {
    await this.change((list) => list.map((l) => (l.gone ? l : gone(l, now))));
  }

  /** The folder got a remote: its memories go with it. */
  async adopt(folder: string, scope: string, now = Date.now()): Promise<void> {
    if (folder !== scope && this.all().some((l) => l.scope === folder && !l.gone)) await this.change((list) => list.map((l) => (l.scope === folder && !l.gone ? { ...l, scope, changed: Math.max(now, l.changed + 1) } : l)));
  }

  /** Everything that is not erased, as one text to take along. */
  export(): string {
    return `${JSON.stringify({ openhubMemory: 1, memories: this.all().filter((l) => !l.gone) }, null, 2)}\n`;
  }

  /** What another OpenHub exported, put together with what is here. Returns how many are new or newer. */
  async import(text: string): Promise<number> {
    let raw: unknown;
    try {
      raw = JSON.parse(text);
    } catch {
      raw = undefined;
    }
    const list = read((raw as { openhubMemory?: unknown; memories?: unknown } | undefined)?.openhubMemory === 1 ? (raw as { memories: unknown }).memories : undefined).filter((l) => !l.gone);
    if (!list.length) throw new Error('this is not a memory file of OpenHub');
    const was = this.all();
    // Imported on purpose: what was erased here meanwhile comes back.
    const now = Date.now();
    const back = list.map((l) => {
      const erased = was.find((w) => w.id === l.id && w.gone);
      return erased ? { ...l, changed: Math.max(now, erased.changed + 1) } : l;
    });
    const next = mergeLessons(was, back);
    await this.change(() => next);
    return notIn(was, next).length;
  }
}

const gone = (l: Lesson, now: number): Lesson => ({ id: l.id, text: '', scope: l.scope, from: l.from, at: l.at, changed: Math.max(now, l.changed + 1), gone: true });
/** Without the order of the keys, and without the ones that say nothing. */
const plain = (v: unknown): unknown => (Array.isArray(v) ? v.map(plain) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).sort(([a], [b]) => (a < b ? -1 : 1)).map(([k, x]) => [k, plain(x)])) : v);
const written = (v: unknown): string => JSON.stringify(plain(v));
const same = (a: unknown, b: unknown): boolean => a === b || written(a) === written(b);
/** Those of `list` that `has` does not hold as they are. Each is written out once: comparing every pair took seconds with a thousand memories. */
const notIn = (has: readonly Lesson[], list: readonly Lesson[]): Lesson[] => {
  const there = new Set(has.map(written));
  return list.filter((l) => !there.has(written(l)));
};
