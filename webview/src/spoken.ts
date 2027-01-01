import type { ViewState } from '../../src/shared/protocol';
import { stepCommand, stepKind, stepLabel, stepTarget } from '../../src/shared/steps';
import { isStepPart } from '../../src/shared/turns';
import type { ChatMessage, PermissionRequest, QuestionItem, QuestionRequest, ToolPart } from '../../src/shared/types';

/**
 * What a screen reader is told about the conversation, worked out from the view state alone (never
 * from the markup): that work started, that a step takes long, what is asked, how the reply ended and
 * its text, errors, tasks that ended. Each once. Not said: words while they are written, the status
 * line, counters, timers, Agent Smith.
 */

export interface Said {
  text: string;
  /** Interrupts: errors only. */
  now?: boolean;
}

/** A step is worth a word once it has run this long: when its card shows too. */
export const LONG_STEP_MS = 10_000;
/** A reply up to this long is read whole; of a longer one its beginning. */
const WHOLE_CHARS = 600;
const FIRST_CHARS = 400;
const ASKED_CHARS = 300;

const oneLine = (s: string): string => s.replace(/\s+/g, ' ').trim();
const cut = (s: string, max: number): string => (s.length <= max ? s : `${s.slice(0, max).replace(/[\uD800-\uDBFF]$/, '').replace(/\s+\S*$/, '')}…`);
const sentence = (s: string): string => (/[.!?…:。！？]$/.test(s) ? s : `${s}.`);

/** Markdown as words to listen to: no marks, and code, tables and drawings named instead of spelled out. */
export function spokenText(markdown: string): string {
  const lines: string[] = [];
  let fence: string | undefined;
  let table = false;
  for (const raw of markdown.split(/\r?\n/)) {
    const mark = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(raw);
    if (fence !== undefined) {
      if (mark && !mark[2] && mark[1].startsWith(fence)) fence = undefined;
      continue;
    }
    if (mark) {
      fence = mark[1];
      lines.push(/^mermaid$/i.test(mark[2]) ? 'Diagram.' : /^openhub-chart$/i.test(mark[2]) ? 'Chart.' : /^openhub-/i.test(mark[2]) ? 'Drawing.' : 'Code block.');
      continue;
    }
    const isRow = /^\s*\|.*\|\s*$/.test(raw);
    if (isRow) {
      if (!table) lines.push('Table.');
      table = true;
      continue;
    }
    table = false;
    if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(raw)) continue;
    const line = raw.replace(/^\s*(?:>\s?)*(?:#{1,6}\s+|[-*+]\s+(?:\[[ xX]\]\s+)?|(?=\d+[.)]\s))?/, '');
    const text = line
      .replace(/!\[([^\]]*)\]\([^)]*\)/g, '$1')
      .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
      .replace(/`+([^`]+)`+/g, '$1')
      .replace(/(\*\*|__)(?=\S)(.+?)(?<=\S)\1/g, '$2')
      .replace(/(^|[\s(])[*_](?=\S)([^*_]+?)(?<=\S)[*_](?=$|[\s).,;:!?])/g, '$1$2')
      .replace(/~~(.+?)~~/g, '$1')
      .replace(/<!--.*?-->/g, '')
      .trim();
    // A heading (also one that is only a bold line) or a list item is its own sentence, so the reader pauses.
    if (text) lines.push(line.trim() === raw.trim() && !/^\s*(?:\d+[.)]\s|\*\*[^*]+\*\*\s*$)/.test(raw) ? text : sentence(text));
  }
  return oneLine(lines.join(' '));
}

/** Whole when it is short, else its first sentences. */
export function firstPart(text: string): { text: string; whole: boolean } {
  if (text.length <= WHOLE_CHARS) return { text, whole: true };
  const head = text.slice(0, FIRST_CHARS);
  const end = Math.max(...[...head.matchAll(/[.!?](?=\s)|[。！？]/g)].map((m) => m.index + 1), 0);
  return { text: end > FIRST_CHARS / 3 ? head.slice(0, end) : cut(text, FIRST_CHARS), whole: false };
}

/** Written by OpenHub itself (/help, a command run with "!"), not by the model. */
const own = (m: ChatMessage): boolean => m.role === 'assistant' && m.id.startsWith('local_');

/** The replies of the last turn: everything the model said after the user's last message (a steering message is part of the turn). */
function lastTurn(messages: readonly ChatMessage[], steered: readonly string[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (own(m) || m.shell) continue;
    if (m.role === 'user') {
      if (m.steered || steered.includes(m.id)) continue;
      break;
    }
    out.unshift(m);
  }
  return out;
}

/** What is said when a turn is over: that it failed, was stopped, or finished, with what it answered. */
export function replySaid(s: Pick<ViewState, 'messages' | 'steered' | 'canRetry'>): Said {
  const turn = lastTurn(s.messages, s.steered);
  const error = turn.map((m) => m.error).filter(Boolean).pop();
  if (error) return { text: `The reply failed. ${sentence(cut(oneLine(error), ASKED_CHARS))}`, now: true };
  const parts = turn.flatMap((m) => m.parts);
  const words = (list: typeof parts) => spokenText(list.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n\n'));
  const answer = words(parts.slice(parts.map(isStepPart).lastIndexOf(true) + 1));
  // Stopped, or cut off: there may be nothing after the last step. What it wrote on the way was not the answer.
  if (s.canRetry) return { text: `The reply stopped before it was finished.${answer ? ` ${firstPart(answer).text}` : ''}` };
  if (!answer) return { text: 'Reply finished.' };
  const first = firstPart(answer);
  return { text: `Reply finished. ${first.text}${first.whole ? '' : ' The rest is in the chat.'}` };
}

/** What an approval asks, in one go: the kind of thing, the thing itself, and why it is dangerous. */
export function approvalSaid(p: PermissionRequest, first: boolean): string {
  const detail = p.detail && !p.title.includes(p.detail) ? sentence(cut(oneLine(p.detail), ASKED_CHARS)) : '';
  const keys = !first ? '' : p.danger ? 'Alt+3 denies it.' : 'Alt+1 allows it once, Alt+3 denies it.';
  return [p.danger ? `Dangerous command, approval needed: ${sentence(p.title)}` : `Approval needed: ${sentence(p.title)}`, detail, p.danger ? sentence(p.danger.reason) : p.careful ? sentence(`It ${p.careful.short}`) : '', p.outside && !p.outside.sandboxed ? sentence(`It would run without the sandbox${p.outside.reason ? `: ${cut(oneLine(p.outside.reason), ASKED_CHARS)}` : ''}`) : '', keys].filter(Boolean).join(' ');
}

const options = (q: QuestionItem): string => (q.options.length ? ` ${q.multiple ? 'Choose any of' : 'Choose'}: ${q.options.map((o) => oneLine(o.label)).join(', ')}.` : '');

/** One question of a request, with its place when there are several. */
export function questionSaid(q: QuestionItem, step = 0, total = 1): string {
  return `${total > 1 ? `Question ${step + 1} of ${total}` : 'Question from the agent'}: ${sentence(cut(oneLine(spokenText(q.question)), ASKED_CHARS))}${options(q)}`;
}

function requestSaid(r: QuestionRequest): string | undefined {
  if (r.form) return `${r.form.server} needs a few details: ${sentence(cut(oneLine(r.form.message), ASKED_CHARS))}`;
  return r.questions[0] && questionSaid(r.questions[0], 0, r.questions.length);
}

/** The step the reply waits for now: the last call that still runs, unless an agent made it or it goes on in the background. */
export function runningStep(s: Pick<ViewState, 'messages' | 'activity'>): ToolPart | undefined {
  if (s.activity === 'idle') return undefined;
  let at = s.messages.length - 1;
  while (at >= 0 && own(s.messages[at])) at--;
  const last = s.messages[at];
  if (last?.role !== 'assistant') return undefined;
  for (let i = last.parts.length - 1; i >= 0; i--) {
    const p = last.parts[i];
    if (p.type === 'tool' && (p.status === 'running' || p.status === 'pending') && !p.parentCallId && !p.sub?.background) return p;
  }
  return undefined;
}

function stepSaid(p: ToolPart, folder: string | undefined): string {
  const kind = stepKind(p.tool, !!p.sub);
  if (p.sub) return `Still waiting for an agent: ${cut(oneLine(p.sub.description || p.title || p.sub.type || 'working'), 120)}`;
  const what = (kind === 'run' && stepCommand(p.input)) || [stepLabel(p.tool), stepTarget(p, kind, folder).text].filter(Boolean).join(' ');
  return `Still running: ${cut(oneLine(what), 120)}`;
}

/** Follows the view state and says what changed. `next` is called with every state, in order; `late` when time has passed. */
export class Speaker {
  private seen: ViewState | undefined;
  private readonly asked = new Set<string>();
  private readonly told = new Set<string>();
  /** The turn that has just ended: its last words may come a moment after the engine is idle. */
  private ended: ViewState | undefined;

  /** Whether `settle` has something to say, soon. */
  get settling(): boolean {
    return !!this.ended;
  }

  next(s: ViewState): Said[] {
    const was = this.seen;
    this.seen = s;
    const out: Said[] = [];
    // Another conversation is not news. A session that gets its id with its first message is the same one.
    const same = !!was && !was.loading && was.engine === s.engine && (was.sessionId === s.sessionId || (was.sessionId === undefined && was.activity !== 'idle'));
    if (!same) {
      this.ended = undefined;
      for (const m of s.messages) if (own(m)) this.told.add(this.localKey(m));
      for (const k of s.backgroundMarks) for (const t of k.tasks) this.told.add(`task ${t.id}`);
    } else {
      const starts = was.activity === 'idle' && s.activity !== 'idle';
      const ends = was.activity !== 'idle' && s.activity === 'idle';
      if (starts) {
        // The next message went out before the last reply was told.
        if (this.ended) out.push(...this.settle());
        out.push({ text: 'Working.' });
      }
      if (ends || (this.ended && s.activity === 'idle')) this.ended = s;
      for (const m of s.messages === was.messages ? [] : s.messages) {
        if (!own(m) || this.told.has(this.localKey(m))) continue;
        this.told.add(this.localKey(m));
        if (m.shell) {
          const how = m.shell.status === 'stopped' ? 'was stopped' : m.shell.status === 'failed' ? `failed, exit code ${m.shell.exitCode ?? 'unknown'}` : 'finished';
          if (m.shell.status !== 'running') out.push({ text: `${cut(oneLine(m.shell.command), 120)} ${how}.` });
        } else out.push({ text: firstPart(spokenText(m.parts.flatMap((p) => (p.type === 'text' || p.type === 'notice' ? [p.text] : [])).join('\n\n'))).text });
      }
      for (const mark of s.backgroundMarks) {
        for (const t of mark.tasks) {
          if (this.told.has(`task ${t.id}`)) continue;
          this.told.add(`task ${t.id}`);
          const name = cut(oneLine(t.command ?? t.label), 120);
          const code = t.exitCode !== undefined && t.exitCode !== 0 ? `, exit code ${t.exitCode}` : '';
          out.push({ text: `Background task ${t.stoppedBy ? 'stopped' : t.failed ? 'failed' : 'finished'}: ${name}${code}.` });
        }
      }
    }
    if (was && s.notice && s.notice.nonce !== was.notice?.nonce) {
      const now = s.notice.level === 'error';
      out.push({ text: now ? `Error: ${s.notice.text}` : s.notice.text, ...(now ? { now } : {}) });
    }
    // Requests are told whenever they are new, also in a conversation that was opened because of them.
    s.permissions.forEach((p, i) => {
      if (this.once(p.id)) out.push({ text: approvalSaid(p, i === 0) });
    });
    for (const q of s.questions) {
      if (q.plan || !this.once(q.id)) continue;
      const text = requestSaid(q);
      if (text) out.push({ text });
    }
    const plan = s.plan;
    if (plan?.status === 'waiting' && this.once(`plan ${plan.sessionId} ${plan.revision}`)) {
      const title = plan.text.split('\n').find((l) => l.trim());
      out.push({ text: `Plan waiting for you${title ? `: ${sentence(cut(spokenText(title), 160))}` : '.'} Open it to read it, comment on it or approve it.` });
    }
    return out;
  }

  /** How the turn that ended went. Called a moment after it did, or before the next one starts. */
  settle(): Said[] {
    const s = this.ended;
    this.ended = undefined;
    if (!s) return [];
    const reply = replySaid(s);
    // The same error was a notice as well: that has said it.
    if (reply.now && s.notice?.level === 'error' && reply.text.includes(oneLine(s.notice.text))) return [{ text: 'The reply failed.', now: true }];
    return [reply];
  }

  /** A step that has run for long, once: the words, or how many milliseconds until it is one. */
  long(now: number): Said | number | undefined {
    const s = this.seen;
    const step = s && !s.permissions.length && !s.questions.length ? runningStep(s) : undefined;
    if (!s || !step?.startedAt || this.told.has(`step ${step.callId}`)) return undefined;
    const left = step.startedAt + LONG_STEP_MS - now;
    if (left > 0) return left;
    this.told.add(`step ${step.callId}`);
    return { text: `${stepSaid(step, s.folder)}.` };
  }

  private localKey(m: ChatMessage): string {
    return m.shell ? `${m.id} ${m.shell.status}` : m.id;
  }

  private once(id: string): boolean {
    if (this.asked.has(id)) return false;
    this.asked.add(id);
    return true;
  }
}
