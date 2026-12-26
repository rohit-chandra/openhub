import type { Arm, Result } from './memory';
import { mean, overTasks } from './score';

export interface Run {
  tasksVersion: number;
  openhub: string;
  commit: string;
  model: string;
  /** What the server says about it: its size and how it was packed. */
  modelInfo?: string;
  at: string;
  rounds: number;
  /** The share of a round it holds, when several computers did one. */
  shard?: string;
  results: Result[];
}

export interface Summary {
  followed: Record<Arm, { good: number; of: number }>;
  /** On minus off, in points of 100, over the tasks. */
  gain: { mean: number; low: number; high: number };
  /** The share of later chats in which the user has to say it again: off, on, and how much it fell. */
  repeats: { off: number; on: number; fell: number };
  steps: { learned: number; sent: number; followed: number; of: number };
  oneOff: { ignored: number; of: number };
  unrelated: { off: number; on: number; of: { off: number; on: number }; extraInput: number; extraShare: number };
  learnTokens: number;
  failed: number;
}

export function summarize(all: readonly Result[]): Summary {
  const list = all.filter((r) => !r.error);
  const of = (part: Result['part'], arm: Arm) => list.filter((r) => r.part === part && r.arm === arm);
  const good = (l: readonly Result[]) => l.filter((r) => r.good).length;
  const share = (l: readonly Result[]) => good(l) / l.length;
  const rule = { off: of('rule', 'off'), on: of('rule', 'on'), told: of('rule', 'told') };
  const ids = [...new Set(rule.off.map((r) => r.id))].filter((id) => rule.on.some((r) => r.id === id));
  const gain = overTasks(ids.map((id) => 100 * (share(rule.on.filter((r) => r.id === id)) - share(rule.off.filter((r) => r.id === id)))));
  const off = 1 - share(rule.off);
  const on = 1 - share(rule.on);
  const learned = rule.on.filter((r) => r.learnedRight);
  const sent = learned.filter((r) => r.sent);
  const other = { off: of('unrelated', 'off'), on: of('unrelated', 'on') };
  const input = { off: mean(other.off.map((r) => r.input)), on: mean(other.on.map((r) => r.input)) };
  const one = of('one-off', 'on');
  return {
    followed: Object.fromEntries((['off', 'on', 'told'] as const).map((a) => [a, { good: good(rule[a]), of: rule[a].length }])) as Summary['followed'],
    gain,
    repeats: { off: 100 * off, on: 100 * on, fell: off ? (100 * (off - on)) / off : NaN },
    steps: { learned: learned.length, sent: sent.length, followed: good(sent), of: rule.on.length },
    oneOff: { ignored: good(one), of: one.length },
    unrelated: { off: good(other.off), on: good(other.on), of: { off: other.off.length, on: other.on.length }, extraInput: input.on - input.off, extraShare: (100 * (input.on - input.off)) / input.off },
    learnTokens: mean(rule.on.map((r) => r.learnTokens ?? 0)),
    failed: all.length - list.length,
  };
}

const n = (x: number, digits = 0): string => (Number.isFinite(x) ? x.toFixed(digits).replace('-', '−') : 'not measured');
const part = (x: { good: number; of: number }): string => (x.of ? `${x.good} of ${x.of} (${n((100 * x.good) / x.of)}%)` : 'not measured');

/** The run in words and tables, with every number it was made from in the JSON beside it. */
export function report(run: Run): string {
  const s = summarize(run.results);
  const rows = [...new Set(run.results.filter((r) => r.part === 'rule').map((r) => r.id))].map((id) => {
    const cell = (arm: Arm) => {
      const l = run.results.filter((r) => r.part === 'rule' && r.id === id && r.arm === arm && !r.error);
      return l.length ? `${l.filter((r) => r.good).length}/${l.length}` : '–';
    };
    const on = run.results.filter((r) => r.part === 'rule' && r.id === id && r.arm === 'on' && !r.error);
    return `| ${id} | ${cell('off')} | ${cell('on')} | ${cell('told')} | ${on.filter((r) => r.learnedRight).length}/${on.length} | ${on.filter((r) => r.sent).length}/${on.length} |`;
  });
  return [
    `# Memory benchmark: ${run.model}`,
    '',
    `OpenHub ${run.openhub} (${run.commit.replace(/^(.{7})\S*/, '$1')}), ${run.at.slice(0, 10)}, Direct BYOK engine, ${run.rounds} ${run.rounds === 1 ? 'round' : 'rounds'}, tasks version ${run.tasksVersion}.${run.modelInfo ? ` Model: ${run.modelInfo}.` : ''}`,
    '',
    '| | Memory off | Memory on | Rule typed again |',
    '|---|---|---|---|',
    `| Later chats that kept the rule | ${part(s.followed.off)} | ${part(s.followed.on)} | ${part(s.followed.told)} |`,
    '',
    `- **Difference on − off:** ${n(s.gain.mean)} points (95% range over tasks: ${n(s.gain.low)} to ${n(s.gain.high)}).`,
    `- **Having to say it again:** ${n(s.repeats.off)}% of later chats without memory, ${n(s.repeats.on)}% with it${Number.isFinite(s.repeats.fell) ? `: ${s.repeats.fell >= 0 ? `${n(s.repeats.fell)}% less` : `${n(-s.repeats.fell)}% more`}` : ''}. Goal: half.`,
    `- **Where it is lost:** of ${s.steps.of} corrections, ${s.steps.learned} were learned as the right rule, ${s.steps.sent} of those went along with the later message, and ${s.steps.followed} of those were followed.`,
    `- **One-off corrections left alone:** ${s.oneOff.ignored} of ${s.oneOff.of}.`,
    `- **Unrelated tasks solved:** ${s.unrelated.off} of ${s.unrelated.of.off} without memory, ${s.unrelated.on} of ${s.unrelated.of.on} with it.`,
    `- **Tokens:** ${n(s.unrelated.extraInput)} more input tokens in an unrelated chat (${n(s.unrelated.extraShare)}% of these very short requests), and ${n(s.learnTokens)} for each correction that is looked at.`,
    ...(s.failed ? [`- **Left out:** ${s.failed} runs in which the model's server failed.`] : []),
    '',
    '| Task | Off | On | Typed again | Learned | Sent |',
    '|---|---|---|---|---|---|',
    ...rows,
    '',
  ].join('\n');
}
