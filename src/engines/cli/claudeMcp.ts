import type { ChildProcessWithoutNullStreams } from 'node:child_process';
import net from 'node:net';
import { EngineError } from '../../core/engine';
import { LineSplitter } from '../../core/sse';
import { killTree, spawnCli } from '../../core/process';

/** A server as Claude Code's `mcp_status` describes it. */
export interface ClaudeMcpStatus {
  name: string;
  /** `connected`, `pending`, `failed`, `needs-auth`, `disabled`. */
  status: string;
  error?: string;
}

/** Something that answers Claude Code's control requests: a process kept for a chat. */
interface Asks {
  request(request: Record<string, unknown>, timeoutMs?: number): Promise<Record<string, unknown> | undefined>;
}

interface DeskHost {
  launch(): Promise<{ exe: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }>;
  /** The processes kept for chats: they connect again after a sign-in. */
  kept(): Asks[];
  log(message: string): void;
  seen(servers: ClaudeMcpStatus[]): void;
}

/** Claude Code gives a server 30 seconds to start. */
const SETTLE_MS = 40_000;
/** The process of its own ends this long after it was last needed. */
const REST_MS = 45_000;
const SIGN_IN_MS = 10 * 60_000;
/** The browser came back this long ago and the server still wants a sign-in: Claude Code gave up, and says so only in its own log. */
const GAVE_UP_MS = 8000;
const sleep = (ms: number) => new Promise<void>((r) => void setTimeout(r, ms));
const listOf = (r: Record<string, unknown> | undefined): ClaudeMcpStatus[] | undefined => (Array.isArray(r?.mcpServers) ? (r.mcpServers as ClaudeMcpStatus[]).map((s) => ({ name: String(s.name), status: String(s.status), ...(s.error ? { error: String(s.error) } : {}) })) : undefined);

/** Whether Claude Code still waits for the browser: it listens at the address the page sends it back to until then. */
function waits(authUrl: string | undefined): Promise<boolean> {
  const back = authUrl && URL.canParse(authUrl) ? new URL(authUrl).searchParams.get('redirect_uri') : undefined;
  const url = back && URL.canParse(back) ? new URL(back) : undefined;
  if (!url?.port || !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) return Promise.resolve(true);
  return new Promise((resolve) => {
    const s = net.connect({ port: Number(url.port), host: url.hostname.replace(/[[\]]/g, '') });
    const end = (open: boolean) => (s.destroy(), resolve(open));
    s.once('connect', () => end(true)).once('error', () => end(false)).setTimeout(2000, () => end(true));
  });
}

/** A `claude` that is asked about its servers and never given a message, so nothing goes to a model and it costs nothing. */
class Probe {
  private readonly child: ChildProcessWithoutNullStreams;
  private readonly asks = new Map<string, (r: { ok: boolean; response: Record<string, unknown>; error?: string }) => void>();
  private seq = 0;
  private stderr = '';
  gone = false;

  constructor(spec: { exe: string; args: string[]; cwd: string; env: NodeJS.ProcessEnv }) {
    this.child = spawnCli(spec.exe, ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--no-session-persistence', ...spec.args], { cwd: spec.cwd, env: spec.env });
    const lines = new LineSplitter();
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (d: string) => lines.push(d).forEach((l) => this.onLine(l)));
    this.child.stderr.on('data', (d: Buffer) => (this.stderr = (this.stderr + d.toString()).slice(-2000)));
    this.child.stdin.on('error', () => undefined);
    const over = () => {
      this.gone = true;
      for (const done of [...this.asks.values()]) done({ ok: false, response: {}, error: this.stderr.trim().slice(-300) || 'Claude Code ended.' });
    };
    this.child.on('error', (err) => ((this.stderr += String(err)), over()));
    this.child.on('exit', over);
  }

  private onLine(line: string): void {
    let ev: { type?: string; response?: { subtype?: string; request_id?: string; response?: Record<string, unknown>; error?: string } };
    try {
      ev = JSON.parse(line) as typeof ev;
    } catch {
      return;
    }
    if (ev.type === 'control_response') this.asks.get(ev.response?.request_id ?? '')?.({ ok: ev.response?.subtype === 'success', response: ev.response?.response ?? {}, error: ev.response?.error });
  }

  ask(request: Record<string, unknown>, timeoutMs = 20_000): Promise<{ ok: boolean; response: Record<string, unknown>; error?: string }> {
    if (this.gone) return Promise.resolve({ ok: false, response: {}, error: 'Claude Code ended.' });
    const id = `ochub_mcp_${++this.seq}`;
    return new Promise((resolve) => {
      const timer = setTimeout(() => done({ ok: false, response: {}, error: 'Claude Code did not answer.' }), timeoutMs);
      const done = (r: { ok: boolean; response: Record<string, unknown>; error?: string }) => {
        clearTimeout(timer);
        this.asks.delete(id);
        resolve(r);
      };
      this.asks.set(id, done);
      this.child.stdin.write(`${JSON.stringify({ type: 'control_request', request_id: id, request })}\n`);
    });
  }

  async status(): Promise<ClaudeMcpStatus[] | undefined> {
    const r = await this.ask({ subtype: 'mcp_status' });
    return r.ok ? listOf(r.response) : undefined;
  }

  end(): void {
    if (this.gone) return;
    this.child.stdin.end();
    setTimeout(() => !this.gone && killTree(this.child), 1500).unref();
  }
}

/** Claude Code's MCP servers: how they stand now, signing in, connecting again. One process of its own does it, only while it is needed. */
export class ClaudeMcpDesk {
  private probe: Promise<Probe> | undefined;
  private rest: ReturnType<typeof setTimeout> | undefined;
  /** Sign-ins that wait for the browser: the page comes back to this very process. */
  private signing = 0;
  private closed = false;
  /** The servers are being asked now. */
  looking = false;

  constructor(private readonly host: DeskHost) {}

  private async open(): Promise<Probe> {
    clearTimeout(this.rest);
    const there = await this.probe?.catch(() => undefined);
    if (there && !there.gone) return there;
    this.probe = (async () => {
      const probe = new Probe(await this.host.launch());
      const hello = await probe.ask({ subtype: 'initialize' }, 60_000);
      if (!hello.ok) {
        probe.end();
        throw new EngineError(`Claude Code could not be asked about its MCP servers: ${hello.error ?? 'no answer'}`);
      }
      return probe;
    })();
    this.probe.catch(() => (this.probe = undefined));
    return this.probe;
  }

  private done(): void {
    clearTimeout(this.rest);
    if (this.signing) return;
    this.rest = setTimeout(() => void this.stop(), this.closed ? 0 : REST_MS);
    this.rest.unref();
  }

  private async stop(): Promise<void> {
    const probe = this.probe;
    this.probe = undefined;
    (await probe?.catch(() => undefined))?.end();
  }

  /** Ask until every server has settled; each change is passed on. */
  look(): void {
    if (this.looking || this.closed) return;
    this.looking = true;
    void (async () => {
      try {
        const probe = await this.open();
        await this.settle(() => probe.status(), probe);
      } catch (err) {
        this.host.log(err instanceof Error ? err.message : String(err));
      } finally {
        this.looking = false;
        this.done();
      }
    })();
  }

  private async settle(status: () => Promise<ClaudeMcpStatus[] | undefined>, probe?: Probe): Promise<void> {
    for (const until = Date.now() + SETTLE_MS; Date.now() < until && !this.closed && !probe?.gone; await sleep(700)) {
      const now = await status();
      if (!now) return;
      const waiting = now.some((s) => s.status === 'pending');
      if (!waiting && probe) this.looking = false;
      this.host.seen(now);
      if (!waiting) return;
    }
  }

  private following = new WeakSet<Asks>();
  /** A reply is over: the process that wrote it knows by now, or soon, how its servers did. */
  after(proc: Asks | undefined): void {
    if (!proc || this.following.has(proc)) return;
    this.following.add(proc);
    void this.settle(async () => listOf(await proc.request({ subtype: 'mcp_status' }))).catch(() => undefined).finally(() => this.following.delete(proc));
  }

  async signIn(name: string, page: (url: string) => void, signal: AbortSignal): Promise<void> {
    this.signing++;
    try {
      const probe = await this.open();
      const r = await probe.ask({ subtype: 'mcp_authenticate', serverName: name }, 60_000);
      if (!r.ok) throw new EngineError(r.error ?? 'Claude Code could not start the sign-in.');
      const authUrl = typeof r.response.authUrl === 'string' ? r.response.authUrl : undefined;
      if (authUrl) page(authUrl);
      let back = 0;
      // Claude Code connects the server again by itself once the browser came back.
      for (const until = Date.now() + SIGN_IN_MS; ; await sleep(1000)) {
        if (signal.aborted) throw new EngineError('The sign-in was cancelled.');
        if (Date.now() > until) throw new EngineError('Nobody finished the sign-in in the browser.');
        const now = await probe.status();
        if (!now) throw new EngineError('Claude Code ended before the sign-in was finished.');
        const mine = now.find((s) => s.name === name);
        if (mine?.status === 'connected') return this.again(name, now);
        if (mine?.status === 'failed') throw new EngineError(mine.error ?? 'The server did not connect after the sign-in.');
        if (await waits(authUrl)) continue;
        back ||= Date.now();
        if (Date.now() - back > GAVE_UP_MS) throw new EngineError(`Claude Code did not keep it.${process.platform === 'darwin' ? ' It needs your login keychain: unlock it in Keychain Access, then try again.' : ' Try again.'}`);
      }
    } finally {
      this.signing--;
      // A sign-in that was given up is still waited for by the CLI: a new process forgets it.
      if (signal.aborted && !this.signing) await this.stop();
      else this.done();
    }
  }

  async reconnect(name: string): Promise<void> {
    try {
      const probe = await this.open();
      const r = await probe.ask({ subtype: 'mcp_reconnect', serverName: name }, SETTLE_MS);
      const now = await probe.status();
      if (r.ok && now) return this.again(name, now);
      if (now) this.host.seen(now);
      if (!r.ok) throw new EngineError(r.error ?? 'It did not connect.');
    } finally {
      this.done();
    }
  }

  /** It works now: the processes kept for chats started without it and connect it too. */
  private again(name: string, now: ClaudeMcpStatus[]): void {
    this.host.seen(now);
    for (const p of this.host.kept()) void p.request({ subtype: 'mcp_reconnect', serverName: name }, SETTLE_MS);
  }

  async dispose(): Promise<void> {
    this.closed = true;
    clearTimeout(this.rest);
    await this.stop();
  }
}
