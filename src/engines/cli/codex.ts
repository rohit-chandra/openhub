import { commandOfCall } from '../../core/outputCheck';
import { VAULT_SERVER } from '../../shared/vault';
import { ATTRIBUTION_INSTRUCTION, attributionMode } from '../../shared/gitAttribution';
import { signInVars } from '../../core/cleanEnv';
import { configVars } from '../../core/configVars';
import { codexGeneratedImages } from '../../core/toolImages';
import { codexAllSessions, codexHome, codexSessions, readCodexSession, rememberHeads } from './cliHistory';
import type { CliSession, CliTranscript } from '../../core/localEngine';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { codexMcpConfigs } from '../../core/promptSources';
import type { McpServerConfig } from '../../mcp/manager';
import type { ProjectSwitches } from '../../shared/promptSize';
import type { EngineAccount, EngineContext, TitleSuggestion } from '../../core/engine';
import { EngineError, SessionHeldError } from '../../core/engine';
import { LocalEngine } from '../../core/localEngine';
import type { Turn } from '../../core/localEngine';
import { listPrice, listPriceInfo } from '../../core/listPrices';
import type { Pricing } from '../../core/listPrices';
import { estimateCost } from '../../core/usageLedger';
import { findExecutable, runCapture, terminalCommand } from '../../core/process';
import type { StoredSession } from '../../core/localSessions';
import type { SessionElsewhere } from '../../shared/elsewhere';
import { approvalMode } from '../../shared/types';
import type { AuthMode, AuthStatus, ChatMessage, EngineCapabilities, McpServerInfo, ModelInfo, ModelRef, PromptInput, ProviderInfo } from '../../shared/types';
import { codexEfforts, codexModels } from './modelDiscovery';
import { apiKeySecret, authMode, codexEnv, parseCodexLoginStatus, shellExe } from './auth';
import { CodexStreamTranslator } from './codexStream';
import { StateFile, imageBase64, promptForAgent, runJsonl } from './common';
import { FreshList } from './freshList';
import { CodexAppTranslator } from './codexAppStream';
import { codexMcpSources, codexMcpSwitch } from './codexMcp';
import { CodexSessionFiles, homeFiles, projectFiles, stampFiles } from './codexFiles';
import { CodexTerminals, endsWithStop } from './codexTerminals';
import type { BackgroundState, BackgroundTask } from '../../shared/turnStatus';
import { CodexGoneError, CodexRpcError, CodexServer, serverKey } from './codexServer';
import type { Params, ServerSpec } from './codexServer';
import { codexAsk, codexReview, deniedEvent, hasReviewer, reviewerFor } from './codexApprovals';
import { codexTotals, codexTurnUsage, repairCodexUsage } from './usageRepair';
import type { CodexTotals } from './usageRepair';

interface CodexState {
  disabledMcp: string[];
  /** Servers that are off in `config.toml` and were switched on in OpenHub. */
  enabledMcp?: string[];
}

/** How long the servers get to start when the panel asks about them. */
const MCP_SETTLE_MS = 40_000;
/** Codex's reason without the words it puts in front of every one. */
export const codexMcpError = (text = 'It did not start.'): string => text.replace(/^MCP client for `[^`]*` failed to start: /, '').replace(/^MCP startup failed: /, '');

/** An MCP server as `codex mcp list --json` prints it. */
interface McpEntry {
  name: string;
  enabled?: boolean;
  transport?: { type?: string };
  auth_status?: string;
}

/** Whether a server is on: OpenHub's own switch, where it was used, goes over `config.toml`; what is off for this project stays off. */
export function codexMcpOn(server: { name: string; enabled?: boolean }, state: { disabledMcp: string[]; enabledMcp?: string[] }, off: readonly string[]): boolean {
  if (off.includes(server.name) || state.disabledMcp.includes(server.name)) return false;
  return server.enabled !== false || (state.enabledMcp ?? []).includes(server.name);
}

/** What a turn gives Codex, whichever way it is run. */
interface TurnLaunch {
  /** `-c` overrides: sandbox, MCP servers, saved secrets, instructions. */
  config: string[];
  env: NodeJS.ProcessEnv;
  model: string | undefined;
  effort: string | undefined;
  text: string;
  /** Paths of the images. */
  images: string[];
  /** Who decides when a step wants out of the sandbox; undefined for a Codex that cannot be told per turn. */
  reviewer: string | undefined;
}

/** How long a stopped reply may take to wind down before its process is ended instead. */
const INTERRUPT_MS = 3000;
/** After the app-server did not work, messages use `codex exec` for this long before it is tried again. */
const SERVER_RETRY_MS = 5 * 60_000;
/** How many refusals of the reviewer a session keeps, to lift one. */
const MAX_REFUSALS = 20;
/** How long loading a conversation may take. */
const OPEN_MS = 60_000;

/**
 * Codex engine: drives the user's own `codex` CLI. Replies are streamed from one `codex
 * app-server` that is kept running (`runOnServer`); where that is not possible each message
 * runs `codex exec --json` instead (`runExec`), which shows a message once it is complete. By default it uses
 * the ChatGPT account (Plus / Pro / Team plan) the CLI is signed in with; an API key is used
 * only when the user picks API-key mode.
 */
export class CodexEngine extends LocalEngine {
  readonly id = 'codex' as const;
  /** Codex keeps every conversation under `~/.codex/sessions`; the history here and `codex resume` are one. */
  protected override readonly cliRefKey = 'codexThreadId';

  protected override cliSessions(): Promise<CliSession[]> {
    return codexSessions(this.ctx.env ?? process.env, this.ctx.cwd());
  }

  protected override cliAllSessions(): Promise<CliSession[]> {
    return codexAllSessions(this.ctx.env ?? process.env);
  }

  private readonly files = new CodexSessionFiles(() => this.ctx.env ?? process.env);

  /** The one file of a conversation, instead of every conversation Codex has saved. */
  protected override cliSession(cliId: string): Promise<CliSession | undefined> {
    return this.files.get(cliId);
  }

  protected override readCliSession(session: CliSession, sessionId: string, from: number): Promise<CliTranscript> {
    return readCodexSession(session.file, sessionId, from);
  }

  private readonly caps: EngineCapabilities = {
    agents: false,
    fork: false,
    forkAt: false,
    rewind: false,
    checkpointed: false,
    share: false,
    undo: false,
    compact: false,
    images: true,
    mcpToggle: true,
    permissions: false,
    providerAuth: false,
    remoteSessions: false,
    steer: false,
  };
  /** With the app-server, Codex takes a message while it works, and its commands can outlive a reply. `codex exec` can do neither. */
  private readonly capsServer: EngineCapabilities = { ...this.caps, steer: true, background: 'yields' };
  get capabilities(): EngineCapabilities {
    const streamed = this.ctx.config<boolean>('codex.stream', true) !== false;
    return streamed && !(this.serverOff && Date.now() < this.serverOff.until) ? this.capsServer : this.caps;
  }

  private exe: string | undefined;
  /** The replies being written, by session. */
  private readonly writing = new Map<string, Turn>();
  private version = '0';
  /** The account's models as the CLI reports them; kept fresh in the background (see FreshList). */
  private modelList = new FreshList<{ models: ModelInfo[]; defaultName?: string }>(() => this.fetchAccountModels(), { isEmpty: (v) => v.models.length === 0, onChange: () => this.emit({ type: 'catalog.changed' }) });
  private stateFile: StateFile<CodexState>;

  constructor(ctx: EngineContext) {
    super(ctx, 'codex');
    rememberHeads(ctx.storageDir);
    // Codex says nothing of a call its hook refused: the chat gets the step from here.
    if (ctx.outputs)
      ctx.outputs.onDeny = (call, reason) => {
        const turn = [...this.writing.values()].find((t) => t.session.meta.codexThreadId === call.session) ?? (this.writing.size === 1 ? [...this.writing.values()][0] : undefined);
        const command = commandOfCall(call.input);
        turn?.assistant.tool(call.id ?? `stopped_${Date.now()}`, { tool: 'shell', title: command ?? call.tool, input: command ? { command } : call.input, status: 'error', error: reason });
      };
    this.stateFile = new StateFile<CodexState>(path.join(ctx.storageDir, 'codex.json'), { disabledMcp: [] });
  }

  private env(): NodeJS.ProcessEnv {
    return this.ctx.env ?? process.env;
  }

  /** Environment for the CLI: without CODEX_API_KEY in subscription mode, with the stored key in API-key mode. */
  private async runEnv(): Promise<NodeJS.ProcessEnv> {
    const mode = this.account.mode();
    const env = codexEnv(this.env(), mode, mode === 'apiKey' ? await this.ctx.secrets.get(this.account.secretKey) : undefined);
    // Without secrets Codex does not sign in with (see `src/core/cleanEnv.ts`).
    const clean = this.ctx.safety ? this.ctx.safety.env('codex', env, { signIn: { ...(await configVars('codex', env, this.ctx.cwd())), ...signInVars('codex', env, mode) } }) : env;
    const check = this.ctx.outputs;
    if (!check?.hooked) return clean;
    // Where the hooks of the secret check find OpenHub (`checkHooks` starts it, and says so when it cannot).
    const address = await check.start().catch(() => undefined);
    return address ? { ...clean, OPENHUB_CHECK_URL: address, ...check.hookEnv(), ...check.filterEnv() } : clean;
  }

  readonly account: EngineAccount = {
    accountName: 'ChatGPT',
    modeSetting: 'codex.auth',
    secretKey: apiKeySecret('codex'),
    mode: (): AuthMode => authMode(this.ctx.config<string>('codex.auth', 'subscription')),
    status: async (): Promise<AuthStatus> => {
      const mode = this.account.mode();
      if (mode === 'apiKey') {
        const stored = await this.ctx.secrets.get(this.account.secretKey);
        const env = this.env();
        const key = stored || env.CODEX_API_KEY || env.OPENAI_API_KEY;
        return { engine: 'codex', mode, signedIn: !!key, billing: 'apiKey', label: key ? `API key${stored ? '' : ' (from the environment)'}` : undefined };
      }
      if (!this.exe) return { engine: 'codex', mode, signedIn: undefined };
      const res = await runCapture(this.exe, ['login', 'status'], { env: await this.runEnv(), timeoutMs: 20_000 }).catch(() => undefined);
      return { engine: 'codex', mode, ...(res ? parseCodexLoginStatus(`${res.stdout}\n${res.stderr}`, res.code) : { signedIn: undefined }) };
    },
    credentialsFile: () => path.join(codexHome(this.env()), 'auth.json'),
    loginCommand: (options) => `${shellExe(this.ctx.config<string>('codex.path', ''), terminalCommand('codex', this.exe, this.env()))} login${options?.deviceCode ? ' --device-auth' : ''}`,
    logoutCommand: () => `${shellExe(this.ctx.config<string>('codex.path', ''), terminalCommand('codex', this.exe, this.env()))} logout`,
  };

  /** Where the CLI is now, if it is anywhere: asked while it is being installed. */
  findCli(): Promise<string | undefined> {
    return findExecutable('codex', this.ctx.config<string>('codex.path', ''), this.env());
  }

  protected async checkAvailability(): Promise<{ ok: boolean; detail?: string; version?: string; missing?: 'cli' | 'path' }> {
    this.modelList.invalidate();
    this.serverOff = undefined;
    this.server?.retire();
    this.exe = await this.findCli();
    if (!this.exe) {
      return { ok: false, missing: this.ctx.config<string>('codex.path', '').trim() ? 'path' : 'cli', detail: 'Codex CLI not found. Install it (npm i -g @openai/codex) or set "opencodeHub.codex.path", then sign in with your ChatGPT account.' };
    }
    const v = await runCapture(this.exe, ['--version'], { env: this.env(), timeoutMs: 15_000 });
    const version = v.stdout.trim().split(/\s+/).pop() || undefined;
    this.version = version ?? '0';
    return { ok: true, version };
  }

  /** Forget the cached model list (after signing in, or switching between account and API key). */
  invalidateModels(): void {
    this.modelList.invalidate();
    // The running process is signed in with the account it was started with.
    this.server?.retire();
  }

  /** Minimum age of the list before `refreshModels` asks the CLI again. */
  modelRecheckMs = 10_000;

  /** Ask the CLI for the account's models again, in the background (see `Engine.refreshModels`). */
  refreshModels(): void {
    this.modelList.refresh(this.account.mode(), this.modelRecheckMs);
  }

  /** The models the signed-in account (ChatGPT plan or API key) can use, from `codex app-server`. */
  private accountModels(): Promise<{ models: ModelInfo[]; defaultName?: string }> {
    return this.modelList.get(this.account.mode());
  }

  private async fetchAccountModels(): Promise<{ models: ModelInfo[]; defaultName?: string }> {
    const models: ModelInfo[] = [];
    let defaultName: string | undefined;
    if (this.exe) {
      const env = await this.runEnv().catch(() => undefined);
      const list = env ? await codexModels(this.exe, env, this.ctx.cwd(), this.version) : undefined;
      for (const m of list ?? []) {
        const id = m.model ?? m.id;
        if (!id || m.hidden || models.some((x) => x.modelId === id)) continue;
        models.push({ providerId: 'codex', modelId: id, name: m.displayName ?? id, description: m.description, supportsImages: !m.inputModalities || m.inputModalities.includes('image'), supportsTools: true, ...codexEfforts(m), ...priced(listPriceInfo('openai', id)) });
        if (m.isDefault) {
          defaultName = m.displayName ?? id;
          this.defaultModelId = id;
        }
      }
      if (!list) this.ctx.log.warn('Codex did not report its models; set extra ones under "opencodeHub.codex.models".');
    }
    return { models, defaultName };
  }

  /** Model id Codex picks for the plan when none is configured, once it has told us. */
  private defaultModelId: string | undefined;

  /** Codex reports tokens but no cost: estimate it from OpenAI's list price for the model that ran. */
  protected override async listPricing(model: ModelRef): Promise<Pricing | undefined> {
    const id = model.modelId !== 'default' ? model.modelId : ((await this.configuredModel()) ?? this.defaultModelId);
    return id ? listPrice('openai', id) : undefined;
  }

  /** `model = "…"` from config.toml, which Codex uses when no model is given. */
  private async configuredModel(): Promise<string | undefined> {
    const env = this.env();
    const home = env.CODEX_HOME || path.join(env.HOME ?? env.USERPROFILE ?? '', '.codex');
    const toml = await fs.readFile(path.join(home, 'config.toml'), 'utf8').catch(() => '');
    // Only the top-level key: stop at the first [table].
    const top = toml.split(/^\s*\[/m)[0];
    return /^\s*model\s*=\s*["']([^"']+)["']/m.exec(top)?.[1];
  }

  /** A top-level value of the user's config.toml, without its quotes. */
  private async ownSetting(name: 'developer_instructions' | 'approvals_reviewer' | 'approval_policy'): Promise<string | undefined> {
    const env = this.env();
    const home = env.CODEX_HOME || path.join(env.HOME ?? env.USERPROFILE ?? '', '.codex');
    const toml = await fs.readFile(path.join(home, 'config.toml'), 'utf8').catch(() => '');
    const value = new RegExp(`^\\s*${name}\\s*=\\s*(.*)$`, 'm').exec(toml.split(/^\s*\[/m)[0])?.[1];
    return value === undefined ? undefined : (/^["']([^"']*)["']/.exec(value)?.[1] ?? value.trim());
  }

  async listProviders(): Promise<ProviderInfo[]> {
    const extra = this.ctx.config<string[]>('codex.models', []);
    const [{ models: found, defaultName }, configured] = await Promise.all([this.accountModels(), this.configuredModel()]);
    const configuredName = configured ? found.find((m) => m.modelId === configured)?.name ?? configured : undefined;
    const current = configuredName ?? defaultName;
    // "Default" runs the configured (or the plan's) model, so it has that model's effort levels.
    const behindDefault = found.find((m) => m.modelId === (configured ?? this.defaultModelId));
    const models: ModelInfo[] = [{ providerId: 'codex', modelId: 'default', name: current ? `Default (${current})` : 'Default (from ~/.codex/config.toml)', description: configured ? 'The model set in ~/.codex/config.toml' : 'The recommended model for your plan', supportsImages: true, supportsTools: true, efforts: behindDefault?.efforts, defaultEffort: behindDefault?.defaultEffort, ...(behindDefault?.pricing ? { pricing: behindDefault.pricing, pricingSource: behindDefault.pricingSource } : {}) }, ...found];
    for (const id of Array.isArray(extra) ? extra : []) {
      if (typeof id === 'string' && !models.some((m) => m.modelId === id)) models.push({ providerId: 'codex', modelId: id, name: id, own: true, supportsImages: true, supportsTools: true });
    }
    return [{ id: 'codex', name: 'Codex', connected: true, models }];
  }

  override async defaultModel(): Promise<ModelRef | undefined> {
    return { providerId: 'codex', modelId: 'default' };
  }

  /** How each server started in the latest conversation Codex opened: it says so once, and `codex mcp list` never does. */
  private readonly mcpStarted = new Map<string, { status: string; error?: string; signIn?: boolean }>();
  private mcpLooking: Promise<void> | undefined;

  private noteMcp(p: Record<string, unknown>): void {
    const name = String(p.name);
    const was = this.mcpStarted.get(name);
    // While it starts again, what was known about it stays.
    if (p.status === 'starting' && was) return;
    const error = typeof p.error === 'string' ? p.error : undefined;
    this.mcpStarted.set(name, { status: String(p.status), error, signIn: p.failureReason === 'reauthenticationRequired' || /not logged in|oauth|unauthorized|\b401\b/i.test(error ?? '') });
    this.emit({ type: 'mcp.changed' });
  }

  override async listMcp(fresh = false): Promise<McpServerInfo[]> {
    if (!this.exe) return [];
    if (fresh) void this.lookAtMcp();
    // The panel asks the CLI every time: whether a server is signed in changes without its config.
    const [servers, state] = await Promise.all([this.mcpEntries(true), this.stateFile.read()]);
    const off = this.ctx.projectOff?.('codex').mcp ?? [];
    return servers
      .map((s) => {
        const enabled = codexMcpOn(s, state, off);
        const seen = this.mcpStarted.get(s.name);
        const failed = seen?.status === 'failed';
        const status: McpServerInfo['status'] = !enabled ? 'disabled' : s.auth_status === 'not_logged_in' || (failed && seen.signIn && s.transport?.type !== 'stdio') ? 'needs_auth' : failed ? 'failed' : seen?.status === 'starting' || (!seen && this.mcpLooking) ? 'connecting' : 'connected';
        return { name: s.name, enabled, status, transport: s.transport?.type === 'stdio' ? ('stdio' as const) : ('http' as const), source: '~/.codex/config.toml', canToggle: true, error: status === 'failed' ? codexMcpError(seen?.error) : undefined };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Do something with a Codex that is running, or with one started for it. */
  private async withServer<T>(work: (server: CodexServer) => Promise<T>): Promise<T> {
    const { spec } = await this.serverSpec(await this.overrides(), await this.runEnv());
    const kept = this.server?.usable && this.server.key === serverKey(spec) ? this.server : undefined;
    const server = kept ?? this.startServer(spec);
    server.hold();
    try {
      await server.ready;
      return await work(server);
    } finally {
      server.release();
      if (!kept) await server.end();
    }
  }

  /** Start the servers in a conversation nobody sees, to know how each one does. Nothing goes to a model. */
  private lookAtMcp(): Promise<void> {
    this.mcpLooking ??= this.withServer(async (server) => {
      const waiting = new Set<string>();
      let threadId: string | undefined;
      const stop = server.listen((method, p) => {
        if (method !== 'mcpServer/startupStatus/updated') return;
        if (p.status === 'starting') waiting.add(String(p.name));
        else waiting.delete(String(p.name));
      });
      try {
        const r = await server.request<{ thread?: { id?: string } }>('thread/start', { cwd: this.ctx.cwd() ?? this.ctx.storageDir, ephemeral: true }, OPEN_MS);
        threadId = r.thread?.id;
        await new Promise((ok) => setTimeout(ok, 300));
        for (const until = Date.now() + MCP_SETTLE_MS; waiting.size && Date.now() < until && server.alive; ) await new Promise((ok) => setTimeout(ok, 200));
      } finally {
        stop();
        if (threadId) await server.closeThread(threadId);
      }
    })
      .catch((err) => this.ctx.log.debug(`[codex] could not ask about the MCP servers: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        this.mcpLooking = undefined;
        this.emit({ type: 'mcp.changed' });
      });
    return this.mcpLooking;
  }

  async mcpSignIn(name: string, page: (url: string) => void, signal: AbortSignal): Promise<void> {
    if (!this.exe) throw new EngineError('Codex CLI not found.');
    await this.withServer(async (server) => {
      let stop: () => void = () => undefined;
      const done = new Promise<void>((resolve, reject) => {
        const ends = [
          server.listen((method, p) => method === 'mcpServer/oauthLogin/completed' && p.name === name && (p.success ? resolve() : reject(new EngineError(typeof p.error === 'string' ? p.error : 'The sign-in did not finish.')))),
          server.onGone(reject),
        ];
        const cancel = () => reject(new EngineError('The sign-in was cancelled.'));
        signal.addEventListener('abort', cancel, { once: true });
        stop = () => (ends.forEach((f) => f()), signal.removeEventListener('abort', cancel));
      });
      done.catch(() => undefined);
      try {
        const r = await server.request<{ authorizationUrl: string }>('mcpServer/oauth/login', { name, timeoutSecs: 600 }, 60_000);
        page(r.authorizationUrl);
        await done;
      } finally {
        stop();
      }
    });
    this.mcpStarted.delete(name);
    // A Codex that is running does not see the new sign-in in conversations it has open.
    for (const s of [...this.servers]) s.retire();
    this.emit({ type: 'mcp.changed' });
  }

  async mcpReconnect(name: string): Promise<void> {
    this.mcpStarted.delete(name);
    this.emit({ type: 'mcp.changed' });
    await this.lookAtMcp();
  }

  private mcpCache: { key: string; list: Promise<McpEntry[]> } | undefined;

  /**
   * The MCP servers in Codex's config. A message needs only their names and whether they are on,
   * which stay the same as long as the config files do: `codex mcp list` runs again only after
   * one of them changed, or when `fresh` is asked for.
   */
  private async mcpEntries(fresh = false): Promise<McpEntry[]> {
    if (!this.exe) return [];
    const exe = this.exe;
    const key = `${exe}\n${await stampFiles([...homeFiles(this.env()), ...projectFiles(this.ctx.cwd())])}`;
    if (!fresh && this.mcpCache?.key === key) return this.mcpCache.list;
    const list = (async () => {
      const res = await runCapture(exe, ['mcp', 'list', '--json'], { env: this.env(), cwd: this.ctx.cwd(), timeoutMs: 15_000 });
      const start = res.stdout.indexOf('[');
      try {
        if (res.code === 0) return start >= 0 ? (JSON.parse(res.stdout.slice(start)) as McpEntry[]) : [];
      } catch {
        /* said below */
      }
      // Not kept: the next message asks again.
      if (this.mcpCache?.key === key) this.mcpCache = undefined;
      this.ctx.log.warn('Could not read the output of `codex mcp list --json`.');
      return [];
    })();
    this.mcpCache = { key, list };
    return list;
  }

  override async setMcpEnabled(name: string, enabled: boolean): Promise<void> {
    const state = await this.stateFile.read();
    const disabled = new Set(state.disabledMcp);
    const on = new Set(state.enabledMcp ?? []);
    (enabled ? disabled : on).delete(name);
    (enabled ? on : disabled).add(name);
    await this.stateFile.update({ disabledMcp: [...disabled], enabledMcp: [...on] });
    this.emit({ type: 'mcp.changed' });
  }

  projectSwitches(): ProjectSwitches {
    return { mcp: 'next', skills: 'new' };
  }

  async mcpConfigs(): Promise<Record<string, McpServerConfig> | undefined> {
    if (!this.exe) return undefined;
    const res = await runCapture(this.exe, ['mcp', 'list', '--json'], { env: this.env(), cwd: this.ctx.cwd(), timeoutMs: 15_000 });
    return codexMcpConfigs(res.stdout, this.env());
  }

  /**
   * The thread's token totals before the next turn. Sessions saved by earlier versions hold
   * the running total in every reply; those are rewritten to per-turn amounts first.
   */
  private usageSoFar(session: StoredSession): CodexTotals | undefined {
    if (!session.meta.usagePerTurn) {
      // The reply being written has no usage yet, so it is not touched.
      const reached = repairCodexUsage(session.messages);
      session.meta.usagePerTurn = true;
      if (reached && !session.meta.codexUsageTotal) session.meta.codexUsageTotal = reached;
    }
    const kept = session.meta.codexUsageTotal as CodexTotals | undefined;
    return kept && typeof kept.input === 'number' ? kept : undefined;
  }

  /** Opening a session saved by an earlier version puts its replies' usage right (see `usageRepair.ts`). */
  override async getMessages(sessionId: string): Promise<ChatMessage[]> {
    const session = await this.load(sessionId);
    if (!session) return [];
    if (!session.meta.usagePerTurn && !this.isRunning(sessionId) && session.messages.some((m) => m.usage)) {
      this.usageSoFar(session);
      await this.store.persist(sessionId).catch(() => undefined);
    }
    return session.messages;
  }

  /**
   * A name for a session: one `codex exec --ephemeral` run of its own with the session's model.
   * `--ephemeral` writes no session file, so the run is in neither this history nor Codex's own.
   * It runs outside the project (in the extension's storage folder) with a read-only sandbox and
   * every MCP server off: Codex cannot be started without its tools, so it gets nothing to use them on.
   */
  async suggestTitle(_sessionId: string, request: { model?: ModelRef; text: string }, signal?: AbortSignal): Promise<TitleSuggestion | undefined> {
    if (!this.exe) return undefined;
    const cwd = path.join(this.ctx.storageDir, 'tmp');
    await fs.mkdir(cwd, { recursive: true });
    const args = ['exec', '--json', '--skip-git-repo-check', '--ephemeral', '-c', 'sandbox_mode=read-only'];
    if (request.model && request.model.modelId !== 'default') args.push('-m', request.model.modelId);
    args.push(...(await this.mcpSwitches(await this.mcpEntries().catch(() => []), () => false)));
    const instructions = path.join(cwd, 'codex-title.md');
    await fs.writeFile(instructions, SMALL_REQUEST_INSTRUCTIONS, 'utf8');
    let text = '';
    let failed: string | undefined;
    let usage: TitleSuggestion['usage'];
    const exe = this.exe;
    const run = async (extra: string[]) => runJsonl({
      file: exe,
      args: [...args, ...extra, '-'],
      cwd,
      env: await this.runEnv(),
      stdin: request.text,
      signal: signal ?? new AbortController().signal,
      onEvent: (ev) => {
        const item = ev.item as { type?: string; text?: string } | undefined;
        if (ev.type === 'item.completed' && item?.type === 'agent_message' && typeof item.text === 'string') text = item.text;
        else if (ev.type === 'turn.completed' && ev.usage) usage = codexTurnUsage(codexTotals(ev.usage as Parameters<typeof codexTotals>[0]), undefined);
        else if (ev.type === 'turn.failed') failed = (ev.error as { message?: string } | undefined)?.message ?? 'Codex turn failed';
      },
    });
    // A Codex that does not know one of the switches refuses to start, before any model is asked.
    let { code, stderr } = await run(smallRequestArgs(instructions));
    if (code !== 0 && !failed && !text && !signal?.aborted && /config/i.test(stderr)) ({ code, stderr } = await run([]));
    if (signal?.aborted) return undefined;
    if (failed || (!text && code !== 0)) throw new EngineError(failed ?? `codex exited with code ${code ?? '?'}${stderr.trim() ? `: ${stderr.trim().slice(-300)}` : ''}`);
    if (usage && request.model && this.ctx.config<boolean>('usage.estimateCost', true)) {
      const cost = estimateCost(usage, await Promise.resolve(this.listPricing(request.model)).catch(() => undefined));
      if (cost > 0) usage = { ...usage, cost };
    }
    return { text, usage };
  }

  private readonly unknownSteps = new Set<string>();
  /** A newer Codex reports something OpenHub does not show: its name goes to the log once, never what it holds. */
  private readonly unknownStep = (kind: string): void => {
    if (this.unknownSteps.has(kind)) return;
    this.unknownSteps.add(kind);
    this.ctx.log.info(`Codex ${this.version ?? ''} reported "${kind}", which this version of OpenHub does not show.`);
  };

  /** Overrides for the servers that are to be another way than Codex has them. One that is as it should be is not mentioned. */
  private async mcpSwitches(servers: McpEntry[], wanted: (s: McpEntry) => boolean): Promise<string[]> {
    const change = servers.filter((s) => wanted(s) !== (s.enabled !== false)).sort((a, b) => a.name.localeCompare(b.name));
    if (!change.length) return [];
    const from = await codexMcpSources(this.env(), this.ctx.cwd());
    return change.flatMap((s) => {
      const arg = codexMcpSwitch(s.name, wanted(s), from);
      if (!arg) this.ctx.log.warn(`Codex: could not turn ${wanted(s) ? 'on' : 'off'} the MCP server "${s.name}": it is in no config file or plugin OpenHub can read. It stays as Codex has it.`);
      return arg ? ['-c', arg] : [];
    });
  }

  /** The `-c` overrides every way of running Codex gets. */
  private async overrides(): Promise<string[]> {
    const config: string[] = [];
    // No quotes: Codex takes a value that is not valid TOML as a literal string, and bare
    // words survive every shell (the CLI is a .cmd shim on Windows).
    const sandbox = this.ctx.config<string>('codex.sandbox', 'workspace-write');
    config.push('-c', `sandbox_mode=${['read-only', 'workspace-write', 'danger-full-access'].includes(sandbox) ? sandbox : 'workspace-write'}`);
    // From 0.180 on, Codex lets a model of its own approve what wants out of the sandbox, unless
    // told who does. Here it is the user; Auto mode chooses the reviewer with each turn (`reviewer`),
    // so that switching between Ask and Auto needs no new process.
    config.push('-c', 'approvals_reviewer=user');
    const [state, mcp] = await Promise.all([this.stateFile.read(), this.mcpEntries().catch(() => [])]);
    const off = this.ctx.projectOff?.('codex');
    config.push(...(await this.mcpSwitches(mcp, (s) => codexMcpOn(s, state, off?.mcp ?? []))));
    // Turned off for this project: the list of skills is left out (the servers are above).
    if (off?.skills) config.push('-c', 'skills.include_instructions=false');
    config.push(...vaultArgs(this.ctx.vaultServer?.('codex')), ...(await this.checkHooks()));
    // No AI attribution (`opencodeHub.git.aiAttribution` off): one instruction line. Codex has no
    // setting of its own for it (0.179 refuses `commit_attribution`), and `-c developer_instructions`
    // would replace the user's own, so it is left out when config.toml sets them. No quotes, as
    // above: a value that is not TOML is taken as the literal text.
    if (attributionMode(this.ctx.config<string>('git.aiAttribution', 'off')) === 'off' && (await this.ownSetting('developer_instructions')) === undefined) config.push('-c', `developer_instructions=${ATTRIBUTION_INSTRUCTION}`);

    return config;
  }

  /** Codex ran a command and its hooks said nothing: it goes on without them when they cannot start. */
  private silent = false;
  /** The hooks of the secret check, and what makes Codex trust them, per command and version. */
  private hookTrust = new Map<string, Promise<string[] | undefined>>();

  /**
   * The hooks that hand every tool call and its result to the secret check. Codex runs a hook only
   * once its content is trusted: it names the hash itself (`hooks/list`), and only OpenHub's own two
   * are trusted, for this run. A repository's hooks stay as they are.
   */
  private async checkHooks(): Promise<string[]> {
    const check = this.ctx.outputs;
    if (!check?.hooked) return [];
    try {
      await check.start();
      if (process.platform !== 'win32') check.filterScript();
      const command = check.hookCommand();
      const key = `${this.version}|${command}`;
      let trusted = this.hookTrust.get(key);
      if (!trusted) {
        trusted = this.trustHooks(hookArgs(command));
        this.hookTrust.set(key, trusted);
        void trusted.then((t) => !t && this.hookTrust.delete(key));
      }
      const args = await trusted;
      if (!args) {
        check.noteCoverage('codex', { level: 'none', note: 'This Codex has no hooks. Update it (npm i -g @openai/codex@latest)' });
        return [];
      }
      if (this.silent) check.noteCoverage('codex', { level: 'failed', note: 'Codex ran a command without the check' });
      else check.noteCoverage('codex', process.platform === 'win32' ? { level: 'partly', note: 'Not a command that is still running' } : { level: 'partly', note: 'Commands, MCP tools. Not pictures it opens' });
      return args;
    } catch (err) {
      this.ctx.log.warn(`Secret check: ${err instanceof Error ? err.message : String(err)}`);
      check.noteCoverage('codex', { level: 'failed', note: 'The hooks could not be set up' });
      return [];
    }
  }

  /** After a reply: when commands ran, their hooks must have called. The next message then asks Stop or Continue. */
  private noteSilence(turn: Turn, heardBefore: number): void {
    const check = this.ctx.outputs;
    if (!check?.hooked || (check.on && check.coverageOf('codex')?.level === 'none')) return;
    if (check.heard > heardBefore) {
      this.silent = false;
      return;
    }
    const ran = turn.assistant.message.parts.some((p) => p.type === 'tool' && p.tool === 'shell' && (p.status === 'completed' || /\(exit code \d+\)$/.test(p.error ?? '')));
    if (!ran) return;
    this.silent = true;
    this.ctx.log.warn('Secret check: Codex ran a command without asking the check first, so what it printed was not checked.');
    check.noteCoverage('codex', { level: 'failed', note: 'Codex ran a command without the check' });
  }

  private async trustHooks(args: string[]): Promise<string[] | undefined> {
    const { spec } = await this.serverSpec(args, await this.runEnv());
    const server = new CodexServer(spec, { version: this.version, log: () => undefined });
    try {
      await server.ready;
      const r = await server.request<{ data?: { hooks?: { key?: string; currentHash?: string }[] }[] }>('hooks/list', { cwds: [spec.cwd ?? this.ctx.storageDir] }, 10_000);
      const ours = (r.data ?? []).flatMap((d) => d.hooks ?? []).filter((h) => h.key && h.currentHash && /session-flags/.test(h.key));
      if (!ours.length) return undefined;
      return [...args, '-c', `hooks.state={${ours.map((h) => `${tomlArg(h.key!)}={trusted_hash=${tomlArg(h.currentHash!)}}`).join(',')}}`];
    } catch (err) {
      this.ctx.log.info(`Codex: no hooks for the secret check (${err instanceof Error ? err.message : String(err)}).`);
      return undefined;
    } finally {
      void server.end();
    }
  }

  /** A message as Codex takes it: its text, and its images as files (`temp`: written for this, to be removed). */
  private async messageFiles(input: PromptInput): Promise<{ text: string; files: string[]; temp: string[] }> {
    const { text, images } = promptForAgent(input);
    const files: string[] = [];
    const temp: string[] = [];
    for (const a of images) {
      if (a.path) {
        files.push(a.path);
        continue;
      }
      const img = await imageBase64(a);
      if (!img) continue;
      const dir = path.join(this.ctx.storageDir, 'tmp');
      await fs.mkdir(dir, { recursive: true });
      const file = path.join(dir, `${a.id}.${img.mime.split('/')[1] ?? 'png'}`);
      await fs.writeFile(file, Buffer.from(img.data, 'base64'));
      temp.push(file);
      files.push(file);
    }
    return { text, files, temp };
  }

  protected async runTurn(turn: Turn): Promise<void> {
    if (!this.exe) throw new EngineError('Codex CLI not found.');
    const { input } = turn;
    // A look at whether the session is free opens it for a moment (`probe`).
    await this.probing;
    const config = await this.overrides();
    const env = await this.runEnv();
    const { text, files, temp } = await this.messageFiles(input);
    const launch: TurnLaunch = {
      config,
      env,
      model: input.model && input.model.modelId !== 'default' ? input.model.modelId : undefined,
      // A bare word, like the sandbox mode above. The levels come from Codex's own model list.
      effort: input.effort && /^[A-Za-z0-9_-]+$/.test(input.effort) ? input.effort : undefined,
      text,
      images: files,
      reviewer: await this.reviewer(),
    };
    const startedAt = Date.now();
    const check = this.ctx.outputs;
    const heard = check?.heard ?? 0;
    // Elsewhere the filter around a command does this. Windows has none, and Codex shows what a command printed as it came.
    if (check?.on && process.platform === 'win32')
      turn.assistant.clean = (shown) => {
        try {
          return check.mask(shown);
        } catch {
          return 'Not shown: it could not be checked for secrets.';
        }
      };
    this.writing.set(turn.session.info.id, turn);
    try {
      // A copy is made by the app-server, whatever the setting says: `codex exec` cannot make one.
      const copy = typeof turn.session.meta.codexForkOf === 'string';
      const streamed = (copy || this.ctx.config<boolean>('codex.stream', true) !== false) && (await this.runOnServer(turn, launch));
      if (!streamed && typeof turn.session.meta.codexForkOf === 'string') throw new EngineError('Codex could not make a copy of this session. Update the Codex CLI (npm i -g @openai/codex@latest) and send the message again.');
      if (!streamed) await this.runExec(turn, launch);
      this.refused.delete(turn.session.info.id);
      if (turn.signal.aborted) return;
      const made = codexGeneratedImages(codexHome(launch.env), turn.session.meta.codexThreadId as string | undefined, startedAt);
      if (made.length) turn.assistant.tool(`images_${startedAt}`, { tool: 'image_generation', title: made.length === 1 ? '1 picture' : `${made.length} pictures`, status: 'completed', images: made });
    } finally {
      this.writing.delete(turn.session.info.id);
      this.noteSilence(turn, heard);
      await Promise.all(temp.map((f) => fs.rm(f, { force: true }).catch(() => undefined)));
    }
  }

  /* ------------------------------------------------ replies from `codex app-server` */

  /** The process that takes the next message. */
  private server: CodexServer | undefined;
  /** Every process that has not ended yet, the ones finishing a last reply included. */
  private readonly servers = new Set<CodexServer>();
  /** The launch that did not work: for a while messages with the same one go straight to `codex exec`. */
  private serverOff: { key: string; until: number } | undefined;
  /** Commands that run on after their reply, and the conversations kept open for them. */
  private readonly terminals = new CodexTerminals((event) => this.emit(event), (sid) => this.isRunning(sid));
  /** The reply each session is writing on an app-server. */
  private readonly active = new Map<string, { server: CodexServer; threadId: string; translator: CodexAppTranslator }>();

  background(sessionId: string): BackgroundState {
    return this.terminals.state(sessionId);
  }

  stopBackgroundTask(sessionId: string, taskId: string): Promise<boolean> {
    return this.terminals.stop(sessionId, taskId);
  }

  async backgroundOutput(sessionId: string, taskId: string): Promise<string | undefined> {
    return this.terminals.output(sessionId, taskId);
  }

  async stopCommand(sessionId: string, callId: string): Promise<boolean> {
    const at = this.active.get(sessionId);
    if (!at) return false;
    const terminal = (await CodexTerminals.list(at.server, at.threadId)).find((t) => t.itemId === callId);
    return !!terminal && CodexTerminals.terminate(at.server, at.threadId, terminal.processId);
  }

  /** What a new process for this message would end: another account, sandbox, MCP server or a changed `config.toml`. Model and effort go with the message. */
  async tasksEndedBy(sessionId: string): Promise<BackgroundTask[]> {
    const held = this.terminals.get(sessionId);
    if (!held || !this.exe) return [];
    const { spec } = await this.serverSpec(await this.overrides(), await this.runEnv());
    return serverKey(spec) === held.server.key ? [] : this.terminals.state(sessionId).tasks;
  }

  /** Codex keeps the list of skills per process, for new conversations too, until it is told to read them again. */
  async skillsChanged(): Promise<void> {
    await Promise.all([...this.servers].filter((s) => s.usable).map((s) => s.request('skills/list', { cwds: [this.ctx.cwd() ?? this.ctx.storageDir], forceReload: true }, 15_000).catch((err) => this.ctx.log.warn(`Codex: could not read the skills again (${err instanceof Error ? err.message : String(err)}).`))));
  }

  private async serverSpec(config: string[], env: NodeJS.ProcessEnv): Promise<{ spec: ServerSpec }> {
    return { spec: { exe: this.exe!, args: config, env, cwd: this.ctx.cwd() ?? this.ctx.storageDir, stamp: await stampFiles(homeFiles(this.env())) } };
  }

  /** "Send now": Codex reads the message after its current step, or once the command it waits for has had its 30 seconds. */
  protected override async onSteer(sessionId: string, input: PromptInput & { id: string }): Promise<boolean> {
    const at = this.active.get(sessionId);
    if (!at?.translator.turnId || at.translator.finished) return false;
    const { text, files, temp } = await this.messageFiles(input);
    try {
      await at.server.request('turn/steer', { threadId: at.threadId, expectedTurnId: at.translator.turnId, input: [...(text || !files.length ? [{ type: 'text', text, text_elements: [] }] : []), ...files.map((f) => ({ type: 'localImage', path: f }))] }, 10_000);
      return true;
    } catch (err) {
      this.ctx.log.info(`[codex] the message was not taken while Codex works: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    } finally {
      // Codex reads a picture when it takes the message; a moment is left for one it reads later.
      if (temp.length) setTimeout(() => temp.forEach((f) => void fs.rm(f, { force: true }).catch(() => undefined)), 60_000).unref?.();
    }
  }

  /* ----------------------------------------- open in a terminal at the same time */

  /** Sessions Codex refused a message for, because another Codex has them open. Codex cannot be asked before. */
  private readonly refused = new Set<string>();
  private probing: Promise<void> | undefined;

  private heldBy(sessionId: string, why: string): SessionHeldError {
    this.refused.add(sessionId);
    return new SessionHeldError(why);
  }

  /** Of the sessions that were refused, the ones that still are: each is opened for a moment and let go of again. */
  async elsewhere(ids: string[]): Promise<SessionElsewhere[]> {
    const ask = ids.filter((id) => this.refused.has(id) && !this.isRunning(id));
    if (ask.length) await (this.probing ??= this.probe(ask).finally(() => (this.probing = undefined)));
    return ids.filter((id) => this.refused.has(id)).map((sessionId) => ({ sessionId, state: 'held' }));
  }

  private async probe(ids: string[]): Promise<void> {
    if (!this.exe) return;
    const { spec } = await this.serverSpec(await this.overrides(), await this.runEnv());
    const kept = this.server?.usable && this.server.key === serverKey(spec) ? this.server : undefined;
    const server = kept ?? this.startServer(spec);
    server.hold();
    try {
      await server.ready;
      for (const id of ids) {
        if (this.isRunning(id)) continue;
        const threadId = (await this.store.get(id))?.meta.codexThreadId;
        if (typeof threadId !== 'string') {
          this.refused.delete(id);
          continue;
        }
        try {
          await server.request('thread/resume', { threadId, excludeTurns: true, cwd: this.ctx.cwd() ?? this.ctx.storageDir }, OPEN_MS);
          this.refused.delete(id);
          await server.closeThread(threadId);
        } catch (err) {
          // Another answer than "held" says nothing about the terminal: the next message shows what it is.
          if (!(err instanceof CodexRpcError && HELD.test(err.message))) this.refused.delete(id);
        }
      }
    } catch (err) {
      this.ctx.log.debug(`[codex] could not ask whether a session is free: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      server.release();
      if (!kept) await server.end();
    }
  }

  /** A copy is a conversation of its own: Codex makes it (`thread/fork`) when the first message is sent in it. */
  protected override forkMeta(meta: Record<string, unknown>): Record<string, unknown> {
    return typeof meta.codexThreadId === 'string' ? { ...meta, codexThreadId: undefined, codexForkOf: meta.codexThreadId, cliSize: undefined } : meta;
  }

  override async deleteSession(sessionId: string): Promise<void> {
    this.refused.delete(sessionId);
    this.always.delete(sessionId);
    this.lifted.delete(sessionId);
    await super.deleteSession(sessionId);
    await this.terminals.release(sessionId);
  }

  /** Process ids of the running app-servers (tests, `/doctor`). */
  serverPids(): number[] {
    return [...this.servers].flatMap((s) => (s.pid === undefined ? [] : [s.pid]));
  }

  override async dispose(): Promise<void> {
    await super.dispose();
    await Promise.all([...this.servers].map((s) => s.end()));
  }

  private startServer(spec: ServerSpec): CodexServer {
    const server = new CodexServer(spec, { version: this.version, log: (line) => this.ctx.log.debug(`[codex] ${line}`), answer: (method, params, signal) => this.asks(method, params, signal) });
    this.servers.add(server);
    server.listen((method, p) => method === 'mcpServer/startupStatus/updated' && this.noteMcp(p));
    server.onGone(() => {
      this.servers.delete(server);
      if (this.server === server) this.server = undefined;
    });
    return server;
  }

  /**
   * Run a turn on the kept `codex app-server` and pass on what it writes as it writes it.
   *
   * Returns false when the turn certainly never started, so that `codex exec` can run it: the
   * process did not start or does not speak the protocol, the conversation could not be loaded,
   * or `turn/start` was refused. Once `turn/start` has been written and not refused, the message
   * may have reached the model: from there on a failure is reported, never sent a second time.
   */
  private async runOnServer(turn: Turn, launch: TurnLaunch): Promise<boolean> {
    const { session, assistant, signal } = turn;
    const threadId = session.meta.codexThreadId as string | undefined;
    const cwd = this.cwdOf(session);
    const { spec } = await this.serverSpec(launch.config, launch.env);
    if (signal.aborted) return true;
    const key = serverKey(spec);
    const forkOf = threadId ? undefined : (session.meta.codexForkOf as string | undefined);
    if (!forkOf && this.serverOff?.key === key && Date.now() < this.serverOff.until) return false;

    if (!this.server?.usable || this.server.key !== key) {
      this.server?.retire();
      this.server = this.startServer(spec);
    }
    const sid = session.info.id;
    // Commands of earlier replies still run: the message goes to the conversation that is open for them.
    // With other settings that cannot be (the chat asked before, see `tasksEndedBy`), and they end here.
    let held = this.terminals.get(sid);
    if (held && (held.server !== this.server || held.threadId !== threadId)) {
      await this.terminals.release(sid);
      held = undefined;
    }
    const server = this.server;
    server.hold();

    let onAbort: () => void = () => undefined;
    let late: ReturnType<typeof setTimeout> | undefined;
    const aborted = new Promise<'aborted'>((resolve) => {
      onAbort = () => {
        // Stop has to stop: a process that does not end the turn when asked is ended itself.
        late = setTimeout(() => {
          this.ctx.log.warn('[codex] the reply did not stop when asked, ending the process.');
          void server.end();
        }, INTERRUPT_MS);
        resolve('aborted');
      };
      signal.addEventListener('abort', onAbort, { once: true });
    });
    let translator: CodexAppTranslator | undefined;
    let ended: () => void = () => undefined;
    const end = new Promise<void>((resolve) => (ended = resolve));
    /** What is said about conversations while this one is being loaded, before its id is known. */
    const early: [string, Params][] = [];
    const unlisten = server.listen((method, params) => {
      if (!translator) return void (method.startsWith('item/') || early.push([method, params]));
      translator.handle(method, params);
      if (translator.finished) ended();
    });
    let gone: CodexGoneError | undefined;
    let id: string | undefined;
    const ungone = server.onGone((err) => {
      gone = err;
      ended();
    });

    try {
      try {
        if ((await Promise.race([server.ready, aborted])) === 'aborted') return true;
        const open = held ? Promise.resolve(held.threadId) : this.openThread(server, threadId, launch, cwd, forkOf);
        const opened = await Promise.race([open.then((v) => ({ id: v })), aborted]);
        if (opened === 'aborted') {
          // Half loaded: the next message starts from a clean process.
          open.catch(() => undefined);
          server.retire();
          return true;
        }
        id = opened.id;
        if (forkOf) {
          session.meta.codexThreadId = id;
          delete session.meta.codexForkOf;
        }
      } catch (err) {
        // Codex in a terminal has this conversation open: `codex exec` would be refused the same way.
        if (err instanceof CodexRpcError && HELD.test(err.message)) throw this.heldBy(sid, err.message);
        // A refused request says nothing about the process, unless it does not know the request at all.
        if (!(err instanceof CodexRpcError) || err.code === -32601 || /unknown variant|method not found/i.test(err.message)) {
          this.serverOff = { key, until: Date.now() + SERVER_RETRY_MS };
          server.retire();
        }
        this.ctx.log.warn(`[codex] app-server not used, running \`codex exec\` instead: ${err instanceof Error ? err.message : String(err)}`);
        return false;
      }
      if (signal.aborted) return true;

      // What the thread had reached is reported when it is loaded; the kept figure is for a Codex that does not say.
      translator = new CodexAppTranslator(assistant, id, threadId || forkOf ? this.usageSoFar(session) : undefined, this.unknownStep);
      translator.onSteered = () => void this.landSteering(turn, 1);
      translator.onReview = (p) => this.reviewed(turn, p);
      translator.onRetry = (why) => this.emit({ type: 'session.status', sessionId: sid, ...(why ? { activity: 'retry', detail: `Codex: ${why}` } : { activity: 'busy' }) });
      this.active.set(sid, { server, threadId: id, translator });
      for (const [method, params] of early) translator.handle(method, params);
      await this.tellAllowed(server, sid, id);
      if (signal.aborted) return true;
      const send = (reviewer: string | undefined) => server.request<{ turn?: { id?: string } }>('turn/start', {
        threadId: id,
        // A conversation that was not loaded for this message is told what it is to be answered with.
        ...(held && launch.model ? { model: launch.model } : {}),
        ...(held && launch.effort ? { effort: launch.effort } : {}),
        ...(reviewer ? { approvalsReviewer: reviewer } : {}),
        input: [...(launch.text || !launch.images.length ? [{ type: 'text', text: launch.text, text_elements: [] }] : []), ...launch.images.map((p) => ({ type: 'localImage', path: p }))],
      });
      try {
        const start = await send(launch.reviewer).catch((err: unknown) => {
          // An organisation can forbid Codex's reviewer: then the user is asked, in Auto mode too.
          if (!(err instanceof CodexRpcError) || !launch.reviewer || launch.reviewer === 'user' || !/review/i.test(err.message)) throw err;
          this.ctx.log.info(`[codex] ${launch.reviewer} is not possible here, the user is asked instead: ${err.message}`);
          return send('user');
        });
        translator.turnId = start.turn?.id ?? translator.turnId;
      } catch (err) {
        if (err instanceof CodexRpcError) {
          this.ctx.log.warn(`[codex] the app-server refused the message, running \`codex exec\` instead: ${err.message}`);
          return false;
        }
        throw new Error(`Codex ended while it was given your message, so the message was not sent again by itself. Send it again if nothing happened.${stderrOf(err)}`, { cause: err });
      }
      session.meta.codexThreadId = id;
      // Ask or Auto was switched while the conversation was being loaded.
      if ((await this.reviewer()) !== launch.reviewer) void this.approvalsChanged();

      if ((await Promise.race([end, aborted])) === 'aborted') {
        if (translator.turnId) void server.request('turn/interrupt', { threadId: id, turnId: translator.turnId }).catch(() => undefined);
        await end;
        // Codex leaves the commands of a stopped reply running.
        const open = translator.openCommands();
        const terminals = server.usable ? await CodexTerminals.list(server, id) : [];
        await Promise.all(
          terminals.map((t) => {
            const c = open.get(t.itemId);
            return c && endsWithStop(c.command ?? t.command, c.startedAt, c.goneOn, Date.now()) ? CodexTerminals.terminate(server, id!, t.processId) : undefined;
          }),
        );
      }
      const finished = translator.finished;
      translator.finish();
      if (translator.totals) {
        session.meta.codexUsageTotal = translator.totals;
        session.meta.usagePerTurn = true;
      }
      if (signal.aborted) return true;
      // Codex has just talked to OpenAI and knows the account's plan now: check the model list again.
      this.modelList.refresh(this.account.mode(), 20_000);
      if (!finished) throw new Error(`${gone?.message ?? 'Codex exited before finishing.'}${stderrOf(gone)}`);
      if (translator.error) throw new Error(translator.error);
      return true;
    } finally {
      signal.removeEventListener('abort', onAbort);
      clearTimeout(late);
      unlisten();
      ungone();
      this.active.delete(sid);
      const kept = !!id && !!translator && (await this.terminals.keep(sid, server, id, translator.openCommands()));
      if (kept && translator?.startedAgents) for (const a of translator.workingAgents()) void server.request('turn/interrupt', { ...a }).catch(() => undefined);
      else if (translator?.startedAgents) {
        // `codex exec` takes its agents with it when it ends. Here the process does, once no other
        // chat is using it; until then the ones still at work are stopped one by one.
        for (const a of translator.workingAgents()) void server.request('turn/interrupt', { ...a }).catch(() => undefined);
        server.retire();
      }
      if (id && !kept) await server.closeThread(id);
      server.release();
      if (!server.usable && !server.busy) await server.end();
    }
  }

  /**
   * Load a conversation into the process, or start a new one. Returns the thread's id. Model and
   * effort go with it, and mean the same as for `codex exec resume`: with neither, the
   * conversation keeps what it had.
   */
  private async openThread(server: CodexServer, threadId: string | undefined, launch: TurnLaunch, cwd: string | undefined, forkOf?: string): Promise<string> {
    const common = { cwd: cwd ?? this.ctx.storageDir, ...(launch.model ? { model: launch.model } : {}), ...(launch.effort ? { config: { model_reasoning_effort: launch.effort } } : {}) };
    const { thread } = threadId
      ? await server.request<{ thread?: { id?: string; path?: string | null } }>('thread/resume', { threadId, excludeTurns: true, ...common }, OPEN_MS)
      : forkOf
        ? await server.request<{ thread?: { id?: string; path?: string | null } }>('thread/fork', { threadId: forkOf, excludeTurns: true, ...common }, OPEN_MS)
        : await server.request<{ thread?: { id?: string; path?: string | null } }>('thread/start', { threadSource: 'user', ...common }, OPEN_MS);
    if (!thread?.id) throw new CodexRpcError('Codex did not say which conversation it opened.', undefined);
    if (thread.path) this.files.note(thread.id, thread.path);
    return thread.id;
  }

  /* ------------------------------------------------ what Codex asks, and its own reviewer */

  /** What the user chose "Always" for, by session. Codex forgets it when the conversation is closed after a reply. */
  private readonly always = new Map<string, Set<string>>();
  /** Refusals of the reviewer that the user lifted once: Codex is told with the next message. */
  private readonly lifted = new Map<string, Record<string, unknown>[]>();

  private async reviewer(): Promise<string | undefined> {
    const mode = approvalMode(this.ctx.config<string>('approvals', 'ask'));
    return reviewerFor(mode, mode === 'auto' ? await this.ownSetting('approvals_reviewer') : undefined, this.version);
  }

  /** A sub-agent of Codex has a conversation of its own: it belongs to the reply that started it. */
  override async sessionOf(threadId: string): Promise<string | undefined> {
    return [...this.active].find(([, a]) => a.translator.has(threadId))?.[0] ?? super.sessionOf(threadId);
  }

  /** A request of Codex, asked in the chat of the reply it belongs to. */
  private async asks(method: string, params: Params, gone: AbortSignal): Promise<unknown> {
    const [sid, at] = [...this.active].find(([, a]) => a.translator.has(params.threadId)) ?? [];
    const turn = sid === undefined ? undefined : this.writing.get(sid);
    if (sid === undefined || !at || !turn) return undefined;
    const ask = codexAsk(method, params, at.translator.changesOf(params.itemId), (await this.ownSetting('approval_policy')) === 'untrusted');
    if (!ask) return undefined;
    const always = this.always.get(sid) ?? new Set<string>();
    this.always.set(sid, always);
    const dangerous = !!this.ctx.safety?.requestDanger(ask.request);
    if (ask.key && always.has(ask.key) && !dangerous) return ask.answer('once');
    const reply = await this.askPermission(sid, ask.request, AbortSignal.any([turn.signal, gone]));
    if (reply === 'always' && ask.key && !dangerous) always.add(ask.key);
    return ask.answer(reply === 'always' && dangerous ? 'once' : reply);
  }

  /** The reviewer let a step out of the sandbox, or refused it: kept with the reply, which says so under it. */
  private reviewed(turn: Turn, p: Params): void {
    const review = codexReview(p);
    if (!review) return;
    const message = turn.assistant.message;
    message.reviews = [...(message.reviews ?? []).filter((r) => r.id !== review.id), review];
    if (!review.allowed) {
      const refusals = { ...(turn.session.meta.codexRefusals as Record<string, unknown> | undefined), [review.id]: deniedEvent(p) };
      turn.session.meta.codexRefusals = Object.fromEntries(Object.entries(refusals).slice(-MAX_REFUSALS));
    }
    this.emit({ type: 'message.updated', message: structuredClone(message) });
  }

  async allowRefused(sessionId: string, reviewId: string): Promise<string | undefined> {
    const session = await this.load(sessionId);
    const message = session?.messages.find((m) => m.reviews?.some((r) => r.id === reviewId));
    const review = message?.reviews?.find((r) => r.id === reviewId);
    if (!session || !message || !review || review.allowed || review.allowedOnce) return undefined;
    message.reviews = message.reviews!.map((r) => (r === review ? { ...r, allowedOnce: true } : r));
    const event = (session.meta.codexRefusals as Record<string, Record<string, unknown>> | undefined)?.[reviewId];
    if (event) this.lifted.set(sessionId, [...(this.lifted.get(sessionId) ?? []), event]);
    this.emit({ type: 'message.updated', message: structuredClone(message) });
    await this.store.persist(sessionId).catch(() => undefined);
    return review.command ? `You may run this now, outside the sandbox. I allowed it once:\n\n${fenced(review.text)}` : `You may ${review.text} now. I allowed it once.`;
  }

  /** Codex's own word for "the user allows this": the reviewer sees it when the agent tries again. Without it, the message says it all the same. */
  private async tellAllowed(server: CodexServer, sid: string, threadId: string): Promise<void> {
    const events = this.lifted.get(sid) ?? [];
    this.lifted.delete(sid);
    for (const event of events) await server.request('thread/approveGuardianDeniedAction', { threadId, event }, 10_000).catch((err) => this.ctx.log.info(`[codex] could not lift a refusal: ${err instanceof Error ? err.message : String(err)}`));
  }

  /** Ask or Auto was switched while replies run: the change holds for their next step. */
  async approvalsChanged(): Promise<void> {
    if (!hasReviewer(this.version)) return;
    const approvalsReviewer = await this.reviewer();
    await Promise.all(
      [...this.active].map(async ([sid, at]) => {
        if (!at.translator.turnId || at.translator.finished) return;
        try {
          await at.server.request('turn/settings/update', { threadId: at.threadId, turnId: at.translator.turnId, approvalsReviewer }, 10_000);
        } catch (err) {
          this.ctx.log.warn(`[codex] the running reply keeps its reviewer: ${err instanceof Error ? err.message : String(err)}`);
          if (approvalsReviewer === 'user' && this.active.get(sid) === at) this.writing.get(sid)?.assistant.notice('warn', 'Codex could not be told that you want to be asked. Its own reviewer decides until this reply ends.');
        }
      }),
    );
  }

  /* ------------------------------------------------------- one `codex exec` per message */

  private async runExec(turn: Turn, launch: TurnLaunch): Promise<void> {
    const { session, assistant, signal } = turn;
    const threadId = session.meta.codexThreadId as string | undefined;
    const args = threadId ? ['exec', 'resume', threadId] : ['exec'];
    args.push('--json', '--skip-git-repo-check', ...launch.config);
    // `codex exec` asks nobody, and the chat does not hear what its reviewer lets through: only one the user named decides, in Auto mode.
    if (launch.reviewer && launch.reviewer !== 'user' && (await this.ownSetting('approvals_reviewer')) === launch.reviewer) args.push('-c', `approvals_reviewer=${launch.reviewer}`);
    if (launch.model) args.push('-m', launch.model);
    if (launch.effort) args.push('-c', `model_reasoning_effort=${launch.effort}`);
    for (const f of launch.images) args.push('-i', f);
    args.push('-'); // prompt comes from stdin, which avoids shell quoting on every platform

    // Codex reports a resumed thread's tokens from its first turn on; what the thread had
    // reached is kept with the session, so each reply is given only its own.
    const translator = new CodexStreamTranslator(assistant, threadId ? this.usageSoFar(session) : undefined, this.unknownStep);
    const { code, stderr } = await runJsonl({
      file: this.exe!,
      args,
      cwd: this.cwdOf(session) ?? this.ctx.storageDir,
      env: launch.env,
      stdin: launch.text,
      signal,
      onEvent: (ev) => {
        translator.handle(ev);
        if (translator.threadId) session.meta.codexThreadId = translator.threadId;
      },
      onText: (line) => this.ctx.log.debug(`[codex] ${line}`),
    });
    if (signal.aborted) return;
    if (translator.threadId) session.meta.codexThreadId = translator.threadId;
    if (translator.totals) {
      session.meta.codexUsageTotal = translator.totals;
      session.meta.usagePerTurn = true;
    }
    // Codex has just talked to OpenAI and knows the account's plan now: check the model list again.
    this.modelList.refresh(this.account.mode(), 20_000);
    if (!translator.finished && HELD.test(stderr)) throw this.heldBy(session.info.id, 'thread already has an active writer');
    if (translator.error) throw new Error(translator.error);
    if (!translator.finished) {
      throw new Error(`Codex exited (code ${code ?? '?'}) before finishing.${stderr.trim() ? ' ' + stderr.trim().slice(-500) : ''}${LOGIN_HINT.test(stderr) ? ` ${LOGIN_TEXT}` : ''}`);
    }
  }
}

/** What Codex says when another Codex has the conversation open for writing (seen with codex-cli 0.180). */
const HELD = /already has an active writer/i;
/** Codex refused its sign-in. Not a config error that happens to name an `auth…` key, nor a port such as 4010. */
export const LOGIN_HINT = /^(?![^]*Error loading config)[^]*(not logged in|log ?in (again|required)|codex login|unauthori[sz]ed|authenticat|\b401\b)/i;
const LOGIN_TEXT = 'Use /login to sign in with your ChatGPT account.';

/** A command as a block of code, whatever backticks it holds. */
function fenced(command: string): string {
  const longest = Math.max(2, ...(command.match(/`+/g) ?? []).map((t) => t.length));
  const fence = '`'.repeat(longest + 1);
  return `${fence}sh\n${command}\n${fence}`;
}

/** What the process wrote to stderr before it ended, for an error message. */
function stderrOf(err: unknown): string {
  const stderr = err instanceof CodexGoneError ? err.stderr.trim() : '';
  return `${stderr ? ` ${stderr.slice(-500)}` : ''}${LOGIN_HINT.test(stderr) ? ` ${LOGIN_TEXT}` : ''}`;
}

const SMALL_REQUEST_INSTRUCTIONS = 'You answer one small request from a chat app. Reply with the answer only: no preamble, no tools.\n';

/**
 * Options that leave Codex's own instructions and tools out of a request that needs neither. With
 * them a session's name costs about 3 KB of prompt instead of about 40 KB (codex-cli 0.179).
 */
export function smallRequestArgs(instructionsFile: string): string[] {
  const off = ['shell_tool', 'unified_exec', 'multi_agent', 'apps', 'plugins', 'image_generation', 'goals', 'tool_suggest', 'view_image'];
  const config = [
    `model_instructions_file=${JSON.stringify(instructionsFile)}`,
    ...off.map((f) => `features.${f}=false`),
    'include_permissions_instructions=false',
    'include_environment_context=false',
    'include_apps_instructions=false',
    'skills.include_instructions=false',
    'project_doc_max_bytes=0',
    'web_search=disabled',
  ];
  return config.flatMap((c) => ['-c', c]);
}

const PLAN_NOTE = 'With a ChatGPT plan Codex is not billed per token: this is what the same tokens cost through the API.';
function priced<T extends object>(info: T): T | (T & { pricingNote: string }) {
  return 'pricing' in info ? { ...info, pricingNote: PLAN_NOTE } : info;
}

/**
 * A TOML string for a `-c` override. On Windows npm's `codex.cmd` hands its arguments through cmd,
 * which reads `<session-flags>` (Codex's name for these hooks) as a file to open, and Codex then does
 * not start at all. So what cmd takes for itself is written as `\uXXXX`, which TOML reads back.
 */
export function tomlArg(value: string): string {
  return JSON.stringify(value).replace(/[<>&|^%!]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

/** OpenHub's program before and after every tool call, as `-c` overrides. */
export function hookArgs(command: string): string[] {
  return ['PreToolUse', 'PostToolUse'].flatMap((event) => ['-c', `hooks.${event}=[{matcher=".*",hooks=[{type="command",command=${tomlArg(command)},timeout=86400}]}]`]);
}

/**
 * Saved secrets: OpenHub's tool server as `-c mcp_servers.openhub_vault.*` overrides, as TOML
 * values (JSON strings are valid TOML strings). Nothing when no secret is saved. Its tools are
 * pre-approved (`default_tools_approval_mode=approve`): `codex exec` cannot ask, and OpenHub asks
 * the user itself (first read of a site, every change).
 */
export function vaultArgs(vault: { command: string; args: string[]; env: Record<string, string> } | undefined): string[] {
  if (!vault) return [];
  const str = (v: string) => JSON.stringify(v);
  const env = Object.entries(vault.env)
    .map(([k, v]) => `${k}=${str(v)}`)
    .join(',');
  return ['-c', `mcp_servers.${VAULT_SERVER}.command=${str(vault.command)}`, '-c', `mcp_servers.${VAULT_SERVER}.args=[${vault.args.map(str).join(',')}]`, '-c', `mcp_servers.${VAULT_SERVER}.env={${env}}`, '-c', `mcp_servers.${VAULT_SERVER}.enabled=true`, '-c', `mcp_servers.${VAULT_SERVER}.default_tools_approval_mode=approve`];
}
