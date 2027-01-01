/**
 * The helpers around an agent, in one part of the view state: the project's checks after a change, the editor's checks after edits, the
 * automatic reviewer, noticing circles, weakened checks and claims that do not hold, OpenHub's own tools, the project card, memory, skill suggestions and "Think hard, then
 * work fast". Pure; no `vscode`, no Node.
 */
import type { ClaimAction, ClaimView } from './claimCheck';
import type { AppAction, AppView } from './appSettings';
import { NO_WORK } from './doneChecks';
import type { WorkAction, WorkState } from './doneChecks';
import type { MixPhase } from './effortMix';
import { NO_LESSONS } from './lessons';
import type { LessonsAction, LessonsState } from './lessons';
import { NO_LEARN } from './learning';
import type { LearnAction, LearnState } from './learning';
import type { ProjectCardView } from './projectCard';
import { NO_SKILLS } from './skillOffers';
import type { SkillsAction, SkillsState } from './skillOffers';
import type { StrongerAction, StrongerOffer, StrongerView } from './stronger';
import type { EngineId } from './types';
import type { WeakView } from './weakened';

/** The switches, each a setting. */
export type AidSwitch = 'checkWork' | 'editorChecks' | 'reviewer' | 'circles' | 'weakened' | 'claims' | 'skills' | 'lessons' | 'learn' | 'code' | 'app' | 'openhub' | 'card';
export const AID_SETTINGS: Record<AidSwitch, string> = {
  checkWork: 'agentHelpers.checkWork',
  editorChecks: 'agentHelpers.editorChecks',
  reviewer: 'agentHelpers.reviewer',
  circles: 'agentHelpers.circles',
  weakened: 'agentHelpers.weakenedChecks',
  claims: 'agentHelpers.claims',
  skills: 'agentHelpers.skillSuggestions',
  lessons: 'agentHelpers.lessons',
  learn: 'agentHelpers.learn',
  code: 'agentTools.code',
  app: 'agentTools.app',
  openhub: 'agentTools.openhub',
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
  /** A stronger model, or more effort, could try. */
  offer?: StrongerOffer;
}

export interface AidsState {
  on: Record<AidSwitch, boolean>;
  /** Why the browser tool is not offered here, when it is switched on. */
  appWhy?: string;
  /** "Check the work after a change". */
  work: WorkState;
  check: CheckView | undefined;
  circle: CircleView | undefined;
  /** A stronger model tried: what came of it, and the way back. */
  stronger: StrongerView | undefined;
  weak: WeakView | undefined;
  /** The reply says that a check passed, and the steps do not bear it out. */
  claim: ClaimView | undefined;
  lessons: LessonsState;
  /** Learning from what the user undoes, denies and picks. */
  learn: LearnState;
  /** What an agent changed in OpenHub for the user, or wants to. */
  app: AppView;
  skills: SkillsState;
  /** "Think hard, then work fast" is chosen. */
  mix: boolean;
  mixRun: { engine: EngineId; sessionId: string; phase: MixPhase } | undefined;
  project: ProjectCardView;
}

export const NO_AIDS: AidsState = {
  on: { checkWork: false, editorChecks: true, reviewer: true, circles: true, weakened: true, claims: true, skills: true, lessons: true, learn: true, code: true, app: true, openhub: true, card: true },
  work: NO_WORK,
  check: undefined,
  circle: undefined,
  stronger: undefined,
  weak: undefined,
  claim: undefined,
  lessons: NO_LESSONS,
  learn: NO_LEARN,
  app: {},
  skills: NO_SKILLS,
  mix: false,
  mixRun: undefined,
  project: { card: undefined },
};

export type AidsAction =
  | { kind: 'switch'; name: AidSwitch; on: boolean }
  | { kind: 'mix'; on: boolean }
  | { kind: 'circleDiscuss' }
  | { kind: 'circleCarryOn' }
  | StrongerAction
  | { kind: 'weakRestore' }
  | { kind: 'weakSkip' }
  | WorkAction
  | ClaimAction
  | LessonsAction
  | LearnAction
  | AppAction
  | SkillsAction
  | { kind: 'cardOpen' }
  | { kind: 'cardWrite' }
  | { kind: 'cardSave'; text: string }
  | { kind: 'cardCheck' }
  | { kind: 'cardStop' }
  | { kind: 'cardRemove' };
