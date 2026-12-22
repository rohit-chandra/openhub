import type { ReplyToolsAction, ReplyToolsState } from '../shared/replyTools';
import { NORMAL_RUN, runOptions } from '../shared/runOptions';
import type { ChatMessage, EngineId, PromptInput } from '../shared/types';
import type { KeyValueStore } from '../core/usageLedger';
import { Backup } from './backup';
import type { BackupHost } from './backup';
import { PromptSize } from './promptSize';
import type { PromptSizeHost } from './promptSize';
import { SecondOpinion } from './secondOpinion';
import type { SecondOpinionHost } from './secondOpinion';

const RUN_KEY = 'runOptions';

export interface ReplyToolsHost {
  state: KeyValueStore;
  view(): ReplyToolsState;
  set(patch: Partial<ReplyToolsState>): void;
  prompt: Omit<PromptSizeHost, 'state' | 'view' | 'show' | 'offer'>;
  opinion: Omit<SecondOpinionHost, 'state' | 'opinions' | 'show'>;
  backup: Omit<BackupHost, 'show'>;
}

/** The four tools around a reply (see `src/shared/replyTools.ts`), behind one part of the view state. */
export class ReplyTools {
  readonly prompt: PromptSize;
  readonly opinion: SecondOpinion;
  readonly backup: Backup;

  constructor(private readonly c: ReplyToolsHost) {
    this.prompt = new PromptSize({ ...c.prompt, state: c.state, view: () => c.view().prompt, show: (prompt) => c.set({ prompt }), offer: (promptOffer) => c.set({ promptOffer }) });
    this.opinion = new SecondOpinion({ ...c.opinion, state: c.state, opinions: () => c.view().opinions, show: (opinions) => c.set({ opinions }) });
    this.backup = new Backup({ ...c.backup, show: (backup) => c.set({ backup }) });
  }

  initial(): ReplyToolsState {
    return { run: runOptions(this.c.state.get<unknown>(RUN_KEY) ?? NORMAL_RUN), prompt: undefined, promptOffer: undefined, opinions: this.opinion.initial(), backup: { target: this.backup.target, cards: [] } };
  }

  dispose(): void {
    this.opinion.dispose();
  }

  /** A message is on its way to an engine. */
  sent(engine: EngineId, sessionId: string, input: PromptInput): void {
    this.backup.sent(engine, sessionId, input);
    if (this.c.view().promptOffer) this.c.set({ promptOffer: undefined });
  }

  /** The open chat's turn ended. */
  turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], how: { stopped: boolean; error: string | undefined }): void {
    if (how.stopped) return;
    if (how.error) return this.backup.failed(engine, sessionId, how.error);
    this.backup.succeeded(engine, sessionId);
    void this.prompt.turnEnded(engine, sessionId, messages, this.backup.lastSent(engine, sessionId)).catch(() => undefined);
  }

  async handle(action: ReplyToolsAction): Promise<void> {
    switch (action.kind) {
      case 'run': {
        const run = runOptions(action.run);
        this.c.set({ run });
        await this.c.state.update(RUN_KEY, run);
        return;
      }
      case 'promptOpen':
        return this.prompt.open();
      case 'promptMeasure':
        return this.prompt.measure();
      case 'promptApply':
        return this.prompt.apply(Array.isArray(action.mcpOff) ? action.mcpOff.map(String) : [], action.skillsOff === true);
      case 'promptOfferDismiss':
        return this.prompt.dismissOffer(this.c.view().promptOffer?.engine);
      case 'opinionEstimate':
        return this.opinion.estimate(String(action.turnId));
      case 'opinionStart':
        return this.opinion.start(String(action.turnId));
      case 'opinionStop':
        return this.opinion.stop(action.id);
      case 'opinionClose':
        return this.opinion.close(action.id);
      case 'opinionFix':
        return this.opinion.fix(action.id, Array.isArray(action.picked) ? action.picked : []);
      case 'backupPick':
        return this.backup.choose();
      case 'backupContinue':
        return this.backup.continue(action.id);
      case 'backupWait':
        return this.backup.wait(action.id);
      case 'backupBack':
        return this.backup.backTo(action.id);
      case 'backupDismiss':
        return this.backup.dismiss(action.id);
    }
  }
}
