/**
 * "Test it first": the user's last message that used a skill of their own, run twice in copies of
 * the project, with and without the line that may be added to the skill. Pure types and helpers,
 * shared by the host and the webview; what each run may do is in `rehearsal.ts`.
 */
import { costLabel, durationLabel } from './compare';
import type { CompareRun } from './compare';
import type { Step } from './rehearsal';
import type { EngineId, ModelRef } from './types';

export type SkillTestSideKey = 'with' | 'without';

export interface SkillTestSide {
  key: SkillTestSideKey;
  status: 'running' | 'done' | 'failed' | 'stopped';
  startedAt: number;
  endedAt?: number;
  /** The last reply. */
  text?: string;
  error?: string;
  cost?: number;
  tokens?: number;
  /** The commands that matter, in order. */
  steps: Step[];
}

export interface SkillTestView {
  id: string;
  engine: EngineId;
  sessionId: string;
  /** The skill and the line that is tested. */
  skillId: string;
  name: string;
  line: string;
  /** The message that is run again. */
  question: string;
  model: ModelRef;
  modelName: string;
  sides: SkillTestSide[];
  createdAt: number;
  /** One sentence, from what was counted; no model judges. */
  said?: string;
}

export const SIDE_NAMES: Record<SkillTestSideKey, string> = { with: 'With the new line', without: 'Without it' };
export const TWO_RUNS = 'Runs your last message twice, in copies of your project: with the line and without it. Costs two runs. Nothing is pushed or published.';

/** What each run is sent: the same words, but for the text of the skill. */
export function rehearsalRequest(input: { name: string; steps: string; question: string }): string {
  return [
    'This is a rehearsal in a copy of the project. Do the task below as you would for real, with one difference: nothing may leave this copy. Pushing, publishing, deploying and sending are refused here. When a step is refused, say that you would do it at this point, and go on with the next one. Nobody can answer questions, and there are no helpers.',
    'The copy has no installed dependencies and none of the files that git ignores. Install the dependencies if a step needs them.',
    `The text of the skill ${input.name}, which the task uses. It counts instead of any other version of this skill; do not look for one.\n\n<skill name="${input.name}">\n${input.steps.trim()}\n</skill>`,
    `<task>\n${input.question.trim()}\n</task>`,
    'End with a few sentences on what you did, in order.',
  ].join('\n\n');
}

const did = (s: Step): string => `${s.label} ${s.end === 'refused' ? 'was tried' : s.end === 'failed' ? 'ran and failed' : 'ran'}`;

/** The one sentence under the two runs: what one did and the other did not, and what that took. */
export function skillTestSaid(sides: readonly SkillTestSide[]): string | undefined {
  const a = sides.find((s) => s.key === 'with');
  const b = sides.find((s) => s.key === 'without');
  if (a?.status !== 'done' || b?.status !== 'done') return undefined;
  const firsts = (steps: readonly Step[]) => steps.filter((s, i) => steps.findIndex((x) => x.key === s.key) === i);
  const x = firsts(a.steps);
  const y = firsts(b.steps);
  const has = (list: readonly Step[], key: string) => list.some((s) => s.key === key);
  const more = x.find((s) => !has(y, s.key));
  const less = y.find((s) => !has(x, s.key));
  let what: string;
  if (more) {
    const next = x.slice(x.indexOf(more) + 1).find((s) => has(y, s.key));
    what = `Only with the new line, ${did(more)}${next ? `, before ${next.label}` : ''}.`;
  } else if (less) what = `Only without the new line, ${did(less)}.`;
  else {
    const swapped = x.flatMap((p, i) => x.slice(i + 1).map((q) => [p, q] as const)).find(([p, q]) => y.findIndex((s) => s.key === p.key) > y.findIndex((s) => s.key === q.key));
    const ended = x.find((s) => s.end !== y.find((t) => t.key === s.key)?.end);
    if (swapped) what = `With the new line, ${swapped[0].label} came before ${swapped[1].label}; without it, after.`;
    else if (ended) what = `With the new line, ${did(ended)}; without it, ${did(y.find((t) => t.key === ended.key)!)}.`;
    else what = x.length ? 'Both ran the same commands in the same order: the new line changed nothing in this test.' : 'Neither ran a command that can be compared. Read the two answers.';
  }
  const time = a.endedAt !== undefined && b.endedAt !== undefined ? a.endedAt - a.startedAt - (b.endedAt - b.startedAt) : 0;
  const cost = a.cost !== undefined && b.cost !== undefined ? a.cost - b.cost : 0;
  const parts = [Math.abs(time) >= 1000 && `took ${durationLabel(Math.abs(time))} ${time > 0 ? 'longer' : 'less'}`, Math.abs(cost) >= 0.001 && `cost ${costLabel(Math.abs(cost))} ${cost > 0 ? 'more' : 'less'}`].filter(Boolean);
  return parts.length ? `${what} It ${parts.join(' and ')}.` : what;
}

/** For the side-by-side tab, which shows comparisons. */
export function asCompareRun(t: SkillTestView): CompareRun {
  return {
    id: t.id,
    engine: t.engine,
    sessionId: t.sessionId,
    question: t.question,
    kind: 'skill',
    createdAt: t.createdAt,
    sides: t.sides.map((s) => ({ key: s.key === 'with' ? 'a' : 'b', engine: t.engine, model: t.model, name: SIDE_NAMES[s.key], mode: 'agent', status: s.status, startedAt: s.startedAt, endedAt: s.endedAt, text: s.text, error: s.error, cost: s.cost, tokens: s.tokens })),
    ...(t.said ? { diff: { status: 'done', summary: t.said } } : {}),
  };
}
