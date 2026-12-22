import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ChatMessage, EngineId, SessionInfo } from '../shared/types';
import { atomicWrite, slicer } from './atomicFile';
import { newId } from './ids';

export interface StoredSession {
  info: SessionInfo;
  messages: ChatMessage[];
  /** Engine-private data, e.g. the Claude Code session id used for `--resume`. */
  meta: Record<string, unknown>;
}

interface IndexEntry {
  info: SessionInfo;
  scope: string;
  /** The id the engine's CLI knows this conversation by, when it has one (see `refKey`). */
  ref?: string;
}

/** A session file as written: `rev` names this very version of it, for the journal beside it. */
type SessionFile = StoredSession & { scope?: string; rev?: string };

/**
 * What a running reply has added to its session file, in `<id>.journal` beside it: everything
 * after the first `keep` messages. It counts only on top of the version of the file it was made
 * for (`rev`), so one left behind by a crash is used once and an outdated one never.
 */
interface Journal {
  rev: string;
  info: SessionInfo;
  keep: number;
  messages: ChatMessage[];
  /** Without the lists that only grow (`GROWING`): of those, what came after the first `n`. */
  meta: Record<string, unknown>;
  grown: Record<string, { keep: number; added: unknown[] }>;
}

/** `meta` lists that are only ever added to and get as long as the conversation (what Direct BYOK and Copilot send). */
const GROWING = ['wire'];

/** What the file on disk held when the running reply started. */
interface Base {
  rev: string;
  keep: number;
  grown: Record<string, number>;
  /** Marks in `meta` that say older messages were put right: a new one means the start of the file changed too. */
  marks: string;
}

/** Below this many messages a session is put into JSON in one go; a longer one in slices, so the editor stays free. */
const SLICED_FROM = 40;

/** Conversations kept in memory at once. Others stay on disk until opened. */
const MAX_LOADED = 8;

/**
 * Session storage on the user's own disk, for engines that have no session store of their
 * own (Direct BYOK, VS Code LM) or whose transcripts we mirror (Claude Code, Codex).
 *
 * Layout under `<storageDir>/sessions/<engine>/`: one JSON file per session plus
 * `index.json` with only the titles and dates. Listing reads the index; a conversation's
 * messages are read when it is opened, and only the few most recent stay in memory, so
 * memory use does not grow with the number of sessions kept. While a reply runs, only what it
 * adds is saved every few seconds, to `<id>.journal`; the whole file is written once at its end.
 */
export class LocalSessionStore {
  /** Every session's info, by id (all scopes). */
  private index = new Map<string, IndexEntry>();
  /** Loaded conversations, oldest first (LRU). */
  private loadedSessions = new Map<string, StoredSession>();
  /** Sessions that must stay loaded (a turn is running). */
  private pinned = new Set<string>();
  private writes = new Map<string, Promise<void>>();
  private indexWrite: Promise<void> = Promise.resolve();
  /** The index as it was last written, or is about to be: the same one is not written again. */
  private indexText = '';
  /** The version of each loaded session's file, when memory held the same at that moment. */
  private revs = new Map<string, string>();
  /** Set while a reply runs (`beginTurn`). */
  private bases = new Map<string, Base>();
  private journaled = new Map<string, string>();
  private loading: Promise<void> | undefined;
  /** CLI conversations the user deleted from the history here: not listed again (the CLI's own copy is left alone). */
  private hiddenRefs = new Set<string>();

  /**
   * @param keepDays Sessions not updated for this many days are deleted when the store is
   *   first read (once per VS Code session). 0 keeps everything. Default 30, like Claude Code.
   * @param refKey The `meta` key under which the engine keeps its CLI's id of a conversation
   *   (`claudeSessionId`, `codexThreadId`). The index remembers it, so the conversations the CLI
   *   has saved can be told from the ones already kept here without opening every file.
   */
  constructor(private readonly storageDir: string, private readonly engine: EngineId, private readonly scope: string, private readonly keepDays = 30, private readonly refKey?: string) {}

  private refOf(meta: Record<string, unknown> | undefined): string | undefined {
    const v = this.refKey ? meta?.[this.refKey] : undefined;
    return typeof v === 'string' && v ? v : undefined;
  }

  /** The CLI ids of every conversation kept here (any workspace). */
  async refs(): Promise<Set<string>> {
    await this.load();
    const out = new Set<string>();
    for (const e of this.index.values()) if (e.ref) out.add(e.ref);
    return out;
  }

  /** The session kept here for a CLI conversation, if there is one in this workspace. */
  async byRef(ref: string): Promise<SessionInfo | undefined> {
    await this.load();
    for (const e of this.index.values()) if (e.ref === ref && e.scope === this.scope) return e.info;
    return undefined;
  }

  async hidden(): Promise<Set<string>> {
    await this.load();
    return this.hiddenRefs;
  }

  async hide(ref: string): Promise<void> {
    await this.load();
    if (this.hiddenRefs.has(ref)) return;
    this.hiddenRefs.add(ref);
    await this.writeIndex();
  }

  private get dir(): string {
    return path.join(this.storageDir, 'sessions', this.engine);
  }

  private file(id: string): string {
    return path.join(this.dir, `${id.replace(/[^\w.-]/g, '_')}.json`);
  }

  private journal(id: string): string {
    return this.file(id).replace(/json$/, 'journal');
  }

  /** A session's file with what a reply had added when the window went away in the middle of it. */
  private async readSession(id: string): Promise<{ session: SessionFile; cut: boolean }> {
    const session = JSON.parse(await fs.readFile(this.file(id), 'utf8')) as SessionFile;
    session.messages ??= [];
    session.meta ??= {};
    try {
      const j = JSON.parse(await fs.readFile(this.journal(id), 'utf8')) as Journal;
      if (!session.rev || j.rev !== session.rev || !Array.isArray(j.messages) || j.keep > session.messages.length) return { session, cut: false };
      const meta = { ...j.meta };
      for (const [k, g] of Object.entries(j.grown)) meta[k] = [...((session.meta[k] as unknown[] | undefined) ?? []).slice(0, g.keep), ...g.added];
      return { session: { ...session, info: j.info, messages: [...session.messages.slice(0, j.keep), ...j.messages], meta }, cut: true };
    } catch {
      return { session, cut: false };
    }
  }

  private get indexFile(): string {
    return path.join(this.dir, 'index.json');
  }

  private load(): Promise<void> {
    this.loading ??= this.readIndex().then(() => this.prune());
    return this.loading;
  }

  /** Delete sessions older than `keepDays` (every workspace's, since they share the folder). */
  private async prune(): Promise<void> {
    if (!(this.keepDays > 0)) return;
    const cutoff = Date.now() - this.keepDays * 86_400_000;
    const old = [...this.index.values()].filter((e) => e.info.updatedAt < cutoff && !this.pinned.has(e.info.id) && !this.loadedSessions.has(e.info.id));
    if (!old.length) return;
    for (const e of old) {
      this.index.delete(e.info.id);
      await fs.rm(this.file(e.info.id), { force: true }).catch(() => undefined);
      await fs.rm(this.journal(e.info.id), { force: true }).catch(() => undefined);
    }
    await this.writeIndex();
  }

  private async readIndex(): Promise<void> {
    try {
      const raw = JSON.parse(await fs.readFile(this.indexFile, 'utf8')) as { version?: number; sessions?: IndexEntry[]; hidden?: string[] };
      for (const e of raw.sessions ?? []) if (e?.info?.id) this.index.set(e.info.id, { info: e.info, scope: e.scope ?? '', ref: e.ref });
      for (const h of raw.hidden ?? []) if (typeof h === 'string') this.hiddenRefs.add(h);
      // An index written before CLI ids were kept in it: read them from the session files, once.
      if (this.refKey && (raw.version ?? 1) < 2 && this.index.size) {
        for (const e of this.index.values()) {
          try {
            e.ref = this.refOf((JSON.parse(await fs.readFile(this.file(e.info.id), 'utf8')) as StoredSession).meta);
          } catch {
            /* a session whose file is gone has no CLI id to remember */
          }
        }
        await this.writeIndex();
      }
      return;
    } catch {
      /* no index yet: build it from the session files (sessions saved by older versions) */
    }
    let names: string[];
    try {
      names = await fs.readdir(this.dir);
    } catch {
      return;
    }
    for (const n of names) {
      if (!n.endsWith('.json') || n === 'index.json') continue;
      try {
        const s = JSON.parse(await fs.readFile(path.join(this.dir, n), 'utf8')) as StoredSession & { scope?: string };
        if (s?.info?.id) this.index.set(s.info.id, { info: s.info, scope: s.scope ?? '', ref: this.refOf(s.meta) });
      } catch {
        /* ignore corrupt files */
      }
    }
    if (this.index.size) await this.writeIndex();
  }

  private writeIndex(): Promise<void> {
    const snapshot = JSON.stringify({ version: 2, sessions: [...this.index.values()], hidden: this.hiddenRefs.size ? [...this.hiddenRefs] : undefined });
    if (snapshot === this.indexText) return this.indexWrite;
    this.indexText = snapshot;
    this.indexWrite = this.indexWrite
      .catch(() => undefined)
      .then(() => atomicWrite(this.indexFile, snapshot))
      .catch((err) => {
        // It is not on disk: the next change writes it, whether or not it is a new one.
        if (this.indexText === snapshot) this.indexText = '';
        throw err;
      });
    return this.indexWrite;
  }

  /** Sessions of this workspace, newest first. Reads only the index. */
  async list(): Promise<SessionInfo[]> {
    await this.load();
    return [...this.index.values()]
      .filter((e) => e.scope === this.scope)
      .map((e) => e.info)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** Sessions of every workspace, newest first, each with the folder it belongs to. Reads only the index. */
  async listAll(): Promise<SessionInfo[]> {
    await this.load();
    return [...this.index.values()]
      .filter((e) => e.scope)
      .map((e) => ({ ...e.info, directory: e.scope }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  /** The messages of a session of any workspace, to read: it is not loaded into this workspace's sessions. */
  async peek(id: string): Promise<ChatMessage[] | undefined> {
    await this.load();
    if (!this.index.has(id)) return undefined;
    const loaded = this.loadedSessions.get(id);
    if (loaded) return loaded.messages;
    try {
      return (await this.readSession(id)).session.messages;
    } catch {
      return undefined;
    }
  }

  async get(id: string): Promise<StoredSession | undefined> {
    await this.load();
    const loaded = this.loadedSessions.get(id);
    if (loaded) {
      this.touch(id, loaded);
      return loaded;
    }
    const entry = this.index.get(id);
    if (!entry || entry.scope !== this.scope) return undefined;
    try {
      const { session: s, cut } = await this.readSession(id);
      // Another call may have loaded it while we were reading.
      const again = this.loadedSessions.get(id);
      if (again) return again;
      const session: StoredSession = { info: entry.info, messages: s.messages, meta: s.meta };
      // With a cut-off reply added, memory is ahead of the file: the next save writes it whole.
      if (s.rev && !cut) this.revs.set(id, s.rev);
      else this.revs.delete(id);
      this.touch(id, session);
      return session;
    } catch {
      return undefined;
    }
  }

  async put(session: StoredSession): Promise<void> {
    await this.load();
    this.touch(session.info.id, session);
    await this.persist(session.info.id);
  }

  /** Keep a session in memory while a turn writes to it. */
  pin(id: string): void {
    this.pinned.add(id);
  }

  unpin(id: string): void {
    this.pinned.delete(id);
    this.evict();
  }

  private touch(id: string, session: StoredSession): void {
    this.loadedSessions.delete(id);
    this.loadedSessions.set(id, session);
    this.evict();
  }

  private evict(): void {
    for (const id of this.loadedSessions.keys()) {
      if (this.loadedSessions.size <= MAX_LOADED) break;
      if (this.pinned.has(id) || this.writes.has(id)) continue;
      this.loadedSessions.delete(id);
      this.revs.delete(id);
    }
  }

  /**
   * A reply starts: from here on `autosave` writes only what comes after the first `keep`
   * messages. Call it before the reply's own messages are added.
   */
  beginTurn(id: string): void {
    const session = this.loadedSessions.get(id);
    const rev = this.revs.get(id);
    this.bases.delete(id);
    this.journaled.delete(id);
    // A file of an older version, or one that memory is ahead of: the first save writes it whole.
    if (!session || !rev || this.writes.has(id)) return;
    this.bases.set(id, this.baseOf(session, rev, session.messages.length));
  }

  private baseOf(session: StoredSession, rev: string, keep: number): Base {
    const grown: Base['grown'] = {};
    for (const k of GROWING) if (Array.isArray(session.meta[k])) grown[k] = (session.meta[k] as unknown[]).length;
    return { rev, keep, grown, marks: marksOf(session.meta) };
  }

  /** The version of a session's file, from its first bytes. */
  private async revOnDisk(id: string): Promise<string | undefined> {
    const fh = await fs.open(this.file(id), 'r').catch(() => undefined);
    if (!fh) return undefined;
    try {
      const { buffer, bytesRead } = await fh.read(Buffer.alloc(16_384), 0, 16_384, 0);
      return /^\{"scope":"(?:[^"\\]|\\.)*","rev":"([^"]+)"/.exec(buffer.toString('utf8', 0, bytesRead))?.[1];
    } finally {
      await fh.close();
    }
  }

  endTurn(id: string): void {
    this.bases.delete(id);
    this.journaled.delete(id);
  }

  /** Save what the running reply has added so far; the whole session where that is not enough. */
  autosave(id: string, keep: number): Promise<void> {
    const session = this.loadedSessions.get(id);
    if (!session) return Promise.resolve();
    const base = this.bases.get(id);
    if (!base || base.marks !== marksOf(session.meta) || this.revs.get(id) !== base.rev) {
      // The next ones go on from the file written now. Noted before it is: the lists only get longer.
      const next = this.baseOf(session, '', Math.min(keep, session.messages.length));
      return this.persist(id).then(() => {
        const rev = this.revs.get(id);
        if (rev && this.pinned.has(id)) this.bases.set(id, { ...next, rev });
      });
    }
    return this.enqueue(id, async () => {
      if (this.bases.get(id) !== base) return;
      // Written by another window since this one read it: a journal on top of that would say nothing.
      if (!this.journaled.has(id) && (await this.revOnDisk(id)) !== base.rev) {
        this.revs.delete(id);
        void this.autosave(id, keep).catch(() => undefined);
        return;
      }
      const meta: Record<string, unknown> = { ...session.meta };
      const grown: Journal['grown'] = {};
      for (const k of GROWING) {
        const list = meta[k];
        if (!Array.isArray(list)) continue;
        const from = Math.min(base.grown[k] ?? 0, list.length);
        grown[k] = { keep: from, added: list.slice(from) };
        delete meta[k];
      }
      const text = JSON.stringify({ rev: base.rev, info: session.info, keep: base.keep, messages: session.messages.slice(base.keep), meta, grown } satisfies Journal);
      if (this.journaled.get(id) === text) return;
      await atomicWrite(this.journal(id), text);
      this.journaled.set(id, text);
      this.index.set(id, { info: session.info, scope: this.scope, ref: this.refOf(session.meta) });
      await this.writeIndex();
    });
  }

  /** Save a loaded session whole. */
  persist(id: string): Promise<void> {
    const session = this.loadedSessions.get(id);
    if (!session) return Promise.resolve();
    this.index.set(id, { info: session.info, scope: this.scope, ref: this.refOf(session.meta) });
    return this.enqueue(id, async () => {
      const rev = newId('rev');
      this.revs.delete(id);
      // Put together at write time, so the latest state is what lands on disk.
      await atomicWrite(this.file(id), sessionJson(session, this.scope, rev));
      this.revs.set(id, rev);
      // The file is ahead of any journal now; were this to fail, its `rev` tells the same.
      await fs.rm(this.journal(id), { force: true }).catch(() => undefined);
      await this.writeIndex();
    });
  }

  /** One write at a time per session, so a slow disk cannot interleave two. */
  private enqueue(id: string, write: () => Promise<void>): Promise<void> {
    const prev = this.writes.get(id) ?? Promise.resolve();
    const next = prev
      .catch(() => undefined)
      .then(write)
      .finally(() => {
        if (this.writes.get(id) === next) {
          this.writes.delete(id);
          this.evict();
        }
      });
    this.writes.set(id, next);
    return next;
  }

  async delete(id: string): Promise<void> {
    await this.load();
    this.loadedSessions.delete(id);
    this.pinned.delete(id);
    this.revs.delete(id);
    this.endTurn(id);
    await (this.writes.get(id) ?? Promise.resolve()).catch(() => undefined);
    this.index.delete(id);
    await fs.rm(this.file(id), { force: true });
    await fs.rm(this.journal(id), { force: true });
    await this.writeIndex();
  }

  /** Wait for every pending write (used when VS Code shuts down). */
  async flush(): Promise<void> {
    await Promise.all([...this.writes.values()].map((w) => w.catch(() => undefined)));
    await this.indexWrite.catch(() => undefined);
  }

  /** How many conversations are in memory right now (for tests). */
  get loadedCount(): number {
    return this.loadedSessions.size;
  }
}

/** Marks like `costPerTurn: true`, which an engine sets once it has put the older messages right. */
function marksOf(meta: Record<string, unknown>): string {
  return Object.keys(meta)
    .filter((k) => meta[k] === true)
    .sort()
    .join();
}

/** The text of a session file, in pieces. A long one is put together a few milliseconds at a time. */
async function* sessionJson(session: StoredSession, scope: string, rev: string): AsyncGenerator<string> {
  const { messages, ...rest } = session;
  if (messages.length < SLICED_FROM) {
    yield JSON.stringify({ scope, rev, ...rest, messages });
    return;
  }
  // The lists as they are now: whatever is added meanwhile is saved by the write that follows it.
  const now = messages.slice();
  const grown = GROWING.filter((k) => Array.isArray(rest.meta[k])).map((k) => [k, (rest.meta[k] as unknown[]).slice()] as const);
  const meta = Object.fromEntries(Object.entries(rest.meta).filter(([k]) => !grown.some(([g]) => g === k)));
  const pause = slicer();
  const list = async function* (items: readonly unknown[]): AsyncGenerator<string> {
    let piece = '[';
    for (let i = 0; i < items.length; i++) {
      piece += (i ? ',' : '') + JSON.stringify(items[i]);
      if (piece.length > 1_000_000) {
        yield piece;
        piece = '';
      }
      await pause();
    }
    yield `${piece}]`;
  };
  yield JSON.stringify({ scope, rev, info: rest.info, meta }).slice(0, -2);
  let comma = Object.values(meta).some((v) => v !== undefined);
  for (const [name, items] of grown) {
    yield `${comma ? ',' : ''}${JSON.stringify(name)}:`;
    yield* list(items);
    comma = true;
  }
  yield '},"messages":';
  yield* list(now);
  yield '}';
}

/**
 * Sessions an engine saved for a workspace, read from disk without starting the engine.
 * Used to show every engine's history in one list.
 */
export async function listStoredSessions(storageDir: string, engine: EngineId, scope: string): Promise<SessionInfo[]> {
  return new LocalSessionStore(storageDir, engine, scope).list();
}
