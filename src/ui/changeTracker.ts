import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import { errorMessage } from '../core/engine';
import type { Logger } from '../core/engine';
import { Snapshots } from '../core/snapshots';
import type { ChangesState, FileChange, ReviewMark, SessionFileChange, TurnChanges } from '../shared/changes';
import { NO_CHANGES, sessionReview, splitPath } from '../shared/changes';
import type { Attachment, ChatMessage, EngineId } from '../shared/types';

/** One side of a diff: a file on disk, or text with a label (a snapshot, or nothing for a deleted file). */
export type DiffSide = { file: string } | { content: string; label: string };

export interface ChangeHost {
  log: Logger;
  storageDir: string | undefined;
  cwd(): string | undefined;
  /** The folder a session works in when it is not the project folder (a worktree session). */
  cwdFor?(engine: EngineId, sessionId: string): string | undefined;
  openDiff(left: DiffSide, right: DiffSide, title: string): Promise<void>;
  /** Remove a file the agent created (to the bin where the system has one). */
  deleteFile(absolute: string): Promise<void>;
  /** The status bar line while a review is open; undefined when it ends. */
  reviewStatus(text: string | undefined): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  /** The changes of the open session changed. */
  changed(engine: EngineId, sessionId: string, state: ChangesState): void;
  /** "turn 4": the number of the user's message among the session's messages, when it is open. */
  turnNumber(turnId: string): number | undefined;
  /** Files no model may see: what is noticed about changes leaves them out. */
  hidden?(file: string): boolean;
  /** The user had changes put back: their diff, the agent's lines as `+`. Only for those that went through. */
  undone?(diff: string): void;
  /** The user changed files of the last reply by hand: its diff, and theirs. */
  edited?(engine: EngineId, sessionId: string, agent: string, user: string): void;
}

interface StoredTurn extends TurnChanges {
  before: string;
  after: string;
}

interface Stored {
  v: 1;
  turns: StoredTurn[];
  /** The workspace after the last turn, whether or not it changed anything: the base for "the user changed…". */
  lastAfter?: string;
  session: SessionFileChange[];
  /** Earliest before-tree and latest after-tree of each file in `session`. */
  span: Record<string, { before: string; after: string }>;
  /** The branch at the end of the last turn. */
  branch?: string;
}

interface Pending {
  before: Promise<string | undefined>;
  known: Set<string>;
  at: number;
  /** The turn's key when it is known up front (a turn a reload cut off). */
  turnId?: string;
  /** The message went to the engine before its snapshot was ready: there is no baseline to compare with. */
  late?: boolean;
  /** The folder's last snapshot from before the message: equal to the one after the turn, nothing changed. */
  earlier?: string;
}

/** A turn's snapshot started a little ahead of `begin` (see `ChangeTracker.start`). */
export interface EarlyBaseline {
  snaps: Snapshots;
  tree: Promise<string | undefined>;
  earlier: string | undefined;
}

const MAX_TURNS = 200;
/** How long a message waits for the snapshot before it goes to the engine anyway. */
const BEGIN_WAIT_MS = 1500;
const NOTE_MAX_CHARS = 4000;
/** More than this is no single choice of the user's. */
const LEARN_MAX_CHARS = 40_000;

/**
 * What the agent changed in the workspace, turn by turn (see `Snapshots`), and the review of
 * those changes: open a file as a diff, keep it, or put it back.
 */
export class ChangeTracker {
  /** One snapshot store per folder: the project's, and each worktree's. */
  private snaps = new Map<string, Snapshots>();
  private pending = new Map<string, Pending>();
  private cache = new Map<string, Stored>();
  /** How many messages left a folder before their snapshot was ready. */
  private late = new Map<Snapshots, number>();
  private open: { engine: EngineId; sessionId: string } | undefined;
  private reviewing: { turnId?: string; path: string } | undefined;

  constructor(private readonly host: ChangeHost) {}

  /** The snapshots of the folder a session works in (the open session's without arguments). */
  private snapshots(engine = this.open?.engine, sessionId = this.open?.sessionId): Snapshots | undefined {
    const cwd = (engine && sessionId ? this.host.cwdFor?.(engine, sessionId) : undefined) ?? this.host.cwd();
    if (!this.host.storageDir || !Snapshots.usable(cwd)) return undefined;
    let snaps = this.snaps.get(cwd!);
    if (!snaps) {
      snaps = new Snapshots({ storageDir: this.host.storageDir, cwd: cwd!, log: this.host.log });
      this.snaps.set(cwd!, snaps);
    }
    return snaps;
  }

  /* ------------------------------------------------------------ turns */

  /** Get the folder's snapshot up to date before a message needs it. Never the baseline of a turn itself. */
  prepare(engine: EngineId, sessionId: string | undefined): void {
    void this.snapshots(engine, sessionId)?.prepare();
  }

  /** The user sent a message and its session is still being made: start its snapshot now, for `begin`. */
  start(engine: EngineId, sessionId: string | undefined): EarlyBaseline | undefined {
    const snaps = this.snapshots(engine, sessionId);
    return snaps && { snaps, earlier: snaps.latest?.tree, tree: snaps.snapshot().catch(() => undefined) };
  }

  /**
   * A message is about to be sent: take the workspace's picture. Resolves to a note for the
   * engine when the user changed files the agent had changed since its last turn (or undid them).
   * `early`: this message's own snapshot, when `start` began it already.
   */
  async begin(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], early?: EarlyBaseline): Promise<Attachment | undefined> {
    const snaps = this.snapshots(engine, sessionId);
    if (!snaps) return undefined;
    const mine = early?.snaps === snaps ? early : { earlier: snaps.latest?.tree, tree: snaps.snapshot().catch(() => undefined) };
    const pending: Pending = { before: mine.tree, known: new Set(messages.map((m) => m.id)), at: Date.now(), earlier: mine.earlier };
    this.pending.set(key(engine, sessionId), pending);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tree = await Promise.race([mine.tree, new Promise<'late'>((r) => (timer = setTimeout(() => r('late'), this.waitMs)))]);
    clearTimeout(timer);
    if (tree === 'late') {
      // From here on the agent may write files, so this snapshot, once done, may hold its edits: it is no baseline.
      pending.late = true;
      pending.before = Promise.resolve(undefined);
      this.late.set(snaps, (this.late.get(snaps) ?? 0) + 1);
      this.host.log.info(`Changes: the file snapshot was not ready after ${this.waitMs} ms, so this turn's changes are not tracked.`);
      return undefined;
    }
    if (!tree) return undefined;
    const stored = await this.read(engine, sessionId);
    if (!stored.lastAfter || stored.lastAfter === tree) return undefined;
    const paths = touched(stored.turns);
    if (paths.length === 0) return undefined;
    void this.noteEdits(engine, sessionId, snaps, stored, tree).catch((err) => this.host.log.warn(`Changes: ${errorMessage(err)}`));
    const patch = await snaps.patch(stored.lastAfter, tree, paths, NOTE_MAX_CHARS).catch(() => undefined);
    if (!patch) return undefined;
    return {
      id: `att_edits_${Date.now().toString(36)}`,
      kind: 'selection',
      name: 'Your edits since the last reply.diff',
      mime: 'text/x-diff',
      text: `Since your last reply, the user changed files that you had changed (this diff goes from the end of your last turn to now; a file put back to how it was before you changed it shows as your change reversed). Keep these changes.\n\n${patch}`,
    };
  }

  /** What the user changed by hand in the last reply's files. Files they put back count as undone, and another branch is no edit. */
  private async noteEdits(engine: EngineId, sessionId: string, snaps: Snapshots, stored: Stored, tree: string): Promise<void> {
    const last = stored.turns.at(-1);
    const { lastAfter } = stored;
    if (!this.host.edited || !last || last.untracked || !lastAfter || stored.branch !== (await branchOf(snaps.cwd))) return;
    const files = last.files.filter((f) => !this.mark(stored, last.turnId, f.path)?.includes('undone') && !this.host.hidden?.(f.path)).map((f) => f.path);
    if (!files.length) return;
    const [agent, user] = await Promise.all([snaps.patch(last.before, last.after, files, LEARN_MAX_CHARS), snaps.patch(lastAfter, tree, files, LEARN_MAX_CHARS)]);
    if (agent && user) this.host.edited(engine, sessionId, agent, user);
  }

  /** How long a message waits for its snapshot (the tests shorten it). */
  waitMs = BEGIN_WAIT_MS;

  /**
   * The diff of a finished turn, for a second opinion; files `skip` names are left out, and counted.
   * `through`: later turns that finished the same change, so the diff goes to the end of the last one.
   */
  async turnPatch(turnId: string, maxChars: number, skip: (file: string) => boolean, through: readonly string[] = []): Promise<{ diff: string; cut: boolean; leftOut: number } | undefined> {
    const ctx = await this.context();
    const turn = ctx?.stored.turns.find((t) => t.turnId === turnId);
    const snaps = this.snapshots();
    if (!turn || !snaps) return undefined;
    const later = ctx!.stored.turns.filter((t) => through.includes(t.turnId));
    const all = [...new Map([turn, ...later].flatMap((t) => t.files.map((f) => [f.path, f] as const))).values()];
    const files = all.filter((f) => !skip(f.path) && !(f.oldPath && skip(f.oldPath)));
    const leftOut = all.length - files.length;
    if (!files.length) return undefined;
    const whole = await snaps.patch(turn.before, (later.at(-1) ?? turn).after, files.flatMap((f) => (f.oldPath ? [f.oldPath, f.path] : [f.path])), Number.MAX_SAFE_INTEGER);
    if (!whole) return undefined;
    return { diff: whole.slice(0, maxChars), cut: whole.length > maxChars, leftOut };
  }

  /** The project as it was when a message of the open chat was sent: a tree, and the repository that holds it. */
  async baseline(turnId: string): Promise<{ dir: string; tree: string } | undefined> {
    const turn = (await this.context())?.stored.turns.find((t) => t.turnId === turnId);
    const snaps = this.snapshots();
    return turn && snaps && { dir: snaps.repository, tree: turn.before };
  }

  /** The snapshot a running turn started from, once taken (saved so a reload can still count the turn's changes). */
  beforeOf(engine: EngineId, sessionId: string): Promise<string | undefined> | undefined {
    return this.pending.get(key(engine, sessionId))?.before;
  }

  /**
   * A turn that a reload cut off: compare the workspace now with the snapshot it started from and
   * keep its changes like any turn's. Resolves to the number of files it changed, when that can be told.
   */
  async resume(engine: EngineId, sessionId: string, before: string, at: number, turnId: string | undefined, messages: () => Promise<readonly ChatMessage[]>): Promise<number | undefined> {
    if (!this.snapshots(engine, sessionId)) return undefined;
    if (!turnId) {
      const list = await messages().catch(() => [] as readonly ChatMessage[]);
      turnId = [...list].reverse().find((m) => m.role === 'user' && !m.id.startsWith('local_') && !m.shell)?.id;
    }
    this.pending.set(key(engine, sessionId), { before: Promise.resolve(before), known: new Set(), at, turnId });
    await this.end(engine, sessionId, messages);
    const stored = await this.read(engine, sessionId);
    const turn = stored.turns.find((t) => t.turnId === (turnId ?? `turn_${at}`));
    if (turn?.untracked) return undefined;
    return turn ? turn.files.length : stored.lastAfter === before ? 0 : undefined;
  }

  /** The turn is over: compare, and keep what changed. */
  async end(engine: EngineId, sessionId: string, messages: () => Promise<readonly ChatMessage[]>): Promise<void> {
    const k = key(engine, sessionId);
    const pending = this.pending.get(k);
    if (!pending) return;
    this.pending.delete(k);
    const snaps = this.snapshots(engine, sessionId);
    const lateBefore = snaps && this.late.get(snaps);
    const before = await pending.before;
    if (!snaps || (!before && !pending.late)) return;
    const after = await snaps.snapshot();
    if (!after) return;
    const stored = await this.read(engine, sessionId);
    stored.lastAfter = after;
    stored.branch = await branchOf(snaps.cwd);
    // The next message went out while this turn's last snapshot was still being made: it may hold that turn's edits.
    const untracked = pending.late || this.late.get(snaps) !== lateBefore;
    const same = after === (before ?? pending.earlier);
    const files = same || untracked || !before ? [] : ((await snaps.changes(before, after)) ?? []);
    const show = files.length > 0 || (untracked && !same);
    if (show) {
      const list = await messages().catch(() => [] as readonly ChatMessage[]);
      const turnId = pending.turnId ?? turnStarter(list, pending.known) ?? `turn_${pending.at}`;
      const turn: StoredTurn = { turnId, files, review: {}, at: Date.now(), before: before ?? after, after, ...(untracked ? { untracked: (await inRepository(snaps.cwd)) ? 'git' : 'folder' } : {}) };
      stored.turns = [...stored.turns.filter((t) => t.turnId !== turnId), turn].slice(-MAX_TURNS);
      await this.recount(snaps, stored);
    }
    await this.write(engine, sessionId, stored);
    if (show) this.publish(engine, sessionId, stored);
  }

  /** The session the chat shows: its changes, for the view. */
  async show(engine: EngineId, sessionId: string | undefined): Promise<ChangesState> {
    if (this.open && (this.open.engine !== engine || this.open.sessionId !== sessionId)) this.endReview();
    this.open = sessionId ? { engine, sessionId } : undefined;
    if (!sessionId) return NO_CHANGES;
    return this.view(await this.read(engine, sessionId));
  }

  /* ------------------------------------------------------------ review */

  /** Open a file of a turn (or of the session, without `turnId`) as a diff, and go on from there with Keep / Undo. */
  async review(turnId: string | undefined, file?: string): Promise<void> {
    const ctx = await this.context();
    if (!ctx) return;
    const list = this.scope(ctx.stored, turnId);
    if (list.length === 0) return this.host.notify('info', 'Nothing to review: no files changed.');
    const marks = (p: string) => this.mark(ctx.stored, turnId, p);
    const target = (file && list.find((f) => f.path === file)) || list.find((f) => !marks(f.path)) || list[0];
    this.reviewing = { turnId, path: target.path };
    await this.openDiff(ctx.stored, turnId, target);
    this.publish(ctx.engine, ctx.sessionId, ctx.stored);
  }

  /** Previous / next file of the review. */
  async step(delta: 1 | -1): Promise<void> {
    const ctx = await this.context();
    if (!ctx || !this.reviewing) return;
    const list = this.scope(ctx.stored, this.reviewing.turnId);
    if (list.length === 0) return this.endReview();
    const i = list.findIndex((f) => f.path === this.reviewing!.path);
    const next = list[(Math.max(0, i) + delta + list.length) % list.length];
    await this.review(this.reviewing.turnId, next.path);
  }

  /** Keep or undo the file open in the review (the editor's title bar buttons). */
  async decideCurrent(mark: ReviewMark): Promise<void> {
    if (!this.reviewing) return this.host.notify('info', 'No review is open. Click a changed file in the chat to start one.');
    const { turnId, path: file } = this.reviewing;
    await (mark === 'kept' ? this.keep(turnId, [file]) : this.undo(turnId, [file]));
  }

  async keep(turnId: string | undefined, files?: string[]): Promise<void> {
    const ctx = await this.context();
    if (!ctx) return;
    const list = files ?? this.scope(ctx.stored, turnId).map((f) => f.path);
    for (const f of list) this.setMark(ctx.stored, turnId, f, 'kept');
    await this.finish(ctx, turnId, list);
  }

  async undo(turnId: string | undefined, files?: string[]): Promise<void> {
    const ctx = await this.context();
    const snaps = this.snapshots();
    if (!ctx || !snaps) return;
    const scope = this.scope(ctx.stored, turnId);
    const list = files ?? scope.map((f) => f.path);
    const remove = (abs: string) => this.host.deleteFile(abs);
    const done: string[] = [];
    let merged = 0;
    for (const file of list) {
      const change = scope.find((f) => f.path === file);
      const span = this.span(ctx.stored, turnId, file);
      if (!change || !span) continue;
      const results = [await snaps.restore(file, span.before, span.after, remove)];
      if (change.oldPath) results.push(await snaps.restore(change.oldPath, span.before, span.after, remove));
      if (results.includes('conflict')) {
        await this.openDiff(ctx.stored, turnId, change);
        this.host.notify('warn', `${file} was not put back: you changed the same lines after the agent did. The diff is open: use the arrows between the two sides to take back what you want.`);
        continue;
      }
      if (results.includes('failed')) {
        this.host.notify('error', `Could not put back ${file}. See the OpenHub log for details.`);
        continue;
      }
      if (results.includes('merged')) merged++;
      this.setMark(ctx.stored, turnId, file, 'undone');
      done.push(file);
    }
    const learned = done.filter((f) => !this.host.hidden?.(f));
    const first = learned.length ? this.span(ctx.stored, turnId, learned[0]) : undefined;
    if (first && this.host.undone) {
      const diff = await snaps.patch(first.before, first.after, learned, LEARN_MAX_CHARS).catch(() => undefined);
      if (diff) this.host.undone(diff);
    }
    if (done.length) this.host.notify('info', `Put back ${done.length === 1 ? done[0] : `${done.length} files`}${merged ? '; your own later edits stay' : ''}. The agent will be told with your next message.`);
    await this.finish(ctx, turnId, done);
  }

  endReview(): void {
    if (!this.reviewing) return;
    this.reviewing = undefined;
    this.host.reviewStatus(undefined);
  }

  /* ------------------------------------------------------------ internals */

  private async finish(ctx: { engine: EngineId; sessionId: string; stored: Stored }, turnId: string | undefined, decided: string[]): Promise<void> {
    await this.write(ctx.engine, ctx.sessionId, ctx.stored);
    // The review moves on to the next file nobody decided on yet, and ends when there is none.
    if (this.reviewing && this.reviewing.turnId === turnId && decided.includes(this.reviewing.path)) {
      const list = this.scope(ctx.stored, turnId);
      const left = list.filter((f) => !this.mark(ctx.stored, turnId, f.path));
      if (left.length === 0) {
        this.endReview();
        this.host.notify('info', `All ${list.length === 1 ? 'changes' : `${list.length} files`} reviewed.`);
      } else {
        const i = list.findIndex((f) => f.path === this.reviewing!.path);
        const next = [...list.slice(i + 1), ...list.slice(0, i + 1)].find((f) => !this.mark(ctx.stored, turnId, f.path))!;
        this.reviewing = { turnId, path: next.path };
        await this.openDiff(ctx.stored, turnId, next);
      }
    }
    this.publish(ctx.engine, ctx.sessionId, ctx.stored);
  }

  private async openDiff(stored: Stored, turnId: string | undefined, change: FileChange): Promise<void> {
    const snaps = this.snapshots();
    const span = this.span(stored, turnId, change.path);
    if (!snaps || !span) return;
    const { name } = splitPath(change.path);
    const was = change.status === 'A' ? undefined : await snaps.show(span.before, change.oldPath ?? change.path);
    const number = turnId ? this.host.turnNumber(turnId) : undefined;
    const when = turnId ? (number ? `before turn ${number}` : 'before this turn') : 'before this session';
    const left: DiffSide = { content: was ? was.toString('utf8') : '', label: `${name} (${was ? when : 'new file'})` };
    const right: DiffSide = change.status === 'D' ? { content: '', label: `${name} (deleted)` } : { file: path.join(snaps.cwd, change.path) };
    const list = this.scope(stored, turnId);
    const i = Math.max(0, list.findIndex((f) => f.path === change.path));
    this.host.reviewStatus(`OpenHub · reviewing ${i + 1} of ${list.length}`);
    await this.host.openDiff(left, right, `${name} (${when}) ↔ ${name}`);
  }

  private scope(stored: Stored, turnId: string | undefined): FileChange[] {
    if (!turnId) return stored.session;
    return stored.turns.find((t) => t.turnId === turnId)?.files ?? [];
  }

  private mark(stored: Stored, turnId: string | undefined, file: string): ReviewMark | undefined {
    if (turnId) return stored.turns.find((t) => t.turnId === turnId)?.review[file];
    return sessionReview(stored.turns, file).review;
  }

  private setMark(stored: Stored, turnId: string | undefined, file: string, mark: ReviewMark): void {
    for (const t of stored.turns) {
      if (turnId && t.turnId !== turnId) continue;
      if (t.files.some((f) => f.path === file)) t.review = { ...t.review, [file]: mark };
    }
    stored.session = stored.session.map((f) => (f.path === file ? { ...f, ...sessionReview(stored.turns, file) } : f));
  }

  private span(stored: Stored, turnId: string | undefined, file: string): { before: string; after: string } | undefined {
    if (!turnId) return stored.span[file];
    const t = stored.turns.find((x) => x.turnId === turnId);
    return t ? { before: t.before, after: t.after } : undefined;
  }

  /** The whole session: each file from before the first turn that touched it to the end of the last one. */
  private async recount(snaps: Snapshots, stored: Stored): Promise<void> {
    const span: Stored['span'] = {};
    const tracked = stored.turns.filter((t) => !t.untracked);
    for (const t of tracked) {
      for (const f of t.files) {
        const s = span[f.path];
        span[f.path] = { before: s?.before ?? t.before, after: t.after };
      }
    }
    // The last tracked turn's end: an untracked one after it stays out of what the session's Undo takes back.
    const last = tracked[tracked.length - 1]?.after;
    const groups = new Map<string, string[]>();
    for (const [p, s] of Object.entries(span)) {
      if (last) s.after = last;
      groups.set(s.before, [...(groups.get(s.before) ?? []), p]);
    }
    const session: SessionFileChange[] = [];
    for (const [before, paths] of groups) {
      // A rename's old path has to be in the pathspec, or git sees an add only.
      const olds = stored.turns.flatMap((t) => t.files.filter((f) => f.oldPath && paths.includes(f.path)).map((f) => f.oldPath!));
      const found = (await snaps.changes(before, last ?? before, [...paths, ...olds])) ?? [];
      for (const f of found) if (paths.includes(f.path)) session.push({ ...f, ...sessionReview(stored.turns, f.path) });
    }
    const order = new Map(Object.keys(span).map((p, i) => [p, i]));
    session.sort((a, b) => (order.get(a.path) ?? 0) - (order.get(b.path) ?? 0));
    stored.session = session;
    stored.span = span;
  }

  private view(stored: Stored): ChangesState {
    const turns = stored.turns.map(({ before: _b, after: _a, ...t }) => t);
    let reviewing: ChangesState['reviewing'];
    if (this.reviewing) {
      const list = this.scope(stored, this.reviewing.turnId);
      const index = list.findIndex((f) => f.path === this.reviewing!.path);
      if (index >= 0) reviewing = { turnId: this.reviewing.turnId, path: this.reviewing.path, index, total: list.length };
    }
    return { turns, session: stored.session, ...(reviewing ? { reviewing } : {}) };
  }

  private publish(engine: EngineId, sessionId: string, stored: Stored): void {
    if (this.open?.engine === engine && this.open.sessionId === sessionId) this.host.changed(engine, sessionId, this.view(stored));
  }

  private async context(): Promise<{ engine: EngineId; sessionId: string; stored: Stored } | undefined> {
    if (!this.open) return undefined;
    const { engine, sessionId } = this.open;
    return { engine, sessionId, stored: await this.read(engine, sessionId) };
  }

  private file(engine: EngineId, sessionId: string): string | undefined {
    if (!this.host.storageDir) return undefined;
    return path.join(this.host.storageDir, 'changes', engine, `${sessionId.replace(/[^A-Za-z0-9._-]/g, '_')}.json`);
  }

  private async read(engine: EngineId, sessionId: string): Promise<Stored> {
    const k = key(engine, sessionId);
    const hit = this.cache.get(k);
    if (hit) return hit;
    let stored: Stored = { v: 1, turns: [], session: [], span: {} };
    const file = this.file(engine, sessionId);
    if (file) {
      try {
        const parsed = JSON.parse(await fs.readFile(file, 'utf8')) as Stored;
        if (parsed?.v === 1 && Array.isArray(parsed.turns)) stored = { ...stored, ...parsed };
      } catch {
        // No changes recorded yet.
      }
    }
    this.cache.set(k, stored);
    return stored;
  }

  private async write(engine: EngineId, sessionId: string, stored: Stored): Promise<void> {
    const file = this.file(engine, sessionId);
    if (!file) return;
    try {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(stored));
    } catch (err) {
      this.host.log.warn(`Could not save the changes of a session: ${err instanceof Error ? err.message : String(err)}`);
    }
  }
}

/** Whether the folder is inside a git repository (a worktree's `.git` is a file). */
/** The branch a folder is on, read from git's own file; undefined outside a repository. */
async function branchOf(cwd: string): Promise<string | undefined> {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    const git = path.join(dir, '.git');
    const st = await fs.stat(git).catch(() => undefined);
    if (st) {
      // A worktree has a file that names its folder.
      const at = st.isDirectory() ? git : path.resolve(dir, (await fs.readFile(git, 'utf8').catch(() => '')).replace(/^gitdir:\s*/, '').trim());
      return (await fs.readFile(path.join(at, 'HEAD'), 'utf8').catch(() => '')).trim() || undefined;
    }
    if (dir === path.dirname(dir)) return undefined;
  }
}

async function inRepository(cwd: string): Promise<boolean> {
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    if (await fs.stat(path.join(dir, '.git')).then(() => true, () => false)) return true;
    if (dir === path.dirname(dir)) return false;
  }
}

function key(engine: EngineId, sessionId: string): string {
  return `${engine}|${sessionId}`;
}

/** Every path the agent changed in the session, renames' old paths too. */
function touched(turns: readonly StoredTurn[]): string[] {
  const set = new Set<string>();
  for (const t of turns) {
    for (const f of t.files) {
      set.add(f.path);
      if (f.oldPath) set.add(f.oldPath);
    }
  }
  return [...set];
}

/** The user's message that started the turn: the first one that was not there before it. */
function turnStarter(messages: readonly ChatMessage[], known: Set<string>): string | undefined {
  const fresh = messages.find((m) => m.role === 'user' && !m.id.startsWith('local_') && !known.has(m.id));
  if (fresh) return fresh.id;
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user' && !messages[i].id.startsWith('local_')) return messages[i].id;
  return undefined;
}
