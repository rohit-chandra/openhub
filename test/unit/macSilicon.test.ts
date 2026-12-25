import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { MAX_ATTEMPTS, decide } from '../../scripts/mac-silicon-result.mjs';

const steps = [{ name: 'Unit tests', conclusion: 'failure' }];
const passed = (name: string) => ({ name, conclusion: 'success', steps: [{}] });
const broken = (name: string) => ({ name, conclusion: 'failure', steps, html_url: `https://github.com/o/r/job/${name}` });
/** As GitHub reports a job that waited 15 minutes for a machine. */
const without = (name: string) => ({ id: 99, name, conclusion: 'cancelled', steps: [], noMachine: true });
const stopped = (name: string) => ({ name, conclusion: 'cancelled', steps: [{}] });

describe('after a night on Apple silicon', () => {
  it.each([
    ['all passed', [passed('app'), passed('e2e')], [], 1, 'close', []],
    ['no machine for one', [passed('app'), without('e2e')], [], 1, 'again', ['e2e']],
    ['a first failure', [broken('app'), passed('e2e')], [], 1, 'again', ['app']],
    ['a failure after having had no machine', [broken('app'), passed('e2e')], [without('app'), passed('e2e')], 2, 'again', ['app']],
    ['the same job twice', [broken('app'), without('e2e')], [broken('app'), without('e2e')], 2, 'issue', ['app']],
    ['another job than before', [passed('app'), broken('e2e')], [broken('app'), without('e2e')], 2, 'again', ['e2e']],
    ['a failure in the last attempt', [broken('app')], [without('app')], MAX_ATTEMPTS, 'issue', ['app']],
    ['never a machine', [without('app')], [without('app')], MAX_ATTEMPTS, 'nothing', ['app']],
    ['stopped by a person', [stopped('app')], [], 1, 'nothing', []],
  ] as const)('%s', (_what, jobs, before, attempt, does, names) => {
    expect(decide(jobs, before, attempt)).toMatchObject({ do: does, jobs: names });
  });
});

/** The real script against a server that answers like GitHub's API. */
describe('what it does on GitHub', () => {
  let server: http.Server;
  let api: string;
  let attempts: Record<number, object[]>;
  let issues: { number: number }[];
  let refuse: boolean;
  let changed: { what: string; body?: Record<string, unknown> }[];
  const run = (attempt: number) => new Promise<string>((resolve, reject) => execFile(process.execPath, [path.resolve('scripts/mac-silicon-result.mjs')], { env: { ...process.env, GITHUB_API_URL: api, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't', GITHUB_STEP_SUMMARY: '', RUN_ID: '7', RUN_ATTEMPT: String(attempt) } }, (err, out) => (err ? reject(err) : resolve(out))));

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      let body = '';
      req.on('data', (d) => (body += d));
      req.on('end', () => {
        const at = req.url!.replace('/repos/o/r/', '');
        if (req.method !== 'GET') changed.push({ what: `${req.method} ${at}`, ...(body ? { body: JSON.parse(body) as Record<string, unknown> } : {}) });
        const n = /attempts\/(\d+)\/jobs/.exec(at)?.[1];
        const answer = n ? { jobs: attempts[Number(n)] } : at === 'check-runs/99/annotations' ? [{ message: 'The job was not acquired by Runner of type hosted even after multiple attempts' }] : at.startsWith('issues?') ? issues : at === 'actions/runs/7' ? { html_url: 'https://github.com/o/r/actions/runs/7' } : undefined;
        res.writeHead(refuse ? 403 : req.method === 'GET' ? 200 : 201, { 'content-type': 'application/json' });
        res.end(answer ? JSON.stringify(answer) : '');
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server?.close());
  beforeEach(() => {
    attempts = {};
    issues = [];
    refuse = false;
    changed = [];
  });

  it('runs again only the jobs that did not pass, and opens no issue for that', async () => {
    attempts = { 1: [passed('app'), without('e2e')] };
    expect(await run(1)).toContain('- e2e');
    expect(changed).toEqual([{ what: 'POST actions/runs/7/rerun-failed-jobs' }]);
  });

  it('opens an issue that names the job and the step, and adds to it the next time', async () => {
    attempts = { 1: [broken('app')], 2: [broken('app')] };
    await run(2);
    expect(changed).toHaveLength(1);
    expect(changed[0]).toMatchObject({ what: 'POST issues', body: { title: 'Tests fail on Apple silicon', labels: ['apple-silicon'] } });
    expect(changed[0].body!.body).toContain('[app](https://github.com/o/r/job/app): Unit tests');
    expect(changed[0].body!.body).toContain('https://github.com/o/r/actions/runs/7');
    changed = [];
    issues = [{ number: 12 }];
    await run(2);
    expect(changed.map((c) => c.what)).toEqual(['POST issues/12/comments']);
  });

  it('closes the issue after a good night, and does nothing when there is none', async () => {
    attempts = { 1: [passed('app'), passed('e2e')] };
    await run(1);
    expect(changed).toEqual([]);
    issues = [{ number: 12 }];
    await run(1);
    expect(changed.map((c) => c.what)).toEqual(['POST issues/12/comments', 'PATCH issues/12']);
    expect(changed[1].body).toMatchObject({ state: 'closed' });
  });

  it('fails loudly when GitHub refuses', async () => {
    refuse = true;
    await expect(run(1)).rejects.toThrow(/403/);
  });
});

describe('the workflows', () => {
  const read = (name: string) => readFileSync(`.github/workflows/${name}`, 'utf8').replace(/\r\n/g, '\n');
  const nightly = read('mac-silicon.yml');
  it('run on Apple silicon and say so when GitHub changes the label', () => {
    expect([...nightly.matchAll(/runs-on: (.+)/g)].map((m) => m[1])).toEqual(['macos-latest', 'macos-latest']);
    expect(nightly.match(/uname -m\)" = arm64/g)).toHaveLength(2);
  });
  it('have every part of the end-to-end tests', () => {
    const parts = /part: \[(.*)\]/.exec(nightly)![1].split(', ');
    expect(parts).toEqual(parts.map((_, i) => `${i + 1}/${parts.length}`));
  });
  it('are not something a release waits for', () => {
    expect(read('mac-silicon-result.yml')).toContain(`workflows: [${/^name: (.+)$/m.exec(nightly)![1]}]`);
    for (const release of ['release.yml', 'release-voice.yml']) expect(read(release)).toContain('workflows: [CI]\n');
  });
});
