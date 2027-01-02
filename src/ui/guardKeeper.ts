import type { Engine } from '../core/engine';
import type { Safety } from '../core/safety';
import type { EnvReport } from '../core/safety';
import type { EngineEvent, EngineId, PermissionReply, PermissionRequest, ToolPart } from '../shared/types';
import { ENGINE_LABELS } from '../shared/types';
import { DEFAULT_PROTECTED, protectedBy, shortFile } from '../shared/protectedFiles';
import { envHintFor, toolCommand } from '../shared/guard';
import type { GuardAction, GuardState, GuardStop } from '../shared/guard';
import type { Logger } from '../core/engine';
import type { NoticeMemory } from './noticeMemory';
import type { CarefulKeeper } from './carefulKeeper';

/** What the keeper needs from the chat controller. */
export interface GuardKeeperHost {
  log: Logger;
  memory: NoticeMemory;
  safety: Safety;
  engines: Map<EngineId, Engine>;
  /** Auto mode after outside content. */
  careful: CarefulKeeper;
  /** The engine hands its calls to OpenHub before they run (`OutputCheck.holds`). */
  holds(engine: EngineId): boolean;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  input(options: { title: string; prompt?: string; value?: string; placeholder?: string }): Promise<string | undefined>;
  openSettings(query: string): Promise<void>;
  /** The open conversation. */
  current(): { engine: EngineId; sessionId: string | undefined; busy: boolean };
  /** Send a message through the chat's normal path (the same as the Send button). */
  send(text: string): Promise<void>;
  /** Restart the active engine (only called while it is idle). */
  restart(engine: EngineId): Promise<void>;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  /** Publish `ViewState.guard`. */
  publish(guard: GuardState): void;
}

const CODEX_INFO = 'codex-guard';

/**
 * Codex runs a command in its sandbox without asking, and asks about one that is to leave it, in Ask
 * mode: the request comes right behind the step. A command nobody is asked about is stopped after this.
 */
export const CODEX_GRACE_MS = 120;
/** How long Claude Code gets to ask about a Bash call it streamed, before the guard decides it will not ask. */
export const ASK_GRACE_MS = 1500;

/**
 * The chat's side of the clean environment, protected files and the command guard: it answers
 * opencode's requests for protected files, marks dangerous permission requests, stops a reply
 * when an engine runs a dangerous command without asking, and keeps `ViewState.guard`.
 */
export class GuardKeeper {
  private state: GuardState;
  /** Variables already hinted at, per session. */
  private hinted = new Set<string>();
  /** Tool calls already judged by the stop watch (and calls the user let through). */
  private judged = new Set<string>();
  /** Calls a permission request was asked for: the engine asks, so the watch does not stop them. */
  private asked = new Set<string>();
  private waits = new Map<string, ReturnType<typeof setTimeout>>();
  /** Commands the user let run once after a stop ("Let it continue"), per session. */
  private letThrough = new Map<string, Set<string>>();

  constructor(private readonly host: GuardKeeperHost) {
    this.state = this.fresh();
    host.safety.onReport((r) => this.reported(r));
    // Where the hooks hold a step, it has been asked about before the engine's own question comes.
    host.safety.careful = (engine, request) => !host.holds(engine) && !!host.careful.flag(engine, request);
  }

  dispose(): void {
    for (const t of this.waits.values()) clearTimeout(t);
    this.waits.clear();
  }

  /** The settings changed: read them again. */
  refresh(): void {
    this.publish({ ...this.fresh(), notices: this.state.notices, hint: this.state.hint, stops: this.state.stops, codexInfoSeen: this.state.codexInfoSeen });
  }

  get view(): GuardState {
    return this.state;
  }

  private fresh(): GuardState {
    const s = this.host.safety;
    const engines = Object.fromEntries((['opencode', 'claude-code', 'codex', 'grok', 'vscode-lm', 'direct'] as EngineId[]).map((e) => [e, s.protection(e)])) as GuardState['engines'];
    return {
      envClean: s.envEnabled(),
      notices: {},
      hint: undefined,
      allowed: s.allowed(),
      protectedOn: s.protectedEnabled(),
      patterns: s.protectedPatterns(),
      home: s.home,
      engines,
      guardOn: s.guardEnabled(),
      careful: this.host.careful.enabled(),
      stops: [],
      codexInfoSeen: this.host.memory.closed(CODEX_INFO),
      codexSandbox: this.host.config<string>('codex.sandbox', 'workspace-write'),
    };
  }

  private publish(next: GuardState): void {
    this.state = next;
    this.host.publish(next);
  }

  /* ---------------------------------------------------------- environment */

  private reported(r: EnvReport): void {
    const engines = { ...this.state.engines, [r.engine]: this.host.safety.protection(r.engine) };
    const notices = { ...this.state.notices };
    const show = (r.removed.length > 0 || r.external) && !this.host.memory.closed(`env:${r.engine}:${r.signature}`);
    if (show) notices[r.engine] = { engine: r.engine, removed: r.removed, kept: r.kept, external: r.external };
    else delete notices[r.engine];
    this.publish({ ...this.state, engines, notices, allowed: this.host.safety.allowed() });
  }

  /* ---------------------------------------------------- permission requests */

  /**
   * A permission request arrives. Returns the reply OpenHub gives by itself (a protected file:
   * refused, or allowed with the user's one-time pass), or undefined when the user is asked.
   * A dangerous command gets `request.danger`.
   */
  permission(engine: EngineId, request: PermissionRequest): PermissionReply | undefined {
    if (request.callId) this.asked.add(`${engine}|${request.sessionId}|${request.callId}`);
    const safety = this.host.safety;
    const patterns = safety.activePatterns();
    if (patterns.length && /^(read|edit|write|list|glob|grep)$/i.test(request.kind) && request.paths?.length) {
      const ctx = safety.paths();
      const file = request.paths.find((p) => protectedBy(p, patterns, ctx));
      if (file) {
        if (safety.take(request.sessionId, file)) {
          this.host.log.info(`Allowed once: ${request.kind} ${file}`);
          return 'once';
        }
        this.host.log.info(`Blocked: ${request.kind} ${file} (protected file)`);
        return 'reject';
      }
    }
    const danger = safety.requestDanger(request);
    // Asked about a moment ago, before the engine came to its own question.
    if (danger && !request.careful && this.host.careful.allowedByHand(engine, request)) return 'once';
    if (danger) request.danger = danger;
    const careful = this.host.careful.flag(engine, request);
    if (careful) request.careful = careful;
    return undefined;
  }

  /* --------------------------------------------------------- tool calls */

  /** Every engine event (any session): hints for missing variables, and the stop watch. */
  event(engine: EngineId, event: EngineEvent): void {
    this.host.careful.event(engine, event);
    if (event.type !== 'part.updated' || event.part.type !== 'tool') return;
    const part = event.part;
    this.watch(engine, event.sessionId, part);
    this.hint(engine, event.sessionId, part);
  }

  private hint(engine: EngineId, sessionId: string, part: ToolPart): void {
    const report = this.host.safety.report(engine);
    if (!report?.removed.length) return;
    const allowed = new Set(this.host.safety.allowed().map((n) => n.toUpperCase()));
    const found = envHintFor(part, report.removed.map((r) => r.name).filter((n) => !allowed.has(n.toUpperCase())));
    if (!found) return;
    const key = `${engine}|${sessionId}|${found.name}`;
    if (this.hinted.has(key)) return;
    this.hinted.add(key);
    this.publish({ ...this.state, hint: { engine, sessionId, cli: found.cli, name: found.name } });
  }

  /**
   * An engine that does not ask OpenHub before a command (Codex inside its sandbox; Claude Code when its own
   * settings allow Bash, or with permissions bypassed): a dangerous command is stopped as it
   * starts. It may have run already; the card says so.
   */
  private watch(engine: EngineId, sessionId: string, part: ToolPart): void {
    // Only for a careful Auto mode, and only while its plugin is not there yet: opencode asks about the rest.
    const bare = !this.host.holds(engine);
    if (engine !== 'codex' && engine !== 'claude-code' && engine !== 'grok' && !(engine === 'opencode' && bare)) return;
    if (part.status !== 'running' && part.status !== 'pending') {
      const t = this.waits.get(`${sessionId}|${part.callId}`);
      if (t) {
        clearTimeout(t);
        this.waits.delete(`${sessionId}|${part.callId}`);
      }
      return;
    }
    const key = `${engine}|${sessionId}|${part.callId}`;
    if (this.judged.has(key)) return;
    const command = toolCommand(part);
    if (!command) return;
    this.judged.add(key);
    if (this.letThrough.get(sessionId)?.delete(command)) return;
    const danger = engine === 'opencode' ? undefined : this.host.safety.dangerOf(command);
    const careful = !danger && bare ? this.host.careful.unasked(engine, sessionId, command) : undefined;
    const why = danger ?? careful;
    if (!why) return;
    const stop = () => void this.stop(engine, sessionId, command, why, !!careful);
    // In Auto mode Codex's own reviewer would decide: the guard comes first.
    const codexAsks = engine === 'codex' && this.host.config<string>('approvals', 'ask') !== 'auto' && this.host.config<string>('codex.sandbox', 'workspace-write') !== 'danger-full-access' && this.host.config<boolean>('codex.stream', true) !== false;
    if (engine === 'codex' && !codexAsks) return stop();
    // With permissions bypassed Claude Code never asks.
    if (engine === 'claude-code' && this.host.config<string>('claudeCode.permissionMode', 'acceptEdits') === 'bypassPermissions') return stop();
    // Otherwise it streams the call before it asks about it (in Auto mode too: OpenHub asks about
    // a dangerous command). If no request comes, its own settings let the command run unasked.
    this.waits.set(
      `${sessionId}|${part.callId}`,
      setTimeout(() => {
        this.waits.delete(`${sessionId}|${part.callId}`);
        if (!this.asked.has(key)) stop();
      }, engine === 'codex' ? CODEX_GRACE_MS : ASK_GRACE_MS),
    );
  }

  private async stop(engine: EngineId, sessionId: string, command: string, danger: { reason: string; emphasis?: string }, careful: boolean): Promise<void> {
    this.host.log.warn(`Command guard: stopped ${ENGINE_LABELS[engine]} before "${command}" (${danger.reason})`);
    const stop: GuardStop = { engine, sessionId, command, reason: danger.reason, emphasis: danger.emphasis, ...(careful ? { careful } : {}) };
    this.publish({ ...this.state, stops: [...this.state.stops.filter((s) => s.sessionId !== sessionId), stop] });
    await this.host.engines.get(engine)?.abort(sessionId).catch((err: unknown) => this.host.log.warn(`guard stop: ${err instanceof Error ? err.message : String(err)}`));
  }

  /** Auto mode's care was switched on or off: an opencode that was started without its plugin gets it now. */
  carefulChanged(): void {
    this.refresh();
    if (this.host.careful.enabled()) void this.host.engines.get('opencode')?.rulesChanged?.().catch((err: unknown) => this.host.log.warn(`Careful Auto: ${err instanceof Error ? err.message : String(err)}`));
  }

  /**
   * The protected files changed. Claude Code and the MCP tools read them at their next call;
   * opencode was started with them, so it starts again (when it is idle; otherwise it is said).
   */
  private async rulesChanged(): Promise<void> {
    this.refresh();
    const { engine, busy } = this.host.current();
    if (engine !== 'opencode' || this.host.config<string>('opencode.serverUrl', '').trim()) return;
    if (busy) return this.host.notify('info', 'opencode gets the new protected files when it starts again, after this reply.');
    this.host.notify('info', 'Restarting opencode with the new protected files.');
    await this.host.restart('opencode');
  }

  /* -------------------------------------------------------------- actions */

  async handle(msg: GuardAction): Promise<void> {
    const safety = this.host.safety;
    switch (msg.action) {
      case 'allowEnv': {
        await safety.allow(msg.name);
        const { engine, busy } = this.host.current();
        const hint = this.state.hint?.name === msg.name ? undefined : this.state.hint;
        const notices = { ...this.state.notices };
        const n = notices[engine];
        if (n) notices[engine] = { ...n, removed: n.removed.filter((r) => r.name !== msg.name), kept: [...n.kept, { name: msg.name, reason: 'allowed for this project' }] };
        this.publish({ ...this.state, allowed: safety.allowed(), hint, notices });
        if (busy) return this.host.notify('info', `Allowed ${msg.name} for this project. ${ENGINE_LABELS[engine]} gets it when it starts again: after this reply, use "Try again" in /doctor or reload the window.`);
        this.host.notify('info', `Allowed ${msg.name} for this project. Restarting ${ENGINE_LABELS[engine]} so the agent gets it.`);
        await this.host.restart(engine);
        return;
      }
      case 'disallowEnv':
        await safety.disallow(msg.name);
        this.publish({ ...this.state, allowed: safety.allowed() });
        return this.host.notify('info', `${msg.name} is taken out again from the next start of an engine.`);
      case 'dismissNotice': {
        const report = safety.report(msg.engine);
        if (report) this.host.memory.close(`env:${msg.engine}:${report.signature}`);
        const notices = { ...this.state.notices };
        delete notices[msg.engine];
        return this.publish({ ...this.state, notices });
      }
      case 'showNotice': {
        const { engine } = this.host.current();
        const report = safety.report(engine);
        if (!safety.envEnabled()) return this.host.notify('info', 'OpenHub passes your whole environment to the engines: "opencodeHub.environment.clean" is off.');
        if (!report) return this.host.notify('info', `${ENGINE_LABELS[engine]} has not started a process yet, so nothing was removed so far.`);
        if (!report.removed.length && !report.external) return this.host.notify('info', `${ENGINE_LABELS[engine]} started without removing anything: no variable looked like a secret${report.kept.length ? ` (kept: ${report.kept.map((k) => k.name).join(', ')})` : ''}.`);
        return this.publish({ ...this.state, notices: { ...this.state.notices, [engine]: { engine, removed: report.removed, kept: report.kept, external: report.external } } });
      }
      case 'dismissHint':
        return this.publish({ ...this.state, hint: undefined });
      case 'allowOnce': {
        const { engine, sessionId } = this.host.current();
        if (!sessionId) return;
        if (!safety.protection(engine).allowOnce) return this.host.notify('warn', `${ENGINE_LABELS[engine]} does not ask OpenHub before it opens a file, so one read cannot be allowed. Take the file off the list under Protected files instead.`);
        safety.grant(sessionId, msg.path);
        const name = shortFile(msg.path, safety.paths());
        return this.host.send(`You may open ${name} now. I allowed it once.`);
      }
      case 'setProtected':
        await this.host.updateConfig('protectedFiles.enabled', msg.on);
        return this.rulesChanged();
      case 'setCareful':
        await this.host.updateConfig('carefulAuto', msg.on);
        return this.carefulChanged();
      case 'setPatterns':
        await this.host.updateConfig('protectedFiles.patterns', [...new Set(msg.patterns.map((p) => p.trim()).filter(Boolean))]);
        return this.rulesChanged();
      case 'addPattern': {
        const value = await this.host.input({ title: 'Protect a file', prompt: 'A file name (secrets.json, *.p12) or a path (~/.kube/config, config/prod.yml). * matches within a name.', placeholder: '*.p12' });
        if (!value?.trim()) return;
        await this.host.updateConfig('protectedFiles.patterns', [...new Set([...safety.protectedPatterns(), value.trim()])]);
        return this.rulesChanged();
      }
      case 'resetPatterns':
        await this.host.updateConfig('protectedFiles.patterns', [...DEFAULT_PROTECTED]);
        return this.rulesChanged();
      case 'stopChoice': {
        const stop = this.state.stops.find((s) => s.sessionId === msg.sessionId);
        if (!stop || stop.settled) return;
        this.publish({ ...this.state, stops: this.state.stops.map((s) => (s === stop ? { ...s, settled: msg.choice } : s)) });
        if (msg.choice === 'continued') {
          const set = this.letThrough.get(stop.sessionId) ?? new Set<string>();
          set.add(stop.command);
          this.letThrough.set(stop.sessionId, set);
          await this.host.send(`Go on with what you were doing. OpenHub stopped \`${stop.command}\` before; you may run it this time.`);
        }
        return;
      }
      case 'codexInfoSeen':
        if (this.state.codexInfoSeen) return;
        // Once is enough: twice closed is never again.
        this.host.memory.close(CODEX_INFO);
        this.host.memory.close(CODEX_INFO);
        return this.publish({ ...this.state, codexInfoSeen: true });
      case 'openSettings':
        return this.host.openSettings(msg.query);
    }
  }
}
