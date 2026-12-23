import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { copyTitle } from '../shared/elsewhere';
import type { ElsewhereAction, ElsewhereView, SessionElsewhere } from '../shared/elsewhere';
import type { EngineId, SessionInfo } from '../shared/types';

const COPIES_KEY = 'elsewhere.copies';
/** Copies whose line in the conversation is remembered. */
const MAX_COPIES = 100;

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
    return this.at(engine, sessionId)?.state === 'held';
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
    const copiedUpTo = sessionId ? this.copies()[`${engine.id}|${sessionId}`] : undefined;
    if (copiedUpTo !== this.c.view().copiedUpTo) this.c.set({ copiedUpTo });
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
      const held = new Set(found.map((s) => s.sessionId));
      this.c.set({ sessions: found, closed: this.c.view().closed.filter((id) => held.has(id)) });
      if (before.some((s) => !found.some((f) => f.sessionId === s.sessionId))) this.c.freed();
    }
    if (this.c.view().sessions.length || waiting.length) this.arm(this.everyMs);
  }

  async handle(action: ElsewhereAction): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    if (action.do === 'close') return this.c.set({ closed: [...new Set([...this.c.view().closed, sessionId])] });
    if (action.do !== 'copy' || this.copying) return;
    this.copying = true;
    try {
      const title = this.c.title(sessionId) ?? 'Session';
      const copy = await engine.forkSession!(sessionId);
      await engine.renameSession(copy.id, copyTitle(title)).catch((err) => this.c.log.warn(`Could not name the copy: ${errorMessage(err)}`));
      await this.c.openCopy(sessionId, copy, typeof action.text === 'string' ? action.text : '');
      const last = this.c.lastMessage();
      if (last) {
        const kept = Object.entries(this.copies()).slice(-(MAX_COPIES - 1));
        await this.c.state.update(COPIES_KEY, { ...Object.fromEntries(kept), [`${engine.id}|${copy.id}`]: last });
        this.viewChanged();
      }
    } catch (err) {
      this.c.notify('error', `Could not make a copy: ${errorMessage(err)}`);
    } finally {
      this.copying = false;
    }
  }

  private copies(): Record<string, string> {
    return this.c.state.get<Record<string, string>>(COPIES_KEY) ?? {};
  }
}
