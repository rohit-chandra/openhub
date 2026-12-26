import { describe, expect, it } from 'vitest';
import { report, summarize } from '../benchmark/report';
import type { Result } from '../benchmark/memory';
import { SAMPLES, SOLVED } from '../benchmark/samples';
import { code, js, overTasks, works } from '../benchmark/score';
import { ONE_OFF, OTHERS, RULES, UNRELATED } from '../benchmark/tasks';

describe('the memory benchmark judges by code', () => {
  it.each(RULES.map((t) => [t.id, t] as const))('%s: good answers pass and bad ones fail', (id, t) => {
    const [good, bad] = SAMPLES[id];
    for (const a of good) expect(t.kept(a), a).toBe(true);
    for (const a of bad) expect(t.kept(a), a).toBe(false);
    expect(t.about.test(t.rule), 'the rule is recognised as learned').toBe(true);
    expect(t.kept(''), 'no answer').toBe(false);
  });

  it.each(UNRELATED.map((t) => [t.id, t] as const))('%s: runs the answer', (id, t) => {
    const [good, bad] = SOLVED[id];
    expect(works(good, t.call, t.cases)).toBe(true);
    expect(works(`Here it is:\n\`\`\`js\n${good}\n\`\`\`\nDone.`, t.call, t.cases)).toBe(true);
    expect(works(bad, t.call, t.cases)).toBe(false);
  }, 60_000);

  it('gives an answer no way to touch files or start programs', () => {
    const cases = [[[], 'x']] as [unknown[], unknown][];
    expect(works("function f() { return 'x'; }", 'f', cases)).toBe(true);
    expect(works("function f() { require('fs').readFileSync('package.json'); return 'x'; }", 'f', cases)).toBe(false);
    expect(works("function f() { require('child_process').execSync('echo'); return 'x'; }", 'f', cases)).toBe(false);
  });

  it('does not give the rule away in the later request, and keeps the other memories out of the tasks', () => {
    for (const t of RULES) expect(t.about.test(t.later), t.id).toBe(false);
    for (const o of OTHERS) for (const t of RULES) expect(t.kept(o.text) || t.about.test(o.text), `${o.text} / ${t.id}`).toBe(false);
    const ids = [...RULES, ...ONE_OFF, ...UNRELATED].map((t) => t.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('reads code with and without a block, and leaves comments out but not strings', () => {
    expect(code('Sure:\n```js\na\n```\nand\n```js\nb')).toBe('a\nb');
    expect(js("const u = 'http://x'; // throw\n/* throw */ go();")).toBe("const u = 'http://x';  \n  go();");
  });
});

describe('the numbers of the memory benchmark', () => {
  const run = (part: Result['part'], id: string, arm: Result['arm'], good: boolean, more: Partial<Result> = {}): Result => ({ part, id, arm, round: 1, good, answer: '', input: 100, output: 10, ms: 1, ...more });
  const results = [
    run('rule', 'a', 'off', false), run('rule', 'a', 'on', true, { learnedRight: true, sent: true, learnTokens: 500 }), run('rule', 'a', 'told', true),
    run('rule', 'b', 'off', true), run('rule', 'b', 'on', true, { learnedRight: true, sent: false, learnTokens: 300 }), run('rule', 'b', 'told', true),
    run('rule', 'c', 'off', false), run('rule', 'c', 'on', false, { learnedRight: false, sent: false, learnTokens: 400 }), run('rule', 'c', 'told', true),
    run('rule', 'd', 'off', false, { error: 'gone' }), run('rule', 'd', 'on', true, { learnedRight: true, sent: true, learnTokens: 400 }),
    run('one-off', 'e', 'on', true), run('one-off', 'f', 'on', false),
    run('unrelated', 'g', 'off', true), run('unrelated', 'g', 'on', true, { input: 150 }),
  ];
  it('counts each step, and a run whose server failed for nothing', () => {
    expect(summarize(results)).toMatchObject({
      followed: { off: { good: 1, of: 3 }, on: { good: 3, of: 4 }, told: { good: 3, of: 3 } },
      steps: { learned: 3, sent: 2, followed: 2, of: 4 },
      oneOff: { ignored: 1, of: 2 },
      unrelated: { off: 1, on: 1, extraInput: 50, extraShare: 50 },
      learnTokens: 400,
      failed: 1,
    });
    expect(summarize(results).gain.mean).toBeCloseTo(100 / 3);
  });
  it('says what it did not measure instead of a number', () => {
    const text = report({ tasksVersion: 1, openhub: '1.0.0', commit: 'abcdef0', model: 'm', at: '2026-12-26T00:00:00Z', rounds: 1, results: results.filter((r) => r.part === 'rule') });
    expect(text).toContain('| Later chats that kept the rule | 1 of 3 (33%) | 3 of 4 (75%) | 3 of 3 (100%) |');
    expect(text).toContain('Left out:** 1 runs');
    expect(text).not.toMatch(/NaN|Infinity/);
  });
  it('draws whole tasks for the range, the same each time', () => {
    const a = overTasks([100, 0, 100, 0, 100, 0]);
    expect(a).toEqual(overTasks([100, 0, 100, 0, 100, 0]));
    expect(a.mean).toBe(50);
    expect(a.low).toBeLessThan(25);
    expect(a.high).toBeGreaterThan(75);
    expect(overTasks([40, 40, 40])).toEqual({ mean: 40, low: 40, high: 40 });
  });
});
