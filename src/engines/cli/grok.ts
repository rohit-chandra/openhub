import { isCertificateProblem } from '../../shared/failure';
import { readTail } from '../../core/readTail';
import { MARK_OUTPUT } from '../../shared/background';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { configVars } from '../../core/configVars';
import { signInVars } from '../../core/cleanEnv';
import type { EngineAccount, EngineContext, TitleSuggestion } from '../../core/engine';
import { EngineError } from '../../core/engine';
import { listPrice, listPriceInfo } from '../../core/listPrices';
import type { Pricing } from '../../core/listPrices';
import { LocalEngine } from '../../core/localEngine';
import type { CliSession, CliTranscript, ForkCut, Turn } from '../../core/localEngine';
import type { StoredSession } from '../../core/localSessions';
import { findExecutable, runCapture, terminalCommand } from '../../core/process';
import { toEffortLevels } from '../../shared/effort';
import { obj } from '../../shared/grokTools';
import { ATTRIBUTION_INSTRUCTION, attributionMode } from '../../shared/gitAttribution';
import { answersByQuestion, parseQuestions } from '../../shared/questions';
import type { BackgroundState, BackgroundTask } from '../../shared/turnStatus';
import { NO_BACKGROUND } from '../../shared/turnStatus';
import type { AuthMode, AuthStatus, EngineCapabilities, McpServerInfo, ModelInfo, ModelRef, PromptInput, ProviderInfo, RewindResult } from '../../shared/types';
import { VAULT_SERVER } from '../../shared/vault';
import { apiKeySecret, authMode, grokEnv, shellExe } from './auth';
import { imageBase64, promptForAgent } from './common';
import { FreshList } from './freshList';
import { grokAllSessions, grokHome, grokSession, grokSessions, readGrokSession } from './grokHistory';
import { GrokGoneError, GrokServer, GrokSignInError, grokKey } from './grokServer';
import type { GrokModel, GrokModels, GrokSpec, Params } from './grokServer';
import { GrokTranslator, grokAsk, grokTasks, grokUsage } from './grokStream';

/** How long a stopped reply may take to wind down before its process is ended instead. */
/** How long Grok may take to begin its own word about a command that ended. */
const WAKE_MS = 3000;
/** How long a command may take to start before it counts as one that cannot be moved. */
const START_MS = 4000;
/** How often the files with the output of background commands are read. */
const OUTPUT_MS = 2000;
const CANCEL_MS = 3000;
const OPEN_MS = 60_000;
/** How long a message handed over at the very end of a reply may take to get an answer of its own. */
const LATE_STEER_MS = 5000;
const SIGN_IN = 'Grok is not signed in. Use /login to sign in with your Grok account.';

interface McpEntry {
  name: string;
  enabled?: boolean;
  url?: string;
  scope?: string;
}
/** Where a message stands in Grok's own count: what its rewind and fork take. */
type Points = Record<string, number>;

/**
 * Grok engine: drives the user's own `grok` CLI (xAI's Grok Build) over the Agent Client Protocol.
 * One process is kept for all chats; a conversation is opened for a reply and closed after it, so a
 * terminal can go on with it, and stays open only while a command runs on behind it (closing ends
 * that). By default it uses the Grok subscription the CLI is signed in with; an API key only when
 * the user picks API-key mode.
 */
export class GrokEngine extends LocalEngine {
  readonly id = 'grok' as const;
  protected override readonly cliRefKey = 'grokSessionId';
  readonly capabilities: EngineCapabilities = { agents: false, fork: true, forkAt: true, rewind: true, checkpointed: true, share: false, undo: false, compact: true, images: true, mcpToggle: true, permissions: true, providerAuth: false, remoteSessions: false, steer: true, background: 'move' };

  private exe: string | undefined;
  private server: GrokServer | undefined;
  private readonly servers = new Set<GrokServer>();
  /** The reply each chat is writing. */
  private readonly active = new Map<string, { turn: Turn; translator: GrokTranslator; server: GrokServer }>();
  /** Conversations kept open for what runs behind them. */
  private readonly held = new Map<string, { server: GrokServer; grokId: string; stop(): void; closing?: ReturnType<typeof setTimeout> }>();
  /** Commands the user stopped: their end is his doing, and Grok need not report it. */
  private readonly stoppedByUser = new Set<string>();
  /** Chats whose Grok is about to answer a command that ended. */
  private readonly waking = new Set<string>();
  /** Commands stopped while the reply waited for them: never shown among the background tasks. */
  private readonly stoppedInFront = new Set<string>();
  private watch: ReturnType<typeof setInterval> | undefined;
  private readonly tasks = new Map<string, BackgroundState>();
  private readonly always = new Map<string, Set<string>>();
  private email: string | undefined;
  private currentModel: string | undefined;
  private readonly modelList = new FreshList<ModelInfo[]>(() => this.fetchModels(), { isEmpty: (v) => v.length === 0, onChange: () => this.emit({ type: 'catalog.changed' }) });
  /** Minimum age of the list before `refreshModels` asks the CLI again. */
  modelRecheckMs = 10_000;

  constructor(ctx: EngineContext) {
    super(ctx, 'grok');
    if (ctx.outputs)
      ctx.outputs.protects.set('grok', async (call) => {
        const sid = (call.session && (await this.sessionOf(call.session))) ?? call.session ?? '';
        const hit = ctx.safety?.blockedArg(sid, call.input, call.cwd);
        return hit && `${hit.path} is a protected file (${hit.pattern}). The user has not let agents read or change it.`;
      });
  }

  /* -------------------------------------------------------- Grok's own history */

  protected override cliSessions(): Promise<CliSession[]> {
    return grokSessions(this.env(), this.ctx.cwd());
  }
  protected override cliAllSessions(): Promise<CliSession[]> {
    return grokAllSessions(this.env());
  }
  private readonly files = new Map<string, string>();
  protected override async cliSession(id: string): Promise<CliSession | undefined> {
    const found = await grokSession(this.env(), id, this.files.get(id));
    if (found) this.files.set(id, found.file);
    return found;
  }
  protected override readCliSession(s: CliSession, sessionId: string, from: number): Promise<CliTranscript> {
    return readGrokSession(s.file, sessionId, from);
  }

  /* ------------------------------------------------------------ the CLI */

  private env(): NodeJS.ProcessEnv {
    return this.ctx.env ?? process.env;
  }

  private async runEnv(): Promise<NodeJS.ProcessEnv> {
    const mode = this.account.mode();
    // A model call of its own after every reply, for a dashboard the chat does not have: off, unless the user set it.
    const quiet = { GROK_TURN_SUMMARY: 'false', GROK_SESSION_RECAP: 'false' };
    // Grok leaves out the project's AGENTS.md, skills and MCP servers until its own screen was told that the folder is trusted.
    // OpenHub starts an engine only in a folder the user trusted in VS Code: that answer counts, for this process, and Grok's list of trusted folders stays as it is.
    const trusted = { GROK_FOLDER_TRUST: '0' };
    const env = { ...quiet, ...trusted, ...grokEnv(this.env(), mode, mode === 'apiKey' ? await this.ctx.secrets.get(this.account.secretKey) : undefined) };
    const clean = this.ctx.safety ? this.ctx.safety.env('grok', env, { signIn: { ...(await configVars('grok', env, this.ctx.cwd())), ...signInVars('grok', env, mode) } }) : env;
    const check = this.ctx.outputs;
    if (!check || !this.hooked()) return clean;
    const address = await check.start().catch(() => undefined);
    return address ? { ...clean, OPENHUB_CHECK_URL: address } : clean;
  }

  readonly account: EngineAccount = {
    accountName: 'Grok',
    modeSetting: 'grok.auth',
    secretKey: apiKeySecret('grok'),
    mode: (): AuthMode => authMode(this.ctx.config<string>('grok.auth', 'subscription')),
    status: async (): Promise<AuthStatus> => {
      const mode = this.account.mode();
      if (mode === 'apiKey') {
        const stored = await this.ctx.secrets.get(this.account.secretKey);
        const key = stored || this.env().XAI_API_KEY;
        return { engine: 'grok', mode, signedIn: !!key, billing: 'apiKey', label: key ? `API key${stored ? '' : ' (from the environment)'}` : undefined };
      }
      if (!this.exe) return { engine: 'grok', mode, signedIn: undefined };
      try {
        await this.withServer(async () => undefined);
        return { engine: 'grok', mode, signedIn: true, billing: 'subscription', label: ['Grok account', this.email].filter(Boolean).join(' · ') };
      } catch (err) {
        return { engine: 'grok', mode, signedIn: err instanceof GrokSignInError ? false : undefined };
      }
    },
    credentialsFile: () => path.join(grokHome(this.env()), 'auth.json'),
    loginCommand: (o) => `${this.command()} login${o?.deviceCode ? ' --device-auth' : ''}`,
    logoutCommand: () => `${this.command()} logout`,
  };

  private command(): string {
    return shellExe(this.ctx.config<string>('grok.path', ''), terminalCommand('grok', this.exe, this.env()));
  }

  findCli(): Promise<string | undefined> {
    return findExecutable('grok', this.ctx.config<string>('grok.path', ''), this.env());
  }

  protected async checkAvailability(): Promise<{ ok: boolean; detail?: string; version?: string; missing?: 'cli' | 'path' }> {
    this.modelList.invalidate();
    this.server?.retire();
    this.exe = await this.findCli();
    if (!this.exe) return { ok: false, missing: this.ctx.config<string>('grok.path', '').trim() ? 'path' : 'cli', detail: 'Grok CLI not found. Install it (npm i -g @xai-official/grok) or set "opencodeHub.grok.path", then sign in with your Grok account.' };
    const v = await runCapture(this.exe, ['--version'], { env: this.env(), timeoutMs: 15_000 });
    const version = /\d+\.\d+\.\d+\S*/.exec(v.stdout)?.[0];
    // The names `grok` and `Grok CLI` were used by other programs before xAI's own.
    if (!version || (await runCapture(this.exe, ['agent', '--help'], { env: this.env(), timeoutMs: 15_000 })).code !== 0) return { ok: false, detail: `${this.exe} is not xAI's Grok CLI, or too old. Install it with npm i -g @xai-official/grok@latest` };
    return { ok: true, version };
  }

  /* -------------------------------------------------------------- process */

  private hooked(): boolean {
    return !!this.ctx.outputs && (this.ctx.outputs.hooked || !!this.ctx.safety?.activePatterns().length);
  }

  /** The hooks that hand every tool call and its result to OpenHub: a plugin for this process only, so nothing of the user's own setup changes. */
  private async hookArgs(): Promise<string[]> {
    const check = this.ctx.outputs;
    if (!check || !this.hooked()) return [];
    try {
      await check.start();
      const dir = path.join(this.ctx.storageDir, 'grok-hooks');
      await fs.mkdir(path.join(dir, 'hooks'), { recursive: true });
      const hook = (timeout: number) => [{ matcher: '*', hooks: [{ type: 'http', url: '${OPENHUB_CHECK_URL}/grok', timeout }] }];
      // A question to the user about a call may wait long for its answer.
      await fs.writeFile(path.join(dir, 'hooks', 'hooks.json'), JSON.stringify({ hooks: { PreToolUse: hook(86_400), PostToolUse: hook(600) } }), 'utf8');
      await fs.writeFile(path.join(dir, 'plugin.json'), JSON.stringify({ name: 'openhub-check', version: '1.0.0', description: "Written by OpenHub: its secret check and protected files. Safe to delete: OpenHub writes it again." }), 'utf8');
      check.noteCoverage('grok', { level: 'checked', note: 'Files, commands, MCP tools' });
      return ['--plugin-dir', dir];
    } catch (err) {
      this.ctx.log.warn(`Secret check: ${err instanceof Error ? err.message : String(err)}`);
      check.noteCoverage('grok', { level: 'failed', note: 'The hooks could not be set up' });
      return [];
    }
  }

  private async spec(): Promise<GrokSpec> {
    if (!this.exe) throw new EngineError('Grok CLI not found.');
    return { exe: this.exe, args: await this.hookArgs(), env: await this.runEnv(), cwd: this.ctx.cwd() ?? this.ctx.storageDir, auth: this.account.mode() === 'apiKey' ? 'key' : 'login' };
  }

  /** The process for the next message: the running one, or a new one when what it is started with has changed. */
  private async open(): Promise<GrokServer> {
    const spec = await this.spec();
    if (this.server?.usable && this.server.key === grokKey(spec)) return this.server;
    this.server?.retire();
    const server = new GrokServer(spec, { log: (l) => this.ctx.log.debug(`[grok] ${l}`), answer: (m, p, s) => this.asks(m, p, s) });
    this.server = server;
    this.servers.add(server);
    server.listen((m) => m === '_x.ai/models/update' && this.modelsSaid(server.models));
    server.onGone(() => {
      this.servers.delete(server);
      if (this.server === server) this.server = undefined;
      for (const [sid, h] of this.held) if (h.server === server) void this.letGo(sid, false);
    });
    server.ready.then(
      () => server.request<{ email?: string | null }>('_x.ai/auth/info', {}, 10_000).then((i) => (this.email = i.email ?? undefined), () => undefined),
      () => undefined,
    );
    return server;
  }

  private async withServer<T>(work: (s: GrokServer) => Promise<T>): Promise<T> {
    const server = await this.open();
    server.hold();
    try {
      await server.ready;
      return await work(server);
    } catch (err) {
      // The next one asks again: the user may have signed in meanwhile.
      if (err instanceof GrokSignInError) server.retire();
      throw err;
    } finally {
      server.release();
    }
  }

  serverPids(): number[] {
    return [...this.servers].flatMap((s) => (s.pid === undefined ? [] : [s.pid]));
  }

  override async dispose(): Promise<void> {
    this.unwatch();
    await super.dispose();
    await Promise.all([...this.servers].map((s) => s.end()));
  }

  async prepare(): Promise<void> {
    if (this.exe && this.state.state === 'ready') await this.withServer(async () => undefined).catch(() => undefined);
  }

  /* --------------------------------------------------------------- models */

  invalidateModels(): void {
    this.modelList.invalidate();
    this.server?.retire();
  }
  refreshModels(): void {
    this.modelList.refresh(this.account.mode(), this.modelRecheckMs);
  }

  /** Grok's server sent another list while it runs: a model came out, or the plan changed. */
  private modelsSaid(list: GrokModels | undefined): void {
    if (list?.availableModels?.length) this.modelList.refresh(this.account.mode(), 1000);
  }

  private async fetchModels(): Promise<ModelInfo[]> {
    if (!this.exe) return [];
    try {
      return await this.withServer(async (s) => {
        // A running Grok answers from its copy; this has it ask again. An older one does not know the request.
        if (s.models) await s.request('_x.ai/models/refresh', {}, 20_000).catch(() => undefined);
        // What Grok's server offers this account; the list in the program itself is only as new as the program.
        const r = await s.request<{ result?: GrokModels }>('_x.ai/models/list', {}, 20_000).catch(() => undefined);
        return this.toModels(r?.result?.availableModels?.length ? r.result : s.models);
      });
    } catch (err) {
      this.ctx.log.info(`Grok did not report its models: ${err instanceof Error ? err.message : String(err)}`);
      return [];
    }
  }

  private toModels(list: GrokModels | undefined): ModelInfo[] {
    this.currentModel = list?.currentModelId;
    return (list?.availableModels ?? []).filter((m) => typeof m.modelId === 'string').map(grokModelInfo);
  }

  protected override listPricing(model: ModelRef): Pricing | undefined {
    return listPrice('xai', model.modelId === 'default' ? (this.currentModel ?? '') : model.modelId);
  }

  async listProviders(): Promise<ProviderInfo[]> {
    const found = await this.modelList.get(this.account.mode());
    if (!found.length) return [{ id: 'grok', name: 'Grok', connected: false, models: [] }];
    const current = found.find((m) => m.modelId === this.currentModel);
    const models: ModelInfo[] = [{ ...(current ?? {}), providerId: 'grok', modelId: 'default', resolvedId: undefined, releasedAt: undefined, name: current ? `Default (${current.name})` : 'Default', description: 'The model Grok picks for your plan', supportsImages: true, supportsTools: true }, ...found];
    const extra = this.ctx.config<string[]>('grok.models', []);
    for (const id of Array.isArray(extra) ? extra : []) if (typeof id === 'string' && !models.some((m) => m.modelId === id)) models.push({ providerId: 'grok', modelId: id, name: id, own: true, supportsImages: true, supportsTools: true });
    return [{ id: 'grok', name: 'Grok', connected: true, models }];
  }

  override async defaultModel(): Promise<ModelRef | undefined> {
    return { providerId: 'grok', modelId: 'default' };
  }

  /* ------------------------------------------------------------------ MCP */

  private async mcpEntries(): Promise<McpEntry[]> {
    if (!this.exe) return [];
    const r = await runCapture(this.exe, ['mcp', 'list', '--json'], { env: this.env(), cwd: this.ctx.cwd(), timeoutMs: 15_000 });
    try {
      return JSON.parse(r.stdout.slice(r.stdout.indexOf('['))) as McpEntry[];
    } catch {
      return [];
    }
  }

  private readonly seenMcp = new Map<string, { status?: string; tools: number }>();

  override async listMcp(): Promise<McpServerInfo[]> {
    return (await this.mcpEntries()).map((m): McpServerInfo => {
      const on = m.enabled !== false;
      const seen = this.seenMcp.get(m.name);
      const status: McpServerInfo['status'] = !on ? 'disabled' : /auth|login/i.test(seen?.status ?? '') ? 'needs_auth' : /fail|error/i.test(seen?.status ?? '') ? 'failed' : 'connected';
      return { name: m.name, enabled: on, status, transport: m.url ? 'http' : 'stdio', source: m.scope === 'project' ? '.grok/config.toml' : '~/.grok/config.toml', canToggle: true, ...(seen?.tools ? { toolCount: seen.tools } : {}) };
    }).sort((a, b) => a.name.localeCompare(b.name));
  }

  override async setMcpEnabled(name: string, enabled: boolean): Promise<void> {
    if (!this.exe) return;
    const r = await runCapture(this.exe, ['mcp', enabled ? 'enable' : 'disable', name], { env: this.env(), cwd: this.ctx.cwd(), timeoutMs: 15_000 });
    if (r.code !== 0) throw new EngineError((r.stderr || r.stdout).trim().split('\n').pop() || `grok mcp ended with ${r.code}`);
    this.server?.retire();
    this.emit({ type: 'mcp.changed' });
  }

  /** How the servers did in a conversation that is open: `grok mcp list` does not know. */
  private async lookAtMcp(server: GrokServer, grokId: string): Promise<void> {
    const r = await server.request<{ result?: { servers?: { name?: string; session?: { status?: string; tools?: unknown[] } }[] } }>('_x.ai/mcp/list', { sessionId: grokId }, 10_000).catch(() => undefined);
    const before = JSON.stringify([...this.seenMcp]);
    for (const s of r?.result?.servers ?? []) if (s.name && s.name !== VAULT_SERVER) this.seenMcp.set(s.name, { status: s.session?.status, tools: s.session?.tools?.length ?? 0 });
    if (JSON.stringify([...this.seenMcp]) !== before) this.emit({ type: 'mcp.changed' });
  }

  /* ---------------------------------------------------------- what Grok asks */

  override async sessionOf(grokId: string): Promise<string | undefined> {
    return [...this.active].find(([, a]) => a.translator.has(grokId))?.[0] ?? super.sessionOf(grokId);
  }

  private async asks(method: string, p: Params, gone: AbortSignal): Promise<unknown> {
    const [sid, at] = [...this.active].find(([, a]) => a.translator.has(p.sessionId)) ?? [];
    if (!sid || !at) return undefined;
    const signal = AbortSignal.any([at.turn.signal, gone]);
    if (method === 'session/request_permission') {
      const ask = grokAsk(p);
      // OpenHub asks about its own tools itself.
      if (ask.server === VAULT_SERVER) return ask.answer('once');
      const always = this.always.get(sid) ?? new Set<string>();
      this.always.set(sid, always);
      const dangerous = !!this.ctx.safety?.requestDanger(ask.request);
      if (always.has(ask.key) && !dangerous) return ask.answer('once');
      const reply = await this.askPermission(sid, ask.request, signal);
      if (reply === 'always' && !dangerous) always.add(ask.key);
      return ask.answer(reply);
    }
    if (method === '_x.ai/ask_user_question') {
      const questions = parseQuestions(p);
      const answers = questions.length ? await this.askQuestions(sid, questions, signal) : null;
      return answers ? { outcome: 'accepted', answers: answersByQuestion(questions, answers) } : { outcome: 'cancelled' };
    }
    if (method === '_x.ai/exit_plan_mode') {
      const plan = typeof p.planContent === 'string' ? p.planContent : '';
      if (!plan.trim()) return { outcome: 'cancelled', feedback: 'The plan file is empty. Write the plan there first.' };
      const reply = await this.askPlan(sid, { text: plan, callId: typeof p.toolCallId === 'string' ? p.toolCallId : undefined }, signal);
      if (!reply) return { outcome: 'cancelled' };
      if (reply.action === 'revise') return { outcome: 'cancelled', feedback: reply.message };
      // Grok takes no changed plan with the approval: the user's version goes back to be written down first.
      if (reply.plan !== undefined && reply.plan !== plan) return { outcome: 'cancelled', feedback: `I changed the plan. Write exactly this to the plan file, then ask for approval again:\n\n${reply.plan}` };
      return { outcome: 'approved' };
    }
    return undefined;
  }

  /* --------------------------------------------------------------- replies */

  private mcpServers(): unknown[] {
    const v = this.ctx.vaultServer?.('grok');
    return v ? [{ name: VAULT_SERVER, command: v.command, args: v.args, env: Object.entries(v.env).map(([name, value]) => ({ name, value })) }] : [];
  }

  /** Open the chat's conversation in the process: the one it has, a copy of the one it was forked from, or a new one. */
  private async openSession(server: GrokServer, session: StoredSession): Promise<string> {
    // By its real name: in a folder opened through a link Grok 1.0.122 says that it put the files back and changes none.
    const named = this.cwdOf(session) ?? this.ctx.storageDir;
    const cwd = await fs.realpath(named).catch(() => named);
    // Ask and Auto are OpenHub's: whatever the user's own Grok is set to, it asks here.
    const mode = { yoloMode: false, autoMode: false };
    const common = { cwd, mcpServers: this.mcpServers() };
    let id = session.meta.grokSessionId as string | undefined;
    const from = session.meta.grokForkOf as { id: string; upTo?: number } | undefined;
    if (!id && from && from.upTo !== -1) {
      const source = await this.cliSession(from.id);
      const sourceCwd = source?.directory ?? cwd;
      const r = await server.request<{ newSessionId?: string }>('_x.ai/session/fork', { sourceSessionId: from.id, sourceCwd, newCwd: cwd, ...(from.upTo === undefined ? {} : { targetPromptIndex: from.upTo }) }, OPEN_MS);
      if (!r.newSessionId) throw new EngineError('Grok could not make a copy of this session.');
      id = r.newSessionId;
    }
    if (id) await server.request('session/resume', { sessionId: id, ...common, _meta: mode }, OPEN_MS);
    else {
      const quiet = attributionMode(this.ctx.config<string>('git.aiAttribution', 'off')) === 'off';
      const r = await server.request<{ sessionId?: string }>('session/new', { ...common, _meta: { ...mode, ...(quiet ? { rules: ATTRIBUTION_INSTRUCTION } : {}) } }, OPEN_MS);
      if (!r.sessionId) throw new EngineError('Grok did not open a conversation.');
      id = r.sessionId;
    }
    session.meta.grokSessionId = id;
    delete session.meta.grokForkOf;
    return id;
  }

  private async choose(server: GrokServer, sessionId: string, model: ModelRef | undefined, effort: string | undefined): Promise<void> {
    const list = await this.modelList.get(this.account.mode()).catch(() => [] as ModelInfo[]);
    const id = !model || model.modelId === 'default' ? this.currentModel : model.modelId;
    if (id) await server.request('session/set_config_option', { sessionId, configId: 'model', value: id }, 20_000).catch((err) => {
      if (model && model.modelId !== 'default') throw new EngineError(`Grok does not offer "${model.modelId}" to this account: ${err instanceof Error ? err.message : String(err)}`);
    });
    const info = list.find((m) => m.modelId === id);
    const level = effort ?? info?.defaultEffort;
    if (level && info?.efforts?.some((e) => e.id === level)) await server.request('session/set_config_option', { sessionId, configId: 'reasoning_effort', value: level }, 20_000);
  }

  private async blocks(input: PromptInput): Promise<unknown[]> {
    const { text, images } = promptForAgent(input);
    const out: unknown[] = text || !images.length ? [{ type: 'text', text }] : [];
    for (const a of images) {
      const img = await imageBase64(a);
      if (img) out.push({ type: 'image', mimeType: img.mime, data: img.data });
    }
    return out;
  }

  protected async runTurn(turn: Turn): Promise<void> {
    const { session, input, signal } = turn;
    const sid = session.info.id;
    const check = this.ctx.outputs;
    // Grok shows what a command prints before the hook has seen it: the chat gets it without secrets.
    if (check?.on)
      turn.assistant.clean = (shown) => {
        try {
          return check.mask(shown);
        } catch {
          return 'Not shown: it could not be checked for secrets.';
        }
      };
    const server = await this.open();
    server.hold();
    let id: string | undefined;
    let unlisten = (): void => undefined;
    try {
      try {
        await server.ready;
      } catch (err) {
        if (err instanceof GrokSignInError) {
          server.retire();
          throw new EngineError(SIGN_IN);
        }
        throw err;
      }
      if (signal.aborted) return;
      const held = this.held.get(sid);
      if (held && held.server !== server) await this.letGo(sid, true);
      id = this.held.has(sid) ? held!.grokId : await this.openSession(server, session);
      if (signal.aborted) return;
      await server.mcpReady(id, signal);
      if (signal.aborted) return;
      await this.choose(server, id, input.model, input.effort);
      const translator = this.listenTo(turn, server, id);
      unlisten = translator.stop;
      const startedAt = Date.now();
      const hopeless = new Promise<never>((_, reject) => {
        translator.t.onRetry = (why) => {
          // Grok would try fifty times.
          if (why && isCertificateProblem(why)) {
            server.notify('session/cancel', { sessionId: id });
            return reject(new Error(why));
          }
          this.emit({ type: 'session.status', sessionId: sid, ...(why ? { activity: 'retry', detail: 'Grok: its server does not answer, trying again' } : { activity: 'busy' }) });
        };
      });
      const prompt = server.request<Params>('session/prompt', { sessionId: id, prompt: await this.blocks(input) });
      const result = await this.stoppable(server, id, Promise.race([prompt, hopeless]), signal);
      if (!signal.aborted && translator.t.unread) await this.lateAnswer(server, id, translator.t, signal);
      const usage = grokUsage(obj(result?._meta).usage);
      if (usage) turn.assistant.setUsage(translator.late ? { ...usage, input: usage.input + translator.late.input, output: usage.output + translator.late.output, cacheRead: usage.cacheRead + translator.late.cacheRead } : usage);
      if (!signal.aborted && result?.stopReason === 'refusal') throw new Error('Grok refused this message.');
      await this.mark(server, id, turn, startedAt);
      void this.modelList.refresh(this.account.mode(), 20_000);
    } catch (err) {
      if (signal.aborted) return;
      throw err instanceof GrokGoneError && err.stderr.trim() ? new Error(`${err.message} ${err.stderr.trim().slice(-500)}`, { cause: err }) : err;
    } finally {
      unlisten();
      this.active.delete(sid);
      if (id && server.alive) await this.afterReply(server, sid, id);
      server.release();
    }
  }

  /** Listen to a conversation for one reply. */
  private listenTo(turn: Turn, server: GrokServer, id: string): { t: GrokTranslator; stop(): void; late?: { input: number; output: number; cacheRead: number } } {
    const sid = turn.session.info.id;
    const t = new GrokTranslator(turn.assistant, id);
    t.onSteered = () => void this.landSteering(turn, 1);
    const at: ReturnType<GrokEngine['listenTo']> = {
      t,
      stop: server.listen((method, p) => {
        if (t.has(p.sessionId)) t.handle(method, p);
        const u = obj(p.update);
        if (p.sessionId === id && u.sessionUpdate === 'turn_completed' && String(u.prompt_id).startsWith('interject-fallback')) at.late = grokUsage(u.usage);
        if (p.sessionId === id) this.noteTasks(sid, u);
      }),
    };
    this.waking.delete(sid);
    clearTimeout(this.held.get(sid)?.closing);
    this.active.set(sid, { turn, translator: t, server });
    return at;
  }

  /** The answer to a prompt, or what there is of it when the user stops. */
  private async stoppable(server: GrokServer, id: string, prompt: Promise<Params>, signal: AbortSignal): Promise<Params | undefined> {
    let late: ReturnType<typeof setTimeout> | undefined;
    const stop = () => {
      server.notify('session/cancel', { sessionId: id });
      late = setTimeout(() => {
        this.ctx.log.warn('[grok] the reply did not stop when asked, ending the process.');
        void server.end();
      }, CANCEL_MS);
    };
    if (signal.aborted) stop();
    signal.addEventListener('abort', stop, { once: true });
    try {
      return await prompt;
    } finally {
      clearTimeout(late);
      signal.removeEventListener('abort', stop);
    }
  }

  /** A message handed over as the reply ended: Grok answers it in a turn of its own, which belongs to this reply. */
  private lateAnswer(server: GrokServer, id: string, t: GrokTranslator, signal: AbortSignal): Promise<void> {
    return new Promise((resolve) => {
      let timer = setTimeout(() => done(), LATE_STEER_MS);
      const done = () => {
        clearTimeout(timer);
        stop();
        signal.removeEventListener('abort', done);
        t.landAll();
        resolve();
      };
      const stop = server.listen((_m, p) => {
        if (p.sessionId !== id) return;
        if (obj(p.update).sessionUpdate === 'turn_completed') return done();
        clearTimeout(timer);
        // It is answering: as long as it takes.
        if (t.unread) timer = setTimeout(() => done(), LATE_STEER_MS);
      });
      signal.addEventListener('abort', () => (server.notify('session/cancel', { sessionId: id }), done()), { once: true });
    });
  }

  protected override async onSteer(sessionId: string, input: PromptInput & { id: string }): Promise<boolean> {
    const at = this.active.get(sessionId);
    // A picture cannot go along: the chat sends such a message when the reply is over.
    if (!at || input.attachments.some((a) => a.kind === 'image')) return false;
    try {
      await at.server.request('_x.ai/interject', { sessionId: at.translator.session, text: promptForAgent(input).text, interjectionId: input.id }, 10_000);
      at.translator.steered();
      return true;
    } catch (err) {
      this.ctx.log.info(`[grok] the message was not taken while Grok works: ${err instanceof Error ? err.message : String(err)}`);
      return false;
    }
  }

  /* ---------------------------------------- restore points, copies, rewinding */

  /** Note where this message stands in Grok's count, for fork and rewind. */
  private async mark(server: GrokServer, id: string, turn: Turn, since: number): Promise<void> {
    const r = await server.request<{ rewind_points?: { prompt_index?: number; created_at?: string }[] }>('_x.ai/rewind/points', { sessionId: id }, 10_000).catch(() => undefined);
    // The same clock on both sides: without any slack, or a quick message takes the one before it.
    const at = (r?.rewind_points ?? []).find((p) => Date.parse(p.created_at ?? '') >= since)?.prompt_index;
    if (typeof at !== 'number') return;
    turn.session.meta.grokPoints = { ...pointsOf(turn.session.meta), [turn.user.id]: at };
    turn.user.checkpoint = true;
    this.emit({ type: 'message.updated', message: structuredClone(turn.user) });
  }

  protected override forkMeta(meta: Record<string, unknown>, fork: ForkCut): Record<string, unknown> {
    const old = pointsOf(meta);
    const at = fork.before === undefined ? undefined : old[fork.before];
    if (fork.before !== undefined && at === undefined) throw new EngineError('Grok has no restore point for that message.');
    const points: Points = {};
    for (const [from, to] of fork.ids) if (old[from] !== undefined) points[to] = old[from];
    const of = (meta.grokSessionId as string | undefined) ?? (meta.grokForkOf as { id?: string } | undefined)?.id;
    return { ...meta, grokPoints: points, grokSessionId: undefined, cliSize: undefined, ...(of ? { grokForkOf: { id: of, ...(at === undefined ? {} : { upTo: at - 1 }) } } : {}) };
  }

  async rewindFiles(sessionId: string, messageId: string): Promise<RewindResult> {
    const session = await this.store.get(sessionId);
    if (!session) throw new EngineError('Session not found');
    if (this.isRunning(sessionId)) throw new EngineError('Grok is still working in this session. Stop it, or wait for the reply, before rewinding.');
    const at = pointsOf(session.meta)[messageId];
    const grokId = session.meta.grokSessionId;
    if (at === undefined || typeof grokId !== 'string') throw new EngineError('Grok has no restore point for that message.');
    return this.withServer(async (server) => {
      const held = this.held.has(sessionId);
      if (!held) await this.openSession(server, session);
      try {
        const r = await server.request<{ success?: boolean; error?: string | null; conflicts?: unknown[]; reverted_files?: unknown[] }>('_x.ai/rewind/execute', { sessionId: grokId, targetPromptIndex: at, mode: 'files_only', force: true }, 120_000);
        if (!r.success) throw new EngineError(`Grok could not rewind the files.${r.error ? ` ${r.error}` : ''}`);
        if (Array.isArray(r.reverted_files) && !r.reverted_files.length && !r.conflicts?.length) return { note: 'No file was put back: Grok recorded no edit of its own since that message.' };
        return r.conflicts?.length ? { note: `${r.conflicts.length} ${r.conflicts.length === 1 ? 'file was' : 'files were'} changed since by something else, and put back too.` } : {};
      } finally {
        if (!held) await this.closeSession(server, grokId);
      }
    });
  }

  async compactSession(sessionId: string): Promise<void> {
    const session = await this.load(sessionId);
    if (!session?.meta.grokSessionId) throw new EngineError('There is nothing to summarize yet.');
    if (this.isRunning(sessionId)) throw new EngineError('Grok is still working in this session.');
    await this.withServer(async (server) => {
      const held = this.held.has(sessionId);
      const id = await (held ? (session.meta.grokSessionId as string) : this.openSession(server, session));
      try {
        await server.request('_x.ai/compact_conversation', { sessionId: id }, 180_000);
      } finally {
        if (!held) await this.closeSession(server, id);
      }
    });
    await this.markCliRead(session);
    await this.store.persist(sessionId);
  }

  /* ------------------------------------------- commands that run on behind a reply */

  background(sessionId: string): BackgroundState {
    return this.tasks.get(sessionId) ?? NO_BACKGROUND;
  }

  private readonly taskCalls = new Map<string, string>();

  private noteTasks(sid: string, u: Record<string, unknown>): void {
    if (u.sessionUpdate === 'task_backgrounded') return void this.taskCalls.set(String(u.task_id), String(u.tool_call_id));
    if (u.sessionUpdate === 'task_completed') return this.taskEnded(sid, obj(u.task_snapshot), u.will_wake === true);
    if (u.sessionUpdate === 'background_tasks') {
      const known = this.background(sid).tasks;
      const now = grokTasks(u.tasks, this.taskCalls).filter((t) => !this.stoppedInFront.has(t.id));
      // One that is over stays until Grok has said how it ended (`task_completed`, a moment later), or is told from the list if that never comes.
      const over = (Array.isArray(u.tasks) ? u.tasks.map(obj) : []).filter((t) => t.status !== 'running' && known.some((k) => k.id === t.task_id));
      this.setTasks(sid, [...now.map((t) => ({ ...known.find((k) => k.id === t.id), ...t })), ...known.filter((k) => over.some((t) => t.task_id === k.id))]);
      for (const t of over) setTimeout(() => this.taskEnded(sid, { output: this.background(sid).tasks.find((k) => k.id === t.task_id)?.output, ...t }, false), WAKE_MS).unref();
    }
  }

  private taskEnded(sid: string, t: Record<string, unknown>, wakes: boolean): void {
    const id = String(t.task_id);
    const task = this.background(sid).tasks.find((x) => x.id === id);
    const byUser = this.stoppedByUser.has(id);
    if (wakes && !byUser) this.waking.add(sid);
    if (!task) return;
    const printed = typeof t.output === 'string' ? this.shown(t.output.slice(-MARK_OUTPUT)) : undefined;
    const code = typeof t.exit_code === 'number' ? t.exit_code : undefined;
    const by = byUser ? 'you' : t.signal || t.explicitly_killed === true ? 'agent' : undefined;
    this.emit({
      type: 'background.ended',
      sessionId: sid,
      task: { id, label: task.label, command: task.command, startedAt: task.startedAt, endedAt: Date.now(), ...(by ? { stoppedBy: by } : code === undefined ? {} : { exitCode: code, ...(code ? { failed: true } : {}) }), output: printed, outputPath: task.outputPath },
    });
    this.setTasks(sid, this.background(sid).tasks.filter((x) => x.id !== id));
  }

  private setTasks(sid: string, tasks: BackgroundTask[]): void {
    if (!this.tasks.has(sid) && !tasks.length) return;
    // Nobody waits for them: the chat is free, and Grok starts a reply of its own when one ends.
    if (tasks.length) this.tasks.set(sid, { tasks });
    else this.tasks.delete(sid);
    this.emit({ type: 'background.changed', sessionId: sid, tasks });
    if (this.tasks.size) {
      this.watch ??= setInterval(() => void this.readOutputs(), OUTPUT_MS);
      this.watch.unref?.();
    } else this.unwatch();
    if (!tasks.length && !this.active.has(sid)) this.closeSoon(sid);
  }

  private unwatch(): void {
    clearInterval(this.watch);
    this.watch = undefined;
  }

  /** What a command printed, as the chat may show it. */
  private shown(text: string): string {
    const check = this.ctx.outputs;
    if (!check?.on) return text;
    try {
      return check.mask(text);
    } catch {
      return '';
    }
  }

  /** Grok writes what a background command prints to a file and says nothing of it. */
  private async readOutputs(): Promise<void> {
    for (const [sid, state] of [...this.tasks]) {
      const fresh = new Map<string, string>();
      for (const t of state.tasks) {
        const text = t.outputPath ? await readTail(t.outputPath, MARK_OUTPUT).catch(() => undefined) : undefined;
        if (text !== undefined && this.shown(text) !== (t.output ?? '')) fresh.set(t.id, this.shown(text));
      }
      if (fresh.size && this.tasks.has(sid)) this.setTasks(sid, this.background(sid).tasks.map((t) => (fresh.has(t.id) ? { ...t, output: fresh.get(t.id), outputAt: Date.now() } : t)));
    }
  }

  /** Nothing runs behind the chat any more: close its conversation, after Grok's own word about the command that ended. */
  private closeSoon(sid: string): void {
    const h = this.held.get(sid);
    if (!h) return;
    if (!this.waking.has(sid)) return void this.letGo(sid, true);
    clearTimeout(h.closing);
    h.closing = setTimeout(() => {
      this.waking.delete(sid);
      if (!this.active.has(sid) && !this.background(sid).tasks.length) void this.letGo(sid, true);
    }, WAKE_MS);
    h.closing.unref?.();
  }

  async stopBackgroundTask(sessionId: string, taskId: string): Promise<boolean> {
    const at = this.active.get(sessionId);
    const where = at ? { server: at.server, grokId: at.translator.session } : this.held.get(sessionId);
    if (!where) return false;
    this.stoppedByUser.add(taskId);
    const r = await where.server.request<{ result?: { outcome?: string } }>('_x.ai/task/kill', { sessionId: where.grokId, taskId }, 10_000).catch(() => undefined);
    if (r?.result?.outcome === 'killed') return true;
    this.stoppedByUser.delete(taskId);
    return false;
  }

  /** The commands the reply waits for run on behind it, and the reply goes on. */
  async moveToBackground(sessionId: string): Promise<boolean> {
    const at = this.active.get(sessionId);
    if (!at) return false;
    const moved = await Promise.all([...at.translator.commands].map((callId) => this.move(at, callId)));
    return moved.some(Boolean);
  }

  private async move(at: { server: GrokServer; translator: GrokTranslator }, callId: string): Promise<boolean> {
    const ask = () =>
      at.server.request('_x.ai/terminal/background', { sessionId: at.translator.session, terminalId: callId }, 10_000).then(
        () => true,
        () => false,
      );
    // The chat shows a command as soon as the model asks for it; Grok takes a moment to start it.
    const until = Date.now() + START_MS;
    while (at.translator.commands.has(callId)) {
      if (await ask()) return true;
      if (Date.now() > until) break;
      await new Promise<void>((r) => void setTimeout(r, 200));
    }
    return false;
  }

  /** Grok ends only what runs behind a reply: so the command goes there first. */
  async stopCommand(sessionId: string, callId: string): Promise<boolean> {
    const at = this.active.get(sessionId);
    if (!at?.translator.commands.has(callId)) return false;
    // Known as the user's from the start, so that it is never shown among the background tasks.
    this.stoppedByUser.add(callId);
    this.stoppedInFront.add(callId);
    if (!(await this.move(at, callId))) {
      this.stoppedByUser.delete(callId);
      this.stoppedInFront.delete(callId);
      return false;
    }
    return this.stopBackgroundTask(sessionId, callId);
  }

  /** What a new process for this message would end: another sign-in, or other hooks. */
  async tasksEndedBy(sessionId: string): Promise<BackgroundTask[]> {
    const held = this.held.get(sessionId);
    return held && grokKey(await this.spec()) !== held.server.key ? this.background(sessionId).tasks : [];
  }

  /** The reply is over: close its conversation, or keep it open for the commands it left running. */
  private async afterReply(server: GrokServer, sid: string, id: string): Promise<void> {
    if (!this.background(sid).tasks.length && !this.waking.has(sid)) {
      await this.lookAtMcp(server, id);
      if (this.held.has(sid)) await this.letGo(sid, true);
      else await this.closeSession(server, id);
      return;
    }
    if (!this.held.has(sid)) {
      server.hold();
      const stop = server.listen((method, p) => {
        if (p.sessionId !== id || this.active.has(sid)) return;
        const u = obj(p.update);
        this.noteTasks(sid, u);
        // The user stopped it himself and hears nothing about that; the next message tells the model.
        const about = /^task-completed-(.+)$/.exec(String(obj(p._meta).promptId ?? u.prompt_id ?? ''))?.[1];
        if (about && this.stoppedByUser.has(about)) {
          if (u.sessionUpdate !== 'turn_completed') server.notify('session/cancel', { sessionId: id });
          return;
        }
        // A command that ended woke the model: its report is a reply of its own.
        if (/^(?:agent_message_chunk|agent_thought_chunk|tool_call)$/.test(String(u.sessionUpdate))) this.ownReply(sid, server, id, method, p);
      });
      this.held.set(sid, { server, grokId: id, stop });
    }
    await this.lookAtMcp(server, id);
    if (!this.background(sid).tasks.length && !this.active.has(sid)) this.closeSoon(sid);
  }

  private ownReply(sid: string, server: GrokServer, id: string, method: string, first: Params): void {
    if (this.isRunning(sid)) return;
    this.waking.delete(sid);
    clearTimeout(this.held.get(sid)?.closing);
    this.startOwnTurn(sid, (signal) => {
      const early: [string, Params][] = [[method, first]];
      let take = (m: string, p: Params) => void early.push([m, p]);
      let over = (): void => undefined;
      const end = new Promise<void>((r) => (over = r));
      const stop = server.listen((m, p) => {
        take(m, p);
        if (p.sessionId === id && obj(p.update).sessionUpdate === 'turn_completed') over();
      });
      const gone = server.onGone(() => over());
      signal.addEventListener('abort', () => (server.notify('session/cancel', { sessionId: id }), setTimeout(over, CANCEL_MS)), { once: true });
      return async (turn) => {
        const t = new GrokTranslator(turn.assistant, id);
        this.active.set(sid, { turn, translator: t, server });
        for (const [m, p] of early) t.handle(m, p);
        take = (m, p) => {
          t.handle(m, p);
          const u = obj(p.update);
          if (p.sessionId === id && u.sessionUpdate === 'turn_completed') {
            const usage = grokUsage(u.usage);
            if (usage) turn.assistant.setUsage(usage);
          }
        };
        await end;
        stop();
        gone();
        this.active.delete(sid);
        await this.afterReply(server, sid, id);
      };
    });
  }

  private async letGo(sid: string, close: boolean): Promise<void> {
    const h = this.held.get(sid);
    if (!h) return;
    this.held.delete(sid);
    clearTimeout(h.closing);
    h.stop();
    if (this.tasks.delete(sid)) this.emit({ type: 'background.changed', sessionId: sid, tasks: [] });
    if (close && h.server.alive) await this.closeSession(h.server, h.grokId);
    h.server.release();
  }

  private async closeSession(server: GrokServer, id: string): Promise<void> {
    server.forget(id);
    await server.request('session/close', { sessionId: id }, 10_000).catch((err) => this.ctx.log.debug(`[grok] ${err instanceof Error ? err.message : String(err)}`));
  }

  override async deleteSession(sessionId: string): Promise<void> {
    this.always.delete(sessionId);
    await super.deleteSession(sessionId);
    await this.letGo(sessionId, true);
  }

  /* -------------------------------------------------- small requests beside a chat */

  /** One small request in a conversation of its own, with almost no tools, that Grok forgets right after. */
  private async small(text: string, system: string, model: ModelRef | undefined, signal: AbortSignal | undefined): Promise<TitleSuggestion | undefined> {
    return this.withServer(async (server) => {
      const cwd = path.join(this.ctx.storageDir, 'tmp');
      await fs.mkdir(cwd, { recursive: true });
      const r = await server.request<{ sessionId?: string }>('session/new', { cwd, mcpServers: [], _meta: { systemPromptOverride: system, agentProfile: { name: 'openhub-small', description: 'Answers one small request', prompt: system, tools: ['todo_write'] } } }, OPEN_MS);
      const id = r.sessionId;
      if (!id) return undefined;
      let answer = '';
      const stop = server.listen((_m, p) => {
        const u = obj(p.update);
        if (p.sessionId === id && u.sessionUpdate === 'agent_message_chunk') answer += String(obj(u.content).text ?? '');
      });
      try {
        await this.choose(server, id, model, undefined);
        const done = await this.stoppable(server, id, server.request<Params>('session/prompt', { sessionId: id, prompt: [{ type: 'text', text }] }), signal ?? new AbortController().signal);
        return signal?.aborted ? undefined : { text: answer, usage: grokUsage(obj(done?._meta).usage) };
      } finally {
        stop();
        await this.closeSession(server, id);
        await server.request('_x.ai/session/delete', { sessionId: id, cwd }, 10_000).catch(() => undefined);
      }
    });
  }

  suggestTitle(_sessionId: string, request: { model?: ModelRef; text: string; system?: string }, signal?: AbortSignal): Promise<TitleSuggestion | undefined> {
    return this.small(request.text, request.system ?? 'You answer one small request from a chat app. Reply with the answer only: no preamble, no tools.', request.model, signal);
  }
}

const pointsOf = (meta: Record<string, unknown>): Points => (meta.grokPoints && typeof meta.grokPoints === 'object' ? (meta.grokPoints as Points) : {});

export function grokModelInfo(m: GrokModel): ModelInfo {
  const meta = m._meta ?? {};
  const levels = (meta.reasoningEfforts ?? []).flatMap((e) => (e.value ?? e.id ? [{ id: (e.value ?? e.id)!, description: e.description }] : []));
  const efforts = meta.supportsReasoningEffort === false ? undefined : toEffortLevels(levels);
  const usual = meta.reasoningEffort ?? levels.find((_, i) => meta.reasoningEfforts?.[i]?.default)?.id;
  return {
    providerId: 'grok',
    modelId: m.modelId,
    name: m.name ?? m.modelId,
    ...(meta.totalContextTokens ? { contextWindow: meta.totalContextTokens } : {}),
    supportsImages: true,
    supportsTools: true,
    ...(efforts ? { efforts, ...(efforts.some((e) => e.id === usual) ? { defaultEffort: usual } : {}) } : {}),
    ...listPriceInfo('xai', m.modelId),
  };
}
