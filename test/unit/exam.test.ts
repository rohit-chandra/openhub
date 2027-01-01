import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { chanceOfDrop, clearlyWorse, merge, report } from '../benchmark/exam/report';
import type { Run } from '../benchmark/exam/report';
import type { Result } from '../benchmark/exam/run';
import { EXAM_VERSION, TASKS } from '../benchmark/exam/tasks';

const score = (good: number, of: number) => ({ good, of });
const result = (task: string, round: number, good: boolean, extra: Partial<Result> = {}): Result => ({ task, round, good, why: good ? '' : 'missed it', answer: 'x', input: 100, output: 10, ms: 5, ...extra });
const run = (side: Run['side'], results: Result[], extra: Partial<Run> = {}): Run => ({ examVersion: EXAM_VERSION, side, openhub: '1.0.0', commit: side === 'now' ? 'bbbbbbbbbb' : 'aaaaaaaaaa', engine: 'direct', model: 'm', at: '2027-01-01T00:00:00Z', rounds: 3, results, ...extra });
const three = (task: string, good: number) => [1, 2, 3].map((n) => result(task, n, n <= good));

describe('when the exam calls a task worse', () => {
  it('reckons how often chance alone makes such a drop', () => {
    expect(chanceOfDrop(score(3, 3), score(0, 3))).toBeCloseTo(1 / 20);
    expect(chanceOfDrop(score(3, 3), score(1, 3))).toBeCloseTo(0.2);
    expect(chanceOfDrop(score(6, 6), score(2, 6))).toBeCloseTo(28 / 924 + 0, 2);
    expect(chanceOfDrop(score(2, 3), score(2, 3))).toBeGreaterThan(0.5);
  });
  it('says it only for a drop that few runs can show', () => {
    expect(clearlyWorse(score(3, 3), score(0, 3))).toBe(true);
    for (const [b, n] of [[score(3, 3), score(1, 3)], [score(2, 3), score(0, 3)], [score(0, 3), score(3, 3)], [score(0, 3), score(0, 3)], [score(1, 1), score(0, 1)], [score(2, 2), score(0, 2)], [score(3, 3), score(0, 0)], [score(0, 0), score(0, 3)]] as const) expect(clearlyWorse(b, n), JSON.stringify([b, n])).toBe(false);
    expect(clearlyWorse(score(9, 9), score(5, 9))).toBe(true);
    expect(clearlyWorse(score(9, 9), score(6, 9))).toBe(false);
  });
});

describe('the exam\'s report', () => {
  it('shows each task before and now, and leaves out runs in which the server failed', () => {
    const r = report(run('now', [...three('two-tools', 0), ...three('remembers', 2), result('no-tool', 1, true), result('no-tool', 2, false, { error: 'down' })]), run('before', [...three('two-tools', 3), ...three('remembers', 3)]));
    expect(r.worse).toEqual(['two-tools']);
    expect(r.text).toContain('| Uses what one tool said for the next | 3 of 3 | **0 of 3, worse** |');
    expect(r.text).toContain('| Remembers a fact after 12 other messages | 3 of 3 | 2 of 3 |');
    expect(r.text).toContain('| Answers without a tool when none is needed | not run | 1 of 1 |');
    expect(r.text).toContain('Left out because the model\'s server failed: 1.');
    expect(r.text).toContain('Before: v1.0.0 (aaaaaaaa). Now: v1.0.0 (bbbbbbbb).');
  });
  it('claims nothing when nothing is clearly worse, and compares nothing when there is one side', () => {
    expect(report(run('now', three('remembers', 2)), run('before', three('remembers', 3))).text).toContain('not proof that nothing did');
    const alone = report(run('now', three('remembers', 2)));
    expect(alone.worse).toEqual([]);
    expect(alone.text).toContain('| Remembers a fact after 12 other messages | 2 of 3 |');
    expect(alone.text).not.toMatch(/before/i);
  });
  it('a model\'s words cannot break out of the list', () => {
    expect(report(run('now', [result('exact-file', 1, false, { why: 'the file says "</details>\n| a | `b`"' })])).text).toMatch(/- exact-file, round 1: the file says " ?\/details {1,2}a {1,3}b ?"|- exact-file, round 1: the file says "[^<>|`\n]*"/);
  });
  it('puts runs of the same thing together and refuses others', () => {
    const one = run('now', [result('no-tool', 1, true)], { rounds: 1 });
    expect(merge([one, one]).results.map((r) => r.round)).toEqual([1, 2]);
    expect(merge([one, one]).rounds).toBe(2);
    expect(() => merge([one, { ...one, model: 'other' }])).toThrow(/different/);
    expect(() => report(one, { ...one, side: 'before', examVersion: EXAM_VERSION + 1 })).toThrow(/cannot be compared/);
  });
});

it('has tasks with a name of their own, and arguments a model can be told', () => {
  expect(new Set(TASKS.map((t) => t.id)).size).toBe(TASKS.length);
  for (const t of TASKS) for (const tool of t.tools('/tmp')) expect(tool.name).toMatch(/^[a-z_]+$/);
});

describe('the workflow', () => {
  const text = readFileSync('.github/workflows/exam.yml', 'utf8').replace(/\r\n/g, '\n');
  it('may only read, and nothing waits for it', () => {
    expect(text.match(/permissions:\n(?: {2}.*\n)+/g)).toEqual(['permissions:\n  contents: read\n']);
    expect(text).not.toMatch(/secrets\.|pull_request_target|workflow_run|^ {2}push:/m);
    for (const release of ['release.yml', 'release-voice.yml', 'ci.yml']) expect(readFileSync(`.github/workflows/${release}`, 'utf8')).not.toMatch(/exam/i);
  });
  it('starts for the code it is about, and the newer run ends the older one', () => {
    for (const p of ['src/engines/direct/**', 'src/engines/vscodeLm/**', 'src/mcp/**', 'src/ui/lessons.ts', 'test/benchmark/exam/**', 'scripts/exam.mjs']) expect(text).toContain(`- '${p}'`);
    expect(text).toMatch(/concurrency:\n {2}group: exam-.*\n {2}cancel-in-progress: true/);
  });
  it('puts nothing from outside into a command', () => {
    const scripts = text.split('\n').filter((l) => /\$\{\{/.test(l) && !/^\s*(- )?(group|name|key|restore-keys|if|round|node-version|MODEL|COMPARE|path|NODE_VERSION):/.test(l));
    expect(scripts).toEqual([]);
  });
});
