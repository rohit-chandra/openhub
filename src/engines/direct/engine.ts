import { openRouterCacheKind } from './openRouterCache';
import { KEEP_ON_KEY, keepOnEntry, keepsOn } from '../../shared/promptCache';
import type { CacheOff } from '../../shared/promptCache';
import { ATTRIBUTION_INSTRUCTION, attributionMode } from '../../shared/gitAttribution';
import { hostOfUrl, isLocalHost } from '../../shared/secretScan';
import { blockedMessage } from '../../shared/protectedFiles';
import { promises as fs } from 'node:fs';
import type { EngineContext, TitleSuggestion } from '../../core/engine';
import { attachmentsAsText, nameOnlyNote, resolveAttachment } from '../../core/attachments';
import { catalogProviderFor, listPrice, listPriceInfo } from '../../core/listPrices';
import type { Pricing } from '../../core/listPrices';
import { LocalEngine } from '../../core/localEngine';
import type { Turn } from '../../core/localEngine';
import { estimateCost } from '../../core/usageLedger';
import type { McpManager, McpTool } from '../../mcp/manager';
import { MissingNotices } from '../../mcp/turnTools';
import type { ProjectSwitches } from '../../shared/promptSize';
import { toEffortLevels } from '../../shared/effort';
import { ASK_USER_TOOL } from '../../shared/questions';
import { totalTokens } from '../../shared/types';
import type { Attachment, EffortLevel, EngineCapabilities, McpServerInfo, ModelInfo, ModelRef, PromptInput, ProviderInfo, ToolImage } from '../../shared/types';
import { isContextOverflow } from './context';
import { learnFill, replyBlocks, writer } from './kept';
import { LEFT_OUT, LongChat, READ_EARLIER, SUMMARIZED, TOO_LONG, askForSummary } from './longChat';
import { streamOllama } from './ollama';
import { ProviderError, busyText, pause, waitBefore } from './retry';
import { BROKEN_CALL, BROKEN_CALL_ANSWER, BROKEN_STOP, MAX_BROKEN_ROUNDS, toolInput } from './toolArgs';
import { loadLocalModel } from '../../core/localRuntimes';
import { LocalWarmUp } from './warmUp';
import { resolveProvider, secretKeyFor } from './presets';
import type { ProviderConfig } from './presets';

import { fetchModelIds, streamAnthropic, streamOpenAi } from './wire';
import type { StreamResult, ToolSpec, WireBlock, WireMessage } from './wire';

const MAX_TOOL_ROUNDS = 30;

/**
 * Effort levels offered for a provider. A BYOK endpoint does not say which models think, so
 * every model gets the levels its API takes; a model that rejects the setting is sent again
 * without it (see `runTurn`). OpenAI-compatible: `reasoning_effort`. Anthropic: `output_config.effort`.
 */
const OPENAI_EFFORTS = toEffortLevels(['low', 'medium', 'high'])!;
const ANTHROPIC_EFFORTS = toEffortLevels(['low', 'medium', 'high', 'xhigh', 'max'])!;
function effortsFor(type: string): EffortLevel[] {
  return type === 'anthropic' ? ANTHROPIC_EFFORTS : OPENAI_EFFORTS;
}

/** The provider refused the request itself (as opposed to the key, the rate or the server). */
function isRejectedRequest(err: unknown): boolean {
  return /\((400|422)\)/.test(err instanceof Error ? err.message : String(err ?? ''));
}
const MODEL_CACHE_MS = 10 * 60_000;

export const DEFAULT_SYSTEM_PROMPT =
  'You are a coding assistant running inside the user\'s editor (VS Code). Be concise and precise. ' +
  'Format answers in Markdown and put code in fenced blocks with a language tag. ' +
  'Files the user attached appear inside <attachment name="..."> blocks. ' +
  'If tools are available, use them when they help; otherwise answer from the provided context and say when you are unsure.';

/**
 * Direct BYOK engine: calls OpenAI-compatible or Anthropic APIs with the user's own keys.
 * No opencode required. Tools come from MCP servers configured in the extension settings.
 */
export class DirectEngine extends LocalEngine {
  readonly id = 'direct' as const;
  readonly capabilities: EngineCapabilities = {
    agents: false,
    fork: true,
    forkAt: true,
    rewind: false,
    checkpointed: false,
    share: false,
    undo: false,
    compact: false,
    images: true,
    mcpToggle: true,
    permissions: true,
    providerAuth: false,
    remoteSessions: false,
    steer: true,
  };

  private modelCache = new Map<string, { at: number; models: ModelInfo[]; error?: string }>();
  /** Tools the user allowed "always" during this window. */
  private allowed = new Set<string>();
  /** `provider/model` pairs that refused an effort level, or tool definitions, in this window. */
  private noEffort = new Set<string>();
  private noTools = new Set<string>();

  constructor(ctx: EngineContext, private readonly mcp: McpManager) {
    super(ctx, 'direct');
    mcp.onDidChange(() => this.emit({ type: 'mcp.changed' }));
  }

  private providers(): ReturnType<typeof resolveProvider>[] {
    const raw = this.ctx.config<ProviderConfig[]>('providers', []);
    const seen = new Set<string>();
    return (Array.isArray(raw) ? raw : [])
      .filter((p) => p && typeof p.id === 'string' && p.id && !seen.has(p.id) && seen.add(p.id))
      .map((p) => resolveProvider({ ...p, type: p.type === 'anthropic' ? 'anthropic' : 'openai-compatible' }))
      .filter((p) => p.baseUrl);
  }

  private async apiKey(p: ReturnType<typeof resolveProvider>): Promise<string | undefined> {
    const env = this.ctx.env ?? process.env;
    return (await this.ctx.secrets.get(secretKeyFor(p.id))) || p.envKeys.map((k) => env[k]).find(Boolean) || undefined;
  }

  protected async checkAvailability(): Promise<{ ok: boolean; detail?: string }> {
    const providers = this.providers();
    if (providers.length === 0) {
      return { ok: false, detail: 'No BYOK provider configured yet. Run "OpenHub: Manage BYOK Providers & API Keys…" (or /providers) to add OpenAI, Anthropic, OpenRouter, Hugging Face, Ollama or any OpenAI-compatible endpoint.' };
    }
    return { ok: true };
  }

  invalidateModels(): void {
    this.modelCache.clear();
    this.noEffort.clear();
    this.noTools.clear();
    this.state = { engine: 'direct', state: 'idle' };
  }

  /** A provider's own list of models (`GET /models`), as the picker shows it. */
  private async fetchModels(p: ReturnType<typeof resolveProvider>, key: string | undefined): Promise<ModelInfo[]> {
    const efforts = effortsFor(p.type);
    const ids = await fetchModelIds(p.type, p.baseUrl, key, p.headers);
    return ids.map((m) => ({ providerId: p.id, modelId: m.id, name: m.name ?? m.id, ...this.priceInfo(p, m.id), supportsTools: true, efforts })).sort((a, b) => a.name.localeCompare(b.name));
  }

  /** Minimum age of a provider's list before `refreshModels` asks the provider again. */
  modelRecheckMs = 10_000;

  /**
   * Ask each provider for its models again, in the background (see `Engine.refreshModels`):
   * a provider adds and retires models without telling anyone. A provider that cannot be
   * reached keeps the list it had.
   */
  refreshModels(): void {
    void (async () => {
      let changed = false;
      await Promise.all(
        this.providers().map(async (p) => {
          // A list written in the settings is the user's; there is nothing to ask.
          if ((p.models ?? []).length > 0) return;
          const cached = this.modelCache.get(p.id);
          // Never listed (listProviders does that), or listed a moment ago.
          if (!cached || Date.now() - cached.at < this.modelRecheckMs) return;
          const key = await this.apiKey(p);
          if (!p.keyless && !key) return;
          try {
            const models = await this.fetchModels(p, key);
            if (models.map((m) => m.modelId).join('\n') !== cached.models.map((m) => m.modelId).join('\n')) changed = true;
            this.modelCache.set(p.id, { at: Date.now(), models });
          } catch (err) {
            this.ctx.log.debug(`Could not refresh the models of ${p.id}: ${err instanceof Error ? err.message : String(err)}`);
          }
        }),
      );
      if (changed) this.emit({ type: 'catalog.changed' });
    })();
  }

  async listProviders(): Promise<ProviderInfo[]> {
    return Promise.all(
      this.providers().map(async (p) => {
        const key = await this.apiKey(p);
        const connected = p.keyless || !!key;
        const efforts = effortsFor(p.type);
        let models: ModelInfo[] = (p.models ?? []).map((id) => ({ providerId: p.id, modelId: id, name: id, ...this.priceInfo(p, id), supportsTools: true, efforts }));
        if (models.length === 0 && connected) {
          const cached = this.modelCache.get(p.id);
          if (cached && Date.now() - cached.at < MODEL_CACHE_MS) {
            models = cached.models;
          } else {
            try {
              models = await this.fetchModels(p, key);
              this.modelCache.set(p.id, { at: Date.now(), models });
            } catch (err) {
              this.ctx.log.warn(`Could not list models for ${p.id}: ${err instanceof Error ? err.message : String(err)}`);
              this.modelCache.set(p.id, { at: Date.now() - MODEL_CACHE_MS + 30_000, models: [] });
            }
          }
        }
        models = models.map((m) => {
          const contextWindow = this.localContext(p.id, m.modelId);
          return contextWindow ? { ...m, contextWindow } : m;
        });
        return { id: p.id, name: p.name, connected, models, signIn: p.keyless ? 'No key needed' : 'API key', ...(isLocalHost(hostOfUrl(p.baseUrl)) ? { local: true } : {}) };
      }),
    );
  }

  /** The context length chosen under "Local models", for a model of Ollama or LM Studio. */
  private localContext(providerId: string, modelId: string): number | undefined {
    if (providerId !== 'ollama' && providerId !== 'lmstudio') return undefined;
    const n = this.ctx.config<Record<string, number>>('localModels.contextLength', {})?.[`${providerId}/${modelId}`];
    return typeof n === 'number' && n >= 512 ? Math.floor(n) : undefined;
  }

  private cacheAlways(providerId: string): boolean {
    return keepsOn(this.ctx.config<unknown>(KEEP_ON_KEY, []), keepOnEntry('direct', providerId));
  }

  /** `promptCaching: false` on a provider. It only changes something where the request has to ask for the cache. */
  async promptCacheOff(model: ModelInfo): Promise<CacheOff | undefined> {
    const p = this.providers().find((x) => x.id === model.providerId);
    if (!p || p.promptCaching !== false || this.cacheAlways(p.id)) return undefined;
    if (p.type !== 'anthropic' && !openRouterCacheKind(p.baseUrl, model.modelId)) return undefined;
    return { names: ['promptCaching: false'], where: `for ${p.name} in opencodeHub.providers`, keepOn: keepOnEntry('direct', p.id) };
  }

  mcpSignIn(name: string, page: (url: string) => void, signal: AbortSignal): Promise<void> {
    return this.mcp.signIn(name, page, signal);
  }

  mcpReconnect(name: string): Promise<void> {
    return this.mcp.reconnect(name);
  }

  override async listMcp(): Promise<McpServerInfo[]> {
    void this.mcp.sync();
    return this.mcp.list();
  }

  /** The user is writing: start servers that are not running (again), so the message finds them ready. */
  async prepare(_sessionId?: string, input?: Pick<PromptInput, 'model'>): Promise<void> {
    void this.mcp.sync();
    const model = input?.model;
    const p = model && this.providers().find((x) => x.id === model.providerId);
    if (p) this.warmUp.start(p.id, { baseUrl: p.baseUrl, apiKey: await this.apiKey(p) }, model.modelId, this.localContext(p.id, model.modelId));
  }

  /** Loads a model of this computer while the message to it is written. */
  readonly warmUp = new LocalWarmUp({ log: this.ctx.log, config: (k, f) => this.ctx.config(k, f), env: () => this.ctx.env ?? process.env, loading: (model) => this.emit({ type: 'model.loading', model }) });

  private missingServers = new MissingNotices();

  async setMcpReadOnly(name: string, on: boolean): Promise<void> {
    await this.mcp.setReadOnlyFree(name, on);
  }

  override async setMcpEnabled(name: string, enabled: boolean): Promise<void> {
    await this.mcp.setEnabled(name, enabled);
  }

  projectSwitches(): ProjectSwitches {
    return { mcp: 'next', skills: 'next' };
  }

  async projectOffChanged(): Promise<void> {
    await this.mcp.sync();
  }

  mcpTools(): McpTool[] {
    return this.mcp.connectedTools();
  }

  /** The same prices as `listPricing`, with where they are from, for the model details. */
  private priceInfo(p: ReturnType<typeof resolveProvider>, modelId: string): Pick<ModelInfo, 'pricing' | 'pricingSource'> {
    const own = p.pricing?.[modelId];
    if (own) return { pricing: own, pricingSource: 'From your settings (opencodeHub.providers)' };
    return p.keyless ? {} : listPriceInfo(catalogProviderFor(p.baseUrl), modelId);
  }

  /** Prices set in settings win; otherwise the list price of a known provider. Local servers cost nothing. */
  protected override listPricing(model: ModelRef): Pricing | undefined {
    const p = this.providers().find((x) => x.id === model.providerId);
    const own = p?.pricing?.[model.modelId];
    if (own || !p || p.keyless) return own;
    return listPrice(catalogProviderFor(p.baseUrl), model.modelId);
  }

  /**
   * A name for a session: one request to the session's model with nothing but the title request
   * in it. No tools, no effort level, and nothing of it is kept: the session's own transcript
   * (`meta.wire`) is neither read nor written.
   */
  async suggestTitle(_sessionId: string, request: { model?: ModelRef; text: string; maxTokens?: number }, signal?: AbortSignal): Promise<TitleSuggestion | undefined> {
    const model = request.model;
    if (!model) return undefined;
    const provider = this.providers().find((p) => p.id === model.providerId);
    if (!provider) return undefined;
    const apiKey = await this.apiKey(provider);
    if (!apiKey && !provider.keyless) return undefined;
    const said = await this.oneRequest(provider, apiKey, model, request.text, request.maxTokens ?? 256, signal);
    return { text: said.text, ...(said.usage ? { usage: said.usage } : {}) };
  }

  /** One request with nothing but its own text (which carries its instruction, so there is no system prompt), priced the way a reply is. */
  private async oneRequest(provider: ReturnType<typeof resolveProvider>, apiKey: string | undefined, model: ModelRef, text: string, maxTokens: number, signal: AbortSignal | undefined, stream: typeof streamOpenAi = provider.type === 'anthropic' ? streamAnthropic : streamOpenAi) {
    const result = await stream({ baseUrl: provider.baseUrl, apiKey, headers: provider.headers, model: model.modelId, messages: [{ role: 'user', blocks: [{ type: 'text', text }] }], maxTokens, signal }, { onText: () => undefined, onReasoning: () => undefined });
    const usage = result.usage;
    if (totalTokens(usage) === 0) return { text: result.text, cut: result.cut };
    // The provider's own figure, the prices in settings, then the list price.
    let cost = usage.cost || estimateCost(usage, provider.pricing?.[model.modelId]);
    if (!cost && this.ctx.config<boolean>('usage.estimateCost', true)) cost = estimateCost(usage, this.listPricing(model));
    return { text: result.text, cut: result.cut, usage: { ...usage, cost } };
  }

  protected async runTurn(turn: Turn): Promise<void> {
    const { session, input, assistant, signal } = turn;
    if (!input.model) throw new Error('Pick a model first (/model).');
    const provider = this.providers().find((p) => p.id === input.model!.providerId);
    if (!provider) throw new Error(`Provider "${input.model.providerId}" is not configured. Use /providers to add it.`);
    const apiKey = await this.apiKey(provider);
    if (!apiKey && !provider.keyless) throw new Error(`No API key stored for ${provider.name}. Use /providers to add one.`);

    const wire = ((session.meta.wire as WireMessage[] | undefined) ??= []);
    // Anthropic's models read a PDF themselves: it goes whole, the rest as text.
    const documents = provider.type === 'anthropic' ? await pdfDocuments(input.attachments) : [];
    const sentWhole = new Set(documents.map((d) => d.id));
    const resolved = await Promise.all(input.attachments.filter((a) => !sentWhole.has(a.id)).map(resolveAttachment));
    const blocks: WireBlock[] = [];
    const text = [input.text, attachmentsAsText(resolved)].filter(Boolean).join('\n\n');
    if (text) blocks.push({ type: 'text', text });
    for (const d of documents) blocks.push(d.block);
    for (const r of resolved) if (r.image) blocks.push({ type: 'image', mime: r.image.mime, data: r.image.data });
    wire.push({ role: 'user', blocks });

    // Installed skills (listed before the tools, so the `skill` tool is offered when there are some).
    const skills = await this.ctx.skillsPrompt?.(this.cwdOf(turn.session)).catch(() => undefined);
    // The MCP servers that are ready; one that is still starting joins between two requests.
    const mcpTools = await this.mcp.toolsForTurn(session.info.id);
    const missing = this.missingServers.text(session.info.id, mcpTools.missing);
    if (missing) assistant.notice('warn', missing);
    const modelKey = `${provider.id}/${input.model.modelId}`;
    // The model may ask clarifying questions through a tool of ours, unless it turned out not to take tools.
    let askUser = this.offersAskUser() && !this.noTools.has(modelKey);
    let effort = input.effort && !this.noEffort.has(modelKey) ? input.effort : undefined;
    const cwd = this.cwdOf(turn.session);
    const system = [DEFAULT_SYSTEM_PROMPT, cwd ? `Workspace folder: ${cwd}` : '', attributionMode(this.ctx.config<string>('git.aiAttribution', 'off')) === 'off' ? ATTRIBUTION_INSTRUCTION : '', skills ?? '', this.ctx.config<string>('systemPrompt', '')].filter(Boolean).join('\n\n');
    const context = this.localContext(provider.id, input.model.modelId);
    const stream: typeof streamOpenAi = provider.type === 'anthropic' ? streamAnthropic : provider.id === 'ollama' && context ? (req, on) => streamOllama({ ...req, context }, on) : streamOpenAi;
    if (provider.id === 'lmstudio') await this.warmUp.settled(provider.id, input.model.modelId, signal);
    if (signal.aborted) return;
    // LM Studio unloads a model that is not used for a while, and would load it with its own default.
    if (provider.id === 'lmstudio' && context) {
      await loadLocalModel('lmstudio', { baseUrl: provider.baseUrl, apiKey }, input.model.modelId, context).catch((err) => this.ctx.log.warn(`LM Studio could not load ${input.model!.modelId} with ${context} tokens of context: ${err instanceof Error ? err.message : String(err)}`));
      if (signal.aborted) return;
    }
    const pricing = provider.pricing?.[input.model.modelId];
    // On for every provider. One that refuses the marks gets the request again without them.
    const cache = provider.promptCaching !== false || this.cacheAlways(provider.id);

    // A conversation that no longer fits: long outputs are shortened, then the beginning is summarized.
    let told = false;
    const long = new LongChat(wire, session.meta, {
      ask: (request) =>
        askForSummary(
          async () => {
            // The way the conversation itself goes: a local model keeps the length it was loaded with.
            const said = await this.oneRequest(provider, apiKey, input.model!, request, 4000, signal, stream);
            if (said.usage) assistant.addUsage(said.usage);
            return said;
          },
          signal,
          (why) => this.ctx.log.warn(`Direct BYOK: the earlier messages could not be summarized: ${why}`),
        ),
      stopped: () => signal.aborted,
      told: (what) => {
        if ('summary' in what) assistant.notice('info', SUMMARIZED, what.summary);
        else if (!told) assistant.notice('info', LEFT_OUT);
        told = true;
      },
    });
    const offered = (): ToolSpec[] => [...mcpTools.list, ...(long.reads ? [READ_EARLIER] : []), ...(askUser ? [ASK_USER_TOOL] : [])];
    /** What fits, where it is known: the user's own limit, or the length a local model was loaded with (Ollama cuts the rest off without a word). */
    const limit = Math.floor(this.ctx.config<number>('direct.maxContextTokens', 0)) || undefined;
    const room = () => limit ?? (context ? Math.max(256, Math.floor(context * 0.85) - Math.ceil((system.length + JSON.stringify(offered()).length) / 4)) : undefined);
    let broken = 0;

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      for (const name of mcpTools.refresh()) this.ctx.log.info(`MCP server "${name}" is ready now: its tools are in this reply from here on.`);
      const fits = room();
      if (fits && long.size > fits) await long.makeRoom(fits, false);
      if (signal.aborted) return;
      let result: StreamResult;
      for (let tried = 0; ; ) {
        let received = false;
        try {
          result = await stream(
            { baseUrl: provider.baseUrl, apiKey, headers: provider.headers, model: input.model.modelId, system, messages: long.messages, tools: offered().length ? offered() : undefined, effort, cache, signal },
            {
              onText: (d) => {
                received = true;
                assistant.text(d);
              },
              onReasoning: (d) => {
                received = true;
                assistant.reasoning(d);
              },
            },
          );
          if (result.cut && !received && !result.toolCalls.length) throw new ProviderError(`The connection to ${provider.name} ended before the reply began.`, 0, 0);
          break;
        } catch (err) {
          if (signal.aborted) throw err;
          const message = err instanceof Error ? err.message : String(err);
          if (!isContextOverflow(err)) {
            const wait = received ? undefined : waitBefore(err, tried);
            if (wait !== undefined) {
              tried++;
              this.ctx.log.info(`Direct BYOK: ${modelKey}, try ${tried + 1} in ${Math.round(wait)} ms (${message})`);
              this.emit({ type: 'session.status', sessionId: session.info.id, activity: 'retry', detail: busyText(provider.name, err) });
              await pause(wait, signal);
              if (signal.aborted) return;
              this.emit({ type: 'session.status', sessionId: session.info.id, activity: 'busy' });
              continue;
            }
            // DeepSeek and Kimi want the thinking of every step back, Gemini its signature: also for steps another model made.
            if (isRejectedRequest(err) && learnFill(writer(provider.baseUrl, input.model.modelId), message)) continue;
            // Not every model takes tools or an effort level, and a BYOK endpoint does not say which
            // do. Send the request again without the part it refused, and remember that for the model.
            if (askUser && mcpTools.list.length === 0 && isRejectedRequest(err) && /tool|function/i.test(message)) {
              askUser = false;
              this.noTools.add(modelKey);
              this.ctx.log.info(`Direct BYOK: ${modelKey} does not take tools, so it cannot ask questions through the chat (${message})`);
              continue;
            }
            if (effort && isRejectedRequest(err)) {
              this.ctx.log.info(`Direct BYOK: ${modelKey} refused effort "${effort}" (${message})`);
              assistant.notice('info', `${input.model.modelId} did not accept the "${effort}" effort level, so this reply uses the model's default.`);
              this.noEffort.add(modelKey);
              effort = undefined;
              continue;
            }
            throw err;
          }
          const size = long.size;
          const roomier = await long.makeRoom(Math.min(size, fits ?? size));
          if (signal.aborted) return;
          if (!roomier) throw new Error(`${message} ${TOO_LONG}`, { cause: err });
          this.ctx.log.info(`Direct BYOK: context window full for ${input.model.modelId}: about ${size} tokens, now ${long.size}`);
        }
      }
      const usage = result.usage;
      assistant.addUsage({ ...usage, cost: usage.cost || estimateCost(usage, pricing) });
      assistant.modelCall(totalTokens(usage));

      if (result.stopReason === 'max_tokens' || result.stopReason === 'length') assistant.notice('warn', 'The reply was cut off: it reached the most tokens this model may write in one answer. Send "continue" for the rest.');

      // What a call says it wants, before anything of it is kept: one that came in pieces is never run.
      const short = result.cut || result.stopReason === 'length' || result.stopReason === 'max_tokens';
      ownIds(result);
      const last = result.toolCalls.at(-1);
      const inputs = new Map(result.toolCalls.map((c) => [c.id, short && c === last && !c.args.trim() ? undefined : toolInput(c.args)]));
      for (const c of [...result.toolCalls, ...(result.blocks ?? [])]) {
        if (!('args' in c)) continue;
        const own = inputs.get(c.id);
        if (!own || !c.args.trim().startsWith('{')) c.args = JSON.stringify(own ?? {});
      }
      const reply = replyBlocks(writer(provider.baseUrl, input.model.modelId), result);
      if (reply.length) wire.push({ role: 'assistant', blocks: reply });
      if (result.toolCalls.length === 0) {
        if (result.cut && !signal.aborted) {
          assistant.message.cutBy = provider.name;
          return;
        }
        // The user handed the agent a message while it was answering: answer that too, in this turn.
        if (!this.hasSteering(session.info.id)) return;
        wire.push({ role: 'user', blocks: await steerBlocks(this.landSteering(turn)) });
        assistant.breakText();
        continue;
      }

      const results: WireBlock[] = [];
      /** Pictures of OpenHub's own tools, for the model to see (they go after the results). */
      const pictures: WireBlock[] = [];
      for (const call of result.toolCalls) {
        const tool = mcpTools.get(call.name);
        const asking = askUser && call.name === ASK_USER_TOOL.name;
        const label = asking ? 'Question' : call.name === READ_EARLIER.name ? 'Read an earlier output' : tool ? `${tool.server} › ${tool.tool}` : call.name;
        const args = inputs.get(call.id) ?? {};
        assistant.tool(call.id, { tool: label, status: 'pending', input: args });
        const done = (textOut: string, isError: boolean, images?: ToolImage[]) => {
          assistant.tool(call.id, isError ? { status: 'error', error: textOut } : { status: 'completed', output: textOut, images });
          results.push({ type: 'tool_result', id: call.id, name: call.name, text: textOut, isError });
        };
        if (!inputs.get(call.id)) {
          assistant.tool(call.id, { status: 'error', error: BROKEN_CALL });
          results.push({ type: 'tool_result', id: call.id, name: call.name, text: result.stopReason === 'length' || result.stopReason === 'max_tokens' ? `${BROKEN_CALL_ANSWER} Your answer reached its length limit: put less into one call.` : BROKEN_CALL_ANSWER, isError: true });
          continue;
        }
        if (call.name === READ_EARLIER.name && long.reads) {
          const page = long.read(args);
          done(page.text, page.isError);
          continue;
        }
        if (asking) {
          assistant.tool(call.id, { status: 'running' });
          const answer = await this.runAskUser(session.info.id, args, signal);
          if (signal.aborted) return;
          done(answer.text, answer.isError);
          continue;
        }
        if (!tool) {
          done(`Unknown tool "${call.name}".`, true);
          continue;
        }
        // Protected files (`.env`, keys): refused before anyone is asked, unless the user allowed one read.
        const blocked = this.ctx.safety?.blockedArg(session.info.id, args, this.cwdOf(session));
        if (blocked) {
          done(blockedMessage(blocked.path), true);
          continue;
        }
        // A dangerous command is asked about even after "Always allow" for its tool.
        const dangerous = !!this.ctx.safety?.requestDanger({ kind: 'mcp' }, args, this.cwdOf(session));
        if ((!tool.builtin && !this.allowed.has(tool.name) && !this.mcp.readsFreely(tool)) || dangerous) {
          const reply = await this.askPermission(session.info.id, { kind: 'mcp', title: `Allow ${label}?`, detail: JSON.stringify(args, null, 2), callId: call.id, mcp: { server: tool.server, tool: tool.tool }, ...(tool.readOnly && !dangerous ? { readOnlyServer: tool.server } : {}) }, signal);
          if (signal.aborted) return;
          if (reply === 'reject') {
            done('The user declined this tool call.', true);
            continue;
          }
          if (reply === 'always' && !dangerous) this.allowed.add(tool.name);
        }
        // The secret check of what the agent reads: a placeholder in the call, and later the answer.
        const checked = { engine: 'direct' as const, session: session.info.id, tool: tool.name, input: args, cwd: this.cwdOf(session), id: call.id, readOnly: !!tool.readOnly };
        const before = await this.ctx.outputs?.before(checked, signal);
        if (signal.aborted) return;
        if (before?.deny) {
          done(before.deny, true);
          continue;
        }
        assistant.tool(call.id, { status: 'running' });
        try {
          const r = await this.mcp.call(tool, (before?.input ?? args) as Record<string, unknown>, signal, (form) => this.askForm(session.info.id, form, signal), call.id, { engine: 'direct', sessionId: session.info.id });
          const clean = await this.ctx.outputs?.after(checked, r.text);
          if (signal.aborted) return;
          done(clean ? String(clean.result) : r.text, r.isError, r.images);
          if (r.picture && (provider.type === 'anthropic' || SEES_IMAGES.test(input.model.modelId))) pictures.push({ type: 'image', mime: r.picture.mime, data: r.picture.data });
        } catch (err) {
          if (signal.aborted) return;
          done(err instanceof Error ? err.message : String(err), true);
        }
      }
      // A message the user handed over while the tools ran goes with their results, like Claude Code does.
      const steered = this.hasSteering(session.info.id) ? await steerBlocks(this.landSteering(turn)) : [];
      wire.push({ role: 'user', blocks: [...results, ...pictures, ...steered] });
      assistant.breakText();
      broken = [...inputs.values()].some(Boolean) ? 0 : broken + 1;
      if (broken >= MAX_BROKEN_ROUNDS) throw new Error(BROKEN_STOP);
    }
    assistant.notice('warn', `Stopped after ${MAX_TOOL_ROUNDS} tool rounds.`);
  }
}

/** Every call gets an id of its own: some servers send none, or the same one twice, and results are told apart by it. */
function ownIds(result: StreamResult): void {
  const seen = new Set<string>();
  const inBlocks = result.blocks?.filter((b) => b.type === 'tool_call') ?? [];
  result.toolCalls.forEach((c, i) => {
    if (!c.id || seen.has(c.id)) {
      c.id = `call_${i}_${Date.now().toString(36)}`;
      if (inBlocks[i]) inBlocks[i].id = c.id;
    }
    seen.add(c.id);
  });
}

/** Models known to read pictures: another one would refuse the whole request, and gets the text alone. */
const SEES_IMAGES = /claude|gpt-(?:4o|4\.1|[5-9])|gemini|pixtral|llava|vision|-vl\b/i;

/** Largest PDF sent whole; a larger one goes as its text. */
const MAX_PDF_BYTES = 10 * 1024 * 1024;

/** Attached PDFs (they carry their text too), read to send whole. */
async function pdfDocuments(attachments: Attachment[]): Promise<{ id: string; block: WireBlock }[]> {
  const out: { id: string; block: WireBlock }[] = [];
  for (const a of attachments) {
    if (a.fileType !== 'pdf' || !a.path) continue;
    try {
      const st = await fs.stat(a.path);
      if (st.size > MAX_PDF_BYTES) continue;
      out.push({ id: a.id, block: { type: 'document', mime: 'application/pdf', data: (await fs.readFile(a.path)).toString('base64'), name: a.name, text: a.text ?? nameOnlyNote(a) } });
    } catch {
      /* unreadable now: its text goes instead */
    }
  }
  return out;
}

/** What the model is given for messages the user handed over while it worked ("Steer now"). */
async function steerBlocks(inputs: PromptInput[]): Promise<WireBlock[]> {
  const blocks: WireBlock[] = [];
  for (const input of inputs) {
    const resolved = await Promise.all(input.attachments.map(resolveAttachment));
    const text = [input.text, attachmentsAsText(resolved)].filter(Boolean).join('\n\n');
    blocks.push({ type: 'text', text: `The user sent a new message while you were working:\n${text}` });
    for (const r of resolved) if (r.image) blocks.push({ type: 'image', mime: r.image.mime, data: r.image.data });
  }
  return blocks;
}
