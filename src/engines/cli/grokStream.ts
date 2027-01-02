import type { AssistantWriter } from '../../core/localEngine';
import type { BackgroundTask } from '../../shared/turnStatus';
import { grokOutput, grokTool, num, obj, str } from '../../shared/grokTools';
import { MAX_SUBAGENT_TOOLS } from '../../shared/types';
import type { EditPreview, PermissionReply, PermissionRequest, SubAgentTool, TokenUsage } from '../../shared/types';
import type { Params } from './grokServer';

/** What Grok reports, brought into the chat's own words. The shapes are those of Grok 1.0.122. */

export function grokUsage(u: unknown): TokenUsage | undefined {
  const o = obj(u);
  if (typeof o.inputTokens !== 'number') return undefined;
  const cacheRead = num(o.cachedReadTokens), cacheWrite = num(o.cacheCreationTokens);
  // Grok's input counts what came from the cache too.
  return { input: Math.max(0, num(o.inputTokens) - cacheRead - cacheWrite), output: num(o.outputTokens), reasoning: num(o.reasoningTokens), cacheRead, cacheWrite, cost: 0 };
}

/* ------------------------------------------------------------- approvals */

export interface GrokAsk {
  request: Omit<PermissionRequest, 'id' | 'sessionId'>;
  /** What "Always" is remembered by, for this chat. */
  key: string;
  server?: string;
  answer(reply: PermissionReply): unknown;
}

/** `session/request_permission` as an approval of the chat. "Always" is kept by OpenHub, per tool or command: Grok's own would allow every command from then on. */
export function grokAsk(p: Params): GrokAsk {
  const call = obj(p.toolCall);
  const meta = obj(obj(call._meta)['x.ai/tool']);
  const { tool, input } = grokTool(str(meta.name) ?? 'tool', call.rawInput);
  const options = (Array.isArray(p.options) ? p.options : []).map(obj);
  const pick = (kind: string) => options.find((o) => o.kind === kind)?.optionId;
  const answer = (reply: PermissionReply) => {
    const id = reply === 'reject' ? pick('reject_once') : pick('allow_once');
    return { outcome: id === undefined ? { outcome: 'cancelled' } : { outcome: 'selected', optionId: id } };
  };
  const callId = str(call.toolCallId);
  const file = str(input.file_path);
  if (tool === 'bash') {
    const command = str(input.command) ?? '';
    const why = str(input.description);
    return { request: { kind: 'bash', title: why ? `Run a command: ${why}` : 'Run a command?', detail: command, callId }, key: `run ${command}`, answer };
  }
  if ((tool === 'edit' || tool === 'write') && file) {
    const edits = editsOf(tool, file, input);
    return { request: { kind: tool, title: `${tool === 'write' ? 'Write' : 'Edit'} ${file}?`, detail: str(input.new_string) ?? str(input.content), callId, paths: [file], ...(edits ? { edits } : {}) }, key: 'edit', answer };
  }
  const mcp = /^mcp__(.+?)__(.+)$/.exec(tool);
  if (mcp) return { request: { kind: 'mcp', title: `Allow ${mcp[2]} (${mcp[1]} MCP server)?`, detail: JSON.stringify(input, null, 2), callId, mcp: { server: mcp[1], tool: mcp[2] } }, key: tool, server: mcp[1], answer };
  const url = str(input.url);
  const title = tool === 'agent' ? `Start an agent: ${str(input.description) ?? 'a task of its own'}?` : url ? `Fetch ${url}?` : `Allow ${str(call.title) ?? tool}?`;
  const detail = tool === 'agent' ? str(input.prompt) : Object.keys(input).length ? JSON.stringify(input, null, 2).slice(0, 4000) : undefined;
  return { request: { kind: tool, title, detail, callId }, key: tool, answer };
}

function editsOf(tool: string, file: string, input: Record<string, unknown>): EditPreview[] | undefined {
  if (tool === 'write') return typeof input.content === 'string' ? [{ path: file, content: input.content }] : undefined;
  return typeof input.old_string === 'string' && typeof input.new_string === 'string' ? [{ path: file, replace: [{ from: input.old_string, to: input.new_string, ...(input.replace_all === true ? { all: true } : {}) }] }] : undefined;
}

/* ------------------------------------------------------------ background */

/** Grok's list of what runs on behind a conversation. Agents are not in it. */
export function grokTasks(tasks: unknown, calls: ReadonlyMap<string, string>): BackgroundTask[] {
  return (Array.isArray(tasks) ? tasks : []).map(obj).flatMap((t): BackgroundTask[] => {
    const id = str(t.task_id);
    if (!id || (t.status !== undefined && t.status !== 'running')) return [];
    const command = str(t.command);
    return [{ id, kind: t.kind === 'monitor' ? 'monitor' : 'command', label: str(t.description) ?? command ?? 'A command', command, callId: calls.get(id), startedAt: Date.parse(String(t.started_at)) || Date.now(), outputPath: str(t.output_file), canStop: true }];
  });
}

/* ----------------------------------------------------------------- reply */

/** Writes one reply from what Grok says about its conversation and the agents it started. */
export class GrokTranslator {
  /** Agents by their own conversation: the call that started each. */
  private readonly agents = new Map<string, string>();
  /** `spawn_subagent` calls whose agent has not introduced itself yet. */
  private readonly starting: { callId: string; description?: string }[] = [];
  private readonly steps = new Map<string, SubAgentTool[]>();
  private readonly names = new Map<string, string>();
  /** The model is answering right now, as opposed to a tool running. */
  private answering = false;
  /** Messages handed over while the reply ran: each is read with the next answer of the model. */
  private waiting = 0;
  /** The commands the reply waits for, by their calls. */
  readonly commands = new Set<string>();
  private readonly over = new Set<string>();
  onSteered: () => void = () => undefined;
  /** Its server did not answer and Grok tries again, for minutes: why, or undefined when it goes on. */
  onRetry: (why: string | undefined) => void = () => undefined;
  private retrying = false;
  onTitle: (title: string) => void = () => undefined;

  constructor(private readonly out: AssistantWriter, readonly session: string) {}

  has(session: unknown): boolean {
    return session === this.session || (typeof session === 'string' && this.agents.has(session));
  }

  steered(): void {
    this.waiting++;
    this.skip = this.answering;
  }
  private skip = false;
  get unread(): boolean {
    return this.waiting > 0;
  }
  /** Grok will not say any more of it: the messages count as read. */
  landAll(): void {
    while (this.waiting > 0) {
      this.waiting--;
      this.onSteered();
    }
  }

  private answer(): void {
    if (!this.answering && !this.skip) this.landAll();
    this.answering = true;
  }

  handle(method: string, p: Params): void {
    const u = obj(p.update);
    const kind = str(u.sessionUpdate);
    if (!kind) return;
    const agent = p.sessionId === this.session ? undefined : this.agents.get(String(p.sessionId));
    if (p.sessionId !== this.session && !agent) return;
    if (agent) return this.agentStep(agent, kind, u);
    if (kind === 'retry_state' ? u.type === 'retrying' : this.retrying && /^(?:agent_|tool_call)/.test(kind)) {
      this.retrying = kind === 'retry_state';
      this.onRetry(this.retrying ? (str(u.reason) ?? 'no answer') : undefined);
    }
    switch (kind) {
      case 'agent_message_chunk':
        this.answer();
        return this.out.text(str(obj(u.content).text) ?? '');
      case 'agent_thought_chunk':
        this.answer();
        return this.out.reasoning(str(obj(u.content).text) ?? '');
      case 'tool_call_delta_chunk':
        return this.answer();
      case 'response_completed': {
        this.answering = false;
        this.skip = false;
        const c = obj(u.usage);
        return this.out.modelCall(num(c.input_tokens) + num(c.output_tokens) + num(c.cache_read_input_tokens) + num(c.cache_creation_input_tokens));
      }
      case 'tool_call':
      case 'tool_call_update':
        return this.tool(u);
      case 'session_info_update':
        if (str(u.title)) this.onTitle(str(u.title)!);
        return;
      case 'subagent_spawned': {
        const child = str(u.child_session_id);
        const at = this.starting.findIndex((s) => s.description === u.description);
        const from = this.starting.splice(Math.max(0, at), 1)[0];
        if (!child || !from) return;
        this.agents.set(child, from.callId);
        return this.out.tool(from.callId, { sub: { status: 'running', sessionId: child, type: str(u.subagent_type), description: str(u.description), model: str(u.model) } });
      }
      case 'subagent_finished': {
        const callId = this.agents.get(String(u.child_session_id));
        if (callId) this.out.tool(callId, { sub: { status: u.status === 'completed' ? 'completed' : u.status === 'cancelled' ? 'stopped' : 'error', result: str(u.output), tokens: num(u.tokens_used) || undefined, toolCount: num(u.tool_calls), activity: undefined } });
        return;
      }
    }
  }

  private tool(u: Record<string, unknown>): void {
    const callId = str(u.toolCallId);
    if (!callId) return;
    const name = str(obj(obj(u._meta)['x.ai/tool']).name) ?? this.names.get(callId);
    if (name) this.names.set(callId, name);
    const known = name ? grokTool(name, u.rawInput) : undefined;
    const input = u.rawInput ? known?.input : undefined;
    const status = u.status === 'completed' ? 'completed' : u.status === 'failed' ? 'error' : 'running';
    // What a command prints after it went behind the reply belongs to the background task, not to this step.
    if (status === 'running' && this.over.has(callId)) return;
    if (status !== 'running') {
      this.over.add(callId);
      this.commands.delete(callId);
    } else if (known?.tool === 'bash' && u.status === 'in_progress') this.commands.add(callId);
    const first = !this.out.hasTool(callId);
    if (first && known?.tool === 'agent') this.starting.push({ callId, description: str(input?.description) });
    // Until it runs, the update's text is the call's description, not its output.
    const output = u.status ? grokOutput(u.content, u.rawOutput) : undefined;
    const exit = obj(u.rawOutput).exit_code;
    this.out.tool(callId, {
      // What the call is called comes with its input: a later word without it says only `use_tool`.
      ...(known && (first || u.rawInput) ? { tool: known.tool } : {}),
      ...(input ? { input, title: titleOf(known!.tool, input) } : {}),
      status,
      ...(status === 'error' ? { error: output || 'It did not work.' } : output ? { output } : {}),
      ...(status === 'running' && obj(u.rawOutput).type === 'Bash' ? { live: { ...(output ? { outputAt: Date.now() } : {}) } } : {}),
      ...(status === 'completed' && typeof exit === 'number' ? { exitCode: exit } : {}),
      ...(first && known?.tool === 'agent' ? { sub: { status: 'running' as const, description: str(input?.description), prompt: str(input?.prompt), type: str(input?.subagent_type), background: input?.run_in_background !== false } } : {}),
    });
  }

  private agentStep(callId: string, kind: string, u: Record<string, unknown>): void {
    if (kind !== 'tool_call' && kind !== 'tool_call_update') return;
    const id = str(u.toolCallId)!;
    const name = str(obj(obj(u._meta)['x.ai/tool']).name) ?? this.names.get(id);
    if (name) this.names.set(id, name);
    const list = this.steps.get(callId) ?? [];
    this.steps.set(callId, list);
    const known = grokTool(name ?? 'tool', u.rawInput);
    let step = list.find((s) => (s as SubAgentTool & { id?: string }).id === id);
    if (!step) list.push((step = { id, tool: known.tool, status: 'running' } as SubAgentTool));
    if (u.rawInput) {
      step.tool = known.tool;
      step.title = titleOf(known.tool, known.input) ?? step.title;
    }
    if (u.status === 'completed' || u.status === 'failed') step.status = u.status === 'completed' ? 'completed' : 'error';
    const shown = list.slice(-MAX_SUBAGENT_TOOLS).map(({ tool, title, status }) => ({ tool, title, status }));
    this.out.tool(callId, { sub: { tools: shown, toolCount: list.length, activity: step.status === 'running' ? step.title : undefined } });
  }
}

/** What a step is about, in a few words. */
export function titleOf(tool: string, input: Record<string, unknown>): string | undefined {
  if (tool === 'bash') return str(input.command);
  return str(input.file_path) ?? str(input.target_directory) ?? str(input.pattern) ?? str(input.query) ?? str(input.url) ?? str(input.description) ?? str(input.path);
}
