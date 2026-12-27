import { execFile, execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { longestFirst, split, partOf, readTimings, timesInLog } from '../../scripts/e2e-parts.mjs';

const ci = readFileSync('.github/workflows/ci.yml', 'utf8').replace(/\r\n/g, '\n');
const e2eFiles = readdirSync('test/e2e').filter((f) => f.endsWith('.test.ts'));
/** The text of one job of ci.yml. */
const job = (id: string) => ci.split(/\n(?= {2}[\w-]+:\n)/).find((s) => s.trimStart().startsWith(`${id}:\n`)) ?? '';
/** The parts of a job's matrix, per system. */
const partsIn = (id: string) => {
  const parts: Record<string, string[]> = {};
  for (const m of job(id).matchAll(/- \{ (?:os: ([\w-]+), )?part: (\d+\/\d+)/g)) (parts[m[1] ?? 'ubuntu-latest'] ??= []).push(m[2]);
  return parts;
};
const allOf = (parts: string[]) => Array.from({ length: Number(parts[0].split('/')[1]) }, (_, i) => `${i + 1}/${parts[0].split('/')[1]}`);

describe('the end-to-end tests in parts', () => {
  it('runs every file exactly once on each system, with the parts ci.yml has', () => {
    const parts = partsIn('e2e');
    expect(Object.keys(parts).sort()).toEqual(['macos-15-intel', 'ubuntu-latest', 'windows-latest']);
    for (const [runner, list] of Object.entries(parts)) {
      expect(list, runner).toEqual(allOf(list));
      const system = runner.startsWith('windows') ? 'win32' : runner.startsWith('macos') ? 'darwin' : 'linux';
      const run = list.flatMap((p) => partOf(e2eFiles, ...p.split('/').map(Number), system));
      expect(run.sort(), runner).toEqual([...e2eFiles].sort());
    }
    expect(job('e2e')).toContain('--shard=${{ matrix.part }}');
  });

  it('gives each part about the same work', () => {
    for (const [system, count] of [['linux', 2], ['darwin', 2], ['win32', 3]] as const) {
      const took = split(e2eFiles, count, readTimings()[system]).map((p: { seconds: number }) => p.seconds);
      expect(Math.max(...took) - Math.min(...took), system).toBeLessThan(60);
    }
  });

  it('comes to the same parts whatever the order and the folder, and takes new files in', () => {
    const times = { 'a.test.ts': 9, 'b.test.ts': 5, 'c.test.ts': 5, 'd.test.ts': 1 };
    const names = ['a.test.ts', 'b.test.ts', 'c.test.ts', 'd.test.ts', 'new.test.ts'];
    const plain = split(names, 2, times).map((p: { files: string[] }) => p.files);
    const windows = split(names.map((n) => `D:\\a\\openhub\\test\\e2e\\${n}`).reverse(), 2, times).map((p: { files: string[] }) => p.files.map((f) => f.split('\\').pop()));
    expect(windows).toEqual(plain);
    expect(plain.flat().sort()).toEqual(names);
  });

  it('starts the longest files first, so that none is left to run alone at the end', () => {
    const times = { darwin: { 'a.test.ts': 1, 'b.test.ts': 9, 'c.test.ts': 5 } };
    expect(longestFirst(['/x/a.test.ts', '/x/c.test.ts', '/x/b.test.ts'], (f: string) => f, 'darwin', times)).toEqual(['/x/b.test.ts', '/x/c.test.ts', '/x/a.test.ts']);
    // Every file is kept, whatever has no time yet.
    expect(longestFirst(e2eFiles, (f: string) => f, 'win32').sort()).toEqual([...e2eFiles].sort());
  });

  it('reads the times from a CI log', () => {
    const log = '2026-12-25T05:12:48Z  \x1b[32m✓\x1b[39m test/e2e/cli.test.ts \x1b[2m(\x1b[22m46 tests\x1b[2m)\x1b[22m\x1b[33m 117463\x1b[2mms\x1b[22m\x1b[39m\n ✓ test/e2e/elsewhere.test.ts (16 tests | 7 skipped) 60813ms\n ↓ test/e2e/startScreen.test.ts (5 tests | 5 skipped)\n     ✓ a test, not a file 500ms';
    expect(timesInLog(log)).toEqual({ 'cli.test.ts': 117.463, 'elsewhere.test.ts': 60.813, 'startScreen.test.ts': 0 });
  });
});

describe('ci.yml', () => {
  const testJobs = ['check', 'unit-cross-platform', 'e2e', 'ui', 'integration', 'mac', 'voice', 'local-models'];

  it('has every part of the UI tests', () => {
    const list = partsIn('ui')['ubuntu-latest'];
    expect(list).toEqual(allOf(list));
    expect(job('ui')).toContain('UI_PART: ${{ matrix.part }}');
  });

  it('tests macOS on few machines, and a failed unit test there stops the release', () => {
    const macs = partsIn('e2e')['macos-15-intel'].length + 1;
    expect(ci.replace(/^\s*#.*$/gm, '').match(/(?:os|runs-on): macos/g)).toHaveLength(macs);
    expect(macs).toBeLessThanOrEqual(3);
    // Only the step inside VS Code may fail without stopping anything.
    expect(job('mac')).toMatch(/- run: npm test\n/);
    expect(job('mac').match(/continue-on-error/g)).toHaveLength(1);
    expect(job('mac')).toMatch(/- name: Inside VS Code\n {8}continue-on-error: true/);
  });

  it('leaves the machines to the tests: the memory benchmark starts by hand only, and once at a time', () => {
    const text = readFileSync('.github/workflows/memory-benchmark.yml', 'utf8').replace(/\r/g, '');
    const on = /^on:\n((?: .*\n|#.*\n|\n)+)/m.exec(text)![1];
    expect([...on.matchAll(/^ {2}([\w-]+):/gm)].map((m) => m[1])).toEqual(['workflow_dispatch']);
    expect(text).toContain('concurrency:\n  group: memory-benchmark\n  cancel-in-progress: false\n');
    // Nothing is left that waits for the old look at what a push changed.
    expect(text).not.toMatch(/needs\.changed|needs: changed|github\.event\./);
  });

  it('tests a branch once, through its pull request', () => {
    expect(ci).toMatch(/\n {2}push:\n {4}branches: \[main\]\n {2}pull_request:\n/);
  });

  it('skips tests only when these files were tested, and packages only when nothing failed', () => {
    for (const id of testJobs) expect(job(id), id).toContain("    needs: tested\n    if: ${{ !cancelled() && needs.tested.outputs.tested != 'true' }}\n");
    expect(job('tested')).toContain("if: github.event_name == 'push' && github.ref == 'refs/heads/main'");
    // The note says "everything passed", so it waits for every job that can stop a release.
    const waitsFor = /needs: \[(.*)\]/.exec(job('package'))![1].split(', ');
    expect(waitsFor).toEqual(['tested', ...testJobs.filter((id) => id !== 'local-models')]);
    expect(job('package')).toContain("if: ${{ !cancelled() && !contains(needs.*.result, 'failure') && !contains(needs.*.result, 'cancelled') }}");
  });
});

/** The real script in a real git repository, against a server that answers like GitHub's API. */
describe('were these files tested already?', () => {
  let repo: string;
  let tree: string;
  let server: http.Server;
  let api: string;
  let artifacts: object[];
  let runs: Record<number, object>;
  let status: number;
  let asked: { url: string; auth?: string }[];
  const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', '-c', 'commit.gpgsign=false', '-c', 'core.hooksPath=/dev/null', ...args], { cwd: repo, encoding: 'utf8' }).trim();
  const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
  const run = (over: object = {}) => ({ id: 7, status: 'completed', conclusion: 'success', event: 'pull_request', path: '.github/workflows/ci.yml', html_url: 'https://github.com/o/r/actions/runs/7', created_at: hoursAgo(2), repository: { id: 1 }, head_repository: { id: 1 }, ...over });

  const ask = async () => {
    const [out, summary] = [path.join(repo, '..', `${path.basename(repo)}.out`), path.join(repo, '..', `${path.basename(repo)}.md`)];
    writeFileSync(out, '');
    writeFileSync(summary, '');
    // Not execFileSync: the server above answers from this process.
    await new Promise<void>((resolve, reject) => execFile(process.execPath, [path.resolve('scripts/ci-already-tested.mjs')], { cwd: repo, env: { ...process.env, GITHUB_API_URL: api, GITHUB_REPOSITORY: 'o/r', GH_TOKEN: 'test-token', GITHUB_OUTPUT: out, GITHUB_STEP_SUMMARY: summary } }, (err) => (err ? reject(err) : resolve())));
    const answer = { output: readFileSync(out, 'utf8'), summary: readFileSync(summary, 'utf8') };
    rmSync(out);
    rmSync(summary);
    return answer;
  };

  beforeAll(async () => {
    repo = mkdtempSync(path.join(os.tmpdir(), 'ci-tested-'));
    git('init', '-q', '-b', 'main');
    writeFileSync(path.join(repo, 'a.txt'), 'one\n');
    git('add', '.');
    git('commit', '-q', '-m', 'base');
    git('checkout', '-q', '-b', 'feature');
    writeFileSync(path.join(repo, 'a.txt'), 'two\n');
    git('commit', '-q', '-am', 'change');
    // What the pull request tested, and then a merge commit with another history but the same files.
    tree = git('rev-parse', 'HEAD^{tree}');
    git('checkout', '-q', 'main');
    git('merge', '-q', '--no-ff', '-m', 'Merge pull request #1', 'feature');
    server = http.createServer((req, res) => {
      asked.push({ url: req.url!, auth: req.headers.authorization });
      const url = new URL(req.url!, 'http://x');
      const id = /\/actions\/runs\/(\d+)$/.exec(url.pathname)?.[1];
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(id ? runs[Number(id)] : { artifacts: artifacts.filter((a) => (a as { name: string }).name === url.searchParams.get('name')) }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    api = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });
  afterAll(() => {
    server?.close();
    rmSync(repo, { recursive: true, force: true });
  });
  beforeEach(() => {
    status = 200;
    asked = [];
    artifacts = [{ name: `ci-passed-${tree}`, expired: false, workflow_run: { id: 7 } }];
    runs = { 7: run() };
  });

  it('says yes for the merge of a pull request that passed, and names the run', async () => {
    const { output, summary } = await ask();
    expect(output).toBe('tested=true\n');
    expect(summary).toContain('https://github.com/o/r/actions/runs/7');
    expect(asked[0]).toEqual({ url: `/repos/o/r/actions/artifacts?name=ci-passed-${tree}&per_page=100`, auth: 'Bearer test-token' });
  });

  it.each([
    ['failed', { conclusion: 'failure' }],
    ['was cancelled', { conclusion: 'cancelled' }],
    ['is still going', { status: 'in_progress', conclusion: null }],
    ['is from a fork', { head_repository: { id: 2 } }],
    ['is from a fork that was deleted', { head_repository: null }],
    ['started more than a day ago', { created_at: hoursAgo(25), run_started_at: hoursAgo(1) }],
    ['belongs to another workflow', { path: '.github/workflows/other.yml' }],
  ])('says no when the run %s', async (_why, over) => {
    runs = { 7: run(over) };
    expect((await ask()).output).toBe('tested=false\n');
  });

  it('looks further when the first run does not count', async () => {
    artifacts.push({ name: `ci-passed-${tree}`, expired: false, workflow_run: { id: 8 } });
    runs = { 7: run({ conclusion: 'failure' }), 8: run({ id: 8 }) };
    expect((await ask()).output).toBe('tested=true\n');
  });

  it('says no for other files, an expired note, and when GitHub does not answer well', async () => {
    artifacts = [{ name: `ci-passed-${'0'.repeat(40)}`, expired: false, workflow_run: { id: 7 } }];
    expect((await ask()).output, 'other files').toBe('tested=false\n');
    artifacts = [{ name: `ci-passed-${tree}`, expired: true, workflow_run: { id: 7 } }];
    expect((await ask()).output, 'expired').toBe('tested=false\n');
    status = 403;
    const refused = await ask();
    expect(refused.output, 'refused').toBe('tested=false\n');
    expect(refused.summary).toContain('GitHub answered 403');
  });

  it('says no when one more file changed on main', async () => {
    writeFileSync(path.join(repo, 'b.txt'), 'new\n');
    git('add', '.');
    git('commit', '-q', '-m', 'main moved on');
    try {
      expect((await ask()).output).toBe('tested=false\n');
    } finally {
      git('reset', '-q', '--hard', 'HEAD~1');
    }
  });
});
