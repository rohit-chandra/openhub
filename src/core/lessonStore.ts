import { createHash } from 'node:crypto';
import { LESSON_CHARS, cleanLesson, lessonKey } from '../shared/lessons';
import type { Lesson, LessonFrom } from '../shared/lessons';
import { findExecutable, runCapture } from './process';
import type { KeyValueStore } from './usageLedger';

const KEY = 'lessons.v1';
/** The copy VS Code's Settings Sync carries, while the user has that switched on. */
export const SYNCED_KEY = 'lessons.synced';
/** How long a removed lesson is remembered as removed, for a computer that was off meanwhile. */
const GONE_MS = 180 * 86_400_000;
const MAX = 500;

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

/** What comes back from storage may be older, or from another computer: only whole lessons count. */
function read(raw: unknown): Lesson[] {
  if (!Array.isArray(raw)) return [];
  const out: Lesson[] = [];
  for (const x of raw as Partial<Lesson>[]) {
    if (!x || typeof x.id !== 'string' || typeof x.scope !== 'string' || typeof x.changed !== 'number') continue;
    const text = typeof x.text === 'string' ? cleanLesson(x.text) : '';
    if (!x.gone && !text) continue;
    const from: LessonFrom = x.from === 'said' || x.from === 'fixed' ? x.from : 'own';
    out.push({ id: x.id, text: x.gone ? '' : text, scope: x.scope, from, at: typeof x.at === 'number' ? x.at : x.changed, changed: x.changed, ...(x.gone ? { gone: true } : {}) });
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
  return [...by.values()].filter((l) => !l.gone || now - l.changed < GONE_MS).sort((x, y) => x.at - y.at || (x.id < y.id ? -1 : 1)).slice(-MAX);
}

/**
 * The lessons, in VS Code's own state: it is shared by every window of this computer, WSL and
 * remote ones too, and an uninstall leaves it (an extension's storage folder is deleted then).
 *
 * With sync on, a second copy goes to the user's other computers. The first one stays the truth
 * here: Settings Sync replaces a whole value, so what it brings is merged in and never taken over.
 */
export class LessonStore {
  constructor(
    private readonly state: KeyValueStore,
    private readonly syncOn: () => boolean,
    private readonly syncKeys: (keys: string[]) => void,
  ) {}

  /** VS Code keeps the synced keys per version of an extension, so they are named at every start. */
  async start(): Promise<void> {
    if (this.syncOn()) {
      this.syncKeys([SYNCED_KEY]);
      await this.change((l) => l);
    } else if (this.state.get(SYNCED_KEY) !== undefined) {
      await this.state.update(SYNCED_KEY, undefined);
      this.syncKeys([]);
    }
  }

  /** Read anew each time: another window or computer may have changed them. */
  private all(): Lesson[] {
    return mergeLessons(read(this.state.get(KEY)), this.syncOn() ? read(this.state.get(SYNCED_KEY)) : []);
  }

  /** The project's lessons, newest last, then the ones for all projects. One text counts once. */
  list(scope: string): Lesson[] {
    const here = this.all().filter((l) => !l.gone);
    const seen = new Set<string>();
    return [...here.filter((l) => l.scope === scope), ...here.filter((l) => l.scope === 'all')].filter((l) => !seen.has(lessonKey(l.text)) && !!seen.add(lessonKey(l.text)));
  }

  /** How many lessons other projects have. */
  others(scope: string): number {
    return this.all().filter((l) => !l.gone && l.scope !== scope && l.scope !== 'all').length;
  }

  private async change(f: (list: Lesson[]) => Lesson[]): Promise<void> {
    const next = mergeLessons(read(f(this.all())), []);
    if (!same(next, this.state.get(KEY))) await this.state.update(KEY, next);
    if (!this.syncOn()) return;
    // A folder without a remote has only a path, which means nothing on another computer.
    const away = next.filter((l) => !l.scope.startsWith('f:'));
    if (!same(away, this.state.get(SYNCED_KEY))) await this.state.update(SYNCED_KEY, away);
  }

  async put(l: Lesson): Promise<void> {
    await this.change((list) => [...list.filter((x) => x.id !== l.id), { ...l, text: l.text.slice(0, LESSON_CHARS) }]);
  }

  /** Also a second copy of the same text, which two computers may have learned on their own. */
  async remove(id: string, now = Date.now()): Promise<void> {
    await this.change((list) => {
      const it = list.find((l) => l.id === id);
      return list.map((l) => (it && (l.id === id || (!l.gone && l.scope === it.scope && lessonKey(l.text) === lessonKey(it.text))) ? gone(l, now) : l));
    });
  }

  async clear(now = Date.now()): Promise<void> {
    await this.change((list) => list.map((l) => (l.gone ? l : gone(l, now))));
  }

  /** The folder got a remote: its lessons go with it. */
  async adopt(folder: string, scope: string, now = Date.now()): Promise<void> {
    if (folder !== scope && this.all().some((l) => l.scope === folder && !l.gone)) await this.change((list) => list.map((l) => (l.scope === folder && !l.gone ? { ...l, scope, changed: Math.max(now, l.changed + 1) } : l)));
  }
}

const gone = (l: Lesson, now: number): Lesson => ({ id: l.id, text: '', scope: l.scope, from: l.from, at: l.at, changed: Math.max(now, l.changed + 1), gone: true });
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
