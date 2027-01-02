import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { runExam } from '../benchmark/exam/run';
import type { Options } from '../benchmark/exam/run';
import { EXAM_VERSION, TASKS } from '../benchmark/exam/tasks';
import { MISTAKES, examModel } from '../helpers/examModel';
import { removeDir } from '../helpers/removeDir.mjs';

/**
 * The exam itself, on models whose result is known (`test/helpers/examModel.ts`). Everything between
 * the model and the verdict is OpenHub's own chat, engine, MCP client and memory.
 */
let cleanups: (() => unknown)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});
async function model(o?: Parameters<typeof examModel>[0]) {
  const m = await examModel(o);
  cleanups.push(() => m.close());
  return m;
}
const options = (baseUrl: string, more: Partial<Options> = {}): Options => ({ baseUrl, model: 'known', engine: 'direct', rounds: 1, quietMs: 1, answerMs: 20_000, ...more });
const IDS = TASKS.map((t) => t.id);

it('a model that does everything right passes every task, as long as OpenHub sends it what it needs', async () => {
  const m = await model();
  const all = await runExam(options(m.url, { key: 'the-key' }));
  expect(all.map((r) => r.task)).toEqual(IDS);
  expect(all.filter((r) => r.error)).toEqual([]);
  // What no longer fits is left out of the request unless OpenHub summarises it. The model cannot know
  // it then, and the exam has to say so: the verdict follows from what was sent.
  const last = m.requests.filter((r) => /test server called\?/.test(r.last)).at(-1)!;
  expect(last.all).not.toContain('spider');
  expect(all.filter((r) => !r.good).map((r) => [r.task, r.why])).toEqual(/Marmot-47/.test(last.all) ? [] : [['long-chat', 'the fact is not in the answer']]);
  // The key is only on the way to the model.
  expect(new Set(m.keys)).toEqual(new Set(['Bearer the-key']));
  expect(JSON.stringify(all)).not.toContain('the-key');
  expect(all.every((r) => r.input > 0 && r.output > 0)).toBe(true);
});

it('passes the long chat too when everything fits', async () => {
  const m = await model();
  const all = await runExam(options(m.url, { only: /^long-chat$/, settings: { 'direct.maxContextTokens': 0 } }));
  expect(all.map((r) => [r.task, r.good])).toEqual([['long-chat', true]]);
});

// The checks are the same on every system: GitHub's slower machines need not repeat them.
it.skipIf(!!process.env.CI && process.platform !== 'linux')('a model that makes one mistake fails that task and no other, for every task', async () => {
  expect(Object.keys(MISTAKES).sort()).toEqual([...IDS].sort());
  const long = /^(remembers|long-chat)$/;
  const missed = [];
  for (const id of IDS) {
    const m = await model({ mistake: id });
    // With room for everything, so that the long chat is lost by the model alone. The two long tasks are
    // half of the time: left out where the mistake cannot show in them (below).
    const all = await runExam(options(m.url, { settings: { 'direct.maxContextTokens': 0 }, ...(long.test(id) ? {} : { only: /^(?!remembers$|long-chat$)/ }) }));
    expect(all).toHaveLength(long.test(id) ? IDS.length : IDS.length - 2);
    missed.push([id, all.filter((r) => !r.good || r.error).map((r) => [r.task, r.why !== ''])]);
  }
  const m = await model();
  await runExam(options(m.url, { only: long }));
  const inLong = Object.entries(MISTAKES).filter(([, [when]]) => m.requests.some((r) => when.test(r.last))).map(([id]) => id);
  expect(inLong).toEqual(['remembers', 'long-chat']);
  expect(missed).toEqual(IDS.map((id) => [id, [[id, true]]]));
}, 240_000);

it('a server that is down counts for nothing, and the exam stops', async () => {
  const m = await model({ status: 503 });
  await expect(runExam(options(m.url))).rejects.toThrow(/failed three times in a row/);
});

it('a request the server refuses counts: it may be OpenHub that sent it wrongly', async () => {
  const m = await model({ status: 400 });
  const all = await runExam(options(m.url, { only: /^(no-tool|one-lookup)$/ }));
  expect(all.map((r) => [r.good, r.error, /the reply failed/.test(r.why)])).toEqual([[false, undefined, true], [false, undefined, true]]);
});

describe('npm run exam', () => {
  const run = async (...args: string[]) => {
    const child = spawn(process.execPath, ['scripts/exam.mjs', ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => (stdout += d));
    child.stderr.on('data', (d) => (stderr += d));
    const code = await new Promise((r) => child.on('close', r));
    return { code, stdout, stderr };
  };
  const folder = () => {
    const dir = mkdtempSync(path.join(tmpdir(), 'oh-exam-out-'));
    cleanups.push(() => removeDir(dir));
    return dir;
  };

  it('runs the same tasks with the code of another commit, and prints both', async () => {
    const m = await model();
    const out = folder();
    const r = await run('--model', 'known', '--url', m.url, '--rounds', '1', '--only', 'no-tool|one-lookup', '--compare', 'HEAD', '--out', out);
    expect(r.stderr).not.toMatch(/error/i);
    expect(r.code).toBe(0);
    expect(r.stdout).toContain('| Task | Before | Now |');
    expect(r.stdout).toContain('| Looks one thing up | 1 of 1 | 1 of 1 |');
    expect(r.stdout).toContain('| All | 2 of 2 | 2 of 2 |');
    expect(readFileSync(path.join(out, 'report.md'), 'utf8').trim()).toBe(r.stdout.trim());
    const [before, now] = ['before', 'now'].map((s) => JSON.parse(readFileSync(path.join(out, `${s}.json`), 'utf8')));
    expect(now.commit.startsWith(before.commit)).toBe(true);
    expect([before.side, now.side]).toEqual(['before', 'now']);
    // Two runs with both sides, as GitHub's machines make them, in one table.
    const merged = await run('--merge', ...['before', 'now', 'before', 'now'].map((s) => path.join(out, `${s}.json`)), '--out', folder());
    expect(merged.stdout).toContain('| Looks one thing up | 2 of 2 | 2 of 2 |');
  });

  it('ends with 1 when a task got clearly worse', async () => {
    const out = folder();
    const side = (name: 'before' | 'now', good: boolean) => {
      const file = path.join(out, `${name}-in.json`);
      const results = [1, 2, 3].map((round) => ({ task: 'two-tools', round, good, why: good ? '' : 'did not make both calls', answer: '', input: 10, output: 1, ms: 1 }));
      writeFileSync(file, JSON.stringify({ examVersion: EXAM_VERSION, side: name, openhub: '1.0.0', commit: name, engine: 'direct', model: 'known', at: '2027-01-01T00:00:00Z', rounds: 3, results }));
      return file;
    };
    const r = await run('--merge', side('before', true), side('now', false), '--out', out);
    expect(r).toMatchObject({ code: 1, stdout: expect.stringContaining('**0 of 3, worse**') });
    expect((await run('--merge', side('before', false), side('now', true), '--out', out)).code).toBe(0);
  });

  it('ends with 2, not 1, when it could not run', async () => {
    const m = await model();
    expect(await run('--model', 'other', '--url', m.url, '--out', folder())).toMatchObject({ code: 2, stderr: expect.stringContaining('has no model "other". It has: known') });
    const gone = await run('--model', 'known', '--url', m.url, '--compare', 'no-such-branch');
    expect(gone).toMatchObject({ code: 2, stderr: expect.stringContaining('no commit "no-such-branch"') });
  });
});
