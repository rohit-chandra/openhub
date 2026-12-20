import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { addedLines, blockMessage, newBranchArgs, outgoingArgs, parsePushCheckState, parsePushInput, partialLine, scanAdded, scannerBlockMessage } from './pushCheck';
import type { Finding, PushCheckState, ScanLimits } from './pushCheck';

/**
 * The program OpenHub's `pre-push` hook starts (bundled as `dist/prePush.js`, run by the editor's
 * own Node): the secret check before an agent pushes. It reads what git gave the hook, works out
 * the commits the push would send, and looks for secrets in the lines they add: with Betterleaks
 * if it is on PATH, else gitleaks, else OpenHub's own patterns. Everything happens on this
 * computer; the only processes it starts are git and that scanner.
 *
 * Exit code 3: a secret was found and the push must stop. 0: go on. The hook treats every other
 * code as "the check could not run" and lets the push go on, so a crash here never blocks a push.
 */

export const BLOCKED = 3;

/** Limits that keep a large push fast. What is over them is not read, and the message says so. */
export const LIMITS = { commits: 200, bytes: 20 * 1024 * 1024, commitBytes: 8 * 1024 * 1024, ms: 20_000, scannerMs: 60_000 };

/** The exit code OpenHub asks gitleaks and Betterleaks to use for "found a secret", so their own errors (1) are not read as one. */
const SCANNER_FOUND = 42;

export interface PrePushIo {
  /** git's arguments to the hook: the remote's name, then its address. */
  args: string[];
  stdin: string;
  env: NodeJS.ProcessEnv;
  cwd?: string;
  err: (text: string) => void;
  limits?: Partial<typeof LIMITS>;
  now?: () => number;
}

interface Run {
  code: number | null;
  out: string;
  err: string;
  failed: boolean;
}

function exec(file: string, args: string[], io: PrePushIo, maxBuffer: number, timeout?: number): Run {
  const r = spawnSync(file, args, { cwd: io.cwd, env: io.env, encoding: 'utf8', maxBuffer, timeout, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  return { code: r.status, out: r.stdout ?? '', err: r.stderr ?? '', failed: !!r.error };
}

/** An executable on PATH (with Windows' extensions), or undefined. */
export function onPath(name: string, env: NodeJS.ProcessEnv, platform: NodeJS.Platform = process.platform): string | undefined {
  const key = Object.keys(env).find((k) => k.toUpperCase() === 'PATH');
  const dirs = ((key && env[key]) || '').split(platform === 'win32' ? ';' : ':').filter(Boolean);
  const exts = platform === 'win32' ? ['.exe', '.cmd', '.bat', '.com'] : [''];
  for (const dir of dirs) {
    for (const ext of exts) {
      const file = path.join(dir, name + ext);
      try {
        if (!fs.statSync(file).isFile()) continue;
        if (platform !== 'win32') fs.accessSync(file, fs.constants.X_OK);
        return file;
      } catch {
        /* not there, or not runnable */
      }
    }
  }
  return undefined;
}

/** The commits the push would send, oldest last, without repeats, at most `max + 1` (one more tells that there are more). */
function outgoing(io: PrePushIo, max: number): { shas: string[]; unknown: number } {
  const remote = io.args[0];
  const seen = new Set<string>();
  let unknown = 0;
  for (const ref of parsePushInput(io.stdin)) {
    const args = outgoingArgs(ref, remote);
    if (!args) continue;
    let r = exec('git', ['rev-list', `--max-count=${max + 1}`, ...args], io, 16 * 1024 * 1024);
    // The remote's commit is not in this repository (a push over work nobody fetched): what no branch of the remote has.
    if (r.code !== 0) r = exec('git', ['rev-list', `--max-count=${max + 1}`, ...newBranchArgs(ref.localSha, remote)], io, 16 * 1024 * 1024);
    if (r.code !== 0) {
      unknown++;
      continue;
    }
    for (const sha of r.out.split('\n')) if (/^[0-9a-f]{40,64}$/.test(sha)) seen.add(sha);
  }
  return { shas: [...seen], unknown };
}

/**
 * gitleaks or Betterleaks over exactly these commits, values redacted in what it prints.
 * gitleaks: `git --log-opts="--no-walk <commits>"` (it hands `--log-opts` to `git log -p`).
 * Betterleaks 2 has no `--log-opts`: it takes the commits from `--commit-list-file`. Its `-v` means
 * `--validate` (ask the provider's API whether a found credential is live), so it is never passed,
 * and the variables that turn validation or analysis on are removed: this check sends nothing anywhere.
 * `undefined`: it could not be run or did not understand the call, so OpenHub's patterns are used.
 */
function runScanner(name: string, file: string, shas: string[], io: PrePushIo, timeout: number): { found: boolean; output: string } | undefined {
  // A .cmd or .bat shim cannot be started without a shell; there the own patterns are used.
  if (/\.(cmd|bat)$/i.test(file)) return undefined;
  const common = ['--redact', '--no-banner', '--no-color', '--exit-code', String(SCANNER_FOUND)];
  let r: Run;
  if (name === 'betterleaks') {
    let dir: string | undefined;
    try {
      dir = fs.mkdtempSync(path.join(os.tmpdir(), 'openhub-push-'));
      const list = path.join(dir, 'commits');
      fs.writeFileSync(list, shas.join('\n') + '\n');
      const env = Object.fromEntries(Object.entries(io.env).filter(([k]) => !/^BETTERLEAKS_(VALIDATE|ANALYZE)$/i.test(k)));
      r = exec(file, ['git', '--commit-list-file', list, ...common, '.'], { ...io, env }, 16 * 1024 * 1024, timeout);
    } catch {
      return undefined;
    } finally {
      if (dir) fs.rmSync(dir, { recursive: true, force: true });
    }
  } else {
    r = exec(file, ['git', `--log-opts=--no-walk ${shas.join(' ')}`, ...common, '-v', '.'], io, 16 * 1024 * 1024, timeout);
  }
  if (r.failed) return undefined;
  if (r.code === 0) return { found: false, output: '' };
  if (r.code === SCANNER_FOUND) return { found: true, output: `${r.out}\n${r.err}` };
  io.err(`OpenHub: ${name} could not check this push (it ended with code ${r.code}); OpenHub's own patterns were used instead.\n`);
  return undefined;
}

/** OpenHub's own patterns over the lines each commit adds. */
function ownScan(shas: string[], state: PushCheckState, io: PrePushIo, limits: typeof LIMITS, started: number): { findings: Finding[]; scanned: number; why?: string } {
  const now = io.now ?? Date.now;
  const findings: Finding[] = [];
  let bytes = 0;
  let scanned = 0;
  let why: string | undefined;
  for (const sha of shas) {
    if (now() - started > limits.ms) {
      why = 'it took too long';
      break;
    }
    if (bytes > limits.bytes) {
      why = 'the changes are very large';
      break;
    }
    const r = exec('git', ['-c', 'core.quotePath=false', 'diff-tree', '-p', '-U0', '-r', '--root', '--no-commit-id', '--no-color', '--no-ext-diff', '--no-textconv', sha], io, limits.commitBytes);
    if (r.failed || r.code !== 0) {
      why = 'a commit is too large to read';
      continue;
    }
    bytes += r.out.length;
    scanned++;
    findings.push(...scanAdded(sha, addedLines(r.out), { extraPatterns: state.extraPatterns, ignore: state.ignore }));
  }
  return { findings, scanned, why };
}

/** The whole check. Returns the exit code. */
export function prePush(io: PrePushIo): number {
  const limits = { ...LIMITS, ...io.limits };
  const started = (io.now ?? Date.now)();
  const stateFile = io.env.OPENHUB_PUSH_CHECK;
  if (!stateFile) return 0;
  let state: PushCheckState;
  try {
    state = parsePushCheckState(fs.readFileSync(stateFile, 'utf8'));
  } catch {
    return 0;
  }
  if (!state.check) return 0;
  const { shas: all, unknown } = outgoing(io, limits.commits);
  if (unknown) io.err(`OpenHub: the secret check could not work out the commits of ${unknown === 1 ? 'one branch' : `${unknown} branches`} in this push; ${unknown === 1 ? 'it was' : 'they were'} not checked.\n`);
  if (!all.length) return 0;
  const shas = all.slice(0, limits.commits);
  const over = all.length > shas.length;

  for (const name of ['betterleaks', 'gitleaks']) {
    const file = onPath(name, io.env);
    if (!file) continue;
    const res = runScanner(name, file, shas, io, limits.scannerMs);
    if (!res) continue;
    const lim: ScanLimits | undefined = over ? { commits: shas.length, scanned: shas.length, more: true } : undefined;
    if (res.found) {
      io.err(scannerBlockMessage(name, res.output, lim));
      return BLOCKED;
    }
    const partial = lim && partialLine(lim);
    if (partial) io.err(partial + '\n');
    return 0;
  }

  const own = ownScan(shas, state, io, limits, started);
  const lim: ScanLimits = { commits: shas.length, scanned: own.scanned, more: over, why: own.why };
  if (own.findings.length) {
    io.err(blockMessage(own.findings, lim));
    return BLOCKED;
  }
  const partial = partialLine(lim);
  if (partial) io.err(partial + '\n');
  return 0;
}

function main(): void {
  try {
    process.exitCode = prePush({ args: process.argv.slice(2), stdin: fs.readFileSync(0, 'utf8'), env: process.env, err: (t) => process.stderr.write(t) });
  } catch (err) {
    // Never block a push because the check itself failed.
    process.stderr.write(`OpenHub: the secret check before this push could not run (${err instanceof Error ? err.message : String(err)}), so the push goes on unchecked.\n`);
    process.exitCode = 0;
  }
}

if (typeof require !== 'undefined' && typeof module !== 'undefined' && require.main === module) main();
