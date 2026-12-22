/**
 * Four small tools around a reply, in one part of the view state: how far to go (`runOptions.ts`),
 * what is sent before the first message (`promptSize.ts`), a second opinion (`secondOpinion.ts`)
 * and the backup model (`backup.ts`). Pure; no `vscode`, no Node.
 */
import type { BackupCard, BackupTarget } from './backup';
import type { PromptSizeView } from './promptSize';
import { NORMAL_RUN } from './runOptions';
import type { RunOptions } from './runOptions';
import type { Opinion } from './secondOpinion';
import type { EngineId } from './types';

export interface ReplyToolsState {
  run: RunOptions;
  /** What the open engine sends before the first message; undefined until the sheet asks. */
  prompt: PromptSizeView | undefined;
  /** A chat whose first request was unusually large: the card that offers the sheet. */
  promptOffer: { engine: EngineId; sessionId: string; tokens: number } | undefined;
  /** Reviews of every conversation; the chat shows the open one's. */
  opinions: Opinion[];
  backup: { target: BackupTarget | undefined; cards: BackupCard[] };
}

export const NO_REPLY_TOOLS: ReplyToolsState = { run: NORMAL_RUN, prompt: undefined, promptOffer: undefined, opinions: [], backup: { target: undefined, cards: [] } };

export type ReplyToolsAction =
  | { kind: 'run'; run: RunOptions }
  /** Open the sheet; `measure`: start the MCP servers that are not measured yet and ask for their tools. */
  | { kind: 'promptOpen' }
  | { kind: 'promptMeasure' }
  /** The sheet's switches, applied together ("Use for this project"). */
  | { kind: 'promptApply'; mcpOff: string[]; skillsOff: boolean }
  | { kind: 'promptOfferDismiss' }
  /** The button under a turn came on screen: work out how much a review would send. */
  | { kind: 'opinionEstimate'; turnId: string }
  | { kind: 'opinionStart'; turnId: string }
  | { kind: 'opinionStop'; id: string }
  | { kind: 'opinionClose'; id: string }
  | { kind: 'opinionFix'; id: string; picked: number[] }
  | { kind: 'backupPick' }
  | { kind: 'backupContinue'; id: string }
  | { kind: 'backupWait'; id: string }
  | { kind: 'backupBack'; id: string }
  | { kind: 'backupDismiss'; id: string };
