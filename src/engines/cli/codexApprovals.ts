import type { EditPreview, PermissionReply, PermissionRequest, SandboxReview } from '../../shared/types';
import type { Params } from './codexServer';
import { asWritten, unquoted } from './codexStream';

/**
 * What Codex asks before it does something, brought into the chat's approvals, and what its own
 * reviewer decided. The shapes are those of `codex app-server generate-ts --experimental` (0.180).
 * The reviewer's (`item/autoApprovalReview/*`, `thread/approveGuardianDeniedAction`) are marked
 * unstable there: everything about them is read with care, and a Codex without them loses only that line.
 */

/** The first Codex with a reviewer of its own that can be chosen per conversation and turn. */
const REVIEWER_SINCE = [0, 180];

export function hasReviewer(version: string): boolean {
  const v = version.split(/[.-]/).map(Number);
  return v[0] > REVIEWER_SINCE[0] || (v[0] === REVIEWER_SINCE[0] && v[1] >= REVIEWER_SINCE[1]);
}

/**
 * Who decides when something wants out of the sandbox. In Ask mode always the user, whatever
 * `config.toml` says. In Auto mode the reviewer the user named there, or Codex's own; undefined
 * for a Codex without one, which then asks the user.
 */
export function reviewerFor(mode: 'ask' | 'auto', own: string | undefined, version: string): string | undefined {
  if (!hasReviewer(version)) return undefined;
  return mode === 'ask' ? 'user' : (own ?? 'auto_review');
}

/** The command of `/bin/bash -lc '…'` or `pwsh -Command '…'`, as the agent wrote it. */
export function innerCommand(command: string): string {
  const own = asWritten(command) ?? command;
  const m = /^(?:"[^"]*"|'[^']*'|\S+?)(?<=(?:^|[\\/])(?:ba|z|da|k)?sh(?:\.exe)?["']?) -l?c ([^]+)$/.exec(own) ?? /^(?:"[^"]*"|'[^']*'|\S+?)(?<=(?:pwsh|powershell)(?:\.exe)?["']?)(?: -(?!Command)\w+)* -Command ([^]+)$/i.exec(own);
  // Only when the rest is one word for the shell: then it is the command and nothing else.
  return m && /^(?:'[^']*'|"(?:[^"\\]|\\[^])*"|\\[^]|[^\s'"\\])+$/.test(m[1]) ? unquoted(m[1]) : own;
}

export interface CodexAsk {
  request: Omit<PermissionRequest, 'id' | 'sessionId'>;
  /** What "Always" is remembered by. Absent: it cannot be. */
  key?: string;
  answer(reply: PermissionReply): unknown;
}

const text = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const object = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
const DECISIONS: Record<PermissionReply, string> = { once: 'accept', always: 'acceptForSession', reject: 'decline' };
const decide = (reply: PermissionReply) => ({ decision: DECISIONS[reply] });

/** The files of a `fileChange` step: a new one comes with its text, a changed one with a diff, a deleted one with what it held. */
export function codexEdits(changes: unknown): EditPreview[] {
  if (!Array.isArray(changes)) return [];
  return (changes as { path?: unknown; kind?: { type?: string } | string; diff?: unknown }[]).flatMap((c): EditPreview[] => {
    if (typeof c?.path !== 'string') return [];
    const kind = typeof c.kind === 'string' ? c.kind : c.kind?.type;
    const diff = typeof c.diff === 'string' ? c.diff : '';
    return [kind === 'add' ? { path: c.path, content: diff } : kind === 'delete' ? { path: c.path, content: '' } : { path: c.path, diff }];
  });
}

/**
 * A request of Codex as an approval; undefined for one that is not passed on (a form of an MCP
 * server, more rights for the whole turn), which is then refused.
 * @param changes the files of the step a file change request is about: the request itself does not name them
 * @param untrusted `approval_policy = "untrusted"`: Codex also asks before commands that stay in the sandbox
 */
export function codexAsk(method: string, p: Params, changes?: unknown, untrusted = false): CodexAsk | undefined {
  const reason = text(p.reason);
  const outside = { ...(reason ? { reason } : {}), ...(untrusted && !reason ? { sandboxed: true } : {}) };
  const callId = text(p.itemId);
  if (method === 'item/commandExecution/requestApproval') {
    const host = text(object(p.networkApprovalContext).host);
    if (host) return { request: { kind: 'network', title: `Reach ${host}?`, callId, outside }, key: `host ${host}`, answer: decide };
    const command = text(p.command) && innerCommand(text(p.command)!);
    // Keys for a program that runs already: what they do cannot be told from the request.
    if (!command || p.kind === 'writeStdin') return undefined;
    return { request: { kind: 'bash', title: reason ? `Run a command: ${reason}` : 'Run a command?', detail: command, callId, outside }, key: `run ${text(p.cwd) ?? ''}\n${command}`, answer: decide };
  }
  if (method === 'item/fileChange/requestApproval') {
    const edits = codexEdits(changes);
    if (!edits.length) return undefined;
    const paths = edits.map((e) => e.path);
    return { request: { kind: 'edit', title: `Edit ${paths.join(', ')}?`, paths, edits, callId, outside }, key: `edit ${[...paths].sort().join('\n')}`, answer: decide };
  }
  if (method === 'mcpServer/elicitation/request') {
    const meta = object(p._meta);
    const server = text(p.serverName);
    const tool = text(meta.tool_name);
    if (meta.codex_approval_kind !== 'mcp_tool_call' || !server || !tool) return undefined;
    const session = Array.isArray(meta.persist) && meta.persist.includes('session');
    return {
      request: { kind: 'mcp', title: `Allow ${tool} (${server} MCP server)?`, detail: JSON.stringify(meta.tool_params ?? {}, null, 2), mcp: { server, tool } },
      key: `mcp ${server}\n${tool}`,
      answer: (reply) => (reply === 'reject' ? { action: 'decline', content: null, _meta: null } : { action: 'accept', content: {}, _meta: reply === 'always' && session ? { persist: 'session' } : null }),
    };
  }
  return undefined;
}

/** What the reviewer looked at, in words, and whether it is a command. */
function actionText(action: Record<string, unknown>): { text: string; command?: boolean } {
  switch (action.type) {
    case 'command':
      return { text: innerCommand(String(action.command ?? '')), command: true };
    case 'execve':
      return { text: (Array.isArray(action.argv) ? action.argv : [action.program]).join(' '), command: true };
    case 'applyPatch':
      return { text: `edit ${(Array.isArray(action.files) ? action.files : []).join(', ')}` };
    case 'networkAccess':
      return { text: `reach ${String(action.host ?? action.target ?? 'a site')}` };
    case 'mcpToolCall':
      return { text: `use ${String(action.server ?? 'an MCP server')}: ${String(action.toolName ?? 'tool')}` };
    case 'writeStdin':
      return { text: 'type into a running command' };
    default:
      return { text: 'more rights' };
  }
}

/** A decision of the reviewer (`item/autoApprovalReview/completed`); undefined while there is none, or for a shape this version does not know. */
export function codexReview(p: Params): SandboxReview | undefined {
  const review = object(p.review);
  const allowed = review.status === 'approved';
  if (!allowed && review.status !== 'denied' && review.status !== 'timedOut') return undefined;
  const id = text(p.reviewId);
  const action = object(p.action);
  if (!id || !action.type) return undefined;
  const callId = text(p.targetItemId);
  const why = text(review.rationale) ?? (review.status === 'timedOut' ? 'The reviewer did not answer in time.' : undefined);
  return { id, ...(callId ? { callId } : {}), ...actionText(action), allowed, ...(why ? { why } : {}) };
}

const snake = (v: unknown): unknown =>
  Array.isArray(v) ? v.map(snake) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`), snake(x)])) : v;

/**
 * A refusal in the form `thread/approveGuardianDeniedAction` takes it back: Codex's internal
 * `GuardianAssessmentEvent`, which is the notification with other spelling.
 */
export function deniedEvent(p: Params): Record<string, unknown> {
  const review = object(p.review);
  const action = snake(object(p.action)) as Record<string, unknown>;
  for (const [key, value] of [['source', action.source], ['type', action.type]] as const) if (typeof value === 'string') action[key] = value.replace(/[A-Z]/g, (c) => `_${c.toLowerCase()}`);
  return {
    id: p.reviewId,
    target_item_id: p.targetItemId ?? null,
    turn_id: p.turnId,
    started_at_ms: p.startedAtMs,
    completed_at_ms: p.completedAtMs,
    status: review.status === 'timedOut' ? 'timed_out' : 'denied',
    risk_level: review.riskLevel ?? null,
    user_authorization: review.userAuthorization ?? null,
    rationale: review.rationale ?? null,
    decision_source: p.decisionSource ?? null,
    action,
  };
}
