import type { Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { noteText } from '../shared/agentNote';

/** An error the editor's language tools report. Lines count from 1. */
export interface Problem {
  /** Relative to the project folder, with `/`. */
  file: string;
  line: number;
  message: string;
  /** "ts 2345", when the tool says. */
  source?: string;
}

/** The part of VS Code this needs; the tests use a plain object. */
export interface ProblemSource {
  /** Errors the editor shows now, and the files it has looked at, with errors or without. */
  now(): { problems: Problem[]; files: string[] };
  /**
   * Load these files and the ones that import them, wait until the language tools have settled,
   * and return the errors of all of them.
   */
  check(files: string[], signal: AbortSignal): Promise<{ problems: Problem[]; looked: string[] }>;
}

export interface EditorChecksHost {
  log: Logger;
  source: ProblemSource | undefined;
  enabled(): boolean;
  /** Hand a message to the agent while it works; false when the engine cannot take one. */
  tell(text: string): Promise<boolean>;
  /** Send a message now that the reply has ended; false when something else goes first. */
  followUp(text: string): Promise<boolean>;
  show(status: 'sent' | 'clear', note: string): void;
}

const MAX_TOLD = 3;
const MAX_FOLLOW_UPS = 2;
const MAX_LISTED = 15;

const key = (p: Problem): string => `${p.file}|${p.source ?? ''}|${p.message}`;
const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;

/**
 * "The editor checks every edit": after the agent changed files, VS Code's own language tools look
 * at them and at the files that import them, and errors that were not there before go to the agent.
 * It waits for a pause in the edits, so an agent halfway through a change is not told about errors
 * it is about to fix.
 */
export class EditorChecks {
  private files = new Set<string>();
  private before = new Set<string>();
  /** Files whose errors from before the turn are known; for others OpenHub cannot say what is new. */
  private known = new Set<string>();
  private told = new Set<string>();
  private notes = 0;
  private followUps = 0;
  private lastNote: string | undefined;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private abort: AbortController | undefined;
  /** The tests shorten it. */
  pauseMs = 2500;

  constructor(private readonly c: EditorChecksHost) {}

  /** A reply begins. `own`: OpenHub sent the message itself (the count of follow-ups goes on). */
  turnStarted(own = false): void {
    this.stop();
    this.files.clear();
    this.notes = 0;
    if (own) return;
    this.followUps = 0;
    this.told.clear();
    this.lastNote = undefined;
    const now = (this.c.enabled() ? this.c.source?.now() : undefined) ?? { problems: [], files: [] };
    this.before = new Set(now.problems.map(key));
    this.known = new Set(now.files);
  }

  stop(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
    this.abort?.abort();
    this.abort = undefined;
  }

  /** The agent finished changing a file (relative to the project folder). */
  edited(file: string): void {
    if (!this.c.source || !this.c.enabled()) return;
    this.files.add(file);
    this.stop();
    this.timer = setTimeout(() => void this.run(false), this.pauseMs);
  }

  /** The reply ended by itself: look once more, and send what is left as the next message. True when one was sent. */
  async turnEnded(): Promise<boolean> {
    clearTimeout(this.timer);
    this.timer = undefined;
    if (!this.files.size || !this.c.source || !this.c.enabled()) return false;
    return this.run(true);
  }

  private async run(ended: boolean): Promise<boolean> {
    this.abort?.abort();
    const abort = (this.abort = new AbortController());
    let result: { problems: Problem[]; looked: string[] };
    try {
      result = await this.c.source!.check([...this.files], abort.signal);
    } catch (err) {
      if (!abort.signal.aborted) this.c.log.warn(`Editor checks: ${errorMessage(err)}`);
      return false;
    }
    if (abort.signal.aborted) return false;
    const left = result.problems.filter((p) => !this.before.has(key(p)));
    if (!left.length) {
      if (this.lastNote) this.c.show('clear', this.lastNote);
      return false;
    }
    // While the agent works each error is said once; at the end, whatever is still there.
    const say = ended ? left : left.filter((p) => !this.told.has(key(p)));
    if (!say.length || (ended ? this.followUps >= MAX_FOLLOW_UPS : this.notes >= MAX_TOLD)) return false;
    const text = this.note(say);
    const sent = await (ended ? this.c.followUp(text) : this.c.tell(text)).catch(() => false);
    if (!sent) return false;
    if (ended) this.followUps++;
    else this.notes++;
    for (const p of say) this.told.add(key(p));
    this.lastNote = text.slice(0, text.indexOf('\n'));
    this.c.show('sent', this.lastNote);
    return true;
  }

  private note(list: Problem[]): string {
    const files = [...new Set(list.map((p) => p.file))];
    // A file the editor had not looked at before the edit: its errors may be older.
    const sure = files.every((f) => this.known.has(f));
    const where = files.length === 1 ? files[0].split('/').pop()! : `${files.length} files`;
    const lines = list.slice(0, MAX_LISTED).map((p) => `- ${p.file}:${p.line}: ${p.message.replace(/\s+/g, ' ').slice(0, 300)}${p.source ? ` (${p.source})` : ''}`);
    if (list.length > lines.length) lines.push(`- and ${list.length - lines.length} more`);
    return noteText(
      `${plural(list.length, sure ? 'new error' : 'error')} in ${where}, sent to the agent`,
      `After your edits the editor reports ${list.length === 1 ? 'this error' : 'these errors'}${sure ? '' : ' (some may have been there before)'}:\n${lines.join('\n')}\n\nFix what your changes caused. Leave errors alone that have nothing to do with them, and carry on with the task.`,
    );
  }
}
