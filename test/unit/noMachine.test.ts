import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { MAX_ATTEMPTS } from '../../scripts/no-machine.mjs';

/** GitHub's words on a job of 25 December 2026 that waited 20 minutes for an Intel Mac. */
const NOTE = 'The job was not acquired by Runner of type hosted even after multiple attempts';
const passed = { id: 1, name: 'Unit tests', conclusion: 'success', steps: [{}] };
const broken = { id: 2, name: 'Webview UI tests', conclusion: 'failure', steps: [{}] };
const without = { id: 3, name: 'End to end (macos-15-intel, 1/3)', conclusion: 'cancelled', steps: [] };
const AGAIN = 'POST actions/runs/7/rerun-failed-jobs';

/** The real script against a server that answers like GitHub's API. */
describe('a CI job that got no machine', () => {
  let server: http.Server;
  let api: string;
  let run: Record<string, unknown>;
  let jobs: object[];
  let notes: { message: string }[];
  let refs: object[];
  let status: number;
  let changed: string[];
  const look = (attempt = 1) => new Promise<string>((resolve, reject) => execFile(process.execPath, [path.resolve('scripts/no-machine.mjs')], { env: { ...process.env, GITHUB_API_URL: api, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 't', GITHUB_STEP_SUMMARY: '', RUN_ID: '7', RUN_ATTEMPT: String(attempt) } }, (err, out) => (err ? reject(err) : resolve(out))));

  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const at = req.url!.replace('/repos/o/r/', '');
      if (req.method !== 'GET') changed.push(`${req.method} ${at}`);
      const answer = /attempts\/\d+\/jobs/.test(at) ? { jobs } : at === 'check-runs/3/annotations' ? notes : at === 'actions/runs/7' ? run : at === 'git/matching-refs/heads/claude/x' ? refs : undefined;
      res.writeHead(status || (req.method === 'POST' ? 201 : answer ? 200 : 404), { 'content-type': 'application/json' });
      res.end(answer ? JSON.stringify(answer) : '');
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => server?.close());
  beforeEach(() => {
    run = { conclusion: 'failure', head_branch: 'claude/x', head_sha: 'abc' };
    jobs = [passed, without];
    notes = [{ message: NOTE }];
    // GitHub also answers with branches that only start with the same name.
    refs = [{ ref: 'refs/heads/claude/x2', object: { sha: 'other' } }, { ref: 'refs/heads/claude/x', object: { sha: 'abc' } }];
    status = 0;
    changed = [];
  });

  it('runs again, once per attempt, and the summary names it', async () => {
    expect(await look()).toContain('- End to end (macos-15-intel, 1/3)');
    expect(changed).toEqual([AGAIN]);
    changed = [];
    await look(MAX_ATTEMPTS - 1);
    expect(changed).toEqual([AGAIN]);
  });

  it.each([
    ['a test failed too', () => (jobs = [broken, without]), 'Webview UI tests'],
    ['only a test failed', () => (jobs = [passed, broken]), 'No job went without a machine'],
    ['a newer push or a person cancelled the waiting job', () => (notes = [{ message: 'Canceling since a higher priority waiting request for ci-refs/heads/main exists' }]), 'No job went without a machine'],
    ['the branch has a newer commit', () => (refs = [{ ref: 'refs/heads/claude/x', object: { sha: 'newer' } }]), 'moved on'],
    ['the branch is gone', () => (refs = [{ ref: 'refs/heads/claude/x2', object: { sha: 'abc' } }]), 'moved on'],
    ['the run passed all the same', () => (run.conclusion = 'success'), 'passed'],
  ])('is left alone when %s', async (_when, set, why) => {
    set();
    expect(await look()).toContain(why);
    expect(changed).toEqual([]);
  });

  it('is left alone after the last attempt, and the summary says what to do', async () => {
    expect(await look(MAX_ATTEMPTS)).toContain('by hand');
    expect(changed).toEqual([]);
  });

  it('fails loudly when GitHub refuses', async () => {
    status = 403;
    await expect(look()).rejects.toThrow(/403/);
  });
});

describe('ci-no-machine.yml', () => {
  const text = readFileSync('.github/workflows/ci-no-machine.yml', 'utf8').replace(/\r\n/g, '\n');
  it("follows CI, runs main's script, and leaves forks alone", () => {
    expect(text).toContain('workflows: [CI]\n');
    expect(text).toContain('ref: main\n');
    expect(text).toContain('github.event.workflow_run.head_repository.full_name == github.repository');
  });
});
