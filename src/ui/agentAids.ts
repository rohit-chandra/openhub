import * as path from 'node:path';
import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import type { KeyValueStore } from '../core/usageLedger';
import { AID_SETTINGS, NO_AIDS } from '../shared/aids';
import type { AidSwitch, AidsAction, AidsState } from '../shared/aids';
import { noteText } from '../shared/agentNote';
import { CIRCLES_ADVICE, DISCUSS_MESSAGE, goingInCircles } from '../shared/circles';
import { editedFiles } from '../shared/editedFiles';
import { MIX_BUILD, MIX_CHECK, MIX_PLAN_LINE, mixLevels, planIsReady, withoutMixLine } from '../shared/effortMix';
import type { MixPhase } from '../shared/effortMix';
import { smallModel } from '../shared/smallModel';
import type { Paid } from '../shared/stronger';
import { stepKind, stepTarget } from '../shared/steps';
import { splitTurn } from '../shared/turns';
import type { ChatMessage, EngineEvent, EngineId, ModelInfo, ModelRef, PromptInput, TokenUsage } from '../shared/types';
import type { TurnChanges } from '../shared/changes';
import { AgentTools } from './agentTools';
import { AppTool } from './appTool';
import { Claims } from './claims';
import type { AppToolHost } from './appTool';
import type { AgentToolsHost } from './agentTools';
import { DoneChecks } from './doneChecks';
import { EditorChecks } from './editorChecks';
import type { ProblemSource } from './editorChecks';
import { SkillVersions } from '../core/skillVersions';
import { Learning } from './learning';
import { NewerModels } from './newerModel';
import { Lessons } from './lessons';
import type { NoticeMemory } from './noticeMemory';
import { ProjectCards } from './projectCards';
import { SkillOffers } from './skillOffers';
import { SkillTests } from './skillTest';
import type { SkillTestHost } from './skillTest';
import type { SkillOffersHost } from './skillOffers';
import { StrongerModels } from './stronger';
import { WeakChecks } from './weakChecks';

const MIX_KEY = 'effortMix';
/** A change this large gets the automatic reviewer. */
export const REVIEW_FILES = 3;
export const REVIEW_LINES = 80;

export interface OpenChat {
  engine: EngineId;
  sessionId: string | undefined;
  busy: boolean;
  messages: readonly ChatMessage[];
  /** Whether a user message was handed over while the agent worked: it does not begin a turn. */
  steered: (id: string) => boolean;
  model: ModelRef | undefined;
  info: ModelInfo | undefined;
  /** The folder the session works in. */
  folder: string | undefined;
}

export interface AidsHost {
  log: Logger;
  state: KeyValueStore;
  /** Shared by every window (lessons). */
  shared: KeyValueStore;
  /** Which of the shared values VS Code's Settings Sync carries. */
  syncKeys(keys: string[]): void;
  /** What a command printed, through the check of what agents read. Throws when it cannot be checked. */
  checkedOutput(text: string): Promise<string>;
  /** Something of the open chat goes first: a queued message, an agent or a command of the turn that still works. */
  waiting(since: number): boolean;
  /** A text with every secret taken out. */
  masked(text: string): Promise<string>;
  storageDir: string | undefined;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  engine(id: EngineId): Engine | undefined;
  open(): OpenChat;
  view(): AidsState;
  set(patch: Partial<AidsState>): void;
  /** The effort on the slider; undefined: the model's own default. */
  effort(): string | undefined;
  /** Every model of the open engine, newest first. */
  openModels(): readonly ModelInfo[];
  setModel(model: ModelRef): Promise<void>;
  setEffort(effort: string | undefined): Promise<void>;
  /** The user's own words, at once where the engine takes them mid-reply, else after the reply. */
  say(text: string): Promise<void>;
  /** A message to the working agent; false when its engine takes none. */
  tell(text: string): Promise<boolean>;
  /** A message of OpenHub's own once the reply has ended; false when something else goes first. */
  followUp(text: string): Promise<boolean>;
  /** The user pressed a button that sends this. */
  send(text: string): Promise<void>;
  abort(): Promise<void>;
  /** A message of the user's waits in the open chat's queue. */
  queued(): boolean;
  /** How the open chat's provider is paid. */
  paid(): Paid;
  /** The chat may not change files now (plan mode, a read-only sandbox). */
  readOnly(): boolean;
  /** A goal runs in the open chat: it drives the rounds itself. */
  goal(): boolean;
  turns(): readonly TurnChanges[];
  /** The diff of a turn (to the end of the last of `through`), without protected files. */
  patch(turnId: string, maxChars: number, through: string[]): Promise<{ diff: string; cut: boolean } | undefined>;
  notify(text: string): void;
  overBudget(): boolean;
  review(turnId: string, through: string[], model: ModelRef | undefined): Promise<void>;
  models(engine: EngineId): Promise<ModelInfo[]>;
  problems: ProblemSource | undefined;
  tools: Omit<AgentToolsHost, 'log' | 'config' | 'edited' | 'app'>;
  /** What asking an agent to change OpenHub needs. */
  app: Pick<AppToolHost, 'settings' | 'setApprovals' | 'chat' | 'openPanel' | 'openSetting' | 'attention'>;
  /** The folder of the memory's second copy. */
  memoryDir: string | undefined;
  saveText(name: string, content: string): Promise<void>;
  /** The rules that stop commands came or went. */
  rulesChanged(): void;
  confirm(message: string, action: string): Promise<boolean>;
  shellPath(): string | undefined;
  openPanel(name?: 'skillDraft' | 'helpers' | 'none'): void;
  notices: NoticeMemory;
  setup: SkillOffersHost['setup'];
  /** What testing a skill needs of the chat. */
  skillTest: Omit<SkillTestHost, 'log' | 'state' | 'storageDir' | 'engine' | 'config' | 'cwd' | 'trusted' | 'readOnly' | 'show'>;
  /** The user's own skills changed: the "/" list is made again. */
  commandsChanged(): void;
  recordUsage(engine: EngineId, sessionId: string, model: ModelRef, usage: TokenUsage): void;
}

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');

/** The user message that began the latest turn: not one handed over while the agent worked. */
export function turnStart(messages: readonly ChatMessage[], steered: (id: string) => boolean): number {
  for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === 'user' && !messages[i].id.startsWith('local_') && !messages[i].shell && !messages[i].steered && !steered(messages[i].id)) return i;
  return -1;
}

/**
 * The helpers around an agent (see `src/shared/aids.ts`), behind one part of the view state. What
 * they say to the agent goes through the chat's normal ways (steering, or the next message), so it
 * passes the same checks as what the user types, and works with every engine.
 */
export class AgentAids {
  readonly tools: AgentTools;
  readonly checks: EditorChecks;
  readonly done: DoneChecks;
  readonly stronger: StrongerModels;
  readonly cards: ProjectCards;
  readonly lessons: Lessons;
  readonly learning: Learning;
  readonly tests: SkillTests;
  readonly newer: NewerModels;
  readonly app: AppTool;
  readonly weak: WeakChecks;
  readonly claims: Claims;
  readonly skills: SkillOffers;
  /** Tool calls of this turn that were looked at. */
  private seen = new Set<string>();
  /** Troubles the agent was told about in this turn; `muted` after "Carry on". */
  private circlesTold = new Set<string>();
  private muted = false;
  private mix: { engine: EngineId; sessionId: string; phase: MixPhase } | undefined;
  /** The turn whose change is large enough for the reviewer, and OpenHub's own turns after it. */
  private large: { engine: EngineId; sessionId: string; turnId: string; through: string[] } | undefined;
  private disposed = false;

  constructor(private readonly c: AidsHost) {
    this.tools = new AgentTools({
      ...c.tools,
      log: c.log,
      config: (k, f) => c.config(k, f),
      app: (caller, args, signal) => this.app.call(caller, args, signal),
      edited: (files) => {
        for (const f of files) this.checks.edited(f);
      },
    });
    this.checks = new EditorChecks({
      log: c.log,
      source: c.problems,
      enabled: () => this.on('editorChecks'),
      tell: (t) => c.tell(t),
      followUp: (t) => c.followUp(t),
      show: (status, note) => {
        const { engine, sessionId } = c.open();
        if (sessionId) c.set({ check: { engine, sessionId, status, note } });
      },
    });
    this.done = new DoneChecks({
      log: c.log,
      state: c.state,
      shared: c.shared,
      memory: c.notices,
      enabled: () => this.on('checkWork'),
      turnOn: () => this.handle({ kind: 'switch', name: 'checkWork', on: true }),
      view: () => c.view().work,
      show: (patch) => !this.disposed && c.set({ work: { ...c.view().work, ...patch } }),
      open: () => c.open(),
      folder: () => c.open().folder ?? c.tools.cwd(),
      may: () => c.tools.trusted() && !c.readOnly() && !c.goal(),
      trusted: () => c.tools.trusted(),
      waiting: (since) => c.waiting(since),
      shellPath: () => c.shellPath(),
      env: () => c.tools.env(),
      checked: (t) => c.checkedOutput(t),
      followUp: (t) => c.followUp(t),
      notify: (t) => c.notify(t),
      stronger: (commands) => this.stronger.forChecks(commands),
      ended: (passed, commands) => this.stronger.checksEnded(passed, commands),
    });
    this.stronger = new StrongerModels({
      log: c.log,
      state: c.state,
      open: () => ({ ...c.open(), effort: c.effort() }),
      models: () => c.openModels(),
      paid: () => c.paid(),
      blocked: () => c.queued() || c.goal() || c.overBudget(),
      show: (patch) => !this.disposed && c.set(patch),
      setModel: (m) => c.setModel(m),
      setEffort: (e) => c.setEffort(e),
      abort: () => c.abort(),
      checked: (t) => c.checkedOutput(t),
      followUp: (t) => c.followUp(t),
      handChecks: (note) => this.done.handOver(note),
      notify: (t) => c.notify(t),
    });
    this.claims = new Claims({
      log: c.log,
      enabled: () => this.on('claims'),
      view: () => c.view().claim,
      show: (claim) => {
        if (this.disposed) return;
        // One thing to click at a time: what is wrong goes before an offer.
        if (claim && c.view().work.view?.status === 'offer') c.set({ claim, work: { ...c.view().work, view: undefined } });
        else c.set({ claim });
      },
      open: () => c.open(),
      waiting: () => c.waiting(0),
      done: this.done,
      followUp: (t) => c.followUp(t),
      notify: (t) => c.notify(t),
    });
    this.cards = new ProjectCards({
      log: c.log,
      state: c.state,
      cwd: () => c.tools.cwd(),
      trusted: () => c.tools.trusted(),
      enabled: () => this.on('card'),
      view: () => c.view().project,
      show: (project) => c.set({ project }),
      open: () => c.openPanel(),
      model: async () => {
        const { engine: id, sessionId, model } = c.open();
        const engine = c.engine(id);
        if (!engine?.suggestTitle || !model) return undefined;
        const small = (await this.lowCost(id, model)) ?? model;
        if (sessionId || id !== 'opencode') return { engine, sessionId: sessionId ?? 'project-card', model: small, done: async () => undefined };
        // opencode answers inside a session: one is made for the question and removed again.
        const s = await engine.createSession('OpenHub project card');
        return { engine, sessionId: s.id, model: small, done: () => engine.deleteSession(s.id) };
      },
      recordUsage: (engine, sessionId, model, usage) => c.recordUsage(engine.id, sessionId, model, usage),
      confirm: (m, a) => c.confirm(m, a),
      shellPath: () => c.shellPath(),
      env: () => c.tools.env(),
      storageDir: c.storageDir,
    });
    this.lessons = new Lessons({
      log: c.log,
      state: c.state,
      shared: c.shared,
      config: (k, f) => c.config(k, f),
      updateConfig: (k, v) => c.updateConfig(k, v),
      syncKeys: (keys) => c.syncKeys(keys),
      cwd: () => c.tools.cwd(),
      env: () => c.tools.env(),
      enabled: () => this.on('lessons'),
      view: () => c.view().lessons,
      show: (patch) => !this.disposed && c.set({ lessons: { ...c.view().lessons, ...patch } }),
      open: () => c.open(),
      model: async () => {
        const { engine: id, sessionId, model } = c.open();
        const engine = c.engine(id);
        if (!engine?.suggestTitle || !model || !sessionId || c.overBudget()) return undefined;
        return { engine, sessionId, model: (await this.lowCost(id, model)) ?? model };
      },
      recordUsage: (engine, sessionId, model, usage) => c.recordUsage(engine.id, sessionId, model, usage),
      masked: (t) => c.masked(t),
      confirm: (m, a) => c.confirm(m, a),
      memoryDir: c.memoryDir,
      patch: (turnId, max, through) => this.patchOnce(turnId, max, through),
      changed: () => c.turns().slice(-2).reverse().map((t) => t.files.map((x) => x.path)),
      tell: (t) => c.tell(t),
      followUp: (t) => c.followUp(t),
      notify: (t) => c.notify(t),
      saveText: (n, t) => c.saveText(n, t),
      rulesChanged: () => c.rulesChanged(),
    });
    const versions = new SkillVersions(c.storageDir);
    this.tests = new SkillTests({
      ...c.skillTest,
      log: c.log,
      state: c.state,
      storageDir: c.storageDir,
      engine: (id) => c.engine(id),
      config: (k, f) => c.config(k, f),
      cwd: () => c.tools.cwd(),
      trusted: () => c.tools.trusted(),
      readOnly: () => c.readOnly(),
      show: (test) => !this.disposed && c.set({ learn: { ...c.view().learn, test } }),
    });
    this.learning = new Learning({
      log: c.log,
      state: c.state,
      shared: c.shared,
      memory: c.notices,
      enabled: () => this.on('lessons') && this.on('learn'),
      view: () => c.view().learn,
      show: (patch) => !this.disposed && c.set({ learn: { ...c.view().learn, ...patch } }),
      open: () => ({ ...c.open(), effort: c.effort() }),
      masked: (t) => c.masked(t),
      model: () => this.smallQuestion('OpenHub learning'),
      recordUsage: (engine, sessionId, model, usage) => c.recordUsage(engine.id, sessionId, model, usage),
      rules: () => c.view().lessons.list.map((l) => l.text),
      offer: (o) => this.lessons.suggest(o),
      say: (t) => c.say(t),
      reasonGiven: () => this.lessons.noteSign('reason'),
      setup: c.setup,
      versions,
      tests: this.tests,
      own: () => c.view().skills.own,
      editSkill: (id, steps) => this.skills.edit(id, steps),
      skillsChanged: () => this.skills.readOwn(),
      remember: (text) => this.lessons.handle({ kind: 'lessonAdd', text, all: false }),
    });
    this.newer = new NewerModels({
      shared: c.shared,
      memory: c.notices,
      config: (k, f) => c.config(k, f),
      updateConfig: (k, v) => c.updateConfig(k, v),
      view: () => c.view().learn,
      show: (patch) => !this.disposed && c.set({ learn: { ...c.view().learn, ...patch } }),
      open: () => ({ ...c.open(), effort: c.effort() }),
      models: () => c.openModels(),
      setModel: (m) => c.setModel(m),
      setEffort: (e) => c.setEffort(e),
      notify: (t) => c.notify(t),
    });
    this.app = new AppTool({
      ...c.app,
      log: c.log,
      lessons: () => this.lessons,
      config: (k, f) => c.config(k, f),
      updateConfig: (k, v) => c.updateConfig(k, v),
      view: () => c.view().app,
      show: (app) => !this.disposed && c.set({ app }),
      open: () => c.open(),
      masked: (t) => c.masked(t),
    });
    this.skills = new SkillOffers({
      log: c.log,
      state: c.state,
      shared: c.shared,
      memory: c.notices,
      setup: c.setup,
      versions,
      enabled: () => this.on('skills'),
      view: () => c.view().skills,
      show: (patch) => !this.disposed && c.set({ skills: { ...c.view().skills, ...patch } }),
      open: () => c.open(),
      engine: (id) => c.engine(id),
      model: () => this.smallQuestion('OpenHub skill draft'),
      recordUsage: (engine, sessionId, model, usage) => c.recordUsage(engine.id, sessionId, model, usage),
      masked: (t) => c.masked(t),
      confirm: (m, a) => c.confirm(m, a),
      send: (t) => c.send(t),
      openPanel: (name) => c.openPanel(name),
      commandsChanged: () => c.commandsChanged(),
    });
    this.weak = new WeakChecks({
      log: c.log,
      enabled: () => this.on('weakened'),
      view: () => c.view().weak,
      show: (weak) => c.set({ weak }),
      patch: (turnId, max, through) => this.patchOnce(turnId, max, through),
      followUp: (t) => c.followUp(t),
      notify: (t) => c.notify(t),
    });
  }

  private lastPatch: { key: string; at: number; patch: ReturnType<AidsHost['patch']> } | undefined;
  /** The diff of a reply, read once for the two that look at it when it ends. */
  private patchOnce(turnId: string, max: number, through: string[]): ReturnType<AidsHost['patch']> {
    const key = JSON.stringify([turnId, max, through]);
    if (this.lastPatch?.key !== key || Date.now() - this.lastPatch.at > 5_000) this.lastPatch = { key, at: Date.now(), patch: this.c.patch(turnId, max, through) };
    return this.lastPatch.patch;
  }

  /** The low-cost model of the open chat for a question of OpenHub's own; undefined when there is none, or the budget is used up. */
  private async smallQuestion(title: string): Promise<{ engine: Engine; sessionId: string; model: ModelRef; done(): Promise<void> } | undefined> {
    const { engine: id, sessionId, model } = this.c.open();
    const engine = this.c.engine(id);
    if (!engine?.suggestTitle || !model || this.c.overBudget()) return undefined;
    const small = (await this.lowCost(id, model)) ?? model;
    if (sessionId || id !== 'opencode') return { engine, sessionId: sessionId ?? 'skill-draft', model: small, done: async () => undefined };
    // opencode answers inside a session: one is made for the question and removed again.
    const s = await engine.createSession(title);
    return { engine, sessionId: s.id, model: small, done: () => engine.deleteSession(s.id) };
  }

  private on(name: AidSwitch): boolean {
    // Running the project's commands is the one helper the user turns on first.
    if (name === 'checkWork') return this.c.config<boolean>(AID_SETTINGS[name], false) === true;
    return this.c.config<boolean>(AID_SETTINGS[name], true) !== false;
  }

  private switches(): AidsState['on'] {
    return Object.fromEntries((Object.keys(AID_SETTINGS) as AidSwitch[]).map((k) => [k, this.on(k)])) as AidsState['on'];
  }

  initial(): AidsState {
    return { ...NO_AIDS, on: this.switches(), mix: this.c.state.get<boolean>(MIX_KEY) === true, project: this.cards.initial() };
  }

  async prepare(): Promise<void> {
    this.learning.start();
    void this.lessons.start().catch((err) => this.c.log.warn(`Memory: ${errorMessage(err)}`));
    void this.skills.start().catch((err) => this.c.log.warn(`Skill suggestions: ${errorMessage(err)}`));
    await this.tools.prepare();
    if (!this.disposed) this.c.set({ appWhy: this.tools.appWhy });
  }

  configChanged(): void {
    this.c.set({ on: this.switches() });
    if (!this.on('checkWork')) this.done.stop();
    if (!this.on('claims')) this.claims.close();
    void this.prepare().catch(() => undefined);
  }

  dispose(): void {
    this.disposed = true;
    this.checks.stop();
    this.done.dispose();
    this.cards.dispose();
    this.lessons.dispose();
    this.learning.dispose();
    this.tests.dispose();
    this.app.dispose();
    this.skills.dispose();
  }

  /** The low-cost model the user agreed to for small requests, beside `current`; undefined: use the chat's own. */
  async lowCost(engine: EngineId, current: ModelRef | undefined): Promise<ModelRef | undefined> {
    return smallModel(engine, current, await this.c.models(engine).catch(() => []));
  }

  async handle(action: AidsAction): Promise<void> {
    switch (action.kind) {
      case 'switch':
        if (!(action.name in AID_SETTINGS)) return;
        await this.c.updateConfig(AID_SETTINGS[action.name], action.on === true);
        if (action.name === 'checkWork') await this.done.switched(action.on === true);
        return this.c.set({ on: { ...this.switches(), [action.name]: action.on === true } });
      case 'mix':
        this.c.set({ mix: action.on === true });
        await this.c.state.update(MIX_KEY, action.on === true);
        return;
      case 'circleCarryOn':
        this.muted = true;
        return this.c.set({ circle: undefined });
      case 'circleDiscuss':
        this.c.set({ circle: undefined });
        if (this.c.open().busy) await this.c.abort();
        return this.c.send(DISCUSS_MESSAGE);
      case 'strongerNo':
        // × on the card of the trouble: gone as always, and no stronger model in this chat.
        if (this.c.view().circle) await this.handle({ kind: 'circleCarryOn' });
        else if (this.c.view().work.view?.status === 'failed') await this.done.handle({ kind: 'workClose' });
        return this.stronger.handle(action);
      case 'strongerTry':
        // The same trouble is told again when the stronger model runs into it too.
        this.circlesTold.clear();
        return this.stronger.handle(action);
      case 'strongerBack':
        return this.stronger.handle(action);
      case 'weakRestore':
        return this.weak.restore();
      case 'weakSkip':
        return this.weak.skip();
      case 'claimRun':
        return this.claims.run();
      case 'claimClose':
        return this.claims.close();
      case 'cardOpen':
        void this.lessons.look().catch((err) => this.c.log.warn(`Memory: ${errorMessage(err)}`));
        void this.skills.refresh().catch((err) => this.c.log.warn(`Skill suggestions: ${errorMessage(err)}`));
        void this.done.refresh().catch((err) => this.c.log.warn(`Checks after a change: ${errorMessage(err)}`));
        return this.cards.open();
      case 'workOn':
      case 'workNo':
      case 'workStop':
      case 'workAgain':
      case 'workClose':
      case 'workPick':
      case 'workAdd':
      case 'workRemove':
        return this.done.handle(action);
      case 'cardWrite':
        return this.cards.write();
      case 'cardSave':
        return this.cards.save(String(action.text ?? ''));
      case 'cardCheck':
        return this.cards.check();
      case 'cardStop':
        return this.cards.stop();
      case 'cardRemove':
        return this.cards.remove();
      case 'skillInstall':
      case 'skillUse':
      case 'skillUndo':
      case 'skillLater':
      case 'skillNever':
      case 'skillRead':
      case 'skillDone':
      case 'skillDraft':
      case 'skillEdit':
      case 'skillSave':
      case 'skillCancel':
      case 'skillRemove':
      case 'taskForget':
      case 'tasksForget':
        return this.skills.handle(action);
      case 'appYes':
      case 'appNo':
      case 'appUndo':
      case 'appOpen':
        return this.app.handle(action);
      case 'denyWhy':
      case 'denyClose':
      case 'skillLineAdd':
      case 'skillTest':
      case 'skillTestStop':
      case 'skillTestAdd':
      case 'skillTestLeave':
      case 'skillTestBeside':
      case 'skillLineEdit':
      case 'skillLineRemember':
      case 'skillLineNo':
      case 'skillLineUndo':
      case 'skillBack':
      case 'habitYes':
      case 'habitLater':
      case 'habitNever':
      case 'habitStop':
        return this.learning.handle(action);
      case 'newerSwitch':
      case 'newerKeep':
      case 'newerLater':
      case 'newerNever':
      case 'newerBack':
        return this.newer.handle(action);
      default:
        return this.lessons.handle(action);
    }
  }

  /* ------------------------------------------------------------- a turn */

  /** A message is about to go to the engine. `own`: OpenHub sends it itself. Returns it as it goes. */
  async sending(engine: EngineId, sessionId: string, input: PromptInput, how: { own: boolean; command: boolean; first: boolean }): Promise<PromptInput> {
    this.seen.clear();
    this.checks.turnStarted(how.own);
    this.done.sending(how.own);
    this.claims.sending();
    await this.stronger.sending(how.own);
    let out = input;
    if (!how.own) {
      this.circlesTold.clear();
      this.muted = false;
      this.large = undefined;
      this.setMix(undefined);
      this.weak.sending();
      this.lessons.sending();
      this.app.sending();
      this.skills.sending();
      const skill = await this.skills.attachment(input).catch(() => undefined);
      if (skill) out = { ...out, attachments: [...out.attachments, skill] };
      if (this.c.view().check) this.c.set({ check: undefined });
    }
    if (this.c.view().circle) this.c.set({ circle: undefined });
    if (!how.command && (how.first || !how.own)) {
      // The card once, a memory when a message calls for it.
      const memory = this.lessons.attachment(engine, sessionId, input).catch((err) => void this.c.log.warn(`Memory: ${errorMessage(err)}`));
      const own = (await Promise.all([how.first ? this.cards.attachment().catch(() => undefined) : undefined, memory])).flatMap((a) => a ?? []);
      if (own.length) out = { ...out, attachments: [...out.attachments, ...own] };
    }
    const usual = how.own ? undefined : await this.learning.sending(engine, sessionId, withoutMixLine(input.text), !how.command && !this.c.view().mix).catch((err) => void this.c.log.warn(`Learning: ${errorMessage(err)}`));
    if (usual) out = { ...out, effort: usual };
    const levels = this.c.view().mix ? mixLevels(this.c.open().info) : undefined;
    if (!how.own && !how.command && levels && !this.c.readOnly() && !this.c.goal() && input.text.trim()) {
      this.setMix({ engine, sessionId, phase: 'plan' });
      out = { ...out, text: `${withoutMixLine(out.text)}\n\n${MIX_PLAN_LINE}` };
    }
    if (this.mix && levels) out = { ...out, effort: levels[this.mix.phase] };
    return out;
  }

  private setMix(mix: { engine: EngineId; sessionId: string; phase: MixPhase } | undefined): void {
    if (!mix && !this.mix) return;
    this.mix = mix;
    this.c.set({ mixRun: mix });
  }

  /** An event of the open chat's engine, after the messages were updated. */
  onEvent(event: EngineEvent): void {
    if (event.type !== 'part.updated' || event.part.type !== 'tool') return;
    const part = event.part;
    if ((part.status !== 'completed' && part.status !== 'error') || this.seen.has(part.callId)) return;
    const chat = this.c.open();
    if (!chat.busy) return;
    this.seen.add(part.callId);
    const kind = stepKind(part.tool);
    if (kind === 'edit' && part.status === 'completed') {
      for (const f of editedFiles(part.input, stepTarget(part, 'edit').full)) this.touched(f, chat.folder);
    }
    if ((kind === 'edit' || kind === 'run') && !part.parentCallId) this.lookForCircles(chat);
  }

  /** A file of the project changed on disk; for engines whose edits come from MCP servers, and so have no edit steps. */
  fileChanged(file: string): void {
    const { engine, busy, folder } = this.c.open();
    if (busy && (engine === 'direct' || engine === 'vscode-lm')) this.touched(file, folder);
  }

  private touched(file: string, folder: string | undefined): void {
    const root = this.c.tools.cwd();
    if (!root) return;
    // A worktree's files are not open in this window: the editor cannot check them.
    const rel = path.relative(root, path.resolve(folder ?? root, file));
    if (!rel || rel.startsWith('..') || path.isAbsolute(rel) || /(^|[\\/])(node_modules|\.git|dist|build|out|target|\.openhub)[\\/]/.test(rel)) return;
    this.checks.edited(rel.split(path.sep).join('/'));
  }

  private lookForCircles(chat: OpenChat): void {
    if (this.muted || !this.on('circles') || !chat.sessionId) return;
    const { sessionId, engine } = chat;
    const start = turnStart(chat.messages, chat.steered);
    const circle = goingInCircles(chat.messages.slice(Math.max(0, start)), chat.folder);
    if (!circle) {
      if (this.c.view().circle) this.c.set({ circle: undefined });
      return;
    }
    if (this.circlesTold.has(circle.key)) return;
    this.circlesTold.add(circle.key);
    const offer = this.stronger.forCircle(circle);
    const show = (told: boolean) => this.c.set({ circle: { engine, sessionId, title: circle.title, detail: circle.detail, told, ...(offer ? { offer } : {}) } });
    show(false);
    this.c.log.info(`Going in circles: ${circle.title} (${circle.detail})`);
    void this.c
      .tell(noteText(`${circle.title}, asked the agent to step back`, `${circle.title}: ${circle.detail}\n\n${CIRCLES_ADVICE}`))
      .then((told) => told && this.c.view().circle && show(true))
      .catch((err) => this.c.log.warn(`Could not tell the agent: ${errorMessage(err)}`));
  }

  /** The open chat's reply ended. `changes` resolves once what it changed is known. */
  async turnEnded(engine: EngineId, sessionId: string, how: { stopped: boolean; error: string | undefined }, changes: Promise<void>): Promise<void> {
    // The agent gave up on it: the stronger model can still try.
    const { circle } = this.c.view();
    if (circle && (!circle.offer || how.stopped || how.error)) this.c.set({ circle: undefined });
    this.stronger.turnEnded();
    const mix = this.mix;
    // Only this turn's: the user's next message may have begun a plan of its own meanwhile.
    const over = () => this.mix === mix && this.setMix(undefined);
    if (how.stopped || how.error || this.c.goal()) {
      if (!how.error) {
        const { messages, steered } = this.c.open();
        void this.lessons.turnEnded(engine, sessionId, messages, turnStart(messages, steered), { stopped: true }).catch((err) => this.c.log.warn(`Memory: ${errorMessage(err)}`));
      }
      this.checks.stop();
      this.done.reset();
      this.large = undefined;
      over();
      this.stronger.settle();
      return;
    }
    await changes.catch(() => undefined);
    const here = () => {
      const o = this.c.open();
      return !this.disposed && o.engine === engine && o.sessionId === sessionId && !o.busy;
    };
    if (!here()) return void over();
    const { messages, steered } = this.c.open();
    const start = turnStart(messages, steered);
    const startId = messages[start]?.id;
    const changed = this.c.turns().find((t) => t.turnId === startId);
    this.noteLarge(engine, sessionId, startId, changed);
    // Without a snapshot in time the turn's files are not known: its edit steps say them.
    this.done.turnEnded(engine, sessionId, changed?.untracked ? editedIn(messages.slice(start + 1)) : (changed?.files.map((f) => f.path) ?? []));
    // A rule to remember goes before a skill to install: one offer a day.
    // What a user's own skill lacks belongs into the skill, not into every chat.
    const offers = this.learning
      .turnEnded(engine, sessionId, messages, start)
      .catch((err) => void this.c.log.warn(`Learning: ${errorMessage(err)}`))
      .then((took) => void (took && startId && this.lessons.passOver(startId)))
      .then(() => this.lessons.turnEnded(engine, sessionId, messages, start, { stopped: false, changes: changed && (changed.untracked ? 'unknown' : changed.files.length ? 'files' : undefined), more: mix?.phase === 'build' && !!changed?.files.length }))
      .catch((err) => this.c.log.warn(`Memory: ${errorMessage(err)}`))
      .then(() => (this.c.view().lessons.offer || this.c.view().learn.skill || this.disposed ? undefined : this.skills.turnEnded(engine, sessionId, messages, start)))
      .catch((err) => this.c.log.warn(`Skill suggestions: ${errorMessage(err)}`));
    await this.weak.turnEnded(engine, sessionId, startId, !!changed?.files.length);

    if (mix && mix.phase !== 'check') {
      const replies = messages.slice(start + 1).filter((m) => m.role === 'assistant' && !m.id.startsWith('local_'));
      const answer = splitTurn(replies).answer.map((p) => (p.type === 'text' ? p.text : '')).join('\n') || replies.map(textOf).join('\n');
      const next = mix.phase === 'plan' ? (planIsReady(answer) ? { phase: 'build' as const, ...MIX_BUILD } : undefined) : changed?.files.length ? { phase: 'check' as const, ...MIX_CHECK } : undefined;
      this.setMix(next && { engine, sessionId, phase: next.phase });
      if (next && (await this.c.followUp(noteText(next.title, next.body)))) return;
    }
    if (!here()) return;
    this.setMix(undefined);
    if (await this.checks.turnEnded()) return;
    void offers
      .then(() => {
        const { lessons, skills, learn } = this.c.view();
        if (lessons.offer || skills.offer || learn.skill || !here()) return undefined;
        this.learning.offerHabit(engine, sessionId);
        return this.c.view().learn.habit || this.c.view().claim ? undefined : this.done.offer();
      })
      .catch((err) => this.c.log.warn(`Checks after a change: ${errorMessage(err)}`));
    const outcome = await this.done.check();
    if (outcome === 'sent') return;
    this.stronger.settle();
    if (outcome !== 'over') return;
    // The project's own checks say more than the steps do.
    if (here() && (!this.c.view().work.view || this.c.view().work.view?.status === 'offer')) await this.claims.turnEnded(engine, sessionId).catch((err) => this.c.log.warn(`Claims: ${errorMessage(err)}`));
    const large = this.large;
    this.large = undefined;
    if (!large || !here() || !this.on('reviewer') || this.c.overBudget()) return;
    await this.c.review(large.turnId, large.through, await this.lowCost(engine, this.c.open().model));
  }

  /** Remember a change that is large enough to review, and count OpenHub's own follow-ups as part of it. */
  private noteLarge(engine: EngineId, sessionId: string, turnId: string | undefined, changed: TurnChanges | undefined): void {
    if (!turnId || !changed?.files.length) return;
    if (this.large && this.large.engine === engine && this.large.sessionId === sessionId) {
      this.large.through.push(turnId);
      return;
    }
    const lines = changed.files.reduce((n, f) => n + f.added + f.removed, 0);
    if (changed.files.length >= REVIEW_FILES || lines >= REVIEW_LINES) this.large = { engine, sessionId, turnId, through: [] };
  }
}

/** The files the edit steps of these messages changed. */
function editedIn(messages: readonly ChatMessage[]): string[] {
  return messages.flatMap((m) => m.parts.flatMap((p) => (p.type === 'tool' && p.status === 'completed' && stepKind(p.tool) === 'edit' ? editedFiles(p.input, stepTarget(p, 'edit').full) : [])));
}
