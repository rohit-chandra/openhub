import type { Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { scanCommands } from '../core/projectScan';
import { runShell } from '../core/shell';
import type { ShellHandle } from '../core/shell';
import type { KeyValueStore } from '../core/usageLedger';
import { isServerCommand } from '../shared/background';
import { WORK_COMMAND_CHARS, checksWork, failNote, failTitle, isCode, manyFailed, notRunTitle, offerTitle, passedTitle, runningTitle, slowTitle, takeOverText, usefulOutput } from '../shared/doneChecks';
import type { OwnRun } from '../shared/claimCheck';
import type { FailedCheck, WorkAction, WorkCommand, WorkKind, WorkState, WorkView } from '../shared/doneChecks';
import { dayOf } from '../shared/noticeRules';
import { checkable } from '../shared/projectCard';
import type { StrongerOffer } from '../shared/stronger';
import type { EngineId } from '../shared/types';
import type { NoticeMemory } from './noticeMemory';

/** This project's: the commands that were picked and the ones the user typed. */
const COMMANDS_KEY = 'doneChecks.commands';
/** Every project's: the offer was answered. */
const ANSWERED_KEY = 'doneChecks.answered';
/** More of an output than this is not looked at; the end is what counts. */
const LOOKED_AT = 400_000;
const MAX_OWN = 8;

interface Kept {
  /** Unset: the tests and the lint. */
  picked?: string[];
  own: string[];
}

export interface DoneChecksHost {
  log: Logger;
  state: KeyValueStore;
  shared: KeyValueStore;
  memory: NoticeMemory;
  enabled(): boolean;
  turnOn(): Promise<void>;
  view(): WorkState;
  show(patch: Partial<WorkState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean };
  /** The folder the open session works in (its worktree's). */
  folder(): string | undefined;
  /** The workspace is trusted, and the chat may change files. */
  may(): boolean;
  /** The workspace is trusted: a command the user asks for may run. */
  trusted(): boolean;
  /** Something goes first: a message in the queue, or an agent or a command of the turn that still works. */
  waiting(since: number): boolean;
  shellPath(): string | undefined;
  /** The environment for the commands, without the user's secrets. */
  env(): NodeJS.ProcessEnv;
  /** An output without its secrets. Throws when it cannot be checked. */
  checked(text: string): Promise<string>;
  /** Send a message of OpenHub's own; false when something else goes first. */
  followUp(text: string): Promise<boolean>;
  notify(text: string): void;
  /** They fail again after the agent's try: whether a stronger model could go on. */
  stronger(commands: string[]): StrongerOffer | undefined;
  /** The checks came to an end, all of them passed or not. */
  ended(passed: boolean, commands: string[]): void;
}

/** What came of a check: the agent was told, nothing more is to be done, or the chat went on without it. */
type Outcome = 'sent' | 'over' | 'gone';

/**
 * "Check the work after a change" (see `src/shared/doneChecks.ts`): after a reply that changed code
 * the project's own commands run, one after the other. A failure goes to the agent once by itself;
 * when they fail again, the user decides. Commands come from the project's files or from the user,
 * never from a model.
 */
export class DoneChecks {
  /** Since the user's last message. `due`: code was changed and not checked yet. */
  private round: { engine: EngineId; sessionId: string; since: number; due: boolean; tries: number; failed: FailedCheck[] } | undefined;
  private since = 0;
  /** What ran here lately, for what a reply claims about it. */
  private ran: (OwnRun & { chat: string })[] = [];
  private run: { ctl: AbortController; handle?: ShellHandle; gone?: boolean } | undefined;
  /** The tests shorten these. */
  limitMs = 10 * 60_000;
  pollMs = 400;

  constructor(private readonly c: DoneChecksHost) {}

  dispose(): void {
    this.reset();
  }

  /** Nothing of this chat is to be checked: the reply was stopped or failed. */
  reset(): void {
    this.end(true);
    this.round = undefined;
  }

  /** The user's Stop, or the switch was turned off. */
  stop(): void {
    this.end(false);
  }

  private end(gone: boolean): void {
    const run = this.run;
    if (!run) return;
    this.run = undefined;
    run.gone = gone;
    run.ctl.abort();
    run.handle?.stop();
    if (this.c.view().view?.status === 'running') this.c.show({ view: undefined });
  }

  /** The agent works again, or another chat is open: a check of the reply before is not wanted any more. */
  interrupt(): void {
    if (this.run && this.round) this.round.due = true;
    this.end(true);
  }

  /** A message goes to the engine. `own`: OpenHub sent it, and the round goes on. */
  sending(own: boolean): void {
    this.end(true);
    if (!own) {
      this.round = undefined;
      this.since = Date.now();
    }
    if (this.c.view().view) this.c.show({ view: undefined });
  }

  /* ------------------------------------------------------------ commands */

  private kept(): Kept {
    const v = this.c.state.get<Kept>(COMMANDS_KEY);
    const strings = (x: unknown): string[] => (Array.isArray(x) ? x.filter((s): s is string => typeof s === 'string') : []);
    return { own: strings(v?.own), ...(Array.isArray(v?.picked) ? { picked: strings(v?.picked) } : {}) };
  }

  /** The commands of this project, as its files name them now, and the user's own. */
  async refresh(): Promise<WorkCommand[]> {
    const folder = this.c.folder();
    const found = folder ? (await scanCommands(folder)).filter(checkable) : [];
    const { own, picked } = this.kept();
    const all: Omit<WorkCommand, 'on'>[] = [...found.map((l) => ({ command: l.value, kind: l.label as WorkKind })), ...own.filter((o) => !found.some((l) => l.value === o)).map((command) => ({ command, kind: 'own' as const }))];
    const order: WorkKind[] = ['Test', 'Lint', 'Types', 'Build', 'own'];
    const commands = all.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind)).map((x) => ({ ...x, on: picked ? picked.includes(x.command) : x.kind === 'Test' || x.kind === 'Lint' || x.kind === 'own' }));
    this.c.show({ commands });
    return commands;
  }

  private async pick(command: string, on: boolean, own = this.kept().own): Promise<void> {
    const now = this.c.view().commands.filter((x) => x.on && x.command !== command).map((x) => x.command);
    await this.c.state.update(COMMANDS_KEY, { own, picked: on ? [...now, command] : now } satisfies Kept);
    this.c.show({ error: undefined });
    await this.refresh();
  }

  /* -------------------------------------------------------------- offer */

  private here(): boolean {
    const o = this.c.open();
    return !!this.round && o.engine === this.round.engine && o.sessionId === this.round.sessionId && !o.busy;
  }

  /** One quiet line under a reply that changed code, once a day until it is answered. */
  async offer(): Promise<void> {
    const r = this.round;
    // One offer a day, from all of OpenHub: this one is not made twice either.
    if (!r?.due || this.c.enabled() || !this.c.may() || this.c.shared.get(ANSWERED_KEY) || this.c.memory.view().offer?.day === dayOf()) return;
    const commands = (await this.refresh()).filter((x) => x.kind === 'Test' || x.kind === 'Lint');
    if (!commands.length || this.round !== r || !this.here()) return;
    this.c.show({ view: { engine: r.engine, sessionId: r.sessionId, status: 'offer', title: offerTitle(commands) } });
  }

  /** The switch was used: the offer has its answer. */
  async switched(on: boolean): Promise<void> {
    await this.answered();
    if (!on) this.stop();
  }

  private async answered(): Promise<void> {
    if (!this.c.shared.get(ANSWERED_KEY)) await this.c.shared.update(ANSWERED_KEY, true);
    if (this.c.view().view?.status === 'offer') this.c.show({ view: undefined });
  }

  async handle(a: WorkAction): Promise<void> {
    const command = 'command' in a ? String(a.command ?? '').replace(/\s+/g, ' ').trim() : '';
    switch (a.kind) {
      case 'workOn':
        await this.c.turnOn();
        void this.check().catch((err) => this.c.log.warn(`Checks after a change: ${errorMessage(err)}`));
        return;
      case 'workNo':
        return this.answered();
      case 'workStop':
        return this.stop();
      case 'workClose':
        return this.c.show({ view: undefined });
      case 'workAgain':
        return this.again();
      case 'workPick':
        if (this.c.view().commands.some((x) => x.command === command)) await this.pick(command, a.on === true);
        return;
      case 'workAdd': {
        if (!command) return;
        const { own } = this.kept();
        if (command.length > WORK_COMMAND_CHARS) return this.c.show({ error: `A command can have ${WORK_COMMAND_CHARS} characters.` });
        if (isServerCommand(command)) return this.c.show({ error: 'This command runs until it is stopped. Add one that ends by itself.' });
        if (own.length >= MAX_OWN && !own.includes(command)) return this.c.show({ error: `Up to ${MAX_OWN} commands of your own. Remove one first.` });
        return this.pick(command, true, own.includes(command) || this.c.view().commands.some((x) => x.command === command) ? own : [...own, command]);
      }
      case 'workRemove':
        return this.pick(
          command,
          false,
          this.kept().own.filter((x) => x !== command),
        );
    }
  }

  /* --------------------------------------------------------------- check */

  /** A reply ended by itself; `files`: what it changed. */
  turnEnded(engine: EngineId, sessionId: string, files: readonly string[]): void {
    if (!checksWork(engine)) return;
    if (this.round?.engine !== engine || this.round.sessionId !== sessionId) {
      this.round = { engine, sessionId, since: this.since, due: false, tries: 0, failed: [] };
      if (this.c.view().view) this.c.show({ view: undefined });
    }
    if (files.some(isCode)) this.round.due = true;
  }

  /** The project's own command for a check, as its files name it now. */
  async commandFor(kind: WorkKind): Promise<WorkCommand | undefined> {
    return this.c.trusted() ? (await this.refresh()).find((x) => x.kind === kind) : undefined;
  }

  ranIn(engine: EngineId, sessionId: string): OwnRun[] {
    return this.ran.filter((x) => x.chat === `${engine}:${sessionId}`);
  }

  /** The user had this command run (`claims.ts`): nothing goes to the agent by itself. */
  async runNow(command: WorkCommand): Promise<void> {
    const { engine, sessionId, busy } = this.c.open();
    if (!sessionId || busy || this.run || !this.c.trusted()) return;
    if (this.round?.engine !== engine || this.round.sessionId !== sessionId) this.round = { engine, sessionId, since: this.since, due: false, tries: 0, failed: [] };
    await this.check(command);
  }

  /** Run the picked commands when code was changed; `asked`: the one the user wants, whatever was changed. */
  async check(asked?: WorkCommand): Promise<Outcome> {
    const r = this.round;
    if (!r || this.run || (!asked && (!r.due || !this.c.enabled() || !this.c.may()))) return 'over';
    const run: NonNullable<DoneChecks['run']> = (this.run = { ctl: new AbortController() });
    const signal = run.ctl.signal;
    const left = (): Outcome => (run.gone ? 'gone' : 'over');
    const base = { engine: r.engine, sessionId: r.sessionId };
    const show = (view: Omit<WorkView, 'engine' | 'sessionId'> | undefined) => this.c.show({ view: view && { ...base, ...view, ...(asked ? { asked: true } : {}) } });
    const failed: FailedCheck[] = [];
    let odd = '';
    let said = '';
    const began = Date.now();
    let commands: WorkCommand[];
    try {
      while (!asked && this.c.waiting(r.since)) {
        await pause(this.pollMs, signal);
        if (signal.aborted) return left();
      }
      commands = asked ? [asked] : (await this.refresh()).filter((x) => x.on);
      const cwd = this.c.folder();
      if (signal.aborted) return left();
      if (!commands.length || !cwd || !this.here()) return 'over';
      if (!asked) r.due = false;
      for (const x of commands) {
        show({ status: 'running', title: runningTitle(x), startedAt: Date.now() });
        const done = await this.one(x.command, cwd, run);
        if (!done) return left();
        let output: string;
        try {
          output = await this.c.checked(done.output.slice(-LOOKED_AT));
        } catch (err) {
          this.c.log.warn(`Checks after a change: ${errorMessage(err)}`);
          output = 'The output is left out: it could not be checked for secrets.';
        }
        if (signal.aborted) return left();
        said += `${said ? '\n\n' : ''}$ ${x.command}\n${usefulOutput(output, 6000) || '(no output)'}`;
        if (done.slow) odd ||= slowTitle(x, Math.max(1, Math.round(this.limitMs / 60_000)));
        else if (notStarted(done)) odd ||= notRunTitle(x);
        else this.noteRan(r, x, done.code === 0);
        if (!done.slow && !notStarted(done) && done.code !== 0) failed.push({ command: x.command, kind: x.kind, code: done.code, output });
        this.c.log.info(`Checks after a change: ${x.kind} ${done.slow ? 'took too long' : `exit ${done.code}`}`);
      }
    } finally {
      if (this.run === run) this.run = undefined;
    }
    const ms = Date.now() - began;
    r.failed = failed;
    if (failed.length || !odd) this.c.ended(!failed.length, commands.map((x) => x.command));
    if (!failed.length) {
      show(odd ? { status: 'odd', title: odd, output: said } : { status: 'passed', title: passedTitle(commands), ms, output: said });
      return 'over';
    }
    const first = r.tries === 0;
    if (first && !asked && (await this.tell(r))) return 'sent';
    if (this.round !== r || !this.here()) return 'gone';
    show({ status: 'failed', title: failTitle(failed, !first && !asked), tries: r.tries, many: manyFailed(failed), output: said, ...(first ? {} : { offer: this.c.stronger(failed.map((x) => x.command)) }) });
    return 'over';
  }

  private noteRan(r: NonNullable<DoneChecks['round']>, x: WorkCommand, passed: boolean): void {
    if (x.kind !== 'own') this.ran = [...this.ran, { chat: `${r.engine}:${r.sessionId}`, kind: x.kind, command: x.command, at: Date.now(), passed }].slice(-50);
  }

  /** Hand the failure to the agent; its answer is checked again, whatever it changes. */
  private async tell(r: NonNullable<DoneChecks['round']>, note = (again: boolean) => failNote(r.failed, again, !this.c.enabled())): Promise<boolean> {
    const was = this.c.view().view;
    r.tries++;
    r.due = true;
    this.c.show({ view: undefined });
    const sent = await this.c.followUp(note(r.tries > 1)).catch(() => false);
    if (sent) return true;
    r.tries--;
    r.due = false;
    if (was?.status === 'failed' && this.round === r) this.c.show({ view: was });
    return false;
  }

  private async again(): Promise<void> {
    const r = this.round;
    if (!r || this.c.view().view?.status !== 'failed' || !r.failed.length || !this.here()) return;
    if (!(await this.tell(r))) this.c.notify('Not sent: another message or a question goes first. Try again after it.');
  }

  /** A stronger model takes over: it gets the failure with a note of its own, and its work is checked like the agent's. */
  async handOver(note: (title: string, what: string) => string): Promise<boolean> {
    const r = this.round;
    if (!r?.failed.length || !this.here()) return false;
    const { tries } = r;
    return this.tell(r, () => note(failTitle(r.failed, true), takeOverText(r.failed, tries)));
  }

  /** One command to its end; undefined when the check was stopped. */
  private async one(command: string, cwd: string, run: NonNullable<DoneChecks['run']>): Promise<{ code: number | null; output: string; slow: boolean } | undefined> {
    const signal = run.ctl.signal;
    let last = '';
    const handle = runShell({ command, cwd, shell: this.c.shellPath(), env: this.c.env(), logDir: false, keepEnd: true, onOutput: (o) => (last = o) });
    run.handle = handle;
    let slow = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Something it started may hold its output open after it was ended: that is not waited for.
    const late = new Promise<{ code: null; output: string }>((done) => {
      timer = setTimeout(() => {
        slow = true;
        handle.stop();
        timer = setTimeout(() => done({ code: null, output: last }), 4000);
      }, this.limitMs);
    });
    const stopped = new Promise<undefined>((done) => signal.addEventListener('abort', () => done(undefined), { once: true }));
    const r = await Promise.race([handle.done.catch((err) => ({ code: null, output: errorMessage(err) })), late, stopped]);
    clearTimeout(timer);
    run.handle = undefined;
    return r && !signal.aborted ? { code: r.code, output: r.output, slow } : undefined;
  }
}

/** The program is not there: nothing the agent's change did. */
function notStarted(r: { code: number | null; output: string }): boolean {
  return r.code === 127 || r.code === 126 || r.code === 9009 || (r.code !== 0 && /is not recognized as an internal or external command|is not recognized as the name of a cmdlet/.test(r.output)) || (r.code === null && /\bENOENT\b/.test(r.output));
}

function pause(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((done) => {
    const end = () => {
      clearTimeout(timer);
      signal.removeEventListener('abort', end);
      done();
    };
    const timer = setTimeout(end, ms);
    signal.addEventListener('abort', end, { once: true });
  });
}
