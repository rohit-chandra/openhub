import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { PUSH_CHECK_ENV, ensureHooks, hookScript, pushCheckStatePath } from '../../src/core/gitHooks';
import { addedLines, blockMessage, hasAllowComment, isRemoteName, newBranchArgs, outgoingArgs, parsePushCheckState, parsePushInput, partialLine, pushCheckStateText, scanAdded, scannerBlockMessage } from '../../src/core/pushCheck';
import { Safety } from '../../src/core/safety';
import { checkCommand } from '../../src/shared/commandGuard';
import { maskValue } from '../../src/shared/secretScan';

// Fake values, put together here so no scanner (this repository's own, GitHub's) reads them as real ones.
const GH = 'gh' + 'p_' + 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5';
const AWS = 'AK' + 'IA' + 'Q4T7Z2M9X1C5V8B3';
const PASS = 'hV7' + '!kQ2' + 'zR9wLm4';
const ZERO = '0'.repeat(40);
const A = 'a'.repeat(40);
const B = 'b'.repeat(40);

describe('what a push would send', () => {
  it('reads the lines git gives a pre-push hook', () => {
    expect(parsePushInput(`refs/heads/main ${A} refs/heads/main ${B}\nrefs/heads/x ${A} refs/heads/x ${ZERO}\n`)).toEqual([
      { localRef: 'refs/heads/main', localSha: A, remoteRef: 'refs/heads/main', remoteSha: B },
      { localRef: 'refs/heads/x', localSha: A, remoteRef: 'refs/heads/x', remoteSha: ZERO },
    ]);
    expect(parsePushInput('')).toEqual([]);
    expect(parsePushInput('garbage\n\nrefs/heads/x nothex refs/heads/x 00\n')).toEqual([]);
    // sha256 repositories and Windows line ends
    expect(parsePushInput(`refs/heads/m ${'c'.repeat(64)} refs/heads/m ${'0'.repeat(64)}\r\n`)).toHaveLength(1);
  });

  it('skips a delete, takes what the remote lacks for an update, and what no remote branch has for a new branch', () => {
    expect(outgoingArgs({ localRef: '(delete)', localSha: ZERO, remoteRef: 'refs/heads/x', remoteSha: B }, 'origin')).toBeUndefined();
    expect(outgoingArgs({ localRef: 'refs/heads/main', localSha: A, remoteRef: 'refs/heads/main', remoteSha: B }, 'origin')).toEqual([`${B}..${A}`]);
    expect(outgoingArgs({ localRef: 'refs/heads/x', localSha: A, remoteRef: 'refs/heads/x', remoteSha: ZERO }, 'origin')).toEqual([A, '--not', '--remotes=origin']);
    // Pushed to an address, not a named remote: every remote's branches count as already sent.
    expect(newBranchArgs(A, 'https://example.com/a/b.git')).toEqual([A, '--not', '--remotes']);
    expect(newBranchArgs(A, undefined)).toEqual([A, '--not', '--remotes']);
    expect(isRemoteName('up-stream.2')).toBe(true);
    for (const r of ['git@example.com:a/b.git', '../other', 'C:\\repos\\x', '--upload-pack=x', 'a b', '']) expect(isRemoteName(r), r).toBe(false);
  });
});

describe('the lines a commit adds', () => {
  const patch = [
    'diff --git a/src/a.ts b/src/a.ts',
    'index 1111111..2222222 100644',
    '--- a/src/a.ts',
    '+++ b/src/a.ts',
    '@@ -3 +3,2 @@ function x() {',
    '-old line',
    '+new line',
    '+++ b/not-a-header',
    '@@ -10,0 +12 @@',
    '+@@ -1 +1 @@ also content',
    'diff --git a/gone.txt b/gone.txt',
    'deleted file mode 100644',
    '--- a/gone.txt',
    '+++ /dev/null',
    '@@ -1,2 +0,0 @@',
    '-one',
    '-two',
    'diff --git a/new file.txt b/new file.txt',
    'new file mode 100644',
    '--- /dev/null',
    '+++ b/new file.txt',
    '@@ -0,0 +1,2 @@',
    '+first\r',
    '+last',
    '\\ No newline at end of file',
    'diff --git a/bin.png b/bin.png',
    'Binary files a/bin.png and b/bin.png differ',
    'diff --git "a/q\\"uote.txt" "b/q\\"uote.txt"',
    '--- "a/q\\"uote.txt"',
    '+++ "b/q\\"uote.txt"',
    '@@ -1 +1 @@',
    '-x',
    '+y',
    '',
  ].join('\n');

  it('reads only added lines, with their numbers in the new file', () => {
    expect(addedLines(patch)).toEqual([
      { file: 'src/a.ts', lines: [{ n: 3, text: 'new line' }, { n: 4, text: '++ b/not-a-header' }, { n: 12, text: '@@ -1 +1 @@ also content' }] },
      { file: 'new file.txt', lines: [{ n: 1, text: 'first' }, { n: 2, text: 'last' }] },
      { file: 'q"uote.txt', lines: [{ n: 1, text: 'y' }] },
    ]);
    expect(addedLines('')).toEqual([]);
  });

  it('finds a secret in an added line and says where, never the value', () => {
    const found = scanAdded('c0ffee1234567890', [{ file: 'src/config.ts', lines: [{ n: 7, text: 'export const a = 1;' }, { n: 8, text: `const token = "${GH}";` }] }]);
    expect(found).toEqual([{ commit: 'c0ffee1234567890', file: 'src/config.ts', line: 8, kind: 'GitHub personal access token', masked: 'ghp_••••••' }]);
    const text = blockMessage(found);
    expect(text).toContain('OpenHub stopped this push');
    expect(text).toContain('commit c0ffee1234  src/config.ts:8  GitHub personal access token  ghp_••••••');
    expect(text).toContain('gitleaks:allow');
    expect(text).toContain('opencodeHub.git.secretCheckBeforePush');
    expect(text).toContain('replace it with a new one');
    expect(text).not.toContain(GH);
    expect(text).not.toContain(GH.slice(0, 5));
  });

  it('finds a key that spans lines and reports its first line', () => {
    const key = ['-----BEGIN ' + 'RSA PRIVATE KEY-----', 'MIIEowIBAAKCAQEAx', '-----END ' + 'RSA PRIVATE KEY-----'];
    const found = scanAdded('c1', [{ file: 'id', lines: key.map((text, i) => ({ n: 20 + i, text })) }]);
    expect(found).toMatchObject([{ line: 20, kind: 'private key' }]);
  });

  it('skips a line with an allow comment, and only that line', () => {
    expect(hasAllowComment('x = 1 # gitleaks:allow')).toBe(true);
    expect(hasAllowComment('x = 1 // betterleaks:allow')).toBe(true);
    expect(hasAllowComment('x = 1 /* Gitleaks:Allow */')).toBe(true);
    expect(hasAllowComment('gitleaks: allow me')).toBe(false);
    const lines = [
      { n: 1, text: `a = "${GH}" # gitleaks:allow` },
      { n: 2, text: `b = "${AWS}" // betterleaks:allow` },
      { n: 3, text: `c = "${AWS}"` },
    ];
    expect(scanAdded('c', [{ file: 'x.py', lines }])).toMatchObject([{ line: 3, kind: 'AWS access key' }]);
  });

  it('takes a labelled value only when it is written out, not when it is code', () => {
    const one = (file: string, text: string) => scanAdded('c', [{ file, lines: [{ n: 1, text }] }]).map((f) => f.kind);
    expect(one('src/a.ts', `const password = "${PASS}";`)).toEqual(['password']);
    expect(one('.env', `DB_PASSWORD=${PASS}`)).toEqual(['password']);
    expect(one('deploy.sh', `export API_TOKEN=${PASS}9xQ`)).toEqual(['personal access token']);
    for (const code of ['const token = await readToken(user.id, 42);', 'const password = options.Password2;', 'token = makeToken2FromEnv', 'const apiKey = config.auth.apiKey2;', 'secret: `${prefix}-A1b2C3d4`,']) expect(one('src/a.ts', code), code).toEqual([]);
    expect(one('conf.yml', 'token: settings.github.Token9')).toEqual([]);
  });

  it('leaves lock files and generated bundles alone, and honours the ignore list', () => {
    const lines = [{ n: 1, text: `"token": "${GH}"` }];
    for (const file of ['package-lock.json', 'web/yarn.lock', 'dist/app.min.js', 'a/b.js.map', 'node_modules/x/index.js']) expect(scanAdded('c', [{ file, lines }]), file).toEqual([]);
    expect(scanAdded('c', [{ file: 'a.json', lines }])).toHaveLength(1);
    expect(scanAdded('c', [{ file: 'a.json', lines }], { ignore: [GH] })).toEqual([]);
    expect(scanAdded('c', [{ file: 'a.txt', lines: [{ n: 1, text: 'id INTERNAL-12345678' }] }], { extraPatterns: ['INTERNAL-\\d{8}'] })).toMatchObject([{ kind: 'secret' }]);
  });

  it('reads only the start of a very long line', () => {
    expect(scanAdded('c', [{ file: 'a.txt', lines: [{ n: 1, text: 'x'.repeat(5000) + ` ${GH}` }] }])).toEqual([]);
  });
});

describe('masking and messages', () => {
  it('shows at most four characters', () => {
    expect(maskValue(GH)).toBe('ghp_••••••');
    expect(maskValue('abcdefgh')).toBe('ab••••••');
    expect(maskValue('abc')).toBe('••••••');
    expect(maskValue('  ' + AWS)).toBe(`${AWS.slice(0, 4)}••••••`);
  });

  it('says when part of a push was not read', () => {
    expect(partialLine({ commits: 5, scanned: 5 })).toBeUndefined();
    expect(partialLine({ commits: 200, scanned: 200, more: true })).toBe('OpenHub: the secret check read the newest 200 commits of this push; the older ones were not checked.');
    expect(partialLine({ commits: 8, scanned: 3, why: 'it took too long' })).toBe('OpenHub: the secret check read 3 of the 8 commits in this push (it took too long); the others were not checked.');
    expect(blockMessage([{ commit: 'abc', file: 'f', line: 1, kind: 'password', masked: 'ab••••••' }], { commits: 8, scanned: 3 })).toContain('read 3 of the 8 commits');
    const many = Array.from({ length: 25 }, (_, i) => ({ commit: 'abc', file: `f${i}`, line: 1, kind: 'password', masked: '••••••' }));
    expect(blockMessage(many)).toContain('found 25 values that look like secrets');
    expect(blockMessage(many)).toContain('… and 5 more');
  });

  it('prints the message the UI test and the feature gallery show (test/fixtures/push-blocked.txt)', () => {
    // An invented finding: no commit 0000000000 and no real value. The picture in docs/images/features/push-check-blocked.png
    // is taken from this text, so it changes with `blockMessage`.
    const shown = readFileSync(path.join(import.meta.dirname, '../fixtures/push-blocked.txt'), 'utf8').replace(/\r\n/g, '\n');
    expect(blockMessage([{ commit: '0'.repeat(40), file: 'config/example.env', line: 3, kind: 'password', masked: maskValue('example-password') }])).toBe(shown);
  });

  it("wraps a scanner's own output in the same next steps", () => {
    const text = scannerBlockMessage('gitleaks', 'Finding: token = REDACTED\nFile: a.js\n');
    expect(text).toContain('gitleaks found what looks like a secret');
    expect(text).toContain('File: a.js');
    expect(text).toContain('Nothing was pushed');
    expect(text).toContain('# gitleaks:allow');
    expect(scannerBlockMessage('betterleaks', 'x')).toContain('# betterleaks:allow');
  });

  it('writes the state so the hook can grep it', () => {
    expect(pushCheckStateText({ check: true })).toBe('{"check":true,"extraPatterns":[],"ignore":[]}\n');
    expect(pushCheckStateText({ check: false, ignore: ['x'] })).toContain('"check":false');
    expect(parsePushCheckState(pushCheckStateText({ check: true, extraPatterns: ['a'], ignore: ['b'] }))).toEqual({ check: true, extraPatterns: ['a'], ignore: ['b'] });
    expect(parsePushCheckState('not json')).toEqual({ check: false });
    expect(parsePushCheckState('{"check":"yes","ignore":[1,"x"]}')).toEqual({ check: false, extraPatterns: [], ignore: ['x'] });
  });
});

describe('the pre-push hook script', () => {
  it('reads git\'s lines once, runs the check, and gives the lines to the repository\'s hook', () => {
    const s = hookScript('pre-push', '/d', '/r', { push: { script: 'C:\\ext\\dist\\prePush.js', node: "C:\\Program Files\\VS Code\\Code's.exe" } });
    expect(s).toContain('input=$(cat)');
    expect(s).toContain(`node='C:/Program Files/VS Code/Code'\\''s.exe'`);
    expect(s).toContain(`scan='C:/ext/dist/prePush.js'`);
    expect(s).toContain(`ELECTRON_RUN_AS_NODE=1 "$node" "$scan" "$@"`);
    expect(s).toContain(`grep -q '"check":true' "$${PUSH_CHECK_ENV}"`);
    expect(s).toContain('[ "$code" -eq 3 ] && exit 1');
    expect(s).toContain(`printf '%s\\n' "$input"; fi | "$real/$hook_name" "$@"`);
    expect(s).not.toContain('exec "$real');
    expect(s).not.toContain('cat > /dev/null');
    // The check comes before the repository's own hook.
    expect(s.indexOf('"$scan"')).toBeLessThan(s.indexOf('"$real/$hook_name" "$@"'));
  });

  it('without the program it only hands over, and other hooks are as before', () => {
    const s = hookScript('pre-push', '/d', '/r');
    expect(s).not.toContain('$scan');
    expect(s).toContain('input=$(cat)');
    expect(hookScript('pre-receive', '/d', '/r')).toContain('cat > /dev/null');
    expect(hookScript('pre-commit', '/d', '/r')).toContain('exec "$real/$hook_name" "$@"');
    expect(hookScript('commit-msg', '/d', '/r')).toContain('ai-lines.txt');
    expect(hookScript('commit-msg', '/d', '/r', { strip: false })).not.toContain('ai-lines.txt');
    expect(hookScript('post-commit', '/d', '/r', { strip: false })).not.toContain('removed.log');
  });
});

describe('Safety: hooks and the state file', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-push-'));
  afterAll(() => rmSync(dir, { recursive: true, force: true }));
  const make = (settings: Record<string, unknown>, pushCheck = true) => {
    const log = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
    return new Safety({ log, config: <T>(k: string, f: T) => (k in settings ? (settings[k] as T) : f), state: { get: () => undefined, update: () => undefined }, cwd: () => '/work/app', storageDir: path.join(dir, 'storage'), pushCheck: pushCheck ? { script: '/ext/dist/prePush.js', node: '/usr/bin/node' } : undefined });
  };

  it('is on by default, and the environment names the state file', () => {
    const settings: Record<string, unknown> = {};
    const safety = make(settings);
    expect(safety.secretCheckBeforePush()).toBe(true);
    expect(safety.gitHooksKind()).toBe('strip');
    expect(safety.dangerOf('git push --no-verify origin main')?.rule).toBe('push without the secret check');
    const env = safety.env('codex', { PATH: '/bin' }, { quiet: true });
    const file = pushCheckStatePath(path.join(dir, 'storage'), '/work/app');
    expect(env[PUSH_CHECK_ENV]).toBe(file);
    expect(readFileSync(file, 'utf8')).toContain('"check":true');
    expect(readFileSync(path.join(env.GIT_CONFIG_VALUE_0!, 'pre-push'), 'utf8')).toContain(`scan='/ext/dist/prePush.js'`);

    // A changed setting reaches the same file, and the hooks folder (what a running engine holds) stays the same.
    settings['git.secretCheckBeforePush'] = false;
    settings['secrets.ignore'] = ['not-a-secret'];
    expect(safety.syncPushCheck()).toBe(file);
    expect(JSON.parse(readFileSync(file, 'utf8'))).toEqual({ check: false, extraPatterns: [], ignore: ['not-a-secret'] });
    expect(safety.gitHooksKind()).toBe('strip');
    expect(safety.env('codex', { PATH: '/bin' }, { quiet: true }).GIT_CONFIG_VALUE_0).toBe(env.GIT_CONFIG_VALUE_0);
    // With the check off, skipping it is nothing to ask about.
    expect(safety.dangerOf('git push --no-verify origin main')).toBeUndefined();
  });

  it('with attribution on, the hooks stay only for the push check and remove nothing', () => {
    const settings: Record<string, unknown> = { 'git.aiAttribution': 'on' };
    const safety = make(settings);
    expect(safety.gitHooksKind()).toBe('plain');
    const env = safety.env('codex', { PATH: '/bin' }, { quiet: true });
    const hooks = env.GIT_CONFIG_VALUE_0!;
    expect(readFileSync(path.join(hooks, 'commit-msg'), 'utf8')).not.toContain('ai-lines.txt');
    expect(readFileSync(path.join(hooks, 'pre-push'), 'utf8')).toContain('"$scan"');
    expect(hooks).not.toBe(ensureHooks(path.join(dir, 'storage'), [], { push: { script: '/ext/dist/prePush.js', node: '/usr/bin/node' } }));
    settings['git.secretCheckBeforePush'] = false;
    expect(safety.gitHooksKind()).toBe('none');
    expect(safety.env('codex', { PATH: '/bin' }, { quiet: true })).toEqual({ PATH: '/bin', ARCHIFY_UPDATE_CHECK_DISABLED: '1' });
  });

  it('without the program nothing about the push check is set', () => {
    const safety = make({}, false);
    const env = safety.env('codex', { PATH: '/bin' }, { quiet: true });
    expect(env[PUSH_CHECK_ENV]).toBeUndefined();
    expect(safety.syncPushCheck()).toBeUndefined();
    expect(make({ 'git.aiAttribution': 'on' }, false).gitHooksKind()).toBe('none');
    expect(safety.guardOptions().pushCheck).toBe(false);
  });
});

describe('command guard: a push that skips the check', () => {
  const on = { cwd: '/work/app', home: '/home/u', pushCheck: true };
  const rule = (c: string, o = on) => checkCommand(c, o)?.rule;

  it('flags --no-verify, another hooks folder and a changed environment while the check is on', () => {
    for (const c of [
      'git push --no-verify',
      'git push origin main --no-verify',
      'git -C repo push --no-verify origin main',
      'git add . && git commit -m x && git push --no-verify',
      "bash -lc 'git push --no-verify'",
      'git -c core.hooksPath=/dev/null push',
      'git -c core.hookspath= push origin main',
      'GIT_CONFIG_COUNT=0 git push',
      'env -u GIT_CONFIG_COUNT git push origin main',
      'env -i git push',
      'OPENHUB_PUSH_CHECK= git push',
      'unset GIT_CONFIG_COUNT; git push',
      'unset OPENHUB_PUSH_CHECK && git push origin main',
      'export GIT_CONFIG_COUNT=0\ngit push',
      '$env:GIT_CONFIG_COUNT = "0"; git push',
    ])
      expect(rule(c), c).toBe('push without the secret check');
    expect(checkCommand('git push --no-verify', on)?.reason).toContain("without OpenHub's secret check");
  });

  it('leaves ordinary pushes and other commands alone, and says nothing while the check is off', () => {
    for (const c of ['git push', 'git push origin main', 'git push -u origin feature', 'git commit --no-verify -m x', 'git -c user.name=T push', 'unset GIT_CONFIG_COUNT', 'echo "git push --no-verify"x', 'GIT_CONFIG_COUNT=0 git status']) expect(rule(c), c).toBeUndefined();
    expect(rule('git push --no-verify', { ...on, pushCheck: false })).toBeUndefined();
    expect(rule('git push --no-verify', { cwd: '/work/app', home: '/home/u' } as typeof on)).toBeUndefined();
    // A force push is still named as one.
    expect(rule('git push --force --no-verify')).toBe('force push');
  });
});
