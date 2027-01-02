import type { Result } from './run';
import { TASKS } from './tasks';

export interface Run {
  examVersion: number;
  /** `before`: the version it is compared with. */
  side: 'before' | 'now';
  openhub: string;
  commit: string;
  engine: string;
  model: string;
  modelInfo?: string;
  at: string;
  rounds: number;
  results: Result[];
}
export interface Score {
  good: number;
  /** Runs that count: without those in which the model's server failed. */
  of: number;
}

const choose = (n: number, k: number): number => {
  let out = 1;
  for (let i = 1; i <= k; i++) out = (out * (n - k + i)) / i;
  return out;
};

/**
 * How likely so large a drop is when nothing changed and only chance decided which runs went well
 * (Fisher's exact test, one-sided). 3 of 3 and then 0 of 3: 0.05; 3 of 3 and then 1 of 3: 0.2.
 */
export function chanceOfDrop(before: Score, now: Score): number {
  const good = before.good + now.good;
  const all = before.of + now.of;
  let p = 0;
  for (let k = Math.max(0, good - before.of); k <= now.good; k++) p += (choose(now.of, k) * choose(before.of, good - k)) / choose(all, good);
  return p;
}

/**
 * Worse, as far as so few runs can tell: a drop that chance alone makes in at most 1 of 20 cases. With
 * three runs that is only 3 of 3 before and 0 of 3 now; with fewer it is never said.
 */
export const clearlyWorse = (before: Score, now: Score): boolean => before.of > 0 && now.of > 0 && now.good / now.of < before.good / before.of && chanceOfDrop(before, now) <= 0.05 + 1e-9;

export const scoreOf = (run: Run, task: string): Score => {
  const mine = run.results.filter((r) => r.task === task && !r.error);
  return { good: mine.filter((r) => r.good).length, of: mine.length };
};
const shown = (s: Score): string => (s.of ? `${s.good} of ${s.of}` : 'not run');

/** Several runs of one side as one: each counts its rounds from 1. */
export function merge(runs: Run[]): Run {
  const key = (r: Run) => [r.examVersion, r.engine, r.model, r.modelInfo, r.commit].join(' ');
  if (new Set(runs.map(key)).size !== 1) throw new Error('These runs are of different models, tasks or versions of OpenHub.');
  let before = 0;
  const results = runs.flatMap((r) => {
    const from = before;
    before += r.rounds;
    return r.results.map((x) => ({ ...x, round: x.round + from }));
  });
  return { ...runs[0], rounds: before, results };
}

export interface Report {
  text: string;
  worse: string[];
}

export function report(now: Run, before?: Run): Report {
  if (before && [before, now].some((r) => r.examVersion !== now.examVersion || r.model !== now.model || r.engine !== now.engine)) throw new Error('These runs are of different models, engines or tasks and cannot be compared.');
  const tasks = TASKS.filter((t) => [now, before].some((r) => r?.results.some((x) => x.task === t.id)));
  const worse = before ? tasks.filter((t) => clearlyWorse(scoreOf(before, t.id), scoreOf(now, t.id))).map((t) => t.id) : [];
  const all = (r: Run): Score => tasks.map((t) => scoreOf(r, t.id)).reduce((a, b) => ({ good: a.good + b.good, of: a.of + b.of }), { good: 0, of: 0 });
  const read = (r: Run) => r.results.reduce((n, x) => n + x.input, 0).toLocaleString('en-US');
  const failed = [now, before].flatMap((r) => r?.results.filter((x) => x.error) ?? []).length;
  const name = (r: Run) => `v${r.openhub} (${r.commit.slice(0, 8)}${/with changes/.test(r.commit) ? ' with changes' : ''})`;
  const rows = tasks.map((t) => {
    const n = scoreOf(now, t.id);
    return before ? `| ${t.title} | ${shown(scoreOf(before, t.id))} | ${worse.includes(t.id) ? `**${shown(n)}, worse**` : shown(n)} |` : `| ${t.title} | ${shown(n)} |`;
  });
  const misses = now.results.filter((r) => !r.good && !r.error);
  const text = [
    `# The agent's exam: ${now.model}${now.modelInfo ? ` (${now.modelInfo})` : ''}`,
    '',
    `Engine: ${now.engine}. ${before ? `Before: ${name(before)}. Now: ${name(now)}.` : `OpenHub ${name(now)}.`} Tasks version ${now.examVersion}, ${now.at.slice(0, 10)}.`,
    '',
    before ? '| Task | Before | Now |' : '| Task | Good |',
    before ? '|---|---|---|' : '|---|---|',
    ...rows,
    before ? `| All | ${shown(all(before))} | ${shown(all(now))} |` : `| All | ${shown(all(now))} |`,
    '',
    ...(before ? [worse.length ? `**Clearly worse: ${worse.join(', ')}.** Chance alone makes such a drop in at most 1 of 20 cases, for each task by itself. Run these tasks again before you believe it.` : 'No task got clearly worse. That is not proof that nothing did: with so few runs only a large drop can be told from chance.', ''] : []),
    `Tokens the model read: ${before ? `${read(before)} before, ${read(now)} now` : read(now)}.${failed ? ` Left out because the model's server failed: ${failed}.` : ''}`,
    ...(misses.length ? ['', '<details><summary>What went wrong now</summary>', '', ...misses.map((r) => `- ${r.task}, round ${r.round}: ${r.why.replace(/[\r\n|<>`]+/g, ' ')}`), '', '</details>'] : []),
    '',
  ].join('\n');
  return { text, worse };
}
