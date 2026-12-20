import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { PUSH_CHECK_ENV } from '../../src/core/gitHooks';
import { BLOCKED, prePush } from '../../src/core/prePush';
import type { LIMITS } from '../../src/core/prePush';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import type { ToolPart } from '../../src/shared/types';
import { findBin, makeContext, record } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { prePushProgram } from '../helpers/prePushScript';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * The secret check before an agent pushes, with real git, a real repository and a bare remote next
 * to it: OpenHub's pre-push hook (the environment `Safety.env` gives an engine) stops a push whose
 * commits add a secret and lets everything else through, and the repository's own hook still runs.
 * The keys are fake and put together here, so no scanner reads this file as holding one.
 */
const GH = 'gh' + 'p_' + 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5';
const AWS = 'AK' + 'IA' + 'Q4T7Z2M9X1C5V8B3';
const hasGit = spawnSync('git', ['--version']).status === 0;
const claudeBin = await findBin('claude', 'CLAUDE_BIN');

/** PATH without any folder that holds a real gitleaks or Betterleaks, so the tests choose the scanner. */
function pathWithoutScanners(): string {
  const exts = process.platform === 'win32' ? ['.exe', '.cmd', '.bat'] : [''];
  return (process.env.PATH ?? process.env.Path ?? '')
    .split(path.delimiter)
    .filter((d) => d && !['gitleaks', 'betterleaks'].some((n) => exts.some((e) => existsSync(path.join(d, n + e)))))
    .join(path.delimiter);
}

interface Lab {
  ctx: TestContext;
  work: string;
  remote: string;
  bin: string;
  env(): NodeJS.ProcessEnv;
  git(...args: string[]): { status: number | null; out: string; err: string };
  commit(file: string, text: string, message?: string): string;
  remoteSha(ref: string): string;
}

function lab(settings: Record<string, unknown> = {}): Lab {
  const ctx = makeContext({ safety: true, settings, pushCheck: prePushProgram() });
  const work = path.join(ctx.dir, 'work');
  const remote = path.join(ctx.dir, 'remote.git');
  const home = path.join(ctx.dir, 'home');
  const bin = path.join(ctx.dir, 'bin');
  for (const d of [work, home, bin]) mkdirSync(d, { recursive: true });
  writeFileSync(path.join(home, 'gitconfig'), '');
  Object.assign(ctx, { cwd: () => work });
  const base: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(base)) if (/^GIT_/.test(k) || k.toUpperCase() === 'PATH' || k === PUSH_CHECK_ENV) delete base[k];
  Object.assign(base, { PATH: `${bin}${path.delimiter}${pathWithoutScanners()}`, HOME: home, USERPROFILE: home, GIT_CONFIG_GLOBAL: path.join(home, 'gitconfig'), GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 'T', GIT_AUTHOR_EMAIL: 't@example.com', GIT_COMMITTER_NAME: 'T', GIT_COMMITTER_EMAIL: 't@example.com' });
  // What an engine's process gets, so git started from it runs OpenHub's hooks.
  const env = () => ctx.safety!.env('opencode', { ...base }, { quiet: true });
  const git = (...args: string[]) => {
    const r = spawnSync('git', args, { cwd: work, env: env(), encoding: 'utf8' });
    return { status: r.status, out: r.stdout, err: r.stderr };
  };
  spawnSync('git', ['init', '-q', '--bare', remote], { env: base });
  spawnSync('git', ['init', '-q', '-b', 'main', work], { env: base });
  git('remote', 'add', 'origin', remote);
  let n = 0;
  return {
    ctx,
    work,
    remote,
    bin,
    env,
    git,
    commit(file, text, message = `change ${++n}`) {
      mkdirSync(path.dirname(path.join(work, file)), { recursive: true });
      writeFileSync(path.join(work, file), text);
      git('add', '-A');
      expect(git('commit', '-q', '-m', message).status).toBe(0);
      return git('rev-parse', 'HEAD').out.trim();
    },
    remoteSha: (ref) => spawnSync('git', ['rev-parse', '--verify', '-q', ref], { cwd: remote, env: base, encoding: 'utf8' }).stdout.trim(),
  };
}

/** A stand-in scanner: notes how it was called, prints a redacted finding, ends with `found` (its `--exit-code` argument) or `code`. */
function fakeScanner(l: Lab, name: string, how: 'found' | 'clean' | 'broken'): string {
  const log = path.join(l.ctx.dir, `${name}.args`);
  const end = how === 'found' ? 'echo "Finding:     token = REDACTED"; echo "File:        cfg.js"; exit "$code"' : how === 'clean' ? 'exit 0' : 'echo "unknown command" >&2; exit 1';
  writeFileSync(path.join(l.bin, name), `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > '${log}'\ncode=1\nwhile [ $# -gt 0 ]; do [ "$1" = "--exit-code" ] && code=$2; shift; done\n${end}\n`);
  chmodSync(path.join(l.bin, name), 0o755);
  return log;
}

describe.skipIf(!hasGit)('secret check before a push (real git, bare remote)', () => {
  let l: Lab;
  beforeAll(() => {
    l = lab();
    l.commit('README.md', 'hello\n');
    expect(l.git('push', '-q', 'origin', 'main').status).toBe(0);
  });
  afterAll(() => l?.ctx.cleanup());

  it('stops a push whose commit adds a secret, and says where without the value', () => {
    const clean = l.commit('src/a.js', 'export const a = 1;\n');
    const bad = l.commit('src/config.js', `// settings\nexport const token = "${GH}";\n`);
    const before = l.remoteSha('refs/heads/main');
    const r = l.git('push', 'origin', 'main');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('OpenHub stopped this push');
    expect(r.err).toContain(`commit ${bad.slice(0, 10)}  src/config.js:2  GitHub personal access token  ghp_••••••`);
    expect(r.err).toContain('Nothing was pushed');
    expect(r.err).toContain('gitleaks:allow');
    expect(r.err).not.toContain(GH);
    expect(r.err).not.toContain(clean.slice(0, 10));
    expect(l.remoteSha('refs/heads/main')).toBe(before);

    // Taking the secret out in a later commit does not help: the commit that added it would still be sent.
    l.commit('src/config.js', '// settings\nexport const token = process.env.TOKEN;\n');
    expect(l.git('push', 'origin', 'main').status).not.toBe(0);

    // Rewriting the commit does.
    l.git('reset', '-q', '--soft', clean);
    const fixed = l.commit('src/config.js', '// settings\nexport const token = process.env.TOKEN;\n');
    const ok = l.git('push', 'origin', 'main');
    expect(ok.status, ok.err).toBe(0);
    expect(ok.err).not.toContain('OpenHub');
    expect(l.remoteSha('refs/heads/main')).toBe(fixed);
  });

  it('lets a line with an allow comment through', () => {
    const sha = l.commit('docs/example.env', `GITHUB_TOKEN=${GH} # gitleaks:allow\n`);
    const r = l.git('push', 'origin', 'main');
    expect(r.status, r.err).toBe(0);
    expect(l.remoteSha('refs/heads/main')).toBe(sha);
  });

  it('checks a new branch only for what no branch of the remote has, and a delete for nothing', () => {
    // A new branch from what is already there, with one clean commit.
    l.git('checkout', '-q', '-b', 'feature');
    const sha = l.commit('src/b.js', 'export const b = 2;\n');
    const r = l.git('push', '-u', 'origin', 'feature');
    expect(r.status, r.err).toBe(0);
    expect(l.remoteSha('refs/heads/feature')).toBe(sha);

    // A new branch whose own commit adds a key.
    l.git('checkout', '-q', '-b', 'leaky');
    l.commit('aws.txt', `id ${AWS}\n`);
    const bad = l.git('push', 'origin', 'leaky');
    expect(bad.status).not.toBe(0);
    expect(bad.err).toContain('aws.txt:1  AWS access key  AKIA••••••');
    expect(l.remoteSha('refs/heads/leaky')).toBe('');

    // Deleting a branch on the remote sends no commit.
    const del = l.git('push', 'origin', '--delete', 'feature');
    expect(del.status, del.err).toBe(0);
    expect(l.remoteSha('refs/heads/feature')).toBe('');
    l.git('checkout', '-q', 'main');
    l.git('branch', '-q', '-D', 'leaky', 'feature');
  });

  it("runs the repository's own pre-push hook afterwards, with git's arguments and lines unchanged", () => {
    const seen = path.join(l.ctx.dir, 'own-hook');
    const own = path.join(l.work, '.git', 'hooks', 'pre-push');
    writeFileSync(own, `#!/bin/sh\nprintf '%s\\n' "$1" > '${seen.replace(/\\/g, '/')}.args'\ncat > '${seen.replace(/\\/g, '/')}.stdin'\n[ -f '${seen.replace(/\\/g, '/')}.fail' ] && exit 7\nexit 0\n`);
    chmodSync(own, 0o755);
    const was = l.remoteSha('refs/heads/main');
    const one = l.commit('src/c.js', 'export const c = 3;\n');
    l.git('branch', '-q', 'second');
    const r = l.git('push', 'origin', 'main', 'second');
    expect(r.status, r.err).toBe(0);
    expect(readFileSync(`${seen}.args`, 'utf8').trim()).toBe('origin');
    const lines = readFileSync(`${seen}.stdin`, 'utf8');
    expect(lines.endsWith('\n')).toBe(true);
    expect(lines.split('\n').filter(Boolean).sort()).toEqual([`refs/heads/main ${one} refs/heads/main ${was}`, `refs/heads/second ${one} refs/heads/second ${'0'.repeat(40)}`].sort());

    // Its refusal still stops the push, with its own exit code read by git as a failure.
    writeFileSync(`${seen}.fail`, '');
    l.commit('src/d.js', 'export const d = 4;\n');
    expect(l.git('push', 'origin', 'main').status).not.toBe(0);
    rmSync(`${seen}.fail`);

    // When OpenHub stops a push, the repository's hook is not reached.
    rmSync(`${seen}.stdin`);
    l.commit('k.txt', `key ${AWS}\n`);
    expect(l.git('push', 'origin', 'main').status).not.toBe(0);
    expect(existsSync(`${seen}.stdin`)).toBe(false);
    l.git('reset', '-q', '--hard', 'HEAD~1');

    // Nothing to send (everything is there already): the hook still gets what git gives it, which is nothing.
    expect(l.git('push', 'origin', 'main').status).toBe(0);
    expect(l.git('push', 'origin', 'main').status).toBe(0);
    expect(statSync(`${seen}.stdin`).size).toBe(0);
    rmSync(own);
  });

  it('with the setting off nothing is checked, and turning it on again needs no new environment', () => {
    const env = l.env();
    const push = (...args: string[]) => spawnSync('git', ['push', ...args], { cwd: l.work, env, encoding: 'utf8' });
    l.git('checkout', '-q', '-b', 'off');
    l.commit('off.txt', `key ${AWS}\n`);
    expect(push('origin', 'off').status).not.toBe(0);

    l.ctx.settings['git.secretCheckBeforePush'] = false;
    l.ctx.safety!.syncPushCheck();
    const r = push('origin', 'off');
    expect(r.status, r.stderr).toBe(0);
    expect(r.stderr).not.toContain('OpenHub');

    l.ctx.settings['git.secretCheckBeforePush'] = true;
    l.ctx.safety!.syncPushCheck();
    l.commit('off2.txt', `key2 ${AWS.replace('Q4', 'R5')}\n`);
    expect(push('origin', 'off').status).not.toBe(0);
    l.git('checkout', '-q', 'main');
    l.git('branch', '-q', '-D', 'off');
  });

  it('honours the values the user said are not secrets', () => {
    l.git('checkout', '-q', '-b', 'ignored');
    const sha = l.commit('fixture.txt', `key ${AWS}\n`);
    l.ctx.settings['secrets.ignore'] = [AWS];
    l.ctx.safety!.syncPushCheck();
    const r = l.git('push', 'origin', 'ignored');
    expect(r.status, r.err).toBe(0);
    expect(l.remoteSha('refs/heads/ignored')).toBe(sha);
    delete l.ctx.settings['secrets.ignore'];
    l.git('checkout', '-q', 'main');
  });

  it('lets the push go on, with one line, when the check cannot run', () => {
    const state = l.env()[PUSH_CHECK_ENV]!;
    l.git('checkout', '-q', '-b', 'broken');
    const sha = l.commit('broken.txt', `key ${AWS.replace('Q4', 'S6')}\n`);
    const env = { ...l.env(), [PUSH_CHECK_ENV]: state };
    // The program is gone (an extension folder removed while an engine still runs).
    const script = prePushProgram().script;
    const text = readFileSync(script, 'utf8');
    rmSync(script);
    try {
      const r = spawnSync('git', ['push', 'origin', 'broken'], { cwd: l.work, env, encoding: 'utf8' });
      expect(r.status, r.stderr).toBe(0);
      expect(r.stderr).toContain('OpenHub: the secret check before this push could not run (code 127), so the push goes on unchecked.');
      expect(l.remoteSha('refs/heads/broken')).toBe(sha);
    } finally {
      writeFileSync(script, text);
    }
    l.git('checkout', '-q', 'main');
  });

  it('reads only so many commits, says so, and does not stop the push for what it did not read', () => {
    l.git('checkout', '-q', '-b', 'many');
    const old = l.commit('many/old.txt', `key ${AWS.replace('Q4', 'U8')}\n`);
    for (let i = 0; i < 3; i++) l.commit(`many/${i}.txt`, `${i}\n`);
    const head = l.git('rev-parse', 'HEAD').out.trim();
    const run = (limits: Partial<typeof LIMITS>) => {
      let err = '';
      const code = prePush({ args: ['origin', l.remote], stdin: `refs/heads/many ${head} refs/heads/many ${'0'.repeat(40)}\n`, env: l.env(), cwd: l.work, err: (t) => (err += t), limits });
      return { code, err };
    };
    // All four commits: the oldest one adds a key.
    const all = run({});
    expect(all.code).toBe(BLOCKED);
    expect(all.err).toContain(`commit ${old.slice(0, 10)}  many/old.txt:1`);
    // Only the newest two are read: nothing found in them, and the message says the rest was not checked.
    const two = run({ commits: 2 });
    expect(two.code).toBe(0);
    expect(two.err).toBe('OpenHub: the secret check read the newest 2 commits of this push; the older ones were not checked.\n');
    // Out of time after the first commit.
    let clock = 0;
    let err = '';
    const slow = prePush({ args: ['origin'], stdin: `refs/heads/many ${head} refs/heads/many ${'0'.repeat(40)}\n`, env: l.env(), cwd: l.work, err: (t) => (err += t), limits: { ms: 10 }, now: () => (clock += 8) });
    expect(slow).toBe(0);
    expect(err).toBe('OpenHub: the secret check read 1 of the 4 commits in this push (it took too long); the others were not checked.\n');
    // The remote's commit is not in this repository (someone else pushed): what no branch of the remote has is read instead.
    const unknown = prePush({ args: ['origin'], stdin: `refs/heads/many ${head} refs/heads/many ${'d'.repeat(40)}\n`, env: l.env(), cwd: l.work, err: () => undefined });
    expect(unknown).toBe(BLOCKED);
    l.git('checkout', '-q', 'main');
  });
});

describe.skipIf(!hasGit || process.platform === 'win32')('secret check before a push with gitleaks or Betterleaks on PATH (stand-in programs)', () => {
  let l: Lab;
  beforeAll(() => {
    l = lab();
    l.commit('README.md', 'hello\n');
    expect(l.git('push', '-q', 'origin', 'main').status).toBe(0);
  });
  afterAll(() => l?.ctx.cleanup());

  it('calls gitleaks over the commits of the push and stops when it finds something', () => {
    const log = fakeScanner(l, 'gitleaks', 'found');
    const a = l.commit('a.txt', 'one\n');
    const b = l.commit('b.txt', 'two\n');
    const r = l.git('push', 'origin', 'main');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('OpenHub stopped this push: gitleaks found what looks like a secret');
    expect(r.err).toContain('Finding:     token = REDACTED');
    expect(r.err).toContain('Nothing was pushed');
    const args = readFileSync(log, 'utf8').trim().split('\n');
    expect(args).toEqual(['git', `--log-opts=--no-walk ${b} ${a}`, '--redact', '--no-banner', '--no-color', '--exit-code', '42', '-v', '.']);
  });

  it('when the scanner finds nothing the push goes on, and OpenHub\'s own patterns are not used on top', () => {
    fakeScanner(l, 'gitleaks', 'clean');
    const sha = l.commit('own.txt', `key ${AWS}\n`);
    const r = l.git('push', 'origin', 'main');
    expect(r.status, r.err).toBe(0);
    expect(l.remoteSha('refs/heads/main')).toBe(sha);
  });

  it('prefers Betterleaks', () => {
    const gl = fakeScanner(l, 'gitleaks', 'clean');
    rmSync(gl, { force: true });
    const bl = fakeScanner(l, 'betterleaks', 'found');
    l.commit('c.txt', 'three\n');
    const r = l.git('push', 'origin', 'main');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('betterleaks found what looks like a secret');
    // Betterleaks 2: the commits come from a file, and never `-v`, which there means "ask the provider's API".
    const args = readFileSync(bl, 'utf8').trim().split('\n');
    expect(args[0]).toBe('git');
    expect(args[1]).toBe('--commit-list-file');
    expect(args.slice(3)).toEqual(['--redact', '--no-banner', '--no-color', '--exit-code', '42', '.']);
    expect(args).not.toContain('-v');
    expect(existsSync(gl)).toBe(false);
  });

  it("falls back to OpenHub's own patterns when a scanner does not understand the call", () => {
    fakeScanner(l, 'betterleaks', 'broken');
    fakeScanner(l, 'gitleaks', 'broken');
    const clean = l.git('push', 'origin', 'main');
    expect(clean.status, clean.err).toBe(0);
    expect(clean.err).toContain("OpenHub: betterleaks could not check this push (it ended with code 1); OpenHub's own patterns were used instead.");
    l.commit('d.txt', `key ${AWS.replace('Q4', 'T7')}\n`);
    const r = l.git('push', 'origin', 'main');
    expect(r.status).not.toBe(0);
    expect(r.err).toContain('d.txt:1  AWS access key');
  });
});

describe.skipIf(!hasGit)('secret check before a push with AI attribution on', () => {
  it('still checks the push, and leaves commit messages alone', () => {
    const l = lab({ 'git.aiAttribution': 'on' });
    try {
      l.commit('README.md', 'hello\n', 'first\n\nCo-Authored-By: Claude <noreply@anthropic.com>');
      expect(l.git('log', '-1', '--format=%B').out).toContain('Co-Authored-By: Claude');
      expect(l.git('push', '-q', 'origin', 'main').status).toBe(0);
      l.commit('k.txt', `key ${AWS}\n`);
      const r = l.git('push', 'origin', 'main');
      expect(r.status).not.toBe(0);
      expect(r.err).toContain('OpenHub stopped this push');
    } finally {
      l.ctx.cleanup();
    }
  });
});

describe.skipIf(!hasGit)('what the check costs', () => {
  it('adds little to a push of five commits', () => {
    const time = (settings: Record<string, unknown>) => {
      const l = lab(settings);
      try {
        l.commit('README.md', 'hello\n');
        l.git('push', '-q', 'origin', 'main');
        const runs: number[] = [];
        for (let run = 0; run < 5; run++) {
          for (let i = 0; i < 5; i++) l.commit(`src/f${run}_${i}.js`, Array.from({ length: 60 }, (_, n) => `export const v${n} = ${n * run};`).join('\n') + '\n');
          const t = process.hrtime.bigint();
          expect(l.git('push', '-q', 'origin', 'main').status).toBe(0);
          runs.push(Number(process.hrtime.bigint() - t) / 1e6);
        }
        return runs.sort((a, b) => a - b)[2];
      } finally {
        l.ctx.cleanup();
      }
    };
    const off = time({ 'git.secretCheckBeforePush': false });
    const on = time({});
    console.log(`push of 5 commits, median of 5: check off ${off.toFixed(0)} ms, check on ${on.toFixed(0)} ms (+${(on - off).toFixed(0)} ms)`);
    expect(on - off).toBeLessThan(5000);
  }, 120_000);
});

/**
 * Through a real engine: Claude Code's Bash tool runs `git push` in a repository whose last commit
 * adds a key. The push is stopped, and what the agent (and the chat's tool step) gets back is the
 * hook's message.
 */
describe.skipIf(!hasGit || !claudeBin)('secret check before a push with Claude Code (real CLI)', () => {
  type Mock = { listen(): Promise<number>; close(): Promise<void> };
  let mock: Mock;
  let l: Lab;
  let engine: ClaudeCodeEngine;

  beforeAll(async () => {
    mock = createMockLlm();
    const port = await mock.listen();
    l = lab();
    const home = path.join(l.ctx.dir, 'home');
    const env: NodeJS.ProcessEnv = { ...process.env };
    for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_)|^GIT_CONFIG_(COUNT|KEY_|VALUE_)/.test(k) || k.toUpperCase() === 'PATH') delete env[k];
    Object.assign(l.ctx, { env: { ...env, PATH: pathWithoutScanners(), HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' } });
    l.ctx.settings['claudeCode.path'] = claudeBin;
    l.ctx.settings['claudeCode.auth'] = 'apiKey';
    l.commit('README.md', 'hello\n');
    expect(l.git('push', '-q', 'origin', 'main').status).toBe(0);
    engine = new ClaudeCodeEngine(l.ctx);
    expect((await engine.start()).state).toBe('ready');
  });
  afterAll(async () => {
    await engine?.dispose();
    await mock?.close();
    l?.ctx.cleanup();
  });

  it("stops the agent's push and hands it the message", async () => {
    l.commit('settings.py', `GITHUB_TOKEN = "${GH}"\n`);
    const before = l.remoteSha('refs/heads/main');
    const rec = record(engine);
    const session = await engine.createSession();
    const stop = { done: false };
    void (async () => {
      while (!stop.done) {
        const e = await rec.waitFor('permission.asked', (x) => x.request.sessionId === session.id, 120_000).catch(() => undefined);
        if (!e || stop.done) return;
        await engine.replyPermission?.(session.id, e.request.id, 'once').catch(() => undefined);
      }
    })();
    await engine.sendPrompt(session.id, { text: `push [[tool:Bash ${JSON.stringify({ command: 'git push origin main', description: 'push' })}]]`, attachments: [], model: { providerId: 'claude-code', modelId: 'sonnet' } });
    await rec.waitIdle(session.id, 120_000);
    stop.done = true;
    expect(l.remoteSha('refs/heads/main')).toBe(before);
    const tools = rec.messages(session.id).flatMap((m) => m.parts.filter((p): p is ToolPart => p.type === 'tool'));
    const said = tools.map((t) => `${t.output ?? ''}\n${t.error ?? ''}`).join('\n');
    expect(said).toContain('OpenHub stopped this push');
    expect(said).toContain('settings.py:1  GitHub personal access token  ghp_••••••');
    expect(said).not.toContain(GH);
    expect(tools.some((t) => t.status === 'error')).toBe(true);
  }, 180_000);
});
