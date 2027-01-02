/**
 * Holds what a reply claims about tests, lint, the type check and the build against the steps the
 * chat saw (`claims.ts` reads the words, `checkCommands.ts` the commands). Only what is certain
 * counts: a step that may have run the check, and a result that is not known, mean silence.
 * Pure; no `vscode`, no Node.
 */
import { agentToolOf } from './agentTools';
import { readNote } from './agentNote';
import { checksIn, unwrapped } from './checkCommands';
import type { CheckKind } from './checkCommands';
import { commandFailed, withoutShell } from './circles';
import { claimsIn } from './claims';
import type { Claim } from './claims';
import { isCode } from './doneChecks';
import { editedFiles } from './editedFiles';
import { cleanOutput } from './shell';
import { declinedWord, shortPath, stepCommand, stepKind, stepTarget, stoppedByRule } from './steps';
import { failedCount } from './testRuns';
import { splitTurn } from './turns';
import type { ChatMessage, EngineId, ToolPart } from './types';

/** `none`: no such command ran. `failed`: the last one failed. `stale`: code was edited after it. */
export type ClaimWhy = 'none' | 'failed' | 'stale';

export interface ClaimFinding {
  kind: CheckKind;
  why: ClaimWhy;
  /** What the reply says. */
  words: string;
  /** Other checks it claims and that do not hold either. */
  more: CheckKind[];
  /** The steps that matter and the last run, as plain text. */
  detail: string;
}

export interface ClaimView extends ClaimFinding {
  engine: EngineId;
  sessionId: string;
  /** The reply's last message. */
  replyId: string;
  /** The project's own command for it; without one the agent is asked to run it. */
  command?: string;
}

export type ClaimAction = { kind: 'claimRun' } | { kind: 'claimClose' };

/* ---------------------------------------------------------------- words */

const TITLES: Record<CheckKind, Record<ClaimWhy, string>> = {
  Test: { none: 'No test ran in this reply', failed: 'The last test run failed', stale: 'Code changed after the last test run' },
  Lint: { none: 'Lint did not run in this reply', failed: 'The last lint run failed', stale: 'Code changed after the last lint run' },
  Types: { none: 'No type check ran in this reply', failed: 'The last type check failed', stale: 'Code changed after the last type check' },
  Build: { none: 'No build ran in this reply', failed: 'The last build failed', stale: 'Code changed after the last build' },
};
const NAMES: Record<CheckKind, string> = { Test: 'tests', Lint: 'lint', Types: 'the type check', Build: 'the build' };
const LAST: Record<CheckKind, string> = { Test: 'Last test run', Lint: 'Last lint run', Types: 'Last type check', Build: 'Last build' };

export const claimTitle = (f: Pick<ClaimFinding, 'kind' | 'why'>): string => TITLES[f.kind][f.why];
export const claimNote = (f: Pick<ClaimFinding, 'words'>): string => `It says “${f.words}”.`;
export const claimButton = (kind: CheckKind): string => `Run ${NAMES[kind].replace(/^the /, '')}`;

/** What the agent is asked when the project names no command for the check. */
export function claimRequest(f: Pick<ClaimFinding, 'kind' | 'why' | 'words'>): { title: string; body: string } {
  const what = f.kind === 'Test' ? 'the tests' : NAMES[f.kind];
  const seen = { none: 'OpenHub saw no command in that reply that ran it', failed: 'the last run that OpenHub saw failed', stale: 'code was changed after the last run that OpenHub saw' }[f.why];
  return { title: `Asked the agent to run ${what}`, body: `Your reply says "${f.words.replace(/"/g, "'")}", but ${seen}. Run ${what} now and say what came of it. Change nothing to make it pass. If you cannot run it, say so.` };
}

/* ------------------------------------------------------------- the steps */

/** A check OpenHub ran itself, beside the chat. */
export interface OwnRun {
  kind: CheckKind;
  command: string;
  at: number;
  passed: boolean;
}

interface Seen {
  /** The turn it belongs to, counted from the first. */
  turn: number;
  what: 'run' | 'edit' | 'maybe';
  /** `run`: what it ran; `maybe`: what it may have run. */
  kinds: readonly CheckKind[];
  label: string;
  /** `run`: unset when its result is not known. */
  ok?: boolean;
  said?: string;
  startedAt?: number;
  endedAt?: number;
}

const ALL: readonly CheckKind[] = ['Test', 'Types', 'Build', 'Lint'];
/** Files that settings live in: "code changed" would be too much said. */
const SETTINGS = /\.(?:ya?ml|jsonc?|toml|lock|ini|cfg|env|csv|xml|html)$|(?:^|\/)\.env[^/]*$/i;
/** Tools without a command that run nothing: the to-do list, a question, the search for tools. */
const QUIET = /^(?:tool_?search|skill|ask\w*|question\w*|(?:enter|exit)_?plan\w*|todo\w*|update_?plan|lsp\w*|invalid|structured_?output)$/i;
const IN_BACKGROUND = /\b(?:running|moved|continues?|still) (?:in|to|running in) (?:the )?background\b|\bstill running\b|\bbackground (?:command|task|process)\b/i;

/** The last one that fits; -1 when none does. */
function lastAt<T>(list: readonly T[], fits: (x: T) => boolean): number {
  for (let i = list.length - 1; i >= 0; i--) if (fits(list[i])) return i;
  return -1;
}
const clip = (t: string, n = 80): string => {
  const s = t.replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1)}…` : s;
};

/** "212 passed, 2 failed", where the output says so. */
function counts(output: string): string | undefined {
  const tail = cleanOutput(output).slice(-60).join('\n');
  const passed = [...tail.matchAll(/(?:^|[\s|(:])(\d+) pass(?:ed|ing)\b|^(?:ℹ|#) pass (\d+)$/gm)].at(-1);
  const failed = failedCount(output);
  return [passed && `${passed[1] ?? passed[2]} passed`, failed && `${failed} failed`].filter(Boolean).join(', ') || undefined;
}

function fromCommand(turn: number, p: ToolPart, command: string | undefined): Seen | undefined {
  // Somebody said no: it did not run.
  if (declinedWord(p) || stoppedByRule(p)) return undefined;
  const { kinds, maybe }: { kinds: readonly CheckKind[]; maybe: readonly CheckKind[] } = command ? checksIn(command) : { kinds: [], maybe: ALL };
  const label = clip(command ?? p.title ?? p.tool);
  if (!kinds.length) return maybe.length ? { turn, what: 'maybe', kinds: maybe, label } : undefined;
  const all = [...kinds, ...maybe];
  const text = `${p.error ?? ''}\n${p.output ?? ''}`;
  const back = (p.input as { run_in_background?: unknown } | undefined)?.run_in_background === true || (kinds.length > 0 && IN_BACKGROUND.test(text.slice(0, 400)));
  // Its end is not in this step: it may still run, or its result came another way.
  if (back || (p.status !== 'completed' && p.status !== 'error')) return { turn, what: 'maybe', kinds: all, label };
  const failed = kinds.includes('Test') ? failedCount(text) : undefined;
  const ok = failed ? false : commandFailed(p) ? (all.length === 1 || onlyPart(kinds, command!) ? false : undefined) : p.status === 'completed' ? true : undefined;
  return { turn, what: 'run', kinds, label, ok, said: counts(text), startedAt: p.startedAt, endedAt: p.endedAt };
}

/** Whether the line runs this one check and nothing else that could have failed: `cd app && npm test`. */
const onlyPart = (kinds: readonly CheckKind[], command: string): boolean => kinds.length === 1 && !/&&|\|\||;|\n|\|/.test(command.replace(/^\s*cd\s+[^&;|]+&&/, '').replace(/\s*\|\s*(?:tail|head|grep|cat)\b[^|&;]*$/, ''));

/** What a sub-agent ran: how it ended is its own report, so a run counts as one with an unknown result. */
function fromAgent(turn: number, p: ToolPart, children: number): Seen | undefined {
  const sub = p.sub!;
  const may: Seen = { turn, what: 'maybe', kinds: ALL, label: clip(sub.description ?? p.title ?? 'sub-agent') };
  const tools = sub.tools ?? [];
  const known = Math.max(tools.length, children);
  if (sub.status === 'running' || !known || (sub.toolCount ?? 0) > known) return may;
  for (const t of tools) {
    const kind = stepKind(t.tool);
    if (kind === 'mcp' || kind === 'agent' || (kind === 'tool' && !QUIET.test(t.tool) && !agentToolOf(t.tool))) return may;
    if (kind !== 'run') continue;
    const c = t.title ? checksIn(t.title) : undefined;
    if (!c || c.kinds.length || c.maybe.length) return may;
  }
  return undefined;
}

/** Every step of the chat that bears on a check, in order. */
function seenIn(messages: readonly ChatMessage[], starts: ReadonlySet<string>, own: readonly OwnRun[], folder?: string): { seen: Seen[]; turn: number } {
  const seen: Seen[] = [];
  let turn = 0;
  const waiting = [...own].sort((a, b) => a.at - b.at);
  const ownUntil = (at: number) => {
    while (waiting.length && waiting[0].at <= at) {
      const o = waiting.shift()!;
      seen.push({ turn, what: 'run', kinds: [o.kind], label: clip(o.command), ok: o.passed });
    }
  };
  const children = new Map<string, number>();
  for (const m of messages) for (const p of m.parts) if (p.type === 'tool' && p.parentCallId) children.set(p.parentCallId, (children.get(p.parentCallId) ?? 0) + 1);
  for (const m of messages) {
    ownUntil(m.createdAt);
    if (starts.has(m.id)) turn++;
    if (m.shell) {
      // The user's own `!` command.
      const c = checksIn(m.shell.command);
      const ok = m.shell.status === 'done' ? true : m.shell.status === 'failed' && c.kinds.length === 1 ? false : undefined;
      if (c.kinds.length) seen.push({ turn, what: 'run', kinds: c.kinds, label: clip(m.shell.command), ok, said: counts(m.shell.preview.map((l) => ('text' in l ? String(l.text) : '')).join('\n')) });
      else if (c.maybe.length) seen.push({ turn, what: 'maybe', kinds: c.maybe, label: clip(m.shell.command) });
      continue;
    }
    for (const p of m.parts) {
      if (p.type !== 'tool') continue;
      if (p.sub) {
        const s = fromAgent(turn, p, children.get(p.callId) ?? 0);
        if (s) seen.push(s);
        continue;
      }
      const kind = stepKind(p.tool);
      if (kind === 'run') {
        const command = stepCommand(p.input);
        const s = fromCommand(turn, p, command && unwrapped(withoutShell(command)));
        if (s) seen.push(s);
      } else if (kind === 'edit') {
        // When a sub-agent edited, beside the agent or before it, is not known.
        if (p.status !== 'completed' || p.parentCallId) continue;
        const files = editedFiles(p.input, stepTarget(p, 'edit').full).filter((f) => isCode(f) && !SETTINGS.test(f) && inside(f, folder));
        if (files.length) seen.push({ turn, what: 'edit', kinds: [], label: files.map((f) => shortPath(f, folder)).join(', '), startedAt: p.startedAt, endedAt: p.endedAt });
      } else if (kind === 'mcp' || (kind === 'tool' && !QUIET.test(p.tool) && !agentToolOf(p.tool))) seen.push({ turn, what: 'maybe', kinds: ALL, label: p.tool });
    }
  }
  ownUntil(Infinity);
  return { seen, turn };
}

/** A file of the project, as far as its path says. */
function inside(file: string, folder: string | undefined): boolean {
  const f = file.replace(/\\/g, '/');
  if (!/^(?:\/|~|[A-Za-z]:\/)/.test(f)) return !f.startsWith('../');
  return !!folder && shortPath(f, folder) !== f && f.toLowerCase().startsWith(folder.replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase());
}

/* ----------------------------------------------------------- the verdict */

/** The user gave a result with the message: what the reply says may be about that. */
const USER_RESULT = /\b\d+\s+(?:tests?\s+)?(?:pass(?:ed|ing)?|fail(?:ed|ing|ures?)?)\b|test result: |Test Files\s|\bexit(?:ed)?(?: with)?(?: code)? \d|\bno errors\b/i;

/** So may a picture, and what the + menu names after a terminal or a test run. */
const USER_FILE = /terminal|output|\blog\b|\.(?:log|txt)$|failed|passed|\btests?\b/i;

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');

/** The user message that began the turn. What OpenHub sent the agent in between belongs to it. */
export function claimTurn(messages: readonly ChatMessage[], steered: (id: string) => boolean): { start: number; starts: Set<string> } {
  const starts = new Set<string>();
  let start = -1;
  messages.forEach((m, i) => {
    if (m.role !== 'user' || m.id.startsWith('local_') || m.shell || m.steered || steered(m.id) || readNote(textOf(m))) return;
    starts.add(m.id);
    start = i;
  });
  return { start, starts };
}

/** What the last reply claims that the steps of the chat do not bear out; undefined when nothing is certain. */
export function claimFinding(messages: readonly ChatMessage[], steered: (id: string) => boolean, o: { folder?: string; own?: readonly OwnRun[] } = {}): ClaimFinding | undefined {
  const { start, starts } = claimTurn(messages, steered);
  if (start < 0) return undefined;
  const turn = messages.slice(start);
  const lastUser = lastAt(turn, (m) => m.role === 'user' && !m.shell && !m.id.startsWith('local_') && !m.steered && !steered(m.id));
  const replies = turn.slice(lastUser + 1).filter((m) => m.role === 'assistant' && !m.id.startsWith('local_'));
  const claims = claimsIn(splitTurn(replies).answer.map((p) => (p.type === 'text' ? p.text : '')).join('\n\n'));
  if (!claims.length) return undefined;
  const asked = turn.filter((m) => m.role === 'user' && !m.shell);
  const told = asked.map(textOf).join('\n');
  const given = USER_RESULT.test(told) || asked.some((m) => m.parts.some((p) => p.type === 'file' && (p.mime.startsWith('image/') || USER_FILE.test(p.filename))));
  const userSays = new Set(claimsIn(told).map((c) => c.kind));
  const { seen, turn: now } = seenIn(messages, starts, o.own ?? [], o.folder);
  const wrong = claims.flatMap((c): { c: Claim; why: ClaimWhy }[] => {
    const why = verdict(c, seen, now);
    return why && !(why === 'none' && (given || userSays.has(c.kind))) ? [{ c, why }] : [];
  });
  if (!wrong.length) return undefined;
  const { c, why } = wrong[0];
  return { kind: c.kind, why, words: c.words, more: wrong.slice(1).map((w) => w.c.kind), detail: detailOf(c.kind, seen, now, wrong.slice(1)) };
}

function verdict(c: Claim, seen: readonly Seen[], now: number): ClaimWhy | undefined {
  const mine = seen.filter((s) => s.what === 'edit' || s.kinds.includes(c.kind));
  const here = mine.filter((s) => s.turn === now);
  if (here.some((s) => s.what === 'maybe')) return undefined;
  const at = lastAt(mine, (s) => s.what !== 'edit');
  const last = mine[at] as Seen | undefined;
  const edited = mine.slice(at + 1).some((s) => !last || !(s.endedAt && last.startedAt && s.endedAt <= last.startedAt));
  if (!here.some((s) => s.what === 'run')) {
    // An earlier run still bears it out, or something did that nobody can read.
    if (last && !edited && last.ok !== false) return undefined;
    return 'none';
  }
  if (c.says !== 'passed') return undefined;
  if (last?.ok === false) return 'failed';
  return edited ? 'stale' : undefined;
}

const STEPS = 8;

function detailOf(kind: CheckKind, seen: readonly Seen[], now: number, more: readonly { c: Claim; why: ClaimWhy }[]): string {
  const result = (s: Seen): string => s.said ?? (s.ok === undefined ? 'result not known' : s.ok ? 'passed' : 'failed');
  const here = seen.filter((s) => s.turn === now && s.what !== 'maybe');
  const lines = here.slice(-STEPS).map((s) => (s.what === 'edit' ? `  Edit  ${s.label}` : `  Ran   ${s.label}: ${result(s)}`));
  if (here.length > STEPS) lines.unshift(`  ${here.length - STEPS} earlier ones`);
  const last = seen[lastAt(seen, (s) => s.what === 'run' && s.kinds.includes(kind))] as Seen | undefined;
  const ago = last && now - last.turn;
  const when = ago === 0 ? 'in this reply' : ago === 1 ? 'in the reply before' : `${ago} replies ago`;
  return [
    `Steps in this reply\n${lines.length ? lines.join('\n') : '  No edit and no check'}`,
    `${LAST[kind]}\n${last ? `  ${last.label}, ${when}\n  ${result(last)}` : '  None in this chat'}`,
    ...more.map(({ c, why }) => `Also\n  ${claimTitle({ kind: c.kind, why })}`),
  ].join('\n\n');
}
