import { INSTALL_COMMANDS } from '../shared/setup';
import { KEEP_ON_KEY, keptOpencodeProviders } from '../shared/promptCache';
import { Advice } from './advice';
import { Elsewhere } from './elsewhere';
import { editSides } from '../shared/editPreview';
import { NOTHING_ELSEWHERE } from '../shared/elsewhere';
import { LocalModels } from './localModels';
import { NO_LOCAL_MODELS } from '../shared/localModels';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { AttachedFiles, attachedFolder, safeFileName } from '../core/attachedFiles';
import { attachmentOf, previewOf, previewOfContent, tableOf } from '../core/attachFile';
import { writeXlsx } from '../core/xlsx';
import { cellRows, toCsv } from '../shared/csv';
import { fileNameOf } from '../shared/fileTypes';
import { isImageMime } from '../core/attachments';
import { droppedName, droppedPath, wslMountRoot } from '../core/dropPaths';
import type { DropHost } from '../core/dropPaths';
import { CatalogCache } from '../core/catalogCache';
import { StartCopies } from '../core/startCopies';
import { cleanSnapshots } from '../core/snapshotCleanup';
import { Snapshots } from '../core/snapshots';
import { retryDelay } from '../shared/modelList';
import type { Disposable } from '../core/emitter';
import { watchFile } from '../core/watchFile';
import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { withReleaseDates } from '../core/modelDates';
import { withFirstSeen } from '../core/modelsSeen';
import { commandOf } from '../shared/commandGuard';
import { newestFirst, newestModel } from '../shared/modelOrder';
import { newId } from '../core/ids';
import { sessionDigest } from '../core/sessionDigest';
import { SessionNamer } from '../core/sessionNamer';
import { NextTasks } from './nextTask';
import { MoreContext } from './moreContext';
import { Workflow } from './workflow';
import { Dictation } from './dictation';
import { AgentSetup } from './agentSetup';
import type { AgentSystem } from './agentSetup';
import { AgentAids } from './agentAids';
import type { CodeIntel } from './agentTools';
import type { ProblemSource } from './editorChecks';
import { ReplyTools } from './replyTools';
import { protectedBy } from '../shared/protectedFiles';
import type { VoiceBridge } from './dictation';
import type { DebugSnapshot } from '../core/debugContext';
import { handoffMessage, lastTurn, messageText as followUpText } from '../shared/followUp';
import { cleanMessageText } from '../shared/sessionTitle';
import { BUILTIN_COMMANDS, helpMarkdown, isBuiltin, mergeCommands, parseSlash } from '../core/slashCommands';
import { MENU_USE_KEY, countUse, menuUse } from '../shared/menuUse';
import { SEEN_FEATURES_KEY, isNewFeature, unseenFeatures } from '../shared/newFeatures';
import { GitAttribution } from './gitAttribution';
import { movesSetting } from '../shared/avatarMoves';
import { PROJECT_OUTFIT_KEY, outfitFor, outfitName } from '../shared/outfits';
import type { OutfitName } from '../shared/outfits';
import type { MovesSetting } from '../shared/avatarMoves';
import type { KeyValueStore, UsageLedger } from '../core/usageLedger';
import { PROVIDER_PRESETS, presetById, resolveProvider, secretKeyFor } from '../engines/direct/presets';
import type { ProviderConfig } from '../engines/direct/presets';
import { deviceCode } from '../engines/opencode/mappingV2';
import { TurnTimer, doctorTimingLine, stagesLine, timingLine } from '../core/turnTiming';
import { REPLY_TIMINGS_KEEP } from '../shared/replyTiming';
import type { TurnTiming } from '../core/turnTiming';
import { buildIssueUrl, diagnosticsMarkdown, feedbackKind, osLabel } from '../shared/feedback';
import type { SettingInfos } from '../shared/appSettings';
import { effortKey, effortLabel, isCostlyEffort, matchEffort, resolveEffort, savedEffort } from '../shared/effort';
import type { SavedEfforts } from '../shared/effort';
import type { EnvironmentInfo, FeedbackKind } from '../shared/feedback';
import type { AgentsView, AvatarStyle, FileLinkMode, HostToWebview, UploadedFile, ViewState, WebviewToHost } from '../shared/protocol';
import { FILE_LINK_MODES } from '../shared/protocol';
import { MAX_UPLOAD_BYTES, fileSize, fileTypeOf } from '../shared/fileTypes';
import type { FilePreview } from '../shared/fileTypes';
import { shortModelName } from '../shared/modelSource';
import { onlyChanged, slimPatch } from '../shared/patch';
import { CONTINUE_TEXT, endsWithQuestion, finalAnswer, keepsPartialTurn, notHeld, withMarks } from '../shared/sessionStates';
import { SessionMarks } from './sessionMarks';
import { previewPrompt, splitPreviewPrompt } from '../shared/htmlPreview';
import { withVisualInstructions } from '../shared/visuals';
import { backToBox, designPrompt } from '../shared/design';
import type { DesignView } from '../shared/design';
import { Designs } from './designs';
import { providerBrand } from '../shared/providerColors';
import { withNote, withoutNote } from '../shared/htmlPreview';
import { BackgroundTasks } from './backgroundTasks';
import { sniffImage, toolImages } from '../core/toolImages';
import { applyMessageEvent, messageText } from '../shared/reducer';
import { ATTENTION_EVENTS, AttentionTracker, DEFAULT_NOTIFY, atLeast, counted, notifyLevel, quickCommand } from '../shared/attention';
import type { AttentionAlert, AttentionItem, AttentionSignal, NotifySettings, UnseenRecord } from '../shared/attention';
import { isServerCommand } from '../shared/background';
import { agentTurnWith, agentsAtWork, agentsRunning } from '../shared/subagents';
import { NO_BACKGROUND } from '../shared/turnStatus';
import type { BackgroundState } from '../shared/turnStatus';
import { runShell } from '../core/shell';
import type { ShellHandle } from '../core/shell';
import { KeepAwake, awakePlatform, onBattery } from '../core/keepAwake';
import type { AwakePlatform } from '../core/keepAwake';
import { PREVIEW_LINES, cleanOutput, previewLines, roughTokens, shellCommand, shellSummary, unescapeBang } from '../shared/shell';
import type { ShellRun } from '../shared/shell';
import type { TerminalRun } from '../shared/context';
import { asideRequest, asideWithTranscript } from '../shared/aside';
import { awakeHours, awakeLabel, awakeMode, awakeWanted } from '../shared/keepAwake';
import type { AwakeMode, AwakeState } from '../shared/keepAwake';
import { MAX_AHEAD, MINUTE, parseWhen, untilLabel, whenLabel } from '../shared/sendLater';
import { ENGINE_LABELS } from '../shared/types';
import { approvalMessage, looksLikePlan, planText, quoteLines, revisionMessage } from '../shared/plan';
import type { PlanDoc } from '../shared/plan';
import type { FormReply } from '../shared/elicitation';
import { splitTurn } from '../shared/turns';
import { approvalMode } from '../shared/types';
import { DEFAULT_WEATHER, ENGINE_WEATHER_KEYS, isWeather } from '../shared/startScene';
import type { WeatherSetting } from '../shared/startScene';
import { clipOutput } from '../shared/steps';
import { filesChangedFrom, messageActions, promptText } from '../shared/rewind';
import { NO_CHANGES } from '../shared/changes';
import { ChangeTracker } from './changeTracker';
import { CompareRunner } from './compareRunner';
import { WorktreeSessions } from './worktreeSessions';
import { WorkspaceChangesReader } from './workspaceChanges';
import { NO_WORKTREES } from '../shared/worktree';
import { NO_COMPARE } from '../shared/compare';
import type { CompareRun } from '../shared/compare';
import { Vault } from '../core/vault';
import type { ToolAnswer, VaultCaller, VaultTool } from '../core/vaultBridge';
import { isAgentTool } from '../shared/agentTools';
import type { AgentTool } from '../shared/agentTools';
import { SecretGate, VaultBroker } from './secrets';
import { SecretKeeper } from './secretKeeper';
import { McpDesk } from './mcpDesk';
import { NoticeMemory } from './noticeMemory';
import { YourName } from './yourName';
import type { OutputCheck } from '../core/outputCheck';
import type { PictureCheck } from '../core/pictureCheck';
import { DRAFT_MASK } from '../shared/secretScan';
import { checkText, hashValues, maskChecked } from '../shared/secretCheck';
import type { CheckOptions, HashedValues } from '../shared/secretCheck';
import { KnownSecrets } from '../core/knownSecrets';

import { NAME_RE } from '../shared/secretScan';
import type { SecretDecision, SecretsView, VaultAsk } from '../shared/vault';
import { NO_SECRETS, VAULT_SERVER, VAULT_TOOLS } from '../shared/vault';
import type { DiffSide } from './changeTracker';
import { Safety } from '../core/safety';
import { CarefulKeeper } from './carefulKeeper';
import { GuardKeeper } from './guardKeeper';
import { GUARD_DEFAULT } from '../shared/guard';
import type { AgentInfo, ApprovalMode, Attachment, AuthMethod, AuthStatus, ChatMessage, EngineEvent, EngineId, ModelInfo, ModelRef, PermissionReply, PermissionRequest, PromptInput, ProviderInfo, QuestionRequest, ScheduledMessage, SessionInfo, SlashCommand } from '../shared/types';

export interface PickItem<T> {
  label: string;
  description?: string;
  detail?: string;
  value: T;
}

/** UI and workspace services the controller needs. VS Code in production, fakes in tests. */
export interface ControllerHost {
  log: Logger;
  post(message: HostToWebview): void;
  /** Per-workspace persistence (active engine, session, model). */
  state: KeyValueStore;
  /** A folder for the extension's own files (the saved model lists). */
  storageDir: string | undefined;
  /** The check of what agents read, and the picture reader; absent in a host without them. */
  outputs?: OutputCheck;
  pictures?: PictureCheck;
  secrets: { get(key: string): Promise<string | undefined>; set(key: string, value: string): Promise<void>; delete(key: string): Promise<void> };
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  workspaceTrusted(): boolean;
  cwd(): string | undefined;
  info(message: string): void;
  error(message: string): void;
  pick<T>(items: PickItem<T>[], options: { title: string; placeholder?: string }): Promise<T | undefined>;
  input(options: { title: string; prompt?: string; value?: string; password?: boolean; placeholder?: string }): Promise<string | undefined>;
  confirm(message: string, action: string): Promise<boolean>;
  /** VS Code's own dialog for choosing files. */
  pickFiles(): Promise<string[]>;
  findFiles(query: string, limit: number): Promise<{ path: string; relative: string }[]>;
  /** Open a file of a reply's link or a chip. `how`: where (default: the editor in front, as a preview tab). A `:line` or `#L12` after the path goes to that line. */
  openFile(file: string, how?: FileLinkMode): Promise<void>;
  /**
   * Open another project folder in this window. `then` is a session to open once the chat has
   * started there; the host keeps it until `takePendingSession` is called in that folder.
   */
  openFolder(directory: string, then?: { engine: EngineId; sessionId: string }): Promise<void>;
  /** The session `openFolder` asked for, if this folder was opened for one. Returned once. */
  takePendingSession(): { engine: EngineId; sessionId: string } | undefined;
  openExternal(url: string): Promise<void>;
  /** Open a sign-in page whose answer comes back to a port of the computer the extension runs on: from a remote window that port is forwarded first. */
  openSignIn(url: string): Promise<void>;
  copy(text: string): Promise<void>;
  /** What the clipboard holds now (to clear a copied secret only if it is still there). */
  readClipboard(): Promise<string>;
  /** Storage shared by every window (saved secrets' names and sites); the workspace's `state` when absent. */
  globalState?: KeyValueStore;
  /** `user.name` of git in this folder; absent in a host without git. */
  gitUser?(): Promise<string | undefined>;
  /** Which values of `globalState` VS Code's Settings Sync takes to the user's other computers; none by default. */
  syncKeys(keys: string[]): void;
  insertIntoEditor(text: string): Promise<void>;
  saveText(defaultName: string, content: string): Promise<void>;
  /** Save a picture or another file that is not text (Excel) where the user says. */
  saveImage(defaultName: string, content: Uint8Array): Promise<void>;
  /** Show a text in a new, unsaved editor tab. */
  openText(content: string): Promise<void>;
  /** Open the Settings editor filtered by `query`; `workspace`: on the Workspace tab, to set it for this workspace only. */
  openSettings(query: string, scope?: 'workspace'): Promise<void>;
  /** Every setting of OpenHub as `package.json` has it, without `opencodeHub.`. */
  settings(): SettingInfos;
  /** The user's own folder for the memory's second copy (`~/.openhub/memory`); undefined: none is kept. */
  memoryDir?: string;
  /** VS Code's own page for trusting this workspace, for signing in to GitHub Copilot, or for choosing the folder to open. */
  openPage(page: 'trust' | 'copilot' | 'folder'): Promise<void>;
  /** Show VS Code's Source Control view. */
  openSourceControl(): Promise<void>;
  /** A setting of VS Code or another extension (`git.addAICoAuthor`), read only. */
  editorSetting(key: string): unknown;
  /** Where an `opencodeHub.*` setting's value comes from: this workspace (or folder) or the user's settings. */
  settingScope(key: string): 'workspace' | 'global';
  runInTerminal(name: string, command: string): void;
  /** The shell VS Code's terminal uses by default, for `!` commands; undefined for the platform's own. */
  shellPath(): string | undefined;
  /** Show (or with undefined, hide) the status bar item that says the computer is kept awake. */
  awakeStatus(text: string | undefined, tooltip?: string): void;
  /** Which system's tool keeps the computer awake; undefined where none can (the tests). Defaults to this machine's. */
  awakePlatform?(): AwakePlatform | undefined;
  focusView(): Promise<void>;
  /** Dock the chat in the left side bar, the right (secondary) side bar, or open it as an editor tab. */
  moveView(to: 'left' | 'right' | 'editor'): Promise<void>;
  /** Versions and platform, for `/doctor` and the diagnostics a feedback report can include. */
  environment(): EnvironmentInfo;
  /** The editor's file, or its selected lines when there is a selection, as an attachment. */
  activeFileAttachment(): Attachment | undefined;
  /** `owner/repo` on GitHub where feedback is filed, from the extension's package.json. */
  repository(): string | undefined;
  /** Whether the chat can be seen (side bar or editor tab) and the VS Code window has the focus. */
  presence(): { visible: boolean; focused: boolean };
  /**
   * Sessions that need the user: the badges, the editor tab's title and the status bar follow them.
   * `waiting`: sessions whose turn is open only for background work. They are never counted or
   * told; the editor tab's title says "· waiting" while nothing needs the user.
   */
  showAttention(items: AttentionItem[], waiting: AttentionItem[]): void;
  /** Tell the user outside the chat: a VS Code notification, or a desktop one while VS Code is in the background. */
  alert(alert: AttentionAlert): void;
  /** Review changes: open two sides as a diff editor (the left one read-only). */
  openDiff(left: DiffSide, right: DiffSide, title: string): Promise<void>;
  /** Remove a file the agent created, to the system's bin where there is one. */
  deleteFile(absolute: string): Promise<void>;
  /** The status bar item and the diff editor's Keep / Undo buttons while a review is open; undefined ends it. */
  reviewStatus(text: string | undefined): void;
  /** The last command of the active terminal with its output (VS Code's shell integration), or why there is none. */
  terminalOutput(): { run?: TerminalRun; problem?: string };
  /** What is selected in the active terminal, or why there is nothing. */
  terminalSelection(): Promise<{ text?: string; terminal?: string; problem?: string }>;
  /** VS Code's GitHub sign-in, as a token; `create` lets VS Code ask the user to sign in. Undefined when there is none. */
  githubToken(create: boolean): Promise<string | undefined>;
  /** Open a folder (a worktree) in a new VS Code window. */
  openWindow(directory: string): Promise<void>;
  /** Several diffs in one editor (VS Code's multi-file diff), each left side read-only. */
  openChanges(title: string, files: { left: DiffSide; right: DiffSide; label: string }[]): Promise<void>;
  /** Open, or update when it is open, the editor tab that shows a comparison side by side. */
  showCompare(run: CompareRun, reveal: boolean): void;
  /** The same for the editor tab of a turn's agents. */
  showAgents(view: AgentsView, reveal?: boolean): boolean;
  /** Bring the design canvas up to date; `reveal` opens it or brings it forward. Returns whether it is open. */
  showDesigns(view: DesignView, reveal?: 'open' | 'focus'): boolean;
  /** An explicit git and gh for the tests (`null`: act as if gh is not installed). */
  gitPaths?(): { git?: string; gh?: string | null };
  /** Open (or bring forward) the editor tab that shows the open session's plan ("plan.md · <session>"). */
  openPlan(title: string): Promise<void>;
  /** What the paused debugger shows (stack, variables, exception, source), or why there is nothing to read. */
  debugSnapshot(): Promise<{ snapshot?: DebugSnapshot; problem?: string }>;
  /** A budget warning while the chat is out of sight: a VS Code notification with "Open usage". */
  budgetAlert(text: string): void;
  /** The clean environment, protected files and the command guard, shared with the engines (`src/core/safety.ts`). */
  safety?: Safety;
  /** The OpenHub Voice add-on, through its commands (see `src/ui/dictation.ts`). */
  voice: VoiceBridge;
  /** The editor's language servers, for the agent's own tools and the checks after edits; absent where there are none (see `src/ui/codeIntel.ts`). */
  codeIntel?: CodeIntel & ProblemSource;
  /** The machine agent setup installs on (home, archive download, file manager); absent where it cannot run (see `src/ui/agentSetup.ts`). */
  agentSystem?: AgentSystem;
}

/** Where the scheduled messages of a workspace are kept (VS Code's own storage, on this machine). */
const SCHEDULE_KEY = 'sendLater';
/** Engines for which "Stop and send" goes ahead without asking (the user ticked "Don't ask again"). */
const STEER_NO_ASK_KEY = 'steer.stopWithoutAsking';
/** Unsent drafts of the message box, by `engine:session`, so a reload or restart does not lose them. */
const DRAFTS_KEY = 'drafts';
const MAX_DRAFTS = 30;
const MAX_DRAFT_CHARS = 20_000;
interface Draft {
  text: string;
  at: number;
  /** A secret was taken out when it was kept. */
  masked?: boolean;
}
const SPELL_WORDS_KEY = 'spell.words';
/** The user's own words as kept: plain words, each once, the newest of a sane number. */
const spellWords = (v: unknown): string[] => [...new Set((Array.isArray(v) ? v : []).filter((w): w is string => typeof w === 'string' && /^[\p{L}'’]{2,40}$/u.test(w)).map((w) => w.toLowerCase()))].slice(-2000);
/** Ids of the user's messages that were steering messages, per conversation, so the label stays. */
/** Hashes of values the user said are not secrets. */
const NOT_SECRET_KEY = 'secrets.notSecret';
const STEERED_KEY = 'steer.steered';
/** How many steering messages are remembered per conversation. */
const STEERED_KEEP = 100;
const MAX_SCHEDULED = 50;
const MAX_SCHEDULED_INLINE = 1024 * 1024;

/** A diagram as a PNG: the chat caps its pixels, and flat colours pack well. */
const MAX_PICTURE_BYTES = 60 * 1024 * 1024;
const MAX_BOOKMARKS = 200;
const MAX_BOOKMARKED_SESSIONS = 300;
const EMPTY_CAPS = { agents: false, fork: false, forkAt: false, rewind: false, checkpointed: false, share: false, undo: false, compact: false, images: false, mcpToggle: false, permissions: false, providerAuth: false, remoteSessions: false, steer: false };

/**
 * Glue between engines, the usage ledger and the chat view. Owns the view state, reduces
 * engine events into it and executes everything the webview or a VS Code command asks for.
 */
export class ChatController {
  private state: ViewState;
  private subscriptions: Disposable[] = [];
  private timers = new Map<string, ReturnType<typeof setTimeout>>();
  private nonce = 0;
  private activation = 0;
  private webviewReady = false;
  /** What the engine reported outside a message during the running turn. */
  private turnError: string | undefined;
  /** The user pressed stop during the running turn. */
  private stopRequested = false;
  /** Engine whose sign-in was started in a terminal and is being waited for. */
  private signInPending: EngineId | undefined;
  /** The browser sign-in of an opencode provider that is being waited for. */
  private providerSignIn: { engine: Engine; provider: string; attempt: string; abort: AbortController } | undefined;
  private signInTimer: ReturnType<typeof setTimeout> | undefined;
  /** Watches the CLI's credentials file while a sign-in is waited for. */
  private signInWatch: Disposable | undefined;
  /** The last pre-filled issue link, so it can be opened where another GitHub account is signed in. */
  private lastFeedbackUrl: string | undefined;
  /** Who each account engine was signed in as when last checked, to notice a change. */
  private authIdentities = new Map<EngineId, string>();
  private lastAuthCheck = 0;
  /** How long after a sign-in the models are listed a second time (the tests shorten it). */
  relistAgainMs = 20_000;
  /** How long an engine's model list may go unchecked before the chat coming into view, or a finished reply, asks again. */
  catalogMaxAgeMs = 10 * 60_000;
  /** Opening the model picker asks again, at most this often. */
  modelCheckIntervalMs = 15_000;
  private lastModelCheck = Date.now();
  /** Engine whose providers `state.providers` holds, to tell a new connection from an engine switch. */
  private catalogEngine: EngineId | undefined;
  /** The last model list of each engine, shown at once while the fresh one is fetched. */
  private readonly catalog: CatalogCache;
  /** The last chat and session list of each engine, shown while the engine starts (see `startCopies.ts`). */
  private readonly copies: StartCopies;
  private readonly attachedFiles: AttachedFiles | undefined;
  /** The start that is running (`activate`): until it is done a message waits in the queue. */
  private starting: Promise<void> | undefined;
  /** How often the model list has been asked for again since it last failed to arrive, or came back empty. */
  private catalogRetries = { failed: 0, empty: 0 };
  /** Scales the waits between those tries (the tests shorten them). */
  catalogRetryScale = 1;
  /** Renderer the webview's companion is using, once it has mounted. */
  avatarRenderer: 'webgl' | '2d' | undefined;
  /** Which sessions need the user, of every engine (see `src/shared/attention.ts`). */
  readonly attention = new AttentionTracker();
  private pendingAlerts: AttentionSignal[] = [];
  /** How long a finished session must be on screen to count as seen (the tests shorten it). */
  seenAfterMs = 1500;
  /** Notifications that come this close together are told as one (the tests shorten it). */
  alertGroupMs = 1200;
  /** Names a new session once, after a reply (see `SessionNamer`; the tests shorten its waits). */
  readonly namer: SessionNamer;
  /** "Suggested next" after a turn (see `nextTask.ts`; the tests shorten its waits). */
  readonly tasks: BackgroundTasks;
  readonly nextTasks: NextTasks;
  /** The + menu's terminal, GitHub and PDF items (see `moreContext.ts`). */
  readonly moreContext: MoreContext;
  /** Monthly spend and budget, debugger and test context, goal mode (see `workflow.ts`). */
  readonly workflow: Workflow;
  /** Dictation through the OpenHub Voice add-on (see `dictation.ts`). */
  readonly dictation: Dictation;
  /** No AI co-author on commits and pull requests (see `src/ui/gitAttribution.ts`). */
  readonly git: GitAttribution;
  /** Optional agent setup: skills and MCP servers from the pinned catalog (see `agentSetup.ts`). */
  readonly agentSetup: AgentSetup;
  /** How far to go, prompt size, second opinions, the backup model (see `replyTools.ts`). */
  readonly tools: ReplyTools;
  /** Editor checks, reviewer, circles, weakened checks, lessons, OpenHub's own tools, project card, effort mix (see `agentAids.ts`). */
  readonly aids: AgentAids;
  /** Star, hold, done, "asked you a question" and turns a reload cut off (see `sessionMarks.ts`). */
  readonly marks: SessionMarks;
  /** Saved secrets: names and sites in the global state, values in Secret Storage (see `src/core/vault.ts`). */
  readonly vault: Vault;
  /** The check every model-bound text goes through (see `src/ui/secrets.ts`). */
  readonly gate: SecretGate;
  /** What was closed with ×, and the day's one offer. */
  private readonly noticeMemory: NoticeMemory;
  /** What the start screen calls the user. */
  private readonly yourName: YourName;
  private readonly mcpDesk: McpDesk;
  /** Attached files and pictures, "mask from now on", and the question when the check cannot run (see `src/ui/secretKeeper.ts`). */
  readonly keeper: SecretKeeper;
  private readonly known = new KnownSecrets();
  private knownNow: HashedValues | undefined;
  private knownAt = 0;
  private allowedValues: HashedValues = { salt: '', hashes: [] };
  /** Runs agents' `openhub_request` calls (see `src/ui/secrets.ts`). */
  readonly vaultBroker: VaultBroker;
  private readonly engines: Map<EngineId, Engine>;
  /** Approval cards of saved-secret requests that wait for the user. */
  private vaultWaits = new Map<string, { ask: VaultAsk; before?: string; body?: string; done: (a: 'once' | 'deny') => void }>();
  /** Secrets saved with "This session" from a message whose session did not exist yet. */
  private pendingBind: string[] = [];

  constructor(rawEngines: Map<EngineId, Engine>, private readonly ledger: UsageLedger, private readonly host: ControllerHost) {
    this.noticeMemory = new NoticeMemory(host.globalState ?? host.state);
    this.yourName = new YourName(
      host.globalState ?? host.state,
      () => [...[...this.engines.values()].map((e) => async () => e.accountPerson?.()), async () => host.gitUser?.()],
      () => this.set({ yourName: this.yourName.view() }),
    );
    this.vault = new Vault(host.secrets, host.globalState ?? host.state, newId('win'));
    const allowed = (host.globalState ?? host.state).get<HashedValues>(NOT_SECRET_KEY);
    if (allowed && typeof allowed.salt === 'string' && Array.isArray(allowed.hashes)) this.allowedValues = allowed;
    this.gate = new SecretGate({ log: host.log, secrets: host.secrets, vault: this.vault, options: () => this.secretOptions(), allow: (v) => this.allowValue(v), isLocal: (e, m) => this.isLocalModel(e, m), ...(host.outputs ? { placeholder: (m) => host.outputs!.nameOf(m) } : {}) });
    this.keeper = new SecretKeeper({
      log: host.log,
      state: host.state,
      global: host.globalState ?? host.state,
      config: (key, fallback) => host.config(key, fallback),
      outputs: host.outputs,
      pictures: host.pictures,
      options: () => this.secretOptions(),
      engine: () => this.state.engine,
      sessionId: () => this.state.sessionId,
      local: () => this.isLocalModel(this.state.engine, this.state.model),
      attachments: () => this.state.attachments,
      setAttachments: (attachments) => this.set({ attachments }),
      // A message that waits may still need the same file.
      forget: (file) => void (!this.state.scheduled.some((m) => m.attachments.some((x) => x.path === file)) && this.attachedFiles?.drop(file)),
      refresh: () => this.state && this.set({ secrets: this.secretsView() }),
    });
    // Every engine is used through the gate: no text reaches a model without the last check.
    this.engines = new Map([...rawEngines].map(([id, e]) => [id, this.gate.guard(e)]));
    const engines = this.engines;
    this.vaultBroker = new VaultBroker({
      log: host.log,
      vault: this.vault,
      sessionOf: (caller) => (caller.sessionId ? `${caller.engine}:${caller.sessionId}` : caller.engine === this.state.engine && this.state.sessionId ? `${this.state.engine}:${this.state.sessionId}` : undefined),
      ask: (ask, detail, signal) => this.askVault(ask, detail, signal),
      used: (name) => void this.vault.touch(name).catch(() => undefined),
    });
    this.awake = new KeepAwake(host.log, host.awakePlatform ? host.awakePlatform() : awakePlatform());
    toolImages.configure(host.storageDir);
    this.attachedFiles = host.storageDir ? new AttachedFiles(attachedFolder(host.storageDir)) : undefined;
    void this.attachedFiles?.prune();
    this.catalog = new CatalogCache(host.storageDir ? path.join(host.storageDir, 'catalog') : undefined, host.log);
    this.copies = new StartCopies(host.storageDir ? path.join(host.storageDir, 'last-chat') : undefined, (text) => this.gate.forDisk(text), () => this.vault.values(), host.log);
    this.tasks = new BackgroundTasks({
      log: host.log,
      state: host.state,
      view: () => this.state,
      set: (patch) => this.set(patch),
      engine: (id) => engines.get(id),
      minutes: () => this.backgroundAfter(),
      forDisk: (text) => this.gate.forDisk(text),
      confirm: (m, a) => host.confirm(m, a),
      notify: (level, text) => this.notify(level, text),
    });
    this.nextTasks = new NextTasks({
      log: host.log,
      enabled: () => host.config<boolean>('suggestNext', false) === true,
      engine: (id) => engines.get(id),
      view: () => ({ engine: this.state.engine, sessionId: this.state.sessionId, activity: this.state.activity, messages: this.state.messages, model: this.state.model }),
      show: (suggestion) => this.set({ suggestion }),
      recordUsage: (id, sessionId, model, usage) => this.ledger.record({ engine: id, sessionId, messageId: `next_${newId('n')}`, model, usage, sessionTitle: id === this.state.engine ? this.state.sessions.find((s) => s.id === sessionId)?.title : undefined }),
    });
    this.moreContext = new MoreContext({
      host,
      attachments: () => this.state.attachments,
      add: (a) => this.addAttachment(a),
      notify: (level, text) => this.notify(level, text),
      insertText: (text) => this.host.post({ type: 'insertText', text }),
    });
    this.namer = new SessionNamer({
      log: host.log,
      enabled: () => host.config<boolean>('sessions.autoName', true) !== false,
      store: host.state,
      engine: (id) => engines.get(id),
      messages: async (id, sessionId) => (id === this.state.engine && sessionId === this.state.sessionId ? this.state.messages.filter((m) => !m.id.startsWith('local_')) : ((await engines.get(id)?.getMessages(sessionId)) ?? [])),
      title: (id, sessionId) => (id === this.state.engine ? this.state.sessions.find((s) => s.id === sessionId)?.title : undefined),
      titleModel: (id, chat) => this.aids.lowCost(id, chat),
      // One entry per session in the ledger, whatever the request used: it is asked for once.
      recordUsage: (id, sessionId, model, usage) => this.ledger.record({ engine: id, sessionId, messageId: `title_${sessionId}`, model, usage, sessionTitle: id === this.state.engine ? this.state.sessions.find((s) => s.id === sessionId)?.title : undefined }),
    });
    this.workflow = new Workflow({
      host,
      memory: this.noticeMemory,
      ledger,
      state: () => this.state,
      set: (patch) => this.set({ workflow: { ...this.state.workflow, ...patch } }),
      addAttachment: (a) => this.addAttachment(a),
      notify: (level, text) => this.notify(level, text),
      insertText: (text) => this.host.post({ type: 'insertText', text }),
      focusInput: () => this.host.post({ type: 'focusInput' }),
      send: (text) => this.trySend(text),
      abort: () => this.abort(),
      openUsage: () => this.showPanel('usage'),
      folderOf: (engine, sessionId) => (sessionId ? this.worktrees.dirOf(engine, sessionId) : undefined) ?? host.cwd(),
    });
    this.dictation = new Dictation({
      host,
      state: () => this.state,
      set: (dictation) => this.set({ dictation: { ...this.state.dictation, ...dictation } }),
      notify: (level, text) => this.notify(level, text),
      openSheet: () => this.openPanel('dictation'),
    });
    this.git = new GitAttribution({
      host,
      view: () => this.state.git,
      set: (git) => this.set({ git: { ...this.state.git, ...git } }),
      notify: (level, text) => this.notify(level, text),
    });
    this.agentSetup = new AgentSetup({
      host,
      state: () => this.state,
      set: (agentSetup) => this.set({ agentSetup: { ...this.state.agentSetup, ...agentSetup } }),
      openSheet: () => this.openPanel('agentSetup'),
      notify: (level, text) => this.notify(level, text),
      skillsChanged: () => {
        for (const e of this.engines.values()) void e.skillsChanged?.().catch((err) => host.log.warn(`Skills: ${errorMessage(err)}`));
      },
    });
    this.aids = this.makeAids(host);
    this.tools = this.makeReplyTools(host);
    this.mcpDesk = new McpDesk({
      engine: () => this.engine,
      refresh: () => this.refreshMcp(),
      openSignIn: (url) => host.openSignIn(url),
      copy: (text) => host.copy(text),
      notices: this.noticeMemory,
      notify: (level, text) => this.notify(level, text),
    });
    this.advice = new Advice({
      log: host.log,
      memory: this.noticeMemory,
      state: host.state,
      updateConfig: (k, v) => host.updateConfig(k, v),
      config: (k, f) => host.config(k, f),
      open: () => ({ engine: this.engine, model: this.currentModel(), auth: this.state.auth, messages: this.state.messages }),
      changed: () => this.onCachingConfigChanged(),
      view: () => this.state.advice,
      set: (patch) => this.set({ advice: { ...this.state.advice, ...patch } }),
      notify: (level, text) => this.notify(level, text),
    });
    this.elsewhere = new Elsewhere({
      log: host.log,
      state: host.state,
      open: () => ({ engine: this.engine, sessionId: this.state.sessionId, idle: this.state.activity === 'idle', visible: host.presence().visible }),
      waiting: (engine) => this.state.scheduled.filter((m) => m.engine === engine && m.sessionId && m.sendAt <= Date.now() && !m.held && !m.problem).map((m) => m.sessionId!),
      view: () => this.state.elsewhere,
      set: (patch) => this.set({ elsewhere: { ...this.state.elsewhere, ...patch } }),
      freed: () => void this.readOtherSide().finally(() => this.debounce('sendLater', 100, () => void this.deliverDue())),
      read: () => void this.readOtherSide(),
      title: (id) => this.state.sessions.find((s) => s.id === id)?.title,
      lastMessage: () => this.state.messages.at(-1)?.id,
      openCopy: (from, copy, text) => this.openCopy(from, copy, text),
      notify: (level, text) => this.notify(level, text),
    });
    this.localModels = new LocalModels({
      log: host.log,
      config: (k, f) => host.config(k, f),
      updateConfig: (k, v) => host.updateConfig(k, v),
      secret: (k) => host.secrets.get(k),
      env: () => host.agentSystem?.env ?? process.env,
      remote: () => host.environment().remote,
      view: () => this.state.localModels,
      set: (patch) => this.set({ localModels: { ...this.state.localModels, ...patch } }),
      openPanel: () => this.openPanel('localModels'),
      closePanel: () => this.openPanel('none'),
      openExternal: (url) => host.openExternal(url),
      useModel: async (model, added) => {
        if (this.state.engine !== 'direct') await this.setEngine('direct');
        else if (added) await this.restartEngine();
        else await this.refreshCatalog();
        await this.setModel(model);
      },
      notify: (level, text) => this.notify(level, text),
    });
    this.marks = new SessionMarks({
      log: host.log,
      state: host.state,
      changed: (sessionMarks) => {
        this.set({ sessionMarks });
        this.attentionChanged();
      },
    });
    const configured = host.config<EngineId>('defaultEngine', 'opencode');
    const saved = host.state.get<EngineId>('engine');
    const engine = saved && engines.has(saved) ? saved : engines.has(configured) ? configured : 'opencode';
    this.state = {
      engine,
      engines: [...engines.values()].map((e) => e.status()),
      capabilities: engines.get(engine)?.capabilities ?? EMPTY_CAPS,
      sessions: [],
      folder: host.cwd(),
      otherSessions: [],
      allSessions: undefined,
      peek: undefined,
      suggestion: undefined,
      sessionId: undefined,
      bookmarks: [],
      messages: [],
      activity: 'idle',
      activityDetail: undefined,
      background: NO_BACKGROUND,
      backgroundMarks: [],
      backgroundAfter: this.backgroundAfter(),
      agentsWaitingSince: undefined,
      providers: [],
      model: undefined,
      effort: undefined,
      agents: [],
      agent: undefined,
      commands: BUILTIN_COMMANDS,
      mcp: [],
      attachments: [],
      permissions: [],
      questions: [],
      scheduled: [],
      sessionUsage: undefined,
      usage: undefined,
      avatar: this.avatarSetting(),
      companionCue: undefined,
      zoom: clampZoom(host.config<number>('chat.zoom', 1)),
      htmlPreview: host.config<boolean>('chat.htmlPreview', true) !== false,
      liveVisuals: host.config<boolean>('chat.liveVisuals', true) !== false,
      providerColors: host.config<boolean>('chat.providerColors', true) !== false,
      livingStart: host.config<boolean>('chat.livingStart', true) !== false,
      yourName: this.yourName.view(),
      windowFocused: host.presence().focused,
      winterLook: host.config<boolean>('winterLook', true) !== false,
      weather: this.weatherSetting(),
      suggestNext: host.config<boolean>('suggestNext', false) === true,
      spellWords: spellWords((host.globalState ?? host.state).get(SPELL_WORDS_KEY)),
      activeFile: undefined,
      trusted: host.workspaceTrusted(),
      canRetry: false,
      recentModels: [],
      auth: undefined,
      approvals: approvalMode(host.config<string>('approvals', 'ask')),
      panel: { name: 'none', nonce: 0 },
      diagnostics: '',
      feedbackDraft: undefined,
      notice: undefined,
      loading: true,
      modelList: { state: 'loading' },
      attention: [],
      notify: readNotify(host),
      setup: {},
      keepAwake: this.awakeSetting(),
      steering: [],
      steered: [],
      steerNoAsk: (host.state.get<EngineId[]>(STEER_NO_ASK_KEY) ?? []).filter((e) => engines.has(e)),
      changes: NO_CHANGES,
      worktrees: NO_WORKTREES,
      compare: NO_COMPARE,
      plan: undefined,
      workflow: this.workflow.initial(),
      sessionMarks: this.marks.marks,
      fileLinks: fileLinkMode(host.config<string>('fileLinks.open', 'side')),
      changesCardOpen: host.config<boolean>('changes.cardStartsOpen', false) === true,
      replyTimings: [],
      secrets: NO_SECRETS,
      notices: this.noticeMemory.view(),
      guard: GUARD_DEFAULT,
      dictation: this.dictation.initial(),
      agentSetup: this.agentSetup.initial(),
      replyTools: this.tools.initial(),
      aids: this.aids.initial(),
      advice: this.advice.initial(),
      elsewhere: NOTHING_ELSEWHERE,
      localModels: NO_LOCAL_MODELS,
      modelLoading: undefined,
      newFeatures: unseenFeatures((host.globalState ?? host.state).get<string[]>(SEEN_FEATURES_KEY)),
      git: this.git.initial(),
      workspaceChanges: undefined,
      menuUse: menuUse((host.globalState ?? host.state).get(MENU_USE_KEY)),
    };
    this.state.secrets = this.secretsView();
    this.refreshKnown();
    this.gitModeStarted = this.gitHooksStarted();
    this.opencodeCacheKept = this.opencodeCacheWanted();
    let had = this.vault.size > 0;
    this.subscriptions.push(
      this.vault.onDidChange(() => {
        this.set({ secrets: this.secretsView() });
        // The first secret saved, or the last removed: engines that start their tools once start again.
        const has = this.vault.size > 0;
        if (has !== had) for (const e of this.engines.values()) void e.vaultChanged?.().catch((err) => host.log.warn(`Saved secrets: ${errorMessage(err)}`));
        had = has;
      }),
    );
    // "This session" secrets of an earlier window go now.
    void this.vault.sweep().then((gone) => gone.length && host.log.info(`Saved secrets: removed ${gone.length} kept for an earlier window's session.`), () => undefined);
    this.makeWorktreesAndCompare(host);
    this.makeGuard(host);
    for (const [id, e] of engines) this.subscriptions.push(e.onEvent((ev) => this.onEngineEvent(id, ev)));
    this.subscriptions.push(this.ledger.onDidChange(() => this.debounce('usage', 250, () => this.pushUsage())));
    this.subscriptions.push(this.ledger.onDidChange(() => this.workflow.usageChanged()));
    this.uncommitted = new WorkspaceChangesReader({
      log: host.log,
      cwd: () => host.cwd(),
      wanted: () => this.activation > 0 && !this.state.sessionId && this.state.messages.length === 0 && host.workspaceTrusted(),
      changed: (workspaceChanges) => {
        if (JSON.stringify(workspaceChanges) !== JSON.stringify(this.state.workspaceChanges)) this.set({ workspaceChanges });
      },
      git: host.gitPaths?.().git,
    });
    this.state.scheduled = this.loadScheduled();
    this.armScheduler();
    this.changeTracker = new ChangeTracker({
      log: host.log,
      storageDir: host.storageDir,
      cwd: () => host.cwd(),
      cwdFor: (engine, sessionId) => this.worktrees.dirOf(engine, sessionId),
      openDiff: (l, r, t) => host.openDiff(l, r, t),
      deleteFile: (f) => host.deleteFile(f),
      reviewStatus: (t) => host.reviewStatus(t),
      notify: (level, text) => this.notify(level, text),
      changed: (engine, sessionId, changes) => {
        if (engine === this.state.engine && sessionId === this.state.sessionId) this.set({ changes });
      },
      hidden: (file) => !!host.safety && !!protectedBy(file, host.safety.activePatterns(), host.safety.paths()),
      undone: (diff) => {
        this.aids.lessons.noteSign('undid');
        void this.aids.learning.undone(diff).catch((err) => host.log.warn(`Learning: ${errorMessage(err)}`));
      },
      edited: (engine, sessionId, agent, user) => void this.aids.learning.rewrote(agent, user, `${engine}:${sessionId}`).catch((err) => host.log.warn(`Learning: ${errorMessage(err)}`)),
      turnNumber: (turnId) => {
        const users = this.state.messages.filter((m) => m.role === 'user' && !m.id.startsWith('local_'));
        const i = users.findIndex((m) => m.id === turnId);
        return i >= 0 ? i + 1 : undefined;
      },
    });
  }

  /* ------------------------------------------------------------ the guard */

  /** The clean environment, protected files and the command guard (see `guardKeeper.ts`). */
  readonly guardKeeper!: GuardKeeper;
  /** Auto mode after outside content (see `carefulKeeper.ts`). */
  readonly careful!: CarefulKeeper;

  private makeGuard(host: ControllerHost): void {
    const safety = host.safety ?? new Safety({ log: host.log, config: (k, f) => host.config(k, f), state: host.state, cwd: () => host.cwd() });
    const careful = new CarefulKeeper({
      log: host.log,
      state: host.state,
      engines: this.engines,
      config: (k, f) => host.config(k, f),
      auto: () => this.state.approvals === 'auto' || approvalMode(host.config<string>('approvals', 'ask')) === 'auto',
      open: () => this.state,
      cwd: () => host.cwd(),
      rootOf: (engine, sessionId) => this.attention.rootOf(engine, sessionId),
      servers: (engine) => (engine === this.state.engine ? this.state.mcp.map((m) => m.name) : []),
      ask: (engine, request, signal) => this.askOwn(engine, request, signal),
    });
    (this as { careful: CarefulKeeper }).careful = careful;
    (this as { guardKeeper: GuardKeeper }).guardKeeper = new GuardKeeper({
      log: host.log,
      careful,
      holds: (engine) => !!host.outputs?.holds(engine),
      memory: this.noticeMemory,
      safety,
      engines: this.engines,
      config: (k, f) => host.config(k, f),
      updateConfig: (k, v) => host.updateConfig(k, v),
      input: (o) => host.input(o),
      openSettings: (q) => host.openSettings(q),
      current: () => ({ engine: this.state.engine, sessionId: this.state.sessionId, busy: this.state.activity !== 'idle' }),
      send: (text) => this.send(text),
      restart: async (engine) => (engine === this.state.engine ? this.restartEngine() : void (await this.engines.get(engine)?.restart())),
      notify: (level, text) => this.notify(level, text),
      publish: (guard) => this.set({ guard }),
    });
    this.state.guard = this.guardKeeper.view;
  }

  /** Settings of the guard changed (environment, protected files, command guard, Codex's sandbox). */
  onGuardConfigChanged(): void {
    this.guardKeeper.carefulChanged();
  }

  /**
   * `opencodeHub.git.*` or VS Code's `git.addAICoAuthor` changed. The opencode server read the AI
   * co-author setting when it started (its environment and config), so a change of it restarts
   * the server when it is the engine in use and no reply is running; the other engines read it
   * with every message.
   */
  /** The AI co-author setting the running engines were started with. */
  private gitModeStarted: string | undefined;
  onGitConfigChanged(): void {
    const before = this.gitModeStarted;
    this.git.refresh();
    // The pre-push hook reads this file when a push happens: running engines follow without a restart.
    this.host.safety?.syncPushCheck();
    this.gitModeStarted = this.gitHooksStarted();
    if (this.gitModeStarted !== before && this.engine.id === 'opencode' && this.engine.status().state === 'ready' && this.state.activity === 'idle') void this.restartEngine();
  }

  /**
   * What an engine started now would get: the attribution mode, and which of OpenHub's git hooks
   * (`Safety.gitHooksKind`). The opencode server keeps what it was started with, so a change restarts it.
   */
  private gitHooksStarted(): string {
    return `${this.git.mode()}:${this.host.safety?.gitHooksKind() ?? ''}`;
  }

  /* ---------------------------------------------- worktrees and comparisons */

  /** Sessions in git worktrees of their own (see `worktreeSessions.ts`). */
  readonly worktrees!: WorktreeSessions;
  /** "Compare with…" (see `compareRunner.ts`). */
  readonly comparer!: CompareRunner;

  private makeWorktreesAndCompare(host: ControllerHost): void {
    const paths = host.gitPaths?.() ?? {};
    (this as { worktrees: WorktreeSessions }).worktrees = new WorktreeSessions({
      log: host.log,
      state: host.state,
      cwd: () => host.cwd(),
      config: (k, f) => host.config(k, f),
      engines: this.engines,
      notify: (level, text) => this.notify(level, text),
      confirm: (m, a) => host.confirm(m, a),
      openWindow: (d) => host.openWindow(d),
      openExternal: (u) => host.openExternal(u),
      openChanges: (t, f) => host.openChanges(t, f),
      changed: (worktrees) => this.set({ worktrees }),
      title: (engine, sessionId) => [...this.state.sessions, ...this.state.otherSessions].find((s) => s.engine === engine && s.id === sessionId)?.title,
      git: paths.git,
      gh: paths.gh,
    });
    (this as { comparer: CompareRunner }).comparer = new CompareRunner({
      log: host.log,
      state: host.state,
      engines: this.engines,
      view: () => this.state,
      changed: (compare) => this.set({ compare }),
      notify: (level, text) => this.notify(level, text),
      confirm: (m, a) => host.confirm(m, a),
      pick: (items, options) => host.pick(items, options),
      copy: (t) => host.copy(t),
      showCompare: (run, reveal) => host.showCompare(run, reveal),
      recordUsage: (engine, sessionId, messageId, model, usage) => this.ledger.record({ engine, sessionId, messageId, model, usage, sessionTitle: this.state.sessions.find((x) => x.id === sessionId)?.title }),
      worktrees: this.worktrees,
      startEngine: async (id) => {
        const e = this.engines.get(id);
        return !!e && (await e.start()).state === 'ready';
      },
      send: (text) => this.send(text),
      setModel: (model) => this.setModel(model),
      continueElsewhere: (engine, model, from) => this.continueElsewhere(engine, model, from),
    });
  }

  /** A new chat on another engine or model, with a condensed copy of this one attached. `omit`: a message that is sent again there, so it is not in the copy too. */
  private async continueElsewhere(engine: EngineId, model: ModelRef, from: { engine: EngineId; sessionId: string; omit?: string }): Promise<void> {
    await this.setEngine(engine);
    await this.newSession();
    await this.setModel(model);
    await this.attachSession(from.sessionId, from.engine, from.omit);
  }

  /* ------------------------------------------------- tools around a reply */

  private makeReplyTools(host: ControllerHost): ReplyTools {
    const open = () => ({ engine: this.state.engine, sessionId: this.state.sessionId, messages: this.state.messages, model: this.state.model, busy: this.state.activity !== 'idle' });
    const notify = (level: 'info' | 'warn' | 'error', text: string) => this.notify(level, text);
    const sendWith = async (text: string, attachments: Attachment[]) => {
      if (attachments.length) this.set({ attachments: [...this.state.attachments, ...attachments] });
      await this.send(text);
    };
    return new ReplyTools({
      state: host.state,
      view: () => this.state.replyTools,
      set: (patch) => this.set({ replyTools: { ...this.state.replyTools, ...patch } }),
      prompt: {
        log: host.log,
        cwd: () => host.cwd(),
        env: () => host.agentSystem?.env ?? process.env,
        config: (k, f) => host.config(k, f),
        cleanEnv: host.safety && ((engine, env, explicit) => host.safety!.env(engine, env, { explicit, quiet: true })),
        engine: () => this.engine,
        working: () => this.state.activity !== 'idle' || this.state.attention.some((i) => i.engine === this.state.engine && i.kind === 'working'),
        ownTools: () => this.offeredTools(),
        open: () => this.openPanel('promptSize'),
        notify,
        mcpChanged: () => this.refreshMcp(),
      },
      opinion: {
        log: host.log,
        engine: (id) => this.engines.get(id),
        open,
        patch: (turnId, max, through) => this.changeTracker.turnPatch(turnId, max, (file) => !!host.safety && !!protectedBy(file, host.safety.activePatterns(), host.safety.paths()), through),
        rules: () => this.aids.lessons.reviewRules(),
        budgetGate: () => this.workflow.budgetGate(),
        recordUsage: (engine, sessionId, messageId, model, usage) => this.ledger.record({ engine, sessionId, messageId, model, usage, sessionTitle: this.titleOf(engine, sessionId) }),
        modelName: (engine, model) => (engine === this.state.engine ? findModel(this.state.providers, model)?.name : undefined) ?? model.modelId,
        notify,
        send: (text) => this.send(text),
      },
      backup: {
        log: host.log,
        config: (k, f) => host.config(k, f),
        updateConfig: (k, v) => host.updateConfig(k, v),
        engines: this.engines,
        open,
        providerName: (engine, model) => (engine === this.state.engine ? this.state.providers.find((p) => p.id === model?.providerId)?.name : undefined) ?? model?.providerId ?? ENGINE_LABELS[engine],
        notify,
        pick: (items, options) => host.pick(items, options),
        pickModel: (title) => this.comparer.pickTarget(title),
        startEngine: async (id) => {
          const e = this.engines.get(id);
          return !!e && (e.status().state === 'ready' || (await e.start()).state === 'ready');
        },
        stop: async () => {
          await this.abort();
          for (let i = 0; i < 100 && this.state.activity !== 'idle'; i++) await new Promise((r) => setTimeout(r, 100));
        },
        continueElsewhere: (target, from) => this.continueElsewhere(target.engine, target.model, from),
        send: sendWith,
        sendAt: async (text, attachments, at) => {
          // What is in the message box now stays there.
          const composing = this.state.attachments;
          this.set({ attachments });
          await this.schedule(text, at);
          this.set({ attachments: composing });
        },
        holdQueue: (why) => this.holdDue(why),
        releaseQueue: (why, at) => {
          const mine = this.state.scheduled.filter((m) => m.problem === why && m.engine === this.state.engine && m.sessionId === this.state.sessionId);
          if (mine.length) this.saveScheduled(this.state.scheduled.map((m) => (mine.includes(m) ? { ...m, problem: undefined, queued: undefined, sendAt: at + mine.indexOf(m) } : m)));
        },
        openSession: (engine, sessionId) => this.openAnySession(sessionId, engine),
      },
    });
  }

  private makeAids(host: ControllerHost): AgentAids {
    return new AgentAids({
      log: host.log,
      openModels: () => this.state.providers.flatMap((p) => p.models),
      setModel: (m) => this.setModel(m),
      setEffort: (e) => this.setEffort(e),
      state: host.state,
      shared: host.globalState ?? host.state,
      syncKeys: (keys) => host.syncKeys(keys),
      masked: async (text) => {
        await this.vault.values().catch(() => undefined);
        return this.gate.forDisk(text);
      },
      checkedOutput: async (text) => {
        await this.vault.values().catch(() => undefined);
        return this.gate.forDisk(host.outputs?.on ? host.outputs.mask(text) : text);
      },
      waiting: (since) => {
        const s = this.state;
        // A server runs until it is stopped: nothing waits for it.
        return agentsRunning(s.messages) > 0 || s.background.tasks.some((t) => t.startedAt >= since && !isServerCommand(t.command)) || s.scheduled.some((m) => m.queued && !m.held && !m.problem && m.engine === s.engine && m.sessionId === s.sessionId);
      },
      patch: (turnId, max, through) => this.changeTracker.turnPatch(turnId, max, (file) => !!host.safety && !!protectedBy(file, host.safety.activePatterns(), host.safety.paths()), through),
      notify: (text) => this.notify('info', text),
      storageDir: host.storageDir,
      memoryDir: host.memoryDir,
      saveText: (name, content) => host.saveText(name, content),
      rulesChanged: () => void this.engines.get('opencode')?.rulesChanged?.().catch((err) => host.log.warn(`Rules: ${errorMessage(err)}`)),
      app: {
        settings: () => host.settings(),
        setApprovals: (mode) => this.setApprovals(mode),
        chat: {
          model: () => this.currentModel()?.name ?? this.state.model?.modelId ?? 'none',
          setModel: async (name) => {
            const match = this.modelNamed(name);
            if (!match) throw new Error(`No model matches "${name}". This engine has: ${this.state.providers.flatMap((p) => p.models.map((m) => m.name)).slice(0, 40).join(', ')}.`);
            await this.pickedModel({ providerId: match.providerId, modelId: match.modelId });
            return match.name;
          },
          effort: () => (this.state.effort ? effortLabel(this.state.effort) : 'default'),
          setEffort: async (level) => {
            const model = this.currentModel();
            const levels = model?.efforts ?? [];
            const own = /^(?:default|auto|reset)$/i.test(level.trim());
            const match = own ? undefined : matchEffort(level, levels);
            if (!own && !match) throw new Error(levels.length ? `${model!.name} has: default, ${levels.map((e) => effortLabel(e.id)).join(', ')}.` : 'This model has no effort levels.');
            await this.setEffort(match?.id);
            return match ? effortLabel(match.id) : 'default';
          },
        },
        openPanel: (name) => this.openPanel(name),
        openSetting: (key) => void (key === 'providers' ? this.manageProviders() : host.openSettings(`opencodeHub.${key}`)).catch((err) => host.log.warn(errorMessage(err))),
        attention: () => void Promise.resolve(host.focusView()).catch(() => undefined),
      },
      config: (k, f) => host.config(k, f),
      updateConfig: (k, v) => host.updateConfig(k, v),
      engine: (id) => this.engines.get(id),
      open: () => ({
        engine: this.state.engine,
        sessionId: this.state.sessionId,
        busy: this.state.activity !== 'idle',
        messages: this.state.messages,
        steered: (id) => this.state.steered.includes(id),
        model: this.state.model,
        info: this.currentModel(),
        folder: this.workFolder(this.state.engine, this.state.sessionId),
      }),
      view: () => this.state.aids,
      set: (patch) => this.set({ aids: { ...this.state.aids, ...patch } }),
      effort: () => this.state.effort,
      say: (text) => this.say(text),
      tell: (text) => this.tellAgent(text),
      followUp: (text) => this.sendOwn(text),
      send: (text) => this.send(text),
      abort: async () => {
        await this.abort();
        for (let i = 0; i < 100 && this.state.activity !== 'idle'; i++) await new Promise((r) => setTimeout(r, 100));
      },
      readOnly: () => this.changesNothing(this.state.engine),
      goal: () => this.state.workflow.goal?.status === 'running',
      turns: () => this.state.changes.turns,
      overBudget: () => this.workflow.overBudget(),
      queued: () => this.state.scheduled.some((m) => m.queued && m.engine === this.state.engine && m.sessionId === this.state.sessionId),
      paid: () => {
        const { engine, model, providers } = this.state;
        const provider = providers.find((p) => p.id === model?.providerId);
        return { kind: this.workflow.billingOf(engine, model?.providerId ?? ''), plan: planName(engine, provider), local: provider?.local };
      },
      review: (turnId, through, model) => this.tools.opinion.auto(turnId, through, model),
      models: async (id) => (id === this.state.engine && this.state.providers.length ? this.state.providers : ((await this.engines.get(id)?.listProviders()) ?? [])).flatMap((p) => p.models),
      problems: host.codeIntel,
      tools: {
        code: host.codeIntel,
        cwd: () => host.cwd(),
        folders: () => this.state.worktrees.list.map((w) => w.path),
        env: () => host.safety?.env(this.state.engine, host.agentSystem?.env ?? process.env, { quiet: true }) ?? process.env,
        trusted: () => host.workspaceTrusted(),
        protectedBy: (file) => (host.safety ? protectedBy(file, host.safety.activePatterns(), host.safety.paths()) : undefined),
        mayEdit: (engine) => this.mayEdit(engine),
        ask: (caller, title, detail, signal) => this.askTool(caller, title, detail, signal),
      },
      confirm: (m, a) => host.confirm(m, a),
      shellPath: () => host.shellPath(),
      openPanel: (name) => this.openPanel(name ?? 'helpers'),
      notices: this.noticeMemory,
      setup: this.agentSetup,
      skillTest: {
        env: host.agentSystem?.env,
        git: host.gitPaths?.()?.git,
        outputs: host.outputs,
        repository: () => this.worktrees.state.available,
        input: () => ({ model: this.state.model, agent: this.state.agent, effort: resolveEffort(this.state.effort, this.currentModel()), modelName: this.currentModel()?.name ?? this.state.model?.modelId ?? '' }),
        baseline: (turnId) => this.changeTracker.baseline(turnId),
        rehearseIn: (dirs) => this.worktrees.rehearseIn(dirs),
        guarded: (engine, request) => this.guardKeeper.permission(engine, request),
        budgetGate: () => this.workflow.budgetGate(),
        recordUsage: (engine, sessionId, messageId, model, usage) => this.ledger.record({ engine, sessionId, messageId, model, usage, sessionTitle: this.titleOf(engine, sessionId) }),
        beside: (run, reveal) => host.showCompare(run, reveal),
      },
      commandsChanged: () => this.set({ commands: this.withOwnSkills(this.state.commands.filter((c) => c.source !== 'builtin' && !this.ownListed.has(c.name))) }),
      recordUsage: (engine, sessionId, model, usage) => this.ledger.record({ engine, sessionId, messageId: newId('card'), model, usage, sessionTitle: this.titleOf(engine, sessionId) ?? 'Project card' }),
    });
  }

  /** The editor tab that shows a turn's agents, while it is open: one of the agents, and the conversation. */
  private agentsTab: { id: string; n: number; sessionId: string | undefined; closed?: boolean } | undefined;

  private pushAgents(reveal = false): void {
    const tab = this.agentsTab;
    // Another conversation in the chat: the tab keeps what it shows.
    if (!tab || (tab.closed && !reveal) || tab.sessionId !== this.state.sessionId) return;
    const turn = agentTurnWith(this.state.messages, tab.id, this.state.activity !== 'idle');
    if (!turn.agents.length) return;
    tab.closed = !this.host.showAgents(
      {
        title: (this.state.sessionId ? this.titleOf(this.state.engine, this.state.sessionId) : undefined) ?? '',
        agents: turn.agents,
        picked: tab.id,
        n: tab.n,
        model: this.state.model?.modelId,
        busy: this.state.activity !== 'idle',
        ...(this.state.providerColors ? { accent: providerBrand(this.state.engine, this.state.model).color } : {}),
      },
      reveal,
    );
  }

  /** The designs of the open conversation and their canvas. */
  private readonly designs: Designs = new Designs({
    state: () => this.state,
    title: () => (this.state.sessionId ? this.titleOf(this.state.engine, this.state.sessionId) : undefined) ?? '',
    folder: () => this.workFolder(this.state.engine, this.state.sessionId),
    auto: () => this.host.config<boolean>('design.auto', true) !== false,
    show: (view, reveal) => this.host.showDesigns(view, reveal),
    send: (text) => this.send(text),
    stop: () => this.abort(),
    goto: (engine, sessionId) => this.openAnySession(sessionId, engine),
    copy: (text) => this.host.copy(text),
    notify: (level, text) => this.notify(level, text),
  });

  /** The folder a session works in: its worktree, or the project's. */
  private workFolder(engine: EngineId, sessionId: string | undefined): string | undefined {
    return (sessionId ? this.worktrees.dirOf(engine, sessionId) : undefined) ?? this.host.cwd();
  }

  /** Plan mode, a read-only sandbox or a planning agent: the chat may change no files now. */
  private changesNothing(engine: EngineId): boolean {
    return this.readOnlyMode(engine) || (engine === this.state.engine && engine === 'opencode' && this.state.agent === 'plan');
  }

  /** Whether OpenHub's own rename tool goes ahead: like the engine's own edits do. */
  private mayEdit(engine: EngineId): 'yes' | 'ask' | 'no' {
    if (this.changesNothing(engine)) return 'no';
    if (this.state.approvals === 'auto' || engine === 'opencode' || engine === 'codex') return 'yes';
    if (engine === 'claude-code') return this.host.config<string>('claudeCode.permissionMode', 'acceptEdits') === 'default' ? 'ask' : 'yes';
    return 'ask';
  }

  /** Approval cards of OpenHub's own tools, shown like the engine's: by request id. */
  private toolAsks = new Map<string, (reply: PermissionReply) => void>();

  private askTool(caller: VaultCaller, title: string, detail: string, signal: AbortSignal): Promise<boolean> {
    const engine = caller.engine;
    // The local tool server does not know the session: it is the one that is working.
    const sessionId = caller.sessionId ?? (engine === this.state.engine && this.state.activity !== 'idle' ? this.state.sessionId : undefined) ?? this.state.attention.find((i) => i.engine === engine && i.kind === 'working')?.sessionId;
    if (!sessionId) return Promise.resolve(false);
    return this.askOwn(engine, { sessionId, kind: 'edit', title, detail }, signal).then((reply) => reply !== 'reject');
  }

  /** An approval OpenHub asks for itself. Taken back (a no) when the signal goes. */
  private askOwn(engine: EngineId, request: Omit<PermissionRequest, 'id'>, signal: AbortSignal): Promise<PermissionReply> {
    if (signal.aborted) return Promise.resolve('reject');
    const id = newId('ask');
    return new Promise((resolve) => {
      const done = (reply: PermissionReply) => {
        if (!this.toolAsks.delete(id)) return;
        signal.removeEventListener('abort', stop);
        this.onEngineEvent(engine, { type: 'permission.resolved', sessionId: request.sessionId, requestId: id });
        resolve(reply);
      };
      const stop = () => done('reject');
      signal.addEventListener('abort', stop, { once: true });
      this.toolAsks.set(id, done);
      this.onEngineEvent(engine, { type: 'permission.asked', request: { ...request, id } });
    });
  }

  /** The user's answer goes to the engine that asked, or to OpenHub's own tool. */
  private async replyTo(engine: Engine | undefined, sessionId: string, requestId: string, reply: PermissionReply): Promise<void> {
    const own = this.toolAsks.get(requestId);
    if (own) return own(reply);
    await engine?.replyPermission?.(sessionId, requestId, reply);
  }

  /** What a waiting edit would change, in the editor: the files as they are, and as they would be. */
  private async showEdit(req: PermissionRequest): Promise<void> {
    const cwd = this.workFolder(this.state.engine, this.state.sessionId);
    const files = await Promise.all(
      (req.edits ?? []).map(async (edit) => {
        const name = path.basename(edit.path);
        const now = await fs.readFile(path.resolve(cwd ?? '.', edit.path), 'utf8').catch(() => undefined);
        const { before, after, partly } = editSides(edit, now);
        const left = { content: before, label: `${name} (${now === undefined ? 'new file' : 'now'})` };
        return { left, right: { content: after, label: name }, label: edit.path, title: `${name} (${partly ? 'only the lines of the change' : 'waiting for your approval'})` };
      }),
    );
    if (files.length === 1) await this.host.openDiff(files[0].left, files[0].right, files[0].title);
    else if (files.length) await this.host.openChanges(`${files.length} files (waiting for your approval)`, files);
  }

  /** Messages of OpenHub's own that were handed to the working agent, until they show up in the conversation. */
  private ownNotes = new Map<string, { sessionId: string; text: string }>();

  private async tellAgent(text: string): Promise<boolean> {
    const sid = this.state.sessionId;
    const engine = this.engine;
    if (!sid || this.state.activity === 'idle' || !engine.capabilities.steer || !engine.steer) return false;
    const id = newId('note');
    this.ownNotes.set(id, { sessionId: sid, text });
    const taken = await engine.steer(sid, { id, text, attachments: [], model: this.state.model, agent: this.state.agent, effort: resolveEffort(this.state.effort, this.currentModel()) }).catch((err: unknown) => {
      this.host.log.warn(`Could not hand the agent a note: ${errorMessage(err)}`);
      return false;
    });
    if (!taken) this.ownNotes.delete(id);
    return taken;
  }

  /** OpenHub sends the next message itself. Not while anything of the user's waits, and never past the budget. */
  private ownMessage = false;
  private async sendOwn(text: string): Promise<boolean> {
    const mine = (m: ScheduledMessage) => m.queued && m.engine === this.state.engine && m.sessionId === this.state.sessionId;
    if (this.disposed || this.state.activity !== 'idle' || this.handing || !this.state.sessionId || this.state.scheduled.some(mine) || this.state.permissions.length || this.state.questions.length || this.workflow.overBudget()) return false;
    // What the user is putting together in the message box stays there.
    const composing = this.state.attachments;
    this.set({ attachments: [] });
    this.ownMessage = true;
    try {
      const failed = await this.trySend(text);
      if (failed) this.host.log.warn(`OpenHub's own message was not sent: ${failed.text}`);
      return !failed;
    } finally {
      this.ownMessage = false;
      this.set({ attachments: [...composing, ...this.state.attachments] });
    }
  }

  /** Whether the engine is set to change nothing (Claude Code plan mode, Codex read-only): compare then asks for answers. */
  private readOnlyMode(engine: EngineId): boolean {
    if (engine === 'claude-code') return this.host.config<string>('claudeCode.permissionMode', 'acceptEdits') === 'plan';
    if (engine === 'codex') return this.host.config<string>('codex.sandbox', 'workspace-write') === 'read-only';
    return false;
  }

  /* ------------------------------------------------- what the agent changed */

  /** Prompt caching that is off, and the sign-in reminder (see `advice.ts`). */
  private advice!: Advice;
  /** Sessions a terminal has open too (see `elsewhere.ts`). */
  elsewhere!: Elsewhere;
  /** Ollama and LM Studio on this computer (see `localModels.ts`). */
  private localModels!: LocalModels;

  /** The opencode providers the running server was told to keep caching on for. */
  private opencodeCacheKept: string | undefined;
  private opencodeCacheWanted(): string {
    return keptOpencodeProviders(this.host.config<unknown>(KEEP_ON_KEY, [])).sort().join(',');
  }

  /**
   * `opencodeHub.promptCaching.keepOn` or a provider's own switch changed. The opencode server
   * reads its config when it starts, so it starts again: now, or once the reply and the messages
   * waiting behind it are done.
   */
  onCachingConfigChanged(): void {
    if (this.engine.id === 'opencode' && this.opencodeCacheKept !== this.opencodeCacheWanted()) return this.keepOpencodeCaching();
    void this.advice.refresh();
  }

  private keepOpencodeCaching(): void {
    const wanted = this.opencodeCacheWanted();
    if (wanted === this.opencodeCacheKept || this.engine.id !== 'opencode' || this.engine.status().state !== 'ready' || this.state.activity !== 'idle' || this.state.scheduled.some((m) => m.queued)) return;
    void this.restartEngine();
  }

  /** Workspace snapshots per turn and the review of what changed (see `changeTracker.ts`). */
  private changeTracker!: ChangeTracker;

  /** Show the changes of the session that is open now. */
  private refreshChanges(): void {
    const engine = this.state.engine;
    const sessionId = this.state.sessionId;
    void this.changeTracker
      .show(engine, sessionId)
      .then((changes) => {
        if (engine === this.state.engine && sessionId === this.state.sessionId) this.set({ changes });
      })
      .catch((err) => this.host.log.warn(`Could not read the changes of the session: ${errorMessage(err)}`));
  }

  /**
   * Bring the file snapshot up to date while nobody waits for it: when the chat opens, when a
   * message is being written and after a large change to the files. A turn's end does it anyway.
   */
  private prepareSnapshot(): void {
    if (this.disposed || this.state.activity !== 'idle' || this.handing || !this.host.workspaceTrusted()) return;
    this.changeTracker.prepare(this.state.engine, this.state.sessionId);
  }

  /** Uncommitted changes of the folder, for the welcome screen (see `workspaceChanges.ts`). */
  private uncommitted: WorkspaceChangesReader | undefined;

  /** A file of the workspace was made, changed or removed. `file`: which one, unless the user saved it. */
  fileTouched(file?: string): void {
    if (file) this.aids.fileChanged(file);
    if (this.host.presence().visible) this.uncommitted?.touched();
  }

  /** Many files of the workspace changed at once (a branch switch, a generator): see `BulkChanges`. */
  filesChanged(): void {
    if (this.activation) this.prepareSnapshot();
  }

  /** The editor's title bar buttons and the status bar item of a review. */
  async reviewAction(action: 'keep' | 'undo' | 'next' | 'previous' | 'open'): Promise<void> {
    if (action === 'keep' || action === 'undo') return this.changeTracker.decideCurrent(action === 'keep' ? 'kept' : 'undone');
    if (action === 'next' || action === 'previous') return this.changeTracker.step(action === 'next' ? 1 : -1);
    const r = this.state.changes.reviewing;
    if (r) return this.changeTracker.review(r.turnId, r.path);
    this.openPanel('changes');
  }

  /* ------------------------------------------------------------- lifecycle */

  get viewState(): Readonly<ViewState> {
    return this.state;
  }

  /**
   * A sub-agent's own session for the transcript view. It is read and sent as it is: nothing
   * in the view state changes, and a failure is the view's to show, not a notice in the chat.
   */
  private async sendAgentTranscript(requestId: number, childSessionId: string): Promise<void> {
    const engine = this.engine;
    if (!engine.agentTranscript || typeof childSessionId !== 'string' || !childSessionId) return this.host.post({ type: 'agentTranscript', requestId });
    try {
      const messages = await engine.agentTranscript(childSessionId);
      this.host.post({ type: 'agentTranscript', requestId, messages: clipTranscript(messages) });
    } catch (e) {
      this.host.post({ type: 'agentTranscript', requestId, error: e instanceof Error ? e.message : String(e) });
    }
  }

  private get engine(): Engine {
    return this.engines.get(this.state.engine)!;
  }

  /** Start the active engine and load its catalog and sessions. Safe to call repeatedly. */
  activate(): Promise<void> {
    const run = ++this.activation;
    const started = this.start(run).finally(() => {
      if (this.starting !== started) return;
      this.starting = undefined;
      // Messages written meanwhile go now; ones whose time came while the chat was not running, a moment later.
      if (!this.disposed && this.state.scheduled.some((m) => m.queued)) this.debounce('sendLater', 0, () => void this.deliverDue());
    });
    this.starting = started;
    return started;
  }

  private async start(run: number): Promise<void> {
    if (run === 1) this.attention.restore(this.host.state.get<UnseenRecord[]>(UNSEEN_KEY) ?? []);
    // Is the OpenHub Voice add-on there? Asks VS Code only; nothing is installed.
    if (run === 1) void this.dictation.check().then(() => this.dictation.configChanged());
    // Whether the welcome screen offers agent setup: reads OpenHub's own manifest, installs nothing.
    if (run === 1) void this.agentSetup.check().catch(() => undefined);
    // Turns a reload cut off and replies that asked something need the user from the start.
    if (run === 1 && Object.keys(this.marks.marks).length) this.attentionChanged();
    const engine = this.engine;
    if (!this.host.workspaceTrusted()) {
      // Starting an engine runs executables and loads project configuration (MCP servers,
      // plugins), so nothing is started until the user trusts the workspace.
      this.set({ loading: false, trusted: false, capabilities: engine.capabilities, sessions: [], sessionId: undefined, messages: [], providers: [], agents: [], mcp: [], commands: mergeCommands([]), modelList: { state: 'ready' } });
      return;
    }
    this.resetCatalogRetries();
    if (this.state.livingStart) void this.yourName.look();
    // Which of OpenHub's own tools can work here: known before an engine starts with them.
    if (run === 1) await this.aids.prepare().catch((err) => this.host.log.warn(`Agent tools: ${errorMessage(err)}`));
    if (run === 1) void this.worktrees.refresh();
    this.set({ loading: true, trusted: true, capabilities: engine.capabilities, modelList: this.hasModels() ? { state: 'ready' } : { state: 'loading' } });
    await this.showLastChat(run);
    if (run !== this.activation) return;
    // Show what this engine listed last time straight away, so the model can be picked while the
    // engine starts and its account is asked; the fresh list replaces it below.
    if (this.state.providers.length === 0) {
      const cached = await this.catalog.get(engine.id, this.host.cwd());
      if (run !== this.activation) return;
      if (cached && this.state.providers.length === 0) {
        this.applyCatalog(engine.id, cached.providers, cached.agents, cached.commands, cached.model);
        if (this.hasModels()) this.set({ modelList: { state: 'ready' } });
      }
    }
    engine.expectModel?.(this.host.state.get<ModelRef>(`model.${engine.id}`));
    const status = await engine.start();
    if (run !== this.activation) return;
    // What an engine can do may depend on the version that turned out to be installed.
    if (this.state.capabilities !== engine.capabilities) this.set({ capabilities: engine.capabilities });
    if (status.state !== 'ready') {
      this.set({ loading: false, sessions: [], sessionId: undefined, messages: [], providers: [], agents: [], mcp: [], commands: mergeCommands([]), model: undefined, agent: undefined, auth: undefined, modelList: { state: 'failed', detail: status.detail ?? `${ENGINE_LABELS[engine.id]} is not available.` } });
      return;
    }
    this.lastModelCheck = Date.now();
    // With last time's models on screen and the chosen one confirmed, the chat does not wait for the full list.
    const catalog = this.refreshCatalog();
    const confirmed = this.hasModels() && !!this.state.model && !!engine.hasModel?.(this.state.model);
    await Promise.all([confirmed ? undefined : catalog, this.refreshMcp(), this.refreshSessions(), this.refreshAuth()]);
    if (run !== this.activation) return;
    const last = this.host.state.get<string>(`session.${engine.id}`);
    if (last && this.state.sessions.some((s) => s.id === last)) await this.openSession(last);
    else {
      this.set({ sessionId: undefined, messages: [], permissions: [], questions: [], activity: 'idle' });
      // The conversation is gone from the engine's history (deleted in a terminal): so is its copy.
      if (last) void this.copies.forget(engine.id, this.host.cwd(), last);
    }
    // The welcome screen lists every engine's latest sessions; an open chat needs them only once the history opens.
    if (!this.state.sessionId) void this.loadOtherSessions();
    this.set({ loading: false });
    this.uncommitted?.shown();
    if (run === 1) void this.recoverCutTurns();
    // A little later, so it does not compete with the engine's own start.
    this.debounce('snapshotAhead', 1500, () => this.prepareSnapshot());
    if (run === 1) this.debounce('snapshotCleanup', 5 * MINUTE, () => this.cleanSnapshots());
    this.pushUsage();
    // This folder may have been opened from another project's history, for one of its sessions.
    await this.openPendingSession();
    // Messages whose time came while the chat was not running.
    this.debounce('sendLater', 800, () => void this.deliverDue());
  }

  /** Resolves once what the controller saves in the background (the model lists) is on disk. */
  async flush(): Promise<void> {
    await Promise.all([this.catalog.flush(), this.copies.flush()]);
  }

  /** Old snapshots that no Undo needs go, at most once a week and only while nothing runs (`snapshotCleanup.ts`). */
  private cleanSnapshots(): void {
    const cwd = this.host.cwd();
    if (!cwd || !this.host.storageDir || !Snapshots.usable(cwd)) return;
    if (this.state.activity !== 'idle' || this.handing) return this.debounce('snapshotCleanup', 5 * MINUTE, () => this.cleanSnapshots());
    void cleanSnapshots({ storageDir: this.host.storageDir, dir: Snapshots.dirFor(this.host.storageDir, cwd), log: this.host.log }).catch((err) => this.host.log.debug(`Snapshots: cleaning up failed: ${errorMessage(err)}`));
  }

  /* ------------------------------------------------ the last chat, at once */

  /**
   * While the engine starts: the session list as it was, and the conversation that was open last,
   * from the copies kept on this machine. `start` replaces both with the engine's own.
   */
  private async showLastChat(run: number): Promise<void> {
    if (this.state.sessionId || this.state.messages.length) return;
    const engine = this.state.engine;
    const last = this.host.state.get<string>(`session.${engine}`);
    const [sessions, chat] = await Promise.all([this.copies.sessions(engine, this.host.cwd()), last ? this.copies.chat(engine, this.host.cwd(), last) : undefined]);
    if (run !== this.activation || this.state.sessionId || this.host.state.get<string>(`session.${engine}`) !== last) return;
    const listed = chat && !sessions.some((s) => s.id === last) ? [chat.info, ...sessions] : sessions;
    if (listed.length && !this.state.sessions.length) this.set({ sessions: listed });
    if (chat) this.set({ sessionId: last, messages: chat.messages, sessionUsage: this.ledger.sessionUsage(engine, last!) });
  }

  /** Keep the open conversation for the next start. Not while it is itself still the copy. */
  private keepLastChat(): void {
    const { engine, sessionId, messages } = this.state;
    const info = this.state.sessions.find((s) => s.id === sessionId);
    if (!info || this.starting || this.engine.status().state !== 'ready' || !this.host.workspaceTrusted()) return;
    this.copies.saveChat(engine, this.host.cwd(), info, messages);
  }

  dispose(): void {
    for (const s of this.subscriptions) s.dispose();
    for (const t of this.timers.values()) clearTimeout(t);
    if (this.eventTimer) clearTimeout(this.eventTimer);
    if (this.scheduleTimer) clearTimeout(this.scheduleTimer);
    this.scheduleTimer = undefined;
    this.disposed = true;
    this.mcpDesk.dispose();
    this.keeper.drop();
    this.careful.drop();
    this.marks.dispose();
    this.namer.dispose();
    this.elsewhere.dispose();
    this.tasks.dispose();
    this.nextTasks.dispose();
    this.changeTracker.endReview();
    for (const run of this.shells.values()) run.handle.stop();
    for (const a of this.asides.values()) a.abort();
    this.comparer.dispose();
    this.aids.dispose();
    this.workflow.dispose();
    this.dictation.dispose();
    this.agentSetup.dispose();
    this.uncommitted?.dispose();
    this.awake.release();
    if (this.awakeTimer) clearTimeout(this.awakeTimer);
    this.host.awakeStatus(undefined);
    this.stopSignInWait();
    this.stopInstallWait();
    this.cancelProviderSignIn();
    this.tools.dispose();
  }

  /** Keeps (or, with empty text, forgets) a draft; the newest 30 are kept, each up to 20,000 characters. */
  private saveDraft(key: string, text: string): void {
    // Someone types: a value just added to a .env file is known before Send.
    if (Date.now() - this.knownAt > 5_000) this.refreshKnown();
    const kept = { ...(this.host.state.get<Record<string, Draft>>(DRAFTS_KEY) ?? {}) };
    // A secret in an unsent draft is never written to disk: it is kept as [SECRET].
    const o = this.secretOptions();
    const clean = o.check ? maskChecked(text, o, () => DRAFT_MASK) : { text, matches: [] };
    if (text.trim()) kept[key] = { text: clean.text.slice(0, MAX_DRAFT_CHARS), at: Date.now(), ...(clean.matches.length || (kept[key]?.masked && clean.text.includes(DRAFT_MASK)) ? { masked: true } : {}) };
    else if (kept[key]) delete kept[key];
    else return;
    const newest = Object.entries(kept)
      .sort((a, b) => b[1].at - a[1].at)
      .slice(0, MAX_DRAFTS);
    void Promise.resolve(this.host.state.update(DRAFTS_KEY, Object.fromEntries(newest))).catch(() => undefined);
  }

  private debounce(key: string, ms: number, fn: () => void): void {
    const existing = this.timers.get(key);
    if (existing) clearTimeout(existing);
    this.timers.set(
      key,
      setTimeout(() => {
        this.timers.delete(key);
        fn();
      }, ms),
    );
  }

  private cancel(key: string): void {
    const existing = this.timers.get(key);
    if (existing) clearTimeout(existing);
    this.timers.delete(key);
  }

  private set(patch: Partial<ViewState>): void {
    const before = this.state;
    patch = onlyChanged(before, patch);
    // The retry offer belongs to one conversation; it does not follow you to another.
    if ('sessionId' in patch && patch.sessionId !== this.state.sessionId && this.state.sessionId !== undefined && this.state.canRetry && patch.canRetry === undefined) patch = { ...patch, canRetry: false };
    // Bookmarks belong to a session: another session shows its own.
    if ('sessionId' in patch && patch.sessionId !== this.state.sessionId && patch.bookmarks === undefined) patch = { ...patch, bookmarks: this.savedBookmarks(patch.sessionId) };
    // So do the labels on its steering messages.
    if ('sessionId' in patch && patch.sessionId !== this.state.sessionId && patch.steered === undefined) patch = { ...patch, steered: this.steeredOf(patch.sessionId) };
    const wasIdle = this.state.activity === 'idle';
    const otherSession = ('sessionId' in patch && patch.sessionId !== this.state.sessionId) || ('engine' in patch && patch.engine !== this.state.engine);
    if (otherSession && !('changes' in patch)) patch = { ...patch, changes: NO_CHANGES };
    // What runs in the background belongs to one session: another session shows its own. It outlives the turn that started it.
    if (otherSession && !('background' in patch)) patch = { ...patch, background: this.backgroundOf(patch.engine ?? this.state.engine, 'sessionId' in patch ? patch.sessionId : this.state.sessionId) };
    if ('activity' in patch && patch.activity === 'idle' && !('background' in patch) && this.state.background.tasks.length) patch = { ...patch, background: this.backgroundOf(this.state.engine, this.state.sessionId) };
    if (otherSession && !('backgroundMarks' in patch) && this.tasks) patch = { ...patch, backgroundMarks: this.tasks.marksOf(patch.engine ?? this.state.engine, 'sessionId' in patch ? patch.sessionId : this.state.sessionId) };
    if ((otherSession || ('activity' in patch && patch.activity === 'idle')) && !('agentsWaitingSince' in patch) && this.state.agentsWaitingSince !== undefined) patch = { ...patch, agentsWaitingSince: undefined };
    // "Suggested next" belongs under the turn it came from; a turn that starts drops it too.
    if ((otherSession || ('activity' in patch && patch.activity !== 'idle')) && this.state.suggestion && !('suggestion' in patch)) patch = { ...patch, suggestion: undefined };
    if (otherSession || ('activity' in patch && patch.activity !== 'idle')) this.nextTasks?.cancel();
    if (otherSession && !('plan' in patch)) patch = { ...patch, plan: this.planOf(patch.engine ?? this.state.engine, 'sessionId' in patch ? patch.sessionId : this.state.sessionId) };
    if (('engine' in patch || 'model' in patch || 'providers' in patch) && !('secrets' in patch) && this.gate) patch = { ...patch, secrets: this.secretsView({ ...this.state, ...patch }) };
    this.state = { ...this.state, ...patch };
    // Once this change is with the webview: what looking finds is the next one.
    if (('attachments' in patch || 'model' in patch) && this.keeper && this.state.attachments.length) queueMicrotask(() => !this.disposed && this.keeper.look());
    if (this.tasks && ('activity' in patch || 'messages' in patch || otherSession)) this.tasks.watch();
    // The project's checks after a reply end with it: another session, or the agent works again.
    if (this.aids && (otherSession || ('activity' in patch && wasIdle && patch.activity !== 'idle'))) this.aids.done.interrupt();
    // Comparisons belong to a conversation too.
    if (otherSession && this.comparer && !('compare' in patch)) {
      const compare = this.comparer.current();
      this.state = { ...this.state, compare };
      patch = { ...patch, compare };
    }
    // A session that waits may have got its name only now ("Untitled session" until its list was read).
    if (('sessions' in patch || 'otherSessions' in patch || 'allSessions' in patch) && this.state.attention.length) this.debounce('attentionNames', 0, () => this.attentionChanged());
    if (this.designs && (otherSession || 'messages' in patch || 'activity' in patch)) this.designs.changed();
    if (this.agentsTab && !this.agentsTab.closed && ('messages' in patch || 'activity' in patch)) this.debounce('agentsTab', 200, () => this.pushAgents());
    if (otherSession && this.changeTracker) this.refreshChanges();
    if (otherSession && this.workflow) this.workflow.viewChanged();
    if (this.elsewhere && otherSession) this.elsewhere.viewChanged();
    else if (this.elsewhere && ('scheduled' in patch || ('activity' in patch && patch.activity === 'idle' && !wasIdle))) this.elsewhere.changed();
    if (otherSession && !this.state.sessionId) this.uncommitted?.shown();
    // Also after each reply: a switch may have been set meanwhile, and what was billed shows whether the cache works.
    if (this.advice && (otherSession || 'engine' in patch || 'model' in patch || 'providers' in patch || 'auth' in patch || ('activity' in patch && patch.activity === 'idle' && !wasIdle))) this.debounce('advice', 150, () => void this.advice.refresh());
    if ('engine' in patch || 'scheduled' in patch || ('activity' in patch && patch.activity === 'idle' && !wasIdle)) this.debounce('opencode-cache', 1000, () => this.keepOpencodeCaching());
    if ('activity' in patch && (patch.activity === 'idle') !== wasIdle) {
      this.busySince = patch.activity === 'idle' ? undefined : Date.now();
      this.debounce('awake', 50, () => void this.awakeTick());
    }
    if (!this.webviewReady) return;
    this.flushEvents(); // keep ordering: streamed events first, then the patch that follows them
    if (Object.keys(patch).length) this.host.post({ type: 'patch', patch: slimPatch(before, patch) });
  }

  private pendingEvents: EngineEvent[] = [];
  private eventTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Streaming events are sent to the webview in small batches (about one per frame). A fast
   * model emits far more tokens per second than the screen can show, and one postMessage
   * per token keeps both sides busy for nothing.
   */
  private queueEvent(event: EngineEvent): void {
    this.pendingEvents.push(event);
    this.eventTimer ??= setTimeout(() => this.flushEvents(), 16);
  }

  /** Send the streamed words that still wait for their batch, now. */
  sendWaiting(): void {
    this.flushEvents();
  }

  private flushEvents(): void {
    if (this.eventTimer) {
      clearTimeout(this.eventTimer);
      this.eventTimer = undefined;
    }
    if (this.pendingEvents.length === 0) return;
    const events = this.pendingEvents;
    this.pendingEvents = [];
    if (this.webviewReady) this.host.post(events.length === 1 ? { type: 'event', event: events[0] } : { type: 'events', events });
  }

  private notify(level: 'info' | 'warn' | 'error', text: string): void {
    if (level === 'error') this.host.log.error(text);
    this.set({ notice: { level, text, nonce: ++this.nonce } });
  }

  private openPanel(name: ViewState['panel']['name']): void {
    this.set({ panel: { name, nonce: ++this.nonce } });
  }

  private async guard<T>(what: string, fn: () => Promise<T>): Promise<T | undefined> {
    try {
      return await fn();
    } catch (err) {
      this.notify('error', `${what}: ${errorMessage(err)}`);
      return undefined;
    }
  }

  /* ------------------------------------------------------------- bookmarks */

  private bookmarkKey(sessionId: string): string {
    return `${this.state.engine}:${sessionId}`;
  }

  /** Bookmarks are kept with the extension's own state, on this machine, per session. */
  private savedBookmarks(sessionId: string | undefined): string[] {
    if (!sessionId) return [];
    const all = this.host.state.get<Record<string, string[]>>('bookmarks') ?? {};
    return all[this.bookmarkKey(sessionId)] ?? [];
  }

  private async setBookmark(messageId: string, on: boolean): Promise<void> {
    const id = this.state.sessionId;
    const message = this.state.messages.find((m) => m.id === messageId);
    if (!id || !message || message.role !== 'assistant' || messageId.startsWith('local_')) return;
    const present = new Set(this.state.messages.map((m) => m.id));
    // Replies that are no longer in the session (undone, compacted away) lose their bookmark here.
    const kept = this.state.bookmarks.filter((b) => b !== messageId && present.has(b));
    const bookmarks = on ? [...kept, messageId].slice(-MAX_BOOKMARKS) : kept;
    this.set({ bookmarks });
    const all = { ...(this.host.state.get<Record<string, string[]>>('bookmarks') ?? {}) };
    const key = this.bookmarkKey(id);
    if (bookmarks.length) {
      delete all[key];
      all[key] = bookmarks;
    } else delete all[key];
    // Sessions bookmarked longest ago go first when there are very many.
    for (const old of Object.keys(all).slice(0, Math.max(0, Object.keys(all).length - MAX_BOOKMARKED_SESSIONS))) delete all[old];
    await this.host.state.update('bookmarks', all);
  }

  /* ------------------------------------------------------- fork and rewind */

  /**
   * Put the files back to how they were before one of the user's messages. Asks first, naming
   * the files, because edits made by hand since then are lost with the agent's.
   */
  private async rewindCode(messageId: string, andFork = false): Promise<boolean> {
    const engine = this.engine;
    const id = this.state.sessionId;
    const message = this.state.messages.find((m) => m.id === messageId);
    if (!id || !message) return false;
    const can = messageActions(this.state.capabilities, message, this.state.activity !== 'idle');
    if (!can.rewind || !engine.rewindFiles) {
      this.notify('warn', can.why ?? `${ENGINE_LABELS[engine.id]} cannot rewind files.`);
      return false;
    }
    const files = filesChangedFrom(this.state.messages, messageId);
    const names = files.slice(0, 8).map((f) => f.split(/[\\/]/).pop()).join(', ');
    const which = files.length === 0 ? 'No file edits are recorded after this message, so there may be nothing to put back.' : `Files to put back (${files.length}): ${names}${files.length > 8 ? ', …' : ''}.`;
    const ok = await this.host.confirm(
      `Rewind code to before this message? ${which} Changes you made to those files by hand since then are lost too. Files changed only by shell commands are not restored.`,
      andFork ? 'Fork and Rewind' : 'Rewind Code',
    );
    if (!ok) return false;
    const later = this.state.changes.turns.map((t) => t.turnId);
    const back = await this.changeTracker.turnPatch(messageId, 40_000, (f) => !!this.host.safety && !!protectedBy(f, this.host.safety.activePatterns(), this.host.safety.paths()), later.slice(later.indexOf(messageId) + 1)).catch(() => undefined);
    const done = await this.guard('Could not rewind the files', () => engine.rewindFiles!(id, messageId));
    if (!done) return false;
    if (back) void this.aids.learning.undone(back.diff).catch((err) => this.host.log.warn(`Learning: ${errorMessage(err)}`));
    if (engine.capabilities.remoteSessions) void this.refreshSessions();
    this.aids.lessons.noteSign('undid');
    if (!andFork) this.cue('rewind');
    if (!andFork) this.notify('info', `Files are back to how they were before that message.${done.note ? ' ' + done.note : ''}`);
    return true;
  }

  /** A new session that ends just before one of the user's messages, with that message back in the prompt box. */
  private async forkFrom(messageId: string, rewind: boolean): Promise<void> {
    const engine = this.engine;
    const id = this.state.sessionId;
    const message = this.state.messages.find((m) => m.id === messageId);
    if (!id || !message) return;
    const can = messageActions(this.state.capabilities, message, this.state.activity !== 'idle');
    if (!can.fork || !engine.forkSession || (rewind && !can.rewind)) return this.notify('warn', can.why ?? `${ENGINE_LABELS[engine.id]} cannot fork from a message.`);
    if (rewind && !(await this.rewindCode(messageId, true))) return;
    const forked = await this.guard('Could not fork', () => engine.forkSession!(id, messageId));
    if (!forked || engine !== this.engine) return;
    await this.aids.lessons.copied(engine.id, id, forked.id);
    await this.refreshSessions();
    await this.openSession(forked.id);
    const text = promptText(message);
    if (text) this.host.post({ type: 'insertText', text });
    this.cue('rewind');
    this.notify('info', rewind ? 'Forked: this is a new session from before that message, and the files are back to that point.' : 'Forked: this is a new session from before that message. Your files were not changed.');
  }

  /**
   * Take the session back to before one of the user's messages, with the files left alone.
   * Nothing is thrown away: the session carries on as a copy that ends before the message
   * (under the same title), and the full conversation stays in the history, marked as such.
   */
  private async rewindSession(messageId: string): Promise<void> {
    const engine = this.engine;
    const id = this.state.sessionId;
    const message = this.state.messages.find((m) => m.id === messageId);
    if (!id || !message) return;
    const can = messageActions(this.state.capabilities, message, this.state.activity !== 'idle');
    if (!can.fork || !engine.forkSession) return this.notify('warn', can.why ?? `${ENGINE_LABELS[engine.id]} cannot rewind a session to a message.`);
    const title = this.state.sessions.find((s) => s.id === id)?.title ?? 'Session';
    const copy = await this.guard('Could not rewind the session', () => engine.forkSession!(id, messageId));
    if (!copy || engine !== this.engine) return;
    await this.aids.lessons.copied(engine.id, id, copy.id);
    const kept = `${title} (before rewind)`;
    // The original is now the kept copy of a rewind, with a name that says so: it is not named again.
    this.namer.userRenamed(engine.id, id);
    // The titles are a convenience: the rewind has happened even if a rename fails.
    await engine.renameSession(id, kept).catch((err) => this.host.log.warn(`Could not rename the original session: ${errorMessage(err)}`));
    await engine.renameSession(copy.id, title).catch((err) => this.host.log.warn(`Could not rename the rewound session: ${errorMessage(err)}`));
    await this.refreshSessions();
    await this.openSession(copy.id);
    const text = promptText(message);
    if (text) this.host.post({ type: 'insertText', text });
    this.cue('rewind');
    this.notify('info', `Session rewound to before that message. Your files were not changed. The full conversation is in the history as "${kept}".`);
  }

  /* ----------------------------------------------------------- refreshers */

  private hasModels(): boolean {
    return this.state.providers.some((p) => p.models.length > 0);
  }

  private resetCatalogRetries(): void {
    this.catalogRetries = { failed: 0, empty: 0 };
    this.cancel('catalog-retry');
  }

  /**
   * Ask the active engine for its models, agents and commands and put them on screen.
   *
   * A list that could not be fetched is not a list: what is on screen stays, nothing is saved,
   * and the engine is asked again after a growing wait (a server that has only just started can
   * be too busy to answer in time). The same goes, more briefly, for an engine that answers
   * with no models at all, because a server may answer before it has read its providers.
   */
  private async refreshCatalog(): Promise<void> {
    const engine = this.engine;
    if (engine.status().state !== 'ready') return;
    const saved = this.host.state.get<ModelRef>(`model.${engine.id}`);
    // Whether a list of this engine was already settled: only then is a provider that appears news.
    const settled = this.state.modelList.state === 'ready';
    let failure: string | undefined;
    const [providers, agents, commands, early] = await Promise.all([
      engine.listProviders().catch((e) => {
        failure = errorMessage(e);
        this.host.log.warn(`listProviders: ${failure}`);
        return [] as ProviderInfo[];
      }),
      engine.listAgents().catch(() => undefined),
      engine.listCommands().catch(() => undefined),
      // Without a saved choice the engine's default is needed anyway, so it is not asked for afterwards.
      saved ? undefined : engine.defaultModel().catch(() => undefined),
    ]);
    if (engine !== this.engine) return;
    if (failure !== undefined) {
      // Agents and commands that did arrive are shown; the models on screen (last time's, if any) stay.
      if (agents || commands) this.set({ ...(agents ? { agents, agent: this.state.agent && agents.some((a) => a.name === this.state.agent) ? this.state.agent : agents[0]?.name } : {}), ...(commands ? { commands: this.withOwnSkills(commands) } : {}) });
      this.retryCatalog('failed', failure);
      return;
    }
    // A provider that became usable since the last listing (a sign-in in a terminal, a key): say so.
    // Not while the first list of this start is still being waited for: that is not news.
    if (this.catalogEngine === engine.id && settled) {
      const before = new Set(this.state.providers.filter((p) => p.models.length > 0).map((p) => p.id));
      const added = providers.filter((p) => p.models.length > 0 && !before.has(p.id));
      if (added.length) this.notify('info', `Connected: ${added.map((p) => `${p.name} (${p.models.length} model${p.models.length === 1 ? '' : 's'})`).join(', ')}. Pick one with the model button.`);
    }
    this.catalogEngine = engine.id;
    const known = !!saved && providers.some((p) => p.id === saved.providerId && p.models.some((m) => m.modelId === saved.modelId));
    const fallback = known ? undefined : saved ? await engine.defaultModel().catch(() => undefined) : early;
    if (engine !== this.engine) return;
    this.applyCatalog(engine.id, providers, agents ?? [], commands ?? [], fallback);
    this.catalog.set(engine.id, this.host.cwd(), { at: Date.now(), providers, agents: agents ?? [], commands: commands ?? [], model: this.state.model });
    if (this.hasModels()) {
      this.resetCatalogRetries();
      if (this.state.modelList.state !== 'ready') this.set({ modelList: { state: 'ready' } });
    } else {
      this.retryCatalog('empty');
    }
  }

  /** The list did not arrive, or arrived empty: ask again after a wait that grows, and say so in the picker. */
  private retryCatalog(kind: 'failed' | 'empty', failure?: string): void {
    const delay = retryDelay(kind, this.catalogRetries[kind]);
    if (delay === undefined) {
      // Given up for now. Opening the picker, "Try again" there, or a change the engine reports asks again.
      this.cancel('catalog-retry');
      if (kind === 'empty') this.set({ modelList: { state: 'ready' } });
      else if (!this.hasModels()) this.set({ modelList: { state: 'failed', detail: failure ?? '' } });
      return;
    }
    this.catalogRetries[kind]++;
    if (!this.hasModels()) {
      const state = kind === 'empty' ? 'checking' : 'loading';
      if (this.state.modelList.state !== state) this.set({ modelList: { state } });
    }
    this.debounce('catalog-retry', delay * this.catalogRetryScale, () => void this.refreshCatalog());
  }

  /** "Try again" in the model picker: start the engine if it is not running, then list its models from scratch. */
  async retryModels(): Promise<void> {
    if (!this.host.workspaceTrusted()) return;
    if (this.engine.status().state !== 'ready') return this.restartEngine();
    this.resetCatalogRetries();
    this.set({ modelList: this.hasModels() ? { state: 'ready' } : { state: 'loading' } });
    this.lastModelCheck = Date.now();
    this.engine.refreshModels?.();
    await this.refreshCatalog();
  }

  /** Put an engine's models, agents and commands on screen, and settle which model and agent are selected. */
  private applyCatalog(engineId: EngineId, providers: ProviderInfo[], agents: AgentInfo[], commands: SlashCommand[], fallback: ModelRef | undefined): void {
    let model = this.host.state.get<ModelRef>(`model.${engineId}`);
    const exists = (m: ModelRef | undefined) => !!m && providers.some((p) => p.id === m.providerId && p.models.some((x) => x.modelId === m.modelId));
    // The engine did not say which model is its default: what is on screen stays, else the one that came out last. Never just the first of the list.
    // Nothing was picked in this project: the model the user works with elsewhere, with its effort.
    const usual = exists(model) ? undefined : this.aids.learning.usualModel(engineId, providers.flatMap((p) => p.models));
    if (usual) model = { providerId: usual.providerId, modelId: usual.modelId };
    else if (!exists(model)) {
      const now = engineId === this.state.engine ? this.state.model : undefined;
      const newest = exists(fallback) || exists(now) ? undefined : newestModel(providers.flatMap((p) => withReleaseDates(p.models)));
      model = exists(fallback) ? fallback : exists(now) ? now : newest && { providerId: newest.providerId, modelId: newest.modelId };
    }
    let agent = this.host.state.get<string>(`agent.${engineId}`);
    if (!agent || !agents.some((a) => a.name === agent)) agent = agents[0]?.name;
    const recentModels = (this.host.state.get<ModelRef[]>(`recentModels.${engineId}`) ?? []).filter(exists).slice(0, MAX_RECENT_MODELS);
    // Lists are shown newest model first (the model picked by default above does not depend on the order they came in).
    // Claude Code's too: an older CLI names the models it knew as current, and newer ones would come after them.
    providers = withFirstSeen(engineId, providers.map((p) => ({ ...p, models: withReleaseDates(p.models) })), this.host.globalState).map((p) => ({ ...p, models: newestFirst(p.models) }));
    this.set({ providers, agents, commands: this.withOwnSkills(commands), model, effort: this.effortFor(engineId, findModel(providers, model)) ?? (usual && resolveEffort(usual.effort, findModel(providers, model))), agent, recentModels });
    this.aids.newer.check();
  }

  /** @param fresh the user looks at the list: the engine asks the servers now */
  private async refreshMcp(fresh = false): Promise<void> {
    const engine = this.engine;
    if (engine.status().state !== 'ready') return;
    const mcp = await engine.listMcp(fresh).catch((e) => (this.host.log.warn(`listMcp: ${errorMessage(e)}`), []));
    // OpenHub's own tool server is not one the user set up: its switches are in Agent helpers.
    if (engine === this.engine) this.set({ mcp: this.mcpDesk.view(engine, mcp.filter((m) => m.name !== VAULT_SERVER)) });
  }

  private async refreshSessions(): Promise<void> {
    const engine = this.engine;
    if (engine.status().state !== 'ready') return;
    let failed = false;
    const sessions = await engine.listSessions().catch((e) => ((failed = true), this.host.log.warn(`listSessions: ${errorMessage(e)}`), []));
    if (engine !== this.engine) return;
    const mine = sessions.filter((s) => !this.aids.tests.hides(s.id));
    this.set({ sessions: mine });
    if (!failed) this.copies.saveSessions(engine.id, this.host.cwd(), mine);
  }

  /** The engine the list of other engines' sessions was read for; undefined until something needs it. */
  private othersFor: EngineId | undefined;
  private othersLoading: Promise<void> | undefined;

  /**
   * The other engines' sessions are read when something shows them (the history, the welcome
   * screen, a session of another engine that needs the user), not at every start.
   */
  private loadOtherSessions(): Promise<void> {
    if (this.othersFor === this.state.engine) return Promise.resolve();
    this.othersLoading ??= this.refreshOtherSessions().finally(() => (this.othersLoading = undefined));
    return this.othersLoading;
  }

  /**
   * Sessions of the other engines, for the one history list. Engines that keep sessions in
   * the extension's storage are read from disk without starting; opencode only while it runs.
   */
  private async refreshOtherSessions(): Promise<void> {
    if (!this.host.workspaceTrusted()) return;
    const active = this.state.engine;
    const lists = await Promise.all(
      [...this.engines.values()]
        .filter((e) => e.id !== active && (!e.capabilities.remoteSessions || e.status().state === 'ready'))
        .map((e) => e.listSessions().catch(() => [] as SessionInfo[])),
    );
    if (active !== this.state.engine) return;
    this.othersFor = active;
    this.set({ otherSessions: lists.flat().filter((s) => !s.parentId && !this.aids.tests.hides(s.id)).sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 300) });
  }

  /* ---------------------------------------------- sessions of other projects */

  /**
   * Every engine's sessions of the user's other project folders, for the history's "All projects".
   * Read from the same stores as the history itself: this computer, this user account.
   */
  async refreshAllSessions(): Promise<void> {
    if (!this.host.workspaceTrusted()) return;
    const here = this.host.cwd();
    const lists = await Promise.all(
      [...this.engines.values()]
        .filter((e) => e.listAllSessions && (!e.capabilities.remoteSessions || e.status().state === 'ready'))
        .map((e) => e.listAllSessions!().catch((err) => (this.host.log.warn(`[${e.id}] sessions of other projects: ${errorMessage(err)}`), [] as SessionInfo[]))),
    );
    // This project's sessions are in the history already. They are told by their ids as well as by the
    // folder: an engine may spell the open folder differently (a link resolved, a Windows short name).
    const mine = new Set([...this.state.sessions, ...this.state.otherSessions].map((s) => `${s.engine}|${s.id}`));
    const others = lists
      .flat()
      .filter((s) => !s.parentId && s.directory && !this.aids.tests.hides(s.id) && !mine.has(`${s.engine}|${s.id}`) && !(here && sameFolder(s.directory, here)))
      .sort((a, b) => b.updatedAt - a.updatedAt)
      .slice(0, 2000);
    this.set({ allSessions: others });
  }

  private otherProjectSession(engineId: EngineId, sessionId: string): SessionInfo | undefined {
    return this.state.allSessions?.find((x) => x.id === sessionId && x.engine === engineId);
  }

  /** Show a session of another project, to read. The open session is left as it is. */
  async peekSession(engineId: EngineId, sessionId: string): Promise<void> {
    const engine = this.engines.get(engineId);
    const session = this.otherProjectSession(engineId, sessionId);
    if (!engine?.peekMessages || !session) return this.notify('warn', 'That session is no longer in the list.');
    const messages = await this.guard('Could not read that session', () => engine.peekMessages!(session));
    if (messages) this.set({ peek: { session, messages } });
  }

  /** Open the folder a session belongs to, and the session in it once the chat has started there. */
  async openSessionFolder(engineId: EngineId, sessionId: string): Promise<void> {
    const session = this.otherProjectSession(engineId, sessionId);
    if (!session?.directory) return this.notify('warn', 'That session is no longer in the list.');
    await this.guard(`Could not open ${session.directory}`, () => this.host.openFolder(session.directory!, { engine: engineId, sessionId }));
  }

  /** In a folder that was opened for a session: open it. */
  private async openPendingSession(): Promise<void> {
    const pending = this.host.takePendingSession();
    if (!pending || !this.engines.has(pending.engine)) return;
    await this.openAnySession(pending.sessionId, pending.engine).catch((err) => this.notify('warn', `Could not open the session this folder was opened for: ${errorMessage(err)}`));
  }

  /** A session picked from the list while the engine starts: the start opens it instead of the last one. */
  private async openWhenStarted(sessionId: string): Promise<void> {
    if (sessionId === this.state.sessionId) return;
    this.set({ sessionId, messages: [], sessionUsage: undefined });
    await this.host.state.update(`session.${this.state.engine}`, sessionId);
    const engine = this.state.engine;
    await this.starting?.catch(() => undefined);
    // The start may have read which one to open just before this was picked.
    if (engine === this.state.engine && this.engine.status().state === 'ready' && this.host.state.get<string>(`session.${engine}`) === sessionId && (this.state.sessionId !== sessionId || !this.state.messages.length)) await this.openSession(sessionId);
  }

  /** Open a session of any engine: switch to its engine first when needed. */
  async openAnySession(sessionId: string, engine?: EngineId): Promise<void> {
    if (engine && engine !== this.state.engine && this.engines.has(engine)) {
      await this.host.state.update(`session.${engine}`, sessionId);
      await this.setEngine(engine);
      if (this.state.sessionId !== sessionId) await this.openSession(sessionId);
      return;
    }
    await this.openSession(sessionId);
  }

  /** Ask the active engine's CLI whether it is signed in (Claude Code, Codex). */
  private async refreshAuth(): Promise<AuthStatus | undefined> {
    const engine = this.engine;
    const loginCommand = engine.status().state === 'ready' ? this.loginCommand(engine) : undefined;
    if (loginCommand !== this.state.setup.loginCommand) this.set({ setup: { ...this.state.setup, loginCommand } });
    const account = engine.account;
    if (!account || engine.status().state !== 'ready') {
      if (this.state.auth) this.set({ auth: undefined });
      return undefined;
    }
    const status = await account.status().catch((e): AuthStatus => (this.host.log.warn(`auth status: ${errorMessage(e)}`), { engine: engine.id, mode: account.mode(), signedIn: undefined }));
    if (engine !== this.engine) return undefined;
    this.set({ auth: { ...status, pending: this.signInPending === engine.id || undefined } });
    // Another account, plan or way of paying means another list of models. This also catches a
    // sign-in or sign-out done outside the chat (in a terminal, or in the CLI itself).
    if (status.signedIn !== undefined) {
      const identity = authIdentity(status);
      const before = this.authIdentities.get(engine.id);
      this.authIdentities.set(engine.id, identity);
      if (before !== undefined && before !== identity) {
        this.host.log.info(`${ENGINE_LABELS[engine.id]}: sign-in changed (${status.signedIn ? status.label ?? 'signed in' : 'signed out'}); listing models again`);
        this.relistModels();
      }
    }
    return status;
  }

  /**
   * Fetch the account's models again, now and once more a little later: right after a sign-in
   * the CLI may not know the plan yet, and would report the generic list.
   */
  private relistModels(): void {
    this.invalidateModels();
    this.debounce('catalog', 300, () => void this.refreshCatalog());
    this.debounce('catalog-again', this.relistAgainMs, () => {
      this.invalidateModels();
      void this.refreshCatalog();
    });
  }

  /* ---------------------------------------------------------------- plans */

  /** Plans waiting for a decision (or being revised, or approved), per engine and session. */
  private plans = new Map<string, PlanDoc>();
  /** The version a plan sent back for revision had reached, when the reply ended before the new one came. */
  private planRevisions = new Map<string, number>();
  private planOf(engine: EngineId, sessionId: string | undefined): PlanDoc | undefined {
    return sessionId ? this.plans.get(`${engine}|${sessionId}`) : undefined;
  }

  /** Keep a plan (or forget it, with undefined) and show it when it belongs to the open session. */
  private storePlan(engine: EngineId, sessionId: string, doc: PlanDoc | undefined): void {
    const key = `${engine}|${sessionId}`;
    if (doc) this.plans.set(key, doc);
    else this.plans.delete(key);
    if (engine === this.state.engine && sessionId === this.state.sessionId) this.set({ plan: doc });
  }

  /** Who wrote the plan, for the line under its title: "Claude Code · claude-sonnet-5-5". */
  private planSource(engine: EngineId, sessionId: string): string {
    const replies = engine === this.state.engine && sessionId === this.state.sessionId ? this.state.messages : [];
    const model = [...replies].reverse().find((m) => m.role === 'assistant' && m.model)?.model;
    const provider = model ? this.state.providers.find((p) => p.id === model.providerId) : undefined;
    const name = model ? (provider?.models.find((m) => m.modelId === model.modelId)?.name ?? model.modelId) : undefined;
    return [ENGINE_LABELS[engine], name].filter(Boolean).join(' · ');
  }

  /** A new plan, or a new version of the one that was sent back with comments. */
  private newPlan(engine: EngineId, sessionId: string, text: string, requestId: string | undefined): void {
    const before = this.planOf(engine, sessionId);
    const earlier = this.planRevisions.get(`${engine}|${sessionId}`);
    this.planRevisions.delete(`${engine}|${sessionId}`);
    const doc: PlanDoc = {
      engine,
      sessionId,
      sessionTitle: this.titleOf(engine, sessionId) ?? 'this session',
      source: this.planSource(engine, sessionId),
      text,
      status: 'waiting',
      requestId,
      comments: [],
      revision: before && before.status !== 'approved' ? before.revision + 1 : earlier !== undefined ? earlier + 1 : 1,
    };
    this.storePlan(engine, sessionId, doc);
    const open = engine === this.state.engine && sessionId === this.state.sessionId;
    // A new plan opens as its own tab; a revision updates the tab that is open already.
    if (open && !before && earlier === undefined && this.host.config<boolean>('plan.openAsDocument', true) !== false) void this.openPlanTab();
  }

  /** An engine asks for approval of a plan (Claude Code's `ExitPlanMode`). */
  private planProposed(engine: EngineId, request: QuestionRequest): void {
    if (!request.plan?.text.trim()) return;
    this.newPlan(engine, request.sessionId, request.plan.text, request.id);
  }

  /** The engine's request went away: answered from here, or the turn stopped (then the plan is gone too). */
  private planResolved(engine: EngineId, sessionId: string, requestId: string): void {
    const doc = this.planOf(engine, sessionId);
    if (!doc || doc.requestId !== requestId) return;
    if (doc.status === 'waiting') this.storePlan(engine, sessionId, undefined);
    else this.storePlan(engine, sessionId, { ...doc, requestId: undefined });
  }

  /**
   * An engine whose plan agent only answers (opencode's `plan`): a turn of that agent that
   * ended with an answer is the plan. Approving it switches to the build agent.
   */
  private planFromAnswer(engine: EngineId, sessionId: string): void {
    if (!this.state.capabilities.agents || sessionId !== this.state.sessionId) return;
    const messages = this.state.messages;
    let start = messages.length;
    while (start > 0 && messages[start - 1].role === 'assistant') start--;
    const replies = messages.slice(start);
    if (replies.length === 0 || replies.some((m) => m.error) || replies.at(-1)?.agent !== 'plan') return;
    const text = splitTurn(replies)
      .answer.map((p) => (p.type === 'text' ? p.text : ''))
      .join('')
      .trim();
    // Asked to revise the plan, the agent's next answer is the new version, whatever its shape.
    if (text && (looksLikePlan(text) || this.planOf(engine, sessionId)?.status === 'revising')) this.newPlan(engine, sessionId, text, undefined);
  }

  private async openPlanTab(): Promise<void> {
    const doc = this.state.plan;
    await this.host.openPlan(doc ? `plan.md · ${doc.sessionTitle}` : 'plan.md');
  }

  /** Change the open session's plan; `undefined` from `change` closes it. */
  private updatePlan(change: (doc: PlanDoc) => PlanDoc | undefined): void {
    const doc = this.state.plan;
    if (!doc) return;
    this.storePlan(doc.engine, doc.sessionId, change(doc));
  }

  private planComment(line: number, endLine: number | undefined, text: string): void {
    if (!text.trim()) return;
    this.updatePlan((d) => {
      const last = endLine && endLine > line ? endLine : undefined;
      return { ...d, comments: [...d.comments, { id: newId('pcm'), line, endLine: last, quote: quoteLines(planText(d), line, last), text: text.trim() }] };
    });
  }

  /**
   * Approve the plan, or send it back with the comments. With an engine that asked
   * (`replyPlan`) this answers that request; otherwise it is a message of the user's, and
   * approving switches to the build agent first.
   */
  private async planDecide(action: 'approve' | 'revise'): Promise<void> {
    const doc = this.state.plan;
    if (!doc || doc.status !== 'waiting') return;
    if (action === 'revise' && doc.comments.length === 0 && doc.edited === undefined) return this.notify('info', 'Add a comment to a line of the plan first (click its number).');
    const engine = this.engines.get(doc.engine);
    const message = action === 'approve' ? approvalMessage(doc) : revisionMessage(doc);
    this.storePlan(doc.engine, doc.sessionId, { ...doc, status: action === 'approve' ? 'approved' : 'revising' });
    if (doc.requestId && engine?.replyPlan) {
      this.attention.resolve(doc.requestId);
      this.attentionChanged();
      this.set({ questions: this.state.questions.filter((x) => x.id !== doc.requestId) });
      await this.guard('Could not answer the plan', () => engine.replyPlan!(doc.sessionId, doc.requestId!, action === 'approve' ? { action: 'approve', plan: doc.edited } : { action: 'revise', message }));
      return;
    }
    if (action === 'approve') {
      const build = this.state.agents.find((a) => a.name === 'build')?.name;
      if (build && this.state.agent !== build) await this.setAgent(build);
    }
    await this.send(message);
  }

  /* ------------------------------------------------------------ attention */

  /** Follow an event of any engine and session in the attention tracker. */
  private trackAttention(engineId: EngineId, event: EngineEvent): void {
    const relevant = event.type === 'background.changed' || event.type === 'session.status' || event.type === 'session.updated' || event.type === 'session.deleted' || event.type.startsWith('permission.') || event.type.startsWith('question.') || event.type === 'error' || (event.type === 'message.updated' && event.message.role === 'assistant') || (event.type === 'part.updated' && event.part.type === 'tool' && !!event.part.sub);
    if (!relevant) return;
    const signal = this.attention.apply(engineId, event, Date.now(), (sessionId) => this.ownerOf(engineId, sessionId));
    // A turn that ends while the user is looking at it needs no reminder.
    if (signal && (signal.event === 'finished' || signal.event === 'failed') && this.onScreen(signal.engine, signal.sessionId)) this.attention.markSeen(signal.engine, signal.sessionId);
    // However it ended, the turn is no longer in flight; one that went idle without the tracker seeing it run is over too.
    if (signal && (signal.event === 'finished' || signal.event === 'failed')) this.marks.turnEnded(signal.engine, signal.sessionId);
    else if (event.type === 'session.status' && event.activity === 'idle' && !this.attention.isBusy(engineId, event.sessionId)) this.marks.turnEnded(engineId, event.sessionId);
    if (event.type === 'session.status' && event.activity !== 'idle' && this.marks.of(engineId, event.sessionId)?.stopped) this.marks.clearStopped(engineId, event.sessionId);
    // A finished reply that ends by asking the user something needs them like a question does.
    if (signal?.event === 'finished') return void this.checkAsked(signal);
    if (signal) this.attentionChanged(signal);
    else this.debounce('attention', 60, () => this.attentionChanged());
  }

  /**
   * A request from a session the chat has never heard of: a sub-agent's session that started
   * without announcing itself. While the open session is running, it is taken to be one of its
   * agents, as the chat always did.
   */
  private ownerOf(engineId: EngineId, sessionId: string): string | undefined {
    if (engineId !== this.state.engine || !this.state.sessionId || sessionId === this.state.sessionId) return undefined;
    if (this.state.sessions.some((x) => x.id === sessionId)) return undefined;
    return this.state.activity !== 'idle' || this.waitingForAgents === this.state.sessionId ? this.state.sessionId : undefined;
  }

  /** The open session's requests as cards; everything else waits in the attention list. */
  private syncRequests(): void {
    const { permissions, questions } = this.attention.requests(this.state.engine, this.state.sessionId);
    const same = (a: { id: string }[], b: { id: string }[]) => a.length === b.length && a.every((x, i) => x.id === b[i].id);
    if (same(permissions, this.state.permissions) && same(questions, this.state.questions)) return;
    this.set({ permissions, questions });
  }

  private titleOf(engine: EngineId, sessionId: string): string | undefined {
    const pools = engine === this.state.engine ? [this.state.sessions] : [this.state.otherSessions, this.state.allSessions ?? []];
    for (const pool of pools) {
      const hit = pool.find((x) => x.id === sessionId && x.engine === engine);
      if (hit) return hit.title;
    }
    return undefined;
  }

  private lastAttention = '';

  /**
   * Whether the turn that just finished ended by asking the user something (`endsWithQuestion`,
   * no model call). If so the session is marked `asked` and the signal is told as a question.
   */
  private async checkAsked(signal: AttentionSignal): Promise<void> {
    const { engine, sessionId } = signal;
    let asked = false;
    try {
      const open = engine === this.state.engine && sessionId === this.state.sessionId;
      const messages = open ? this.state.messages : await this.engines.get(engine)?.getMessages(sessionId);
      const answer = messages ? finalAnswer(messages) : undefined;
      if (answer && endsWithQuestion(answer.text) && !this.attention.isBusy(engine, sessionId)) {
        asked = true;
        this.marks.setAsked(engine, sessionId, { at: Date.now(), messageId: answer.messageId });
      } else if (this.marks.of(engine, sessionId)?.asked) this.marks.setAsked(engine, sessionId, undefined);
    } catch (e) {
      this.host.log.debug(`Could not read the last reply of ${sessionId}: ${errorMessage(e)}`);
    }
    if (this.disposed) return;
    this.attentionChanged(asked ? { ...signal, event: 'question' } : signal);
  }

  /**
   * Turns the last window left running (see `SessionMarks`): count what they changed, and let go of
   * one that its engine is still running (an opencode server OpenHub did not start): that one is
   * simply followed again, with no card.
   */
  private async recoverCutTurns(): Promise<void> {
    for (const t of this.marks.leftovers) {
      const engine = this.engines.get(t.engine);
      if (!engine || !this.marks.of(t.engine, t.sessionId)?.stopped) continue;
      if (engine.status().state === 'ready' && engine.sessionActivity) {
        const activity = await engine.sessionActivity(t.sessionId).catch(() => 'idle' as const);
        if (activity !== 'idle') {
          this.host.log.info(`${ENGINE_LABELS[t.engine]} is still running the reply of ${t.sessionId}: following it again.`);
          this.marks.clearStopped(t.engine, t.sessionId);
          continue;
        }
      }
      if (!t.before) continue;
      const files = await this.changeTracker.resume(t.engine, t.sessionId, t.before, t.startedAt, t.messageId, () => engine.getMessages(t.sessionId)).catch(() => undefined);
      if (files) this.marks.setStoppedFiles(t.engine, t.sessionId, files);
      if (t.engine === this.state.engine && t.sessionId === this.state.sessionId) this.refreshChanges();
    }
  }

  /** VS Code is closing or reloading: turns still running are remembered as cut off (see `SessionMarks.windowClosing`). */
  windowClosing(): void {
    this.marks.windowClosing();
    // What is open now, for the next start; `flush` waits for it.
    this.keepLastChat();
  }

  /** The buttons of the card under a turn a reload cut off. */
  private async resumeTurn(action: 'continue' | 'retry' | 'dismiss'): Promise<void> {
    const engine = this.state.engine;
    const sessionId = this.state.sessionId;
    if (!sessionId || !this.marks.of(engine, sessionId)?.stopped) return;
    if (action === 'dismiss') return this.marks.act(engine, sessionId, 'dismissStopped');
    if (action === 'continue' && !keepsPartialTurn(engine)) {
      this.notify('warn', `${ENGINE_LABELS[engine]} did not keep the half-finished reply, so it cannot continue it. Try again from the start instead.`);
      return;
    }
    // Sending clears the card (`turnStarted`); it stays when the message could not be sent.
    if (action === 'continue') return this.send(CONTINUE_TEXT);
    return this.retry();
  }

  private async setFileLinks(mode: FileLinkMode): Promise<void> {
    if (!FILE_LINK_MODES.includes(mode)) return;
    this.set({ fileLinks: mode });
    await this.host.updateConfig('fileLinks.open', mode);
  }

  /** `opencodeHub.fileLinks.open` changed in VS Code's settings. */
  onFileLinksConfigChanged(): void {
    this.set({ fileLinks: fileLinkMode(this.host.config<string>('fileLinks.open', 'side')) });
  }

  /** Recompute the attention list and everything that shows it. */
  private attentionChanged(signal?: AttentionSignal): void {
    this.cancel('attention');
    const titleOf = (engine: EngineId, sessionId: string) => this.titleOf(engine, sessionId);
    const items = withMarks(this.attention.items(titleOf), this.marks.marks, titleOf);
    // A session of another engine is named by that engine's history.
    if (this.othersFor !== this.state.engine && !this.starting && items.some((i) => i.engine !== this.state.engine && !titleOf(i.engine, i.sessionId))) void this.loadOtherSessions().then(() => this.othersFor && !this.disposed && this.attentionChanged());
    // A session on hold is out of the badges until it is taken back: holding one changes what is shown too.
    const shown = counted(notHeld(items, this.marks.marks), this.state.notify);
    const wire = JSON.stringify([items, shown.length]);
    if (wire !== this.lastAttention) {
      this.lastAttention = wire;
      this.set({ attention: items });
      this.host.showAttention(shown, items.filter((i) => i.kind === 'waiting'));
      this.debounce('attentionSave', 1000, () => void this.host.state.update(UNSEEN_KEY, this.attention.unseen()));
    }
    if (signal) this.queueAlert(signal);
    this.checkSeen();
  }

  /** The session is in front of the user: chat visible, window focused, that session open. */
  private onScreen(engine: EngineId, sessionId: string): boolean {
    const p = this.host.presence();
    return p.visible && p.focused && engine === this.state.engine && sessionId === this.state.sessionId;
  }

  /** The chat was shown or hidden, or the window gained or lost the focus. */
  presenceChanged(): void {
    const { focused } = this.host.presence();
    // Answered in another window meanwhile: the name is there too.
    if (focused !== this.state.windowFocused) this.set({ windowFocused: focused, yourName: this.yourName.view() });
    this.checkSeen();
    this.dictation.presenceChanged(this.host.presence().visible);
    if (this.host.presence().visible) this.elsewhere.changed();
  }

  /** A finished session that stays on screen for a moment counts as seen. */
  private checkSeen(): void {
    const sessionId = this.state.sessionId;
    const engine = this.state.engine;
    if (!sessionId || !this.attention.endedUnseen(engine, sessionId) || !this.onScreen(engine, sessionId)) return this.cancel('seen');
    if (this.timers.has('seen')) return;
    this.debounce('seen', this.seenAfterMs, () => {
      if (this.onScreen(engine, sessionId) && this.attention.markSeen(engine, sessionId)) this.attentionChanged();
    });
  }

  private queueAlert(signal: AttentionSignal): void {
    const level = this.state.notify.levels[signal.event];
    if (!atLeast(level, 'vscode')) return;
    if (this.onScreen(signal.engine, signal.sessionId)) return;
    this.pendingAlerts = [...this.pendingAlerts.filter((a) => a.engine !== signal.engine || a.sessionId !== signal.sessionId), signal];
    if (!this.timers.has('alerts')) this.debounce('alerts', this.alertGroupMs, () => this.flushAlerts());
  }

  /** Signals that came close together are told as one notification. */
  private flushAlerts(): void {
    const items = this.state.attention;
    const due = this.pendingAlerts.filter((a) => items.some((i) => i.engine === a.engine && i.sessionId === a.sessionId && i.kind !== 'working' && i.kind !== 'waiting') && !this.onScreen(a.engine, a.sessionId));
    this.pendingAlerts = [];
    if (!due.length) return;
    const level = due.some((a) => this.state.notify.levels[a.event] === 'desktop') ? 'desktop' : 'vscode';
    const first = due[0];
    const item = items.find((i) => i.engine === first.engine && i.sessionId === first.sessionId);
    const waiting = due.filter((a) => a.event === 'approval' || a.event === 'question').length;
    const alert: AttentionAlert =
      due.length === 1 && item
        ? { level, event: first.event, engine: first.engine, sessionId: first.sessionId, title: first.event === 'finished' ? `${item.title} finished` : first.event === 'failed' ? `${item.title} stopped` : `${item.title} needs you`, text: item.text }
        : { level, event: first.event, engine: first.engine, sessionId: first.sessionId, title: waiting ? `${due.length} sessions need you` : `${due.length} sessions finished`, text: due.map((a) => items.find((i) => i.engine === a.engine && i.sessionId === a.sessionId)?.title ?? 'A session').join(', ') };
    this.host.alert(alert);
    if (this.state.notify.sound) this.host.post({ type: 'chime' });
  }

  /** Deny or allow once a short command of another session, from the banner. */
  private async attentionReply(requestId: string, reply: 'once' | 'reject'): Promise<void> {
    if (reply !== 'once' && reply !== 'reject') return;
    const found = this.attention.permission(requestId);
    if (!found) return this.notify('info', 'That request was already answered.');
    // Only what the banner offered may be approved from it; anything else needs the full card.
    if (reply === 'once' && !quickCommand(found.request)) return this.notify('warn', 'Open the session to answer this request.');
    const engine = this.engines.get(found.engine);
    if (!engine?.replyPermission) return;
    this.attention.resolve(requestId);
    this.attentionChanged();
    this.syncRequests();
    await this.guard('Could not answer the permission request', () => this.replyTo(engine, found.request.sessionId, requestId, reply));
    if (reply === 'reject') this.noteDenied(found.engine, found.request);
  }

  private noteDenied(engine: EngineId, req: PermissionRequest): void {
    const command = commandOf(req.kind, req.detail);
    if (command) void this.aids.learning.denied(engine, req.sessionId, command).catch((err) => this.host.log.warn(`Learning: ${errorMessage(err)}`));
  }

  /** Open the next session that needs the user (the status bar item, the command). */
  async nextAttention(): Promise<void> {
    const list = counted(this.state.attention, this.state.notify);
    const next = list.find((i) => !(i.engine === this.state.engine && i.sessionId === this.state.sessionId)) ?? list[0];
    if (!next) return this.notify('info', 'No session needs you right now.');
    await this.host.focusView();
    if (!(next.engine === this.state.engine && next.sessionId === this.state.sessionId)) await this.openAnySession(next.sessionId, next.engine);
  }

  private async setNotify(msg: { levels?: Partial<NotifySettings['levels']>; sound?: boolean; badgeUnseen?: boolean }): Promise<void> {
    for (const event of ATTENTION_EVENTS) {
      const level = msg.levels?.[event];
      if (level !== undefined) await this.host.updateConfig(`notifications.${event}`, notifyLevel(level, DEFAULT_NOTIFY.levels[event]));
    }
    if (typeof msg.sound === 'boolean') await this.host.updateConfig('notifications.sound', msg.sound);
    if (typeof msg.badgeUnseen === 'boolean') await this.host.updateConfig('notifications.badgeUnseen', msg.badgeUnseen);
    this.onNotifyConfigChanged();
  }

  /** "Send a test notification": shows how each enabled kind of notification looks here. */
  private testNotification(): void {
    const sessionId = this.state.sessionId ?? '';
    this.host.alert({ level: 'desktop', event: 'approval', engine: this.state.engine, sessionId, title: 'OpenHub test notification', text: 'This is how OpenHub tells you a session needs you.', test: true });
    if (this.state.notify.sound) this.host.post({ type: 'chime' });
  }

  /**
   * The chat came into view, or the window got the focus back (for example after signing in
   * in the browser or a terminal): check the sign-in again, at most every few seconds.
   */
  onShown(): void {
    this.uncommitted?.shown();
    this.recheckModels(this.catalogMaxAgeMs);
    if (!this.engine.account || this.engine.status().state !== 'ready' || this.signInPending) return;
    if (Date.now() - this.lastAuthCheck < 10_000) return;
    this.lastAuthCheck = Date.now();
    void this.refreshAuth();
  }

  /** The model picker was opened: make sure what it shows is current. */
  modelsShown(): void {
    this.recheckModels(this.modelCheckIntervalMs);
  }

  /**
   * New models appear without an update of the extension, because every list comes from the
   * engine: the CLI's list for the account, opencode's catalogue, a provider's `/models`,
   * VS Code's model API. This asks the engine again (unless it was asked within `minAgeMs`)
   * so that a window left open for days does not keep showing last week's list.
   */
  private recheckModels(minAgeMs: number): void {
    const engine = this.engine;
    if (!this.host.workspaceTrusted() || engine.status().state !== 'ready') return;
    // A list that is missing is asked for whenever somebody looks, not only when it has aged.
    const missing = !this.hasModels() && !this.state.loading && !this.timers.has('catalog-retry');
    if (Date.now() - this.lastModelCheck < minAgeMs && !missing) return;
    if (missing) this.catalogRetries.failed = 0;
    this.lastModelCheck = Date.now();
    // Engines that keep their own copy re-ask in the background and report a change; the others answer live.
    engine.refreshModels?.();
    this.debounce('catalog', 100, () => void this.refreshCatalog());
  }

  /** The list of extra models in settings changed. */
  onModelsConfigChanged(): void {
    this.debounce('catalog', 200, () => void this.refreshCatalog());
  }

  private pushUsage(): void {
    this.set({
      usage: this.ledger.summary(40),
      sessionUsage: this.state.sessionId ? this.ledger.sessionUsage(this.state.engine, this.state.sessionId) : undefined,
    });
  }

  /* --------------------------------------------------------------- events */

  /** When each session was created, as its engine told (a fork's messages can arrive before the list is read again). */
  private readonly sessionBorn = new Map<string, number>();

  /**
   * Whether a reply came into its session with a fork. opencode copies the replies of the original
   * with their token counts; they were paid for, and counted, once already. A copy keeps the time
   * it was written at, so it is older than the session it is in.
   */
  private copiedByFork(engine: EngineId, sessionId: string, createdAt: number | undefined): boolean {
    if (createdAt === undefined) return false;
    const born = this.sessionBorn.get(`${engine}|${sessionId}`) ?? [...this.state.sessions, ...this.state.otherSessions].find((s) => s.engine === engine && s.id === sessionId)?.createdAt;
    return born !== undefined && createdAt < born;
  }

  private onEngineEvent(engineId: EngineId, event: EngineEvent): void {
    // The runs of a skill's test are in no list, and nobody is asked about them.
    if (this.aids?.tests.onEvent(engineId, event)) return;
    // Comparisons and worktree sessions follow their sessions whichever one is on screen.
    if (event.type === 'session.status' && event.activity === 'idle') {
      this.comparer.onEvent(engineId, event);
      if (this.worktrees.of(engineId, event.sessionId)) void this.worktrees.turnEnded(engineId, event.sessionId);
    }
    if (event.type === 'steer.returned') {
      this.unsteer(event.ids, 'front');
      return;
    }
    if (event.type === 'session.updated') this.sessionBorn.set(`${engineId}|${event.session.id}`, event.session.createdAt);
    if (event.type === 'session.deleted') {
      this.sessionBorn.delete(`${engineId}|${event.sessionId}`);
      this.tasks.forget(engineId, event.sessionId);
    }
    // Also from an engine the user has left: it says when the loading is over.
    if (event.type === 'model.loading') return this.set({ modelLoading: event.model });
    if (event.type === 'usage') {
      const title = engineId === this.state.engine ? this.state.sessions.find((s) => s.id === event.sessionId)?.title : undefined;
      if (this.copiedByFork(engineId, event.sessionId, event.createdAt)) return;
      this.ledger.record({ engine: engineId, sessionId: event.sessionId, messageId: event.messageId, model: event.model, usage: event.usage, sessionTitle: title });
      return;
    }
    if (event.type === 'engine.status') {
      const before = this.state.engines.find((s) => s.engine === engineId);
      this.set({ engines: this.state.engines.map((s) => (s.engine === engineId ? event.status : s)) });
      // A reconnect of the active engine: reload what may have changed while we were away.
      if (engineId === this.state.engine && event.status.state === 'ready' && before?.state === 'ready' && !this.state.loading) {
        this.debounce('resync', 300, () => void this.resync());
      }
      if (event.status.state === 'unavailable' && before?.state === 'ready') {
        this.attention.engineStopped(engineId);
        this.marks.engineStopped(engineId);
        this.attentionChanged();
      }
      if (engineId === this.state.engine && event.status.state === 'unavailable' && before?.state === 'ready') {
        this.set({ activity: 'idle', activityDetail: undefined });
        this.notify('error', event.status.detail ?? `${ENGINE_LABELS[engineId]} stopped.`);
      }
      return;
    }
    if (event.type === 'session.updated') this.ledger.setSessionTitle(engineId, event.session.id, event.session.title);
    // Naming a new session follows its engine's events whichever session is on screen.
    if (event.type === 'session.updated') this.namer.sessionUpdated(engineId, event.session);
    else if (event.type === 'session.deleted') this.namer.sessionDeleted(engineId, event.sessionId);
    else if (event.type === 'session.status') this.namer.sessionStatus(engineId, event.sessionId, event.activity);
    if ((event.type === 'session.updated' || event.type === 'session.deleted') && engineId !== this.state.engine && this.othersFor) this.debounce('otherSessions', 500, () => void this.refreshOtherSessions());
    if (event.type === 'question.asked' && event.request.plan) this.planProposed(engineId, event.request);
    else if (event.type === 'question.resolved') this.planResolved(engineId, event.sessionId, event.requestId);
    // Protected files are answered by OpenHub itself; a dangerous command gets `danger` and is always asked about.
    if (event.type === 'permission.asked') {
      const answer = this.guardKeeper.permission(engineId, event.request);
      if (answer) {
        void this.replyTo(this.engines.get(engineId), event.request.sessionId, event.request.id, answer).catch((e) => this.host.log.warn(`protected files: ${errorMessage(e)}`));
        return;
      }
    }
    this.guardKeeper.event(engineId, event);
    // Auto mode: approve right away, for any engine and session (engines that ask in-process do this themselves).
    if (event.type === 'permission.asked' && this.state.approvals === 'auto' && !event.request.danger && !event.request.outside && !event.request.careful) {
      const engine = this.engines.get(engineId);
      this.host.log.info(`Auto-approved: ${event.request.title}`);
      void this.replyTo(engine, event.request.sessionId, event.request.id, 'once').catch((e) => this.host.log.warn(`auto-approve: ${errorMessage(e)}`));
      return;
    }
    this.trackAttention(engineId, event);
    if (event.type === 'turn.refused') return this.messageRefused(engineId, event.sessionId);
    if (engineId !== this.state.engine) return;
    // Only what the open session says counts as a sign of life: other sessions may be busy too.
    if ('sessionId' in event && event.sessionId === this.state.sessionId) {
      this.lastEngineEvent = Date.now();
      if (event.type === 'session.status') this.lastStatusEvent = this.lastEngineEvent;
    }

    if (this.turnTimer.watching(engineId, 'sessionId' in event ? event.sessionId : event.type === 'message.updated' ? event.message.sessionId : undefined)) this.timeEvent(engineId, event);

    switch (event.type) {
      case 'session.updated': {
        if (event.session.parentId) return;
        const others = this.state.sessions.filter((s) => s.id !== event.session.id);
        this.set({ sessions: [event.session, ...others].sort((a, b) => b.updatedAt - a.updatedAt) });
        return;
      }
      case 'session.deleted': {
        void this.copies.forget(engineId, this.host.cwd(), event.sessionId);
        const patch: Partial<ViewState> = { sessions: this.state.sessions.filter((s) => s.id !== event.sessionId) };
        if (this.state.sessionId === event.sessionId) Object.assign(patch, { sessionId: undefined, messages: [], permissions: [], questions: [], activity: 'idle', sessionUsage: undefined });
        this.set(patch);
        return;
      }
      case 'session.status': {
        // A turn of a session that is not on screen ended: keep what it changed all the same.
        if (event.activity === 'idle' && (event.sessionId !== this.state.sessionId || engineId !== this.state.engine)) void this.changeTracker.end(engineId, event.sessionId, () => this.engines.get(engineId)!.getMessages(event.sessionId));
        if (event.sessionId !== this.state.sessionId) return;
        // Idle with agents of the turn still at work: the turn goes on until they have reported
        // (see `waitingForAgents`). Stop always ends it.
        if (event.activity === 'idle' && this.state.activity !== 'idle' && !this.stopRequested && !event.final && agentsAtWork(this.state.messages)) {
          this.waitingForAgents = event.sessionId;
          if (this.state.agentsWaitingSince === undefined) this.set({ agentsWaitingSince: Date.now() });
          return;
        }
        this.waitingForAgents = undefined;
        // The model answers again (an agent's report woke it): the turn no longer only waits.
        if (this.state.agentsWaitingSince !== undefined && event.activity !== 'idle') this.set({ agentsWaitingSince: undefined });
        const ended = this.state.activity !== 'idle' && event.activity === 'idle';
        const last = this.state.messages[this.state.messages.length - 1];
        // A turn that was stopped, or ended in an error, can be sent again with one click.
        const canRetry = ended ? this.stopRequested || (last?.role === 'assistant' && !!last.error) : event.activity === 'idle' ? this.state.canRetry : false;
        // Messages queued behind a reply the user stopped wait for the user: stop means stop.
        // Unless the reply was stopped to send one of them ("Stop and send"): then the queue goes on.
        if (ended && this.stopRequested && !this.state.scheduled.some((m) => m.afterStop)) this.holdDue('You stopped the reply it was waiting for.');
        const how = { stopped: this.stopRequested, error: (last?.role === 'assistant' ? last.error : undefined) ?? this.turnError };
        if (ended) this.nextTasks.turnEnded(engineId, event.sessionId, this.stopRequested);
        if (ended) this.workflow.turnEnded(engineId, event.sessionId, { stopped: this.stopRequested, error: last?.role === 'assistant' ? last.error : undefined });
        if (ended) this.tools.turnEnded(engineId, event.sessionId, this.state.messages, { stopped: this.stopRequested, error: (last?.role === 'assistant' ? last.error : undefined) ?? this.turnError });
        if (event.activity === 'retry') this.tools.backup.failed(engineId, event.sessionId, event.detail, true);
        if (ended) this.stopRequested = false;
        this.set({ activity: event.activity, activityDetail: event.detail, canRetry });
        if (event.activity !== 'idle' && !this.timers.has('activity')) this.watchActivity();
        if (ended) this.debounce('sendLater', 500, () => void this.deliverDue());
        if (ended) this.debounce('lastChat', 1000, () => this.keepLastChat());
        // A steering message the engine took but has not shown yet is still the engine's: it is not sent twice.
        if (ended && this.state.steering.some((m) => m.sessionId === event.sessionId)) {
          const sid = event.sessionId;
          this.debounce('steerLeft', 3000, () => this.unsteer(this.state.steering.filter((m) => m.sessionId === sid).map((m) => m.id), 'drop'));
        }
        if (ended) {
          const changes = this.changeTracker.end(engineId, event.sessionId, async () => this.state.messages);
          void this.aids.turnEnded(engineId, event.sessionId, how, changes).catch((err) => this.host.log.warn(`After the reply: ${errorMessage(err)}`));
        }
        if (ended) void this.git.turnEnded(engineId, event.sessionId, this.state.messages).catch((err) => this.host.log.warn(`AI co-author check: ${err instanceof Error ? err.message : String(err)}`));
        if (ended && !canRetry) this.planFromAnswer(engineId, event.sessionId);
        // Sent back for revision, and the turn ended without a new version: there is nothing left to decide.
        // (Its next plan still counts on from this one's version.)
        const revising = this.planOf(engineId, event.sessionId);
        if (ended && revising?.status === 'revising') {
          this.planRevisions.set(`${engineId}|${event.sessionId}`, revising.revision);
          this.storePlan(engineId, event.sessionId, undefined);
        }
        // A failed reply may mean the login expired: show the sign-in prompt if so.
        if (ended && last?.role === 'assistant' && last.error && this.engine.account) void this.refreshAuth();
        // A long-lived window: look for new models now and then, when a reply has just finished.
        if (ended) this.recheckModels(this.catalogMaxAgeMs);
        return;
      }
      case 'message.updated':
      case 'message.removed':
      case 'part.updated':
      case 'part.delta':
      case 'part.removed': {
        if (!this.state.sessionId) return;
        const next = applyMessageEvent(this.state.messages, event, this.state.sessionId);
        if (next === this.state.messages) return;
        // Streaming updates go to the webview as events (cheap); it runs the same reducer.
        this.state = { ...this.state, messages: next };
        if (this.webviewReady) this.queueEvent(event);
        this.designs.changed();
        if (this.agentsTab && !this.agentsTab.closed) this.debounce('agentsTab', 200, () => this.pushAgents());
        if (event.type === 'message.updated' || event.type === 'part.updated') {
          const id = event.type === 'message.updated' ? event.message.id : event.messageId;
          const message = (event.type === 'message.updated' && event.message.steered) || this.state.steering.length || this.ownNotes.size ? next.find((m) => m.id === id) : undefined;
          if (message) this.noteSteered(message);
        }
        this.aids.onEvent(event);
        if (event.type === 'part.updated' || event.type === 'message.updated') this.tasks.watch();
        if (this.waitingForAgents === this.state.sessionId && !agentsAtWork(next)) this.debounce('agentsDone', this.agentReportMs, () => this.endWaitingForAgents());
        // The user's message that started the running turn: what a reload would key the turn's changes by.
        if (event.type === 'message.updated' && event.message.role === 'user' && !event.message.id.startsWith('local_')) this.marks.noteTurn(engineId, event.message.sessionId, { messageId: event.message.id });
        return;
      }
      case 'permission.asked':
      case 'permission.resolved':
      case 'question.asked':
      case 'question.resolved':
        // Only the open session's requests are shown as cards; the others wait in the banner.
        this.syncRequests();
        return;
      case 'background.ended':
        this.tasks.ended(engineId, event.sessionId, event.task);
        return;
      case 'background.changed':
        // Only the open session's background work is shown in the chat; the others have their row in History.
        if (event.sessionId === this.state.sessionId) this.set({ background: { tasks: event.tasks, ...(event.replyEndedAt !== undefined ? { replyEndedAt: event.replyEndedAt } : {}) } });
        return;
      case 'mcp.changed':
        this.debounce('mcp', 300, () => void this.refreshMcp());
        return;
      case 'catalog.changed':
        this.debounce('catalog', 500, () => void this.refreshCatalog());
        return;
      case 'error':
        if (!event.sessionId || event.sessionId === this.state.sessionId) {
          // The whole message, stack and all, goes to the log; the chat shows what went wrong.
          this.host.log.debug(event.message);
          this.notify('error', withoutStack(event.message));
          if (event.sessionId) this.turnError = withoutStack(event.message);
          // An error can be the last thing an engine says about a message it refused: check that the reply is really still running.
          if (this.state.activity !== 'idle') this.debounce('activityError', this.errorCheckMs, () => void this.reconcileActivity());
        }
        return;
      default:
        return;
    }
  }

  private async resync(): Promise<void> {
    await Promise.all([this.refreshCatalog(), this.refreshMcp(), this.refreshSessions()]);
    if (this.state.sessionId) await this.openSession(this.state.sessionId);
  }

  /* ------------------------------------------------------------- sessions */

  async openSession(sessionId: string): Promise<void> {
    const engine = this.engine;
    const messages = await this.guard('Could not load the session', () => engine.getMessages(sessionId));
    if (!messages || engine !== this.engine) return;
    const title = this.state.sessions.find((s) => s.id === sessionId)?.title;
    for (const m of messages) {
      if (m.role === 'assistant' && m.usage && m.model && !this.copiedByFork(engine.id, sessionId, m.createdAt)) {
        this.ledger.record({ engine: engine.id, sessionId, messageId: m.id, model: m.model, usage: m.usage, at: m.completedAt ?? m.createdAt, sessionTitle: title });
      }
    }
    const activity = (await engine.sessionActivity?.(sessionId).catch(() => 'idle' as const)) ?? 'idle';
    if (engine !== this.engine) return;
    // A turn a reload was thought to have cut off is still running (opencode's own server): no card.
    if (activity !== 'idle' && this.marks.of(engine.id, sessionId)?.stopped && !this.marks.hasTurn(engine.id, sessionId)) this.marks.clearStopped(engine.id, sessionId);
    this.set({
      sessionId,
      messages: this.withShellCards(messages, sessionId),
      activity,
      activityDetail: undefined,
      ...this.attention.requests(engine.id, sessionId),
      sessionUsage: this.ledger.sessionUsage(engine.id, sessionId),
    });
    this.lastEngineEvent = Date.now();
    this.watchActivity();
    this.checkSeen();
    this.comparer.publish();
    this.debounce('lastChat', 1000, () => this.keepLastChat());
    await this.host.state.update(`session.${engine.id}`, sessionId);
  }

  async newSession(): Promise<void> {
    // Sessions are created lazily on the first message, so "new" just clears the view.
    this.set({ sessionId: undefined, messages: [], permissions: [], questions: [], activity: 'idle', activityDetail: undefined, sessionUsage: undefined, attachments: [] });
    this.comparer.publish();
    await this.host.state.update(`session.${this.state.engine}`, undefined);
    this.host.post({ type: 'focusInput' });
    if (!this.starting) void this.loadOtherSessions();
  }

  private async ensureSession(firstMessage?: string): Promise<string | undefined> {
    if (this.state.sessionId) return this.state.sessionId;
    // "New session in a worktree": the worktree is named after the first message.
    const inWorktree = this.state.worktrees.next && this.state.worktrees.available;
    const session = inWorktree
      ? await this.guard('Could not start the session in a worktree', async () => {
          const made = await this.worktrees.createSession(this.engine, firstMessage);
          this.worktrees.setNext(false);
          return made.session;
        })
      : await this.guard('Could not create a session', () => this.engine.createSession());
    if (!session) return undefined;
    this.set({ sessionId: session.id, sessions: [session, ...this.state.sessions.filter((s) => s.id !== session.id)], messages: this.state.messages.filter((m) => m.id.startsWith('local_')) });
    await this.host.state.update(`session.${this.state.engine}`, session.id);
    return session.id;
  }

  async deleteSession(sessionId: string): Promise<void> {
    const s = this.state.sessions.find((x) => x.id === sessionId);
    if (!(await this.host.confirm(`Delete session "${s?.title ?? sessionId}"? This cannot be undone.`, 'Delete'))) return;
    await this.guard('Could not delete the session', () => this.engine.deleteSession(sessionId));
    void this.vault.sessionDeleted(`${this.state.engine}:${sessionId}`).catch(() => undefined);
    void this.aids.skills.forgetSession(this.state.engine, sessionId).catch(() => undefined);
    void this.aids.learning.forgetSession(this.state.engine, sessionId).catch(() => undefined);
    await this.refreshSessions();
    if (this.state.sessionId === sessionId) await this.newSession();
  }

  private async deleteOtherSession(engineId: EngineId, sessionId: string): Promise<void> {
    const engine = this.engines.get(engineId);
    const s = this.state.otherSessions.find((x) => x.id === sessionId);
    if (!engine || !(await this.host.confirm(`Delete session "${s?.title ?? sessionId}"? This cannot be undone.`, 'Delete'))) return;
    await this.guard('Could not delete the session', () => engine.deleteSession(sessionId));
    void this.vault.sessionDeleted(`${engineId}:${sessionId}`).catch(() => undefined);
    void this.aids.skills.forgetSession(engineId, sessionId).catch(() => undefined);
    void this.aids.learning.forgetSession(engineId, sessionId).catch(() => undefined);
    await this.refreshOtherSessions();
  }

  async pickSession(): Promise<void> {
    await this.host.focusView();
    this.openPanel('sessions');
  }

  /* -------------------------------------------------------------- engines */

  async setEngine(engine: EngineId): Promise<void> {
    if (!this.engines.has(engine) || engine === this.state.engine) return;
    this.resetCatalogRetries();
    // The engine left joins the others until their list is read again; the one picked leaves it.
    const others = this.othersFor ? [...this.state.sessions, ...this.state.otherSessions].filter((x) => x.engine !== engine && !x.parentId) : [];
    this.othersFor = undefined;
    this.set({ otherSessions: others.sort((a, b) => b.updatedAt - a.updatedAt).slice(0, 300), engine, capabilities: this.engines.get(engine)!.capabilities, sessions: [], sessionId: undefined, messages: [], permissions: [], questions: [], providers: [], agents: [], mcp: [], modelList: { state: 'loading' }, model: undefined, effort: undefined, agent: undefined, activity: 'idle', sessionUsage: undefined, commands: mergeCommands([]), canRetry: false, recentModels: [], auth: undefined });
    this.stopSignInWait();
    this.stopInstallWait();
    await this.host.state.update('engine', engine);
    await this.activate();
    this.tools.prompt.engineChanged();
  }

  async pickEngine(): Promise<void> {
    const picked = await this.host.pick<EngineId>(
      // Engines that sign in with a subscription first; API keys (Direct BYOK) last.
      [...this.state.engines].sort((a, b) => ENGINE_ORDER.indexOf(a.engine) - ENGINE_ORDER.indexOf(b.engine)).map((s) => ({
        label: `${s.engine === this.state.engine ? '$(check) ' : ''}${ENGINE_LABELS[s.engine]}`,
        description: s.state === 'ready' ? `ready${s.version ? ` · v${s.version}` : ''}` : s.state === 'unavailable' ? 'not available' : '',
        detail: s.state === 'unavailable' ? s.detail : ENGINE_DETAILS[s.engine],
        value: s.engine,
      })),
      { title: 'OpenHub: Select Engine', placeholder: 'Which backend should answer in this workspace?' },
    );
    if (picked) await this.setEngine(picked);
  }

  async restartEngine(): Promise<void> {
    if (!this.host.workspaceTrusted()) return;
    const engine = this.engine;
    if ('invalidateModels' in engine && typeof engine.invalidateModels === 'function') (engine.invalidateModels as () => void)();
    this.set({ loading: true });
    this.cancelProviderSignIn();
    if (engine.id === 'opencode') this.opencodeCacheKept = this.opencodeCacheWanted();
    await engine.restart();
    await this.activate();
  }

  /** @param own the user picks it: `pickedModel` looks at newer ones then */
  async setModel(model: ModelRef, own = false): Promise<void> {
    const same = (m: ModelRef) => m.providerId === model.providerId && m.modelId === model.modelId;
    const recentModels = [model, ...this.state.recentModels.filter((m) => !same(m))].slice(0, MAX_RECENT_MODELS);
    this.set({ model, recentModels, effort: this.effortFor(this.state.engine, findModel(this.state.providers, model)) });
    await this.host.state.update(`model.${this.state.engine}`, model);
    await this.host.state.update(`recentModels.${this.state.engine}`, recentModels);
    if (!own) this.aids.newer.check();
  }

  /** The user chose this model themselves, with the newer ones in view. */
  private async pickedModel(model: ModelRef): Promise<void> {
    await this.setModel(model, true);
    await this.aids.newer.picked();
  }

  /** A model by its id or name, or a part of one. */
  private modelNamed(name: string): ModelInfo | undefined {
    const q = name.trim().toLowerCase();
    if (!q) return undefined;
    const all = this.state.providers.flatMap((p) => p.models);
    return all.find((m) => m.modelId.toLowerCase() === q || m.name.toLowerCase() === q || `${m.providerId}/${m.modelId}`.toLowerCase() === q) ?? all.find((m) => m.modelId.toLowerCase().includes(q) || m.name.toLowerCase().includes(q));
  }

  /** The model the chat is set to, with what its engine reports about it. */
  private currentModel(): ModelInfo | undefined {
    return findModel(this.state.providers, this.state.model);
  }

  /** The effort level saved for a model of an engine; undefined is the model's own default. */
  private effortFor(engine: EngineId, model: ModelInfo | undefined): string | undefined {
    return savedEffort(this.host.state.get<SavedEfforts>(`efforts.${engine}`), this.host.state.get<string>(`effort.${engine}`), model);
  }

  /** Choose how hard the model thinks; `undefined` goes back to the model's own default. */
  async setEffort(effort: string | undefined): Promise<void> {
    const model = this.currentModel();
    if (effort !== undefined && !model?.efforts?.some((e) => e.id === effort)) {
      this.notify('warn', model?.efforts?.length ? `${model.name} has no "${effort}" effort level. It has: ${model.efforts.map((e) => effortLabel(e.id)).join(', ')}.` : NO_EFFORT);
      return;
    }
    this.set({ effort });
    this.aids.newer.check();
    if (!model) return;
    const key = `efforts.${this.state.engine}`;
    await this.host.state.update(key, { ...this.host.state.get<SavedEfforts>(key), [effortKey(model)]: effort ?? null });
  }

  async pickModel(): Promise<void> {
    const items = this.state.providers.flatMap((p) => p.models.map((m) => ({ label: m.name, description: p.name, detail: m.contextWindow ? `${Math.round(m.contextWindow / 1000)}k context` : undefined, value: { providerId: m.providerId, modelId: m.modelId } as ModelRef })));
    if (items.length === 0) {
      const waiting = this.state.loading || this.state.modelList.state === 'loading' || this.state.modelList.state === 'checking';
      this.notify('warn', waiting ? `The models of ${ENGINE_LABELS[this.state.engine]} are still loading. Try again in a moment.` : 'No models available for this engine yet. Use /providers to connect one.');
      return;
    }
    const picked = await this.host.pick(items, { title: 'OpenHub: Select Model', placeholder: 'Model for this workspace' });
    if (picked) await this.pickedModel(picked);
  }

  async setAgent(agent: string): Promise<void> {
    this.set({ agent });
    await this.host.state.update(`agent.${this.state.engine}`, agent);
  }

  /* ---------------------------------------------------------- attachments */

  /** Where this runs, for reading what a drop names (see `droppedPath`). Read once. */
  private dropHost: Promise<DropHost> | undefined;
  private hostForDrops(): Promise<DropHost> {
    return (this.dropHost ??= (async () => {
      const wslDistro = process.platform === 'linux' ? process.env.WSL_DISTRO_NAME || undefined : undefined;
      const conf = wslDistro ? await fs.readFile('/etc/wsl.conf', 'utf8').catch(() => undefined) : undefined;
      return { platform: process.platform, wslDistro, wslRoot: wslDistro ? wslMountRoot(conf) : undefined };
    })());
  }

  /**
   * Attach files and folders by path. Commands give paths of this machine. A drop on the chat
   * gives whatever the machine with the window calls them (URIs, Windows paths in a WSL
   * window), and may carry the files' content too (`dropped`), which is used for a file that
   * cannot be read from here.
   */
  async addPaths(paths: string[], dropped: UploadedFile[] = []): Promise<void> {
    const cwd = this.host.cwd();
    const host = await this.hostForDrops();
    const added: Attachment[] = [];
    const unread: string[] = [];
    const seen = new Set<string>();
    for (const raw of paths) {
      const p = droppedPath(raw, host);
      // A drop from VS Code names each file twice, as a path and as a URI.
      if (p && (seen.has(p) || this.state.attachments.some((a) => a.path === p && !a.range))) continue;
      if (p) seen.add(p);
      try {
        if (!p) throw new Error('not a path of this machine');
        const st = await fs.stat(p);
        const rel = cwd ? path.relative(cwd, p) : '';
        const name = rel && !rel.startsWith('..') && !path.isAbsolute(rel) ? rel.split(path.sep).join('/') : path.basename(p);
        if (st.isDirectory()) {
          added.push({ id: newId('att'), kind: 'file', name: name + '/', mime: 'application/x-directory', path: p });
          continue;
        }
        added.push({ id: newId('att'), ...(await attachmentOf(p, name)) });
      } catch (err) {
        // Not readable from where the extension runs: the content the drop carried will do.
        const name = droppedName(raw);
        const i = dropped.findIndex((a) => a.name === name);
        if (i !== -1) added.push(...(await this.keepFiles(dropped.splice(i, 1))));
        else if (!seen.has(`name:${name}`)) unread.push(p ? `${name}: ${errorMessage(err)}` : name);
        seen.add(`name:${name}`);
      }
    }
    // A file named twice by the drop, once readable and once not, was attached.
    const names = new Set(added.map((a) => (a.path ? path.basename(a.path) : a.name)));
    const failed = unread.filter((u) => !names.has(u.split(': ')[0]));
    if (failed.length) this.notify('warn', `Could not attach ${failed.join(', ')}. ${host.wslDistro ? 'This window runs in WSL and the file could not be read from there. ' : ''}Use + and "Attach file" instead.`);
    // Content the drop carried is held to the same rule as a pasted image.
    this.attach(added, (a) => !this.attachedFiles?.has(a.path ?? ''));
  }

  private attach(added: Attachment[], imageAnyway: (a: Attachment) => boolean = () => false): void {
    const keep = this.state.capabilities.images ? added : added.filter((a) => !isImageMime(a.mime) || imageAnyway(a));
    if (keep.length < added.length) this.notify('warn', `${ENGINE_LABELS[this.state.engine]} does not accept images.`);
    if (keep.length) this.set({ attachments: [...this.state.attachments, ...keep] });
  }

  /**
   * Files that came as content: chosen in the computer's file window, dropped from outside VS Code
   * or pasted. They are written next to the engines first, so the attachment names a file that
   * exists where the agent runs, whatever machine the window is on (WSL, SSH, a container).
   */
  async addFiles(files: UploadedFile[]): Promise<void> {
    this.attach((await this.keepFiles(files)).filter((a) => !this.state.attachments.some((x) => x.path === a.path)));
  }

  private async keepFiles(files: UploadedFile[]): Promise<Attachment[]> {
    const out: Attachment[] = [];
    for (const f of files) {
      const bytes = bytesOf(f?.data);
      const name = safeFileName(String(f?.name ?? ''));
      try {
        if (!bytes) throw new Error('its content did not arrive');
        if (bytes.length > MAX_UPLOAD_BYTES) throw new Error(`it is larger than ${fileSize(MAX_UPLOAD_BYTES)}`);
        if (!this.attachedFiles) throw new Error('OpenHub has no folder of its own here');
        const file = await this.attachedFiles.keep(name, bytes);
        out.push({ id: newId('att'), ...(await attachmentOf(file, name, { kept: true })) });
      } catch (err) {
        this.notify('warn', `${name} was not attached: ${errorMessage(err)}.`);
      }
    }
    return out;
  }

  /** Where the files sent with a message are, for a click on them later: opencode keeps their text, not their place. */
  private rememberSent(sessionId: string, attachments: Attachment[]): void {
    this.careful.attached(this.state.engine, sessionId, attachments);
    const files = attachments.filter((a) => a.fileType && a.path);
    if (!files.length) return;
    const all = { ...this.host.state.get<Record<string, string>>('sentFiles') };
    for (const a of files) {
      const key = `${sessionId}\n${a.name}`;
      delete all[key];
      all[key] = a.path!;
    }
    void this.host.state.update('sentFiles', Object.fromEntries(Object.entries(all).slice(-300)));
  }

  /** A click on an attached file, before it is sent or in the message it went with. */
  private async previewFile(m: { key: string; id?: string; name: string; path?: string; sessionId?: string }): Promise<void> {
    const reader = shortModelName(this.currentModel()?.name ?? 'The model');
    const a = m.id ? this.state.attachments.find((x) => x.id === m.id) : undefined;
    const file = this.fileOf(m, a);
    const name = String(m.name).split(/[\\/]/).filter(Boolean).pop() ?? '';
    const preview: FilePreview = await (file ? previewOf(file, name, reader) : Promise.resolve(a ? { ...previewOfContent(a), name } : { name, type: fileTypeOf(name), note: 'This file is not kept on this computer any more.' })).catch((err) => ({ name, type: fileTypeOf(name), note: `It could not be opened: ${errorMessage(err)}` }));
    this.host.post({ type: 'filePreview', key: m.key, preview });
  }

  /** Where a file is that a chip or a row names; undefined when only its content is known. */
  private fileOf(m: { name: string; path?: string; sessionId?: string }, a: Attachment | undefined): string | undefined {
    if (a) return a.range ? undefined : a.path;
    // A changed file is named by its place in the folder the session works in.
    if (m.path) return path.isAbsolute(m.path) ? m.path : path.join(this.workFolder(this.state.engine, this.state.sessionId) ?? '', m.path);
    return this.host.state.get<Record<string, string>>('sentFiles')?.[`${m.sessionId}\n${m.name}`];
  }

  /** "Download" of a table: a CSV or an Excel file where the user says. */
  private async saveTable(m: Extract<WebviewToHost, { type: 'saveTable' }>): Promise<void> {
    const from = m.file;
    const a = from?.id ? this.state.attachments.find((x) => x.id === from.id) : undefined;
    const rows = from ? await tableOf(this.fileOf(from, a), String(from.name), a?.text, Number(from.sheet) || 0) : cellRows(m.rows);
    if (!rows?.length) return this.notify('warn', 'This table is not there any more.');
    const name = fileNameOf(from ? path.parse(path.basename(String(from.name))).name : m.name, 'table');
    if (m.format === 'xlsx') await this.host.saveImage(`${name}.xlsx`, writeXlsx(rows));
    // The mark at the start tells Excel that accents and other letters are UTF-8.
    else await this.host.saveText(`${name}.csv`, `\uFEFF${toCsv(rows)}`);
  }

  /** The editor's active file changed (or its selection did). Shown as a one-click chip. */
  setActiveFile(file: ViewState['activeFile']): void {
    const a = this.state.activeFile;
    if (a?.path === file?.path && a?.selection?.startLine === file?.selection?.startLine && a?.selection?.endLine === file?.selection?.endLine) return;
    this.set({ activeFile: file });
  }

  /** Attach the file open in the editor, or just its selected lines. */
  async addActiveFile(): Promise<void> {
    const att = this.host.activeFileAttachment();
    if (!att) return this.notify('info', 'Open a file in the editor first.');
    if (att.kind === 'selection') return this.addAttachment(att);
    if (att.path) return this.addPaths([att.path]);
  }

  addAttachment(attachment: Attachment): void {
    if (isImageMime(attachment.mime) && !this.state.capabilities.images) {
      this.notify('warn', `${ENGINE_LABELS[this.state.engine]} does not accept images.`);
      return;
    }
    this.set({ attachments: [...this.state.attachments, { ...attachment, id: attachment.id || newId('att') }] });
  }

  /**
   * Add a condensed copy of another session to the next message, so a new chat can build on
   * an old one. Nothing is carried over unless the user asks for it here.
   */
  async attachSession(sessionId: string, engineId: EngineId = this.state.engine, omit?: string): Promise<void> {
    const engine = this.engines.get(engineId);
    if (!engine) return;
    if (engineId === this.state.engine && sessionId === this.state.sessionId) return this.notify('info', 'That is the session you are in: the model already has it.');
    // A session of another project is read where it is; it is not opened in this one.
    const elsewhere = this.otherProjectSession(engineId, sessionId);
    const info = elsewhere ?? [...this.state.sessions, ...this.state.otherSessions].find((x) => x.id === sessionId && x.engine === engineId);
    const read = await this.guard('Could not read that session', () => (elsewhere && engine.peekMessages ? engine.peekMessages(elsewhere) : engine.getMessages(sessionId)));
    if (!read) return;
    const messages = omit ? read.filter((m) => m.id !== omit) : read;
    // Only the message that is sent again: there is nothing else to carry over.
    if (omit && !messages.some((m) => m.role === 'user' && !m.id.startsWith('local_'))) return;
    const title = info?.title ?? 'Earlier session';
    const digest = sessionDigest(title, ENGINE_LABELS[engineId], messages);
    if (digest.total === 0) return this.notify('warn', `"${title}" has no messages to carry over.`);
    this.addAttachment({ id: '', kind: 'file', name: `Session: ${title}`, mime: 'text/markdown', text: digest.text, size: digest.text.length });
    this.notify('info', `Added "${title}" as context for your next message${digest.included < digest.total ? ` (condensed: ${digest.included} of ${digest.total} messages)` : ''}.`);
  }

  /**
   * The buttons of the "Suggested next" card: start the task in a new session (same engine and
   * model, with a few lines about where it came from), send it here as the next message, or dismiss.
   */
  private async onSuggestion(id: string, action: 'new' | 'here' | 'dismiss'): Promise<void> {
    const task = this.state.suggestion;
    if (!task || task.id !== id) return;
    this.set({ suggestion: undefined });
    if (action === 'dismiss') return;
    if (action === 'here') return this.send(task.text);
    const turn = lastTurn(this.state.messages);
    const answer = turn ? ([...turn.replies].reverse().map(followUpText).find((t) => t.trim()) ?? '') : '';
    const title = this.state.sessions.find((s) => s.id === task.sessionId)?.title;
    const text = turn ? handoffMessage(task.text, { title, user: cleanMessageText(followUpText(turn.user)), answer }) : task.text;
    // Same engine and model; attachments waiting in the box are not carried over.
    await this.newSession();
    await this.send(text);
  }

  /** `/context`: choose a saved session, from any engine, to carry into this chat. */
  async pickSessionContext(query = ''): Promise<void> {
    await this.loadOtherSessions();
    await this.refreshOtherSessions().catch(() => undefined);
    const all = [...this.state.sessions, ...this.state.otherSessions].filter((x) => !(x.engine === this.state.engine && x.id === this.state.sessionId)).sort((a, b) => b.updatedAt - a.updatedAt);
    if (all.length === 0) return query ? this.notify('info', 'There is no other saved session to bring in yet.') : this.tools.prompt.open();
    const q = query.toLowerCase();
    const matches = q ? all.filter((x) => x.title.toLowerCase().includes(q)) : [];
    const SIZE = 'size' as const;
    const chosen = matches.length === 1 ? matches[0] : await this.host.pick<SessionInfo | typeof SIZE>([{ label: 'What is slowing my replies', description: 'What is sent before your first message', value: SIZE }, ...all.map((x) => ({ label: x.title, description: ENGINE_LABELS[x.engine], detail: new Date(x.updatedAt).toLocaleString(), value: x }))], { title: 'OpenHub: Context', placeholder: 'Pick a session: a condensed copy is attached to your next message' });
    if (chosen === SIZE) return this.tools.prompt.open();
    if (chosen) await this.attachSession(chosen.id, chosen.engine);
  }

  /**
   * `/attach` and the command: the chat opens the computer's own file window. VS Code's dialog is
   * for a chat that may not (no click or key in it just now): in a WSL or SSH window that one only
   * shows the remote machine.
   */
  askForFiles(): void {
    this.host.post({ type: 'openFileWindow' });
  }

  async pickFiles(): Promise<void> {
    const files = await this.host.pickFiles();
    if (files.length) await this.addPaths(files);
  }

  /* ---------------------------------------------------------------- send */

  async send(rawText: string, decisions?: SecretDecision[]): Promise<void> {
    // `!command` runs in the user's shell, at once, whatever the engine is doing; `\!` sends a plain "!".
    const command = shellCommand(rawText);
    if (command !== undefined) {
      void this.runShellCommand(command, rawText);
      return;
    }
    rawText = unescapeBang(rawText);
    // A message sent while a reply is being written (or while another one is on its way to the
    // engine) is not refused: it waits its turn and goes out when the chat is free.
    const slash = parseSlash(rawText.trim());
    // A reply is being written in a terminal: the message waits for that one like it waits for ours.
    if (this.state.activity === 'idle' && !this.handing && !this.starting && (rawText.trim() || this.state.attachments.length) && !(slash && isBuiltin(slash.name)) && (await this.elsewhere.holdsNow())) return this.schedule(rawText, Date.now(), decisions);
    // While the engine starts (the last chat may be on screen already) it waits in the same way, once.
    if (this.starting && !(slash && isBuiltin(slash.name)) && this.host.workspaceTrusted()) {
      // Without a copy to show, it still belongs to the conversation that is about to open.
      const last = this.host.state.get<string>(`session.${this.state.engine}`);
      if (last && !this.state.sessionId) this.set({ sessionId: last });
      return this.schedule(rawText, Date.now(), decisions);
    }
    if ((this.state.activity !== 'idle' || this.handing) && !(slash && isBuiltin(slash.name)) && this.host.workspaceTrusted()) {
      // The engine may have finished without saying so: ask before making the message wait.
      if (!this.handing) await this.reconcileActivity();
      if (this.state.activity !== 'idle' || this.handing) return this.schedule(rawText, Date.now(), decisions);
    }
    // The secret check: what the user chose on the card is applied; anything else found is masked.
    if (!(slash && isBuiltin(slash.name)) && this.host.workspaceTrusted()) rawText = await this.checkOutbound(rawText, decisions);
    const failed = await this.trySend(rawText);
    if (!failed) return;
    this.notify(failed.level, failed.text);
    // The message box was emptied when the message left it: give the text back instead of losing it.
    if (rawText.trim()) this.host.post({ type: 'insertText', text: backToBox(rawText) });
  }

  /* ------------------------------------------------------ secrets and vault */

  /** `opencodeHub.secrets.*` now. */
  private secretOptions(): CheckOptions & { check: boolean } {
    const list = (k: string) => (this.host.config<unknown>(k, []) as unknown[]).filter((x): x is string => typeof x === 'string' && x.length > 0);
    return { deep: true, check: this.host.config<boolean>('secrets.check', true) !== false, extraPatterns: Array.isArray(this.host.config<unknown>('secrets.extraPatterns', [])) ? list('secrets.extraPatterns') : [], ignore: Array.isArray(this.host.config<unknown>('secrets.ignore', [])) ? list('secrets.ignore') : [], known: this.knownNow, allowed: this.allowedValues };
  }

  /** The same, for the check of what agents read: also when the check of messages is off. */
  checkOptions(): CheckOptions {
    return this.secretOptions();
  }

  /** Look again for secrets in the project's `.env` files (and the environment, once). */
  private refreshKnown(): void {
    if (this.host.config<boolean>('secrets.check', true) === false || !this.host.workspaceTrusted()) return;
    this.knownAt = Date.now();
    try {
      const now = this.known.read([this.host.cwd()].filter((d): d is string => !!d));
      if (now === this.knownNow) return;
      this.knownNow = now;
      this.set({ secrets: this.secretsView() });
    } catch (err) {
      this.host.log.warn(`Secret check: could not read the .env files: ${errorMessage(err)}`);
    }
  }

  /** "Not a secret" on the card: remembered in every project, as a hash with a salt of this computer's own. */
  private async allowValue(value: string): Promise<void> {
    const salt = this.allowedValues.salt || newId('salt');
    const add = hashValues(salt, [value]);
    if (this.allowedValues.hashes.includes(add.hashes[0])) return;
    const join = (a: readonly number[] | undefined, b: readonly number[] | undefined) => [...new Set([...(a ?? []), ...(b ?? [])])];
    this.allowedValues = { salt, hashes: [...this.allowedValues.hashes, ...add.hashes].slice(-1000), len: join(this.allowedValues.len, add.len), tags: join(this.allowedValues.tags, add.tags) };
    this.host.outputs?.forget(value);
    await (this.host.globalState ?? this.host.state).update(NOT_SECRET_KEY, this.allowedValues);
    this.set({ secrets: this.secretsView() });
  }

  /** A model of a provider that runs on this computer (a localhost address): its messages are not checked. */
  private isLocalModel(engine: EngineId, model: ModelRef | undefined, state: ViewState = this.state): boolean {
    if (!model || !state || engine !== state.engine) return false;
    return state.providers.find((p) => p.id === model.providerId)?.local === true;
  }

  private secretsView(state: ViewState = this.state): SecretsView {
    const o = this.secretOptions();
    const engine = this.engines.get(state.engine);
    return {
      check: o.check,
      extraPatterns: [...(o.extraPatterns ?? [])],
      ignore: [...(o.ignore ?? [])],
      known: o.known,
      allowed: o.allowed,
      local: this.isLocalModel(state.engine, state.model, state),
      save: engine?.vaultSupport?.() ?? { ok: true },
      saved: this.vault.view(),
      asks: [...this.vaultWaits.values()].map((w) => w.ask),
      ...this.keeper.view(),
    };
  }

  /** What the check of what agents read covers has changed, or a conversation's choice. */
  onOutputCheckChanged(): void {
    this.set({ secrets: this.secretsView() });
  }

  /** The secret settings changed. */
  onSecretsConfigChanged(): void {
    this.host.safety?.syncPushCheck();
    this.set({ secrets: this.secretsView() });
  }

  /** The check of a message that is sent now: the card's choices applied, the rest masked, saved secrets made ready. */
  private async checkOutbound(text: string, decisions: SecretDecision[] | undefined): Promise<string> {
    this.refreshKnown();
    const prepared = await this.prepare(text, decisions);
    if (prepared.attachments !== this.state.attachments) this.set({ attachments: prepared.attachments });
    return prepared.text;
  }

  /** A message of the box through the gate, with its attachments as they go out. `store`: see `SecretGate.prepare`. */
  private async prepare(text: string, chosen: SecretDecision[] | undefined, store?: string): Promise<{ text: string; attachments: Attachment[] }> {
    const { attachments, decisions, covered } = await this.keeper.outgoing(this.state.attachments, chosen);
    const p = await this.gate.prepare(this.state.engine, this.state.model, text, attachments, decisions, { ...(store ? { store } : {}), session: this.state.sessionId ? `${this.state.engine}:${this.state.sessionId}` : undefined });
    const masked = [...p.masked.map((m) => m.value), ...(decisions ?? []).filter((d) => d.action === 'mask' && d.value).map((d) => d.value)];
    if (p.masked.length || covered || chosen?.length || masked.length) this.keeper.sent({ masked: p.masked, covered }, chosen, masked);
    return this.checkPrepared({ ...p, masked: [] });
  }

  /** Tell what the check did that the user did not choose; get the engine ready for a secret just saved. */
  private async checkPrepared<T extends { text: string; attachments: Attachment[]; saved: string[]; masked: { kind: string }[]; problems: string[] }>(p: T): Promise<T> {
    if (p.masked.length) {
      const kinds = [...new Set(p.masked.map((m) => m.kind))];
      this.notify('info', `Took ${p.masked.length === 1 ? `a ${kinds[0]}` : `${p.masked.length} secrets (${kinds.join(', ')})`} out of the message before it was sent. To let the agent use one, save it in Saved secrets (/ → Options).`);
    }
    if (p.problems.length) this.notify('warn', `Could not save: ${p.problems.join(' ')} It was masked instead.`);
    if (p.saved.length) {
      if (!this.state.sessionId) this.pendingBind.push(...p.saved);
      // opencode starts its tools with its server: it starts again before this message goes out, and never
      // in the middle of a reply. Not waited for here: a reply may still run for long.
      void this.engine.vaultChanged?.().catch((err) => this.host.log.warn(`Saved secrets: ${errorMessage(err)}`));
    }
    return p;
  }

  /** The tools of OpenHub's own that an engine is offered now. */
  offeredTools(): string[] {
    return [...(this.vault.size > 0 ? VAULT_TOOLS.map((t) => t.name) : []), ...this.aids.tools.offered()];
  }

  /** A call of one of OpenHub's own tools from any engine (through the local channel, or Direct BYOK and Copilot directly). */
  vaultCall(caller: VaultCaller, tool: VaultTool | AgentTool, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    if (isAgentTool(tool)) return this.aids.tools.call(caller, tool, args, signal);
    return this.vaultBroker.call(caller, tool, args, signal);
  }

  /** Show an approval card for an agent's request with a saved secret, and wait for the answer. */
  private askVault(ask: VaultAsk, detail: { before?: string; body?: string }, signal: AbortSignal): Promise<'once' | 'deny'> {
    return new Promise((resolve) => {
      const done = (a: 'once' | 'deny') => {
        if (!this.vaultWaits.delete(ask.id)) return;
        signal.removeEventListener('abort', onAbort);
        this.set({ secrets: this.secretsView() });
        resolve(a);
      };
      const onAbort = () => done('deny');
      if (signal.aborted) return resolve('deny');
      signal.addEventListener('abort', onAbort);
      this.vaultWaits.set(ask.id, { ask, ...detail, done });
      this.set({ secrets: this.secretsView() });
      void this.host.focusView?.().catch?.(() => undefined);
    });
  }

  private async answerVault(id: string, answer: 'once' | 'deny' | 'see'): Promise<void> {
    const wait = this.vaultWaits.get(id);
    if (!wait) return;
    if (answer !== 'see') return wait.done(answer === 'once' ? 'once' : 'deny');
    const { ask, before, body } = wait;
    if (!body) return this.notify('info', 'This request has no body to show.');
    const pretty = (t: string) => {
      try {
        return JSON.stringify(JSON.parse(t), null, 2);
      } catch {
        return t;
      }
    };
    if (before !== undefined) await this.host.openDiff({ content: pretty(before), label: `${ask.site}${ask.path} (now)` }, { content: pretty(body), label: `${ask.site}${ask.path} (after the ${ask.method})` }, `${ask.method} ${ask.site}${ask.path}`);
    else await this.host.openText(pretty(body));
  }

  /** The Saved secrets panel's buttons. Values are typed into VS Code's password boxes, never into the chat. */
  private async vaultAction(action: 'copy' | 'replace' | 'remove' | 'add', name: string | undefined): Promise<void> {
    if (action === 'add') return this.addSecret();
    const entry = name ? this.vault.get(name) : undefined;
    if (!entry) return this.notify('warn', `There is no saved secret called ${name ?? '(none)'}.`);
    if (action === 'remove') {
      await this.vault.remove(entry.name);
      this.vaultBroker.forget(entry.name);
      return this.notify('info', `Removed ${entry.name}. No agent can use it any more.`);
    }
    if (action === 'replace') {
      const value = await this.host.input({ title: `OpenHub: Replace ${entry.name}`, prompt: `The new value for ${entry.name} (only for ${entry.site}). It is stored encrypted by VS Code on this computer.`, password: true });
      if (!value) return;
      await this.vault.replace(entry.name, value);
      return this.notify('info', `Replaced the value of ${entry.name}.`);
    }
    // Copy: the webview asked first (board 2b). The clipboard is cleared after 30 s if it still holds the value.
    const value = await this.vault.value(entry.name);
    if (!value) return this.notify('warn', `The value of ${entry.name} could not be read.`);
    await this.host.copy(value);
    this.notify('info', `Copied ${entry.name}. The clipboard is cleared in 30 seconds.`);
    const timer = setTimeout(() => {
      void this.host
        .readClipboard()
        .then((now) => (now === value ? this.host.copy('') : undefined))
        .catch(() => undefined);
    }, this.clipboardClearMs);
    (timer as { unref?: () => void }).unref?.();
  }

  /** How long a copied secret stays on the clipboard (the tests shorten it). */
  clipboardClearMs = 30_000;

  /** Add secret…: name, site and value in VS Code's input boxes. */
  async addSecret(): Promise<void> {
    const name = await this.host.input({ title: 'OpenHub: Add a saved secret (1 of 3)', prompt: 'A name the agent uses for it: lowercase letters, digits and dashes (wiki-pat).', placeholder: 'wiki-pat' });
    if (!name) return;
    if (!NAME_RE.test(name) || this.vault.get(name)) return this.notify('warn', this.vault.get(name) ? `A secret called ${name} is saved already. Use Replace… on it.` : 'Use lowercase letters, digits and dashes for the name (up to 40).');
    const site = await this.host.input({ title: 'OpenHub: Add a saved secret (2 of 3)', prompt: 'The one https site it may be sent to (wiki.example.com). Agents cannot use it anywhere else.', placeholder: 'wiki.example.com' });
    if (!site) return;
    const problem = Vault.problem(name, site);
    if (problem) return this.notify('warn', problem);
    const value = await this.host.input({ title: `OpenHub: Add a saved secret (3 of 3)`, prompt: `The value of ${name}. It is stored encrypted by VS Code on this computer and never shown to agents.`, password: true });
    if (!value) return;
    const keep = await this.host.pick<'forever' | 'session'>([
      { label: 'Until I remove it', value: 'forever' },
      { label: 'This session', description: 'Removed when this window closes', value: 'session' },
    ], { title: `OpenHub: Keep ${name}` });
    if (!keep) return;
    try {
      await this.vault.save({ name, site, keep, session: this.state.sessionId ? `${this.state.engine}:${this.state.sessionId}` : undefined }, value);
      this.notify('info', `Saved ${name}. Agents can use it on ${site} with the openhub_request tool, without seeing it.`);
    } catch (err) {
      this.notify('warn', errorMessage(err));
    }
  }

  /** The message handed to an engine last, to give it back when the engine did not take it (`turn.refused`). */
  private handed: { engine: EngineId; sessionId: string; text: string; attachments: Attachment[]; item?: ScheduledMessage; own: boolean; restore(): void } | undefined;
  /** The message from the queue that is being handed over. */
  private deliveringItem: ScheduledMessage | undefined;

  /** Another program has the session open and the engine took nothing: the message is the user's again. */
  private messageRefused(engine: EngineId, sessionId: string): void {
    const m = this.handed?.engine === engine && this.handed.sessionId === sessionId ? this.handed : undefined;
    this.handed = undefined;
    m?.restore();
    this.turnTimer.cancel();
    this.marks.turnEnded(engine, sessionId);
    this.workflow.turnEnded(engine, sessionId, { stopped: false, error: `${ENGINE_LABELS[engine]} has this session open in a terminal` });
    if (engine !== this.state.engine) return;
    const open = sessionId === this.state.sessionId;
    this.stopRequested = false;
    if (open) this.set({ activity: 'idle', activityDetail: undefined, canRetry: false });
    this.elsewhere.refused(sessionId);
    if (!m || m.own) return;
    // From the queue: back to its front. From the message box: back into it.
    if (m.item) return this.saveScheduled([...this.state.scheduled, { ...m.item, queued: true, sendAt: this.frontOfQueue(m.item), held: undefined, problem: undefined }]);
    if (!open) return;
    if (m.attachments.length) this.set({ attachments: [...m.attachments, ...this.state.attachments] });
    if (m.text) this.host.post({ type: 'insertText', text: backToBox(m.text) });
  }

  /** The other program is done with a session: what was said there shows in the open conversation. */
  private async readOtherSide(): Promise<void> {
    const engine = this.engine;
    const id = this.state.sessionId;
    if (!id || this.state.activity !== 'idle' || this.handing) return;
    const messages = await engine.getMessages(id).catch(() => undefined);
    if (!messages || engine !== this.engine || id !== this.state.sessionId || this.currentActivity() !== 'idle' || this.handing) return;
    const known = new Set(this.state.messages.map((m) => m.id));
    if (messages.some((m) => !known.has(m.id))) this.set({ messages: this.withShellCards(messages, id) });
  }

  /** "Use a copy": the copy is opened, with the messages that waited for the original and what was in the message box. */
  private async openCopy(from: string, copy: SessionInfo, text: string): Promise<void> {
    const engine = this.state.engine;
    const attachments = this.state.attachments;
    await this.refreshSessions();
    await this.openSession(copy.id);
    if (attachments.length) this.set({ attachments });
    if (text) this.host.post({ type: 'insertText', text });
    const mine = (m: ScheduledMessage) => m.queued && m.engine === engine && m.sessionId === from;
    if (!this.state.scheduled.some(mine)) return;
    this.saveScheduled(this.state.scheduled.map((m) => (mine(m) ? { ...m, sessionId: copy.id } : m)));
    this.debounce('sendLater', 300, () => void this.deliverDue());
  }

  /** True while a message is on its way to the engine (starting it, creating the session) and the chat is not marked busy yet. */
  private handing = false;

  /** Send a message. Returns why it could not be handed to the engine, or undefined when it was. */
  private async trySend(rawText: string): Promise<{ level: 'warn' | 'error'; text: string } | undefined> {
    const text = rawText.trim();
    if (!text && this.state.attachments.length === 0) return undefined;
    const slash = parseSlash(text);
    if (slash && isBuiltin(slash.name)) {
      await this.runBuiltin(slash.name, slash.args);
      return undefined;
    }
    if (!this.host.workspaceTrusted()) return { level: 'warn', text: 'Chat is disabled in untrusted workspaces because agents can run tools here. Trust the workspace to continue.' };
    if (this.handing) return { level: 'warn', text: 'The previous message is still being sent. Try again in a moment.' };
    const skill = slash && this.aids.skills.called(slash.name, slash.args);
    if (!this.turnTimer.underway) this.turnTimer.arrive();
    // Over the month's budget: the user says whether this one goes anyway.
    this.turnTimer.stage('user');
    const go = await this.workflow.budgetGate();
    this.turnTimer.stage('checks');
    if (!go) return { level: 'warn', text: 'Not sent: this month\'s budget is used up. Change the budget in Usage, or send anyway when asked.' };
    // What this engine's agent reads should be checked for secrets, and cannot be: the user says whether it goes on.
    this.turnTimer.stage('user');
    const unchecked = await this.keeper.mayGo();
    this.turnTimer.stage('checks');
    if (!unchecked) return { level: 'warn', text: 'Not sent: what the agent reads cannot be checked for secrets now. Send it again to try once more.' };
    this.handing = true;
    try {
      return skill ? await this.handOver(skill, undefined) : await this.handOver(text, slash);
    } finally {
      this.handing = false;
      this.turnTimer.leave();
      // A message that was queued behind this one does not have to wait for a reply that never started.
      if (this.state.activity === 'idle' && this.state.scheduled.some((m) => m.sendAt <= Date.now() && !m.held && !m.problem)) this.debounce('sendLater', 500, () => void this.deliverDue());
    }
  }

  /** Names in the "/" list that are the user's own skills. */
  private readonly ownListed = new Set<string>();
  /** The commands with the user's own skills, which go before an engine's of the same name: they work the same with every engine. */
  private withOwnSkills(commands: SlashCommand[]): SlashCommand[] {
    const own = this.aids.skills.commands();
    this.ownListed.clear();
    own.forEach((c) => this.ownListed.add(c.name));
    return mergeCommands([...own, ...commands]);
  }

  private async handOver(text: string, slash: ReturnType<typeof parseSlash>): Promise<{ level: 'warn' | 'error'; text: string } | undefined> {
    const engine = this.engine;
    if (engine.status().state !== 'ready') {
      this.turnTimer.stage('engine');
      const status = await engine.start();
      if (status.state !== 'ready') return { level: 'error', text: status.detail ?? `${ENGINE_LABELS[engine.id]} is not available.` };
      await this.activate();
      this.turnTimer.stage('checks');
    }
    if (this.state.activity !== 'idle') return { level: 'warn', text: 'Still working on the previous message. Stop it first (/stop), wait, or send this one later (the clock next to Send).' };
    if (engine.account && this.state.auth?.signedIn === false) {
      const account = engine.account;
      return { level: 'warn', text: account.mode() === 'apiKey' ? `Add an API key for ${ENGINE_LABELS[engine.id]} first, or sign in with your ${account.accountName} account (/login).` : `Sign in with your ${account.accountName} account first (/login).` };
    }
    if (!this.state.model) await this.refreshCatalog();
    if (!this.state.model) {
      return { level: 'warn', text: engine.id === 'direct' || engine.id === 'opencode' ? 'No model available. Use /providers to sign in with a subscription (or add an API key), then pick a model.' : 'No model available for this engine.' };
    }
    const fresh = !this.state.sessionId;
    // The workspace as it is before the agent starts; a session in a new worktree has another folder.
    const early = fresh && this.state.worktrees.next ? undefined : this.changeTracker.start(engine.id, this.state.sessionId);
    this.turnTimer.stage('engine');
    const sessionId = await this.ensureSession(text);
    this.turnTimer.stage('checks');
    if (!sessionId) return { level: 'error', text: 'Could not create a session.' };
    if (this.pendingBind.length) void this.vault.bind(this.pendingBind.splice(0), `${engine.id}:${sessionId}`).catch(() => undefined);
    if (fresh) this.keeper.started(engine.id, sessionId);
    // Only a session that starts here, with this message, may be named automatically (once).
    const created = fresh ? this.state.sessions.find((s) => s.id === sessionId) : undefined;
    if (created) this.namer.watch(engine.id, created);
    const input: PromptInput = { text, attachments: this.state.attachments, model: this.state.model, agent: this.state.agent, effort: resolveEffort(this.state.effort, this.currentModel()) };
    // "Keep B's" of a comparison: the model reads the kept answer with this message.
    const kept = this.comparer.takeNote(engine.id, sessionId);
    if (kept) input.attachments = [...input.attachments, kept];
    // "Compare once": this message goes to a second model too, and the compare mode ends here.
    // The engine has to start again for this message (another setting): what it runs in the background would end.
    if (!(await this.tasks.mayEnd(engine, sessionId, { model: input.model, effort: input.effort }))) return { level: 'warn', text: 'Not sent: the background tasks keep running.' };
    const compareWith = slash || this.ownMessage ? undefined : this.comparer.take();
    if (compareWith && this.comparer.kindFor(engine.id, this.state.agent, this.readOnlyMode(engine.id)) === 'agents') {
      // Both models work as agents, each in a worktree of its own; this conversation only shows the card.
      this.set({ attachments: [] });
      void this.comparer.startAgents(engine.id, sessionId, text, input, compareWith, this.state.messages);
      return undefined;
    }
    if (compareWith) this.comparer.startAnswers(engine.id, sessionId, text, input, compareWith, this.state.messages);
    this.stopRequested = false;
    this.set({ attachments: [], activity: 'busy', activityDetail: undefined, canRetry: false });
    // In flight until it ends: a reload in between leaves the mark behind (see `SessionMarks`).
    this.marks.turnStarted(engine.id, sessionId);
    this.git.turnStarted(engine.id, sessionId);
    this.lastEngineEvent = Date.now();
    this.watchActivity();
    // What this turn changes is compared with the snapshot, so the agent starts only once it is there.
    // When the user changed the agent's files since its last turn, the engine is told with the message.
    this.turnTimer.stage('snapshot');
    const edits = await this.changeTracker.begin(engine.id, sessionId, this.state.messages, early).catch(() => undefined);
    void this.changeTracker
      .beforeOf(engine.id, sessionId)
      ?.then((before) => before && this.marks.noteTurn(engine.id, sessionId, { before }))
      .catch(() => undefined);
    const own = this.ownMessage;
    const helped = await this.aids.sending(engine.id, sessionId, input, { own, command: !!slash, first: fresh });
    const sent: PromptInput = edits ? { ...helped, attachments: [...helped.attachments, edits] } : helped;
    this.turnError = undefined;
    this.tools.sent(engine.id, sessionId, input);
    this.turnTimer.begin(engine.id, sessionId);
    const untold = this.tasks.untoldOf(engine.id, sessionId);
    const item = this.deliveringItem;
    this.rememberSent(sessionId, input.attachments);
    this.handed = { engine: engine.id, sessionId, text, attachments: input.attachments.filter((a) => a !== kept), item, own, restore: () => this.tasks.restoreNote(engine.id, sessionId, untold) };
    try {
      const engineCommand = slash && this.state.commands.find((c) => c.name === slash.name && c.source !== 'builtin');
      if (slash && engineCommand) await engine.runCommand(sessionId, slash.name, slash.args, sent);
      // A message that asks for something to look at carries what the chat can draw; no other does.
      else await engine.sendPrompt(sessionId, { ...sent, text: withNote(withVisualInstructions(this.designs.instruct(sent.text), this.state.liveVisuals), this.tasks.takeNote(engine.id, sessionId)) });
      this.workflow.noteSend(engine.id, sessionId);
      this.elsewhere.sent(sessionId);
      return undefined;
    } catch (err) {
      this.tasks.restoreNote(engine.id, sessionId, untold);
      this.turnTimer.cancel();
      this.marks.turnEnded(engine.id, sessionId);
      this.set({ activity: 'idle', attachments: input.attachments });
      return { level: 'error', text: errorMessage(err) };
    }
  }

  /* ------------------------------------------------- how soon a reply starts */

  /** Measures every reply from handing the message over to its first text (see `turnTiming.ts`). */
  private turnTimer = new TurnTimer<EngineId>();

  /** Called for every event of the open session's engine while a reply is being measured. */
  private timeEvent(engineId: EngineId, event: EngineEvent): void {
    const timer = this.turnTimer;
    timer.event();
    let done: TurnTiming | undefined;
    if (event.type === 'session.status' && event.activity === 'idle') {
      done = timer.end(() => this.engines.get(engineId)?.turnNote?.(event.sessionId));
      this.replyTimed(engineId);
    } else if (event.type === 'part.updated' || event.type === 'part.delta') {
      // The user's own message arrives as parts too on some engines: only the reply counts.
      const messages = this.state.messages;
      let message: ChatMessage | undefined;
      for (let i = messages.length - 1; i >= 0 && !message; i--) if (messages[i].id === event.messageId) message = messages[i];
      if (message?.role !== 'assistant') return;
      const part = event.type === 'part.updated' ? event.part : message.parts.find((p) => p.id === event.partId);
      const text = part?.type === 'text' && (event.type === 'part.delta' ? !!event.delta : !!part.text);
      if (!text && part?.type !== 'reasoning' && part?.type !== 'tool') return;
      done = timer.output(text ? 'text' : 'other', () => this.engines.get(engineId)?.turnNote?.(event.sessionId));
      if (done && timer.firstText(event.messageId)) this.timedReply = { engine: engineId, timing: done, messageId: event.messageId };
    }
    if (done) this.host.log.info(timingLine(ENGINE_LABELS[engineId], done));
  }

  /** The reply whose stages are being completed, and the ids it is known by once its turn is over. */
  private timedReply: { engine: EngineId; timing: TurnTiming; messageId: string; ids?: string[] } | undefined;

  /** The turn ended: its stages go to the info card under its answer. */
  private replyTimed(engineId: EngineId): void {
    const r = this.timedReply;
    if (!r || r.engine !== engineId || r.ids) return;
    let last: ChatMessage | undefined;
    for (let i = this.state.messages.length - 1; i >= 0 && !last; i--) if (this.state.messages[i].role === 'assistant' && !this.state.messages[i].id.startsWith('local_')) last = this.state.messages[i];
    r.ids = [...new Set([r.messageId, ...(last ? [last.id] : [])])];
    this.publishTiming();
    // The chat says when it painted the first text; without a word from it (nobody looks) the line is written as it is.
    if (r.timing.stages?.show === undefined) this.debounce('stages', 2000, () => this.logStages());
  }

  /** The chat painted a reply's first text. */
  private replyShown(messageId: string, sinceEnter: number | undefined): void {
    if (!this.turnTimer.painted(messageId, sinceEnter)) return;
    this.cancel('stages');
    this.logStages();
    this.publishTiming();
  }

  private logStages(): void {
    const r = this.timedReply;
    if (r?.timing.stages) this.host.log.info(`Where the time went, ${stagesLine(ENGINE_LABELS[r.engine], r.timing.stages)}`);
  }

  private publishTiming(): void {
    const r = this.timedReply;
    if (!r?.ids || !r.timing.stages) return;
    const { ids, timing } = r;
    this.set({ replyTimings: [...this.state.replyTimings.filter((t) => !t.ids.includes(r.messageId)), { ids, stages: timing.stages! }].slice(-REPLY_TIMINGS_KEEP) });
  }

  /* ------------------------------------------------- is it really still busy? */

  /** When the engine last said anything about the open session, and when it last reported its state. */
  private lastEngineEvent = 0;
  private lastStatusEvent = 0;
  /** After this much silence from the engine during a reply, it is asked whether it is still working (the tests shorten it). */
  activityCheckMs = 15_000;
  /** How soon after an error the engine is asked whether the reply is over (the tests shorten it). */
  errorCheckMs = 1_500;

  /**
   * "Working" on screen comes from the engine's events. When the event that ends a reply never
   * arrives (the engine refused the message outright, or the event stream dropped it), the chat
   * would stay busy for good: Enter would do nothing and Send would be a Stop button. So while
   * busy, an engine that has gone quiet is asked directly.
   */
  private watchActivity(): void {
    if (this.disposed || this.state.activity === 'idle') return;
    this.debounce('activity', this.activityCheckMs, () => {
      const quiet = Date.now() - this.lastEngineEvent >= this.activityCheckMs;
      void (quiet ? this.reconcileActivity() : Promise.resolve()).finally(() => this.watchActivity());
    });
  }

  /**
   * The session the engine has called idle while agents of its latest turn were still at work.
   *
   * An engine that runs agents in the background ends the reply that launched them and wakes
   * the model again when they report. Taken at its word, the chat would show a finished turn
   * ("Worked for 36s", with its footer) above agents that are still running, and open it up
   * again on every report. So the turn stays in progress until no agent of it runs and the
   * engine has had a moment to start the next reply, the user stops it, or nothing at all
   * has been heard from the session for `agentQuietMs`.
   */
  private waitingForAgents: string | undefined;
  agentReportMs = 1_500;
  agentQuietMs = 10 * MINUTE;

  /** @param force End the turn even if an agent still shows as running (stopped, or not heard from). */
  private endWaitingForAgents(force = false): void {
    const sessionId = this.waitingForAgents;
    if (!sessionId || sessionId !== this.state.sessionId || this.state.activity === 'idle') {
      this.waitingForAgents = undefined;
      if (this.state.agentsWaitingSince !== undefined) this.set({ agentsWaitingSince: undefined });
      return;
    }
    // Another agent was started in the meantime: the wait goes on.
    if (!force && agentsAtWork(this.state.messages)) return;
    this.onEngineEvent(this.state.engine, { type: 'session.status', sessionId, activity: 'idle', final: true });
  }

  /** What a session's turn has running in the background, as its engine knows it now (for a session that is opened in the middle of a wait). */
  private backgroundOf(engineId: EngineId, sessionId: string | undefined): BackgroundState {
    if (!sessionId) return NO_BACKGROUND;
    try {
      return this.engines.get(engineId)?.background?.(sessionId) ?? NO_BACKGROUND;
    } catch {
      return NO_BACKGROUND;
    }
  }

  /** `opencodeHub.chat.backgroundAfter`, in minutes; 0 when commands never move by themselves. */
  private backgroundAfter(): number {
    const n = Number(this.host.config<number>('chat.backgroundAfter', 2));
    return Number.isFinite(n) ? Math.min(60, Math.max(0, n)) : 2;
  }

  /** "Stop" on the running command's card. An engine that cannot end one command ends its reply, as its Stop always did. */
  private async stopCommand(callId: string): Promise<void> {
    if (this.tasks.inFront()?.callId !== callId) return;
    if (!this.engine.stopCommand) return this.abort();
    if (!(await this.tasks.stopCommand(callId)) && this.tasks.inFront()?.callId === callId) this.notify('warn', 'The command could not be stopped by itself. Stop under the message box ends the whole reply.');
  }

  /** "Open full output" of a task that is over: its file while there is one, else the end that was kept. */
  private async openMarkOutput(markId: string, taskId: string): Promise<void> {
    const task = this.state.backgroundMarks.find((m) => m.id === markId)?.tasks.find((t) => t.id === taskId);
    if (!task) return;
    if (task.outputPath && (await this.host.openFile(task.outputPath).then(() => true, () => false))) return;
    if (!task.output?.trim()) return this.notify('info', 'The task did not print anything.');
    await this.guard('Could not open the output', () => this.host.openText(task.output!));
  }

  /** "Open full output": the file the engine writes the task's output to, else what it has of it. */
  private async openBackgroundOutput(taskId: string): Promise<void> {
    const sessionId = this.state.sessionId;
    const task = this.state.background.tasks.find((t) => t.id === taskId);
    if (!sessionId || !task) return this.notify('info', 'That task has already finished.');
    if (task.outputPath) return this.host.openFile(task.outputPath).catch((e) => this.notify('warn', errorMessage(e)));
    const engine = this.engine;
    const text = (await engine.backgroundOutput?.(sessionId, taskId).catch(() => undefined)) ?? task.output;
    if (!text?.trim()) return this.notify('info', 'The task has not printed anything yet.');
    await this.guard('Could not open the output', () => this.host.openText(text));
  }

  /** The activity as it is now (a property read the compiler does not narrow across an await). */
  private currentActivity(): ViewState['activity'] {
    return this.state.activity;
  }

  /** Ask the engine whether the open session is still working, and end the reply here if it is not. */
  private async reconcileActivity(): Promise<void> {
    const engine = this.engine;
    const sessionId = this.state.sessionId;
    if (!sessionId || this.state.activity === 'idle' || !engine.sessionActivity || engine.status().state !== 'ready') return;
    if (this.waitingForAgents === sessionId) {
      // The engine has said idle already. The agents are what is waited for: as long as they are heard from.
      if (Date.now() - this.lastEngineEvent >= this.agentQuietMs) this.endWaitingForAgents(true);
      return;
    }
    const asked = Date.now();
    const idle = async () => (await engine.sessionActivity!(sessionId).catch(() => undefined)) === 'idle';
    if (!(await idle())) return;
    // Twice, a moment apart: a reply that is just starting may not be on the engine's list yet.
    await new Promise((r) => setTimeout(r, Math.min(400, this.errorCheckMs)));
    if (this.disposed || !(await idle())) return;
    if (this.state.sessionId !== sessionId || this.engine !== engine || this.currentActivity() === 'idle' || this.lastStatusEvent > asked || this.handing) return;
    this.host.log.warn(`${ENGINE_LABELS[engine.id]} finished without saying so; the chat is free again.`);
    this.onEngineEvent(engine.id, { type: 'session.status', sessionId, activity: 'idle' });
  }

  /* ----------------------------------------------------------- send later */

  private scheduleTimer: ReturnType<typeof setTimeout> | undefined;
  private delivering = false;
  private disposed = false;
  /** How often a message whose time has come is tried again while the chat is not free (the tests shorten it). */
  scheduleRetryMs = 20_000;

  /** Scheduled messages of this workspace, from the last time VS Code ran. */
  private loadScheduled(): ScheduledMessage[] {
    const saved = this.host.state.get<ScheduledMessage[]>(SCHEDULE_KEY);
    if (!Array.isArray(saved)) return [];
    const now = Date.now();
    const sendMissed = this.host.config<boolean>('chat.sendLater.sendMissed', true) !== false;
    return saved
      .filter((m) => m && typeof m.id === 'string' && typeof m.text === 'string' && Number.isFinite(m.sendAt) && this.engines.has(m.engine))
      .map((m) => ({ ...m, attachments: Array.isArray(m.attachments) ? m.attachments : [], held: m.held || (!sendMissed && m.sendAt < now - 2 * MINUTE) || undefined }))
      .sort((a, b) => a.sendAt - b.sendAt);
  }

  private saveScheduled(list: ScheduledMessage[]): void {
    const scheduled = [...list].sort((a, b) => a.sendAt - b.sendAt || a.createdAt - b.createdAt);
    this.set({ scheduled });
    void Promise.resolve(this.host.state.update(SCHEDULE_KEY, scheduled)).catch((e) => this.host.log.warn(`Could not save scheduled messages: ${errorMessage(e)}`));
    this.armScheduler();
  }

  /** Wake up when the next message is due, or soon again while one is waiting for the chat to be free. */
  private armScheduler(): void {
    if (this.scheduleTimer) clearTimeout(this.scheduleTimer);
    this.scheduleTimer = undefined;
    if (this.disposed) return;
    const now = Date.now();
    const waiting = this.state.scheduled.filter((m) => !m.held && !m.problem);
    if (waiting.length === 0) return;
    const next = Math.min(...waiting.map((m) => m.sendAt));
    // setTimeout cannot wait longer than about 24 days; it simply arms itself again.
    const wait = next <= now ? this.scheduleRetryMs : Math.min(next - now, 2_000_000_000);
    this.scheduleTimer = setTimeout(() => void this.deliverDue(), wait);
  }

  /**
   * Schedule the message in the box (with its attachments, model, agent and effort) for `at`.
   * A time that is not in the future means "as soon as the chat is free": while a reply is
   * being written, that queues the message behind it.
   */
  async schedule(rawText: string, at: number, decisions?: SecretDecision[]): Promise<void> {
    const raw = rawText.trim();
    if (!raw && this.state.attachments.length === 0) return;
    if (!this.host.workspaceTrusted()) return this.notify('warn', 'Chat is disabled in untrusted workspaces. Trust the workspace to schedule messages.');
    const now = Date.now();
    if (!Number.isFinite(at)) return this.notify('warn', 'Pick a time to send the message.');
    if (at - now > MAX_AHEAD) return this.notify('warn', 'That is more than 60 days away. Pick a time closer to now.');
    if (this.state.scheduled.length >= MAX_SCHEDULED) return this.notify('warn', `There are already ${MAX_SCHEDULED} scheduled messages. Send or cancel some first.`);
    const id = newId('later');
    // Checked now, when it is kept: no raw secret is written to disk ("send anyway" values wait in Secret Storage).
    const { text, ...prepared } = await this.prepare(raw, decisions, id);
    // Pasted content travels with the message; large pastes would bloat VS Code's own storage. A picture that is a file is read again then.
    const attachments = prepared.attachments.map((a) => (a.path && a.dataUrl ? { ...a, dataUrl: undefined } : a));
    const inline = attachments.reduce((n, a) => n + (a.dataUrl?.length ?? 0) + (a.path ? 0 : (a.text?.length ?? 0)), 0);
    if (inline > MAX_SCHEDULED_INLINE) return this.notify('warn', 'The pasted content is too large to keep for later (over 1 MB). Save it as a file and attach the file instead.');
    const session = this.state.sessions.find((s) => s.id === this.state.sessionId);
    const item: ScheduledMessage = {
      id,
      engine: this.state.engine,
      sessionId: this.state.sessionId,
      sessionTitle: session?.title,
      text,
      attachments,
      model: this.state.model,
      agent: this.state.agent,
      effort: this.state.effort,
      sendAt: Math.max(at, now),
      createdAt: now,
      ...(at <= now ? { queued: true } : {}),
    };
    // Asked again: checking a picture or a large file can take longer than the time that was left.
    const soon = at <= Date.now();
    this.set({ attachments: [] });
    this.saveScheduled([...this.state.scheduled, item]);
    // A queued message shows up under Queued, over the message box: that says enough.
    if (!soon) this.notify('info', `Scheduled for ${whenLabel(item.sendAt, now)} (${untilLabel(item.sendAt, now)}). VS Code has to be open then.`);
    else if (this.state.activity === 'idle' && !this.starting && !this.elsewhere.holds(item.engine, item.sessionId)) this.notify('info', 'Sending it now.');
    if (soon) await this.deliverDue();
  }

  cancelScheduled(id: string): void {
    if (this.state.scheduled.some((m) => m.id === id)) this.saveScheduled(this.state.scheduled.filter((m) => m.id !== id));
    void this.gate.drop(id);
  }

  rescheduleScheduled(id: string, at: number): void {
    const now = Date.now();
    if (!Number.isFinite(at) || at - now > MAX_AHEAD) return this.notify('warn', 'Pick a time within the next 60 days.');
    if (!this.state.scheduled.some((m) => m.id === id)) return;
    this.saveScheduled(this.state.scheduled.map((m) => (m.id === id ? { ...m, sendAt: Math.max(at, now), held: undefined, problem: undefined, queued: at <= now || undefined, afterStop: undefined } : m)));
    if (at <= now) void this.deliverDue();
  }

  /** Send a scheduled message without waiting for its time (it still waits for a reply in progress). */
  async sendScheduledNow(id: string): Promise<void> {
    const item = this.state.scheduled.find((m) => m.id === id);
    if (!item) return;
    // The user does not wait for the terminal any more.
    if (item.sessionId) this.elsewhere.allow(item.sessionId);
    this.saveScheduled(this.state.scheduled.map((m) => (m.id === id ? { ...m, sendAt: Date.now(), held: undefined, problem: undefined, queued: true } : m)));
    await this.deliverDue();
  }

  /* ------------------------------------------------- the queue, and steering */

  /** Change a queued message's text in place. An empty text with nothing attached takes it off the queue. */
  async updateQueued(id: string, rawText: string): Promise<void> {
    const item = this.state.scheduled.find((m) => m.id === id);
    if (!item) return;
    // An edit has no card: a secret typed into it is masked.
    const text = (await this.checkPrepared(await this.gate.prepare(item.engine, item.model, rawText.trim(), [], undefined))).text;
    if (!text && item.attachments.length === 0) return this.cancelScheduled(id);
    this.saveScheduled(this.state.scheduled.map((m) => (m.id === id ? { ...m, text, problem: undefined } : m)));
  }

  /**
   * Put a queued message at `index` among the queued messages of its conversation. The order is
   * kept in their times (all in the past, so all due): the same times are handed out again in the new order.
   */
  moveQueued(id: string, index: number): void {
    const item = this.state.scheduled.find((m) => m.id === id);
    if (!item?.queued || !Number.isFinite(index)) return;
    const group = this.state.scheduled.filter((m) => m.queued && m.engine === item.engine && m.sessionId === item.sessionId).sort((a, b) => a.sendAt - b.sendAt || a.createdAt - b.createdAt);
    const from = group.findIndex((m) => m.id === id);
    const to = Math.max(0, Math.min(group.length - 1, Math.round(index)));
    if (from < 0 || from === to) return;
    const times = group.map((m) => m.sendAt);
    const order = [...group];
    order.splice(to, 0, ...order.splice(from, 1));
    // Equal times would leave the order to `createdAt`: make them distinct first.
    for (let i = 1; i < times.length; i++) if (times[i] <= times[i - 1]) times[i] = times[i - 1] + 1;
    const at = new Map(order.map((m, i) => [m.id, times[i]]));
    this.saveScheduled(this.state.scheduled.map((m) => (at.has(m.id) ? { ...m, sendAt: at.get(m.id)! } : m)));
  }

  /** Undo of Remove: the message comes back where it was. */
  restoreScheduled(raw: ScheduledMessage): void {
    if (!raw || typeof raw.id !== 'string' || typeof raw.text !== 'string' || !this.engines.has(raw.engine) || !Number.isFinite(raw.sendAt)) return;
    if (this.state.scheduled.some((m) => m.id === raw.id)) return;
    const item: ScheduledMessage = { ...raw, attachments: Array.isArray(raw.attachments) ? raw.attachments : [], afterStop: undefined };
    this.saveScheduled([...this.state.scheduled, item]);
    if (item.sendAt <= Date.now()) void this.deliverDue();
  }

  /** Engines for which "Stop and send" goes ahead without asking first. */
  setSteerNoAsk(engine: EngineId, on: boolean): void {
    const list = new Set(this.state.steerNoAsk);
    if (on) list.add(engine);
    else list.delete(engine);
    const steerNoAsk = [...list];
    this.set({ steerNoAsk });
    void Promise.resolve(this.host.state.update(STEER_NO_ASK_KEY, steerNoAsk)).catch(() => undefined);
  }

  /** Steering messages handed over and not read yet, with everything needed to queue them again. */
  private steerItems = new Map<string, ScheduledMessage>();

  /**
   * "Send now" for the text in the message box (Ctrl+Enter during a reply). With `stop`, for
   * engines that cannot take a message mid-reply: the reply is stopped and the message goes first.
   */
  async steer(rawText: string, stop = false, decisions?: SecretDecision[]): Promise<void> {
    const raw = unescapeBang(rawText).trim();
    if (!raw && this.state.attachments.length === 0) return;
    if (this.state.activity === 'idle' && !this.handing) return this.send(rawText, decisions);
    const session = this.state.sessions.find((x) => x.id === this.state.sessionId);
    const now = Date.now();
    const id = newId('later');
    const { text, attachments } = await this.prepare(raw, decisions, id);
    const item: ScheduledMessage = { id, engine: this.state.engine, sessionId: this.state.sessionId, sessionTitle: session?.title, text, attachments, model: this.state.model, agent: this.state.agent, effort: this.state.effort, sendAt: now, createdAt: now, queued: true };
    this.set({ attachments: [] });
    await this.steerItem(item, stop);
  }

  /** What the user wrote in a line of the chat, not in the message box: what they put together there stays. A reply is never stopped for it. */
  private async say(text: string): Promise<void> {
    const composing = this.state.attachments;
    this.set({ attachments: [] });
    try {
      const mid = this.state.activity !== 'idle' && this.engine.capabilities.steer && !!this.engine.steer;
      await (mid ? this.steer(text) : this.send(text));
    } finally {
      this.set({ attachments: [...composing, ...this.state.attachments] });
    }
  }

  /** "Send now" (or "Stop and send") on a queued message. */
  async steerQueued(id: string, stop = false): Promise<void> {
    const item = this.state.scheduled.find((m) => m.id === id);
    if (!item) return;
    await this.steerItem(item, stop);
  }

  private async steerItem(item: ScheduledMessage, stop: boolean): Promise<void> {
    const here = item.engine === this.state.engine && item.sessionId === this.state.sessionId;
    const sid = this.state.sessionId;
    const others = this.state.scheduled.filter((m) => m.id !== item.id);
    // Not this conversation's, or nothing to steer any more: it simply goes next.
    if (!here || !sid || this.state.activity === 'idle') {
      this.saveScheduled([...others, { ...item, queued: true, sendAt: this.frontOfQueue(item), held: undefined, problem: undefined }]);
      return void this.deliverDue();
    }
    if (!stop && this.engine.capabilities.steer && this.engine.steer) {
      const back = await this.gate.restore(item.id, item.text, item.attachments, true);
      // Sent past a command that still runs: the agent is told that it has no result yet, and the command makes way.
      const note = this.tasks.runningNote();
      const input = { id: item.id, text: withNote(withVisualInstructions(this.designs.instruct(back.text), this.state.liveVisuals), note), attachments: back.attachments, model: this.state.model, agent: this.state.agent, effort: resolveEffort(this.state.effort, this.currentModel()) };
      this.saveScheduled(others);
      this.steerItems.set(item.id, item);
      this.set({ steering: [...this.state.steering, { id: item.id, sessionId: sid, text: item.text }] });
      let taken = false;
      try {
        this.rememberSent(sid, input.attachments);
        taken = await this.engine.steer(sid, input);
      } catch (err) {
        this.host.log.warn(`Send now failed: ${errorMessage(err)}`);
      }
      if (taken) {
        if (this.engine.capabilities.background === 'move' && this.tasks.inFront()) await this.tasks.move(false);
        return;
      }
      // The reply ended meanwhile (or the engine refused): the message goes first in the queue.
      this.unsteer([item.id], 'front');
      return;
    }
    // Stop and send: first in the queue, held for nothing, and the reply is stopped.
    this.saveScheduled([...others, { ...item, queued: true, afterStop: true, sendAt: this.frontOfQueue(item), held: undefined, problem: undefined }]);
    await this.abort();
  }

  /** A time that puts a queued message before every other queued one of its conversation. */
  private frontOfQueue(item: ScheduledMessage): number {
    const group = this.state.scheduled.filter((m) => m.id !== item.id && m.queued && m.engine === item.engine && m.sessionId === item.sessionId);
    const first = Math.min(Date.now(), ...group.map((m) => m.sendAt));
    return first - 1;
  }

  /** Steering messages that were not read go back to the queue (first) or are forgotten. */
  private unsteer(ids: string[], back: 'front' | 'drop'): void {
    const gone = new Set(ids);
    if (!this.state.steering.some((m) => gone.has(m.id))) return;
    this.set({ steering: this.state.steering.filter((m) => !gone.has(m.id)) });
    const items = ids.map((id) => this.steerItems.get(id)).filter((m): m is ScheduledMessage => !!m);
    for (const id of ids) this.steerItems.delete(id);
    if (back === 'drop' || items.length === 0) return;
    const first = Math.min(Date.now(), ...this.state.scheduled.filter((m) => m.queued).map((m) => m.sendAt)) - items.length;
    this.saveScheduled([...this.state.scheduled, ...items.map((m, i) => ({ ...m, queued: true, sendAt: first + i, held: undefined, problem: undefined }))]);
    this.notify('info', items.length === 1 ? 'The reply ended before the agent read your message, so it goes next.' : 'The reply ended before the agent read your messages, so they go next.');
    this.debounce('sendLater', 300, () => void this.deliverDue());
  }

  /**
   * A user message arrived in the open conversation: when it is a steering message (the engine
   * marked it, or it matches one handed over), it is labelled, and no longer waits.
   */
  private noteSteered(message: ChatMessage): void {
    if (message.role !== 'user' || message.sessionId !== this.state.sessionId) return;
    const text = message.parts.map((p) => (p.type === 'text' ? p.text : '')).join('').trim();
    const pending = this.state.steering.find((m) => m.sessionId === message.sessionId && (m.text === text || (!!m.text && text.startsWith(m.text))));
    const note = [...this.ownNotes].find(([, n]) => n.sessionId === message.sessionId && text.startsWith(n.text));
    if (note) this.ownNotes.delete(note[0]);
    if (!message.steered && !pending && !note) return;
    if (pending) {
      this.steerItems.delete(pending.id);
      this.set({ steering: this.state.steering.filter((m) => m.id !== pending.id) });
    }
    if (this.state.steered.includes(message.id)) return;
    const steered = [...this.state.steered, message.id].slice(-STEERED_KEEP);
    this.set({ steered });
    const key = `${this.state.engine}|${message.sessionId}`;
    const all = { ...(this.host.state.get<Record<string, string[]>>(STEERED_KEY) ?? {}), [key]: steered };
    void Promise.resolve(this.host.state.update(STEERED_KEY, all)).catch(() => undefined);
  }

  /** The steering messages of a conversation, for the label on them. */
  private steeredOf(sessionId: string | undefined): string[] {
    if (!sessionId) return [];
    return this.host.state.get<Record<string, string[]>>(STEERED_KEY)?.[`${this.state.engine}|${sessionId}`] ?? [];
  }

  /** Put a scheduled message back into the message box, with its attachments, to change it. */
  editScheduled(id: string): void {
    const item = this.state.scheduled.find((m) => m.id === id);
    if (!item) return;
    this.saveScheduled(this.state.scheduled.filter((m) => m.id !== id));
    if (item.attachments.length) this.set({ attachments: [...this.state.attachments, ...item.attachments.filter((a) => !this.state.attachments.some((x) => x.id === a.id))] });
    this.host.post({ type: 'insertText', text: backToBox(item.text) });
  }

  /** Messages that are due right now stop waiting for the chat and wait for the user instead. */
  private holdDue(problem: string): void {
    const now = Date.now();
    // "Stop and send" stopped it so that this one goes: that one is not held.
    const hold = (m: ScheduledMessage) => m.sendAt <= now && !m.held && !m.problem && !m.afterStop;
    if (!this.state.scheduled.some(hold)) return;
    this.saveScheduled(this.state.scheduled.map((m) => (hold(m) ? { ...m, problem } : m)));
  }

  /**
   * Send what is due, one message at a time: each one opens its conversation and is sent
   * as if the user had pressed Send, so approvals and questions work as usual. While a
   * reply is being written nothing is sent; the end of that reply calls this again.
   */
  private async deliverDue(): Promise<void> {
    if (this.delivering || this.disposed) return;
    this.delivering = true;
    try {
      for (;;) {
        const now = Date.now();
        // One for a session that a terminal holds waits until that is free (`Elsewhere.freed`).
        const next = this.state.scheduled.find((m) => m.sendAt <= now && !m.held && !m.problem && !this.elsewhere.holds(m.engine, m.sessionId));
        if (!next) return;
        const outcome = await this.deliver(next);
        // Sent: the chat is busy now, and the rest follows when it is free again.
        if (outcome !== 'failed') return;
      }
    } catch (err) {
      this.host.log.error(`Send later failed: ${errorMessage(err)}`);
    } finally {
      this.delivering = false;
      this.armScheduler();
    }
  }

  private async deliver(item: ScheduledMessage): Promise<'sent' | 'wait' | 'failed'> {
    if (!this.host.workspaceTrusted() || this.state.loading || this.state.activity !== 'idle' || this.handing) return 'wait';
    const fail = (problem: string): 'failed' => {
      this.saveScheduled(this.state.scheduled.some((m) => m.id === item.id) ? this.state.scheduled.map((m) => (m.id === item.id ? { ...m, problem } : m)) : [...this.state.scheduled, { ...item, problem }]);
      this.notify('warn', `A scheduled message could not be sent: ${problem} It is kept under Scheduled.`);
      return 'failed';
    };
    // What the user has in the message box right now stays theirs.
    const composing = this.state.attachments;
    if (item.engine !== this.state.engine) await this.setEngine(item.engine);
    const status = this.engine.status();
    if (this.state.engine !== item.engine || status.state !== 'ready') return fail(status.detail ?? `${ENGINE_LABELS[item.engine]} is not available.`);
    let note = '';
    if (item.sessionId && this.state.sessionId !== item.sessionId) {
      if (this.state.sessions.some((s) => s.id === item.sessionId)) await this.openSession(item.sessionId);
      else {
        await this.newSession();
        note = ' Its conversation no longer exists, so it started a new one.';
      }
    } else if (!item.sessionId && this.state.sessionId) {
      await this.newSession();
    }
    // The conversation it belongs to is still replying (it was started from another window, or by the engine).
    if (this.state.activity !== 'idle') return 'wait';
    if (item.model && findModel(this.state.providers, item.model) && (this.state.model?.providerId !== item.model.providerId || this.state.model?.modelId !== item.model.modelId)) await this.setModel(item.model);
    if (item.agent && item.agent !== this.state.agent && this.state.agents.some((a) => a.name === item.agent)) await this.setAgent(item.agent);
    // Queued before the models were known (while the engine started): it goes with what is chosen now.
    if (item.model && item.effort !== this.state.effort && (!item.effort || this.currentModel()?.efforts?.some((e) => e.id === item.effort))) await this.setEffort(item.effort);
    if (await this.elsewhere.holdsNow()) return 'wait';
    // Off the list before it is sent, so nothing can send it twice.
    this.saveScheduled(this.state.scheduled.filter((m) => m.id !== item.id));
    // "Send anyway" values come back from Secret Storage only now.
    const back = await this.gate.restore(item.id, item.text, item.attachments);
    this.keeper.pass(back.attachments);
    this.set({ attachments: back.attachments });
    this.deliveringItem = { ...item, sessionId: this.state.sessionId ?? item.sessionId };
    const failed = await this.trySend(back.text).finally(() => (this.deliveringItem = undefined));
    if (failed) {
      this.set({ attachments: composing });
      return fail(failed.text);
    }
    if (composing.length) this.set({ attachments: composing });
    this.notify('info', `Sent your scheduled message${item.sessionTitle && !note ? ` in "${item.sessionTitle}"` : ''}.${note}`);
    return 'sent';
  }

  async abort(): Promise<void> {
    if (!this.state.sessionId) return;
    if (this.state.activity !== 'idle') this.stopRequested = true;
    this.keeper.drop(this.state.engine, this.state.sessionId);
    this.careful.drop(this.state.engine, this.state.sessionId);
    const waiting = this.waitingForAgents === this.state.sessionId;
    await this.guard('Could not stop', () => this.engine.abort(this.state.sessionId!));
    // Only agents were left of the turn, and the engine said idle long ago: it will not say it again.
    if (waiting) this.endWaitingForAgents(true);
  }

  /** Send the last user message again, after a reply that failed or was stopped. */
  async retry(): Promise<void> {
    if (this.state.activity !== 'idle') return;
    const lastUser = [...this.state.messages].reverse().find((m) => m.role === 'user');
    const text = lastUser?.parts.map((p) => (p.type === 'text' ? p.text : '')).join('').trim();
    if (!text) {
      this.notify('warn', 'There is no message to send again.');
      return;
    }
    await this.send(withoutNote(text));
  }

  /* ---------------------------------------------------------- ! commands */

  /** `!` commands still running, by card id. */
  private shells = new Map<string, { handle: ShellHandle; startedAt: number }>();
  /** What "Send to agent" adds for each finished command, by card id. */
  private shellSummaries = new Map<string, string>();
  /** Every command card of this window, so a session shows its cards again when it is opened again. */
  private shellCards = new Map<string, ChatMessage>();

  private shellCard(id: string): ChatMessage | undefined {
    return this.state.messages.find((m) => m.id === id && m.shell) ?? this.shellCards.get(id);
  }

  /** A session's messages with the command cards that were run in it, each where it was run. */
  private withShellCards(messages: ChatMessage[], sessionId: string): ChatMessage[] {
    const cards = [...this.shellCards.values()].filter((c) => c.sessionId === sessionId);
    if (cards.length === 0) return messages;
    const out = [...messages];
    for (const card of cards.sort((a, b) => a.createdAt - b.createdAt)) {
      const at = out.findIndex((m) => m.createdAt > card.createdAt);
      out.splice(at === -1 ? out.length : at, 0, card);
    }
    return out;
  }

  private updateShell(id: string, patch: Partial<ShellRun>): void {
    const old = this.shellCard(id);
    if (!old?.shell) return;
    const card: ChatMessage = { ...old, shell: { ...old.shell, ...patch }, completedAt: patch.endedAt ?? old.completedAt };
    this.shellCards.set(id, card);
    const at = this.state.messages.findIndex((m) => m.id === id);
    if (at < 0) return;
    // Only the card goes to the view, several times a second while the command prints. A card from
    // before its conversation had an id cannot be told as an event of it: then all are sent.
    if (card.sessionId !== this.state.sessionId) return this.set({ messages: this.state.messages.map((m) => (m.id === id ? card : m)) });
    const messages = this.state.messages.slice();
    messages[at] = card;
    this.state = { ...this.state, messages };
    if (this.webviewReady) this.queueEvent({ type: 'message.updated', message: card });
  }

  /**
   * Run what the user typed after `!` in their shell, in the project folder. It is not sent to
   * the model: a card in the chat shows it, and "Send to agent" hands the output over with the
   * next message.
   */
  private async runShellCommand(command: string, rawText: string): Promise<void> {
    if (!this.host.workspaceTrusted()) {
      this.notify('warn', '! commands are off in untrusted workspaces. Trust the workspace to run them.');
      this.host.post({ type: 'insertText', text: rawText });
      return;
    }
    const cwd = this.host.cwd();
    if (!cwd) {
      this.notify('warn', 'Open a folder first: ! commands run in the project folder.');
      this.host.post({ type: 'insertText', text: rawText });
      return;
    }
    const now = Date.now();
    const id = newId('local_shell');
    const run: ShellRun = { id, command, cwd, status: 'running', startedAt: now, lines: 0, preview: [], tokens: 0 };
    const card: ChatMessage = { id, sessionId: this.state.sessionId ?? 'local', role: 'assistant', createdAt: now, parts: [], shell: run };
    this.shellCards.set(id, card);
    this.set({ messages: [...this.state.messages, card] });
    const handle = runShell({
      command,
      cwd,
      shell: this.host.shellPath(),
      everyMs: 200,
      onOutput: (output) => {
        // While it runs, the card shows the latest lines: cleaning all of a long output every tick would cost too much.
        const tail = cleanOutput(output.slice(-20_000));
        this.updateShell(id, { lines: (output.match(/\n/g)?.length ?? 0) + (output.endsWith('\n') ? 0 : 1), preview: tail.slice(-PREVIEW_LINES).map((text) => ({ text, kind: 'line' as const })) });
      },
    });
    this.shells.set(id, { handle, startedAt: now });
    void this.awakeTick();
    const res = await handle.done;
    this.shells.delete(id);
    const ended = Date.now();
    const lines = cleanOutput(res.output);
    const status: ShellRun['status'] = res.stopped ? 'stopped' : res.code === 0 ? 'done' : 'failed';
    const summary = shellSummary({ command, cwd, exitCode: res.code ?? undefined, status, ms: ended - now, lines, logPath: res.logPath });
    this.shellSummaries.set(id, summary);
    this.updateShell(id, { status, exitCode: res.code ?? undefined, endedAt: ended, lines: lines.length, preview: previewLines(lines), logPath: res.logPath, tokens: roughTokens(summary) });
    void this.awakeTick();
  }

  /** "Send to agent": the command's output (shortened when long) goes with the next message, as an attachment. */
  private shellToAgent(id: string): void {
    const run = this.shellCard(id)?.shell;
    const summary = this.shellSummaries.get(id);
    if (!run || !summary) return this.notify('warn', run?.status === 'running' ? 'The command is still running. Send its output once it has finished.' : 'That command\'s output is no longer here. Run it again.');
    const name = `! ${run.command.length > 40 ? `${run.command.slice(0, 39)}…` : run.command} (output)`;
    if (!this.state.attachments.some((a) => a.name === name && a.text === summary)) {
      this.set({ attachments: [...this.state.attachments, { id: newId('att'), kind: 'selection', name, mime: 'text/plain', text: summary, size: summary.length }] });
    }
    this.updateShell(id, { sent: true });
    this.host.post({ type: 'focusInput' });
  }

  /* -------------------------------------------------------- side questions */

  private asides = new Map<number, AbortController>();

  /**
   * A side question: answered from the conversation without becoming part of it. Engines that
   * can branch the session (`askAside`) answer from it; the others get a copy of the
   * conversation with the question, as a request of its own (`suggestTitle` with room to answer).
   */
  private async askAside(requestId: number, text: string, quote: string | undefined): Promise<void> {
    const engine = this.engine;
    const sessionId = this.state.sessionId;
    const reply = (answer: Omit<Extract<HostToWebview, { type: 'asideAnswer' }>, 'type' | 'requestId'>) => this.host.post({ type: 'asideAnswer', requestId, ...answer });
    if (!text.trim()) return reply({ error: 'Type a question first.', branched: false });
    if (!sessionId || !this.state.messages.some((m) => !m.id.startsWith('local_'))) return reply({ error: 'There is no conversation to ask about yet. Send a message first.', branched: false });
    if (!this.host.workspaceTrusted()) return reply({ error: 'Chat is disabled in untrusted workspaces. Trust the workspace to continue.', branched: false });
    // The question goes through the same last check as everything else (the engine is guarded); say so here.
    const o = this.secretOptions();
    if (o.check && !this.isLocalModel(this.state.engine, this.state.model) && checkText(`${text}\n${quote ?? ''}`, o).length) this.notify('info', 'A secret in your side question was masked before it was asked.');
    const abort = new AbortController();
    this.asides.set(requestId, abort);
    const model = this.state.model;
    const transcript = asideWithTranscript(this.state.messages, text, quote);
    try {
      let answer = engine.askAside ? await engine.askAside(sessionId, { model, text: asideRequest(text, quote), transcript }, abort.signal) : undefined;
      if (!answer && !abort.signal.aborted) {
        if (!engine.suggestTitle) throw new Error(`${ENGINE_LABELS[engine.id]} cannot answer side questions.`);
        const t = await engine.suggestTitle(sessionId, { model, text: transcript, maxTokens: 2048 }, abort.signal);
        answer = t && { ...t, branched: false };
      }
      if (abort.signal.aborted) return;
      if (!answer?.text.trim()) throw new Error('The model sent no answer. Try again, or ask it in the chat.');
      const used = answer.model ?? model;
      if (answer.usage && used) this.ledger.record({ engine: engine.id, sessionId, messageId: `aside_${newId('q')}`, model: used, usage: answer.usage, sessionTitle: this.state.sessions.find((x) => x.id === sessionId)?.title });
      const u = answer.usage;
      const name = used ? (this.state.providers.flatMap((p) => p.models).find((m) => m.providerId === used.providerId && m.modelId === used.modelId)?.name ?? used.modelId) : undefined;
      reply({ text: answer.text.trim(), model: name, cost: u?.cost || undefined, tokens: u ? u.input + u.output + u.cacheRead + u.cacheWrite : undefined, branched: answer.branched });
    } catch (err) {
      if (!abort.signal.aborted) reply({ error: withoutStack(errorMessage(err)), branched: false });
    } finally {
      this.asides.delete(requestId);
    }
  }

  /* ------------------------------------------------------------ keep awake */

  private readonly awake: KeepAwake;
  /** Checks run one after another, so two never start the system's tool twice. */
  private awakeChain: Promise<void> = Promise.resolve();
  private awakeTimer: ReturnType<typeof setTimeout> | undefined;
  /** When the open session's reply started, while it runs. */
  private busySince: number | undefined;
  /** When the current stretch of holding began. */
  private awakeFrom: number | undefined;
  /** The time limit ended this stretch; nothing is held again until the work is over. */
  private awakeGaveUp = false;
  private battery: { at: number; on: boolean | undefined } | undefined;
  /** How often the work is looked at again while something runs (the tests shorten it). */
  awakeCheckMs = 15_000;

  private awakeSetting(): AwakeState {
    return { mode: awakeMode(this.host.config<string>('keepAwake.mode', 'agents')), hours: awakeHours(this.host.config<number>('keepAwake.hours', 3)), screen: this.host.config<boolean>('keepAwake.screen', false) === true, holding: false };
  }

  private async setKeepAwake(msg: { mode?: AwakeMode; hours?: number; screen?: boolean }): Promise<void> {
    const next = { ...this.state.keepAwake };
    if (msg.mode !== undefined) next.mode = awakeMode(msg.mode);
    if (msg.hours !== undefined) next.hours = awakeHours(msg.hours);
    if (msg.screen !== undefined) next.screen = msg.screen === true;
    this.set({ keepAwake: next });
    await Promise.all([
      msg.mode !== undefined ? this.host.updateConfig('keepAwake.mode', next.mode) : undefined,
      msg.hours !== undefined ? this.host.updateConfig('keepAwake.hours', next.hours) : undefined,
      msg.screen !== undefined ? this.host.updateConfig('keepAwake.screen', next.screen) : undefined,
    ]).catch((err) => this.host.log.warn(`Could not save the keep-awake setting: ${errorMessage(err)}`));
    await this.awakeTick();
  }

  /**
   * Hold the computer awake while the work going on calls for it (see `awakeWanted`), and let
   * go as soon as it does not, when the time limit is reached, or when it runs on battery.
   */
  private awakeTick(): Promise<void> {
    this.awakeChain = this.awakeChain.then(() => this.awakeCheck()).catch((err) => this.host.log.warn(`Keep awake: ${errorMessage(err)}`));
    return this.awakeChain;
  }

  private async awakeCheck(): Promise<void> {
    if (this.disposed) return;
    if (this.awakeTimer) clearTimeout(this.awakeTimer);
    this.awakeTimer = undefined;
    const now = Date.now();
    const commandSince = [...this.shells.values()].reduce<number | undefined>((min, r) => (min === undefined || r.startedAt < min ? r.startedAt : min), undefined);
    const work = { busySince: this.busySince, agents: this.state.activity === 'idle' ? 0 : agentsRunning(this.state.messages), commands: this.shells.size, commandSince, now };
    const setting = this.state.keepAwake;
    const running = work.busySince !== undefined || work.commands > 0;
    let holding = false;
    let note: string | undefined;
    if (!running) this.awakeGaveUp = false;
    if (awakeWanted(setting.mode, work)) {
      this.awakeFrom ??= now;
      if (this.awakeGaveUp || now - this.awakeFrom >= setting.hours * 3600_000) {
        this.awakeGaveUp = true;
        note = `Stopped keeping the computer awake after ${setting.hours} ${setting.hours === 1 ? 'hour' : 'hours'} (the limit in the "/" menu).`;
      } else if (!this.awake.supported) {
        note = 'Keeping the computer awake is not possible on this system.';
      } else {
        if (!this.battery || now - this.battery.at > 5 * 60_000) this.battery = { at: now, on: await onBattery(this.awake.platformId) };
        if (this.battery.on) note = 'On battery, so the computer may sleep. Plug it in to keep it awake.';
        else {
          holding = await this.awake.hold(setting.screen);
          if (!holding) note = 'Could not keep the computer awake: the system tool for it did not start. See the OpenHub output for details.';
        }
      }
    }
    if (!holding) {
      this.awake.release();
      if (!awakeWanted(setting.mode, work)) this.awakeFrom = undefined;
    }
    if (this.disposed) return this.awake.release();
    if (holding !== this.state.keepAwake.holding || note !== this.state.keepAwake.note) this.set({ keepAwake: { ...this.state.keepAwake, holding, note } });
    this.host.awakeStatus(holding ? awakeLabel(work) : undefined, holding ? `OpenHub is keeping this computer from sleeping while ${work.agents > 0 ? 'agents work' : work.commands > 0 && work.busySince === undefined ? 'a command runs' : 'a reply runs'}${setting.screen ? ', with the screen on' : ''}. Change it in the "/" menu, Keep computer awake.` : undefined);
    if (running) this.awakeTimer = setTimeout(() => void this.awakeTick(), this.awakeCheckMs);
  }

  private localMessage(markdown: string): void {
    const now = Date.now();
    const message: ChatMessage = { id: newId('local_msg'), sessionId: this.state.sessionId ?? 'local', role: 'assistant', createdAt: now, completedAt: now, parts: [{ id: newId('prt'), type: 'text', text: markdown }] };
    this.set({ messages: [...this.state.messages, message] });
  }

  private async runBuiltin(name: string, args: string): Promise<void> {
    const engine = this.engine;
    const caps = engine.capabilities;
    const unsupported = () => this.notify('warn', `/${name} is not supported by the ${ENGINE_LABELS[engine.id]} engine.`);
    const needSession = (): string | undefined => {
      if (!this.state.sessionId) this.notify('warn', `/${name} needs an active session.`);
      return this.state.sessionId;
    };
    switch (name) {
      case 'new':
      case 'clear':
        return this.newSession();
      case 'sessions':
        return this.openPanel('sessions');
      case 'mcp':
        void this.refreshMcp(true);
        return this.openPanel('mcp');
      case 'usage':
        this.pushUsage();
        return this.openPanel('usage');
      case 'goal':
        return this.workflow.goalCommand(args);
      case 'bookmarks':
        return this.openPanel('bookmarks');
      case 'help':
        return this.localMessage(helpMarkdown(this.state.commands));
      case 'doctor':
        return this.doctor();
      case 'feedback': {
        const first = args.split(/\s+/, 1)[0]?.toLowerCase() ?? '';
        if (first === 'link' && args.trim().toLowerCase() === 'link') return this.copyFeedbackLink();
        const kind = first === 'bug' || first === 'idea' || first === 'other' ? first : undefined;
        return this.openFeedback(kind, kind ? args.slice(first.length).trim() : args);
      }
      case 'stop':
        return this.abort();
      case 'later': {
        if (!args) {
          const n = this.state.scheduled.length;
          return this.notify('info', `${n ? `${n} scheduled ${n === 1 ? 'message' : 'messages'}, listed above the message box. ` : ''}Send a message later with /later <when> <message>, for example: /later 30m run the tests · /later 14:30 … · /later tomorrow 9am … · /later next … (after this reply).`);
        }
        const when = parseWhen(args, Date.now());
        if ('error' in when) return this.notify('warn', when.error);
        if (!when.text && this.state.attachments.length === 0) return this.notify('warn', 'Add the message after the time, for example: /later 30m run the tests');
        return this.schedule(when.text, when.at);
      }
      case 'preview':
        if (!args) return this.notify('info', 'Ask for a visual answer with /preview <request>, for example: /preview a chart of the test durations in this repo. The reply is drawn in the chat: HTML, CSS, tables and inline SVG, without scripts or anything from the network.');
        return this.send(previewPrompt(args));
      case 'design':
        if (!args) return this.notify('info', 'Ask for designs with /design <request>, for example: /design a settings screen for this app, three options. They are drawn on a canvas while the model writes them.');
        return this.send(designPrompt(args));
      case 'attach':
        return this.askForFiles();
      case 'context':
        return this.pickSessionContext(args);
      case 'providers':
        return this.manageProviders();
      case 'login':
        return this.accountMenu();
      case 'auto':
        return this.setApprovals(args.toLowerCase() === 'off' ? 'ask' : 'auto');
      case 'ask':
        return this.setApprovals('ask');
      case 'model': {
        if (!args) return this.openPanel('models');
        const match = this.modelNamed(args);
        if (!match) return this.notify('warn', `No model matches "${args}".`);
        await this.pickedModel({ providerId: match.providerId, modelId: match.modelId });
        return this.notify('info', `Model: ${match.name}`);
      }
      case 'effort': {
        const model = this.currentModel();
        const levels = model?.efforts ?? [];
        if (levels.length === 0) return this.notify('info', model?.effortNote ?? NO_EFFORT);
        const names = levels.map((e) => effortLabel(e.id).toLowerCase()).join(', ');
        const current = this.state.effort ? effortLabel(this.state.effort) : `default${model?.defaultEffort ? ` (${effortLabel(model.defaultEffort)})` : ''}`;
        if (!args) return this.notify('info', `Effort for ${model!.name}: ${current}. Levels: ${names}. Set one with /effort <level>; /effort default goes back to the model's own.`);
        if (this.state.aids.mix) await this.aids.handle({ kind: 'mix', on: false });
        if (/^(default|auto|reset)$/i.test(args)) {
          await this.setEffort(undefined);
          return this.notify('info', `Effort: the model's default${model?.defaultEffort ? ` (${effortLabel(model.defaultEffort)})` : ''}.`);
        }
        const match = matchEffort(args, levels);
        if (!match) return this.notify('warn', `${model!.name} has no "${args}" effort level. It has: ${names}.`);
        await this.setEffort(match.id);
        return this.notify('info', `Effort: ${effortLabel(match.id)}${isCostlyEffort(match.id) ? '. This level uses your limits much faster.' : ''}`);
      }
      case 'agent': {
        if (!caps.agents || this.state.agents.length === 0) return unsupported();
        const match = args ? this.state.agents.find((a) => a.name.toLowerCase() === args.toLowerCase()) : await this.host.pick(this.state.agents.map((a) => ({ label: a.name, detail: a.description, value: a })), { title: 'OpenHub: Select Agent' });
        if (!match) return args ? this.notify('warn', `No agent named "${args}".`) : undefined;
        await this.setAgent(match.name);
        return this.notify('info', `Agent: ${match.name}`);
      }
      case 'engine': {
        if (!args) return this.pickEngine();
        const q = args.toLowerCase();
        const id = (Object.keys(ENGINE_LABELS) as EngineId[]).find((e) => e === q || ENGINE_LABELS[e].toLowerCase().includes(q) || (q === 'byok' && e === 'direct') || (q === 'copilot' && e === 'vscode-lm') || (q === 'claude' && e === 'claude-code') || (q === 'chatgpt' && e === 'codex'));
        return id ? this.setEngine(id) : this.notify('warn', `Unknown engine "${args}".`);
      }
      case 'avatar': {
        const a = args.toLowerCase();
        if (a === 'buddy' || a === 'dots' || a === 'bot' || a === 'orb') return this.setAvatar({ enabled: true, style: avatarStyle(a) });
        return this.setAvatar({ enabled: a === 'on' ? true : a === 'off' ? false : !this.state.avatar.enabled });
      }
      case 'move': {
        const a = args.toLowerCase();
        const to = a === 'left' || a === 'right' || a === 'editor' ? a : await this.host.pick([{ label: 'Right side bar', detail: 'Next to the editor, like other chat views', value: 'right' as const }, { label: 'Left side bar', value: 'left' as const }, { label: 'Editor tab', detail: 'A full-size chat you can split or move to its own window', value: 'editor' as const }], { title: 'OpenHub: Where should the chat live?' });
        if (to) await this.guard('Could not move the chat', () => this.host.moveView(to));
        return;
      }
      case 'zoom': {
        const a = args.toLowerCase().replace('%', '');
        if (a === 'in' || a === '+') return this.zoom(0.1);
        if (a === 'out' || a === '-') return this.zoom(-0.1);
        const n = Number(a);
        // 10 and above is a percentage ("/zoom 125"); smaller numbers are a multiplier ("/zoom 1.25").
        return this.setZoom(a === '' || a === 'reset' || !Number.isFinite(n) ? 1 : n >= 10 ? n / 100 : n);
      }
      case 'rename': {
        const id = needSession();
        if (!id) return;
        const title = args || (await this.host.input({ title: 'Rename session', value: this.state.sessions.find((s) => s.id === id)?.title }));
        if (title) {
          // The user's name stands: the session is never named automatically after this.
          this.namer.userRenamed(engine.id, id);
          await this.guard('Could not rename', () => engine.renameSession(id, title));
        }
        return;
      }
      case 'export':
        return this.exportSession();
      case 'compact': {
        const id = needSession();
        if (!id) return;
        if (!caps.compact || !engine.compactSession) return unsupported();
        const compacted = await this.guard('Could not compact', () => engine.compactSession!(id, this.state.model).then(() => true));
        if (compacted) {
          this.cue('compact');
          await this.aids.lessons.sentGone();
        }
        return;
      }
      case 'undo':
      case 'redo': {
        const id = needSession();
        if (!id) return;
        const fn = name === 'undo' ? engine.undo : engine.redo;
        if (!caps.undo || !fn) return unsupported();
        await this.guard(`Could not ${name}`, () => fn.call(engine, id));
        await this.openSession(id);
        return;
      }
      case 'share':
      case 'unshare': {
        const id = needSession();
        if (!id) return;
        if (!caps.share || !engine.shareSession) return unsupported();
        const session = await this.guard(`Could not ${name}`, () => engine.shareSession!(id, name === 'share'));
        if (session?.shareUrl) {
          await this.host.copy(session.shareUrl);
          this.localMessage(`Share link copied to the clipboard: ${session.shareUrl}`);
        } else if (session) this.notify('info', 'Share link removed.');
        return;
      }
      case 'fork': {
        const id = needSession();
        if (!id) return;
        if (!caps.fork || !engine.forkSession) return unsupported();
        const forked = await this.guard('Could not fork', () => engine.forkSession!(id));
        if (forked) {
          await this.refreshSessions();
          await this.openSession(forked.id);
        }
        return;
      }
      default:
        return;
    }
  }

  private async exportSession(): Promise<void> {
    const session = this.state.sessions.find((s) => s.id === this.state.sessionId);
    if (!session) return this.notify('warn', '/export needs an active session.');
    const lines = [`# ${session.title}`, '', `_${ENGINE_LABELS[session.engine]} · ${new Date(session.createdAt).toISOString()}_`, ''];
    for (const m of this.state.messages) {
      if (m.id.startsWith('local_')) continue;
      lines.push(`## ${m.role === 'user' ? 'User' : `Assistant${m.model ? ` (${m.model.providerId}/${m.model.modelId})` : ''}`}`, '');
      for (const p of m.parts) {
        if (p.type === 'text') lines.push(m.role === 'user' ? splitPreviewPrompt(p.text).text : p.text, '');
        else if (p.type === 'tool') lines.push(`> **${p.tool}**${p.title ? ` — ${p.title}` : ''} _(${p.status})_`, '');
        else if (p.type === 'file') lines.push(`> Attached: ${p.filename}`, '');
      }
      if (m.usage) lines.push(`_Tokens: ${m.usage.input} in · ${m.usage.output} out${m.usage.cost ? ` · $${m.usage.cost.toFixed(4)}` : ''}_`, '');
    }
    await this.host.saveText(`${session.title.replace(/[^\w.-]+/g, '-').slice(0, 60) || 'session'}.md`, lines.join('\n'));
  }

  /** Change the chat's text size by a step (0.1 = 10 %). */
  zoom(delta: number): Promise<void> {
    return this.setZoom(this.state.zoom + delta);
  }

  async setZoom(value: number): Promise<void> {
    const zoom = clampZoom(value);
    this.set({ zoom });
    await this.host.updateConfig('chat.zoom', zoom);
  }

  async setAvatar(patch: { enabled?: boolean; style?: AvatarStyle; moves?: MovesSetting; remarks?: boolean; memes?: boolean; outfit?: OutfitName | 'none'; outfitEach?: boolean }): Promise<void> {
    const clean = { enabled: patch.enabled, style: patch.style, moves: patch.moves === undefined ? undefined : movesSetting(patch.moves), remarks: typeof patch.remarks === 'boolean' ? patch.remarks : undefined, memes: typeof patch.memes === 'boolean' ? patch.memes : undefined };
    const avatar = { ...this.state.avatar, ...Object.fromEntries(Object.entries(clean).filter(([, v]) => v !== undefined)) };
    this.set({ avatar });
    if (clean.enabled !== undefined) await this.host.updateConfig('avatar.enabled', avatar.enabled);
    if (clean.style !== undefined) await this.host.updateConfig('avatar.style', avatar.style);
    if (clean.moves !== undefined) await this.host.updateConfig('avatar.moves', avatar.moves);
    if (clean.remarks !== undefined) await this.host.updateConfig('avatar.remarks', avatar.remarks);
    if (clean.memes !== undefined) await this.host.updateConfig('avatar.memes', avatar.memes);
    if (typeof patch.outfitEach === 'boolean') {
      // What he wears stays on him: with a pick for each project it is this one's, else everyone's.
      const worn = this.state.avatar.outfit ?? 'none';
      if (patch.outfitEach) await this.host.state.update(PROJECT_OUTFIT_KEY, worn);
      this.set({ avatar: { ...this.state.avatar, outfitEach: patch.outfitEach } });
      await this.host.updateConfig('avatar.outfitPerProject', patch.outfitEach);
      if (!patch.outfitEach) await this.host.updateConfig('avatar.outfit', worn);
    }
    if (patch.outfit !== undefined) {
      const outfit = outfitName(patch.outfit);
      this.set({ avatar: { ...this.state.avatar, outfit } });
      if (this.state.avatar.outfitEach) await this.host.state.update(PROJECT_OUTFIT_KEY, outfit ?? 'none');
      else await this.host.updateConfig('avatar.outfit', outfit ?? 'none');
    }
  }

  /** The start screen's weather. Read in the constructor too, so from the host alone. */
  private weatherSetting(): WeatherSetting {
    const all = this.host.config<unknown>('chat.weather', DEFAULT_WEATHER.all), engines: WeatherSetting['engines'] = {};
    for (const [id, key] of Object.entries(ENGINE_WEATHER_KEYS) as [EngineId, string][]) {
      const own = this.host.config<unknown>(`chat.engineWeather.${key}`, 'same');
      if (isWeather(own)) engines[id] = own;
    }
    return { all: isWeather(all) ? all : DEFAULT_WEATHER.all, engines, random: this.host.config<boolean>('chat.weatherRandom', false) === true };
  }

  /** The companion's settings: on or off, its style, and which of Agent Smith's moves he plays. */
  private avatarSetting(): ViewState['avatar'] {
    const each = this.host.config<boolean>('avatar.outfitPerProject', false) === true;
    return { enabled: this.host.config<boolean>('avatar.enabled', true), style: avatarStyle(this.host.config<string>('avatar.style', 'buddy')), moves: movesSetting(this.host.config<string>('avatar.moves', 'all')), remarks: this.host.config<boolean>('avatar.remarks', true) !== false, memes: this.host.config<boolean>('avatar.memes', false) === true, outfit: outfitFor(this.host.config<string>('avatar.outfit', 'none'), each, this.host.state.get(PROJECT_OUTFIT_KEY)), outfitEach: each, project: path.basename(this.host.cwd() ?? '') || undefined };
  }

  /** Tells the companion about something the rest of the state does not show (a rewind or fork, a compaction). */
  private cue(kind: 'rewind' | 'compact'): void {
    this.set({ companionCue: { kind, nonce: (this.state.companionCue?.nonce ?? 0) + 1 } });
  }

  /** The user trusted the workspace: engines may start now. */
  async onTrustChanged(): Promise<void> {
    this.set({ trusted: this.host.workspaceTrusted() });
    await this.activate();
  }

  /** Settings changed outside the chat view. */
  /** The notification settings changed (in the chat's panel or in VS Code's settings). */
  onNotifyConfigChanged(): void {
    this.set({ notify: readNotify(this.host) });
    this.attentionChanged();
  }

  onConfigChanged(providersChanged = true): void {
    if (approvalMode(this.host.config<string>('approvals', 'ask')) !== this.state.approvals) this.tellApprovals();
    this.set({ avatar: this.avatarSetting(), zoom: clampZoom(this.host.config<number>('chat.zoom', 1)), backgroundAfter: this.backgroundAfter(), htmlPreview: this.host.config<boolean>('chat.htmlPreview', true) !== false, liveVisuals: this.host.config<boolean>('chat.liveVisuals', true) !== false, providerColors: this.host.config<boolean>('chat.providerColors', true) !== false, livingStart: this.host.config<boolean>('chat.livingStart', true) !== false, weather: this.weatherSetting(), winterLook: this.host.config<boolean>('winterLook', true) !== false, suggestNext: this.host.config<boolean>('suggestNext', false) === true, changesCardOpen: this.host.config<boolean>('changes.cardStartsOpen', false) === true, trusted: this.host.workspaceTrusted(), approvals: approvalMode(this.host.config<string>('approvals', 'ask')), keepAwake: { ...this.state.keepAwake, ...this.awakeSetting() } });
    if (this.state.livingStart && this.state.trusted) void this.yourName.look();
    this.aids.newer.check();
    void this.awakeTick();
    this.aids.configChanged();
    if (providersChanged && (this.state.engine === 'direct' || this.state.engine === 'vscode-lm')) this.debounce('config', 400, () => void this.restartEngine());
  }

  /** The dictation shortcut from VS Code's keybinding (or the command palette): the webview decides tap or hold. */
  dictateKey(): void {
    this.host.post({ type: 'dictateKey' });
  }

  showPanel(name: 'mcp' | 'usage' | 'sessions' | 'models' | 'feedback' | 'notifications' | 'changes' | 'secrets' | 'protected' | 'dictation'): void {
    if (name === 'dictation') void this.dictation.check();
    if (name === 'feedback') return this.openFeedback();
    if (name === 'mcp') void this.refreshMcp(true);
    if (name === 'usage') this.pushUsage();
    this.openPanel(name);
  }

  /* ------------------------------------------------- feedback & diagnostics */

  /** Versions, platform and engine states: what a report needs, with nothing personal in it. */
  diagnostics(): string {
    const s = this.state;
    return diagnosticsMarkdown({
      env: this.host.environment(),
      engine: s.engine,
      engines: [...this.engines.values()].map((e) => e.status()),
      model: s.model,
      approvals: s.approvals,
      avatar: { ...s.avatar, renderer: this.avatarRenderer },
      trusted: s.trusted,
    });
  }

  /** Show the feedback form, optionally started with a kind and some text. */
  openFeedback(kind?: FeedbackKind, text?: string): void {
    this.set({ diagnostics: this.diagnostics(), feedbackDraft: kind || text ? { kind: kind ?? 'bug', text: text ?? '' } : undefined });
    this.openPanel('feedback');
  }

  /**
   * Open a pre-filled issue on GitHub in the user's browser. They review it there and press
   * Submit themselves; the extension sends nothing on its own.
   */
  async submitFeedback(input: { kind: FeedbackKind; title: string; description: string; includeDiagnostics: boolean; copyLink?: boolean }): Promise<void> {
    const slug = this.host.repository();
    if (!slug) return this.notify('error', 'This build does not say where its GitHub repository is, so feedback cannot be opened.');
    const description = input.description.trim();
    if (!description && !input.title.trim()) return this.notify('warn', 'Write a few words first.');
    const url = buildIssueUrl(slug, { kind: feedbackKind(input.kind), title: input.title, description, diagnostics: input.includeDiagnostics ? this.diagnostics() : '' });
    this.lastFeedbackUrl = url;
    this.set({ feedbackDraft: undefined });
    if (input.copyLink) return this.copyFeedbackLink();
    if ((await this.guard('Could not open GitHub', () => this.host.openExternal(url).then(() => true))) !== true) return;
    // A card that stays in the chat: GitHub's own error says nothing about why it refused.
    this.localMessage(
      [
        '**Your feedback is open on GitHub.** Review it there and press **Create**.',
        '',
        `If GitHub answers *Unable to create issue*, that browser is signed in with a company-managed GitHub account (the page says "Users managed by …"). GitHub does not let those accounts post outside their company. Use a personal GitHub account instead: \`/feedback link\` copies the pre-filled link, to paste into a private window or another browser. Or [open it again](${url}).`,
      ].join('\n'),
    );
  }

  /** Copy the link of the last feedback, to open where another GitHub account is signed in. */
  private async copyFeedbackLink(): Promise<void> {
    if (!this.lastFeedbackUrl) return this.notify('info', 'There is no feedback link yet. Type /feedback and fill in the form first.');
    await this.host.copy(this.lastFeedbackUrl);
    this.notify('info', 'Link copied. Paste it into a browser or private window where you are signed in to GitHub with a personal account.');
  }


  /** How soon the latest replies started, per engine that has answered in this window. */
  private replyStartLines(): string[] {
    const lines: string[] = [];
    for (const [engine, turns] of this.turnTimer.recent()) {
      const line = doctorTimingLine(ENGINE_LABELS[engine], turns);
      if (line) lines.push(`- Reply start, ${line}`);
      const stages = turns[turns.length - 1]?.stages;
      if (stages) lines.push(`- Where the time went, ${stagesLine(ENGINE_LABELS[engine], stages)}`);
    }
    return lines.length ? lines : ['- Reply start: no message answered in this window yet'];
  }

  /** `/doctor`: what is installed and working, shown in the chat. Nothing leaves the machine. */
  private doctor(): void {
    const env = this.host.environment();
    const statuses = [...this.engines.values()].map((e) => e.status());
    const mark = (state: string) => (state === 'ready' ? 'ready' : state === 'idle' ? 'not started' : state);
    const rows = statuses.map((st) => `| ${ENGINE_LABELS[st.engine]}${st.engine === this.state.engine ? ' (active)' : ''} | ${mark(st.state)} | ${st.version ?? ''} | ${(st.detail ?? '').replace(/\|/g, '\\|').replace(/\s+/g, ' ')} |`);
    const mcpOn = this.state.mcp.filter((m) => m.status === 'connected').length;
    this.localMessage(
      [
        '**OpenHub doctor**',
        '',
        `- Version: ${env.extensionVersion}`,
        `- Editor: ${env.editor} (${env.ui}${env.remote ? `, remote: ${env.remote}` : ''})`,
        `- OS: ${osLabel(env)}`,
        `- Workspace: ${this.host.cwd() ? (this.state.trusted ? 'trusted' : 'not trusted, so engines stay off') : 'no folder open'}`,
        `- Model: ${this.state.model ? `${this.state.model.providerId}/${this.state.model.modelId}` : 'none selected'}`,
        `- MCP servers: ${mcpOn} of ${this.state.mcp.length} connected`,
        ...this.replyStartLines(),
        `- Companion: ${this.state.avatar.enabled ? `${this.state.avatar.style}${this.avatarRenderer ? ` (${this.avatarRenderer})` : ''}` : 'off'}`,
        '',
        '| Engine | State | Version | Detail |',
        '|---|---|---|---|',
        ...rows,
        '',
        'Engines that are "not started" are checked when you switch to them (`/engine`). If a CLI is installed but not found, set its path in settings, then run *OpenHub: Restart Active Engine*. `/feedback` reports a problem with these details attached.',
      ].join('\n'),
    );
  }

  /* ------------------------------------------------------------ providers */

  async manageProviders(): Promise<void> {
    if (this.engine.account) return this.accountMenu();
    if (this.state.engine === 'opencode' && this.engine.status().state === 'ready') {
      // What is signed in already (a login made with `opencode auth login` counts) is said first.
      const usable = this.state.providers.filter((p) => p.models.length > 0).map((p) => p.name);
      const placeholder = usable.length ? `Ready to use: ${listNames(usable)}` : 'opencode has no model provider yet';
      // A subscription first; an API key (billed per token) only as the fallback.
      const choice = await this.host.pick(
        [
          { label: '$(sign-in) Sign in with a subscription…', description: 'recommended', detail: 'ChatGPT Plus/Pro, GitHub Copilot, GitLab Duo and other plans opencode supports. No per-token charges.', value: 'login' as const },
          { label: '$(key) Use an API key instead…', description: 'billed per token', detail: 'For providers without a subscription sign-in. Stored by opencode on this computer.', value: 'key' as const },
          { label: '$(settings-gear) Manage Direct BYOK providers (no opencode needed)…', value: 'direct' as const },
        ],
        { title: 'OpenHub: Connect opencode to a model provider', placeholder },
      );
      if (choice === 'login') return this.signInOpencode();
      if (choice === 'key') return this.connectOpencodeProvider();
      if (choice !== 'direct') return;
    }
    await this.manageDirectProviders();
  }

  /** Providers opencode can connect, with their sign-in methods (subscriptions are `oauth`). */
  private async opencodeProviders(): Promise<ProviderInfo[] | undefined> {
    const engine = this.engine;
    if (!engine.listConnectableProviders) return undefined;
    return this.guard('Could not list providers', () => engine.listConnectableProviders!());
  }

  /** Run `opencode auth login` in a terminal, straight to one provider's sign-in when chosen. */
  private runOpencodeLogin(target?: { provider: string; methodId?: string; methodLabel?: string; answers?: Record<string, unknown> }): void {
    const exe = this.engine.terminalExe?.() ?? 'opencode';
    const args = this.engine.terminalLoginArgs?.(target) ?? ['auth', 'login'];
    this.host.runInTerminal('opencode auth', [exe, ...args.map(shellArg)].join(' '));
    this.notify('info', 'Finish signing in in the terminal. The new models show up here by themselves.');
  }

  /** Pick a subscription sign-in (ChatGPT, Copilot, …) and run it: in the browser where opencode can, else in a terminal. */
  private async signInOpencode(): Promise<void> {
    const providers = (await this.opencodeProviders()) ?? [];
    type Target = { provider: ProviderInfo; method: AuthMethod } | 'other';
    const order = ['openai', 'github-copilot', 'opencode', 'anthropic', 'claude-agent', 'google', 'gitlab', 'xai'];
    const rank = (id: string) => (order.includes(id) ? order.indexOf(id) : order.length);
    const items: PickItem<Target>[] = providers
      .flatMap((p) => (p.authMethods ?? []).filter((m) => m.type !== 'api').map((m) => ({ p, m })))
      .sort((x, y) => rank(x.p.id) - rank(y.p.id) || x.p.name.localeCompare(y.p.name))
      .map(({ p, m }) => ({
        label: `${p.connected ? '$(check)' : '$(sign-in)'} ${p.name}`,
        description: [m.label, p.connected ? `signed in${p.account && p.account !== p.name ? ` as ${p.account}` : ''}` : '', p.problem ? 'needs a new sign-in' : ''].filter(Boolean).join(' · '),
        detail: p.problem,
        value: { provider: p, method: m },
      }));
    items.push({ label: '$(terminal) Another provider…', detail: 'Choose in the terminal from everything opencode supports.', value: 'other' });
    const target = await this.host.pick(items, { title: 'Sign in to opencode with a subscription', placeholder: 'Your plan is used: no API key, no per-token charges' });
    if (!target) return;
    if (target === 'other') return this.runOpencodeLogin();
    await this.connectWith(target.provider, target.method);
  }

  /** Connect one provider the chosen way. OpenCode 2 does it from here; OpenCode 1 needs its CLI in a terminal. */
  private async connectWith(provider: ProviderInfo, method: AuthMethod): Promise<void> {
    const engine = this.engine;
    if (!engine.directSignIn || !method.id || !engine.beginProviderSignIn || !engine.finishProviderSignIn) {
      return this.runOpencodeLogin({ provider: provider.id, methodId: method.id, methodLabel: method.label });
    }
    const answers = await this.askAuthFields(provider, method);
    if (!answers) return;
    if (method.type === 'external') {
      if (!engine.connectProviderExternal) return;
      const ok = await this.guard(`Could not connect ${provider.name}`, () => engine.connectProviderExternal!(provider.id, method.id!, answers).then(() => true));
      if (ok) this.signedIn(provider);
      return;
    }
    this.cancelProviderSignIn();
    const attempt = await engine.beginProviderSignIn(provider.id, method.id, answers).catch((err) => {
      this.notify('error', `Could not start the ${provider.name} sign-in: ${errorMessage(err)} You can also sign in from a terminal: /providers, "Sign in with a subscription", "Another provider".`);
      return undefined;
    });
    if (!attempt) return;
    const abort = new AbortController();
    this.providerSignIn = { engine, provider: provider.id, attempt: attempt.id, abort };
    // A device code ("enter ABCD-1234 on that page") goes to the clipboard, so it only has to be pasted.
    const code = deviceCode(attempt.instructions);
    if (code) await this.host.copy(code).catch(() => undefined);
    const opened = await this.host.openExternal(attempt.url).then(
      () => true,
      () => false,
    );
    const steps = [opened ? `Finish signing in to ${provider.name} in your browser.` : `Open ${attempt.url} to sign in to ${provider.name}.`];
    if (code) steps.push(`Enter the code ${code} there (it is on the clipboard).`);
    else if (attempt.instructions) steps.push(attempt.instructions);
    if (attempt.mode === 'auto') steps.push('The models show up here when it is done.');
    this.notify('info', steps.join(' '));
    let pasted: string | undefined;
    if (attempt.mode === 'code') {
      pasted = (await this.host.input({ title: `${provider.name}: paste the code the page shows after signing in`, placeholder: 'Authorization code', password: true }))?.trim();
      if (!pasted) {
        if (this.providerSignIn?.attempt === attempt.id) this.cancelProviderSignIn();
        return;
      }
    }
    // The browser part takes as long as the person takes; do not hold up the chat for it.
    void engine.finishProviderSignIn(provider.id, attempt, pasted, abort.signal).then(
      () => {
        if (this.providerSignIn?.attempt === attempt.id) this.providerSignIn = undefined;
        this.signedIn(provider);
      },
      (err) => {
        const current = this.providerSignIn?.attempt === attempt.id;
        if (current) this.providerSignIn = undefined;
        if (!abort.signal.aborted && current) this.notify('error', `${provider.name} sign-in did not finish: ${errorMessage(err)}`);
      },
    );
  }

  private signedIn(provider: ProviderInfo): void {
    this.notify('info', `Signed in to ${provider.name}. Pick one of its models with the model button.`);
    this.debounce('catalog', 300, () => void this.refreshCatalog());
  }

  /** Stop waiting for a browser sign-in (a new one was started, or the engine went away). */
  private cancelProviderSignIn(): void {
    const pending = this.providerSignIn;
    if (!pending) return;
    this.providerSignIn = undefined;
    pending.abort.abort();
    void pending.engine.cancelProviderSignIn?.(pending.provider, pending.attempt).catch(() => undefined);
  }

  /** Ask what a sign-in needs first (which GitHub, an Azure resource name). `undefined`: cancelled. */
  private async askAuthFields(provider: ProviderInfo, method: AuthMethod): Promise<Record<string, unknown> | undefined> {
    const answers: Record<string, unknown> = {};
    for (const field of method.fields ?? []) {
      if (field.hidden) {
        if (field.default !== undefined) answers[field.key] = field.default;
        continue;
      }
      if (!(field.when ?? []).every((w) => (w.op === 'neq' ? answers[w.key] !== w.value : answers[w.key] === w.value))) continue;
      const title = `${provider.name}: ${field.title}`;
      let value: unknown;
      if (field.type === 'boolean') {
        value = await this.host.pick([{ label: 'Yes', value: true }, { label: 'No', value: false }], { title, placeholder: field.description });
      } else if (field.options?.length) {
        // One choice that is the usual one needs no question.
        value = field.options.length === 1 ? field.options[0].value : await this.host.pick(field.options.map((o) => ({ label: o.label, description: o.description, value: o.value })), { title, placeholder: field.description });
      } else {
        const text = await this.host.input({ title, prompt: field.description, placeholder: field.placeholder, value: field.default === undefined ? undefined : String(field.default) });
        value = text === undefined ? undefined : field.type === 'number' ? Number(text) : text.trim();
      }
      if (value === undefined) return undefined;
      if (value === '' || (typeof value === 'number' && Number.isNaN(value))) {
        if (field.required) {
          this.notify('warn', `${field.title} is needed to sign in to ${provider.name}.`);
          return undefined;
        }
        continue;
      }
      answers[field.key] = value;
    }
    return answers;
  }


  /* -------------------------------------------------------------- account */

  /** Sign-in options of the active engine; engines without their own account show the provider options. */
  async accountMenu(): Promise<void> {
    const engine = this.engine;
    const account = engine.account;
    if (!account) {
      if (engine.id === 'opencode' && engine.status().state === 'ready') return this.manageProviders();
      if (engine.id === 'direct') return this.manageDirectProviders();
      return this.notify('info', `${ENGINE_LABELS[engine.id]} signs in through VS Code. Use /engine to pick another engine.`);
    }
    const status = (await this.refreshAuth()) ?? this.state.auth;
    const mode = account.mode();
    const hasKey = !!(await this.host.secrets.get(account.secretKey));
    const plan = engine.id === 'claude-code' ? 'Claude Pro or Max plan' : engine.id === 'grok' ? 'SuperGrok or X Premium+ plan' : 'ChatGPT Plus, Pro or Team plan';
    type Action = 'signIn' | 'device' | 'apiKey' | 'useAccount' | 'removeKey' | 'signOut';
    const items: PickItem<Action>[] = [
      { label: `$(sign-in) Sign in with your ${account.accountName} account`, description: mode === 'subscription' && status?.signedIn && status.billing !== 'apiKey' ? 'signed in' : 'recommended', detail: `Uses your ${plan}. No per-token API charges. Opens the browser.`, value: 'signIn' },
    ];
    if (engine.id === 'codex' || engine.id === 'grok') items.push({ label: '$(device-mobile) Sign in with a device code', detail: 'For remote, SSH, WSL or container setups where the browser cannot reach this machine.', value: 'device' });
    if (mode === 'apiKey') items.push({ label: `$(account) Use my ${account.accountName} account again`, detail: 'Stop using the API key and bill your subscription.', value: 'useAccount' });
    items.push({ label: `$(key) ${hasKey ? 'Replace the API key' : 'Use an API key instead'}`, description: mode === 'apiKey' ? 'in use' : undefined, detail: `Billed per token by ${engine.id === 'claude-code' ? 'Anthropic' : engine.id === 'grok' ? 'xAI' : 'OpenAI'}, usually far more than a subscription. Stored in VS Code Secret Storage.`, value: 'apiKey' });
    if (hasKey) items.push({ label: '$(trash) Remove the stored API key', value: 'removeKey' });
    if (mode === 'subscription' && status?.signedIn) items.push({ label: `$(sign-out) Sign out of ${account.accountName}`, detail: 'Signs the CLI out on this computer (also outside VS Code).', value: 'signOut' });
    const now = status?.signedIn ? status.label ?? 'signed in' : status?.signedIn === false ? 'not signed in' : 'sign-in status unknown';
    const action = await this.host.pick(items, { title: `${ENGINE_LABELS[engine.id]}: ${now}` });
    switch (action) {
      case 'signIn':
        return this.signIn(false);
      case 'device':
        return this.signIn(true);
      case 'apiKey':
        return this.useApiKey();
      case 'useAccount':
        await this.host.updateConfig(account.modeSetting, 'subscription');
        await this.refreshAuth();
        if (this.state.auth?.signedIn === false) return this.signIn(false);
        return this.notify('info', `${ENGINE_LABELS[engine.id]} now uses your ${account.accountName} account.`);
      case 'removeKey':
        await this.host.secrets.delete(account.secretKey);
        if (mode === 'apiKey') await this.host.updateConfig(account.modeSetting, 'subscription');
        await this.refreshAuth();
        return this.notify('info', 'API key removed.');
      case 'signOut':
        this.host.runInTerminal(`${ENGINE_LABELS[engine.id]} sign-out`, account.logoutCommand());
        this.debounce('auth', 4000, () => void this.refreshAuth());
        return;
      default:
        return;
    }
  }

  /** Sign in with the engine's own account (Claude / ChatGPT) in a terminal, then wait for it to finish. */
  async signIn(deviceCode = false): Promise<void> {
    const engine = this.engine;
    const account = engine.account;
    if (!account) return this.accountMenu();
    if (engine.status().state !== 'ready') return this.notify('warn', engine.status().detail ?? `${ENGINE_LABELS[engine.id]} is not available.`);
    if (account.mode() !== 'subscription') await this.host.updateConfig(account.modeSetting, 'subscription');
    this.host.runInTerminal(`${ENGINE_LABELS[engine.id]} sign-in`, account.loginCommand({ deviceCode }));
    this.notify('info', `Finish signing in with your ${account.accountName} account in the browser. The chat picks it up by itself.`);
    this.waitForSignIn(engine.id);
  }

  /* ----------------------------------------------- installing an engine's CLI */

  /** How often an install under way is looked for, and for how long. */
  installCheckMs = 3000;
  private installTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * Install the active engine's CLI with npm in a terminal, where the user sees what happens, and
   * start the engine by itself once the CLI is there. Only after a click on the card.
   */
  async installEngine(): Promise<void> {
    const engine = this.engine;
    const command = INSTALL_COMMANDS[engine.id];
    if (!command || !this.host.workspaceTrusted()) return;
    this.stopInstallWait();
    this.host.runInTerminal(`Install ${ENGINE_LABELS[engine.id]}`, command);
    this.set({ setup: { ...this.state.setup, installing: engine.id } });
    const started = Date.now();
    const look = async (): Promise<void> => {
      this.installTimer = undefined;
      const exe = await engine.findCli?.().catch(() => undefined);
      if (this.state.setup.installing !== engine.id || this.engine !== engine) return;
      if (exe) {
        this.host.log.info(`${ENGINE_LABELS[engine.id]} was installed: ${exe}`);
        await this.restartEngine();
        if (this.state.setup.installing === engine.id) this.stopInstallWait();
        return;
      }
      // Ten minutes: the terminal was closed, or npm said no. The card offers it again.
      if (Date.now() - started > 10 * 60_000) return this.stopInstallWait();
      this.installTimer = setTimeout(() => void look(), this.installCheckMs);
    };
    this.installTimer = setTimeout(() => void look(), this.installCheckMs);
  }

  private stopInstallWait(): void {
    if (this.installTimer) clearTimeout(this.installTimer);
    this.installTimer = undefined;
    if (this.state.setup.installing) this.set({ setup: { ...this.state.setup, installing: undefined } });
  }

  /** The exact command that signs in to the active engine, for the card. */
  private loginCommand(engine: Engine): string | undefined {
    if (engine.account) return engine.account.loginCommand();
    if (engine.id !== 'opencode') return undefined;
    return [engine.terminalExe?.() ?? 'opencode', ...(engine.terminalLoginArgs?.() ?? ['auth', 'login'])].join(' ');
  }

  /** Store an API key for the active engine and switch it to API-key mode. */
  async useApiKey(): Promise<void> {
    const engine = this.engine;
    const account = engine.account;
    if (!account) return this.manageProviders();
    const key = await this.host.input({
      title: `${ENGINE_LABELS[engine.id]}: API key`,
      prompt: `Billed per token by ${engine.id === 'claude-code' ? 'Anthropic' : 'OpenAI'}. Stored in VS Code Secret Storage, never in settings. You can switch back to your ${account.accountName} account with /login.`,
      password: true,
      placeholder: engine.id === 'claude-code' ? 'sk-ant-…' : 'sk-…',
    });
    if (!key?.trim()) return;
    await this.host.secrets.set(account.secretKey, key.trim());
    await this.host.updateConfig(account.modeSetting, 'apiKey');
    this.stopSignInWait();
    await this.refreshAuth();
    this.invalidateModels();
    void this.refreshCatalog();
    this.notify('info', `${ENGINE_LABELS[engine.id]} now uses your API key.`);
  }

  /** How often a sign-in under way is looked for, besides at once when the CLI writes it down (a test makes this long). */
  signInCheckMs = 2500;

  private waitForSignIn(engineId: EngineId): void {
    this.stopSignInWait();
    this.signInPending = engineId;
    // Signing in again while signed in (another account, an upgraded plan): the first check
    // would still see the old account, so wait for a change instead of stopping at once.
    const startedAs = this.state.auth?.signedIn && this.state.auth.billing !== 'apiKey' ? authIdentity(this.state.auth) : undefined;
    if (this.state.auth) this.set({ auth: { ...this.state.auth, pending: true } });
    const started = Date.now();
    let checking = false;
    let again = false;
    const tick = async () => {
      if (this.signInTimer) clearTimeout(this.signInTimer);
      this.signInTimer = undefined;
      if (this.signInPending !== engineId || this.state.engine !== engineId) return;
      const status = await this.refreshAuth();
      if (this.signInPending !== engineId) return;
      const signedIn = !!status?.signedIn && status.billing !== 'apiKey';
      const sameAsBefore = signedIn && startedAs !== undefined && authIdentity(status!) === startedAs;
      // The same account after two minutes: the user signed in again as themselves. Done, quietly.
      if (signedIn && (!sameAsBefore || Date.now() - started > 120_000)) {
        this.stopSignInWait();
        this.set({ auth: { ...status!, pending: undefined } });
        if (!sameAsBefore) this.notify('info', `Signed in${status!.label ? `: ${status!.label}` : ''}.`);
        this.relistModels();
        return;
      }
      if (Date.now() - started > 10 * 60_000) {
        this.stopSignInWait();
        if (this.state.auth) this.set({ auth: { ...this.state.auth, pending: undefined } });
        return;
      }
      this.signInTimer = setTimeout(() => void check(), this.signInCheckMs);
    };
    /** One look at a time; one asked for meanwhile follows it. */
    const check = async (): Promise<void> => {
      if (checking) return void (again = true);
      checking = true;
      await tick().finally(() => (checking = false));
      if (again && this.signInTimer) {
        again = false;
        await check();
      }
    };
    this.signInTimer = setTimeout(() => void check(), this.signInCheckMs);
    // The CLI has just written its sign-in: look now. The slow check stays, for sign-ins kept elsewhere (the macOS Keychain).
    const file = this.engines.get(engineId)?.account?.credentialsFile?.();
    if (file) this.signInWatch = watchFile(file, () => void check());
  }

  private stopSignInWait(): void {
    if (this.signInTimer) clearTimeout(this.signInTimer);
    this.signInTimer = undefined;
    this.signInWatch?.dispose();
    this.signInWatch = undefined;
    this.signInPending = undefined;
  }

  private tellApprovals(): void {
    for (const e of this.engines.values()) void e.approvalsChanged?.().catch((err) => this.host.log.warn(`approvals: ${errorMessage(err)}`));
  }

  /** Ask before tools run, or proceed without asking. Switching to auto also approves what is waiting. */
  async setApprovals(mode: ApprovalMode): Promise<void> {
    const changed = mode !== this.state.approvals;
    this.set({ approvals: mode });
    await this.host.updateConfig('approvals', mode);
    if (changed) this.tellApprovals();
    if (mode === 'auto') {
      // What Auto mode would ask about too goes on waiting: a dangerous command, one that leaves Codex's sandbox, and one that sends something after outside content.
      const now = this.state.permissions.map((p) => {
        // On the request itself too, which the attention list keeps.
        const careful = p.danger || p.outside ? p.careful : this.careful.flag(this.state.engine, p, true);
        return careful ? { ...Object.assign(p, { careful }) } : p;
      });
      const waiting = now.filter((p) => !p.danger && !p.outside && !p.careful);
      this.set({ permissions: now });
      for (const p of waiting) this.attention.resolve(p.id);
      if (waiting.length) {
        this.set({ permissions: now.filter((p) => !waiting.includes(p)) });
        this.attentionChanged();
      }
      for (const p of waiting) await this.guard('Could not approve', async () => this.replyTo(this.engine, p.sessionId, p.id, 'once'));
    }
    if (changed) this.notify('info', mode === 'auto' ? 'Auto mode: the agent proceeds without asking. /ask switches back.' : 'Ask mode: the agent asks before running tools and changing files.');
  }

  /** The sign-in setting of an engine changed outside the chat. */
  onAuthConfigChanged(): void {
    if (!this.engine.account) return;
    this.invalidateModels();
    this.debounce('auth', 200, () => void Promise.all([this.refreshAuth(), this.refreshCatalog()]));
  }

  /**
   * Add a model by its name for an engine whose CLI takes any model id (Claude Code, Codex):
   * an older version, a preview, anything the CLI's own list leaves out.
   */
  async addCustomModel(): Promise<void> {
    const engine = this.engine;
    const setting = engine.id === 'claude-code' ? 'claudeCode.models' : engine.id === 'codex' ? 'codex.models' : engine.id === 'grok' ? 'grok.models' : undefined;
    if (!setting) return this.manageProviders();
    const example = engine.id === 'claude-code' ? 'for example claude-opus-5 or claude-sonnet-4-6' : engine.id === 'grok' ? 'for example grok-4.6' : 'for example gpt-5.1-codex';
    const typed = await this.host.input({ title: `${ENGINE_LABELS[engine.id]}: add a model by name`, placeholder: `The model id or alias, ${example}`, prompt: `Passed to the ${engine.id === 'claude-code' ? 'claude' : engine.id === 'grok' ? 'grok' : 'codex'} CLI as its model. If your plan does not include it, the reply will say so.` });
    const id = typed?.trim();
    if (!id) return;
    if (!/^[\w.:[\]/@-]{1,120}$/.test(id)) return this.notify('warn', 'A model name has no spaces: letters, digits, and - . _ : / [ ] only.');
    const current = this.host.config<string[]>(setting, []);
    const list = Array.isArray(current) ? current.filter((x) => typeof x === 'string') : [];
    if (!list.includes(id)) await this.host.updateConfig(setting, [...list, id]);
    await this.refreshCatalog();
    const found = this.state.providers.flatMap((p) => p.models).find((m) => m.modelId === id || m.resolvedId === id);
    if (found) await this.pickedModel({ providerId: found.providerId, modelId: found.modelId });
    this.notify('info', `${id} added. Remove it under "opencodeHub.${setting}" in settings.`);
  }

  /** Models depend on the account (plan) the engine is signed in with. */
  private invalidateModels(): void {
    const engine = this.engine as Engine & { invalidateModels?: () => void };
    if (engine.account) engine.invalidateModels?.();
  }

  private async connectOpencodeProvider(): Promise<void> {
    const engine = this.engine;
    if (!engine.setProviderApiKey) return;
    const providers = await this.opencodeProviders();
    if (!providers) return;
    const planOf = (p: ProviderInfo) => (p.authMethods ?? []).find((m) => m.type === 'oauth');
    const provider = await this.host.pick(providers.map((p) => ({ label: p.name, description: [p.connected ? 'connected' : p.id, planOf(p) ? 'subscription sign-in available' : ''].filter(Boolean).join(' · '), value: p })), { title: 'Connect provider', placeholder: `Search ${providers.length > 80 ? `${Math.floor(providers.length / 10) * 10}+` : providers.length} providers…` });
    if (!provider) return;
    // The provider has a subscription sign-in: offer it before the key.
    const plan = planOf(provider);
    const keyMethod = (provider.authMethods ?? []).find((m) => m.type === 'api');
    if (plan) {
      const how = await this.host.pick(
        [
          { label: `$(sign-in) ${plan.label}`, description: 'recommended', detail: engine.directSignIn ? 'Uses your plan. No per-token charges. Opens the browser.' : 'Uses your plan. No per-token charges. Opens a terminal and the browser.', value: 'plan' as const },
          ...(keyMethod || !engine.directSignIn ? [{ label: '$(key) Paste an API key', description: 'billed per token', value: 'key' as const }] : []),
        ],
        { title: `Connect ${provider.name}` },
      );
      if (!how) return;
      if (how === 'plan') return this.connectWith(provider, plan);
    }
    const key = await this.host.input({ title: `API key for ${provider.name}`, password: true, placeholder: 'Paste the API key' });
    if (!key) return;
    const answers = keyMethod?.fields?.length ? await this.askAuthFields(provider, keyMethod) : {};
    if (!answers) return;
    if ((await this.guard('Could not store the key', () => engine.setProviderApiKey!(provider.id, key.trim(), answers).then(() => true))) !== true) return;
    this.notify('info', `${provider.name} connected.`);
    this.debounce('catalog', 800, () => void this.refreshCatalog());
  }


  private directProviders(): ProviderConfig[] {
    const list = this.host.config<ProviderConfig[]>('providers', []);
    return Array.isArray(list) ? list.filter((p) => p && typeof p.id === 'string') : [];
  }

  private async manageDirectProviders(): Promise<void> {
    const configured = this.directProviders();
    type Choice = { kind: 'subscription' } | { kind: 'existing'; id: string } | { kind: 'preset'; id: string } | { kind: 'custom'; type: 'openai-compatible' | 'anthropic' };
    const items: PickItem<Choice>[] = [{ label: '$(sign-in) Use a subscription instead…', description: 'recommended', detail: 'Claude Code (Claude plan), Codex (ChatGPT plan), Grok (SuperGrok plan), opencode (ChatGPT, Copilot and more) or Copilot sign in with your plan. No per-token charges.', value: { kind: 'subscription' } }];
    for (const p of configured) {
      const r = resolveProvider(p);
      const hasKey = !!(await this.host.secrets.get(secretKeyFor(p.id)));
      items.push({ label: `$(check) ${r.name}`, description: r.keyless ? 'local · no key needed' : hasKey ? 'API key stored' : 'no API key', detail: r.baseUrl, value: { kind: 'existing', id: p.id } });
    }
    for (const preset of PROVIDER_PRESETS) {
      if (configured.some((p) => p.id === preset.id)) continue;
      items.push({ label: `$(add) ${preset.name}`, description: preset.description, detail: preset.baseUrl, value: { kind: 'preset', id: preset.id } });
    }
    items.push({ label: '$(add) Custom OpenAI-compatible endpoint…', description: 'vLLM, llama.cpp, LiteLLM, Azure, any /chat/completions server', value: { kind: 'custom', type: 'openai-compatible' } });
    items.push({ label: '$(add) Custom Anthropic-compatible endpoint…', description: 'Any /v1/messages server', value: { kind: 'custom', type: 'anthropic' } });
    const choice = await this.host.pick(items, { title: 'OpenHub: BYOK Providers', placeholder: 'Add a provider or manage an existing one' });
    if (!choice) return;
    if (choice.kind === 'subscription') return this.pickEngine();

    if (choice.kind === 'existing') {
      const action = await this.host.pick(
        [
          { label: '$(key) Set API key', value: 'set' as const },
          { label: '$(trash) Remove API key', value: 'unset' as const },
          { label: '$(close) Remove provider', value: 'remove' as const },
          { label: '$(settings-gear) Edit in settings.json', value: 'edit' as const },
        ],
        { title: `Provider: ${choice.id}` },
      );
      if (action === 'set') await this.promptKey(choice.id, resolveProvider(configured.find((p) => p.id === choice.id)!).name);
      else if (action === 'unset') await this.host.secrets.delete(secretKeyFor(choice.id));
      else if (action === 'remove') {
        await this.host.secrets.delete(secretKeyFor(choice.id));
        await this.host.updateConfig('providers', configured.filter((p) => p.id !== choice.id));
      } else if (action === 'edit') return this.host.openSettings('opencodeHub.providers');
      else return;
    } else if (choice.kind === 'preset') {
      const preset = presetById(choice.id)!;
      let baseUrl = preset.baseUrl;
      if (preset.askBaseUrl) {
        const url = await this.host.input({ title: `${preset.name}: URL`, prompt: `The endpoint's OpenAI-compatible base URL, e.g. ${preset.baseUrl}`, placeholder: preset.baseUrl });
        if (!url?.trim() || url.includes('<')) return;
        baseUrl = url.trim().replace(/\/+$/, '');
        if (!/\/v1$/.test(baseUrl)) baseUrl += '/v1';
      }
      await this.host.updateConfig('providers', [...configured, { id: preset.id, name: preset.name, type: preset.type, baseUrl }]);
      if (!preset.keyless) await this.promptKey(preset.id, preset.name, preset.keyHint);
    } else {
      const baseUrl = await this.host.input({ title: 'Base URL', prompt: choice.type === 'anthropic' ? 'e.g. https://my-gateway.example.com' : 'e.g. http://localhost:8000/v1', placeholder: 'https://…' });
      if (!baseUrl) return;
      const id = await this.host.input({ title: 'Provider id', prompt: 'Short unique name, e.g. "my-vllm"', value: safeId(baseUrl) });
      if (!id) return;
      if (configured.some((p) => p.id === id)) return this.notify('warn', `A provider named "${id}" already exists.`);
      const models = await this.host.input({ title: 'Model ids (optional)', prompt: 'Comma-separated. Leave empty to discover them from the /models endpoint.' });
      await this.host.updateConfig('providers', [...configured, { id, type: choice.type, baseUrl: baseUrl.trim(), ...(models?.trim() ? { models: models.split(',').map((m) => m.trim()).filter(Boolean) } : {}) }]);
      if (!resolveProvider({ id, type: choice.type, baseUrl }).keyless) await this.promptKey(id, id);
    }
    if (this.state.engine === 'direct') await this.restartEngine();
    else this.notify('info', 'Provider saved. Switch to the Direct BYOK engine with /engine byok to use it.');
  }

  private async promptKey(id: string, name: string, hint?: string): Promise<void> {
    const key = await this.host.input({ title: `API key for ${name}`, prompt: `${hint ? `${hint}. ` : ''}Stored in VS Code Secret Storage (your OS keychain), never in settings.`, password: true, placeholder: 'Paste the API key' });
    if (key?.trim()) await this.host.secrets.set(secretKeyFor(id), key.trim());
  }

  /** What the start screen calls the user: the answer to its question, or the row in the `/` menu. */
  private async callMe(msg: { name?: unknown; skip?: unknown; edit?: unknown }): Promise<void> {
    if (msg.edit !== true) return msg.skip === true ? this.yourName.skip() : this.yourName.save(msg.name);
    const name = await this.host.input({ title: 'What should OpenHub call you?', prompt: 'Only for the greeting on the start screen. It stays on this computer. Empty: no name.', value: this.state.yourName.name ?? '', placeholder: 'Your name' });
    if (name !== undefined) await this.yourName.save(name);
  }

  /** A "NEW" tag was clicked: remember it for every window and drop it from the view. */
  private async seeFeature(id: unknown): Promise<void> {
    if (!isNewFeature(id)) return;
    const store = this.host.globalState ?? this.host.state;
    const seen = store.get<string[]>(SEEN_FEATURES_KEY) ?? [];
    if (!seen.includes(id)) await store.update(SEEN_FEATURES_KEY, [...seen, id]);
    this.set({ newFeatures: unseenFeatures([...seen, id]) });
  }

  /** A row of the "/" menu was used: one more in the counts every window shares. */
  private async menuUsed(id: unknown): Promise<void> {
    if (typeof id !== 'string') return;
    const store = this.host.globalState ?? this.host.state;
    // Read again: another window may have counted meanwhile.
    const before = menuUse(store.get(MENU_USE_KEY));
    const next = countUse(before, id);
    if (next === before) return;
    this.set({ menuUse: next });
    await store.update(MENU_USE_KEY, next);
  }

  /* -------------------------------------------------------------- webview */

  async handleMessage(msg: WebviewToHost): Promise<void> {
    switch (msg.type) {
      case 'workflow':
        return this.workflow.handle(msg.action);
      case 'dictation':
        return this.dictation.handle(msg.action);
      case 'seenFeature':
        return this.seeFeature(msg.id);
      case 'menuUsed':
        return this.menuUsed(msg.id);
      case 'git':
        return this.git.handle(msg.action);
      case 'agentSetup':
        return this.agentSetup.handle(msg.action);
      case 'reviewChanges':
        return this.changeTracker.review(msg.turnId, msg.path);
      case 'keepChanges':
        return this.changeTracker.keep(msg.turnId, msg.paths);
      case 'undoChanges':
        return this.changeTracker.undo(msg.turnId, msg.paths);
      case 'worktreeNext':
        return this.worktrees.setNext(msg.on === true);
      case 'worktreeAction':
        return this.worktrees.act(msg.engine, msg.sessionId, msg.action);
      case 'compareWith':
        return this.comparer.arm();
      case 'compareClear':
        return this.comparer.clear();
      case 'agentsLarge':
        this.agentsTab = { id: msg.id, n: (this.agentsTab?.n ?? 0) + 1, sessionId: this.state.sessionId };
        return this.pushAgents(true);
      case 'agentInChat':
        if (this.agentsTab?.sessionId !== this.state.sessionId) return this.notify('info', 'That agent belongs to another conversation. Open it first.');
        await this.host.focusView();
        return this.host.post({ type: 'openAgent', id: msg.id, what: msg.what });
      case 'designAction':
        return this.designs.act(msg.action);
      case 'compareAction':
        return this.comparer.act(msg.runId, msg.action, msg.side);
      case 'ready':
        this.pendingEvents = [];
        this.webviewReady = true;
        this.host.post({ type: 'state', state: this.state });
        return;
      case 'replyShown':
        return this.replyShown(String(msg.messageId), typeof msg.sinceEnter === 'number' ? msg.sinceEnter : undefined);
      case 'openSourceControl':
        return this.host.openSourceControl();
      case 'composing':
        this.prepareSnapshot();
        // Lets an engine that starts a process per conversation start it before the message is sent.
        if (this.state.activity === 'idle' && this.host.workspaceTrusted())
          void this.engine.prepare?.(this.state.sessionId, { model: this.state.model, effort: resolveEffort(this.state.effort, this.currentModel()) })?.catch(() => undefined);
        break;
      case 'draftSave':
        this.saveDraft(msg.key, msg.text);
        return;
      case 'draftLoad': {
        const kept = this.host.state.get<Record<string, Draft>>(DRAFTS_KEY) ?? {};
        this.host.post({ type: 'draft', key: msg.key, text: kept[msg.key]?.text ?? '', ...(kept[msg.key]?.masked ? { masked: true } : {}) });
        return;
      }
      case 'send':
        // They start a conversation instead of answering: not asked again.
        if (this.state.yourName.ask && this.state.livingStart && !this.state.messages.length && !String(msg.text).startsWith('/')) void this.yourName.skip();
        if (!this.handing) this.turnTimer.arrive(true);
        return this.send(msg.text, decisionsOf(msg.secrets)).finally(() => !this.handing && this.turnTimer.leave());
      case 'schedule':
        return this.schedule(String(msg.text ?? ''), Number(msg.at), decisionsOf(msg.secrets));
      case 'scheduledSendNow':
        return this.sendScheduledNow(msg.id);
      case 'scheduledReschedule':
        return this.rescheduleScheduled(msg.id, Number(msg.at));
      case 'scheduledCancel':
        return this.cancelScheduled(msg.id);
      case 'scheduledEdit':
        return this.editScheduled(msg.id);
      case 'scheduledUpdate':
        return this.updateQueued(String(msg.id), String(msg.text ?? ''));
      case 'scheduledMove':
        return this.moveQueued(String(msg.id), Number(msg.index));
      case 'scheduledRestore':
        return this.restoreScheduled(msg.item);
      case 'steer':
        return this.steer(String(msg.text ?? ''), msg.stop === true, decisionsOf(msg.secrets));
      case 'steerQueued':
        return this.steerQueued(String(msg.id), msg.stop === true);
      case 'steerNoAsk':
        return this.engines.has(msg.engine) ? this.setSteerNoAsk(msg.engine, msg.on === true) : undefined;
      case 'abort':
        return this.abort();
      case 'backgroundStop':
        return this.tasks.stop(String(msg.taskId));
      case 'backgroundStopAll':
        return this.tasks.stopAll();
      case 'backgroundMove':
        return void (await this.tasks.move());
      case 'commandStop':
        return this.stopCommand(String(msg.callId));
      case 'markOutput':
        return this.openMarkOutput(String(msg.markId), String(msg.taskId));
      case 'backgroundOutput':
        return this.openBackgroundOutput(String(msg.taskId));
      case 'shellStop':
        return this.shells.get(String(msg.id))?.handle.stop();
      case 'shellSend':
        return this.shellToAgent(String(msg.id));
      case 'shellLog': {
        const run = this.shellCard(String(msg.id))?.shell;
        if (run?.logPath) return this.host.openFile(run.logPath);
        return this.notify('warn', 'The output of that command was not saved to a file.');
      }
      case 'vaultAction':
        return this.vaultAction(msg.action, typeof msg.name === 'string' ? msg.name : undefined);
      case 'vaultAnswer':
        return this.answerVault(String(msg.id), msg.answer);
      case 'offerShown':
        this.noticeMemory.offered(String(msg.key).slice(0, 60));
        return this.set({ notices: this.noticeMemory.view() });
      case 'pictureBox':
        return this.keeper.toggleBox(String(msg.id), Number(msg.index));
      case 'picturePng':
        return this.keeper.converted(String(msg.id), String(msg.dataUrl ?? ''));
      case 'uncheckedAnswer':
        return this.keeper.answer(String(msg.id), msg.choice);
      case 'outputChoice':
        this.keeper.choose(msg.choice === 'continue' ? 'continue' : msg.choice === 'stop' ? 'stop' : undefined);
        if (typeof msg.run === 'string' && msg.run) return this.send(`Run it now: \`${msg.run.replace(/`/g, '')}\``);
        return;
      case 'secretsAskAgain':
        return this.keeper.askAgain();
      case 'setSecrets': {
        const set = (key: string, value: unknown) => this.host.updateConfig(`secrets.${key}`, value);
        if (typeof msg.check === 'boolean') await set('check', msg.check);
        if (typeof msg.pictures === 'boolean') await set('checkPictures', msg.pictures);
        if (typeof msg.output === 'boolean') await set('checkOutput', msg.output);
        if (msg.whenUnchecked && ['ask', 'stop', 'continue'].includes(msg.whenUnchecked)) await set('whenUnchecked', msg.whenUnchecked);
        if (msg.whenSending && ['once', 'always'].includes(msg.whenSending)) await set('whenSending', msg.whenSending);
        return this.onSecretsConfigChanged();
      }
      case 'aside':
        return this.askAside(Number(msg.requestId), String(msg.text ?? ''), typeof msg.quote === 'string' ? msg.quote : undefined);
      case 'asideStop':
        this.asides.get(Number(msg.requestId))?.abort();
        return;
      case 'setKeepAwake':
        return this.setKeepAwake(msg);
      case 'retry':
        return this.retry();
      case 'forkFrom':
        return this.forkFrom(msg.messageId, msg.rewind === true);
      case 'rewindCode':
        return this.rewindCode(msg.messageId).then(() => undefined);
      case 'rewindSession':
        return this.rewindSession(msg.messageId);
      case 'bookmark':
        return this.setBookmark(msg.messageId, msg.on === true);
      case 'newSession':
        return this.newSession();
      case 'switchSession':
        if (this.starting && (!msg.engine || msg.engine === this.state.engine)) return this.openWhenStarted(msg.sessionId);
        return this.openAnySession(msg.sessionId, msg.engine);
      case 'deleteSession':
        if (this.starting) return this.notify('info', `${ENGINE_LABELS[this.state.engine]} is still starting. Delete the session once it is ready.`);
        if (msg.engine && msg.engine !== this.state.engine) return this.deleteOtherSession(msg.engine, msg.sessionId);
        return this.deleteSession(msg.sessionId);
      case 'sessionsRefresh':
        return this.refreshOtherSessions();
      case 'sessionsAll':
        return this.refreshAllSessions();
      case 'peekSession':
        return this.peekSession(msg.engine, msg.sessionId);
      case 'peekClose':
        return this.set({ peek: undefined });
      case 'openSessionFolder':
        return this.openSessionFolder(msg.engine, msg.sessionId);
      case 'renameSession':
        this.namer.userRenamed(this.state.engine, msg.sessionId);
        await this.guard('Could not rename', () => this.engine.renameSession(msg.sessionId, msg.title));
        return this.refreshSessions();
      case 'setEngine':
        return this.setEngine(msg.engine);
      case 'setModel':
        return this.pickedModel(msg.model);
      case 'setEffort':
        // One level for everything again.
        if (this.state.aids.mix) await this.aids.handle({ kind: 'mix', on: false });
        this.aids.learning.effortByHand();
        return this.setEffort(msg.effort ?? undefined);
      case 'modelsShown':
        return this.modelsShown();
      case 'setAgent':
        return this.setAgent(msg.agent);
      case 'pickFiles':
        return this.pickFiles();
      case 'addAttachment':
        return this.addAttachment(msg.attachment);
      case 'addPaths':
        return this.addPaths(msg.paths, msg.files);
      case 'addFiles':
        return this.addFiles(msg.files);
      case 'previewFile':
        return this.previewFile(msg);
      case 'addContext':
        return this.moreContext.add(msg.kind, typeof msg.url === 'string' ? msg.url : undefined);
      case 'suggestion':
        return this.onSuggestion(String(msg.id), msg.action);
      case 'removeAttachment':
        return this.set({ attachments: this.state.attachments.filter((a) => a.id !== msg.id) });
      case 'searchFiles':
        this.host.post({ type: 'fileResults', requestId: msg.requestId, files: await this.host.findFiles(msg.query, 30).catch(() => []) });
        return;
      case 'agentTranscript':
        return this.sendAgentTranscript(msg.requestId, msg.childSessionId);
      case 'mcpToggle':
        // Optimistic: flip the switch now, the refresh that follows shows the real status.
        this.set({ mcp: this.state.mcp.map((s) => (s.name === msg.name ? { ...s, enabled: msg.enabled, status: msg.enabled ? 'connecting' : 'disabled' } : s)) });
        if (msg.enabled) await this.tools.prompt.allow(msg.name);
        await this.guard(`Could not ${msg.enabled ? 'enable' : 'disable'} ${msg.name}`, () => this.engine.setMcpEnabled(msg.name, msg.enabled));
        return this.refreshMcp();
      case 'mcpReadOnly':
        this.set({ mcp: this.state.mcp.map((s) => (s.name === msg.name ? { ...s, readOnlyFree: msg.on } : s)) });
        await this.guard(`Could not change ${msg.name}`, async () => this.engine.setMcpReadOnly?.(msg.name, msg.on));
        return this.refreshMcp();
      case 'advice':
        return this.advice.handle(msg.action);
      case 'elsewhere':
        return this.elsewhere.handle(msg.action);
      case 'localModels':
        return this.localModels.handle(msg.action);
      case 'attachProblem':
        return this.notify('warn', msg.text);
      case 'mcpRefresh':
        return this.refreshMcp(true);
      case 'mcpDo':
        return this.mcpDesk.handle(msg.name, msg.what);
      case 'permissionReply': {
        const req = this.state.permissions.find((p) => p.id === msg.requestId);
        if (!req || !this.engine.replyPermission) return;
        // A dangerous command has no "Always allow": a stray Alt+2 allows it this once at most.
        if (req.danger && msg.reply === 'always') return;
        this.attention.resolve(req.id);
        this.attentionChanged();
        this.set({ permissions: this.state.permissions.filter((p) => p.id !== msg.requestId) });
        // "Allow in this chat" is about this kind of step only, so the engine hears "once".
        if (req.careful && msg.reply === 'always') this.careful.always(this.state.engine, req);
        if (req.danger && msg.reply === 'once') this.careful.allow(this.state.engine, req.sessionId, req.callId, commandOf(req.kind, req.detail));
        await this.guard('Could not answer the permission request', () => this.replyTo(this.engine, req.sessionId, req.id, req.careful && msg.reply === 'always' && !this.toolAsks.has(req.id) ? 'once' : msg.reply));
        if (msg.reply === 'reject') this.noteDenied(this.state.engine, req);
        return;
      }
      case 'permissionChange': {
        const req = this.state.permissions.find((p) => p.id === msg.requestId);
        return req && this.guard('Could not open the difference', () => this.showEdit(req));
      }
      case 'reviewAllow': {
        const { engine, sessionId } = this.state;
        if (!sessionId || this.state.activity !== 'idle') return;
        const text = await this.engines.get(engine)?.allowRefused?.(sessionId, msg.reviewId);
        return text ? this.send(text) : undefined;
      }
      case 'questionReply': {
        const q = this.state.questions.find((x) => x.id === msg.requestId);
        if (!q || !this.engine.replyQuestion) return;
        this.attention.resolve(q.id);
        this.attentionChanged();
        this.set({ questions: this.state.questions.filter((x) => x.id !== msg.requestId) });
        await this.guard('Could not answer', () => this.engine.replyQuestion!(q.sessionId, q.id, msg.answers));
        return;
      }
      case 'formReply': {
        const q = this.state.questions.find((x) => x.id === msg.requestId && x.form);
        if (!q || !this.engine.replyForm) return;
        this.attention.resolve(q.id);
        this.attentionChanged();
        this.set({ questions: this.state.questions.filter((x) => x.id !== msg.requestId) });
        await this.guard('Could not answer the MCP server', () => this.engine.replyForm!(q.sessionId, q.id, { action: msg.action, content: msg.action === 'accept' ? msg.content : undefined } satisfies FormReply));
        return;
      }
      case 'planOpen':
        return this.openPlanTab();
      case 'planComment':
        return this.planComment(msg.line, msg.endLine, msg.text);
      case 'planCommentRemove':
        return this.updatePlan((d) => ({ ...d, comments: d.comments.filter((c) => c.id !== msg.id) }));
      case 'planCommentEdit':
        return this.updatePlan((d) => ({ ...d, comments: d.comments.map((c) => (c.id === msg.id ? { ...c, text: msg.text } : c)) }));
      case 'planEdit':
        return this.updatePlan((d) => ({ ...d, edited: msg.text === null || msg.text === d.text ? undefined : msg.text }));
      case 'planApprove':
        return this.planDecide('approve');
      case 'planSendComments':
        return this.planDecide('revise');
      case 'planDismiss':
        return this.updatePlan(() => undefined);
      case 'attentionReply':
        return this.attentionReply(msg.requestId, msg.reply);
      case 'nextAttention':
        return this.nextAttention();
      case 'setNotify':
        return this.setNotify(msg);
      case 'testNotification':
        return this.testNotification();
      case 'usageRefresh':
        return this.pushUsage();
      case 'usageReset':
        return this.resetUsage();
      case 'openFile':
        return this.host.openFile(msg.path, msg.to === 'side' ? 'side' : this.state.fileLinks).catch((e) => this.notify('warn', errorMessage(e)));
      case 'sessionMark':
        if (typeof msg.sessionId !== 'string' || !this.engines.has(msg.engine)) return;
        return this.marks.act(msg.engine, msg.sessionId, msg.action);
      case 'continueReply':
        return this.state.messages.at(-1)?.cutBy ? this.send(CONTINUE_TEXT) : undefined;
      case 'resumeTurn':
        return this.resumeTurn(msg.action);
      case 'setFileLinks':
        return this.setFileLinks(msg.mode);
      case 'openExternal':
        if (/^https?:\/\//i.test(msg.url)) await this.host.openExternal(msg.url);
        return;
      case 'copy':
        return this.host.copy(msg.text);
      case 'openText':
        if (typeof msg.text === 'string' && msg.text.length <= 5_000_000) await this.guard('Could not open the text', () => this.host.openText(msg.text));
        return;
      case 'insertCode':
        return this.host.insertIntoEditor(msg.text);
      case 'saveHtml':
        if (typeof msg.html === 'string' && msg.html.length < 5_000_000) await this.guard('Could not save the preview', () => this.host.saveText('preview.html', msg.html));
        return;
      case 'saveDrawing':
        if (typeof msg.svg === 'string' && msg.svg.startsWith('<svg') && msg.svg.length < 5_000_000) await this.guard('Could not save the picture', () => this.host.saveText(`${fileNameOf(msg.name, 'picture')}.svg`, msg.svg));
        return;
      case 'saveTable':
        await this.guard('Could not save the table', () => this.saveTable(msg));
        return;
      case 'saveCopy': {
        const a = msg.file?.id ? this.state.attachments.find((x) => x.id === msg.file.id) : undefined;
        const file = this.fileOf(msg.file, a);
        const content = file ? await fs.readFile(file).catch(() => undefined) : a?.dataUrl ? Buffer.from(a.dataUrl.split(',')[1] ?? '', 'base64') : undefined;
        if (!content) return this.notify('warn', 'This file is not kept on this computer any more.');
        await this.guard('Could not save the file', () => this.host.saveImage(path.basename(String(msg.file.name)), content));
        return;
      }
      case 'toolImage':
        if (typeof msg.id === 'string') this.host.post({ type: 'toolImage', id: msg.id, dataUrl: toolImages.dataUrl(msg.id) });
        return;
      case 'saveImage': {
        const bytes = toolImages.read(msg.id);
        if (!bytes) return this.notify('warn', 'This picture is not kept any more.');
        await this.guard('Could not save the picture', () => this.host.saveImage(`picture${path.extname(msg.id)}`, bytes));
        return;
      }
      case 'savePicture': {
        const bytes = bytesOf(msg.data);
        if (!bytes || bytes.length > MAX_PICTURE_BYTES || sniffImage(bytes) !== 'image/png') return this.notify('warn', 'This could not be saved as a picture.');
        await this.guard('Could not save the picture', () => this.host.saveImage(`${fileNameOf(msg.name, 'diagram')}.png`, bytes));
        return;
      }
      case 'livingStart':
        return this.guard('Could not change the setting', () => this.host.updateConfig('chat.livingStart', msg.on === true)).then(() => undefined);
      case 'yourName':
        return this.callMe(msg);
      case 'weather': {
        const id = msg.engine;
        if (typeof msg.random === 'boolean') await this.guard('Could not change the setting', () => this.host.updateConfig('chat.weatherRandom', msg.random));
        else if (id === undefined) {
          if (isWeather(msg.pick)) await this.guard('Could not change the setting', () => this.host.updateConfig('chat.weather', msg.pick));
        } else if (Object.hasOwn(ENGINE_WEATHER_KEYS, id) && (msg.pick === undefined || isWeather(msg.pick))) await this.guard('Could not change the setting', () => this.host.updateConfig(`chat.engineWeather.${ENGINE_WEATHER_KEYS[id]}`, msg.pick ?? 'same'));
        return;
      }
      case 'winterLook':
        return this.guard('Could not change the setting', () => this.host.updateConfig('winterLook', msg.on === true)).then(() => undefined);
      case 'spellAdd': {
        const words = spellWords([...this.state.spellWords, String(msg.word)]);
        this.set({ spellWords: words });
        await (this.host.globalState ?? this.host.state).update(SPELL_WORDS_KEY, words);
        return;
      }
      case 'suggestNext':
        if (msg.on !== true) this.set({ suggestion: undefined });
        return this.guard('Could not change the setting', () => this.host.updateConfig('suggestNext', msg.on === true)).then(() => undefined);
      case 'setAvatar':
        return this.setAvatar(msg);
      case 'moveView':
        await this.guard('Could not move the chat', () => this.host.moveView(msg.to));
        return;
      case 'zoom':
        return msg.delta === 0 ? this.setZoom(1) : this.zoom(msg.delta);
      case 'manageProviders':
        return this.manageProviders();
      case 'signIn':
        return this.signIn(!!msg.deviceCode);
      case 'useApiKey':
        return this.useApiKey();
      case 'accountMenu':
        return this.accountMenu();
      case 'setApprovals':
        return this.setApprovals(msg.mode === 'auto' ? 'auto' : 'ask');
      case 'installEngine':
        return this.installEngine();
      case 'hostPage':
        return this.host.openPage(msg.page === 'trust' || msg.page === 'folder' ? msg.page : 'copilot');
      case 'restartEngine':
        this.stopInstallWait();
        return this.restartEngine();
      case 'guard':
        return this.guardKeeper.handle(msg.guard);
      case 'retryModels':
        return this.retryModels();
      case 'attachSession':
        return this.attachSession(msg.sessionId, msg.engine);
      case 'addModel':
        return this.addCustomModel();
      case 'dismissMessage':
        // Only the extension's own messages; replies from a model belong to the session.
        if (typeof msg.id === 'string' && msg.id.startsWith('local_')) {
          this.shellCards.delete(msg.id);
          this.shellSummaries.delete(msg.id);
          this.set({ messages: this.state.messages.filter((m) => m.id !== msg.id) });
        }
        return;
      case 'addActiveFile':
        return this.addActiveFile();
      case 'openFeedback':
        return this.openFeedback(msg.kind ? feedbackKind(msg.kind) : undefined);
      case 'feedback':
        return this.submitFeedback({ kind: feedbackKind(msg.kind), title: String(msg.title ?? ''), description: String(msg.description ?? ''), includeDiagnostics: msg.includeDiagnostics !== false, copyLink: msg.copyLink === true });
      case 'openSettings':
        return this.host.openSettings('opencodeHub');
      case 'replyTools':
        return this.tools.handle(msg.action);
      case 'aids':
        return this.aids.handle(msg.action);
      case 'avatarReady':
        this.avatarRenderer = msg.renderer;
        this.host.log.debug(`Companion renderer: ${msg.renderer}`);
        return;
      case 'log':
        this.host.log[msg.level](`[webview] ${msg.message}`);
        return;
      default:
        return;
    }
  }

  webviewDisposed(): void {
    this.webviewReady = false;
    this.dictation.presenceChanged(false);
    this.avatarRenderer = undefined;
  }

  get isWebviewReady(): boolean {
    return this.webviewReady;
  }

  async resetUsage(): Promise<void> {
    if (!(await this.host.confirm('Reset all token usage statistics?', 'Reset'))) return;
    await this.ledger.reset();
    this.pushUsage();
  }

  /** Current session's messages as text; used by tests and the export command. */
  transcript(): string {
    return this.state.messages.map((m) => `${m.role}: ${messageText(m)}`).join('\n');
  }

  activeSession(): SessionInfo | undefined {
    return this.state.sessions.find((s) => s.id === this.state.sessionId);
  }
}

/** Bytes the chat posted: VS Code hands them on as they were sent, or as a view of a buffer. */
function bytesOf(data: unknown): Uint8Array | undefined {
  return data instanceof ArrayBuffer ? new Uint8Array(data) : ArrayBuffer.isView(data) ? new Uint8Array(data.buffer, data.byteOffset, data.byteLength) : undefined;
}

/** Who is signed in and how it is paid for: a change means another list of models. */
function authIdentity(status: AuthStatus): string {
  return `${status.signedIn ? 'in' : 'out'}|${status.billing ?? ''}|${status.label ?? ''}`;
}

const ENGINE_ORDER: EngineId[] = ['opencode', 'claude-code', 'codex', 'grok', 'vscode-lm', 'direct'];

const ENGINE_DETAILS: Record<EngineId, string> = {
  opencode: 'Sign in with ChatGPT, GitHub Copilot or another plan, or use any opencode provider. Agents, commands, MCP, undo, share',
  'claude-code': 'Your Claude Code CLI, signed in with your Claude plan (Pro / Max). API key optional.',
  codex: 'Your Codex CLI, signed in with your ChatGPT plan (Plus / Pro). API key optional.',
  grok: 'Your Grok CLI, signed in with your SuperGrok or X Premium+ plan. API key optional.',
  'vscode-lm': 'GitHub Copilot (your Copilot plan) and other models exposed through VS Code',
  direct: 'API keys only, billed per token: OpenAI, Anthropic, OpenRouter, or a local model (Ollama, LM Studio)',
};

/** Accepts the pre-release style names too. */
function avatarStyle(value: string): AvatarStyle {
  return value === 'dots' || value === 'orb' ? 'dots' : 'buddy';
}

/** More than the picker lists: a model that was picked once does not get its NEW tag back after a few others. */
const MAX_RECENT_MODELS = 20;

/** The plan a subscription sign-in belongs to, as the user knows it. */
function planName(engine: EngineId, provider: ProviderInfo | undefined): string {
  if (engine === 'claude-code') return 'Claude plan';
  if (engine === 'codex' || provider?.id === 'openai') return 'ChatGPT plan';
  if (engine === 'grok') return 'Grok plan';
  return provider ? `${provider.name} plan` : 'plan';
}

const NO_EFFORT = 'This model has no effort setting. For a model that has one, an effort button appears next to the model name.';

function findModel(providers: ProviderInfo[], ref: ModelRef | undefined): ModelInfo | undefined {
  if (!ref) return undefined;
  return providers.find((p) => p.id === ref.providerId)?.models.find((m) => m.modelId === ref.modelId);
}

function clampZoom(value: number): number {
  const n = Number.isFinite(value) ? value : 1;
  return Math.round(Math.min(1.6, Math.max(0.8, n)) * 100) / 100;
}

function safeId(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\.|^api\./, '').replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'custom';
  } catch {
    return 'custom';
  }
}

/** One argument of a command typed into a terminal; double quotes work in PowerShell, cmd and POSIX shells. */
function shellArg(arg: string): string {
  return /^[\w@%+=:,./-]+$/.test(arg) ? arg : `"${arg.replace(/"/g, '')}"`;
}

function listNames(names: string[], max = 4): string {
  return names.length <= max ? names.join(', ') : `${names.slice(0, max).join(', ')} and ${names.length - max} more`;
}

/** Messages of an agent's session shown in its transcript: the latest ones, with long outputs cut. */
const MAX_TRANSCRIPT_MESSAGES = 300;
/** A whole session is sent at once, so each output is kept shorter than in the conversation. */
const MAX_TRANSCRIPT_OUTPUT = 60_000;

export function clipTranscript(messages: ChatMessage[]): ChatMessage[] {
  return messages.slice(-MAX_TRANSCRIPT_MESSAGES).map((m) => ({
    ...m,
    parts: m.parts.map((p) => (p.type === 'tool' && p.output ? { ...p, output: clipOutput(p.output, MAX_TRANSCRIPT_OUTPUT) } : p)),
  }));
}

/** Two spellings of one folder (Windows ignores case and takes either slash). */
function sameFolder(a: string, b: string): boolean {
  const norm = (p: string) => {
    const s = p.replace(/[\\/]+$/, '');
    return /^[A-Za-z]:[\\/]|^\\\\/.test(s) ? s.replace(/\\/g, '/').toLowerCase() : s;
  };
  return norm(a) === norm(b);
}

/** Where finished-but-unseen sessions are kept between reloads (this workspace, this machine). */
const UNSEEN_KEY = 'attention.unseen';

function fileLinkMode(value: string): FileLinkMode {
  return FILE_LINK_MODES.includes(value as FileLinkMode) ? (value as FileLinkMode) : 'side';
}

function readNotify(host: Pick<ControllerHost, 'config'>): NotifySettings {
  const levels = { ...DEFAULT_NOTIFY.levels };
  for (const event of ATTENTION_EVENTS) levels[event] = notifyLevel(host.config<string>(`notifications.${event}`, DEFAULT_NOTIFY.levels[event]), DEFAULT_NOTIFY.levels[event]);
  return { levels, sound: host.config<boolean>('notifications.sound', DEFAULT_NOTIFY.sound) === true, badgeUnseen: host.config<boolean>('notifications.badgeUnseen', DEFAULT_NOTIFY.badgeUnseen) !== false };
}

/** The card's choices as the webview sent them, checked. */
function decisionsOf(raw: unknown): SecretDecision[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  return raw
    .filter((d): d is SecretDecision => !!d && typeof d === 'object' && typeof (d as SecretDecision).value === 'string' && ['save', 'mask', 'send', 'allow'].includes((d as SecretDecision).action))
    .map((d) => ({ value: d.value, action: d.action, name: typeof d.name === 'string' ? d.name : undefined, site: typeof d.site === 'string' ? d.site : undefined, keep: d.keep === 'forever' ? 'forever' : d.keep === 'session' ? 'session' : undefined, ...(typeof d.attachment === 'string' ? { attachment: d.attachment } : {}) }));
}
