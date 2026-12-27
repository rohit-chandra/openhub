import { unfiltered } from '../../core/outputCheck';
import { toolImages } from '../../core/toolImages';
import type { TurnSink } from './claudeStream';
import { codexTotals, codexTurnUsage } from './usageRepair';
import type { CodexTotals } from './usageRepair';

interface CodexItem {
  id: string;
  type: string;
  text?: string;
  message?: string;
  command?: string;
  aggregated_output?: string;
  exit_code?: number | null;
  status?: string;
  changes?: { path: string; kind: string }[];
  server?: string;
  tool?: string;
  arguments?: unknown;
  result?: { content?: { type: string; text?: string }[]; structured_content?: unknown } | null;
  error?: { message?: string } | null;
  query?: string;
  items?: { text: string; completed: boolean }[];
  /** What an MCP server says it is doing while its call runs. */
  progress?: string;
  // collab_tool_call (sub-agents)
  prompt?: string | null;
  receiver_thread_ids?: string[];
  agents_states?: Record<string, { status?: string; message?: string | null }>;
}

/**
 * Translates `codex exec --json` JSONL events. Format verified against codex-cli 0.179:
 *   thread.started, turn.started, item.started|updated|completed, turn.completed (usage),
 *   turn.failed, error.
 * Codex reports whole items rather than token deltas.
 *
 * The usage of `turn.completed` is the thread's running total, not the turn's: a resumed
 * thread reports every earlier turn again. `before` is what the thread had reached when the
 * turn started, so the reply is given only what it used itself.
 */
export class CodexStreamTranslator {
  threadId: string | undefined;
  error: string | undefined;
  /** The thread's token totals after this turn, as Codex reported them. */
  totals: CodexTotals | undefined;
  private done = false;
  /** The `spawn_agent` call that started each sub-agent thread. */
  private agentCalls = new Map<string, string>();

  /** `onUnknown`: told once per kind of event or step this class does not know, by its name only. */
  constructor(private readonly sink: TurnSink, private readonly before?: CodexTotals, private readonly onUnknown?: (kind: string) => void) {}

  private readonly unknown = new Set<string>();
  private skip(kind: string): void {
    if (this.unknown.has(kind)) return;
    this.unknown.add(kind);
    this.onUnknown?.(kind);
  }

  get finished(): boolean {
    return this.done;
  }

  handle(ev: Record<string, unknown>): void {
    switch (ev.type) {
      case 'thread.started':
        this.threadId = ev.thread_id as string | undefined;
        return;
      case 'item.started':
      case 'item.updated':
      case 'item.completed':
        this.onItem(ev.item as CodexItem | undefined, ev.type === 'item.completed');
        return;
      case 'turn.completed': {
        this.done = true;
        const u = ev.usage as Parameters<typeof codexTotals>[0] | undefined;
        if (u) {
          this.totals = codexTotals(u);
          this.sink.setUsage(codexTurnUsage(this.totals, this.before));
        }
        return;
      }
      case 'turn.failed':
        this.done = true;
        this.error = (ev.error as { message?: string } | undefined)?.message ?? 'Codex turn failed';
        return;
      case 'error':
        this.error = (ev.message as string | undefined) ?? 'Codex error';
        return;
      case 'turn.started':
        return;
      default:
        return this.skip(String(ev.type).slice(0, 60));
    }
  }

  private onItem(item: CodexItem | undefined, completed: boolean): void {
    if (!item?.id) return;
    const interrupted = item.status === 'interrupted';
    const failed = item.status === 'failed' || item.status === 'declined' || interrupted;
    switch (item.type) {
      case 'agent_message':
        if (completed && item.text) {
          this.sink.text(item.text);
          this.sink.breakText();
        }
        return;
      case 'reasoning':
        if (completed && item.text) {
          this.sink.reasoning(item.text);
          this.sink.breakText();
        }
        return;
      case 'command_execution': {
        const ok = completed && !failed && (item.exit_code === 0 || item.exit_code === null || item.exit_code === undefined);
        this.sink.tool(item.id, {
          tool: 'shell',
          title: oneLine(asWritten(item.command)),
          input: { command: asWritten(item.command) },
          status: !completed ? 'running' : ok ? 'completed' : 'error',
          output: completed && ok ? (item.aggregated_output ?? '') : undefined,
          error: completed && !ok ? (item.status === 'declined' ? `${item.aggregated_output ?? ''}\nDeclined: the command did not run.`.trim() : `${item.aggregated_output ?? ''}\n(exit code ${item.exit_code ?? '?'})`.trim()) : undefined,
        });
        return;
      }
      case 'file_change': {
        const changes = item.changes ?? [];
        this.sink.tool(item.id, {
          tool: 'edit',
          title: changes.map((c) => c.path).join(', ') || undefined,
          input: { changes },
          status: !completed ? 'running' : failed ? 'error' : 'completed',
          output: completed && !failed ? changes.map((c) => `${c.kind} ${c.path}`).join('\n') : undefined,
          error: completed && failed ? 'Patch was not applied.' : undefined,
        });
        return;
      }
      case 'mcp_tool_call': {
        const out = (item.result?.content ?? []).map((c) => c.text ?? `[${c.type}]`).join('\n') || (item.result?.structured_content ? JSON.stringify(item.result.structured_content) : '');
        this.sink.tool(item.id, {
          tool: `${item.server ?? 'mcp'} › ${item.tool ?? 'tool'}`,
          // What the server says it is doing, while it does it.
          title: completed ? '' : item.progress ? oneLine(item.progress) : undefined,
          input: item.arguments,
          status: !completed ? 'running' : failed || item.error ? 'error' : 'completed',
          output: completed && !failed && !item.error ? out : undefined,
          images: completed && !failed && !item.error ? toolImages.fromContent(item.result?.content) : undefined,
          error: completed && (failed || item.error) ? (item.error?.message ?? 'MCP tool call failed') : undefined,
        });
        return;
      }
      case 'web_search':
        this.sink.tool(item.id, { tool: 'web_search', title: item.query, input: { query: item.query }, status: completed ? 'completed' : 'running', output: completed ? '' : undefined });
        return;
      case 'todo_list':
        this.sink.tool(item.id, {
          tool: 'todo',
          title: `${(item.items ?? []).filter((t) => t.completed).length}/${(item.items ?? []).length} done`,
          status: completed ? 'completed' : 'running',
          output: (item.items ?? []).map((t) => `${t.completed ? '[x]' : '[ ]'} ${t.text}`).join('\n'),
        });
        return;
      case 'collab_tool_call':
        this.onCollab(item, completed, failed);
        return;
      // A tool Codex gives no details of: only its name is known, and whether it is done.
      case 'tool_call':
        // Pictures get a step of their own once their files are there (`codex.ts`).
        if (item.tool === 'image_generation') return;
        return this.sink.tool(item.id, { tool: item.tool ?? 'tool', status: !completed ? 'running' : failed ? 'error' : 'completed', output: completed && !failed ? (item.text ?? '') : undefined, error: completed && failed ? 'The call failed.' : undefined });
      case 'image_view':
        return this.sink.tool(item.id, { tool: 'view_image', title: item.text, input: item.text ? { path: item.text } : undefined, status: completed ? 'completed' : 'running', output: completed ? '' : undefined });
      case 'hook_prompt':
        return this.sink.tool(item.id, { tool: 'hook', title: 'Your hook added instructions', status: completed ? 'completed' : 'running', output: completed ? (item.text ?? '') : undefined });
      case 'error':
        if (completed && item.message) this.sink.notice('warn', item.message);
        return;
      // Known, with nothing to show: the result of a call that has its own step, and an agent's
      // activity without saying which agent.
      case 'function_call_output':
      case 'sub_agent_activity':
        return;
      default:
        return this.skip(String(item.type).slice(0, 60));
    }
  }

  /**
   * Sub-agents (verified against codex-cli 0.174): `spawn_agent` starts one in a thread of its
   * own and returns at once; the calls that follow (`wait`, `send_input`, `close_agent`, …) carry
   * `agents_states`, the state of each agent they touch, which is how an agent's end is learned.
   */
  private onCollab(item: CodexItem, completed: boolean, failed: boolean): void {
    const tool = item.tool ?? 'agent';
    const receivers = item.receiver_thread_ids ?? [];
    if (tool === 'spawn_agent') {
      for (const thread of receivers) this.agentCalls.set(thread, item.id);
      const started = completed && !failed && receivers.length > 0;
      this.sink.tool(item.id, {
        tool,
        title: oneLine(item.prompt ?? undefined),
        input: { prompt: item.prompt ?? '' },
        status: !completed ? 'running' : failed ? 'error' : 'completed',
        output: started ? 'Agent started.' : undefined,
        error: completed && !started ? 'The agent could not be started.' : undefined,
        sub: { status: completed && !started ? 'error' : 'running', prompt: item.prompt ?? undefined, sessionId: receivers[0] },
      });
    } else {
      this.sink.tool(item.id, { tool, ...(tool === 'send_input' && receivers.length ? { input: { to: receivers } } : {}), title: receivers.length ? `${receivers.length} agent${receivers.length === 1 ? '' : 's'}` : undefined, status: !completed ? 'running' : failed ? 'error' : 'completed', output: completed && !failed ? '' : undefined, error: completed && failed ? 'The call failed.' : undefined });
    }
    for (const [thread, state] of Object.entries(item.agents_states ?? {})) {
      const callId = this.agentCalls.get(thread);
      if (!callId || callId === item.id) continue;
      const status = state.status === 'completed' || state.status === 'shutdown' ? 'completed' : state.status === 'errored' || state.status === 'not_found' ? 'error' : state.status === 'interrupted' ? 'stopped' : undefined;
      if (status) this.sink.tool(callId, { sub: { status, result: state.message ?? undefined } });
    }
  }
}

function oneLine(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const s = text.replace(/\s+/g, ' ').trim();
  return s.length > 120 ? s.slice(0, 119) + '…' : s;
}

/** What a shell reads as one word: `'…'`, `"…"`, `\\x` and plain letters, joined. */
export function unquoted(word: string): string {
  return word.replace(/'([^']*)'|"((?:[^"\\]|\\[^])*)"|\\([^])/g, (_, single?: string, double?: string, one?: string) => single ?? (double !== undefined ? double.replace(/\\([\\"$`])/g, '$1') : (one ?? '')));
}

/** A command without the output filter around it (`OutputCheck`): the chat, the command guard and the history show what the agent wrote. */
export function asWritten(command: string | undefined): string | undefined {
  if (!command?.includes('OPENHUB_FILTER_SHELL=')) return command;
  const m = /^(\S+ -l?c )([^]+)$/.exec(command);
  if (!m) return unfiltered(command);
  const own = unfiltered(unquoted(m[2]));
  return `${m[1]}'${own.replace(/'/g, `'\\''`)}'`;
}
