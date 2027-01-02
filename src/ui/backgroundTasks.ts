import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { newId } from '../core/ids';
import { MARK_SESSIONS_KEPT, addMark, commandInFront, endedNote, isServerCommand, stillRunningNote } from '../shared/background';
import type { BackgroundMark, EndedTask } from '../shared/background';
import type { ViewState } from '../shared/protocol';
import type { EngineId, ModelRef } from '../shared/types';
import { ENGINE_LABELS } from '../shared/types';
import { shortCommand } from '../shared/turnStatus';

/** Where the cards of ended tasks are kept: "engine|session" → cards. */
const MARKS_KEY = 'background.marks';

/** What background tasks need from the chat. */
export interface BackgroundHost {
  log: Logger;
  state: { get<T>(key: string): T | undefined; update(key: string, value: unknown): unknown };
  view(): ViewState;
  set(patch: Partial<ViewState>): void;
  engine(id: EngineId): Engine | undefined;
  /** After how many minutes a command moves by itself (`opencodeHub.chat.backgroundAfter`); 0: never. */
  minutes(): number;
  /** For what is kept on disk: secrets masked. */
  forDisk(text: string): string;
  confirm(message: string, action: string): Promise<boolean>;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

/**
 * Commands that must not hold the chat: which one runs in front, moving it to the background (by
 * hand, by itself, or with "Send now"), stopping one, and the cards of those that ended.
 *
 * What an engine can do is in `capabilities.background`: `move` (Claude Code, OpenCode 2) hands a
 * running command over at any time; `yields` (Codex) goes on by itself within 30 s; without it the
 * reply waits for its command and the card says so. No `vscode`.
 */
export class BackgroundTasks {
  /** A server is ready to be left alone after this long: its start, and an early crash, are still seen by the agent (the tests shorten it). */
  serverMs = 3_500;
  tickMs = 500;
  private timer: ReturnType<typeof setInterval> | undefined;
  /** The command being watched, and since when nothing stood in its way. */
  private watched: { callId: string; since: number; asked?: boolean } | undefined;
  /** Ended since the last message, for engines that do not tell their model: "engine|session" → tasks. */
  private untold = new Map<string, EndedTask[]>();

  constructor(private readonly host: BackgroundHost) {}

  dispose(): void {
    clearInterval(this.timer);
    this.timer = undefined;
  }

  /* ------------------------------------------------- the command in front */

  /** Called on every change of the open conversation: watch a running command while there is one. */
  watch(): void {
    const v = this.host.view();
    const cap = this.host.engine(v.engine)?.capabilities.background;
    const now = v.activity !== 'idle' && cap === 'move' ? commandInFront(v.messages, cap) : undefined;
    if (!now) {
      this.watched = undefined;
      return this.dispose();
    }
    if (this.watched?.callId !== now.callId) this.watched = { callId: now.callId, since: now.startedAt ?? Date.now() };
    if (!this.timer) {
      this.timer = setInterval(() => this.tick(), this.tickMs);
      this.timer.unref?.();
    }
  }

  private tick(): void {
    this.watch();
    const v = this.host.view();
    const w = this.watched;
    if (!w || w.asked) return;
    // It has not started while the user is still asked about it.
    if (v.permissions.length || v.questions.length) {
      w.since = Date.now();
      return;
    }
    const command = commandInFront(v.messages, 'move')?.command;
    const minutes = this.host.minutes();
    if (minutes <= 0) return;
    const server = isServerCommand(command);
    // A message that waits for this reply waits for this command's result: it is not cut short.
    // A server has no result to wait for.
    if (!server && v.scheduled.some((m) => m.queued && m.engine === v.engine && m.sessionId === v.sessionId)) return;
    if (Date.now() - w.since < (server ? this.serverMs : minutes * 60_000)) return;
    w.asked = true;
    void this.move(false);
  }

  /** Move the running command to the background. `byHand`: say so when it could not be. */
  async move(byHand = true): Promise<boolean> {
    const v = this.host.view();
    const engine = this.host.engine(v.engine);
    if (!v.sessionId || v.activity === 'idle') return false;
    if (!engine?.moveToBackground || engine.capabilities.background !== 'move') {
      if (byHand) this.host.notify('info', `${ENGINE_LABELS[v.engine]} cannot move a running command to the background.`);
      return false;
    }
    const moved = await engine.moveToBackground(v.sessionId).catch((err) => {
      this.host.log.warn(`Run in background: ${errorMessage(err)}`);
      return false;
    });
    if (!moved && byHand && this.inFront()) this.host.notify('warn', 'The command could not be moved to the background. It may be about to finish.');
    return moved;
  }

  /** The command the running reply of the open conversation waits for. */
  inFront(): { callId: string; command: string } | undefined {
    const v = this.host.view();
    return v.activity === 'idle' ? undefined : commandInFront(v.messages, this.host.engine(v.engine)?.capabilities.background);
  }

  /** "Stop" on the running command's card: that command ends, the reply goes on. Where the engine cannot, false: the caller stops the reply. */
  async stopCommand(callId: string): Promise<boolean> {
    const v = this.host.view();
    const engine = this.host.engine(v.engine);
    if (!v.sessionId || !engine?.stopCommand) return false;
    return engine.stopCommand(v.sessionId, callId).catch((err) => {
      this.host.log.warn(`Stop the command: ${errorMessage(err)}`);
      return false;
    });
  }

  /* ------------------------------------------------------------ stopping */

  async stop(taskId: string): Promise<void> {
    const v = this.host.view();
    const task = v.background.tasks.find((t) => t.id === taskId);
    if (!v.sessionId || !task) return this.host.notify('info', 'That task has already finished.');
    const engine = this.host.engine(v.engine);
    if (!task.canStop || !engine?.stopBackgroundTask) return this.host.notify('warn', `${ENGINE_LABELS[v.engine]} cannot stop one background task by itself. Stop ends the turn and everything it runs.`);
    const stopped = await engine.stopBackgroundTask(v.sessionId, taskId).catch((err) => (this.host.notify('error', `Could not stop the task: ${errorMessage(err)}`), undefined));
    if (stopped === false && this.host.view().background.tasks.some((t) => t.id === taskId)) this.host.notify('warn', 'The task could not be stopped. Try again, or end it where it runs.');
  }

  async stopAll(): Promise<void> {
    const v = this.host.view();
    const tasks = v.background.tasks.filter((t) => t.kind !== 'agent' && t.canStop);
    const engine = this.host.engine(v.engine);
    const sessionId = v.sessionId;
    if (!sessionId || !tasks.length || !engine?.stopBackgroundTask) return;
    if (tasks.length > 1 && !(await this.host.confirm(`Stop ${tasks.length} background tasks? ${tasks.map((t) => shortCommand(t.command ?? t.label)).join(', ')}`, 'Stop all'))) return;
    const results = await Promise.all(tasks.map((t) => engine.stopBackgroundTask!(sessionId, t.id).catch(() => false)));
    const left = results.filter((ok, i) => !ok && this.host.view().background.tasks.some((t) => t.id === tasks[i].id)).length;
    if (left) this.host.notify('warn', left === 1 ? 'One task could not be stopped.' : `${left} tasks could not be stopped.`);
  }

  /* ------------------------------------------------------ what has ended */

  /** A task is over: its card goes into the conversation, where it was at that moment. */
  ended(engine: EngineId, sessionId: string, task: EndedTask): void {
    const v = this.host.view();
    const open = v.engine === engine && v.sessionId === sessionId;
    // A conversation that is not open has no messages here: its card finds its place by the time.
    const afterId = open ? v.messages.filter((m) => !m.id.startsWith('local_')).at(-1)?.id : undefined;
    const key = `${engine}|${sessionId}`;
    const clean: EndedTask = { ...task, label: this.host.forDisk(task.label), ...(task.command ? { command: this.host.forDisk(task.command) } : {}), ...(task.output ? { output: this.host.forDisk(task.output) } : {}) };
    const all = { ...(this.host.state.get<Record<string, BackgroundMark[]>>(MARKS_KEY) ?? {}) };
    const marks = addMark(all[key] ?? [], clean, afterId, newId('bg'));
    delete all[key];
    // The newest conversations last; the oldest go first.
    const kept = Object.fromEntries([...Object.entries(all).slice(-(MARK_SESSIONS_KEPT - 1)), [key, marks]]);
    void Promise.resolve(this.host.state.update(MARKS_KEY, kept)).catch(() => undefined);
    // OpenCode reports a task the user stopped as one that could not be found, and Grok is not let report it: said plainly with the next message.
    if (this.host.engine(engine)?.capabilities.background === 'yields' || ((engine === 'opencode' || engine === 'grok') && task.stoppedBy === 'you')) this.untold.set(key, [...(this.untold.get(key) ?? []), clean]);
    if (open) this.host.set({ backgroundMarks: marks });
  }

  marksOf(engine: EngineId, sessionId: string | undefined): BackgroundMark[] {
    return (sessionId && this.host.state.get<Record<string, BackgroundMark[]>>(MARKS_KEY)?.[`${engine}|${sessionId}`]) || [];
  }

  /** A conversation was deleted: so are its cards. */
  forget(engine: EngineId, sessionId: string): void {
    const key = `${engine}|${sessionId}`;
    this.untold.delete(key);
    const all = this.host.state.get<Record<string, BackgroundMark[]>>(MARKS_KEY);
    if (!all?.[key]) return;
    const { [key]: _gone, ...rest } = all;
    void Promise.resolve(this.host.state.update(MARKS_KEY, rest)).catch(() => undefined);
  }

  /* ------------------------------------------- what the agent is told */

  /** For the next message: what ended since the last one, on engines that say nothing about it to their model. */
  takeNote(engine: EngineId, sessionId: string): string | undefined {
    const key = `${engine}|${sessionId}`;
    const tasks = this.untold.get(key);
    this.untold.delete(key);
    return tasks?.length ? endedNote(tasks) : undefined;
  }

  /** The message with that note did not leave: it goes with the next one. */
  restoreNote(engine: EngineId, sessionId: string, tasks: EndedTask[]): void {
    const key = `${engine}|${sessionId}`;
    const now = (this.untold.get(key) ?? []).filter((t) => !tasks.some((x) => x.id === t.id));
    if (tasks.length) this.untold.set(key, [...tasks, ...now]);
  }

  untoldOf(engine: EngineId, sessionId: string): EndedTask[] {
    return [...(this.untold.get(`${engine}|${sessionId}`) ?? [])];
  }

  /** With a message sent now, while a command holds the reply: that it still runs, and has no result yet. */
  runningNote(): string | undefined {
    const v = this.host.view();
    const front = this.host.engine(v.engine)?.capabilities.background ? this.inFront() : undefined;
    return front ? stillRunningNote([front.command]) : undefined;
  }

  /** Some choices make an engine start its process again, which ends what it runs: the user is asked first. False: do not send. */
  async mayEnd(engine: Engine, sessionId: string, input: { model?: ModelRef; effort?: string }): Promise<boolean> {
    const tasks = (await engine.tasksEndedBy?.(sessionId, input).catch(() => [])) ?? [];
    if (!tasks.length) return true;
    const what = tasks.length === 1 ? `\`${shortCommand(tasks[0].command ?? tasks[0].label)}\`, which runs in the background` : `${tasks.length} background tasks: ${tasks.map((t) => shortCommand(t.command ?? t.label)).join(', ')}`;
    return this.host.confirm(`${ENGINE_LABELS[engine.id]} has to start again for this message, because a setting changed since the last one. That ends ${what}.`, 'Send and end');
  }
}
