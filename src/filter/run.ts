import { spawn } from 'node:child_process';
import type { Readable, Stream } from 'node:stream';
import * as http from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { KnownSecrets } from '../core/knownSecrets';
import type { OutputOptions } from '../shared/secretOutput';
import type { SecretMatch } from '../shared/secretScan';
import { FILTER_ENV, readFilterState } from './state';
import { MaskedStream } from './stream';

/**
 * The output filter (bundled as `dist/outputFilter.js`, run by the editor's own Node through a small
 * sh script): starts an agent's command in its shell and passes on what it prints with every
 * secret masked, as it comes, whether the command succeeds or fails. It works alone: a sandbox may
 * keep it from every connection, so it reads one state file and asks nobody.
 *
 * `outputFilter.js <shell or "-"> <command>`
 */

/** Let OpenHub know which values were masked, so it finds them again without a label around them. In a sandbox without a network nobody answers, and nothing waits for it. */
function tell(address: string | undefined, found: SecretMatch[]): Promise<void> {
  if (!address || !found.length) return Promise.resolve();
  const body = JSON.stringify({ found: found.slice(0, 50).map((m) => ({ kind: m.kind, name: m.name, value: m.value })) });
  return new Promise((resolve) => {
    const req = http.request(`${address}/seen`, { method: 'POST', timeout: 300, headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(body) } }, (res) => {
      res.resume();
      res.on('end', () => resolve());
    });
    req.on('timeout', () => req.destroy());
    req.on('error', () => resolve());
    req.end(body);
  });
}

/** How long the last, unfinished line is held back. */
const IDLE_MS = 150;

export function shellFor(named: string, env: NodeJS.ProcessEnv): string {
  if (named && named !== '-') return named;
  const own = env.CLAUDE_CODE_SHELL || env.SHELL || '';
  return /(?:^|[\\/])(?:bash|zsh)(?:\.exe)?$/.test(own) ? own : 'bash';
}

function handOver(pipe: Readable): void {
  if (process.platform === 'win32') return;
  try {
    pipe.pause();
    spawn('cat', [], { stdio: [pipe as unknown as Stream, 'ignore', 'ignore'], detached: true }).on('error', () => undefined).unref();
  } catch {
    /* what is left writes into nothing */
  }
}

export function run(argv: string[], env: NodeJS.ProcessEnv = process.env): void {
  const [named = '-', ...words] = argv;
  const command = words.join(' ');
  const state = readFilterState(env[FILTER_ENV]);
  const child_env = { ...env };
  delete child_env.ELECTRON_RUN_AS_NODE;
  const plain = !state?.check;
  const child = spawn(shellFor(named, env), ['-c', command], { env: child_env, stdio: plain ? 'inherit' : ['inherit', 'pipe', 'pipe'], windowsHide: true });
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) process.on(s, () => child.kill(s));
  const leave = (code: number | null, signal: NodeJS.Signals | null) => {
    process.exitCode = signal ? 128 + (os.constants.signals[signal] ?? 0) : (code ?? 1);
  };
  child.on('error', (err) => {
    process.stderr.write(`OpenHub could not start the shell: ${err.message}\n`);
    process.exitCode = 127;
  });
  if (plain) return void child.on('exit', leave);
  const known = new KnownSecrets({}).read([process.cwd()]);
  const seen = new Map<string, SecretMatch>();
  const options: OutputOptions = { key: state!.key, extraPatterns: state!.extraPatterns, ignore: state!.ignore, allowed: state!.allowed, known };
  for (const [from, to] of [
    [child.stdout!, process.stdout],
    [child.stderr!, process.stderr],
  ] as const) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const masked = new MaskedStream(options, (d) => {
      if (!to.write(d)) {
        from.pause();
        to.once('drain', () => from.resume());
      }
    }, (m) => seen.set(m.value, m));
    to.on('error', () => child.kill());
    from.on('data', (d: Buffer) => {
      clearTimeout(timer);
      masked.push(d);
      if (masked.waiting) timer = setTimeout(() => masked.flush(), IDLE_MS);
    });
    from.on('end', () => {
      clearTimeout(timer);
      masked.end();
    });
  }
  // `exit`, not `close`: a server the command left running keeps the pipes, and the command is over all the same.
  child.on('exit', (code, signal) => {
    leave(code, signal);
    const pipes = [child.stdout!, child.stderr!];
    let finished = false;
    const finish = () => {
      if (finished) return;
      finished = true;
      clearTimeout(cap);
      void tell(env.OPENHUB_CHECK_URL, [...seen.values()]).then(() => process.stdout.write('', () => process.stderr.write('', () => process.exit())));
    };
    const cap = setTimeout(() => {
      // Something the command left running still writes there: it would end with the pipe. Another process empties it from now on.
      for (const p of pipes) if (!p.readableEnded) handOver(p);
      finish();
    }, 400);
    const look = () => pipes.every((p) => p.readableEnded) && finish();
    for (const p of pipes) p.once('end', () => setImmediate(look));
    look();
  });
}

if (path.basename(process.argv[1] ?? '') === 'outputFilter.js') run(process.argv.slice(2));
