import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { copyTitle } from '../shared/elsewhere';
import type { ElsewhereAction, ElsewhereProgram, ElsewhereView, SessionElsewhere } from '../shared/elsewhere';
import type { EngineId, SessionInfo } from '../shared/types';

const COPIES_KEY = 'elsewhere.copies';
/** Copies whose line in the conversation is remembered. */
const MAX_COPIES = 100;
/** How often the open session is read again after something changed there. */
const READS = 2;

export interface ElsewhereHost {
  log: Logger;
  state: { get<T>(key: string): T | undefined; update(key: string, value: unknown): unknown };
  open(): { engine: Engine; sessionId: string | undefined; idle: boolean; visible: boolean };
  /** Sessions of an engine with a message that is due and waits. */
  waiting(engine: EngineId): string[];
  view(): ElsewhereView;
  set(patch: Partial<ElsewhereView>): void;
  /** A session became free: what waits for it can go out. */
  freed(): void;
  /** Show what the other side added to the open conversation. */
  read(): void;
  title(sessionId: string): string | undefined;
  lastMessage(): string | undefined;
  /** The copy exists: list it, take the waiting messages along, open it, and put `text` in the message box. */
  openCopy(from: string, copy: SessionInfo, text: string): Promise<void>;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

/**
 * Sessions that another program has open at the same time (see `src/shared/elsewhere.ts`): asks the
 * engine while the chat is on screen or a message waits, holds back what cannot go out, and makes
 * the copy to go on in.
 */
export class Elsewhere {
  /** How often the engine is asked (the tests shorten it). */
  everyMs = 4000;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private asking: Promise<void> | undefined;
  private disposed = false;
  private copying = false;
  /**
   * The open session is read again at the next looks: a program says it is done a moment before the
   * end of its reply is in the conversation's file, and a session can be opened just then.
   */
  private again: { sessionId: string; left: number; changed: boolean } | undefined;
  /** Sessions the user goes on with here although a reply is being written there, until that one is done. */
  private readonly allowed = new Set<string>();

  constructor(private readonly c: ElsewhereHost) {}

  /** Another session, engine or activity, or the chat was shown: look again soon. */
  changed(): void {
    this.arm(100);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
  }

  private arm(ms: number): void {
    clearTimeout(this.timer);
    if (this.disposed) return;
    this.timer = setTimeout(() => void this.refresh(), ms);
    this.timer.unref?.();
  }

  at(engine: EngineId, sessionId: string | undefined): SessionElsewhere | undefined {
    return engine === this.c.open().engine.id ? this.c.view().sessions.find((s) => s.sessionId === sessionId) : undefined;
  }

  /** Whether a message for this session has to wait for the other program. */
  holds(engine: EngineId, sessionId: string | undefined): boolean {
    const state = this.at(engine, sessionId)?.state;
    return state === 'held' || (state === 'busy' && !this.allowed.has(sessionId!));
  }

  /** The same for the open session, asked again right now: a reply may have begun there a moment ago. */
  async holdsNow(): Promise<boolean> {
    const { engine, sessionId } = this.c.open();
    if (!engine.elsewhere || !sessionId) return false;
    await this.refresh();
    return this.at(engine.id, sessionId)?.state === 'busy' && this.holds(engine.id, sessionId);
  }

  /** "Send now", "Continue here": the user knows, and goes on here. */
  allow(sessionId: string): void {
    this.allowed.add(sessionId);
  }

  /** A message went out in a session that is merely open there: the card has been read. */
  sent(sessionId: string): void {
    if (this.c.view().sessions.some((s) => s.sessionId === sessionId && s.state === 'open')) this.close(sessionId);
  }

  private close(sessionId: string): void {
    const { closed } = this.c.view();
    if (!closed.includes(sessionId)) this.c.set({ closed: [...closed, sessionId] });
  }

  /** The engine did not take a message for this session. */
  refused(sessionId: string): void {
    const v = this.c.view();
    this.c.set({ sessions: [...v.sessions.filter((s) => s.sessionId !== sessionId), { sessionId, state: 'held' }], closed: v.closed.filter((id) => id !== sessionId) });
    this.arm(this.everyMs);
  }

  /** The line of a copy, for the session that is open now. */
  viewChanged(): void {
    const { engine, sessionId } = this.c.open();
    const kept = sessionId ? this.copies()[`${engine.id}|${sessionId}`] : undefined;
    // v0.40.1 kept the message's id alone.
    const copied = typeof kept === 'string' ? { upTo: kept } : kept;
    if (copied?.upTo !== this.c.view().copied?.upTo) this.c.set({ copied });
    this.again = sessionId ? { sessionId, left: READS, changed: false } : undefined;
    this.changed();
  }

  refresh(): Promise<void> {
    return (this.asking ??= this.ask().finally(() => (this.asking = undefined)));
  }

  private async ask(): Promise<void> {
    const { engine, sessionId, idle, visible } = this.c.open();
    const waiting = this.c.waiting(engine.id);
    if (!engine.elsewhere || engine.status().state !== 'ready') {
      if (this.c.view().sessions.length) this.c.set({ sessions: [] });
      return;
    }
    if (!visible && !waiting.length) return;
    const ids = [...new Set([...(sessionId && idle ? [sessionId] : []), ...waiting])];
    const before = this.c.view().sessions;
    const found = await engine.elsewhere(ids).catch((err) => (this.c.log.debug(`Open elsewhere: ${errorMessage(err)}`), undefined));
    if (this.disposed || engine !== this.c.open().engine) return;
    if (found && JSON.stringify(found) !== JSON.stringify(before)) {
      const now = new Map(found.map((s) => [s.sessionId, s]));
      for (const id of [...this.allowed]) if (now.get(id)?.state !== 'busy') this.allowed.delete(id);
      this.c.set({ sessions: found, closed: this.c.view().closed.filter((id) => now.has(id)) });
      // Something ended there (also a reply so short that it was never seen as one): it is read, and what waits goes out.
      if (before.some((s) => now.get(s.sessionId)?.state !== 'busy' && (s.state !== 'open' || now.get(s.sessionId)?.since !== s.since))) {
        if (sessionId) this.again = { sessionId, left: READS, changed: true };
        this.c.freed();
      }
    }
    this.readAgain();
    this.arm(this.everyMs);
  }

  private readAgain(): void {
    const { engine, sessionId, idle } = this.c.open();
    if (!this.again || !idle || this.again.sessionId !== sessionId) return;
    // A session that was only opened, and that nobody else has, is as it was read.
    if (!this.again.changed && !this.at(engine.id, sessionId)) return void (this.again = undefined);
    if (--this.again.left <= 0) this.again = undefined;
    this.c.read();
  }

  async handle(action: ElsewhereAction): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    if (action.do === 'here') {
      this.allow(sessionId);
      this.close(sessionId);
      return this.c.freed();
    }
    if (action.do === 'close') return this.close(sessionId);
    if (action.do !== 'copy' || this.copying) return;
    this.copying = true;
    try {
      const title = this.c.title(sessionId) ?? 'Session';
      const by = this.at(engine.id, sessionId)?.by;
      const copy = await engine.forkSession!(sessionId);
      await engine.renameSession(copy.id, copyTitle(title)).catch((err) => this.c.log.warn(`Could not name the copy: ${errorMessage(err)}`));
      await this.c.openCopy(sessionId, copy, typeof action.text === 'string' ? action.text : '');
      const last = this.c.lastMessage();
      if (last) {
        const kept = Object.entries(this.copies()).slice(-(MAX_COPIES - 1));
        await this.c.state.update(COPIES_KEY, { ...Object.fromEntries(kept), [`${engine.id}|${copy.id}`]: { upTo: last, ...(by ? { by } : {}) } });
        this.viewChanged();
      }
    } catch (err) {
      this.c.notify('error', `Could not make a copy: ${errorMessage(err)}`);
    } finally {
      this.copying = false;
    }
  }

  private copies(): Record<string, string | { upTo: string; by?: ElsewhereProgram }> {
    return this.c.state.get<Record<string, string | { upTo: string; by?: ElsewhereProgram }>>(COPIES_KEY) ?? {};
  }
}
