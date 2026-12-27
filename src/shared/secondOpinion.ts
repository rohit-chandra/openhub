/**
 * "Ask for a second opinion": a fresh agent reads the request and the diff of one reply and says
 * what it would fix. What it is asked, how its answer is read, and the message that fixes the
 * findings the user ticked. Pure; no `vscode`, no Node.
 */
import type { EngineId } from './types';

export interface Finding {
  title: string;
  /** Why it matters, in a sentence. */
  why?: string;
  file?: string;
  line?: number;
}

export interface Opinion {
  id: string;
  engine: EngineId;
  sessionId: string;
  /** The user's message that started the turn. */
  turnId: string;
  status: 'ready' | 'running' | 'done' | 'failed' | 'stopped' | 'closed';
  /** About how many tokens the review sends. */
  tokens: number;
  /** The change was too large to send whole. */
  cut?: boolean;
  /** Files left out because they are protected. */
  leftOut?: number;
  findings?: Finding[];
  /** The answer, when it could not be read as a list. */
  text?: string;
  error?: string;
  /** What the call used, when the engine says. */
  used?: number;
  cost?: number;
  model?: string;
  /** Started by itself after a larger change. */
  auto?: boolean;
  /** Turns of OpenHub's own that finished the same change: the review reads the diff up to the last of them. */
  through?: string[];
  /** The ticked findings were sent as a message. */
  sent?: number;
}

/** The most of a diff that is sent (about 30,000 tokens). */
export const REVIEW_DIFF_CHARS = 120_000;
const REQUEST_CHARS = 8_000;
const ANSWER_CHARS = 6_000;
const MAX_FINDINGS = 12;

export const REVIEW_SYSTEM = 'You are a careful code reviewer. You only read: you change nothing and run nothing. Answer with the JSON you are asked for and nothing else.';

const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n)}\n… (cut)` : t);

export function reviewRequest(input: { request: string; answer: string; diff: string; cut: boolean; rules?: readonly string[] }): string {
  return [
    'Another agent was given the request below and made the changes in the diff. Review its work like a picky colleague who has not seen it before. Do not use tools and do not change anything: judge only from what is here.',
    'Look for bugs, cases the request asked for that are missing, broken error handling, and tests that would pass although the code is wrong. Leave out style, praise and anything you are not fairly sure about.',
    input.rules?.length ? 'The user also has the rules below. Report each place in the diff that breaks one: begin its "title" with "Breaks your rule:" and the rule, and say in "why" what is wrong there. A rule the diff has nothing to do with is not broken.' : '',
    `Answer with only a JSON array, worst first, at most ${MAX_FINDINGS} items: [{"title": "what is wrong, under 12 words", "why": "one sentence", "file": "path as in the diff", "line": 48}]. Leave out "file" and "line" when they do not apply; "line" is the line in the new file. If there is nothing to fix, answer [].`,
    input.rules?.length ? `<rules>\n${input.rules.map((r) => `- ${r}`).join('\n')}\n</rules>` : '',
    `<request>\n${clip(input.request.trim(), REQUEST_CHARS)}\n</request>`,
    input.answer.trim() ? `<agent_answer>\n${clip(input.answer.trim(), ANSWER_CHARS)}\n</agent_answer>` : '',
    `<diff${input.cut ? ' note="only the first part of a larger change"' : ''}>\n${input.diff}\n</diff>`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** The findings in an answer; undefined when it holds no readable list. */
export function parseFindings(answer: string): Finding[] | undefined {
  const text = answer.replace(/```(?:json)?/gi, '');
  for (let from = text.indexOf('['); from >= 0; from = text.indexOf('[', from + 1)) {
    for (let to = text.lastIndexOf(']'); to > from; to = text.lastIndexOf(']', to - 1)) {
      let list: unknown;
      try {
        list = JSON.parse(text.slice(from, to + 1));
      } catch {
        continue;
      }
      if (!Array.isArray(list)) continue;
      const found = list.map(finding).filter((f): f is Finding => !!f);
      if (found.length || list.length === 0) return found.slice(0, MAX_FINDINGS);
    }
  }
  return undefined;
}

function finding(raw: unknown): Finding | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const r = raw as Record<string, unknown>;
  const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.replace(/\s+/g, ' ').trim().slice(0, max) : undefined);
  const title = text(r.title, 200);
  if (!title) return undefined;
  const line = Number(r.line);
  return { title, why: text(r.why, 600), file: text(r.file, 300), ...(Number.isInteger(line) && line > 0 ? { line } : {}) };
}

/** "upload.ts, line 48" */
export function findingPlace(f: Finding, whole = false): string | undefined {
  if (!f.file) return undefined;
  return `${whole ? f.file : f.file.split(/[\\/]/).pop()}${f.line ? `, line ${f.line}` : ''}`;
}

/** The message that asks the chat's own agent to fix the ticked findings. */
export function fixRequest(findings: readonly Finding[]): string {
  const list = findings.map((f, i) => `${i + 1}. ${f.title}${findingPlace(f, true) ? ` (${findingPlace(f, true)})` : ''}${f.why ? `: ${f.why}` : ''}`);
  return `A second review of your last changes found ${findings.length === 1 ? 'this' : 'these'}. Check ${findings.length === 1 ? 'it' : 'each one'} against the code, and fix what is right:\n\n${list.join('\n')}`;
}
