import { startingSwitches } from '../../core/mcpChoices';
import { opencodeConfigFiles, setInOpencodeServer } from '../../core/mcpInstall';
import { plainFailure } from '../../shared/failure';
import { keepOnEntry, sendsCacheKey } from '../../shared/promptCache';
import { NO_BACKGROUND } from '../../shared/turnStatus';
import type { BackgroundState } from '../../shared/turnStatus';
import { FREE_MODELS } from '../../shared/setup';
import type { CacheOff } from '../../shared/promptCache';
import type { ModelInfo } from '../../shared/types';
import * as path from 'node:path';
import * as net from 'node:net';
import * as os from 'node:os';
import { promises as fs } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Emitter } from '../../core/emitter';
import type { Disposable } from '../../core/emitter';
import { opencodeMcpConfigs } from '../../core/promptSources';
import type { McpServerConfig } from '../../mcp/manager';
import type { ProjectOff, ProjectSwitches } from '../../shared/promptSize';
import { VAULT_TOOL } from '../../shared/vault';
import type { AsideAnswer, Engine, EngineContext, TitleSuggestion } from '../../core/engine';
import { EngineError, errorMessage } from '../../core/engine';
import { findExecutable, terminalCommand } from '../../core/process';
import { shellExe } from '../cli/auth';
import { newId } from '../../core/ids';
import { readSse } from '../../core/sse';
import { nameOnlyNote } from '../../core/attachments';
import { fileUrlFor, hostOs, inlineAttachment, osOfExe, osOfPath } from './fileRef';
import type { ServerOs } from './fileRef';
import type {
  AgentInfo,
  Attachment,
  ChatMessage,
  EngineCapabilities,
  EngineEvent,
  EngineStatus,
  McpServerInfo,
  ModelRef,
  PermissionReply,
  PromptInput,
  ProviderInfo,
  RewindResult,
  SessionActivity,
  SessionInfo,
  SignInAttempt,
  SlashCommand,
} from '../../shared/types';
import type { SessionElsewhere } from '../../shared/elsewhere';
import { OpencodeClient } from './client';
import { mapCommand, mapMcp, mapMessage, mapPart, mapPermission, mapProvider, mapQuestion, mergeProviderLists, mapSession, mapUsage, savedLoginKinds, signInLabel } from './mapping';
import type { OcApiModel, OcMessageInfo, OcPart, OcProvider, OcSession } from './mapping';
import { LiveOutput } from './liveOutput';
import { SubAgentTracker, hydrateAgents } from './subagents';
import { OpencodeV2 } from './v2';
import { pluginReady } from './checkPlugin';
import { opencodeMcpChoices, startOpencodeServer } from './server';
import type { RunningServer } from './server';

interface OcEvent {
  type: string;
  properties?: Record<string, unknown>;
}

/**
 * Primary engine: talks to `opencode serve` over HTTP and its SSE event bus.
 * opencode owns sessions, tools, permissions, MCP and provider credentials; this class
 * only translates between its API and the normalized model in `shared/types`.
 */
/** How often the credentials file is checked for a sign-in made outside the extension. */
const CREDENTIAL_POLL_MS = 1500;

/** Where OpenCode 1 waits for the browser after an MCP sign-in, unless the server's config names another port. */
const MCP_ANSWER_PORT = 19876;
const portFree = (port: number): Promise<boolean> =>
  new Promise((ok) => {
    const s = net.createServer().once('error', () => ok(false)).listen(port, '127.0.0.1', () => s.close(() => ok(true)));
  });

const CAPABILITIES: EngineCapabilities = { agents: true, fork: true, forkAt: true, rewind: true, checkpointed: false, share: true, undo: true, compact: true, images: true, mcpToggle: true, permissions: true, providerAuth: true, remoteSessions: true, steer: false };
/** OpenCode 2 has no share links in its API. */
// OpenCode 2 takes a message while it works (its inbox) and hands it to the model after the current step.
const CAPABILITIES_V2: EngineCapabilities = { ...CAPABILITIES, share: false, steer: true, background: 'move' };

export class OpencodeEngine implements Engine {
  readonly id = 'opencode' as const;
  get capabilities(): EngineCapabilities {
    return this.v2 ? CAPABILITIES_V2 : CAPABILITIES;
  }

  private emitter = new Emitter<EngineEvent>();
  private state: EngineStatus = { engine: 'opencode', state: 'idle' };
  private server: RunningServer | undefined;
  private client: OpencodeClient | undefined;
  /** Set when the server is OpenCode 2: every call below goes through its API instead. */
  private v2: OpencodeV2 | undefined;
  private starting: Promise<EngineStatus> | undefined;
  private sseAbort: AbortController | undefined;
  private disposed = false;
  /** Role of each message we have seen, so part events can be attributed. */
  private roles = new Map<string, 'user' | 'assistant'>();
  private lastUserMessage = new Map<string, string>();
  /** Watches opencode's credentials file, so a sign-in made in a terminal shows up here. */
  private credentialWatch: ReturnType<typeof setInterval> | undefined;
  /** Follows the child sessions sub-agents run in (OpenCode 1; `OpencodeV2` has its own). */
  private liveOutput = new LiveOutput();
  private subagents = new SubAgentTracker((event) => this.emitter.fire(event));
  /** Throw-away sessions a title request runs in (`suggestTitle`): by the title they are created with, then by id. Nothing about them is passed on. */
  private scratchTitles = new Set<string>();
  private scratchSessions = new Set<string>();

  /** How long the server gets to start, and after how long the chat says it is slow (the tests shorten both). */
  startTimeoutMs: number | undefined;
  slowStartAfterMs: number | undefined;

  constructor(private readonly ctx: EngineContext) {}

  onEvent(listener: (event: EngineEvent) => void): Disposable {
    return this.emitter.event(listener);
  }

  status(): EngineStatus {
    return this.state;
  }

  private setStatus(state: EngineStatus['state'], detail?: string, missing?: EngineStatus['missing']): EngineStatus {
    this.state = { engine: 'opencode', state, detail, version: this.server?.version, ...(missing ? { missing } : {}) };
    this.emitter.fire({ type: 'engine.status', status: this.state });
    return this.state;
  }

  private expected: ModelRef | undefined;
  expectModel(model: ModelRef | undefined): void {
    this.expected = model;
  }

  hasModel(model: ModelRef): boolean {
    return this.v2?.confirmed?.providerId === model.providerId && this.v2.confirmed.modelId === model.modelId;
  }

  start(): Promise<EngineStatus> {
    if (this.state.state === 'ready') return Promise.resolve(this.state);
    if (!this.starting) {
      const start: Promise<EngineStatus> = this.doStart(++this.startNo).finally(() => {
        if (this.starting === start) this.starting = undefined;
      });
      this.starting = start;
    }
    return this.starting;
  }

  /** Which start is the last one. A restart during a start gives the earlier one up: its server goes, and who waited for it gets the later one's answer. */
  private startNo = 0;

  private async doStart(no: number): Promise<EngineStatus> {
    const givenUp = () => this.disposed || no !== this.startNo;
    const later = () => this.starting ?? this.state;
    this.setStatus('starting', 'Starting opencode…');
    try {
      const directory = this.ctx.cwd() ?? this.ctx.storageDir;
      const server = await startOpencodeServer(this.ctx, directory, {
        timeoutMs: this.startTimeoutMs,
        slowAfterMs: this.slowStartAfterMs,
        onSlow: () => {
          if (!givenUp() && this.state.state === 'starting') this.setStatus('starting', 'opencode is taking longer than usual to start. Still waiting for it…');
        },
      });
      if (givenUp()) {
        server.stop();
        return later();
      }
      this.server = server;
      this.modelsAskedAt = Date.now();
      this.client = new OpencodeClient(this.server.connection);
      if (osOfExe(this.server.exe)) {
        this.ctx.log.warn(`${this.server.exe} is the Windows opencode, started from Linux (WSL). Attached files are sent as their content, but its tools see this folder through Windows. Install opencode inside WSL (npm i -g opencode-ai) for it to work on this folder properly.`);
      }
      if (this.server.api === 'v2') {
        this.v2 = new OpencodeV2(this.server.connection, this.server.owned, (event) => this.emitter.fire(event), this.ctx.log);
        this.v2.serverOs = osOfExe(this.server.exe);
        await this.v2.init(this.expected);
        if (givenUp()) return later();
      }
      // Only this server's exit counts: after a restart the old one exits late, and must not take the new one down.
      const started = this.server;
      started.onExit((reason) => {
        if (this.disposed || !this.client || this.server !== started) return;
        this.ctx.log.warn(reason);
        this.teardown();
        this.setStatus('unavailable', reason);
      });
      // A message may be waiting for this start: what the server says about it is heard only once the stream is open.
      const heard = this.listen();
      if (this.server.owned) {
        const v2 = this.v2;
        // OpenCode 2 may still be reading its logins: what is connected is noted once it has.
        if (v2) void v2.settled.then(() => (this.v2 === v2 ? this.watchCredentials() : undefined)).catch(() => undefined);
        else await this.watchCredentials();
        if (givenUp()) return later();
        if (v2) await this.v2Switches();
      }
      await Promise.race([heard, new Promise<void>((r) => void setTimeout(r, 2000))]);
      if (givenUp()) return later();
      this.awaitCheckPlugin();
      return this.setStatus('ready');
    } catch (err) {
      if (givenUp()) return later();
      this.teardown();
      const hint = err instanceof EngineError && err.hint ? ` ${err.hint}` : '';
      this.ctx.log.error(`opencode engine failed to start: ${errorMessage(err)}${hint}`);
      return this.setStatus('unavailable', errorMessage(err) + hint, err instanceof EngineError ? err.missing : undefined);
    }
  }

  /** The saved-secrets tool can be given only to a server OpenHub starts itself. */
  vaultSupport(): { ok: boolean; why?: string } {
    if (this.ctx.config<string>('opencode.serverUrl', '').trim()) return { ok: false, why: 'OpenHub connects to an opencode server it did not start (opencodeHub.opencode.serverUrl), so it cannot give that server the tool that uses saved secrets.' };
    return { ok: true };
  }

  /**
   * opencode reads its MCP servers when it starts: when the first secret is saved, the server
   * OpenHub started is started again (with the tool), keeping every session: once no reply runs
   * on it, and before the next message goes out (`beforeTurn`). Removing the last secret leaves
   * the tool until the next start; it then lists nothing.
   */
  async vaultChanged(): Promise<void> {
    while (this.starting) await this.starting;
    if (!this.server?.owned || this.server.vault || this.state.state !== 'ready') return;
    const offered = this.ctx.vaultServer?.('opencode');
    if (!offered || (offered.tools && !offered.tools.includes(VAULT_TOOL))) return;
    await this.restartWhenQuiet('Saved secrets: starting opencode again so its agent gets the openhub_request tool.');
  }

  /** OpenCode 1 on its first start: the secret check's plugin has to wait for a download of opencode's own. Once that is there and nothing runs, the server starts again with it. */
  private awaitCheckPlugin(): void {
    const server = this.server;
    if (!this.ctx.outputs?.hooked || !server?.owned || server.check || server.api === 'v2') return;
    const env = this.ctx.env ?? process.env;
    const until = Date.now() + 10 * 60_000;
    const look = async () => {
      if (this.disposed || this.server !== server || Date.now() > until) return;
      if (pluginReady(env, this.ctx.cwd() ?? this.ctx.storageDir, server.version) && (await this.quiet(server))) {
        this.ctx.log.info('Secret check: starting opencode again, now with the plugin that checks what its agent reads.');
        return void this.restart();
      }
      setTimeout(look, 3000).unref?.();
    };
    setTimeout(look, 3000).unref?.();
  }

  /** The secret check is off, so the server runs without the plugin: a rule that stops commands needs it. */
  async rulesChanged(): Promise<void> {
    if (!this.ctx.outputs?.hooked || !this.server?.owned || this.server.check) return;
    // OpenCode 1 may still wait for its own download; `awaitCheckPlugin` restarts it then.
    if (this.server.api !== 'v2' && !pluginReady(this.ctx.env ?? process.env, this.ctx.cwd() ?? this.ctx.storageDir, this.server.version)) return this.awaitCheckPlugin();
    await this.restartWhenQuiet('A rule of the user stops commands now: starting opencode again with the plugin that does.');
  }

  /** OpenCode 1 lists skills once, when its server starts. OpenCode 2 looks by itself. */
  async skillsChanged(): Promise<void> {
    if (this.server?.api === 'v2') return;
    await this.restartWhenQuiet('Skills changed: starting opencode again so its agent sees them.');
  }

  /** The server that is to start again, and why. */
  private wanted: { server: RunningServer; why: string } | undefined;
  /** Start the server again as soon as nothing runs on it. */
  private async restartWhenQuiet(why: string): Promise<void> {
    const server = this.server;
    if (!server?.owned || this.state.state !== 'ready' || this.wanted?.server === server) return;
    const mine = (this.wanted = { server, why });
    const until = Date.now() + 30 * 60_000;
    try {
      while (!this.disposed && this.server === server && Date.now() < until) {
        if (await this.quiet(server)) {
          this.ctx.log.info(why);
          await this.restart();
          return;
        }
        await new Promise<void>((r) => void setTimeout(r, 1500));
      }
    } finally {
      if (this.wanted === mine) this.wanted = undefined;
    }
  }

  /**
   * A message is about to go out and the server is to start again: now is the time, or the reply
   * would lack what the restart is for (the tool of a secret saved in this very message, a rule
   * that stops commands). Not while another chat has a reply on the server: then the message goes first.
   */
  private async beforeTurn(sessionId: string): Promise<void> {
    const until = Date.now() + 5000;
    while (this.wanted && this.wanted.server === this.server && Date.now() < until) {
      const { server, why } = this.wanted;
      if (await this.quiet(server)) {
        this.ctx.log.info(why);
        await this.restart();
        return;
      }
      if ((await this.running(server))?.some((id) => id !== sessionId)) return;
      await new Promise<void>((r) => void setTimeout(r, 200));
    }
  }

  /** Calls on their way to the server, and when the last message had arrived: the server says a moment later that it works on it. */
  private handing = 0;
  private handedAt = 0;

  /** Hand something to the server, OpenCode 1 or 2: a server that starts again is waited for, and none is started again meanwhile (`quiet`). */
  private async hand<T>(give: () => Promise<T>, turn = false): Promise<T> {
    // No `await` when nothing starts: a restart could slip in before this call is counted.
    while (this.starting) await this.starting;
    this.handing++;
    try {
      return await give();
    } finally {
      this.handing--;
      if (turn) this.handedAt = Date.now();
    }
  }

  /** Whether this server can be started again now without losing anything: nothing runs and nothing is on its way. Call `restart` right after, with no `await` between. */
  private async quiet(server: RunningServer): Promise<boolean> {
    const running = await this.running(server);
    return !!running && !running.length && this.server === server && this.state.state === 'ready' && !this.handing && Date.now() - this.handedAt > 3000;
  }

  /** The sessions a reply runs in, or undefined when the server does not say. */
  private async running(server: RunningServer): Promise<string[] | undefined> {
    const all = await (server.api === 'v2' ? this.client?.get<{ data?: Record<string, { type?: string }> }>('api/session/active').then((r) => r.data ?? {}) : this.client?.get<Record<string, { type?: string }>>('session/status'))?.catch(() => undefined);
    return all && Object.keys(all).filter((id) => all[id]?.type && all[id].type !== 'idle');
  }

  async restart(): Promise<EngineStatus> {
    this.teardown();
    this.starting = undefined;
    this.state = { engine: 'opencode', state: 'idle' };
    return this.start();
  }

  /** opencode's data folder: `$XDG_DATA_HOME/opencode`, or `~/.local/share/opencode`, on every platform (Windows included). */
  dataDir(): string {
    const env = this.ctx.env ?? process.env;
    const data = env.XDG_DATA_HOME || path.join(env.HOME || env.USERPROFILE || os.homedir(), '.local', 'share');
    return path.join(data, 'opencode');
  }

  /** Where keys saved the older way (`opencode auth login` before integrations, `PUT /auth`) live. */
  credentialsFile(): string {
    return path.join(this.dataDir(), 'auth.json');
  }

  /**
   * Sign-ins happen in a terminal, as their own process: `opencode auth login` (ChatGPT,
   * Copilot, the OpenCode Console account, API keys) and `opencode console login`. Older
   * CLIs write `auth.json`; newer ones store "integrations" in opencode's database. The server
   * we started does not notice either: keys in `auth.json` need a reload, and the chat has
   * to list the models again in both cases.
   *
   * So: a cheap check of the files every couple of seconds; when one changed, ask the server
   * which providers are connected now, and only if that changed, reload and list again. The
   * database also changes with every chat message, which is why the second step is needed.
   */
  private async watchCredentials(): Promise<void> {
    this.stopCredentialWatch();
    const dir = this.dataDir();
    const files = async () => {
      try {
        const names = (await fs.readdir(dir)).filter((n) => n === 'auth.json' || /^opencode.*\.db(-wal)?$/.test(n)).sort();
        const stats = await Promise.all(names.map(async (n) => [n, await fs.stat(path.join(dir, n)).then((st) => `${st.mtimeMs}:${st.size}`).catch(() => '-')]));
        return Object.fromEntries(stats) as Record<string, string>;
      } catch {
        return {} as Record<string, string>;
      }
    };
    const authKey = (f: Record<string, string>) => f['auth.json'] ?? 'missing';
    let lastFiles = await files();
    let lastConnections = await this.connections();
    let busy = false;
    let ticks = 0;
    const timer = setInterval(() => {
      if (busy) return;
      busy = true;
      void (async () => {
        const now = await files();
        // Where the data folder is not the one we watch (it differs between opencode versions
        // and platforms), there is nothing to compare: ask the server now and then instead.
        const blind = Object.keys(now).length === 0 && ++ticks % 6 === 0;
        if ((JSON.stringify(now) === JSON.stringify(lastFiles) && !blind) || timer !== this.credentialWatch) return;
        const authChanged = !this.v2 && authKey(now) !== authKey(lastFiles);
        lastFiles = now;
        const connections = await this.connections();
        const integrationsChanged = connections !== lastConnections;
        lastConnections = connections;
        if (!authChanged && !integrationsChanged) return;
        this.ctx.log.info(`opencode sign-in changed (${authChanged ? 'auth.json' : 'integrations'}); listing models again`);
        // Keys in auth.json are read when the instance starts; integrations are read live.
        if (authChanged) await this.reloadProviders();
        else this.emitter.fire({ type: 'catalog.changed' });
      })().finally(() => (busy = false));
    }, CREDENTIAL_POLL_MS);
    timer.unref?.();
    this.credentialWatch = timer;
  }

  /** Connected integrations, as a comparable string. Empty on opencode versions without integrations. */
  private async connections(): Promise<string> {
    if (!this.client) return '';
    if (this.v2) return this.v2.connections();
    const res = await this.client.get<{ data?: { id: string; connections?: unknown[] }[] }>('api/integration').catch(() => undefined);
    return (res?.data ?? [])
      .filter((i) => Array.isArray(i.connections) && i.connections.length > 0)
      .map((i) => `${i.id}:${JSON.stringify(i.connections)}`)
      .sort()
      .join('|');
  }

  private stopCredentialWatch(): void {
    if (this.credentialWatch) clearInterval(this.credentialWatch);
    this.credentialWatch = undefined;
  }

  /** Make the running server read its credentials again, then have the chat list models again. */
  async reloadProviders(): Promise<void> {
    if (!this.client) return;
    // OpenCode 2 reads credentials live.
    if (this.v2) return this.emitter.fire({ type: 'catalog.changed' });
    await this.api()
      .post('instance/dispose')
      .catch((err) => this.ctx.log.warn(`opencode could not reload its providers: ${errorMessage(err)}`));
    this.emitter.fire({ type: 'catalog.changed' });
  }

  private teardown(): void {
    this.tookAnswers = false;
    this.stopCredentialWatch();
    this.sseAbort?.abort();
    this.sseAbort = undefined;
    for (const a of this.dirStreams.values()) a.abort();
    this.dirStreams.clear();
    this.server?.stop();
    this.server = undefined;
    this.serverOsAsked = undefined;
    this.client = undefined;
    this.v2?.shells.dispose();
    this.v2 = undefined;
  }

  async dispose(): Promise<void> {
    this.disposed = true;
    this.teardown();
    this.emitter.dispose();
  }

  /** OpenCode 2's calls, for `hand`: after a restart they are another object. */
  private second(): OpencodeV2 {
    if (!this.v2) throw new EngineError(this.state.detail ?? 'opencode is not running.');
    return this.v2;
  }

  /** A client for the project folder, or, with a session of a worktree (OpenCode 1), for that session's folder. */
  private api(sessionId?: string): OpencodeClient {
    if (!this.client) throw new EngineError(this.state.detail ?? 'opencode is not running.');
    const dir = sessionId ? this.sessionDirs.get(sessionId) : undefined;
    return dir ? new OpencodeClient({ ...this.client.conn, directory: dir }) : this.client;
  }

  /* ------------------------------------------------------- worktree folders */

  /**
   * OpenCode 1 serves each folder as an instance of its own: a session made in a worktree is
   * listed, prompted and streamed only with that folder as `directory`. So the folder of each
   * such session is kept here (`sessionDirs`), and each worktree folder gets an event stream
   * of its own (`dirStreams`). OpenCode 2 keeps the folder with the session (`location`).
   */
  private sessionDirs = new Map<string, string>();
  private extraDirs: string[] = [];
  private dirStreams = new Map<string, AbortController>();

  useDirectories(directories: string[]): void {
    this.extraDirs = [...new Set(directories)];
    if (this.v2) return this.v2.useDirectories(this.extraDirs);
    this.syncDirStreams();
  }

  private syncDirStreams(): void {
    if (!this.client || this.v2) return;
    for (const [dir, abort] of this.dirStreams) {
      if (!this.extraDirs.includes(dir)) {
        abort.abort();
        this.dirStreams.delete(dir);
      }
    }
    for (const dir of this.extraDirs) if (!this.dirStreams.has(dir)) this.dirStreams.set(dir, this.stream(new OpencodeClient({ ...this.client.conn, directory: dir }).url('event'), false));
  }

  private remember(session: OcSession): OcSession {
    const main = this.client?.conn.directory;
    if (session.id && session.directory && main && session.directory !== main && this.extraDirs.includes(session.directory)) this.sessionDirs.set(session.id, session.directory);
    return session;
  }

  /* ------------------------------------------------------------------ events */

  /** Resolves once the project's own event stream is open. */
  private listen(): Promise<void> {
    const client = this.api();
    const opened = new Promise<void>((open) => (this.sseAbort = this.stream(this.v2 ? this.v2.eventsUrl() : client.url('event'), true, open)));
    this.syncDirStreams();
    return opened;
  }

  /** Read one event stream until it is aborted, reconnecting with a growing delay. `main`: the project's own, whose reconnect re-syncs the chat. */
  private stream(url: string, main: boolean, open?: () => void): AbortController {
    const client = this.api();
    const abort = new AbortController();
    void (async () => {
      let delay = 500;
      let first = true;
      while (!abort.signal.aborted) {
        try {
          const res = await fetch(url, { headers: client.headers({ accept: 'text/event-stream' }), signal: abort.signal });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          delay = 500;
          open?.();
          if (!first && main) this.setStatus('ready'); // tells the controller to re-sync after a reconnect
          first = false;
          for await (const msg of readSse(res, abort.signal)) {
            if (!msg.data) continue;
            let event: OcEvent;
            try {
              event = JSON.parse(msg.data) as OcEvent;
            } catch {
              continue;
            }
            // `/global/event` style envelopes wrap the event in `payload`.
            const payload = (event as unknown as { payload?: OcEvent }).payload;
            try {
              if (this.v2) this.v2.handleEvent(event);
              else this.handleEvent(payload?.type ? payload : event);
            } catch (err) {
              this.ctx.log.warn(`Failed to handle opencode event ${event.type}: ${errorMessage(err)}`);
            }
          }
        } catch (err) {
          if (abort.signal.aborted) return;
          this.ctx.log.debug(`opencode event stream interrupted: ${errorMessage(err)}`);
        }
        if (abort.signal.aborted) return;
        await new Promise((r) => setTimeout(r, delay));
        delay = Math.min(delay * 2, 10_000);
      }
    })();
    return abort;
  }

  private handleEvent(event: OcEvent): void {
    const p = event.properties ?? {};
    if (this.scratchTitles.size > 0 || this.scratchSessions.size > 0) {
      const info = p.info as { id?: string; sessionID?: string; title?: string } | undefined;
      const isSession = event.type.startsWith('session.') && !!info?.id;
      // The event that announces a throw-away session carries the title it was created with.
      if (isSession && info!.title && this.scratchTitles.has(info!.title)) this.scratchSessions.add(info!.id!);
      const sessionId = (isSession ? info!.id : undefined) ?? info?.sessionID ?? (p.part as { sessionID?: string } | undefined)?.sessionID ?? (p.sessionID as string | undefined);
      if (sessionId && this.scratchSessions.has(sessionId)) return;
    }
    switch (event.type) {
      case 'session.created':
      case 'session.updated': {
        const info = p.info as OcSession | undefined;
        if (info?.id && info.parentID) this.subagents.child(info.id);
        if (info?.id) this.emitter.fire({ type: 'session.updated', session: mapSession(this.remember(info)) });
        break;
      }
      case 'session.deleted': {
        const id = (p.info as OcSession | undefined)?.id ?? (p.sessionID as string | undefined);
        if (id) this.emitter.fire({ type: 'session.deleted', sessionId: id });
        break;
      }
      case 'message.updated': {
        const info = p.info as OcMessageInfo | undefined;
        if (!info?.id) break;
        this.roles.set(info.id, info.role);
        if (info.role === 'user') this.lastUserMessage.set(info.sessionID, info.id);
        const message = mapMessage(info);
        // A sub-agent's model call: its tokens are the agent's context so far.
        if (message.contextTokens && this.subagents.isChild(info.sessionID)) this.subagents.tokens(info.sessionID, message.contextTokens);
        this.emitter.fire({ type: 'message.updated', message, infoOnly: true });
        if (message.usage && message.model) {
          this.emitter.fire({ type: 'usage', sessionId: message.sessionId, messageId: message.id, model: message.model, usage: message.usage, createdAt: message.createdAt });
        }
        break;
      }
      case 'message.removed':
        if (p.sessionID && p.messageID) this.emitter.fire({ type: 'message.removed', sessionId: p.sessionID as string, messageId: p.messageID as string });
        break;
      case 'message.part.updated': {
        const part = p.part as OcPart | undefined;
        if (!part?.id) break;
        const mapped = mapPart(part);
        if (!mapped) break;
        if (mapped.type !== 'tool') {
          this.emitter.fire({ type: 'part.updated', sessionId: part.sessionID, messageId: part.messageID, part: mapped });
          break;
        }
        const live = this.liveOutput.note(mapped.id, mapped.status, part.state?.metadata);
        if (live) mapped.live = live;
        // A call made by a sub-agent is also shown on the call that started the agent.
        if (this.subagents.isChild(part.sessionID)) this.subagents.tool(part.sessionID, { callId: mapped.id, tool: mapped.tool, title: mapped.title, status: mapped.status });
        this.emitter.fire({ type: 'part.updated', sessionId: part.sessionID, messageId: part.messageID, part: this.subagents.parent(part.sessionID, part.messageID, mapped) });
        break;
      }
      case 'message.part.delta':
        if (p.field === 'text' && typeof p.delta === 'string') {
          this.emitter.fire({ type: 'part.delta', sessionId: p.sessionID as string, messageId: p.messageID as string, partId: p.partID as string, delta: p.delta });
        }
        break;
      case 'message.part.removed':
        if (p.sessionID && p.messageID && p.partID) this.emitter.fire({ type: 'part.removed', sessionId: p.sessionID as string, messageId: p.messageID as string, partId: p.partID as string });
        break;
      case 'session.status': {
        const st = p.status as { type?: string; message?: string; attempt?: number } | undefined;
        const activity = st?.type === 'busy' ? 'busy' : st?.type === 'retry' ? 'retry' : 'idle';
        this.emitter.fire({ type: 'session.status', sessionId: p.sessionID as string, activity, detail: st?.type === 'retry' ? `Retrying (attempt ${st.attempt ?? '?'}): ${st.message ?? ''}` : undefined });
        break;
      }
      case 'session.idle':
        this.emitter.fire({ type: 'session.status', sessionId: p.sessionID as string, activity: 'idle' });
        break;
      case 'session.error': {
        const err = p.error as { name?: string; data?: { message?: string } } | undefined;
        if (err?.name === 'MessageAbortedError') break;
        this.emitter.fire({ type: 'error', sessionId: p.sessionID as string | undefined, message: plainFailure('opencode', err?.data?.message ?? err?.name ?? 'opencode reported an error') });
        break;
      }
      case 'permission.asked':
      case 'permission.updated':
        if (p.id && p.sessionID) this.emitter.fire({ type: 'permission.asked', request: mapPermission(p as never) });
        break;
      case 'permission.replied':
        this.emitter.fire({ type: 'permission.resolved', sessionId: p.sessionID as string, requestId: (p.requestID ?? p.permissionID) as string });
        break;
      case 'question.asked':
        if (p.id && p.sessionID) this.emitter.fire({ type: 'question.asked', request: mapQuestion(p as never) });
        break;
      case 'question.replied':
      case 'question.rejected':
        this.emitter.fire({ type: 'question.resolved', sessionId: p.sessionID as string, requestId: p.requestID as string });
        break;
      case 'mcp.browser.open.failed':
        if (typeof p.url === 'string') this.mcpPages.get(String(p.mcpName))?.(p.url);
        return;
      case 'mcp.tools.changed':
        this.emitter.fire({ type: 'mcp.changed' });
        break;
      case 'catalog.updated':
      case 'integration.updated':
      case 'integration.connection.updated':
        this.emitter.fire({ type: 'catalog.changed' });
        break;
      case 'server.instance.disposed':
      case 'global.disposed':
        this.emitter.fire({ type: 'catalog.changed' });
        this.emitter.fire({ type: 'mcp.changed' });
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------------- sessions */

  async listSessions(): Promise<SessionInfo[]> {
    if (this.v2) return this.v2.listSessions();
    // Without a limit the server answers with the 100 most recent sessions only: older ones would
    // be missing from the history although the terminal still has them.
    const sessions = await this.api().get<OcSession[]>('session', { roots: true, limit: SESSION_LIMIT });
    // Sessions of the worktrees of this project are listed per folder.
    const listed = new Set(sessions.map((s) => s.id));
    for (const dir of this.extraDirs) {
      const more = await this.api()
        .get<OcSession[]>('session', { roots: true, limit: SESSION_LIMIT, directory: dir })
        .catch(() => [] as OcSession[]);
      for (const m of more) if (!listed.has(m.id) && listed.add(m.id)) sessions.push(this.remember(m));
    }
    return sessions
      .filter((s) => !s.parentID)
      .map(mapSession)
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async listAllSessions(): Promise<SessionInfo[]> {
    if (this.v2) return this.v2.listAllSessions();
    const sessions = await this.api().get<OcSession[]>('experimental/session', { directory: false, roots: true, limit: SESSION_LIMIT });
    return sessions
      .filter((s) => !s.parentID && s.directory)
      .map((s) => ({ ...mapSession(s), directory: s.directory }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }

  async peekMessages(session: SessionInfo): Promise<ChatMessage[]> {
    if (this.v2) return this.v2.peekMessages(session);
    const raw = await this.api().get<{ info: OcMessageInfo; parts: OcPart[] }[]>(`session/${session.id}/message`, { directory: session.directory });
    return raw.map((m) => mapMessage(m.info, m.parts));
  }

  async createSession(title?: string, options?: { directory?: string }): Promise<SessionInfo> {
    await this.starting; // which of the two servers it is, is known after that
    if (this.v2) return this.hand(() => this.second().createSession(title, options));
    const dir = options?.directory;
    if (dir && !this.extraDirs.includes(dir)) this.useDirectories([...this.extraDirs, dir]);
    const created = await this.hand(() => this.api().post<OcSession>('session', title ? { title } : {}, dir ? { query: { directory: dir } } : {}));
    if (dir && created?.id) this.sessionDirs.set(created.id, dir);
    return mapSession(created);
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (this.v2) return this.v2.deleteSession(sessionId);
    await this.api(sessionId).request('DELETE', `session/${sessionId}`);
  }

  async renameSession(sessionId: string, title: string): Promise<void> {
    if (this.v2) return this.v2.renameSession(sessionId, title);
    await this.api(sessionId).request('PATCH', `session/${sessionId}`, { body: { title } });
  }

  /**
   * A name for a session, from the session's model. OpenCode 2 has a call for exactly this
   * (`OpencodeV2.suggestTitle`). OpenCode 1 can only answer inside a session, so the request runs
   * in a throw-away child session with opencode's own `title` agent (its naming prompt, no tools):
   * a child is in no history list and is not named by opencode itself, its events are dropped
   * here, and it is deleted as soon as the answer is read. The session being named is not touched.
   */
  async suggestTitle(sessionId: string, request: { model?: ModelRef; text: string; system?: string; apart?: boolean }, signal?: AbortSignal): Promise<TitleSuggestion | undefined> {
    if (this.v2) return this.hand(() => this.second().suggestTitle(sessionId, request, signal));
    // Not a name: the read-only plan agent answers, with the instruction in front of the request.
    if (request.system) return this.hand(() => this.askInScratch(sessionId, `${request.system}\n\n${request.text}`, 'plan', request.model, 5 * 60_000, signal, request.apart));
    return this.hand(() => this.askInScratch(sessionId, request.text, 'title', request.model, 60_000, signal));
  }

  /**
   * A side question. OpenCode 2 answers it from the session itself (`session.generate`).
   * OpenCode 1 cannot answer inside a session without adding to it, so the question goes, with a
   * copy of the conversation, to a throw-away child session (as a title request does) with the
   * read-only `plan` agent.
   */
  async askAside(sessionId: string, request: { model?: ModelRef; text: string; transcript?: string }, signal?: AbortSignal): Promise<AsideAnswer | undefined> {
    if (this.v2) return this.hand(() => this.second().askAside(sessionId, request, signal));
    if (request.transcript === undefined) return undefined;
    const answer = await this.hand(() => this.askInScratch(sessionId, request.transcript!, 'plan', request.model, 5 * 60_000, signal));
    return answer && { ...answer, branched: false };
  }

  /**
   * One prompt in a throw-away child session: a child is in no history list and is not named by
   * opencode itself, its events are dropped here, and it is deleted as soon as the answer is read.
   * The session it hangs under is not touched.
   */
  private async askInScratch(sessionId: string, text: string, agent: string, model: ModelRef | undefined, timeoutMs: number, signal?: AbortSignal, noTools = false): Promise<TitleSuggestion | undefined> {
    const api = this.api(sessionId);
    if (signal?.aborted) return undefined;
    const marker = `OpenHub title request ${newId('tmp')}`;
    this.scratchTitles.add(marker);
    let scratch: string | undefined;
    try {
      scratch = (await api.post<OcSession>('session', { parentID: sessionId, title: marker })).id;
      this.scratchSessions.add(scratch);
      const reply = await api.post<{ info?: OcMessageInfo; parts?: OcPart[] }>(
        `session/${scratch}/message`,
        // The plan agent edits nothing, but it may run commands: a review gets no tools at all.
        { parts: [{ type: 'text', text }], agent, ...(noTools ? { tools: { '*': false } } : {}), model: model ? { providerID: model.providerId, modelID: model.modelId } : undefined },
        { timeoutMs, signal },
      );
      const answer = (reply?.parts ?? []).map((part) => (part.type === 'text' && !part.synthetic && typeof part.text === 'string' ? part.text : '')).join('');
      const info = reply?.info;
      return { text: answer, usage: mapUsage(info?.tokens, info?.cost), model: info?.providerID && info.modelID ? { providerId: info.providerID, modelId: info.modelID } : undefined };
    } finally {
      // Whatever happened, the throw-away session goes: found by its title when the call that made it never answered.
      try {
        const leftovers = scratch ? [scratch] : (await api.get<OcSession[]>(`session/${sessionId}/children`).catch(() => [] as OcSession[])).filter((c) => c.title === marker).map((c) => c.id);
        for (const id of leftovers) {
          this.scratchSessions.add(id);
          if (signal?.aborted) await api.post(`session/${id}/abort`).catch(() => undefined);
          await api.request('DELETE', `session/${id}`);
        }
      } catch (err) {
        this.ctx.log.warn(`Could not remove the throw-away session: ${errorMessage(err)}`);
      }
      this.scratchTitles.delete(marker);
    }
  }

  /** Reading counts as a call on its way too: a chat opened while the server starts again is read once it is there. */
  async getMessages(sessionId: string): Promise<ChatMessage[]> {
    return this.hand(() => (this.v2 ? this.v2.getMessages(sessionId) : this.readMessages(sessionId)));
  }

  private async readMessages(sessionId: string): Promise<ChatMessage[]> {
    const raw = await this.api(sessionId).get<{ info: OcMessageInfo; parts: OcPart[] }[]>(`session/${sessionId}/message`);
    const messages = raw.map((m) => mapMessage(m.info, m.parts));
    // What the sub-agents of this conversation did is in their own sessions.
    await hydrateAgents(messages, async (child) => ({ messages: (await this.api(sessionId).get<{ info: OcMessageInfo; parts: OcPart[] }[]>(`session/${child}/message`)).map((m) => mapMessage(m.info, m.parts)) }));
    this.subagents.adopt(sessionId, messages);
    for (const m of raw) {
      this.roles.set(m.info.id, m.info.role);
      if (m.info.role === 'user') this.lastUserMessage.set(sessionId, m.info.id);
    }
    // Surface requests that were raised before we connected (or while another session was open).
    void this.replayPending(sessionId);
    return messages;
  }

  /** A sub-agent's own session, as it stands. Nothing else is touched: it is only read. */
  async agentTranscript(childSessionId: string): Promise<ChatMessage[]> {
    if (this.v2) return this.v2.agentTranscript(childSessionId);
    const raw = await this.api().get<{ info: OcMessageInfo; parts: OcPart[] }[]>(`session/${encodeURIComponent(childSessionId)}/message`);
    return raw.map((m) => mapMessage(m.info, m.parts));
  }

  private async replayPending(sessionId: string): Promise<void> {
    try {
      const perms = await this.api(sessionId).get<{ id: string; sessionID: string }[]>('permission');
      for (const p of perms ?? []) if (p.sessionID === sessionId) this.emitter.fire({ type: 'permission.asked', request: mapPermission(p as never) });
    } catch {
      /* endpoint missing on older servers */
    }
    try {
      const questions = await this.api(sessionId).get<{ id: string; sessionID: string }[]>('question');
      for (const q of questions ?? []) if (q.sessionID === sessionId) this.emitter.fire({ type: 'question.asked', request: mapQuestion(q as never) });
    } catch {
      /* endpoint missing on older servers */
    }
  }

  /* ------------------------------------------------------------- catalog */

  /** Minimum time between two looks at opencode's catalogue, which its maker refreshes hourly too. */
  modelRecheckMs = 60 * 60_000;
  private modelsAskedAt = 0;
  /** Models the program knew and the server did not; each is a reason to start again once. */
  private readonly newModels = new Set<string>();

  /**
   * A running server keeps the catalogue it started with, and a reload of its instance does not
   * change that: a model that came out since is not in `config/providers`, however often it is
   * asked. So the program is asked for a fresh list, and when that has a model the server lacks,
   * the server starts again as soon as nothing runs on it.
   */
  refreshModels(): void {
    const server = this.server;
    // OpenCode 2 reads its catalogue live. A server that was just started has the current one.
    if (!server?.freshModels || this.v2 || Date.now() - this.modelsAskedAt < this.modelRecheckMs) return;
    this.modelsAskedAt = Date.now();
    void (async () => {
      const fresh = await server.freshModels!();
      if (!fresh.length || this.server !== server) return;
      const listed = (await this.listProviders()).flatMap((p) => p.models.map((m) => ({ provider: p.id, id: `${p.id}/${m.modelId}` })));
      const providers = new Set(listed.map((m) => m.provider));
      const known = new Set(listed.map((m) => m.id));
      const news = fresh.filter((id) => providers.has(id.slice(0, id.indexOf('/'))) && !known.has(id) && !this.newModels.has(id));
      if (!news.length) return;
      for (const id of news) this.newModels.add(id);
      await this.restartWhenQuiet(`opencode has new models (${news.slice(0, 5).join(', ')}${news.length > 5 ? ', …' : ''}): starting it again so that they are in the list.`);
    })().catch((err) => this.ctx.log.debug(`Could not ask opencode for new models: ${errorMessage(err)}`));
  }

  async listProviders(): Promise<ProviderInfo[]> {
    if (this.v2) return this.v2.listProviders();
    const api = this.api();
    const [{ providers }, models, names] = await Promise.all([
      api.get<{ providers: OcProvider[] }>('config/providers'),
      // Newer opencode only: providers connected through integrations (OpenCode Console and
      // other sign-ins from recent CLIs) are listed here and not in config/providers.
      api.get<{ data?: OcApiModel[] }>('api/model').then((r) => (Array.isArray(r?.data) ? r.data : undefined)).catch(() => undefined),
      api
        .get<{ data?: { id: string; name?: string }[] }>('api/provider')
        .then((r) => Object.fromEntries((r?.data ?? []).filter((p) => p?.id).map((p) => [p.id, p.name || p.id])))
        .catch(() => ({}) as Record<string, string>),
    ]);
    // How each provider is signed in, for the model button's card: the kinds of saved logins only.
    const saved = savedLoginKinds(await fs.readFile(this.credentialsFile(), 'utf8').catch(() => '{}'));
    return mergeProviderLists(
      providers.map((p) => ({
        ...mapProvider(p, true),
        // opencode's own provider runs its free models with no login at all.
        signIn: p.id === 'opencode' && !saved[p.id] && p.source !== 'env' && p.source !== 'config' ? FREE_MODELS : signInLabel(saved[p.id], p.source),
      })),
      models,
      names,
    );
  }

  /**
   * `setCacheKey: false` on a provider in opencode's config: the one switch opencode has. Its
   * marks for Claude models cannot be switched off, and OpenCode 2 refuses a config that tries.
   */
  async promptCacheOff(model: ModelInfo): Promise<CacheOff | undefined> {
    const id = model.providerId;
    let off: boolean;
    if (this.v2) off = await this.v2.cacheKeyOff(id);
    else {
      const p = (await this.api().get<{ providers: OcProvider[] }>('config/providers')).providers.find((x) => x.id === id);
      off = p?.options?.setCacheKey === false && sendsCacheKey(p.models?.[model.modelId]?.api?.npm, id);
    }
    return off ? { names: ['setCacheKey: false'], where: `for ${id} in opencode's config`, keepOn: keepOnEntry('opencode', id), partly: true } : undefined;
  }

  /** Every provider opencode knows (connected or not) with the ways to sign in. Used by the connect flow. */
  async listConnectableProviders(): Promise<ProviderInfo[]> {
    if (this.v2) return this.v2.listConnectableProviders();
    const [all, auth] = await Promise.all([
      this.api().get<{ all: OcProvider[]; connected: string[] }>('provider'),
      this.api()
        .get<Record<string, { type: 'api' | 'oauth'; label: string }[]>>('provider/auth')
        .catch(() => ({}) as Record<string, { type: 'api' | 'oauth'; label: string }[]>),
    ]);
    const connected = new Set(all.connected ?? []);
    return (all.all ?? []).map((p) => mapProvider(p, connected.has(p.id), auth[p.id] ?? [{ type: 'api', label: 'API key' }])).sort((a, b) => Number(b.connected) - Number(a.connected) || a.name.localeCompare(b.name));
  }

  async setProviderApiKey(providerId: string, apiKey: string, answers?: Record<string, unknown>): Promise<void> {
    if (this.v2) return this.v2.setProviderApiKey(providerId, apiKey, answers);
    await this.api().request('PUT', `auth/${encodeURIComponent(providerId)}`, { body: { type: 'api', key: apiKey } });
    // Make the running instance pick up the new credential.
    await this.reloadProviders();
  }

  /* --------------------------------------------------------------- sign-in */

  /** OpenCode 2 signs in through its server, so the browser opens from here and no terminal is needed. */
  get directSignIn(): boolean {
    return !!this.v2;
  }

  private needV2(): OpencodeV2 {
    if (!this.v2) throw new EngineError('This opencode version signs in from a terminal.', 'Run `opencode auth login`, or update opencode.');
    return this.v2;
  }

  beginProviderSignIn(providerId: string, methodId: string, answers?: Record<string, unknown>): Promise<SignInAttempt> {
    return this.needV2().beginSignIn(providerId, methodId, answers);
  }

  finishProviderSignIn(providerId: string, attempt: SignInAttempt, code?: string, signal?: AbortSignal): Promise<void> {
    return this.needV2().finishSignIn(providerId, attempt, code, signal);
  }

  async cancelProviderSignIn(providerId: string, attemptId: string): Promise<void> {
    await this.v2?.cancelSignIn(providerId, attemptId);
  }

  connectProviderExternal(providerId: string, methodId: string, answers?: Record<string, unknown>): Promise<void> {
    return this.needV2().connectExternal(providerId, methodId, answers);
  }

  findCli(): Promise<string | undefined> {
    return findExecutable('opencode', this.ctx.config<string>('opencode.path', ''), { ...(this.ctx.env ?? process.env) });
  }

  terminalExe(): string {
    return shellExe(this.ctx.config<string>('opencode.path', ''), terminalCommand('opencode', this.server?.exe, this.ctx.env ?? process.env));
  }

  /**
   * `opencode auth login ...` for a terminal. The two major versions take different
   * arguments: 1.x `-p <provider> -m "<method label>"`, 2.x `<provider> --method <id>`.
   */
  terminalLoginArgs(target?: { provider: string; methodId?: string; methodLabel?: string; answers?: Record<string, unknown> }): string[] {
    const args = ['auth', 'login'];
    if (!target) return args;
    if (this.v2) {
      args.push(target.provider);
      if (target.methodId) args.push('--method', target.methodId);
      for (const [key, value] of Object.entries(target.answers ?? {})) args.push('--answer', `${key}=${String(value)}`);
    } else {
      args.push('-p', target.provider);
      if (target.methodLabel) args.push('-m', target.methodLabel);
    }
    return args;
  }

  async defaultModel(): Promise<ModelRef | undefined> {
    if (this.v2) return this.v2.defaultModel();
    const api = this.api();
    const [config, catalog] = await Promise.all([api.get<{ model?: string }>('config').catch(() => undefined), api.get<{ providers: OcProvider[]; default: Record<string, string> }>('config/providers')]);
    // The settings could not be read: which model the user set there is not known, and the first of the list is not it.
    if (!config) return undefined;
    if (config.model?.includes('/')) {
      const [providerId, ...rest] = config.model.split('/');
      return { providerId, modelId: rest.join('/') };
    }
    for (const p of catalog.providers) {
      const modelId = catalog.default?.[p.id] ?? Object.keys(p.models ?? {})[0];
      if (modelId) return { providerId: p.id, modelId };
    }
    return undefined;
  }

  async listAgents(): Promise<AgentInfo[]> {
    if (this.v2) return this.v2.listAgents();
    const agents = await this.api().get<{ name: string; description?: string; mode?: string; hidden?: boolean }[]>('agent');
    return agents.filter((a) => a.mode !== 'subagent' && !a.hidden).map((a) => ({ name: a.name, description: a.description }));
  }

  async listCommands(): Promise<SlashCommand[]> {
    if (this.v2) return this.v2.listCommands();
    try {
      return (await this.api().get<{ name: string; description?: string; source?: string; hints?: string[] }[]>('command')).map(mapCommand);
    } catch {
      return [];
    }
  }

  /* ------------------------------------------------------------- prompting */

  /** The system the server runs on, from a path it reports: it decides which `file:` links the server can open. */
  private async serverOs(): Promise<ServerOs> {
    // `home` and `state` are the server's own; `directory` can be our spelling of the project handed back.
    const hint = osOfExe(this.server?.exe);
    this.serverOsAsked ??= hint
      ? Promise.resolve(hint)
      : this.api()
          .get<{ directory?: string; home?: string; state?: string }>('path')
          .then((p) => osOfPath(p?.home) ?? osOfPath(p?.state) ?? osOfPath(p?.directory) ?? hostOs())
          .catch(() => hostOs());
    return this.serverOsAsked;
  }
  private serverOsAsked: Promise<ServerOs> | undefined;

  private async fileParts(attachments: Attachment[]): Promise<FilePart[]> {
    if (attachments.length === 0) return [];
    const os = await this.serverOs();
    return Promise.all(attachments.map((a) => toFilePartFor(a, os)));
  }

  async sendPrompt(sessionId: string, input: PromptInput): Promise<void> {
    await this.beforeTurn(sessionId);
    await this.starting; // which of the two servers it is, is known after that
    if (this.v2) return this.hand(() => this.second().sendPrompt(sessionId, input), true);
    const parts: unknown[] = [];
    if (input.text) parts.push({ type: 'text', text: input.text });
    parts.push(...(await this.fileParts(input.attachments)));
    if (parts.length === 0) return;
    await this.hand(() =>
      this.api(sessionId).post(`session/${sessionId}/prompt_async`, {
        parts,
        model: input.model ? { providerID: input.model.providerId, modelID: input.model.modelId } : undefined,
        agent: input.agent,
        // opencode's name for a model's thinking level.
        variant: input.effort,
      }),
      true,
    );
  }

  async runCommand(sessionId: string, name: string, args: string, input: PromptInput): Promise<void> {
    await this.beforeTurn(sessionId);
    await this.starting; // which of the two servers it is, is known after that
    if (this.v2) return this.hand(() => this.second().runCommand(sessionId, name, args, input), true);
    const files = await this.fileParts(input.attachments);
    this.emitter.fire({ type: 'session.status', sessionId, activity: 'busy' });
    // This call only returns once the command's turn has finished, so do not block on it;
    // progress arrives through the event stream.
    this.hand(() =>
      this.api(sessionId).post(
        `session/${sessionId}/command`,
        {
          command: name,
          arguments: args,
          agent: input.agent,
          model: input.model ? `${input.model.providerId}/${input.model.modelId}` : undefined,
          variant: input.effort,
          parts: files.length ? files : undefined,
        },
        { timeoutMs: 0 },
      ),
      true,
    )
      .catch((err) => {
        this.emitter.fire({ type: 'error', sessionId, message: errorMessage(err) });
        this.emitter.fire({ type: 'session.status', sessionId, activity: 'idle' });
      });
  }

  /** OpenCode 2 only (`capabilities.steer`); OpenCode 1 cannot take a message during a reply. */
  async steer(sessionId: string, input: PromptInput & { id: string }): Promise<boolean> {
    return this.v2 ? this.hand(() => this.second().steer(sessionId, input), true) : false;
  }

  /* Background commands are OpenCode 2's (`shells.ts`). OpenCode 1 has them for sub-agents only, and nothing a command starts outlives its call. */

  background(sessionId: string): BackgroundState {
    return this.v2?.shells.state(sessionId) ?? NO_BACKGROUND;
  }

  async stopBackgroundTask(sessionId: string, taskId: string): Promise<boolean> {
    return (await this.v2?.shells.stop(sessionId, taskId)) ?? false;
  }

  async backgroundOutput(_sessionId: string, taskId: string): Promise<string | undefined> {
    return this.v2?.shells.output(taskId);
  }

  async moveToBackground(sessionId: string): Promise<boolean> {
    return (await this.v2?.shells.move(sessionId)) ?? false;
  }

  async stopCommand(sessionId: string, callId: string): Promise<boolean> {
    return (await this.v2?.shells.stopCall(sessionId, callId)) ?? false;
  }

  async abort(sessionId: string): Promise<void> {
    if (this.v2) return this.v2.abort(sessionId);
    await this.api(sessionId).post(`session/${sessionId}/abort`);
  }

  /** OpenCode 1 gives no sign of what its terminal has open. */
  async elsewhere(ids: string[]): Promise<SessionElsewhere[]> {
    return (await this.v2?.elsewhere(ids)) ?? [];
  }

  async sessionActivity(sessionId: string): Promise<SessionActivity> {
    if (this.v2) return this.v2.sessionActivity(sessionId);
    // A failed request is not "idle": the caller decides what an unknown state means.
    const all = await this.api(sessionId).get<Record<string, { type?: string }>>('session/status');
    const type = all[sessionId]?.type;
    return type === 'busy' ? 'busy' : type === 'retry' ? 'retry' : 'idle';
  }

  async replyPermission(sessionId: string, requestId: string, reply: PermissionReply): Promise<void> {
    if (this.v2) return this.v2.replyPermission(sessionId, requestId, reply);
    try {
      await this.api(sessionId).post(`permission/${requestId}/reply`, { reply });
    } catch (err) {
      // opencode < 1.1 used a session-scoped endpoint.
      await this.api(sessionId)
        .post(`session/${sessionId}/permissions/${requestId}`, { response: reply })
        .catch(() => {
          throw err;
        });
    }
    this.emitter.fire({ type: 'permission.resolved', sessionId, requestId });
  }

  async replyQuestion(sessionId: string, requestId: string, answers: string[][] | null): Promise<void> {
    if (this.v2) return this.v2.replyQuestion(sessionId, requestId, answers);
    if (answers === null) await this.api(sessionId).post(`question/${requestId}/reject`);
    else await this.api(sessionId).post(`question/${requestId}/reply`, { answers });
    this.emitter.fire({ type: 'question.resolved', sessionId, requestId });
  }

  async forkSession(sessionId: string, messageId?: string): Promise<SessionInfo> {
    if (this.v2) return this.hand(() => this.second().forkSession(sessionId, messageId));
    return mapSession(this.remember(await this.hand(() => this.api(sessionId).post<OcSession>(`session/${sessionId}/fork`, messageId ? { messageID: messageId } : {}))));
  }

  async shareSession(sessionId: string, share: boolean): Promise<SessionInfo> {
    if (this.v2) throw new EngineError('This opencode version has no share links.');
    const s = share ? await this.api(sessionId).post<OcSession>(`session/${sessionId}/share`) : await this.api(sessionId).request<OcSession>('DELETE', `session/${sessionId}/share`);
    return mapSession(s);
  }

  async compactSession(sessionId: string, model?: ModelRef): Promise<void> {
    if (this.v2) return this.hand(() => this.second().compactSession(sessionId), true);
    const m = model ?? (await this.defaultModel());
    if (!m) throw new EngineError('Pick a model before compacting.');
    this.emitter.fire({ type: 'session.status', sessionId, activity: 'busy' });
    this.api(sessionId)
      .post(`session/${sessionId}/summarize`, { providerID: m.providerId, modelID: m.modelId }, { timeoutMs: 0 })
      .catch((err) => this.emitter.fire({ type: 'error', sessionId, message: errorMessage(err) }))
      .finally(() => this.emitter.fire({ type: 'session.status', sessionId, activity: 'idle' }));
  }

  async undo(sessionId: string): Promise<void> {
    if (this.v2) return this.v2.undo(sessionId);
    let messageId = this.lastUserMessage.get(sessionId);
    if (!messageId) {
      await this.getMessages(sessionId);
      messageId = this.lastUserMessage.get(sessionId);
    }
    if (!messageId) throw new EngineError('Nothing to undo.');
    await this.api(sessionId).post(`session/${sessionId}/revert`, { messageID: messageId });
  }

  /**
   * opencode can only take files back together with the messages (`revert`). To keep the
   * conversation, the revert runs in a throw-away copy of the session: the copy carries the
   * same file snapshots, the files go back, and the copy is deleted with its hidden messages.
   */
  async rewindFiles(sessionId: string, messageId: string): Promise<RewindResult> {
    if (this.v2) return this.v2.rewindFiles(sessionId, messageId);
    type Raw = { info: OcMessageInfo; parts: OcPart[] }[];
    const raw = await this.api(sessionId).get<Raw>(`session/${sessionId}/message`);
    const at = raw.findIndex((m) => m.info.id === messageId);
    if (at < 0) throw new EngineError('That message is no longer in this session.');
    const copy = await this.api(sessionId).post<OcSession>(`session/${sessionId}/fork`, {});
    try {
      const target = (await this.api(sessionId).get<Raw>(`session/${copy.id}/message`))[at];
      if (!target || target.info.role !== 'user') throw new EngineError('opencode could not find that message in its copy of the session.');
      await this.api(sessionId).post(`session/${copy.id}/revert`, { messageID: target.info.id });
    } finally {
      await this.api(sessionId).request('DELETE', `session/${copy.id}`).catch((err) => this.ctx.log.warn(`Could not remove the copy used for rewinding: ${errorMessage(err)}`));
    }
    return {};
  }

  async redo(sessionId: string): Promise<void> {
    if (this.v2) return this.v2.redo(sessionId);
    await this.api(sessionId).post(`session/${sessionId}/unrevert`);
  }

  /* ------------------------------------------------------------------- mcp */

  async listMcp(): Promise<McpServerInfo[]> {
    if (this.v2) return this.v2.listMcp();
    // opencode reports connection status per server; it does not expose per-server tool lists.
    return mapMcp((await this.api().get<Record<string, { status?: string; error?: string }>>('mcp')) ?? {});
  }

  /** The server only connects or disconnects now and forgets it when it ends: the switch is remembered here, for this project. */
  async setMcpEnabled(name: string, enabled: boolean): Promise<void> {
    await this.switchMcp(name, enabled);
    await opencodeMcpChoices(this.ctx).set(this.ctx.cwd(), name, enabled).catch((err) => this.ctx.log.warn(`opencode: could not remember the MCP server "${name}" (${errorMessage(err)}).`));
  }

  /** Pages OpenCode 1 could not open itself, by server: a sign-in that waits gets the address. */
  private tookAnswers = false;
  private readonly mcpPages = new Map<string, (url: string) => void>();

  async mcpSignIn(name: string, page: (url: string) => void, signal: AbortSignal): Promise<void> {
    if (this.v2) return this.v2.mcpSignIn(name, page, signal);
    // Every OpenCode 1 takes the browser's answer on the same port: held by another one, this sign-in would never end.
    if (!this.tookAnswers && !(await portFree(MCP_ANSWER_PORT))) throw new EngineError(`Another opencode on this computer is waiting for a sign-in (port ${MCP_ANSWER_PORT}). Close it, in a terminal or another VS Code window, and try again.`);
    this.tookAnswers = true;
    // OpenCode 1 opens the browser itself and answers once the user is through. It says when it could not open one.
    this.mcpPages.set(name, page);
    try {
      const r = await this.hand(() => this.api().request<{ status?: string; error?: string }>('POST', `mcp/${encodeURIComponent(name)}/auth/authenticate`, { timeoutMs: 10 * 60_000, signal }));
      if (r?.status !== 'connected') throw new EngineError(r?.error ?? `opencode could not connect ${name} after the sign-in.`);
    } catch (err) {
      throw signal.aborted ? new EngineError('The sign-in was cancelled.') : err;
    } finally {
      this.mcpPages.delete(name);
      this.emitter.fire({ type: 'mcp.changed' });
    }
  }

  async mcpReconnect(name: string): Promise<void> {
    await this.switchMcp(name, false).catch(() => undefined);
    await this.switchMcp(name, true);
  }

  async mcpFix(name: string): Promise<string> {
    const fix = /"protocol": "([\w-]+)"/.exec((await this.listMcp()).find((m) => m.name === name)?.fix ?? '')?.[1];
    if (!fix) throw new EngineError(`${name} needs no change any more.`);
    const env = this.ctx.env ?? process.env, cwd = this.ctx.cwd();
    const file = await setInOpencodeServer(name, 'protocol', fix, opencodeConfigFiles(env, cwd));
    if (!file) throw new EngineError(`${name} was not found in opencode's configuration.`, `Add "protocol": "${fix}" where it is set up.`);
    void this.restartWhenQuiet(`"protocol" was set for the MCP server ${name}: starting opencode again so that it reads it.`);
    return file;
  }

  private async switchMcp(name: string, enabled: boolean): Promise<void> {
    if (this.v2) return this.v2.setMcpEnabled(name, enabled);
    await this.api().post(`mcp/${encodeURIComponent(name)}/${enabled ? 'connect' : 'disconnect'}`);
    this.emitter.fire({ type: 'mcp.changed' });
  }

  /* ------------------------------------------- turned off for this project */

  /** OpenCode 1 reads both from the environment it is started with; OpenCode 2 is told about servers over its API. */
  projectSwitches(): ProjectSwitches {
    if (this.server && !this.server.owned) return { why: 'OpenHub did not start this opencode server (opencodeHub.opencode.serverUrl), so it leaves its servers and skills as they are.' };
    if (this.v2) return { mcp: 'next', why: 'OpenCode 2 gives OpenHub no way to turn skills off for one project.' };
    return { mcp: 'next', skills: 'next' };
  }

  async projectOffChanged(before: ProjectOff): Promise<void> {
    const off = this.ctx.projectOff?.('opencode');
    if (!off || !this.server?.owned || this.state.state !== 'ready') return;
    // The skills' rule is part of what the server is started with. Sessions are kept.
    if (off.skills !== before.skills && !this.v2) return void (await this.restart());
    for (const name of off.mcp.filter((n) => !before.mcp.includes(n))) await this.switchMcp(name, false);
    for (const name of before.mcp.filter((n) => !off.mcp.includes(n))) await this.switchMcp(name, true);
  }

  /** Put OpenCode 2's MCP servers as the user left them: it starts with what its config files say. */
  private async v2Switches(): Promise<void> {
    const v2 = this.v2!;
    const wanted = Object.entries(startingSwitches(await opencodeMcpChoices(this.ctx).of(this.ctx.cwd()), this.ctx.projectOff?.('opencode').mcp ?? []));
    if (!wanted.length) return;
    // One that is as it should be is left alone, and one that is gone from the config is no error.
    const now = await v2.listMcp().catch(() => []);
    await Promise.all(
      wanted.map(async ([name, on]) => {
        const server = now.find((s) => s.name === name);
        if (now.length && (!server || server.enabled === on)) return;
        await v2.setMcpEnabled(name, on).catch((err) => this.ctx.log.warn(`opencode: could not turn ${on ? 'on' : 'off'} the MCP server "${name}" as you left it: ${errorMessage(err)}`));
      }),
    );
  }

  async mcpConfigs(): Promise<Record<string, McpServerConfig> | undefined> {
    if (this.v2 || !this.server?.owned) return undefined;
    return opencodeMcpConfigs((await this.api().get<{ mcp?: unknown }>('config'))?.mcp);
  }
}

export type FilePart = { type: 'file'; mime: string; filename: string; url: string };

/**
 * An attachment as an opencode file part the server can read. A file the server cannot open by
 * its path (a network share or WSL folder on Windows, a path from another system) is sent as its content.
 */
export async function toFilePartFor(a: Attachment, os: ServerOs = hostOs(), platform: NodeJS.Platform = process.platform): Promise<FilePart> {
  if (a.dataUrl || a.fileType || (a.text !== undefined && !a.path)) return toFilePart(a);
  const link = fileUrlFor(a.path, os, platform);
  if (link) return toFilePart(a, link);
  const inline = await inlineAttachment(a);
  return { type: 'file', mime: inline.mime, filename: a.name, url: inline.url };
}

/** Sessions of one project asked for at once: all of them, for any history a person can build up. */
const SESSION_LIMIT = 100_000;

/** Convert an attachment into an opencode `FilePartInput`. */
export function toFilePart(a: Attachment, link?: URL): FilePart {
  if (a.dataUrl) return { type: 'file', mime: a.mime, filename: a.name, url: a.dataUrl };
  // Text that has no file on disk: an unsaved selection, a file dropped from outside the editor, a session digest.
  // A document carries what OpenHub read in it: opencode's own reader refuses anything that is not text.
  if (a.fileType || (a.text !== undefined && !a.path)) {
    return { type: 'file', mime: 'text/plain', filename: a.name, url: `data:text/plain;base64,${Buffer.from(a.text ?? nameOnlyNote(a), 'utf8').toString('base64')}` };
  }
  const url = link ?? pathToFileURL(a.path ?? a.name);
  if (a.range) {
    url.searchParams.set('start', String(a.range.startLine));
    url.searchParams.set('end', String(a.range.endLine));
  }
  // opencode reads text files itself; it expects text/plain (or application/x-directory) for file:// URLs.
  const mime = a.mime === 'application/x-directory' || a.mime.startsWith('image/') || a.mime === 'application/pdf' ? a.mime : 'text/plain';
  return { type: 'file', mime, filename: a.name, url: url.toString() };
}

export { mapUsage };
