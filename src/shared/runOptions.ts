/**
 * "Say how far to go": depth, time and tests for the next message. The choice becomes one short
 * line at the end of the message, in plain words, so it works with every engine and the user sees
 * exactly what is added. Everything on its default adds nothing. Pure; no `vscode`, no Node.
 */

export type RunDepth = 'quick' | 'normal' | 'polished';
export type RunTime = 'none' | '10m' | '1h';
export type RunTests = 'agent' | 'changed' | 'none';

export interface RunOptions {
  depth: RunDepth;
  time: RunTime;
  tests: RunTests;
  /** Stay as they are after a message was sent; otherwise they go back to Normal. */
  keep: boolean;
}

export const NORMAL_RUN: RunOptions = { depth: 'normal', time: 'none', tests: 'agent', keep: false };

export const RUN_DEPTHS: { id: RunDepth; label: string; line?: string }[] = [
  { id: 'quick', label: 'Quick pass', line: 'A quick first pass is enough.' },
  { id: 'normal', label: 'Normal' },
  { id: 'polished', label: 'Polished', line: 'This is final work: review it once yourself before you finish.' },
];
export const RUN_TIMES: { id: RunTime; label: string; line?: string }[] = [
  { id: 'none', label: 'No limit' },
  { id: '10m', label: '10 min', line: 'Aim for about 10 minutes.' },
  { id: '1h', label: '1 hour', line: 'Aim for about 1 hour.' },
];
export const RUN_TESTS: { id: RunTests; label: string; short?: string; line?: string }[] = [
  { id: 'agent', label: 'Agent decides' },
  { id: 'changed', label: 'What changed', short: 'changed tests', line: 'Run only the tests for what you changed, once.' },
  { id: 'none', label: 'None', short: 'no tests', line: 'Do not run tests.' },
];

export interface RunInfo {
  about: string;
  /** What each choice makes the agent do, and when to pick it. */
  choices: { label: string; text: string }[];
}
export type RunInfoId = 'depth' | 'time' | 'tests' | 'keep';

/** What the info button of each setting says. */
export const RUN_INFO: Record<RunInfoId, RunInfo> = {
  depth: {
    about: 'How much work the agent puts in.',
    choices: [
      { label: 'Quick pass', text: 'A rough first version, soon. For trying out an idea.' },
      { label: 'Normal', text: 'The agent decides. Right for most messages.' },
      { label: 'Polished', text: 'It reviews its own work once before it finishes. For code you are about to commit. Takes longer.' },
    ],
  },
  time: {
    about: 'About how long it should work. The agent is asked to, it is not cut off.',
    choices: [
      { label: 'No limit', text: 'Works until the task is done.' },
      { label: '10 min', text: 'For small fixes, when you are waiting for the result.' },
      { label: '1 hour', text: 'For big tasks you leave running, like a refactor.' },
    ],
  },
  tests: {
    about: 'Which tests the agent runs.',
    choices: [
      { label: 'Agent decides', text: 'Runs tests when it thinks they are needed.' },
      { label: 'What changed', text: 'Only the tests for the code it edited, once. For projects where all tests take long.' },
      { label: 'None', text: 'Runs no tests. For docs and styling, or when you test it yourself.' },
    ],
  },
  keep: {
    about: 'How long your choices last.',
    choices: [
      { label: 'Off', text: 'This message only, then back to Normal.' },
      { label: 'On', text: 'Every message until you untick it. For several similar tasks in a row.' },
    ],
  },
};

/** Options from storage or the webview, checked: anything unknown is the default. */
export function runOptions(raw: unknown): RunOptions {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<Record<keyof RunOptions, unknown>>;
  const one = <T extends string>(list: { id: T }[], v: unknown, fallback: T): T => list.find((x) => x.id === v)?.id ?? fallback;
  return { depth: one(RUN_DEPTHS, r.depth, 'normal'), time: one(RUN_TIMES, r.time, 'none'), tests: one(RUN_TESTS, r.tests, 'agent'), keep: r.keep === true };
}

/** The line that is added, or an empty text when nothing is. */
export function runLine(o: RunOptions): string {
  return [RUN_DEPTHS.find((x) => x.id === o.depth)?.line, RUN_TIMES.find((x) => x.id === o.time)?.line, RUN_TESTS.find((x) => x.id === o.tests)?.line].filter(Boolean).join(' ');
}

/** What the button says: "Normal", "Polished, 1 hour", "Normal, no tests". */
export function runLabel(o: RunOptions): string {
  const time = RUN_TIMES.find((x) => x.id === o.time)!;
  return [RUN_DEPTHS.find((x) => x.id === o.depth)!.label, time.line ? time.label : undefined, RUN_TESTS.find((x) => x.id === o.tests)?.short].filter(Boolean).join(', ');
}

const LINES = [...RUN_DEPTHS, ...RUN_TIMES, ...RUN_TESTS].map((x) => x.line).filter((x): x is string => !!x);

/** The message without a line these options added earlier (a queued message taken back into the box). */
export function withoutRunLine(text: string): string {
  const at = text.lastIndexOf('\n');
  let last = text.slice(at + 1).trim();
  if (!last) return text;
  for (const l of LINES) last = last.replace(l, '').trim();
  return last ? text : text.slice(0, Math.max(0, at)).trimEnd();
}

/** The message as it is sent. Commands (`/…`) and `!` commands are left as they are. */
export function withRunLine(text: string, o: RunOptions): string {
  const line = runLine(o);
  if (!line || takesNoRunLine(text)) return text;
  const own = withoutRunLine(text);
  return own.trim() ? `${own.trimEnd()}\n\n${line}` : line;
}

/** A slash command or a `!` command: the line would become its argument. */
export function takesNoRunLine(text: string): boolean {
  return /^\s*(?:\/[A-Za-z][\w:.-]*(?:\s|$)|!)/.test(text);
}
