import { readTail } from '../../core/readTail';
import { MARK_OUTPUT } from '../../shared/background';
import type { EndedTask } from '../../shared/background';
import { NO_BACKGROUND } from '../../shared/turnStatus';
import type { BackgroundState, BackgroundTask } from '../../shared/turnStatus';
import type { EngineEvent } from '../../shared/types';
import type { OpencodeClient } from './client';

/** A command as `/api/shell` and the `shell.*` events describe it. */
interface ShellInfo {
  id: string;
  status?: string;
  command?: string;
  exit?: number;
  /** The file on the server's computer that the output goes to. */
  file?: string;
  metadata?: { sessionID?: string; callID?: string };
  time?: { started?: number; completed?: number };
}

interface Shell {
  task: BackgroundTask;
  /** The conversation it is listed in: a sub-agent's commands belong to the one that started the agent. */
  sessionId: string;
  callId?: string;
  /** The reply goes on without it. */
  background: boolean;
  /** The user stopped it from its card. */
  stopped?: boolean;
}

/** How much of the output is looked at while a command runs. */
const LOOK = 8000;
const RETURNED_MS = 500;
const ANNOUNCE_MS = 2000;

/**
 * The shell commands OpenCode 2 runs (2.6 and later). The server says when one starts and ends
 * (`shell.created`, `shell.exited`); a command is in the background from the moment its tool call
 * has returned while it still runs, whether the model asked for that or the user moved it there
 * (`POST /api/session/:id/background`). The server keeps the session idle meanwhile, and wakes
 * the model with a report when the command ends.
 */
export class V2Shells {
  private shells = new Map<string, Shell>();
  /** Tool calls that have returned, for a call whose command is announced only afterwards. */
  private returned = new Set<string>();
  private stoppedCalls = new Set<string>();
  private poll: ReturnType<typeof setInterval> | undefined;
  private polling = false;
  /** How often a background command's output is read (the tests shorten it). */
  pollMs = 4000;

  constructor(
    private readonly client: OpencodeClient,
    private readonly where: () => Record<string, string | undefined>,
    private readonly emit: (event: EngineEvent) => void,
    /** The conversation a session belongs to: itself, or the one its agent was started in. */
    private readonly rootOf: (sessionId: string) => string,
  ) {}

  dispose(): void {
    if (this.poll) clearInterval(this.poll);
    this.poll = undefined;
    this.shells.clear();
  }

  /** Commands that already ran when the chat connected (a server the user runs, or a reconnect). `busy`: the conversation's reply is being written. */
  async load(busy: (sessionId: string) => Promise<boolean>): Promise<void> {
    const list = (await this.client.get<{ data?: ShellInfo[] }>('api/shell', this.where()).catch(() => undefined))?.data ?? [];
    const running = new Set(list.map((s) => s.id));
    // Ended while the connection was away.
    for (const [id, s] of [...this.shells]) if (!running.has(id)) this.exited(id, { status: 'exited' }, Date.now(), s);
    for (const info of list) {
      if (info.status && info.status !== 'running') continue;
      const sessionId = info.metadata?.sessionID;
      if (!sessionId || this.shells.has(info.id)) continue;
      this.created(info, Date.now(), !(await busy(sessionId)));
    }
  }

  created(info: ShellInfo | undefined, at: number, background = false): void {
    const sessionId = info?.metadata?.sessionID;
    if (!info?.id || !sessionId || this.shells.has(info.id)) return;
    const callId = info.metadata?.callID;
    const command = info.command?.trim() || undefined;
    const shell: Shell = {
      sessionId: this.rootOf(sessionId),
      callId,
      background: background || (!!callId && this.returned.has(callId)),
      task: { id: info.id, kind: 'command', label: command ?? 'Shell command', command, callId, startedAt: info.time?.started ?? at, outputPath: info.file, canStop: true },
    };
    this.shells.set(info.id, shell);
    if (shell.background) this.changed(shell.sessionId);
  }

  /**
   * A tool call returned. Its command, when it still runs, runs in the background from here on.
   * A command that just ended is announced as such within moments of its call, before or after it.
   */
  callReturned(callId: string): void {
    setTimeout(() => {
      this.returned.add(callId);
      if (this.returned.size > 500) this.returned.delete(this.returned.values().next().value!);
      for (const s of this.shells.values()) {
        if (s.callId !== callId || s.background) continue;
        s.background = true;
        this.changed(s.sessionId);
      }
    }, RETURNED_MS).unref?.();
  }

  exited(id: string, how: { exit?: number; status?: string }, at: number, shell = this.shells.get(id)): void {
    if (!shell || !this.shells.delete(id)) return;
    if (!shell.background) return;
    this.changed(shell.sessionId);
    const killed = how.status === 'killed';
    const { label, command, startedAt, outputPath } = shell.task;
    const task: EndedTask = {
      id,
      label,
      command,
      startedAt,
      endedAt: at,
      ...(killed || shell.stopped ? { stoppedBy: shell.stopped ? ('you' as const) : ('agent' as const) } : how.exit !== undefined ? { exitCode: how.exit, ...(how.exit !== 0 ? { failed: true } : {}) } : {}),
      outputPath,
    };
    void this.tail(shell, MARK_OUTPUT).then((output) => this.emit({ type: 'background.ended', sessionId: shell.sessionId, task: { ...task, output } }));
  }

  state(sessionId: string): BackgroundState {
    const tasks = [...this.shells.values()].filter((s) => s.background && s.sessionId === sessionId).map((s) => s.task);
    return tasks.length ? { tasks: tasks.sort((a, b) => a.startedAt - b.startedAt) } : NO_BACKGROUND;
  }

  /** A command the conversation's reply waits for. The server announces one a moment after its call: the click may be faster. */
  private async inFront(sessionId: string, callId?: string): Promise<Shell | undefined> {
    for (const until = Date.now() + ANNOUNCE_MS; ; await new Promise((r) => setTimeout(r, 50))) {
      const at = [...this.shells.values()].find((s) => !s.background && s.sessionId === sessionId && (!callId || s.callId === callId));
      if (at || Date.now() >= until) return at;
    }
  }

  /** The server's own Ctrl+B. False when no command of the reply runs, and on a server that does not know it. */
  async move(sessionId: string): Promise<boolean> {
    if (!(await this.inFront(sessionId))) return false;
    return this.client.post(`api/session/${sessionId}/background`).then(
      () => true,
      () => false,
    );
  }

  async stop(sessionId: string, taskId: string): Promise<boolean> {
    const shell = this.shells.get(taskId);
    if (!shell || shell.sessionId !== sessionId) return false;
    shell.stopped = true;
    if (shell.callId && !shell.background) this.stoppedCalls.add(shell.callId);
    const done = await this.client.request('DELETE', `api/shell/${taskId}`, { query: this.where() }).then(
      () => true,
      () => false,
    );
    if (!done) {
      shell.stopped = false;
      if (shell.callId) this.stoppedCalls.delete(shell.callId);
    }
    return done;
  }

  async stopCall(sessionId: string, callId: string): Promise<boolean> {
    const at = await this.inFront(sessionId, callId);
    return !!at && this.stop(sessionId, at.task.id);
  }

  /** Whether the user stopped this call's command: the server only says that it is gone. */
  wasStopped(callId: string): boolean {
    return this.stoppedCalls.delete(callId);
  }

  async output(taskId: string): Promise<string | undefined> {
    const answer = await this.client.get<{ data?: { output?: string } }>(`api/shell/${taskId}/output`, this.where()).catch(() => undefined);
    return answer?.data?.output;
  }

  /** The end of what a command printed: from its file where that can be read from here, else from the server. */
  private async tail(shell: Shell, max: number): Promise<string | undefined> {
    const file = shell.task.outputPath;
    const read = file ? await readTail(file, max).catch(() => undefined) : undefined;
    return read ?? (await this.output(shell.task.id))?.slice(-max) ?? shell.task.output;
  }

  private changed(sessionId: string): void {
    this.emit({ type: 'background.changed', sessionId, tasks: this.state(sessionId).tasks });
    const wanted = [...this.shells.values()].some((s) => s.background);
    if (!wanted && this.poll) {
      clearInterval(this.poll);
      this.poll = undefined;
    } else if (wanted && !this.poll) {
      this.poll = setInterval(() => void this.look(), this.pollMs);
      this.poll.unref?.();
      void this.look();
    }
  }

  private async look(): Promise<void> {
    if (this.polling) return;
    this.polling = true;
    try {
      const grown = new Set<string>();
      for (const s of [...this.shells.values()]) {
        if (!s.background) continue;
        const output = (await this.tail(s, LOOK)) ?? '';
        if (output === (s.task.output ?? '') || !this.shells.has(s.task.id)) continue;
        s.task = { ...s.task, output, outputMore: output.length > LOOK - 400 || undefined, outputAt: Date.now() };
        grown.add(s.sessionId);
      }
      for (const id of grown) this.emit({ type: 'background.changed', sessionId: id, tasks: this.state(id).tasks });
    } finally {
      this.polling = false;
    }
  }
}
