import type { Logger } from '../core/engine';
import { noteText } from '../shared/agentNote';
import { claimFinding, claimRequest } from '../shared/claimCheck';
import type { ClaimView } from '../shared/claimCheck';
import type { ChatMessage, EngineId } from '../shared/types';
import type { DoneChecks } from './doneChecks';

export interface ClaimsHost {
  log: Logger;
  enabled(): boolean;
  view(): ClaimView | undefined;
  show(view: ClaimView | undefined): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean; messages: readonly ChatMessage[]; steered: (id: string) => boolean; folder: string | undefined };
  /** An agent or a command of this chat still works, or a message waits. */
  waiting(): boolean;
  done: DoneChecks;
  /** Send a message of OpenHub's own; false when something else goes first. */
  followUp(text: string): Promise<boolean>;
  notify(text: string): void;
}

/**
 * "Check what the agent claims" (see `src/shared/claimCheck.ts`): when a reply says that tests,
 * lint, the type check or the build passed or ran, and its steps say otherwise, one line says so.
 * It asks no model, and runs something only on the user's click: the project's own command, or a
 * short request to the agent where the project names none.
 */
export class Claims {
  constructor(private readonly c: ClaimsHost) {}

  sending(): void {
    this.close();
  }

  close(): void {
    if (this.c.view()) this.c.show(undefined);
  }

  /** The reply ended by itself, and the project's own checks have had their turn. */
  async turnEnded(engine: EngineId, sessionId: string): Promise<void> {
    this.close();
    if (!this.c.enabled()) return;
    if (this.c.waiting()) return this.c.log.info('Claims: not looked at, something still runs');
    const { messages, steered, folder } = this.c.open();
    const found = claimFinding(messages, steered, { folder, own: this.c.done.ranIn(engine, sessionId) });
    if (!found) return this.c.log.info('Claims: nothing to say');
    const command = await this.c.done.commandFor(found.kind);
    const now = this.c.open();
    const replyId = messages.at(-1)?.id;
    if (!replyId || now.busy || now.engine !== engine || now.sessionId !== sessionId || now.messages.at(-1)?.id !== replyId || !this.c.enabled()) return;
    this.c.log.info(`Claims: ${found.kind} ${found.why}`);
    this.c.show({ engine, sessionId, replyId, ...found, ...(command ? { command: command.command } : {}) });
  }

  async run(): Promise<void> {
    const v = this.c.view();
    const o = this.c.open();
    if (!v || o.busy || o.engine !== v.engine || o.sessionId !== v.sessionId) return;
    const command = await this.c.done.commandFor(v.kind);
    if (this.c.view() !== v) return;
    this.c.show(undefined);
    // What the button said it runs, and nothing else.
    if (command && command.command === v.command) return this.c.done.runNow(command);
    if (command) return this.c.show({ ...v, command: command.command });
    const { title, body } = claimRequest(v);
    if (await this.c.followUp(noteText(title, body))) return;
    this.c.show(v);
    this.c.notify('Not sent: another message or a question goes first. Try again after it.');
  }
}
