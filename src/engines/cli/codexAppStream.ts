import { CODEX_UNREACHABLE } from '../../shared/failure';
import { MAX_TOOL_OUTPUT } from '../../shared/steps';
import type { TurnSink } from './claudeStream';
import type { Params } from './codexServer';
import { CodexStreamTranslator } from './codexStream';
import { codexTotals, codexTurnUsage } from './usageRepair';
import type { CodexTotals } from './usageRepair';

type Json = Record<string, unknown>;

/** How often the output of a running command is passed on; a whole part goes out each time. */
const OUTPUT_EVERY_MS = 200;

/**
 * Translates the notifications of `codex app-server` for one turn. Text, reasoning summaries and
 * command output are passed on piece by piece; everything else is brought into the shape of
 * `codex exec --json` and handled by `CodexStreamTranslator`, so both ways look the same.
 *
 * A process serves several conversations, and a sub-agent is a conversation of its own: only what
 * carries this turn's thread is shown. Sub-agents are recognised by the turn they stem from.
 */
export class CodexAppTranslator {
  /** The thread's token totals after this turn, or as far as it got when it was stopped. */
  totals: CodexTotals | undefined;
  error: string | undefined;
  turnId: string | undefined;
  finished = false;
  private readonly base: CodexStreamTranslator;
  private readonly warned = new Set<string>();
  /** The message or thought that is being written, and what has been passed on of each. */
  private open: string | undefined;
  private readonly sent = new Map<string, string>();
  /** Steps that report while a message is being written wait for its end, or they would cut it in two. */
  private held: (() => void)[] = [];
  /** Commands and other steps that have started and not ended. */
  private readonly running = new Map<string, Json>();
  /** When each step started, in order: what came after a command shows that the reply went on from it. */
  private readonly started = new Map<string, number>();
  /** User messages the turn has read: its own, then the ones handed over while it works. */
  private userMessages = 0;
  /** A message handed over with `turn/steer` was read here. */
  onSteered: (() => void) | undefined;
  private readonly output = new Map<string, { text: string; at: number; timer?: ReturnType<typeof setTimeout> }>();
  /** File changes as Codex sent them, with their text: a request for approval names only the step. */
  private readonly changes = new Map<string, unknown>();
  /** The reviewer of Codex decided about a step of this turn, or of one of its agents. */
  onReview: ((p: Params) => void) | undefined;
  /** The connection is lost and Codex tries again (`why`: its own words), or it is back (undefined). */
  onRetry: ((why: string | undefined) => void) | undefined;
  private retries = 0;
  private plan: Json | undefined;
  /** Sub-agents of this turn: thread → the turn it is working on, if any. */
  private readonly agents = new Map<string, string | undefined>();

  constructor(private readonly sink: TurnSink, private readonly threadId: string, private before?: CodexTotals, onUnknown?: (kind: string) => void) {
    this.base = new CodexStreamTranslator(sink, undefined, onUnknown);
  }

  /** The commands that have not ended, with what is known of them. `goneOn`: the reply did something else since. */
  openCommands(): Map<string, { command?: string; startedAt: number; output?: string; goneOn: boolean }> {
    const out = new Map<string, { command?: string; startedAt: number; output?: string; goneOn: boolean }>();
    const order = [...this.started.keys()];
    for (const [id, item] of this.running) {
      if (item.type !== 'command_execution') continue;
      out.set(id, { command: typeof item.command === 'string' ? item.command : undefined, startedAt: this.started.get(id) ?? Date.now(), output: this.output.get(id)?.text, goneOn: order.indexOf(id) < order.length - 1 });
    }
    return out;
  }

  /** Whether the turn started agents: they are conversations of their own and work on without it. */
  get startedAgents(): boolean {
    return this.agents.size > 0;
  }

  /** The sub-agents that are working now, with the turn to interrupt. */
  workingAgents(): { threadId: string; turnId: string }[] {
    return [...this.agents].flatMap(([threadId, turnId]) => (turnId ? [{ threadId, turnId }] : []));
  }

  /** Whether a conversation is this turn's, or one of its agents'. */
  has(threadId: unknown): boolean {
    return typeof threadId === 'string' && (threadId === this.threadId || this.agents.has(threadId));
  }

  /** The files of a step that asks to change some. */
  changesOf(itemId: unknown): unknown {
    return this.changes.get(String(itemId));
  }

  handle(method: string, p: Params): void {
    if (this.finished) return;
    if (this.has(p.threadId)) {
      const item = p.item as Json | undefined;
      if (method === 'item/started' && item?.type === 'fileChange') this.changes.set(String(item.id), item.changes);
      else if (method === 'item/fileChange/patchUpdated') this.changes.set(String(p.itemId), p.changes);
      else if (method === 'item/completed' && item?.type === 'fileChange') this.changes.delete(String(item.id));
      else if (method === 'item/autoApprovalReview/completed') return this.onReview?.(p);
    }
    if (p.threadId !== this.threadId) return this.onOther(method, p);
    // A command of an earlier reply that runs on in the background is not a step of this one.
    if (method.startsWith('item/') && this.turnId && typeof p.turnId === 'string' && p.turnId !== this.turnId) return;
    if (this.retries && method.startsWith('item/')) {
      this.retries = 0;
      this.onRetry?.(undefined);
    }
    switch (method) {
      case 'turn/started':
        this.turnId ??= (p.turn as { id?: string } | undefined)?.id;
        return;
      case 'item/agentMessage/delta':
        return this.write('text', String(p.itemId), String(p.delta ?? ''));
      case 'item/reasoning/summaryPartAdded':
        if (this.sent.get(String(p.itemId))) this.write('reasoning', String(p.itemId), '\n\n');
        return;
      case 'item/reasoning/summaryTextDelta':
        return this.write('reasoning', String(p.itemId), String(p.delta ?? ''));
      case 'item/commandExecution/outputDelta':
        return this.onOutput(String(p.itemId), String(p.delta ?? ''));
      case 'item/mcpToolCall/progress': {
        const call = this.running.get(String(p.itemId));
        if (call && typeof p.message === 'string') this.step({ ...call, progress: p.message }, false);
        return;
      }
      case 'item/fileChange/patchUpdated':
        return this.step({ type: 'file_change', id: String(p.itemId), changes: changesOf(p.changes), status: 'in_progress' }, false);
      case 'item/started':
      case 'item/completed':
        return this.onItem((p.item ?? {}) as Json, method === 'item/completed');
      case 'turn/plan/updated': {
        const steps = Array.isArray(p.plan) ? (p.plan as { step?: string; status?: string }[]) : [];
        this.plan = { type: 'todo_list', id: `plan_${String(p.turnId)}`, items: steps.map((s) => ({ text: s.step ?? '', completed: s.status === 'completed' })) };
        return this.step(this.plan, false);
      }
      case 'thread/tokenUsage/updated': {
        const total = (p.tokenUsage as { total?: Record<string, number> } | undefined)?.total;
        if (!total) return;
        const totals = codexTotals({ input_tokens: total.inputTokens, cached_input_tokens: total.cachedInputTokens, cache_write_input_tokens: total.cacheWriteInputTokens, output_tokens: total.outputTokens, reasoning_output_tokens: total.reasoningOutputTokens });
        // Loading a conversation reports where it stood: that is what this turn starts from.
        if (!this.turnId || p.turnId !== this.turnId) this.before = totals;
        else this.totals = totals;
        return;
      }
      case 'warning':
        return this.notice(String(p.message ?? ''));
      case 'model/rerouted':
        return this.notice(`model rerouted: ${String(p.fromModel)} -> ${String(p.toModel)} (${String(p.reason)})`);
      case 'error':
        // A dropped connection that Codex tries again: what follows is a new message.
        this.closeText();
        if (p.willRetry !== true) this.error = (p.error as { message?: string } | undefined)?.message;
        else {
          const { message = '', codexErrorInfo, additionalDetails } = (p.error ?? {}) as { message?: string; codexErrorInfo?: unknown; additionalDetails?: string | null };
          this.onRetry?.(message || 'Reconnecting...');
          // Without an HTTP answer the server was not reached at all.
          const unreached = /waiting for network|error sending request/i.test(`${message} ${additionalDetails ?? ''}`) && !/"httpStatusCode":\d/.test(JSON.stringify(codexErrorInfo ?? {}));
          if (++this.retries === 2 && unreached) this.notice(CODEX_UNREACHABLE);
        }
        return;
      case 'turn/completed':
        return this.onEnd(p.turn as { id?: string; status?: string; error?: { message?: string } | null } | undefined);
      default:
        return;
    }
  }

  /** What another conversation of the process says: only the turns of this turn's sub-agents matter. */
  private onOther(method: string, p: Params): void {
    if (typeof p.threadId !== 'string') return;
    if (method === 'turn/started') {
      const turn = p.turn as { id?: string; rootTurnId?: string } | undefined;
      if (this.turnId && turn?.rootTurnId === this.turnId) this.agents.set(p.threadId, turn.id);
    } else if (method === 'turn/completed' && this.agents.has(p.threadId)) this.agents.set(p.threadId, undefined);
  }

  private write(kind: 'text' | 'reasoning', id: string, delta: string): void {
    if (!delta) return;
    if (this.open !== id) this.closeText();
    this.open = id;
    this.sent.set(id, (this.sent.get(id) ?? '') + delta);
    this.sink[kind](delta);
  }

  /** The message being written is complete: the steps that waited for it can be shown. */
  private closeText(): void {
    if (this.open !== undefined) this.sink.breakText();
    this.open = undefined;
    const held = this.held;
    this.held = [];
    for (const f of held) f();
  }

  private whenTextEnds(f: () => void): void {
    if (this.open === undefined) f();
    else this.held.push(f);
  }

  private onItem(item: Json, completed: boolean): void {
    const id = String(item.id ?? '');
    if (!id) return;
    if (!this.started.has(id)) this.started.set(id, Date.now());
    if (item.type === 'userMessage') {
      if (!completed && ++this.userMessages > 1) this.whenTextEnds(() => this.onSteered?.());
      return;
    }
    if (item.type === 'agentMessage' || item.type === 'reasoning') {
      if (!completed) return;
      const kind = item.type === 'reasoning' ? 'reasoning' : 'text';
      const whole = kind === 'text' ? String(item.text ?? '') : (Array.isArray(item.summary) ? item.summary : []).join('\n\n');
      const sent = this.sent.get(id) ?? '';
      // Usually nothing is missing; a Codex that sends no pieces is shown the whole text here.
      if (whole.startsWith(sent)) this.write(kind, id, whole.slice(sent.length));
      this.sent.delete(id);
      if (this.open === id) this.closeText();
      return;
    }
    const step = execItem(item);
    if (!step) return;
    if (completed) this.running.delete(id);
    else this.running.set(id, step);
    if (completed) this.dropOutput(id);
    this.step(step, completed);
    if (completed && item.type === 'collabAgentToolCall') for (const t of (step.receiver_thread_ids as string[]) ?? []) if (!this.agents.has(t)) this.agents.set(t, undefined);
  }

  private step(item: Json, completed: boolean): void {
    this.whenTextEnds(() => this.base.handle({ type: completed ? 'item.completed' : 'item.updated', item }));
  }

  private notice(message: string): void {
    if (!message || this.warned.has(message)) return;
    this.warned.add(message);
    this.whenTextEnds(() => this.sink.notice('warn', message));
  }

  private onOutput(id: string, delta: string): void {
    const o = this.output.get(id) ?? { text: '', at: 0 };
    this.output.set(id, o);
    // The complete output comes with the end of the command; this is what is seen until then.
    if (o.text.length < MAX_TOOL_OUTPUT) o.text += delta;
    if (o.timer) return;
    const wait = Math.max(0, o.at + OUTPUT_EVERY_MS - Date.now());
    const show = () => {
      o.timer = undefined;
      o.at = Date.now();
      this.whenTextEnds(() => {
        if (this.running.has(id)) this.sink.tool(id, { output: o.text });
      });
    };
    if (wait === 0) return show();
    o.timer = setTimeout(show, wait);
    o.timer.unref?.();
  }

  private dropOutput(id: string): void {
    clearTimeout(this.output.get(id)?.timer);
    this.output.delete(id);
  }

  private onEnd(turn: { id?: string; status?: string; error?: { message?: string } | null } | undefined): void {
    if (this.turnId && turn?.id && turn.id !== this.turnId) return;
    if (turn?.status === 'failed') this.error = turn.error?.message ?? this.error ?? 'Codex turn failed';
    else if (turn?.status === 'interrupted') this.error = 'Codex stopped this reply before it was finished.';
    else this.error = undefined;
    // A command that outlives the reply runs on in the background (`codexTerminals.ts`).
    // After a Stop the engine marks what was open itself.
    if (turn?.status !== 'interrupted') for (const [id, item] of this.running) {
      const command = item.type === 'command_execution';
      const text = this.output.get(id)?.text ?? '';
      const patch = command ? { status: 'completed' as const, output: `${text}${text && !text.endsWith('\n') ? '\n' : ''}(still running when the reply ended)` } : { status: 'error' as const, error: 'This step did not finish.' };
      this.whenTextEnds(() => this.sink.tool(id, patch));
    }
    this.finish();
  }

  /** Nothing more is read from the turn: show what waited, and count its tokens. */
  finish(): void {
    if (this.finished) return;
    if (this.plan) this.step(this.plan, true);
    this.closeText();
    for (const o of this.output.values()) clearTimeout(o.timer);
    if (this.totals) this.sink.setUsage(codexTurnUsage(this.totals, this.before));
    this.finished = true;
  }
}

const snake = (s: unknown): string => String(s ?? '').replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);

function changesOf(changes: unknown): { path: string; kind: string }[] {
  if (!Array.isArray(changes)) return [];
  return (changes as { path?: string; kind?: { type?: string } | string }[]).map((c) => ({ path: c.path ?? '', kind: typeof c.kind === 'string' ? c.kind : (c.kind?.type ?? 'update') }));
}

/** An item of the app-server as `codex exec --json` writes it; undefined for one it does not report. */
function execItem(item: Json): Json | undefined {
  const base = { id: item.id, status: snake(item.status) };
  switch (item.type) {
    case 'commandExecution':
      return { ...base, type: 'command_execution', command: item.command, aggregated_output: item.aggregatedOutput ?? '', exit_code: item.exitCode };
    case 'fileChange':
      return { ...base, type: 'file_change', changes: changesOf(item.changes) };
    case 'mcpToolCall': {
      const r = item.result as { content?: unknown; structuredContent?: unknown } | null | undefined;
      return { ...base, type: 'mcp_tool_call', server: item.server, tool: item.tool, arguments: item.arguments, result: r ? { content: r.content, structured_content: r.structuredContent } : null, error: item.error };
    }
    case 'webSearch':
      return { ...base, type: 'web_search', query: item.query };
    case 'collabAgentToolCall':
      return {
        ...base,
        type: 'collab_tool_call',
        tool: snake(item.tool),
        prompt: item.prompt,
        receiver_thread_ids: item.receiverThreadIds,
        agents_states: Object.fromEntries(Object.entries((item.agentsStates ?? {}) as Record<string, { status?: string; message?: string | null }>).map(([k, v]) => [k, { status: snake(v?.status), message: v?.message }])),
      };
    case 'imageView':
      return { ...base, type: 'image_view', text: String(item.path ?? '') };
    case 'dynamicToolCall':
      return { ...base, type: 'tool_call', tool: [item.namespace, item.tool].filter(Boolean).join('.'), status: item.success === false ? 'failed' : base.status };
    case 'sleep':
      return { ...base, type: 'tool_call', tool: 'sleep' };
    case 'hookPrompt':
      return { ...base, type: 'hook_prompt', text: (Array.isArray(item.fragments) ? (item.fragments as { text?: string }[]) : []).map((f) => f.text ?? '').filter(Boolean).join('\n\n') };
    // Known, with nothing to show: the user's own message, a plan (it comes as `turn/plan/updated`),
    // review mode, pictures (they get a step of their own once their files are there), and what `CodexStreamTranslator` leaves out too.
    case 'userMessage':
    case 'plan':
    case 'enteredReviewMode':
    case 'exitedReviewMode':
    case 'contextCompaction':
    case 'functionCallOutput':
    case 'subAgentActivity':
    case 'imageGeneration':
      return undefined;
    default:
      // Left to the translator, which notes its name in the log once.
      return { ...base, type: snake(item.type) };
  }
}
