import { createHash } from 'node:crypto';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { killTree, spawnCli } from '../../core/process';
import { LineSplitter } from '../../core/sse';

/**
 * One `grok agent stdio` process: the Agent Client Protocol (JSON-RPC, one message per line) on its
 * stdin and stdout, with xAI's own methods under `_x.ai/` (seen with Grok 1.0.122). It holds many
 * conversations at once and stays open between messages.
 *
 * What it is started with (sign-in, hooks) cannot change while it runs: another launch means a new
 * process (`grokKey`). One that is replaced while a reply runs on it ends when that reply is over.
 */
export interface GrokSpec {
  exe: string;
  /** Options of `grok agent`, before `stdio`. */
  args: string[];
  env: NodeJS.ProcessEnv;
  cwd: string;
  /** Which way to sign in: the user's own login, or the API key in `env`. */
  auth: 'login' | 'key';
}

export type Params = Record<string, unknown>;
export type GrokListener = (method: string, params: Params) => void;
/** Answers a request of Grok; undefined refuses it. `signal`: nobody waits for the answer any more. */
export type GrokAnswerer = (method: string, params: Params, signal: AbortSignal) => Promise<unknown>;

/** The digest, so that a key in the environment is not kept in a second place. */
export function grokKey(s: GrokSpec): string {
  const env = Object.keys(s.env).sort().map((k) => [k, s.env[k]]);
  return createHash('sha256').update(JSON.stringify([s.exe, s.args, env, s.cwd, s.auth])).digest('hex');
}

/** Grok answered with an error: it did not do what was asked. */
export class GrokRpcError extends Error {
  constructor(message: string, readonly code: number | undefined) {
    super(message);
  }
}
/** The process ended, or did not answer in time. */
export class GrokGoneError extends Error {
  constructor(message: string, readonly stderr: string) {
    super(message);
  }
}
/** Nobody is signed in. */
export class GrokSignInError extends Error {}

export interface GrokModel {
  modelId: string;
  name?: string;
  description?: string;
  _meta?: { totalContextTokens?: number; supportsReasoningEffort?: boolean; reasoningEffort?: string; reasoningEfforts?: { id?: string; value?: string; description?: string; default?: boolean }[] };
}
export interface GrokModels {
  currentModelId?: string;
  availableModels?: GrokModel[];
}

const HANDSHAKE_MS = 30_000;
const END_GRACE_MS = 1500;
/** An unused process ends after this long, like Codex's and Claude Code's. */
export const GROK_IDLE_MS = 10 * 60_000;

/** Grok's reason, without the lines for its own bug reports (model, sign-in, version) that follow it. */
function reasonOf(error: { message?: string; data?: unknown }): string {
  const said = typeof error.data === 'string' ? error.data : (error.data as { message?: unknown } | undefined)?.message;
  return (typeof said === 'string' && said.split(/\n\s*\n/)[0].trim()) || error.message || 'Grok refused the request.';
}

export class GrokServer {
  readonly key: string;
  /** Resolves once Grok is signed in; rejects with `GrokSignInError` when nobody is. */
  readonly ready: Promise<void>;
  /** The models, as Grok said them last. */
  models: GrokModels | undefined;
  private users = 0;
  private retired = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly closed: Promise<void>;
  private gone: GrokGoneError | undefined;
  private ending: Promise<void> | undefined;
  private stderr = '';
  private seq = 0;
  private readonly waiting = new Map<number, { resolve(r: unknown): void; reject(e: Error): void }>();
  private readonly listeners = new Set<GrokListener>();
  private readonly goneListeners = new Set<(e: GrokGoneError) => void>();
  /** Conversations whose MCP servers have connected, or failed to. */
  private readonly mcpUp = new Set<string>();
  private readonly mcpWaiting = new Map<string, () => void>();
  private readonly asked = new Map<number | string, { stop: AbortController; session: unknown }>();

  constructor(private readonly spec: GrokSpec, private readonly opts: { log(line: string): void; answer?: GrokAnswerer; idleMs?: number }) {
    this.key = grokKey(spec);
    this.child = spawnCli(spec.exe, ['agent', '--no-leader', ...spec.args, 'stdio'], { cwd: spec.cwd, env: spec.env });
    const out = new LineSplitter();
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (d: string) => out.push(d).forEach((l) => this.onLine(l)));
    this.child.stderr.on('data', (d: string) => (this.stderr = (this.stderr + d).slice(-8000)));
    this.child.stdin.on('error', () => undefined);
    this.closed = new Promise((resolve) => {
      const done = (code: number | null) => {
        if (this.gone) return;
        this.gone = new GrokGoneError(`Grok exited (code ${code ?? '?'}) before finishing.`, this.stderr);
        clearTimeout(this.idle);
        for (const w of this.waiting.values()) w.reject(this.gone);
        this.waiting.clear();
        for (const a of this.asked.values()) a.stop.abort();
        this.asked.clear();
        for (const f of [...this.goneListeners]) f(this.gone);
        resolve();
      };
      this.child.on('error', (err) => {
        this.stderr = (this.stderr + String(err)).slice(-8000);
        done(null);
      });
      this.child.on('close', done);
      // `close` waits for the pipes, which a program Grok started may hold on to.
      this.child.on('exit', (code) => setTimeout(() => done(code), 500).unref());
    });
    this.ready = this.handshake();
    this.ready.catch(() => undefined);
  }

  get alive(): boolean {
    return !this.gone && !this.ending;
  }
  get usable(): boolean {
    return this.alive && !this.retired;
  }
  get busy(): boolean {
    return this.users > 0;
  }
  get pid(): number | undefined {
    return this.child.pid;
  }

  private async handshake(): Promise<void> {
    const r = await this.request<{ authMethods?: { id?: string }[]; _meta?: { defaultAuthMethodId?: string | null; modelState?: GrokModels } }>('initialize', { protocolVersion: 1, clientCapabilities: {} }, HANDSHAKE_MS);
    this.models ??= r._meta?.modelState;
    const ids = (r.authMethods ?? []).map((m) => m.id);
    // Without a login Grok still offers `grok.com`; choosing that here would open a browser nobody asked for.
    const own = r._meta?.defaultAuthMethodId ?? undefined;
    const method = this.spec.auth === 'key' ? (ids.includes(KEY_METHOD) ? KEY_METHOD : undefined) : own === KEY_METHOD ? undefined : own;
    if (!method) throw new GrokSignInError(this.spec.auth === 'key' ? 'Grok did not take the API key.' : 'Grok is not signed in.');
    await this.request('authenticate', { methodId: method }, HANDSHAKE_MS);
  }

  private write(msg: unknown): void {
    if (!this.gone) this.child.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  request<T = Params>(method: string, params: Params, timeoutMs?: number): Promise<T> {
    if (this.gone) return Promise.reject(this.gone);
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs ? setTimeout(() => settle(() => reject(new GrokGoneError(`Grok did not answer ${method} within ${Math.round(timeoutMs / 1000)} seconds.`, this.stderr))), timeoutMs) : undefined;
      const settle = (then: () => void) => {
        clearTimeout(timer);
        this.waiting.delete(id);
        then();
      };
      this.waiting.set(id, { resolve: (r) => settle(() => resolve(r as T)), reject: (e) => settle(() => reject(e)) });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }

  notify(method: string, params: Params): void {
    this.write({ jsonrpc: '2.0', method, params });
  }

  /** The conversation is closed: opened again, its MCP servers start again. */
  forget(sessionId: string): void {
    this.mcpUp.delete(sessionId);
  }

  /**
   * Wait for the MCP servers of a conversation that was just opened. A message that arrives before
   * them is answered without their tools, with a note to the model not to use them. Not for long:
   * one server may take a minute to download.
   */
  async mcpReady(sessionId: string, signal: AbortSignal, timeoutMs = MCP_WAIT_MS): Promise<void> {
    if (this.mcpUp.has(sessionId) || signal.aborted || this.gone) return;
    await new Promise<void>((resolve) => {
      const done = () => {
        clearTimeout(timer);
        signal.removeEventListener('abort', done);
        this.goneListeners.delete(done);
        this.mcpWaiting.delete(sessionId);
        resolve();
      };
      const timer = setTimeout(done, timeoutMs);
      signal.addEventListener('abort', done);
      this.goneListeners.add(done);
      this.mcpWaiting.set(sessionId, done);
    });
  }

  listen(listener: GrokListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onGone(listener: (e: GrokGoneError) => void): () => void {
    if (this.gone) listener(this.gone);
    else this.goneListeners.add(listener);
    return () => this.goneListeners.delete(listener);
  }

  private onLine(line: string): void {
    const t = line.trim();
    if (!t) return;
    let msg: { id?: number | string; method?: string; params?: Params; result?: unknown; error?: { code?: number; message?: string; data?: unknown } };
    try {
      msg = JSON.parse(t) as typeof msg;
    } catch {
      this.opts.log(t);
      return;
    }
    if (typeof msg.method === 'string') {
      const params = msg.params ?? {};
      if (msg.id !== undefined) return void this.answer(msg.id, msg.method, params);
      if (msg.method === '_x.ai/models/update') this.models = params as GrokModels;
      if (msg.method === '_x.ai/mcp_initialized' && typeof params.sessionId === 'string') {
        this.mcpUp.add(params.sessionId);
        this.mcpWaiting.get(params.sessionId)?.();
      }
      for (const l of [...this.listeners]) l(msg.method, params);
      return;
    }
    const w = typeof msg.id === 'number' ? this.waiting.get(msg.id) : undefined;
    if (!w) return;
    if (msg.error) w.reject(new GrokRpcError(reasonOf(msg.error), msg.error.code));
    else w.resolve(msg.result);
  }

  private async answer(id: number | string, method: string, params: Params): Promise<void> {
    const stop = new AbortController();
    this.asked.set(id, { stop, session: params.sessionId });
    const result = await this.opts.answer?.(method, params, stop.signal).catch((err: unknown) => void this.opts.log(`${method}: ${err instanceof Error ? err.message : String(err)}`));
    if (stop.signal.aborted && this.gone) return;
    this.asked.delete(id);
    if (result === undefined) this.write({ jsonrpc: '2.0', id, error: { code: -32601, message: 'OpenHub does not pass this request on.' } });
    else this.write({ jsonrpc: '2.0', id, result });
  }

  hold(): void {
    this.users++;
    clearTimeout(this.idle);
  }
  release(): void {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0 || !this.alive) return;
    if (this.retired) return void this.end();
    this.idle = setTimeout(() => void this.end(), this.opts.idleMs ?? GROK_IDLE_MS);
    this.idle.unref?.();
  }
  /** Take no more replies, and end as soon as none is running. */
  retire(): void {
    this.retired = true;
    if (this.users === 0) void this.end();
  }

  end(): Promise<void> {
    this.ending ??= (async () => {
      clearTimeout(this.idle);
      if (this.gone) return;
      try {
        this.child.stdin.end();
      } catch {
        /* already closed */
      }
      const timer = setTimeout(() => killTree(this.child), END_GRACE_MS);
      let cap: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([this.closed, new Promise<void>((r) => (cap = setTimeout(r, END_GRACE_MS + 3000)))]);
      clearTimeout(cap);
      clearTimeout(timer);
    })();
    return this.ending;
  }
}

const KEY_METHOD = 'xai.api_key';
const MCP_WAIT_MS = 5000;
