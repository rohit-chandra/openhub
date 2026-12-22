/**
 * The helpers around an agent, in one part of the view state: the editor's checks after edits, the
 * automatic reviewer, noticing circles, OpenHub's own tools, the project card and "Think hard, then
 * work fast". Pure; no `vscode`, no Node.
 */
import type { MixPhase } from './effortMix';
import type { ProjectCardView } from './projectCard';
import type { EngineId } from './types';

/** The switches, each a setting. */
export type AidSwitch = 'editorChecks' | 'reviewer' | 'circles' | 'code' | 'app' | 'card';
export const AID_SETTINGS: Record<AidSwitch, string> = {
  editorChecks: 'agentHelpers.editorChecks',
  reviewer: 'agentHelpers.reviewer',
  circles: 'agentHelpers.circles',
  code: 'agentTools.code',
  app: 'agentTools.app',
  card: 'agentHelpers.projectCard',
};

export interface CheckView {
  engine: EngineId;
  sessionId: string;
  /** `sent`: the agent was told and has not fixed them all yet; `clear`: nothing is left. */
  status: 'sent' | 'clear';
  /** Title of the note this is about, to find its line in the chat. */
  note: string;
}

export interface CircleView {
  engine: EngineId;
  sessionId: string;
  title: string;
  detail: string;
  /** The agent was told to step back (engines that take a message while they work). */
  told: boolean;
}

export interface AidsState {
  on: Record<AidSwitch, boolean>;
  /** Why the browser tool is not offered here, when it is switched on. */
  appWhy?: string;
  check: CheckView | undefined;
  circle: CircleView | undefined;
  /** "Think hard, then work fast" is chosen. */
  mix: boolean;
  mixRun: { engine: EngineId; sessionId: string; phase: MixPhase } | undefined;
  project: ProjectCardView;
}

export const NO_AIDS: AidsState = {
  on: { editorChecks: true, reviewer: true, circles: true, code: true, app: true, card: true },
  check: undefined,
  circle: undefined,
  mix: false,
  mixRun: undefined,
  project: { card: undefined },
};

export type AidsAction =
  | { kind: 'switch'; name: AidSwitch; on: boolean }
  | { kind: 'mix'; on: boolean }
  | { kind: 'circleDiscuss' }
  | { kind: 'circleCarryOn' }
  | { kind: 'cardOpen' }
  | { kind: 'cardWrite' }
  | { kind: 'cardSave'; text: string }
  | { kind: 'cardCheck' }
  | { kind: 'cardStop' }
  | { kind: 'cardRemove' };
