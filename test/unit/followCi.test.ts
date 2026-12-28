import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';

const NOTE = 'The job was not acquired by Runner of type hosted even after multiple attempts';
const mac = (conclusion: string) => ({ id: 3, name: 'End to end (macos-15-intel, 2/2)', conclusion, steps: conclusion === 'cancelled' ? [] : [{}] });
const AGAIN = 'POST actions/runs/7/rerun-failed-jobs';
const RELEASE = 'POST actions/workflows/release.yml/dispatches {"ref":"main","inputs":{"commit":"abc"}}';

/** The real script against a server that answers like GitHub's API, from the start of CI to the release. */
describe('after a CI run that a workflow started', () => {
  let server: http.Server;
  let api: string;
  /** What each look at the run shows, one after the other; the last one stays. A second list: after its jobs were started again. */
  let looks: { status: string; conclusion: string | null; run_attempt: number }[][];
  let jobs: Record<number, object[]>;
  let main: string;
  let listed: number;
  let down: number;
  let refuses: boolean;
  let changed: string[];
  const going = (run_attempt = 1) => ({ status: 'in_progress', conclusion: null, run_attempt });
  const over = (conclusion: string, run_attempt = 1) => ({ status: 'completed', conclusion, run_attempt });
  const follow = () => new Promise<{ code: number; out: string }>((resolve) => execFile(process.execPath, [path.resolve('scripts/follow-ci.mjs')], { env: { ...process.env, GITHUB_API_URL: api, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't', GITHUB_STEP_SUMMARY: '', COMMIT: 'abc', FOLLOW_EVERY_MS: '5' } }, (err, out, bad) => resolve({ code: err ? 1 : 0, out: out + bad })));

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const at = req.url!.replace('/repos/o/r/', '');
        const send = (code: number, answer?: unknown) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(answer ? JSON.stringify(answer) : ''));
        if (at.endsWith('rerun-failed-jobs')) looks.shift();
        if (req.method === 'POST') return changed.push(`POST ${at}${body ? ` ${body}` : ''}`), send(refuses ? 403 : at.includes('dispatches') ? 204 : 201);
        if (down > 0) return down--, send(502);
        const run = { id: 7, html_url: 'https://github.com/o/r/actions/runs/7', head_branch: 'main', head_sha: 'abc' };
        if (at === 'actions/workflows/ci.yml/runs?event=workflow_dispatch&branch=main&head_sha=abc') return send(200, { workflow_runs: listed-- > 0 ? [] : [run] });
        if (at === 'actions/runs/7') return send(200, { ...run, ...(looks[0].length > 1 ? looks[0].shift() : looks[0][0]) });
        const attempt = /attempts\/(\d+)\/jobs/.exec(at)?.[1];
        if (attempt) return send(200, { jobs: jobs[Number(attempt)] });
        if (at === 'check-runs/3/annotations') return send(200, [{ message: NOTE }]);
        if (at === 'git/ref/heads/main') return send(200, { object: { sha: main } });
        if (at === 'git/matching-refs/heads/main') return send(200, [{ ref: 'refs/heads/main', object: { sha: main } }]);
        send(404);
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server?.close());
  beforeEach(() => {
    looks = [[going(), going(), over('success')]];
    jobs = {};
    main = 'abc';
    listed = 2;
    down = 0;
    refuses = false;
    changed = [];
  });

  it('starts the release of that commit once CI is green, and only once', async () => {
    expect(await follow()).toMatchObject({ code: 0, out: expect.stringContaining('CI is green') });
    expect(changed).toEqual([RELEASE]);
  });

  it('runs a job without a machine again, waits for that attempt, then releases (28 December 2026)', async () => {
    // GitHub shows the old result for a moment after the start.
    looks = [[going(), over('failure')], [over('failure'), going(2), over('success', 2)]];
    jobs = { 1: [mac('cancelled')] };
    const { code, out } = await follow();
    expect(out).toContain('macos-15-intel, 2/2');
    expect(changed).toEqual([AGAIN, RELEASE]);
    expect(code).toBe(0);
  });

  it.each([
    ['a test failed', { 1: [mac('failure')] }, [[over('failure')]], []],
    ['a test failed in the second attempt', { 1: [mac('cancelled')], 2: [mac('failure')] }, [[over('failure')], [over('failure', 2)]], [AGAIN]],
    ['GitHub never had a machine', { 4: [mac('cancelled')] }, [[over('failure', 4)]], []],
  ])('releases nothing and is red when %s', async (_when, j, l, did) => {
    [jobs, looks] = [j, l];
    const { code, out } = await follow();
    expect(out).toContain('nothing is released');
    expect(changed).toEqual(did);
    expect(code).toBe(1);
  });

  it('leaves the release to the newer commit when main moved on, green or stopped', async () => {
    main = 'newer';
    for (const end of ['success', 'cancelled']) {
      looks = [[over(end)]];
      expect(await follow()).toMatchObject({ code: 0, out: expect.stringContaining('newer commit') });
    }
    listed = 99;
    expect((await follow()).code).toBe(0);
    expect(changed).toEqual([]);
  });

  it('sits out a few answers GitHub does not give, but not for ever', async () => {
    down = 4;
    expect((await follow()).code).toBe(0);
    expect(changed).toEqual([RELEASE]);
    down = 1000;
    expect(await follow()).toMatchObject({ code: 1, out: expect.stringContaining('502') });
  });

  it('is red when the run is not there, or the release cannot be started', async () => {
    listed = 1000;
    expect(await follow()).toMatchObject({ code: 1, out: expect.stringContaining('by hand') });
    listed = 0;
    refuses = true;
    expect(await follow()).toMatchObject({ code: 1, out: expect.stringContaining('403') });
  });
});

describe('the workflows around it', () => {
  const read = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8').replace(/\r\n/g, '\n');
  it('the price refresh follows the commit it pushed, with the rights that takes', () => {
    const text = read('prices.yml');
    const job = text.slice(text.indexOf('\n  follow:'));
    expect(text).toContain('echo "commit=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"');
    for (const part of ["if: needs.refresh.outputs.commit != ''", 'run: node scripts/follow-ci.mjs', 'COMMIT: ${{ needs.refresh.outputs.commit }}', 'actions: write', 'checks: read', 'contents: read']) expect(job).toContain(part);
  });
  it('a release by commit takes the commit it was asked for, and only a green one', () => {
    const text = read('release.yml');
    expect(text).toContain("ref: ${{ github.event.workflow_run.head_sha || inputs.commit || github.ref }}");
    expect(text).toMatch(/ {6}commit:\n/);
    expect(text).toContain('status=success&head_sha=$sha');
  });
  it('no other workflow pushes to main and leaves CI to itself', () => {
    for (const name of ['catalog.yml', 'skills-scout.yml', 'upstream-changelogs.yml', 'claude.yml']) expect(read(name)).not.toMatch(/git push\b.*\bmain\b/);
  });
});
