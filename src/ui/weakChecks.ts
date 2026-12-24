import type { Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { noteText } from '../shared/agentNote';
import type { EngineId } from '../shared/types';
import { restoreNote, weakenedChecks } from '../shared/weakened';
import type { WeakCheck, WeakView } from '../shared/weakened';

/** More than this is generated code; reading it would hold up the chat. */
const MAX_DIFF = 2_000_000;

export interface WeakChecksHost {
  log: Logger;
  enabled(): boolean;
  view(): WeakView | undefined;
  show(view: WeakView | undefined): void;
  /** The diff from before a turn to the end of the last of `through`, without protected files. */
  patch(turnId: string, maxChars: number, through: string[]): Promise<{ diff: string; cut: boolean } | undefined>;
  /** Send a message of OpenHub's own; false when something else goes first. */
  followUp(text: string): Promise<boolean>;
  notify(text: string): void;
}

const same = (a: WeakCheck, b: WeakCheck): boolean => a.kind === b.kind && a.file === b.file && a.code === b.code;

/**
 * "A test was switched off": after a reply, the lines it changed are read for checks made weaker.
 * It only says so. The user has the agent restore them, or skips. OpenHub's own turns after the
 * user's message count with it, so a check that is back again is no longer reported.
 */
export class WeakChecks {
  private run: { engine: EngineId; sessionId: string; turnId: string; through: string[] } | undefined;
  private skipped: WeakCheck[] = [];

  constructor(private readonly c: WeakChecksHost) {}

  /** The user sent a message: what came before is behind it. */
  sending(): void {
    this.run = undefined;
    this.skipped = [];
    if (this.c.view()) this.c.show(undefined);
  }

  async turnEnded(engine: EngineId, sessionId: string, turnId: string | undefined, changed: boolean): Promise<void> {
    if (!turnId) return;
    const mine = this.run?.engine === engine && this.run.sessionId === sessionId;
    if (!changed && !mine) return;
    if (!mine) this.run = { engine, sessionId, turnId, through: [] };
    else if (changed && this.run!.turnId !== turnId && !this.run!.through.includes(turnId)) this.run!.through.push(turnId);
    if (!this.c.enabled()) return;
    const run = this.run!;
    const patch = await this.c.patch(run.turnId, MAX_DIFF, run.through).catch((err) => {
      this.c.log.warn(`Weakened checks: ${errorMessage(err)}`);
      return undefined;
    });
    if (this.run !== run) return;
    // No diff at all: every change of the run was taken back.
    const checks = (patch ? weakenedChecks(patch.diff) : []).filter((x) => !this.skipped.some((s) => same(s, x)));
    const asked = this.c.view()?.asked;
    if (checks.length) this.c.log.info(`Weakened checks: ${checks.map((x) => `${x.kind} ${x.file}:${x.line ?? '-'}`).join(', ')}`);
    if (!checks.length && !asked) return this.c.view() ? this.c.show(undefined) : undefined;
    this.c.show({ engine, sessionId, turnId: run.turnId, checks, ...(asked ? { asked: { ...asked, done: !asked.checks.some((a) => checks.some((x) => same(a, x))) } } : {}) });
  }

  async restore(): Promise<void> {
    const v = this.c.view();
    if (!v?.checks.length) return;
    const { title, body } = restoreNote(v.checks);
    this.c.show({ ...v, checks: [], asked: { note: title, checks: v.checks } });
    if (await this.c.followUp(noteText(title, body))) return;
    this.c.show(v);
    this.c.notify('Not sent: another message or a question goes first. Try again after it.');
  }

  skip(): void {
    const v = this.c.view();
    if (!v) return;
    this.skipped.push(...v.checks);
    this.c.show(v.asked ? { ...v, checks: [] } : undefined);
  }
}
