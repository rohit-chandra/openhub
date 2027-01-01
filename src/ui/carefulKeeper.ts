import { existsSync } from 'node:fs';
import * as path from 'node:path';
import type { Engine, Logger } from '../core/engine';
import type { ToolCall } from '../core/outputCheck';
import type { KeyValueStore } from '../core/usageLedger';
import { mcpOf } from '../shared/ask';
import { carefulAsk, mcpTool, readsOutside, scriptOf, stepSends } from '../shared/carefulAuto';
import type { Outside, Sending, Step } from '../shared/carefulAuto';
import { commandOf } from '../shared/commandGuard';
import { toolCommand } from '../shared/guard';
import type { Attachment, CarefulAsk, ChatMessage, EngineEvent, EngineId, Part, PermissionReply, PermissionRequest } from '../shared/types';

/** What the keeper needs from the chat controller. */
export interface CarefulHost {
  log: Logger;
  state: KeyValueStore;
  engines: Map<EngineId, Engine>;
  config<T>(key: string, fallback: T): T;
  /** Auto mode is on. */
  auto(): boolean;
  /** The open conversation, for what was read in it before this window knew it. */
  open(): { engine: EngineId; sessionId: string | undefined; messages: readonly ChatMessage[] };
  cwd(): string | undefined;
  /** The chat a sub-agent's session belongs to. */
  rootOf(engine: EngineId, sessionId: string): string;
  /** The MCP servers of an engine, as far as they are known. */
  servers(engine: EngineId): string[];
  /** Show an approval and wait for the user. An aborted signal takes it back, as a no. */
  ask(engine: EngineId, request: Omit<PermissionRequest, 'id'>, signal: AbortSignal): Promise<PermissionReply>;
}

const READ_KEY = 'careful.read';
/** Chats remembered, and things remembered of each. */
const MAX_CHATS = 200;
const MAX_READ = 3;
/** An answer counts for the engine's own question about the same step this long: it comes right behind. */
const SAME_STEP_MS = 15_000;

export const DENIED = 'The user denied this step, which OpenHub asked about because content from outside was read in this chat. Do not try it again or in another way. Ask the user how to go on.';

interface Judged {
  careful: CarefulAsk;
  sends: Sending[];
}

/**
 * Auto mode gets careful after outside content: remembers per chat what an agent read from
 * outside, and holds a step that sends, publishes or installs until the user has answered.
 *
 * The step is held where every engine hands OpenHub its tool calls before they run
 * (`OutputCheck.before`), so also where the engine itself would not ask. Without those hooks it
 * is only asked about when the engine asks OpenHub (`permission`), and a command that starts
 * unasked stops the reply (`GuardKeeper.watch`).
 */
export class CarefulKeeper {
  private readonly read: Record<string, Outside[]>;
  /** "Allow in this chat", in this window. */
  private readonly allowed = new Map<string, Set<string>>();
  /** Steps the user has just allowed by hand: the engine's own question about them is answered. */
  private answered: { engine: EngineId; session: string; id?: string; command?: string; at: number }[] = [];
  private readonly holds = new Map<string, { engine: EngineId; session: string; stop: AbortController }>();
  private seq = 0;

  constructor(private readonly host: CarefulHost) {
    const kept = host.state.get<Record<string, Outside[]>>(READ_KEY);
    this.read = kept && typeof kept === 'object' ? { ...kept } : {};
  }

  /** `opencodeHub.carefulAuto`. */
  enabled(): boolean {
    return this.host.config<boolean>('carefulAuto', true) !== false;
  }

  private on(): boolean {
    return this.enabled() && this.host.auto();
  }

  private key(engine: EngineId, session: string): string {
    return `${engine}|${this.host.rootOf(engine, session)}`;
  }

  /* ------------------------------------------------------- what was read */

  private note(engine: EngineId, session: string, outside: Outside | undefined): void {
    if (!outside) return;
    const key = this.key(engine, session);
    const known = this.read[key] ?? [];
    if (known.at(-1)?.name === outside.name && known.at(-1)?.did === outside.did) return;
    const next = [...known.filter((o) => o.name !== outside.name), outside].slice(-MAX_READ);
    // Noted again means last in line: the oldest chats are forgotten first.
    delete this.read[key];
    this.read[key] = next;
    const chats = Object.keys(this.read);
    for (const old of chats.slice(0, Math.max(0, chats.length - MAX_CHATS))) delete this.read[old];
    void Promise.resolve(this.host.state.update(READ_KEY, { ...this.read })).catch((err) => this.host.log.warn(`Careful Auto: ${String(err)}`));
  }

  /** What the user attached: an issue or a pull request was written by somebody else. */
  attached(engine: EngineId, session: string, attachments: readonly Attachment[]): void {
    for (const a of attachments) if (a.context === 'github') this.note(engine, session, { did: 'reading a GitHub issue', name: `the attached ${a.name}` });
  }

  private step(engine: EngineId, tool: string, input: unknown, readOnly?: boolean): Step {
    const mcp = mcpTool(tool, this.host.servers(engine), engine === 'opencode') ?? (engine === 'direct' || engine === 'vscode-lm' ? /^(?<server>.+?)__(?<tool>.+)$/.exec(tool)?.groups : undefined);
    return { tool, input, ...(mcp ? { mcp: { server: mcp.server, tool: mcp.tool } } : {}), ...(readOnly === undefined ? {} : { readOnly }) };
  }

  private noteParts(engine: EngineId, session: string, parts: readonly Part[]): void {
    for (const p of parts) {
      // A step that failed can have shown its output all the same; one that was refused read nothing.
      if (p.type !== 'tool' || !(p.status === 'completed' || (p.status === 'error' && p.output))) continue;
      const command = toolCommand(p);
      this.note(engine, session, readsOutside(command ? { tool: 'bash', input: { command } } : this.step(engine, p.tool, p.input)));
    }
  }

  /** Every engine event, of any chat. */
  event(engine: EngineId, event: EngineEvent): void {
    if (event.type === 'part.updated') this.noteParts(engine, event.sessionId, [event.part]);
    // The server of opencode goes on when a reply is stopped there: nobody waits for the answer any more.
    else if (event.type === 'session.status' && event.activity === 'idle' && engine === 'opencode') this.drop(engine, event.sessionId);
    else if (event.type === 'engine.status' && event.status.state === 'unavailable') this.drop(engine);
    else if (event.type === 'session.deleted') {
      this.drop(engine, event.sessionId);
      const key = `${engine}|${event.sessionId}`;
      this.allowed.delete(key);
      if (this.read[key]) {
        delete this.read[key];
        void Promise.resolve(this.host.state.update(READ_KEY, { ...this.read })).catch(() => undefined);
      }
    }
  }

  /** A step is done, whichever engine ran it (`OutputCheck.after`). */
  async ran(call: ToolCall): Promise<void> {
    if (!this.enabled()) return;
    const outside = readsOutside(this.step(call.engine, call.tool, call.input));
    if (outside) this.note(call.engine, await this.sessionOf(call), outside);
  }

  /* ------------------------------------------------------- what is asked */

  private judge(engine: EngineId, session: string, step: Step, cwd: string | undefined): Judged | undefined {
    const key = this.key(engine, session);
    const allowed = this.allowed.get(key);
    const sends = stepSends(step, { hasBin: (name) => this.hasBin(name, cwd) }).filter((s) => !allowed?.has(s.key));
    if (!sends.length) return undefined;
    const open = this.host.open();
    // A chat from a terminal, or a copy of one: what it read stands in its steps.
    if (!this.read[key] && open.engine === engine && open.sessionId && this.key(engine, open.sessionId) === key) for (const m of open.messages) if (m.role === 'assistant') this.noteParts(engine, open.sessionId, m.parts);
    const read = this.read[key];
    return read?.length ? { careful: carefulAsk(read, sends), sends } : undefined;
  }

  private hasBin(name: string, cwd: string | undefined): boolean {
    if (!/^(?:@[\w.-]+\/)?[\w.-]+$/.test(name)) return false;
    for (let dir = path.resolve(cwd ?? this.host.cwd() ?? '.'), i = 0; i < 30; i++) {
      if (['', '.cmd'].some((end) => existsSync(path.join(dir, 'node_modules', '.bin', `${name.split('/').pop()}${end}`)))) return true;
      if (path.dirname(dir) === dir) break;
      dir = path.dirname(dir);
    }
    return false;
  }

  /** The chat of a call: Claude Code and Codex name it by an id of their own. */
  private async sessionOf(call: ToolCall): Promise<string> {
    const open = this.host.open();
    const own = call.session && (this.host.engines.get(call.engine)?.sessionOf ? await this.host.engines.get(call.engine)!.sessionOf!(call.session) : call.session);
    return this.host.rootOf(call.engine, own || (open.engine === call.engine && open.sessionId) || call.session || '');
  }

  private isAnswered(engine: EngineId, session: string, id: string | undefined, command: string | undefined): boolean {
    const chat = this.host.rootOf(engine, session);
    // Some models number their calls anew in every reply, so the id alone names no step.
    return this.answered.some((a) => a.engine === engine && a.session === chat && Date.now() - a.at < SAME_STEP_MS && a.command === command && (a.id && id ? a.id === id : !!command));
  }

  /** The user allowed a step by hand. */
  allow(engine: EngineId, session: string, id: string | undefined, command: string | undefined): void {
    this.answered = [...this.answered, { engine, session: this.host.rootOf(engine, session), ...(id ? { id } : {}), ...(command ? { command } : {}), at: Date.now() }].slice(-50);
  }

  /** Whether the user has just allowed this very step: then the engine's own question needs no second answer. */
  allowedByHand(engine: EngineId, request: PermissionRequest): boolean {
    return this.isAnswered(engine, request.sessionId, request.callId, commandOf(request.kind, request.detail));
  }

  /**
   * A step is about to run, in any engine (`OutputCheck.before`): why it must not, once the user
   * has said no. `signal`: the engine does not wait any more.
   */
  async hold(call: ToolCall, signal?: AbortSignal): Promise<string | undefined> {
    if (!this.on()) return undefined;
    const step = this.step(call.engine, call.tool, call.input, call.readOnly);
    if (!stepSends(step).length) return undefined;
    const session = await this.sessionOf(call);
    const command = commandOf(step.mcp ? 'mcp' : call.tool, undefined, call.input) ?? scriptOf(step);
    const judged = this.judge(call.engine, session, step, call.cwd);
    if (!judged || this.isAnswered(call.engine, session, call.id, command)) return undefined;
    const stop = new AbortController();
    const hold = `hold_${++this.seq}`;
    this.holds.set(hold, { engine: call.engine, session, stop });
    this.host.log.info(`Careful Auto: asking before "${(command ?? call.tool).slice(0, 80)}" (${judged.careful.short})`);
    try {
      const request = {
        sessionId: session,
        kind: command ? 'bash' : 'mcp',
        title: command ? 'Run a command?' : `Allow ${step.mcp?.tool ?? call.tool} (${step.mcp?.server ?? ''} MCP server)?`,
        detail: command ?? JSON.stringify(call.input, null, 2),
        ...(call.id ? { callId: call.id } : {}),
        ...(step.mcp ? { mcp: step.mcp } : {}),
        careful: judged.careful,
      };
      const reply = await this.host.ask(call.engine, request, signal ? AbortSignal.any([signal, stop.signal]) : stop.signal);
      if (reply === 'reject') return DENIED;
      if (reply === 'always') this.allowAlways(call.engine, session, judged.sends);
      this.allow(call.engine, session, call.id, command);
      return undefined;
    } finally {
      this.holds.delete(hold);
    }
  }

  private allowAlways(engine: EngineId, session: string, sends: readonly Sending[]): void {
    const key = this.key(engine, session);
    this.allowed.set(key, new Set([...(this.allowed.get(key) ?? []), ...sends.map((s) => s.key)]));
  }

  private stepOf(engine: EngineId, r: Pick<PermissionRequest, 'kind' | 'detail' | 'mcp' | 'readOnlyServer'>): Step {
    const command = commandOf(r.kind, r.detail);
    const mcp = r.mcp ?? mcpOf(r as PermissionRequest, this.host.servers(engine));
    return command ? { tool: 'bash', input: { command } } : { tool: r.kind, input: undefined, ...(mcp ? { mcp } : {}), ...(r.readOnlyServer ? { readOnly: true } : {}) };
  }

  /** Why Auto must not answer this request of an engine, when it would send something after outside content. */
  flag(engine: EngineId, request: Omit<PermissionRequest, 'id'>, auto = this.on()): CarefulAsk | undefined {
    if (request.careful) return request.careful;
    if (!auto || !this.enabled() || this.isAnswered(engine, request.sessionId, request.callId, commandOf(request.kind, request.detail))) return undefined;
    return this.judge(engine, request.sessionId, this.stepOf(engine, request), undefined)?.careful;
  }

  /** "Allow in this chat" on a request the engine itself had asked. */
  always(engine: EngineId, request: PermissionRequest): void {
    this.allowAlways(engine, request.sessionId, stepSends(this.stepOf(engine, request)));
  }

  /** For an engine without hooks: a command that runs without having been asked about. */
  unasked(engine: EngineId, session: string, command: string): { reason: string } | undefined {
    if (!this.on()) return undefined;
    const judged = this.judge(engine, session, { tool: 'bash', input: { command } }, undefined);
    return judged && { reason: `It ${judged.careful.short}. ${judged.careful.why}` };
  }

  /** The reply was stopped: what waits is not run. */
  drop(engine?: EngineId, session?: string): void {
    for (const h of this.holds.values()) if (!engine || (h.engine === engine && (!session || h.session === session))) h.stop.abort();
  }
}
