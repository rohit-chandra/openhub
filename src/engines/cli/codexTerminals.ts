import { asWritten } from './codexStream';
import { MARK_OUTPUT, isServerCommand } from '../../shared/background';
import type { EndedTask } from '../../shared/background';
import { NO_BACKGROUND } from '../../shared/turnStatus';
import type { BackgroundState, BackgroundTask } from '../../shared/turnStatus';
import type { EngineEvent } from '../../shared/types';
import type { CodexServer, Params } from './codexServer';

/** A command as `thread/backgroundTerminals/list` names it (Codex 0.179). */
interface Terminal {
  itemId: string;
  processId: string;
  command: string;
}

/** Codex never waits longer than this for a command before it lets the model go on (measured: 30 s, whatever the model asks for). */
export const YIELD_MS = 31_000;
/** How much of a command's output is kept while it runs. */
const KEEP = 8000;

interface Held {
  server: CodexServer;
  threadId: string;
  tasks: Map<string, BackgroundTask & { processId: string; stopped?: boolean; missing?: boolean }>;
  stop(): void;
  poll: ReturnType<typeof setInterval>;
}

/**
 * Commands of Codex that run on after the reply that started them.
 *
 * Codex goes on by itself when a command takes long and leaves it running ("unified exec"), but
 * the commands of a conversation end when the conversation is closed, which OpenHub does after
 * every reply (see `CodexServer.closeThread`). So a conversation with commands still running stays
 * open: the process is held, the next message goes to the same loaded conversation, and it is
 * closed once the last command has ended. Codex does not tell the model when one ends; the chat
 * does, with the next message (`capabilities.background` is `yields`).
 */
export class CodexTerminals {
  private held = new Map<string, Held>();
  /** How often the list is compared with what Codex still runs (the tests shorten it). */
  pollMs = 5000;

  constructor(private readonly emit: (event: EngineEvent) => void, private readonly busy: (sessionId: string) => boolean) {}

  /** The process and conversation that are kept open for a session's commands. */
  get(sessionId: string): { server: CodexServer; threadId: string } | undefined {
    const h = this.held.get(sessionId);
    return h?.server.usable ? h : undefined;
  }

  state(sessionId: string): BackgroundState {
    const h = this.held.get(sessionId);
    return h?.tasks.size ? { tasks: [...h.tasks.values()].map(({ processId: _p, stopped: _s, missing: _m, ...t }) => t).sort((a, b) => a.startedAt - b.startedAt) } : NO_BACKGROUND;
  }

  static async list(server: CodexServer, threadId: string): Promise<Terminal[]> {
    const out: Terminal[] = [];
    let cursor: string | null = null;
    // A Codex without the request has no commands to keep: everything ends with the reply, as before.
    for (let i = 0; i < 10; i++) {
      const page: { data?: Terminal[]; nextCursor?: string | null } | undefined = await server.request<{ data?: Terminal[]; nextCursor?: string | null }>('thread/backgroundTerminals/list', { threadId, ...(cursor ? { cursor } : {}) }, 5000).catch(() => undefined);
      out.push(...(page?.data ?? []));
      cursor = page?.nextCursor ?? null;
      if (!cursor) break;
    }
    return out;
  }

  static async terminate(server: CodexServer, threadId: string, processId: string): Promise<boolean> {
    const done = await server.request<{ terminated?: boolean }>('thread/backgroundTerminals/terminate', { threadId, processId }, 5000).catch(() => undefined);
    return done?.terminated === true;
  }

  /**
   * A reply is over: keep the conversation open when commands of it still run. Returns false when
   * there are none, and the caller closes it. `known`: what the reply showed of each, by step.
   */
  async keep(sessionId: string, server: CodexServer, threadId: string, known: Map<string, { command?: string; startedAt: number; output?: string }>): Promise<boolean> {
    const list = server.usable ? await CodexTerminals.list(server, threadId) : [];
    let h = this.held.get(sessionId);
    if (h && (h.server !== server || h.threadId !== threadId)) {
      this.drop(sessionId);
      h = undefined;
    }
    if (!list.length) {
      if (h) {
        for (const id of [...h.tasks.keys()]) this.finish(sessionId, h, id, {}, false);
        // The caller closes the conversation; only the hold for the commands is given back here.
        this.drop(sessionId);
        h.server.release();
      }
      return false;
    }
    if (!h) {
      // Held on its own account: the reply lets go of the process when this returns.
      server.hold();
      const mine: Held = { server, threadId, tasks: new Map(), stop: () => undefined, poll: setInterval(() => void this.look(sessionId), this.pollMs) };
      mine.poll.unref?.();
      const unlisten = server.listen((method, p) => this.onNotice(sessionId, mine, method, p));
      const ungone = server.onGone(() => this.gone(sessionId, mine));
      mine.stop = () => (unlisten(), ungone());
      this.held.set(sessionId, mine);
      h = mine;
      // The process ended in the same moment.
      if (this.held.get(sessionId) !== mine) return false;
    }
    this.sync(sessionId, h, list, known);
    return true;
  }

  async stop(sessionId: string, taskId: string): Promise<boolean> {
    const h = this.held.get(sessionId);
    const task = h?.tasks.get(taskId);
    if (!h || !task) return false;
    task.stopped = true;
    const done = await CodexTerminals.terminate(h.server, h.threadId, task.processId);
    if (!done) {
      task.stopped = false;
      return false;
    }
    // The step's own end follows with everything it printed; a Codex that forgets it is not waited for.
    for (let i = 0; i < 30 && h.tasks.has(taskId); i++) await new Promise((r) => setTimeout(r, 50));
    this.finish(sessionId, h, taskId, {});
    return true;
  }

  output(sessionId: string, taskId: string): string | undefined {
    return this.held.get(sessionId)?.tasks.get(taskId)?.output;
  }

  /** End what a session keeps running, and let go of its conversation. */
  async release(sessionId: string): Promise<void> {
    const h = this.held.get(sessionId);
    if (!h) return;
    for (const id of [...h.tasks.keys()]) this.finish(sessionId, h, id, { by: 'agent' }, false);
    this.drop(sessionId);
    await h.server.closeThread(h.threadId);
    h.server.release();
  }

  private drop(sessionId: string): void {
    const h = this.held.get(sessionId);
    if (!h) return;
    clearInterval(h.poll);
    h.stop();
    this.held.delete(sessionId);
  }

  private onNotice(sessionId: string, h: Held, method: string, p: Params): void {
    if (p.threadId !== h.threadId) return;
    if (method === 'item/commandExecution/outputDelta') {
      const task = h.tasks.get(String(p.itemId));
      if (!task) return;
      const all = (task.output ?? '') + String(p.delta ?? '');
      task.output = all.slice(-KEEP);
      if (all.length > KEEP) task.outputMore = true;
      task.outputAt = Date.now();
      this.soon(sessionId);
      return;
    }
    if (method !== 'item/completed') return;
    const item = (p.item ?? {}) as { id?: unknown; exitCode?: unknown; aggregatedOutput?: unknown };
    if (!h.tasks.has(String(item.id))) return;
    this.finish(sessionId, h, String(item.id), { exitCode: typeof item.exitCode === 'number' ? item.exitCode : undefined, output: typeof item.aggregatedOutput === 'string' && item.aggregatedOutput ? item.aggregatedOutput : undefined });
  }

  /** New output is told at most twice a second. */
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private soon(sessionId: string): void {
    if (this.timers.has(sessionId)) return;
    const timer = setTimeout(() => {
      this.timers.delete(sessionId);
      this.say(sessionId);
    }, 500);
    timer.unref?.();
    this.timers.set(sessionId, timer);
  }

  private say(sessionId: string): void {
    this.emit({ type: 'background.changed', sessionId, tasks: this.state(sessionId).tasks });
  }

  private finish(sessionId: string, h: Held, id: string, how: { exitCode?: number; output?: string; by?: 'agent' }, close = true): void {
    const task = h.tasks.get(id);
    if (!task || !h.tasks.delete(id)) return;
    const by = task.stopped ? 'you' : (how.by ?? (how.exitCode !== undefined && how.exitCode < 0 ? 'agent' : undefined));
    const ended: EndedTask = {
      id,
      label: task.label,
      command: task.command,
      startedAt: task.startedAt,
      endedAt: Date.now(),
      ...(by ? { stoppedBy: by } : how.exitCode !== undefined ? { exitCode: how.exitCode, ...(how.exitCode !== 0 ? { failed: true } : {}) } : {}),
      output: (how.output ?? task.output)?.slice(-MARK_OUTPUT),
    };
    this.say(sessionId);
    this.emit({ type: 'background.ended', sessionId, task: ended });
    if (close && h.tasks.size === 0) this.settle(sessionId, h);
  }

  /** Nothing runs any more: close the conversation, unless a reply is using it (that closes it when it is over). */
  private settle(sessionId: string, h: Held): void {
    if (this.held.get(sessionId) !== h) return;
    if (this.busy(sessionId)) return;
    this.drop(sessionId);
    void h.server.closeThread(h.threadId).finally(() => h.server.release());
  }

  private gone(sessionId: string, h: Held): void {
    if (this.held.get(sessionId) !== h) return;
    for (const id of [...h.tasks.keys()]) this.finish(sessionId, h, id, { by: 'agent' }, false);
    this.drop(sessionId);
  }

  private sync(sessionId: string, h: Held, list: Terminal[], known?: Map<string, { command?: string; startedAt: number; output?: string }>): void {
    let changed = false;
    const running = new Set(list.map((t) => t.itemId));
    for (const [id, task] of [...h.tasks]) {
      if (running.has(id)) continue;
      // Off the list a moment before Codex says how it ended (on Windows, while its last output is
      // read): give that word a chance, and only then call it ended without one.
      if (task.missing) this.finish(sessionId, h, id, {}, false);
      else {
        task.missing = true;
        setTimeout(() => void this.look(sessionId), 3000).unref?.();
      }
    }
    for (const t of list) {
      if (h.tasks.has(t.itemId)) continue;
      const k = known?.get(t.itemId);
      const command = asWritten(t.command || k?.command);
      h.tasks.set(t.itemId, { id: t.itemId, processId: t.processId, kind: 'command', label: command ?? 'Command', command, callId: t.itemId, startedAt: k?.startedAt ?? Date.now(), canStop: true, ...(k?.output ? { output: k.output.slice(-KEEP) } : {}) });
      changed = true;
    }
    if (changed) this.say(sessionId);
    if (h.tasks.size === 0) this.settle(sessionId, h);
  }

  private async look(sessionId: string): Promise<void> {
    const h = this.held.get(sessionId);
    if (!h || this.busy(sessionId)) return;
    const list = await CodexTerminals.list(h.server, h.threadId);
    if (this.held.get(sessionId) === h && !this.busy(sessionId)) this.sync(sessionId, h, list);
  }
}

/**
 * Which commands Stop ends along with the reply. Codex leaves them all running. What the reply
 * started for its own work ends with it; a server it had started and gone on from stays, like
 * everything older replies left running.
 */
export function endsWithStop(command: string | undefined, startedAt: number, goneOn: boolean, now: number): boolean {
  return !(isServerCommand(command) && (goneOn || now - startedAt >= YIELD_MS));
}
