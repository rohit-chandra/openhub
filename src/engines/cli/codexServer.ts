import { createHash } from 'node:crypto';
import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import { killTree, spawnCli } from '../../core/process';
import { LineSplitter } from '../../core/sse';

/**
 * One `codex app-server` process: JSON-RPC, one message per line, on its stdin and stdout.
 *
 * `codex exec --json` reports a message only once it is complete. The app-server reports every
 * piece as the model writes it, and it stays open: the next message needs no new process. The
 * protocol is what `codex app-server generate-ts` prints (0.179).
 *
 * A conversation is loaded for one reply and closed after it (`closeThread`). While it is loaded
 * Codex locks it, and `codex resume` in a terminal would be refused; closing it also ends its MCP
 * servers and the commands it left running, and the next message reads the project's
 * instructions and what a terminal added, all as with a `codex exec` run per message.
 *
 * What the process is started with (sign-in, MCP servers, sandbox, user config) cannot change
 * while it runs, so a change of any of them means a new process (`serverKey`). A process that is
 * replaced while a reply runs on it ends when that reply is over.
 */

export interface ServerSpec {
  exe: string;
  /** `-c` overrides, the same ones a `codex exec` run gets. */
  args: string[];
  env: NodeJS.ProcessEnv;
  cwd?: string;
  /** State of the files Codex reads when it starts (`stampFiles`). */
  stamp: string;
}

/** A fingerprint of a launch: a running process takes the next message only when it is the same. */
export function serverKey(spec: ServerSpec): string {
  const env = Object.keys(spec.env)
    .sort()
    .map((k) => [k, spec.env[k]]);
  // A digest, so the API key in the environment is not kept in a second place.
  return createHash('sha256').update(JSON.stringify([spec.exe, spec.args, env, spec.cwd, spec.stamp])).digest('hex');
}

/** The server answered a request with an error: it did not do what was asked. */
export class CodexRpcError extends Error {
  constructor(message: string, readonly code: number | undefined) {
    super(message);
  }
}

/** The process ended (or did not answer in time): whether it did what was asked is not known. */
export class CodexGoneError extends Error {
  constructor(message: string, readonly exitCode: number | null, readonly stderr: string) {
    super(message);
  }
}

export type Params = Record<string, unknown>;
/** Answers a request of Codex; undefined refuses it. `signal`: Codex does not wait for the answer any more. */
export type RequestAnswerer = (method: string, params: Params, signal: AbortSignal) => Promise<unknown>;
export type NotificationListener = (method: string, params: Params) => void;

const HANDSHAKE_MS = 20_000;
/** How long the process may take to end by itself once its stdin is closed. */
const END_GRACE_MS = 1500;
/** An unused process ends after this long, like a kept Claude Code process. */
export const SERVER_IDLE_MS = 10 * 60_000;
/** How long Codex may take to let go of a conversation. */
const CLOSE_MS = 1000;

export class CodexServer {
  readonly key: string;
  /** Resolves after the handshake; rejects when the process does not speak the protocol. */
  readonly ready: Promise<void>;
  /** Replies running on this process. */
  private users = 0;
  private retired = false;
  private idle: ReturnType<typeof setTimeout> | undefined;
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly closed: Promise<void>;
  private gone: CodexGoneError | undefined;
  private ending: Promise<void> | undefined;
  private stderr = '';
  private seq = 0;
  private readonly waiting = new Map<number, { resolve(result: unknown): void; reject(err: Error): void }>();
  private readonly listeners = new Set<NotificationListener>();
  private readonly goneListeners = new Set<(err: CodexGoneError) => void>();

  /** Requests of Codex that wait for an answer. */
  private readonly asked = new Map<number | string, AbortController>();

  constructor(spec: ServerSpec, private readonly opts: { version: string; log(line: string): void; idleMs?: number; answer?: RequestAnswerer }) {
    this.key = serverKey(spec);
    // Without the delay of 0 a closed conversation stays loaded, and locked, for a long while.
    this.child = spawnCli(spec.exe, ['app-server', ...spec.args, '-c', 'thread_unload_delay_secs=0'], { cwd: spec.cwd, env: spec.env });
    const out = new LineSplitter();
    this.child.stdout.setEncoding('utf8');
    this.child.stderr.setEncoding('utf8');
    this.child.stdout.on('data', (d: string) => out.push(d).forEach((l) => this.onLine(l)));
    this.child.stderr.on('data', (d: string) => (this.stderr = (this.stderr + d).slice(-8000)));
    this.child.stdin.on('error', () => undefined);
    this.closed = new Promise((resolve) => {
      const done = (code: number | null) => {
        if (this.gone) return;
        this.gone = new CodexGoneError(`Codex exited (code ${code ?? '?'}) before finishing.`, code, this.stderr);
        if (this.idle) clearTimeout(this.idle);
        for (const w of this.waiting.values()) w.reject(this.gone);
        this.waiting.clear();
        for (const a of this.asked.values()) a.abort();
        this.asked.clear();
        for (const f of [...this.goneListeners]) f(this.gone);
        resolve();
      };
      this.child.on('error', (err) => {
        this.stderr = (this.stderr + String(err)).slice(-8000);
        done(null);
      });
      this.child.on('close', done);
      // `close` waits for the pipes, which a program Codex started may hold on to after Codex itself has ended.
      this.child.on('exit', (code) => setTimeout(() => done(code), 500).unref());
    });
    this.ready = this.handshake();
    // A caller that stopped waiting must not turn a failed start into an unhandled rejection.
    this.ready.catch(() => undefined);
  }

  get alive(): boolean {
    return !this.gone && !this.ending;
  }

  /** Whether another reply can be started on this process. */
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
    // `experimentalApi` is only for `thread/backgroundTerminals/clean`.
    await this.request('initialize', { clientInfo: { name: 'opencode_hub', title: 'OpenHub', version: this.opts.version }, capabilities: { experimentalApi: true, requestAttestation: false } }, HANDSHAKE_MS);
    this.write({ jsonrpc: '2.0', method: 'initialized' });
  }

  private write(msg: unknown): void {
    if (!this.gone) this.child.stdin.write(`${JSON.stringify(msg)}\n`);
  }

  request<T = Params>(method: string, params: Params, timeoutMs?: number): Promise<T> {
    if (this.gone) return Promise.reject(this.gone);
    const id = ++this.seq;
    return new Promise<T>((resolve, reject) => {
      const timer = timeoutMs ? setTimeout(() => settle(() => reject(new CodexGoneError(`Codex did not answer ${method} within ${Math.round(timeoutMs / 1000)} seconds.`, null, this.stderr))), timeoutMs) : undefined;
      const settle = (then: () => void) => {
        if (timer) clearTimeout(timer);
        this.waiting.delete(id);
        then();
      };
      this.waiting.set(id, { resolve: (r) => settle(() => resolve(r as T)), reject: (e) => settle(() => reject(e)) });
      this.write({ jsonrpc: '2.0', id, method, params });
    });
  }

  /** Let go of a conversation. A Codex that does not do it is not used again, and ends after its last reply. */
  async closeThread(threadId: string): Promise<void> {
    if (!this.alive) return;
    let stop: () => void = () => undefined;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const closed = new Promise<boolean>((resolve) => {
      const ends = [this.listen((method, p) => method === 'thread/closed' && p.threadId === threadId && resolve(true)), this.onGone(() => resolve(true))];
      timer = setTimeout(() => resolve(false), CLOSE_MS);
      stop = () => ends.forEach((f) => f());
      this.request('thread/unsubscribe', { threadId }).catch(() => resolve(false));
    });
    const done = await closed;
    clearTimeout(timer);
    stop();
    if (!done) this.retire();
  }

  /** Every notification of the process, whichever conversation it is about. Returns how to stop listening. */
  listen(listener: NotificationListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Called when the process has ended, at once when it already has. */
  onGone(listener: (err: CodexGoneError) => void): () => void {
    if (this.gone) listener(this.gone);
    else this.goneListeners.add(listener);
    return () => this.goneListeners.delete(listener);
  }

  private onLine(line: string): void {
    const t = line.trim();
    if (!t) return;
    let msg: { id?: number | string; method?: string; params?: Params; result?: unknown; error?: { code?: number; message?: string } };
    try {
      msg = JSON.parse(t) as typeof msg;
    } catch {
      this.opts.log(t);
      return;
    }
    if (typeof msg.method === 'string') {
      if (msg.id !== undefined) return void this.answer(msg.id, msg.method, msg.params ?? {});
      // Codex stopped waiting (the turn was interrupted), or heard our own answer.
      if (msg.method === 'serverRequest/resolved') this.settle(msg.params?.requestId as number | string);
      for (const l of [...this.listeners]) l(msg.method, msg.params ?? {});
      return;
    }
    const w = typeof msg.id === 'number' ? this.waiting.get(msg.id) : undefined;
    if (!w) return;
    if (msg.error) w.reject(new CodexRpcError(msg.error.message ?? 'Codex refused the request.', msg.error.code));
    else w.resolve(msg.result);
  }

  private settle(id: number | string): void {
    this.asked.get(id)?.abort();
    this.asked.delete(id);
  }

  /** Codex asks for something: to run a command outside its sandbox, to call an MCP tool. The engine asks the user (`codexApprovals.ts`). */
  private async answer(id: number | string, method: string, params: Params): Promise<void> {
    const waiting = new AbortController();
    this.asked.set(id, waiting);
    const result = await this.opts.answer?.(method, params, waiting.signal).catch((err: unknown) => void this.opts.log(`${method}: ${err instanceof Error ? err.message : String(err)}`));
    if (waiting.signal.aborted) return;
    this.asked.delete(id);
    if (result === undefined) this.refuse(id, method);
    else this.write({ jsonrpc: '2.0', id, result });
  }

  /** Nobody can be asked, or the chat has nothing to show for it (a form of an MCP server): the answer is no, as with `codex exec`. */
  private refuse(id: number | string, method: string): void {
    this.opts.log(`refused ${method}`);
    if (method === 'mcpServer/elicitation/request') this.write({ jsonrpc: '2.0', id, result: { action: 'cancel', content: null, _meta: null } });
    else this.write({ jsonrpc: '2.0', id, error: { code: -32000, message: 'OpenHub does not pass this request on.' } });
  }

  /** A reply starts using the process. */
  hold(): void {
    this.users++;
    if (this.idle) clearTimeout(this.idle);
    this.idle = undefined;
  }

  /** The reply is over. The process then waits for the next one, or ends when it was retired. */
  release(): void {
    this.users = Math.max(0, this.users - 1);
    if (this.users > 0 || !this.alive) return;
    if (this.retired) return void this.end();
    this.idle = setTimeout(() => void this.end(), this.opts.idleMs ?? SERVER_IDLE_MS);
    this.idle.unref?.();
  }

  /** Take no more replies, and end as soon as none is running. */
  retire(): void {
    this.retired = true;
    if (this.users === 0) void this.end();
  }

  /**
   * End the process: closing its stdin makes Codex stop its MCP servers and commands and exit.
   * One that does not is killed with its children.
   */
  end(): Promise<void> {
    this.ending ??= (async () => {
      if (this.idle) clearTimeout(this.idle);
      if (this.gone) return;
      try {
        this.child.stdin.end();
      } catch {
        /* already closed */
      }
      const timer = setTimeout(() => killTree(this.child), END_GRACE_MS);
      // On Windows a program Codex started can keep the pipes open after Codex itself is gone: do not wait for it for ever.
      let cap: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([this.closed, new Promise<void>((r) => (cap = setTimeout(r, END_GRACE_MS + 3000)))]);
      clearTimeout(cap);
      clearTimeout(timer);
    })();
    return this.ending;
  }
}
