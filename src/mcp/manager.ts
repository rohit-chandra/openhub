import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport, getDefaultEnvironment } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { SSEClientTransport } from '@modelcontextprotocol/sdk/client/sse.js';
import { UnauthorizedError } from '@modelcontextprotocol/sdk/client/auth.js';
import { ElicitRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { Emitter } from '../core/emitter';
import { formRequest } from '../shared/elicitation';
import type { FormReply, FormRequest } from '../shared/elicitation';
import type { Logger, SecretStore } from '../core/engine';
import { errorMessage } from '../core/engine';
import { findExecutable } from '../core/process';
import { toolImages } from '../core/toolImages';
import type { EngineId, McpServerInfo, ToolImage } from '../shared/types';
import type { ToolSpec } from '../engines/direct/wire';
import { Callback, ServerSignIn } from './oauth';
import { ToolOrder, TurnTools } from './turnTools';
import type { MissingServer } from './turnTools';

export interface McpServerConfig {
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  cwd?: string;
  url?: string;
  headers?: Record<string, string>;
  enabled?: boolean;
  /** Tools the server marks read only run without asking (Ask mode). Off unless the user says so: the mark is the server's own claim. */
  readOnlyWithoutAsking?: boolean;
}

export interface McpTool extends ToolSpec {
  /** Name exposed to the model: `<server>__<tool>`, sanitised for provider limits. */
  name: string;
  server: string;
  tool: string;
  /** One of OpenHub's own tools (`setBuiltin`). */
  builtin?: boolean;
  /** The server says that it only reads (`readOnlyHint`, and no `destructiveHint`). */
  readOnly?: boolean;
}

interface Connection {
  config: McpServerConfig;
  fingerprint: string;
  status: McpServerInfo['status'];
  error?: string;
  client?: Client;
  tools: McpTool[];
  connecting?: Promise<void>;
  lastAttempt: number;
  /** It could not be started last time, or did not start while a message waited: no message waits for it again until it works. */
  unwell?: boolean;
  /** Tool calls running on this server that can ask the user, latest last (see `call`). */
  asking: Asker[];
}

/** Shows an MCP server's request for input to the user and resolves to what they did. */
export type Elicit = (form: FormRequest) => Promise<FormReply>;

interface Asker {
  elicit: Elicit;
  callId?: string;
}

/** Tools OpenHub serves itself, without a process (the saved-secrets tool for Direct BYOK and Copilot). */
export interface BuiltinTools {
  server: string;
  /** Whether the tools are offered now (the saved-secrets tools only while a secret is saved); with a name, that one. */
  active(tool?: string, engine?: EngineId): boolean;
  /** What a call gets when the tools were offered but are not active any more. */
  inactive?: string;
  tools: readonly { name: string; description: string; inputSchema: object }[];
  call(caller: { engine: EngineId; sessionId?: string }, tool: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ text: string; isError: boolean; image?: { mime: string; data: string } }>;
}

export interface McpHost {
  log: Logger;
  /** The environment a stdio server starts with, without secrets; `explicit`: names its config sets. */
  cleanEnv?(env: Record<string, string>, explicit: string[]): NodeJS.ProcessEnv;
  cwd(): string | undefined;
  /** Current `opencodeHub.mcp.servers` setting. */
  readConfig(): Record<string, McpServerConfig>;
  /** Where the sign-ins of remote servers are kept. */
  secrets?: SecretStore;
  /** Persist the enabled flag of one server. */
  writeEnabled(name: string, enabled: boolean): Promise<void>;
  /** Persist whether a server's read-only tools run without asking. */
  writeReadOnly?(name: string, on: boolean): Promise<void>;
  /** Servers turned off for this project only (the setting is left as it is). */
  projectOff?(): string[];
}

const CONNECT_TIMEOUT_MS = 20_000;
const RETRY_FAILED_MS = 30_000;
/** How long a message waits for servers that are still starting. */
const READY_WAIT_MS = 1500;
const SIGN_IN_MS = 10 * 60_000;
const CALL_TIMEOUT_MS = 120_000;

/**
 * MCP client used by the engines that have no MCP support of their own (direct BYOK and
 * VS Code LM). Servers come from the `opencodeHub.mcp.servers` setting; each can be
 * toggled, which connects or disconnects it immediately.
 */
export class McpManager {
  private connections = new Map<string, Connection>();
  private emitter = new Emitter<void>();
  readonly onDidChange = this.emitter.event;

  constructor(private readonly host: McpHost) {}

  /** The setting, with what is turned off for this project counted as disabled. */
  private config(): Record<string, McpServerConfig> {
    const off = new Set(this.host.projectOff?.() ?? []);
    const config = this.host.readConfig();
    return off.size ? Object.fromEntries(Object.entries(config).map(([name, cfg]) => [name, off.has(name) ? { ...cfg, enabled: false } : cfg])) : config;
  }

  /** Tools of the servers connected now, without connecting any. */
  connectedTools(): McpTool[] {
    return [...this.connections.values()].flatMap((c) => (c.status === 'connected' ? c.tools : []));
  }

  /** What a connected server says about itself (`instructions`), which some agents put in their prompt. */
  instructionsOf(name: string): string | undefined {
    return this.connections.get(name)?.client?.getInstructions();
  }

  private builtins: BuiltinTools[] = [];

  /** Serve these tools too (set once per server, by the extension): saved secrets, installed skills. */
  setBuiltin(builtin: BuiltinTools | undefined): void {
    if (!builtin) return;
    this.builtins = [...this.builtins.filter((b) => b.server !== builtin.server || b.tools[0]?.name !== builtin.tools[0]?.name), builtin];
  }

  private builtinTools(): McpTool[] {
    return this.builtins.flatMap((b) => b.tools.filter((t) => b.active(t.name)).map((t) => ({ name: exposedName(b.server, t.name), server: b.server, tool: t.name, description: t.description, inputSchema: t.inputSchema as Record<string, unknown>, builtin: true })));
  }

  /** Reconcile live connections with the configuration. Never throws. */
  async sync(): Promise<void> {
    const config = this.config();
    for (const [name, conn] of [...this.connections]) {
      const next = config[name];
      if (!next || fingerprint(next) !== conn.fingerprint) {
        await this.disconnect(name);
        this.connections.delete(name);
      }
    }
    const pending: Promise<void>[] = [];
    for (const [name, cfg] of Object.entries(config)) {
      let conn = this.connections.get(name);
      if (!conn) {
        conn = { config: cfg, fingerprint: fingerprint(cfg), status: 'disabled', tools: [], lastAttempt: 0, asking: [] };
        this.connections.set(name, conn);
      }
      if (cfg.enabled === false) {
        if (conn.status !== 'disabled') {
          await this.disconnect(name);
          conn.status = 'disabled';
          conn.error = undefined;
        }
        continue;
      }
      // Connect servers that were just enabled, and retry failed ones at most every 30 s.
      const retryFailed = conn.status === 'failed' && Date.now() - conn.lastAttempt > RETRY_FAILED_MS;
      if (conn.status === 'disabled' || retryFailed) pending.push(this.connect(name, conn));
      else if (conn.connecting) pending.push(conn.connecting);
    }
    this.emitter.fire();
    await Promise.all(pending);
  }

  private connect(name: string, conn: Connection): Promise<void> {
    conn.connecting ??= (async () => {
      conn.lastAttempt = Date.now();
      conn.status = 'connecting';
      conn.error = undefined;
      try {
        // Elicitation: a server may ask the user for input while a tool call runs (a form in the chat).
        const client = new Client({ name: 'openhub', version: '0.1.0' }, { capabilities: { elicitation: {} } });
        client.setRequestHandler(ElicitRequestSchema, (request) => this.elicit(name, conn, request.params as Record<string, unknown>));
        await withTimeout(this.open(client, conn.config, name), CONNECT_TIMEOUT_MS, `MCP server "${name}" did not respond within ${CONNECT_TIMEOUT_MS / 1000}s`);
        const listed = await client.listTools();
        conn.client = client;
        conn.tools = listed.tools.map((t) => ({
          name: exposedName(name, t.name),
          server: name,
          tool: t.name,
          description: t.description ?? '',
          inputSchema: (t.inputSchema as Record<string, unknown>) ?? { type: 'object', properties: {} },
          ...(t.annotations?.readOnlyHint === true && t.annotations.destructiveHint !== true ? { readOnly: true } : {}),
        }));
        conn.status = 'connected';
        conn.unwell = false;
        client.onclose = () => {
          if (conn.client !== client) return;
          conn.client = undefined;
          conn.tools = [];
          conn.status = 'failed';
          conn.error = 'Connection closed';
          this.emitter.fire();
        };
        this.host.log.info(`MCP server "${name}" connected with ${conn.tools.length} tool(s)`);
      } catch (err) {
        // With a header of the user's own there is nothing to sign in to: that token has to be renewed where it is set.
        conn.status = refusedSignIn(err) && !ownToken(conn.config) ? 'needs_auth' : 'failed';
        conn.unwell = true;
        conn.error = errorMessage(err);
        conn.tools = [];
        this.host.log.warn(`MCP server "${name}" ${conn.status === 'failed' ? 'failed' : 'wants a sign-in'}: ${conn.error}`);
      } finally {
        conn.connecting = undefined;
        this.emitter.fire();
      }
    })();
    return conn.connecting;
  }

  /** Expand `${workspaceFolder}` and `${env:NAME}` like VS Code does in launch and task configs. */
  private expand(value: string): string {
    return value.replace(/\$\{workspaceFolder\}/g, this.host.cwd() ?? '').replace(/\$\{env:([A-Za-z_][A-Za-z0-9_]*)\}/g, (_, name: string) => process.env[name] ?? '');
  }

  private expanded(raw: McpServerConfig): McpServerConfig {
    const mapValues = (o: Record<string, string> | undefined) => (o ? Object.fromEntries(Object.entries(o).map(([k, v]) => [k, this.expand(String(v))])) : undefined);
    return {
      ...raw,
      command: raw.command ? this.expand(raw.command) : undefined,
      args: raw.args?.map((a) => this.expand(String(a))),
      cwd: raw.cwd ? this.expand(raw.cwd) : undefined,
      url: raw.url ? this.expand(raw.url) : undefined,
      env: mapValues(raw.env),
      headers: mapValues(raw.headers),
    };
  }

  private async open(client: Client, raw: McpServerConfig, name: string): Promise<void> {
    const cfg = this.expanded(raw);
    if (cfg.url) {
      const url = new URL(cfg.url);
      const requestInit = cfg.headers ? { headers: cfg.headers } : undefined;
      // Only once the user has signed in: with a provider the SDK registers a new client at every try.
      const signIn = this.host.secrets && !ownToken(raw) ? new ServerSignIn(this.host.secrets, ServerSignIn.key(name, cfg.url)) : undefined;
      const authProvider = (await signIn?.tokens()) ? signIn : undefined;
      try {
        await client.connect(new StreamableHTTPClientTransport(url, { requestInit, authProvider }));
      } catch (err) {
        if (refusedSignIn(err)) throw err;
        // Older servers only speak the HTTP+SSE transport.
        try {
          await client.connect(new SSEClientTransport(url, { requestInit, authProvider }));
        } catch (second) {
          throw refusedSignIn(second) ? second : err;
        }
      }
      return;
    }
    if (!cfg.command) throw new Error('MCP server needs either "command" or "url".');
    const transport = new StdioClientTransport({
      command: cfg.command,
      args: cfg.args ?? [],
      // The SDK's default environment holds only what a process needs (PATH, HOME, …); the
      // server's own `env` from its config is kept as written, and anything else that looks like
      // a secret is taken out (`McpHost.cleanEnv`, see `src/core/cleanEnv.ts`).
      env: this.host.cleanEnv ? (this.host.cleanEnv({ ...getDefaultEnvironment(), ...(cfg.env ?? {}) }, Object.keys(cfg.env ?? {})) as Record<string, string>) : { ...getDefaultEnvironment(), ...(cfg.env ?? {}) },
      cwd: cfg.cwd ?? this.host.cwd(),
      stderr: 'pipe',
    });
    transport.stderr?.on('data', (d: Buffer) => this.host.log.debug(`[mcp] ${d.toString().trimEnd()}`));
    try {
      await client.connect(transport);
    } catch (err) {
      // Windows starts it through cmd.exe, so a program that is not there only looks like one that stopped.
      if (process.platform === 'win32' && !/[\\/]/.test(cfg.command) && !(await findExecutable(cfg.command))) throw new Error(`spawn ${cfg.command} ENOENT`, { cause: err });
      throw err;
    }
  }

  /** Sign in to a remote server in the browser, then connect it. */
  async signIn(name: string, page: (url: string) => void, signal: AbortSignal): Promise<void> {
    const raw = this.config()[name];
    if (!raw?.url || !this.host.secrets) throw new Error(`"${name}" has no sign-in.`);
    const cfg = this.expanded(raw), url = new URL(cfg.url!), key = ServerSignIn.key(name, cfg.url!);
    const callback = new Callback(name);
    const cancel = () => callback.fail(new Error('The sign-in was cancelled.'));
    signal.addEventListener('abort', cancel, { once: true });
    const timer = setTimeout(() => callback.fail(new Error('Nobody finished the sign-in in the browser.')), SIGN_IN_MS);
    try {
      const before = await new ServerSignIn(this.host.secrets, key).kept();
      await callback.open(before.redirect);
      const authProvider = new ServerSignIn(this.host.secrets, key, callback, page);
      // The old sign-in is what does not work any more.
      if (before.tokens) await authProvider.invalidateCredentials('tokens');
      const options = { requestInit: cfg.headers ? { headers: cfg.headers } : undefined, authProvider };
      for (const make of [() => new StreamableHTTPClientTransport(url, options), () => new SSEClientTransport(url, options)]) {
        const transport = make();
        const client = new Client({ name: 'openhub', version: '0.1.0' }, { capabilities: {} });
        try {
          await withTimeout(client.connect(transport), CONNECT_TIMEOUT_MS, `"${name}" did not answer.`);
          await client.close();
          break;
        } catch (err) {
          if (err instanceof UnauthorizedError) {
            await transport.finishAuth(await callback.code);
            break;
          }
          if (transport instanceof SSEClientTransport) throw err;
        } finally {
          await transport.close().catch(() => undefined);
        }
      }
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      callback.close();
    }
    await this.reconnect(name);
  }

  /** Connect a server again now. Throws with the reason when it does not. */
  async reconnect(name: string): Promise<void> {
    await this.sync();
    const conn = this.connections.get(name);
    if (!conn || conn.config.enabled === false) return;
    await this.disconnect(name);
    await this.connect(name, conn);
    if (conn.status !== 'connected') throw new Error(conn.error ?? 'It did not connect.');
  }

  private async disconnect(name: string): Promise<void> {
    const conn = this.connections.get(name);
    if (!conn) return;
    await conn.connecting?.catch(() => undefined);
    const client = conn.client;
    conn.client = undefined;
    conn.tools = [];
    await client?.close().catch(() => undefined);
  }

  /** Whether the user lets this tool run without asking, because its server says that it only reads. */
  readsFreely(tool: McpTool): boolean {
    return tool.readOnly === true && this.config()[tool.server]?.readOnlyWithoutAsking === true;
  }

  async setReadOnlyFree(name: string, on: boolean): Promise<void> {
    await this.host.writeReadOnly?.(name, on);
    this.emitter.fire();
  }

  list(): McpServerInfo[] {
    const config = this.config();
    return Object.entries(config)
      .map(([name, cfg]) => {
        const conn = this.connections.get(name);
        const enabled = cfg.enabled !== false;
        return {
          name,
          enabled,
          status: !enabled ? ('disabled' as const) : (conn?.status ?? 'connecting'),
          error: conn?.error,
          toolCount: conn?.status === 'connected' ? conn.tools.length : undefined,
          readOnlyTools: conn?.status === 'connected' ? conn.tools.filter((t) => t.readOnly).length : undefined,
          readOnlyFree: cfg.readOnlyWithoutAsking === true,
          transport: cfg.url ? ('http' as const) : ('stdio' as const),
          source: 'settings',
          canToggle: true,
        };
      })
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  async setEnabled(name: string, enabled: boolean): Promise<void> {
    await this.host.writeEnabled(name, enabled);
    await this.sync();
  }

  /** Tools of every connected server, and OpenHub's own while they are offered. */
  async tools(): Promise<McpTool[]> {
    await this.sync();
    return this.readyTools();
  }

  /** The tools that are there now, without looking after the servers. */
  private readyTools(): McpTool[] {
    return [...[...this.connections.values()].flatMap((c) => (c.status === 'connected' ? c.tools : [])), ...this.builtinTools()];
  }

  private readonly toolOrder = new ToolOrder();

  /** How long a message waits for a server's first start (the tests shorten it). */
  readyWaitMs = READY_WAIT_MS;

  /**
   * The tools for one reply. A message does not wait for a server that hangs: it goes on with
   * what is ready after `readyWaitMs`, and at once when the ones missing could not be started
   * last time either, or have kept a message waiting before.
   */
  async toolsForTurn(sessionId?: string): Promise<TurnTools> {
    let done = false;
    const syncing = this.sync()
      .catch((err) => this.host.log.warn(`MCP servers: ${errorMessage(err)}`))
      .then(() => void (done = true));
    await new Promise((r) => setImmediate(r));
    const starting = [...this.connections.values()].filter((c) => c.connecting);
    const worthIt = starting.filter((c) => !c.unwell);
    // Nothing starting yet though `sync` is not done: it is closing a server whose settings changed.
    if (!done && (worthIt.length > 0 || starting.length === 0)) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      const limit = new Promise<void>((r) => (timer = setTimeout(r, this.readyWaitMs)));
      await Promise.race([worthIt.length ? Promise.all(worthIt.map((c) => c.connecting)) : syncing, limit]);
      clearTimeout(timer);
      for (const c of worthIt) if (c.connecting) c.unwell = true;
    }
    return new TurnTools(this.readyTools(), () => this.readyTools(), this.missing(), sessionId ? this.toolOrder.of(sessionId) : undefined);
  }

  /** Servers that are switched on but whose tools are not there, and why. */
  private missing(): MissingServer[] {
    return this.list()
      .filter((s) => s.status === 'connecting' || s.status === 'failed' || s.status === 'needs_auth')
      .map((s) => ({ name: s.name, starting: s.status === 'connecting', error: s.status === 'needs_auth' ? 'the user has to sign in to it first, in the MCP servers panel (/mcp)' : s.error }));
  }

  /**
   * A server asks for input (`elicitation/create`). The stdio transport does not say which call
   * it belongs to, so it goes to the latest call on that server that can ask (`call` with
   * `elicit`); with none running, or a request that cannot be drawn as a form, it is declined.
   */
  private async elicit(server: string, conn: Connection, params: Record<string, unknown>): Promise<{ action: FormReply['action']; content?: FormReply['content'] }> {
    const asker = conn.asking.at(-1);
    if (params.mode !== undefined && params.mode !== 'form') {
      this.host.log.info(`MCP server "${server}" asked for input of a kind the chat cannot show (${String(params.mode)}); declined.`);
      return { action: 'decline' };
    }
    const form = formRequest(server, params, asker?.callId);
    if (!asker || !form) {
      this.host.log.info(`MCP server "${server}" asked for input ${asker ? 'in a form the chat cannot draw' : 'while none of its tool calls was running'}; declined.`);
      return { action: 'decline' };
    }
    const reply = await asker.elicit(form);
    this.host.log.info(`MCP server "${server}" asked for input: ${reply.action}.`);
    return reply.action === 'accept' ? { action: 'accept', content: reply.content ?? {} } : { action: reply.action };
  }

  /**
   * Run a tool. With `elicit`, a request for input from the server while the call runs is
   * shown to the user through it; without, it is declined. While the user fills in a form the
   * call's own timeout does not run out (it is reset by the server's progress, and a form waits
   * until the turn stops).
   */
  async call(tool: McpTool, args: unknown, signal?: AbortSignal, elicit?: Elicit, callId?: string, caller?: { engine: EngineId; sessionId?: string }): Promise<{ text: string; isError: boolean; images?: ToolImage[]; picture?: { mime: string; data: string } }> {
    const builtin = tool.builtin ? this.builtins.find((b) => b.server === tool.server && b.tools.some((t) => t.name === tool.tool)) : undefined;
    if (builtin) {
      if (!builtin.active(tool.tool)) return { text: builtin.inactive ?? 'This tool is not available any more.', isError: true };
      const { image, ...answer } = await builtin.call(caller ?? { engine: 'direct' }, tool.tool, (args ?? {}) as Record<string, unknown>, signal ?? new AbortController().signal);
      return image ? { ...answer, images: toolImages.fromContent([{ type: 'image', data: image.data, mimeType: image.mime }]), picture: image } : answer;
    }
    const conn = this.connections.get(tool.server);
    if (!conn?.client) return { text: `MCP server "${tool.server}" is not connected.`, isError: true };
    // The call's own time limit (2 minutes) does not run while the user fills in a form.
    const limit = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const arm = () => (timer = setTimeout(() => limit.abort(new Error(`MCP server "${tool.server}" did not answer within ${CALL_TIMEOUT_MS / 1000}s.`)), CALL_TIMEOUT_MS));
    const asker: Asker | undefined = elicit
      ? {
          callId,
          elicit: async (form) => {
            clearTimeout(timer);
            try {
              return await elicit(form);
            } finally {
              arm();
            }
          },
        }
      : undefined;
    if (asker) conn.asking.push(asker);
    let result: Awaited<ReturnType<Client['callTool']>>;
    arm();
    try {
      const both = signal ? AbortSignal.any([signal, limit.signal]) : limit.signal;
      result = await conn.client.callTool({ name: tool.tool, arguments: (args ?? {}) as Record<string, unknown> }, undefined, { signal: both, timeout: 24 * 3600_000 });
      if (limit.signal.aborted) throw limit.signal.reason;
    } catch (err) {
      // The sign-in ended while the server was in use.
      if (refusedSignIn(err) && !ownToken(conn.config)) {
        await this.disconnect(tool.server);
        conn.status = 'needs_auth';
        conn.error = errorMessage(err);
        this.emitter.fire();
        return { text: `The sign-in to "${tool.server}" has ended. The user has to sign in again, in the MCP servers panel (/mcp).`, isError: true };
      }
      throw limit.signal.aborted && !signal?.aborted ? limit.signal.reason : err;
    } finally {
      clearTimeout(timer);
      if (asker) conn.asking.splice(conn.asking.indexOf(asker), 1);
    }
    const content = (result.content ?? []) as { type: string; text?: string; resource?: { text?: string; uri?: string } }[];
    const text = content
      .map((c) => (c.type === 'text' ? (c.text ?? '') : c.type === 'resource' ? (c.resource?.text ?? c.resource?.uri ?? '') : `[${c.type}]`))
      .join('\n')
      .trim();
    return { text: text || (result.structuredContent ? JSON.stringify(result.structuredContent) : '(no output)'), isError: result.isError === true, images: toolImages.fromContent(content) };
  }

  async dispose(): Promise<void> {
    await Promise.all([...this.connections.keys()].map((n) => this.disconnect(n)));
    this.connections.clear();
    this.emitter.dispose();
  }
}

/** The server answered 401: it wants a sign-in, or the one it was given has ended. */
const refusedSignIn = (err: unknown): boolean => err instanceof UnauthorizedError || (err as { code?: unknown } | undefined)?.code === 401;
const ownToken = (cfg: McpServerConfig): boolean => Object.keys(cfg.headers ?? {}).some((k) => k.toLowerCase() === 'authorization');

function fingerprint(cfg: McpServerConfig): string {
  const { enabled: _enabled, readOnlyWithoutAsking: _free, ...rest } = cfg;
  return JSON.stringify(rest);
}

/** Provider tool names must match ^[a-zA-Z0-9_-]{1,64}$. */
export function exposedName(server: string, tool: string): string {
  const clean = (s: string) => s.replace(/[^a-zA-Z0-9_-]/g, '_');
  return `${clean(server)}__${clean(tool)}`.slice(0, 64);
}

function withTimeout<T>(promise: Promise<T>, ms: number, message: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}
