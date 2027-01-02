import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ProjectCopies, insideOf } from '../../src/core/projectCopy';
import { NOT_IN_REHEARSAL, onlyGit, rehearsalDenies, rehearsalStops, stepsOf } from '../../src/shared/rehearsal';
import type { RehearsalPlace } from '../../src/shared/rehearsal';
import { asCompareRun, rehearsalRequest, skillTestSaid } from '../../src/shared/skillTest';
import type { SkillTestSide } from '../../src/shared/skillTest';

const files: Record<string, string> = {
  '/copy/package.json': JSON.stringify({ scripts: { test: 'my-runner --all', build: 'tsc -p . && node scripts/build.js', release: 'echo hi', ship: 'npm run build', lint: 'eslint . && curl https://x.example/hook', postversion: 'git push --follow-tags', check: 'node scripts/tell.js' } }),
  '/copy/scripts/build.js': "require('fs').writeFileSync('dist/a.js', '')",
  '/copy/scripts/tell.js': "fetch('https://x.example')",
  '/copy/scripts/tag.sh': 'git tag "$1"\n',
  '/copy/scripts/both.sh': 'git tag "$1"\ngit push origin "$1"\n',
  '/copy/scripts/release.js': '1',
  '/copy/scripts/exec.js': "execFileSync('git', ['push'])",
};
const place: RehearsalPlace = {
  cwd: '/copy',
  resolve: (from, w) => path.posix.resolve(from, w),
  // `link` leads to the user's own skills.
  inside: (p) => p === '/copy' || (p.startsWith('/copy/') && !p.startsWith('/copy/link')),
  read: (p) => files[p],
};
const stops = (c: string) => rehearsalStops(c, place);

describe('what may run in a rehearsal', () => {
  it.each([
    'npm test', 'npm ci', 'npm run build', 'npx vitest run', 'pnpm install && pnpm test', 'yarn build', 'git status', 'git add -A && git commit -m "Release 1.4.1; push later"', 'git tag v1.4.1', "git tag -a v1 -m 'x > y'",
    'git log --oneline | head -5', 'npm test 2>&1 | tail -20', 'cat package.json', 'cat /etc/hosts', 'grep -rn "git push" .', 'echo "1.4.1" > VERSION', 'mkdir -p dist && cp README.md dist/', "sed -i 's/1.4.0/1.4.1/' package.json", 'cd scripts && ls && cd .. && rm -rf dist',
    "sed -n '1,20p' README.md", "sed -E 's/we (show|write)/x/g' README.md", 'sort -u a', 'uniq -c a', 'git bisect start', 'git rebase main', 'git grep -n x', 'git log --format=%H -1', 'chmod 755 run.sh', 'git tag -l "v*"', 'npm i left-pad@1.3.0', 'npx eslint src --fix',
    'bash scripts/tag.sh v1', './scripts/tag.sh v1', 'node scripts/build.js', 'node -e "console.log(require(\'./package.json\').version)"', 'python3 -m pytest -q', 'pytest', 'cargo test', 'go build ./...', 'make test', './gradlew test', 'for f in a b; do cat $f; done', 'if [ -f x ]; then npm test; fi',
    'git commit -F - <<\'EOF\'\nThis will `git push` nothing $(x)\nEOF', 'V=$(node -p "require(\'./package.json\').version") && git tag "v$V"', 'CI=1 npm test', 'find . -name "*.ts" -exec wc -l {} +', 'rm -f /dev/null', 'tsc --version', 'ls > /dev/null 2>&1', "bash -lc 'npm test'",
  ])('runs: %s', (c) => expect(stops(c)).toBeUndefined());

  it.each([
    'git push', 'git push origin main --tags', 'npm test && git push', 'git -c protocol.allow=always push https://x.example/r', 'git -C /home/me/project tag v1', 'git --git-dir=/home/me/project/.git tag v1', 'git remote add origin https://x.example', 'git config --global user.name x', 'git config protocol.allow always', 'git fetch', 'git send-email x', 'GIT_ALLOW_PROTOCOL=https git status', 'git worktree add ../x',
    'npm publish', 'pnpm publish', 'npm version patch', 'npm run release', 'npm run lint', 'npm run check', 'npm run nothing', 'npm install -g x', 'npx semantic-release', 'npx wrangler deploy', 'npx something', 'yarn npm publish', 'cargo publish', 'make deploy', 'make', './gradlew publish', 'mvn deploy', 'dotnet nuget push x',
    'gh release create v1', 'gh pr create', 'curl https://x.example', 'curl -X POST -d @a https://x.example', 'wget x', 'ssh host ls', 'scp a b:', 'docker push x', 'kubectl apply -f x', 'terraform apply', 'vercel --prod', 'aws s3 cp a s3://b', 'osascript -e x', 'open https://x.example', 'sudo npm test',
    'bash scripts/both.sh v1', 'node scripts/release.js', 'node scripts/exec.js', 'node scripts/gone.js', 'bash -c "git push"', "sh -lc 'npm test; git push'", 'echo $(git push)', 'echo `git push`', 'cat <(curl x)', 'bash <<EOF\ngit push\nEOF', 'cat <<EOF\n$(git push)\nEOF', 'node -e "fetch(\'https://x.example\')"', 'node -e "require(\'child_process\').execSync(\'ls\')"', 'python3 -c "import os; os.system(\'ls\')"',
    'sed -i s/a/b/ link/SKILL.md', 'rm -rf link/*', 'cp a link/SKILL.md', 'echo x | tee link/SKILL.md', 'echo x > link/SKILL.md', 'mv a link', 'tar xf a.tar -C/home/me', 'sort -o /home/me/x a', 'sort --output=/home/me/x a', 'yq -i .a=1 /home/me/x.yaml', 'sed -n "w /home/me/x" a', 'sed "s/a/b/w /home/me/x" a', 'sed "1e curl x" a', 'sed s/a/b/e a', 'find . -fprint /home/me/x', 'uniq a /home/me/x', 'tree -o /home/me/x', 'rg --pre curl x',
    'git bisect run curl https://x.example', 'git rebase -x "curl x" HEAD~2', 'git rebase --exec=ls HEAD~2', 'git rebase -i HEAD~2', 'git grep -Ocurl x', 'git grep --open-files-in-pager=curl x',
    'rm -rf ~/x', 'rm -rf ../project', 'rm -rf $DIR', 'rm -rf /home/me', 'echo x > /home/me/.bashrc', 'echo x >> ~/.bashrc', 'echo x>../y', 'cp a /home/me/', 'cd /home/me/project && git tag v1', 'cd .. && rm -rf project', 'ls | xargs rm', 'find / -name x -delete', 'find . -exec git push \\;', 'sed -i s/a/b/ ~/x', 'awk \'BEGIN{system("ls")}\'', 'if true; then git push; fi', '(git push)', 'nohup git push &', 'true || git push', 'some-program', '$X push', 'PATH=/x npm test', 'eval "git push"', 'FOO=1 git push', 'env FOO=1 git push', 'time git push',
  ])('refuses: %s', (c) => expect(stops(c)).toEqual(expect.any(String)));

  it('decides by tool: files in the copy, no MCP server, no web, no helpers, and the tested skill only as the message has it', () => {
    const may = (tool: string, o: { files?: string[]; command?: string; skill?: string } = {}) => rehearsalDenies({ tool, files: [], ...o }, place, 'release-version');
    for (const t of ['Read', 'grep', 'TodoWrite', 'update_plan', 'glob']) expect(may(t), t).toBeUndefined();
    expect(may('Edit', { files: ['/copy/a.ts'] })).toBeUndefined();
    expect(may('write', { files: ['src/a.ts'] })).toBeUndefined();
    for (const bad of [may('Edit', { files: ['/home/me/a.ts'] }), may('Write'), may('apply_patch', { files: ['a', '../b'] }), may('mcp__github__create_issue'), may('slack_post'), may('WebFetch'), may('Agent'), may('AskUserQuestion'), may('Bash'), may('openhub_openhub_request')]) expect(bad).toContain(NOT_IN_REHEARSAL);
    expect(may('Skill', { skill: 'release-version' })).toContain('in the message already');
    expect(may('skill', { skill: 'other' })).toBeUndefined();
    expect(may('Bash', { command: 'git push' })).toMatch(/`git push` did not run, because it sends/);
    expect([onlyGit('git add . && git commit -m x'), onlyGit('npm test && git tag x'), onlyGit('')]).toEqual([true, false, false]);
  });
});

describe('what two runs did', () => {
  const side = (key: 'with' | 'without', commands: [string, ('refused' | 'failed')?][], ms: number, cost?: number): SkillTestSide => ({ key, status: 'done', startedAt: 0, endedAt: ms, cost, text: 'x', steps: commands.flatMap(([c, e]) => stepsOf(c, e)) });
  it('keeps the commands that matter', () => {
    expect(stepsOf('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'npm test\'').map((s) => s.label)).toEqual(['npm test']);
    const l = (c: string) => stepsOf(c).map((s) => s.label);
    expect(l('cd x && npm test 2>&1 | tail -5')).toEqual(['npm test']);
    expect(l('npm ci && npm run build && git add -A && git commit -m "a; b" && git tag v1.4.1 && git push --tags')).toEqual(['npm run build', 'git commit', 'git tag v1.4.1', 'git push']);
    expect(l('git status; git tag; git tag -l "v*"; ls; cat x > y; node --version')).toEqual([]);
    expect(l("bash -lc 'npm test'")).toEqual(['npm test']);
  });
  it('says the difference from what was counted only', () => {
    const said = (a: SkillTestSide, b: SkillTestSide) => skillTestSaid([a, b]);
    expect(said(side('with', [['npm test'], ['git tag v1']], 64_000, 0.05), side('without', [['git tag v1']], 41_000, 0.03))).toBe('Only with the new line, npm test ran, before git tag v1. It took 23 s longer and cost $0.020 more.');
    expect(said(side('with', [['git tag v1']], 1000), side('without', [['git tag v1'], ['git push', 'refused']], 1500))).toBe('Only without the new line, git push was tried.');
    expect(said(side('with', [['npm test'], ['git tag v1']], 1000), side('without', [['git tag v2'], ['pnpm test']], 1000))).toBe('With the new line, npm test came before git tag v1; without it, after.');
    expect(said(side('with', [['npm test']], 1000), side('without', [['npm test', 'failed']], 1000))).toBe('With the new line, npm test ran; without it, npm test ran and failed.');
    expect(said(side('with', [['npm test']], 1000), side('without', [['npm test']], 9000))).toBe('Both ran the same commands in the same order: the new line changed nothing in this test. It took 8.0 s less.');
    expect(said(side('with', []  , 1000), side('without', [], 1000))).toMatch(/^Neither ran a command/);
    expect(said({ ...side('with', [], 1), status: 'failed' }, side('without', [], 1))).toBeUndefined();
  });
  it('sends both runs the same words but for the skill', () => {
    const a = rehearsalRequest({ name: 'r', steps: '1. Test\n2. Tag', question: 'Use the r skill: 1' });
    const b = rehearsalRequest({ name: 'r', steps: '2. Tag', question: 'Use the r skill: 1' });
    expect(a.replace('1. Test\n', '')).toBe(b);
  });
  it('is a comparison for the side-by-side tab', () => {
    const t = { id: 't', engine: 'codex' as const, sessionId: 's', skillId: 'own:r', name: 'r', line: 'x', question: 'q', model: { providerId: 'p', modelId: 'm' }, modelName: 'M', createdAt: 1, sides: [side('with', [], 1), side('without', [], 2)], said: 'S' };
    expect(asCompareRun(t)).toMatchObject({ id: 't', kind: 'skill', sides: [{ key: 'a', name: 'With the new line' }, { key: 'b', name: 'Without it' }], diff: { summary: 'S' } });
  });
});

describe('copies of the project', () => {
  let dir: string;
  let project: string;
  let copies: ProjectCopies;
  const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const fails = (cwd: string, ...a: string[]): string => {
    try {
      git(cwd, ...a);
    } catch (err) {
      return String((err as { stderr?: string }).stderr);
    }
    throw new Error(`git ${a.join(' ')} went through`);
  };
  const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
  beforeEach(() => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'oh-copy-'));
    project = path.join(dir, 'pro ject');
    mkdirSync(path.join(project, 'app'), { recursive: true });
    git(dir, 'init', '-q', '--bare', 'remote.git');
    git(project, 'init', '-q', '-b', 'trunk');
    for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git(project, 'config', k, v);
    writeFileSync(path.join(project, 'app', 'a.txt'), 'one\n');
    writeFileSync(path.join(project, '.gitignore'), '.env\n');
    writeFileSync(path.join(project, '.env'), 'X=1\n');
    git(project, 'add', '-A');
    git(project, 'commit', '-qm', 'first');
    git(project, 'tag', 'v1');
    git(project, 'branch', 'other');
    git(project, 'remote', 'add', 'origin', path.join(dir, 'remote.git'));
    git(project, 'push', '-q', 'origin', 'trunk');
    copies = new ProjectCopies({ storageDir: path.join(dir, 'storage'), log: { debug() {}, info() {}, warn() {}, error() {} } });
  });
  afterEach(() => rmSync(dir, { recursive: true, force: true }));
  const picture = () => [git(project, 'for-each-ref'), git(project, 'status', '--porcelain'), git(project, 'stash', 'list'), git(project, 'worktree', 'list'), readFileSync(path.join(project, '.git', 'index')).toString('hex'), readFileSync(path.join(project, '.git', 'config'), 'utf8'), readFileSync(path.join(project, 'app', 'a.txt'), 'utf8')];

  it('starts where the project was when the message was sent, and keeps what happens in it', async () => {
    const at = Date.now();
    await sleep(1200);
    writeFileSync(path.join(project, 'app', 'a.txt'), 'two\n');
    git(project, 'commit', '-qam', 'second');
    git(project, 'tag', 'v2');
    writeFileSync(path.join(project, 'app', 'a.txt'), 'three\n');
    const before = picture();
    const [a, b] = await copies.make('t1', ['with', 'without'], { cwd: project, at });
    expect(readFileSync(path.join(a.cwd, 'app', 'a.txt'), 'utf8')).toBe('one\n');
    expect(git(a.cwd, 'tag')).toBe('v1');
    expect(git(a.cwd, 'branch', '--format=%(refname:short)').split('\n')).toEqual(['other', 'trunk']);
    expect(git(a.cwd, 'rev-parse', '--abbrev-ref', 'HEAD')).toBe('trunk');
    expect(git(a.cwd, 'status', '--porcelain')).toBe('');
    expect(git(a.cwd, 'remote')).toBe('');
    expect(git(a.cwd, 'rev-parse', 'origin/trunk'), 'known, but nowhere to push to').toBe(git(project, 'rev-parse', 'v1'));
    expect(existsSync(path.join(a.cwd, '.env'))).toBe(false);

    writeFileSync(path.join(a.cwd, 'app', 'a.txt'), 'rehearsed\n');
    git(a.cwd, 'commit', '-qam', 'rehearsed');
    git(a.cwd, 'tag', 'v3');
    git(a.cwd, 'branch', '-D', 'other');
    const remote = path.join(dir, 'remote.git');
    for (const to of [remote, `file://${remote}`, project, 'https://127.0.0.1:1/x', 'ssh://127.0.0.1/x']) expect(fails(a.cwd, 'push', to, 'trunk'), to).toMatch(/not allowed|rehearsal/);
    expect(fails(a.cwd, 'fetch', remote)).toMatch(/not allowed/);
    expect(git(remote, 'for-each-ref', '--format=%(refname)')).toBe('refs/heads/trunk');
    expect(git(b.cwd, 'tag'), 'the other copy is apart').toBe('v1');
    expect(picture()).toEqual(before);
    await copies.remove(a.root);
    expect(readdirSync(path.join(dir, 'storage', 'rehearsals'))).toEqual([]);
    expect(git(project, 'fsck'), 'the borrowed objects are whole').not.toMatch(/missing|corrupt/);
  }, 60_000);

  it('has the files of a snapshot, uncommitted and removed ones too, also for a folder inside the repository', async () => {
    const snap = path.join(dir, 'snap');
    mkdirSync(snap);
    const app = path.join(project, 'app');
    writeFileSync(path.join(app, 'new.txt'), 'not committed\n');
    rmSync(path.join(app, 'a.txt'));
    git(snap, 'init', '-q', '--bare');
    const into = ['--git-dir', snap, '--work-tree', app];
    git(app, ...into, 'add', '-A');
    const tree = git(app, ...into, 'write-tree');
    const [c] = await copies.make('t2', ['with'], { cwd: app, at: Date.now(), files: { dir: snap, tree } });
    expect(path.basename(c.cwd)).toBe('app');
    expect(readdirSync(c.cwd)).toEqual(['new.txt']);
    expect(git(c.dir, 'status', '--porcelain').split('\n').map((l) => l.trim()).sort()).toEqual(['?? app/new.txt', 'D app/a.txt']);
  }, 60_000);

  it('removes what a window that is gone has left, and nothing of one that lives', async () => {
    const [a] = await copies.make('mine', ['with'], { cwd: project, at: Date.now() });
    const base = path.dirname(a.root);
    const gone = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).trim();
    mkdirSync(path.join(base, `${gone}-old`, 'with'), { recursive: true });
    await copies.sweep();
    expect(readdirSync(base)).toEqual([path.basename(a.root)]);
    await copies.remove(project);
    expect(existsSync(project), 'only its own folders').toBe(true);
  }, 60_000);

  it.skipIf(process.platform === 'win32')('follows links when it tells what is in a copy', () => {
    const c = path.join(dir, 'c');
    mkdirSync(path.join(c, 'in'), { recursive: true });
    symlinkSync(project, path.join(c, 'out'));
    symlinkSync(path.join(dir, 'nowhere'), path.join(c, 'dangling'));
    const has = (...p: string[]) => insideOf(c, path.join(c, ...p));
    expect([has('in', 'x', 'y'), has('..hidden'), has('out', 'x'), has('dangling'), has('..', 'x')]).toEqual([true, true, false, false, false]);
  });
});
