import { execFileSync } from 'node:child_process';
import { appendFileSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { killTree, spawnCli } from '../../src/core/process';
import { sleep } from './context';
import type { TestContext } from './context';

/**
 * The other program that has a session open: the CLI's own screen in a real terminal (tmux), or,
 * where there is no tmux, a process of the same CLI that holds the session the way its screen does.
 */

export const tmux = (() => {
  if (process.platform === 'win32') return false;
  try {
    execFileSync('tmux', ['-V'], { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
})();

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

export class Terminal {
  private static count = 0;
  private readonly name = `openhub-test-${process.pid}-${++Terminal.count}`;
  constructor(bin: string, args: string[], cwd: string, env: NodeJS.ProcessEnv) {
    // The environment goes through a file: tmux starts programs with its server's own.
    const file = path.join(path.dirname(cwd), `terminal-${this.name}.sh`);
    writeFileSync(file, `${Object.entries(env).filter(([k, v]) => v !== undefined && /^[A-Za-z_]\w*$/.test(k) && !/^(TMUX|TERM)/.test(k)).map(([k, v]) => `export ${k}=${quote(v!)}`).join('\n')}\nexport TERM=xterm-256color\ncd ${quote(cwd)}\n${[bin, ...args].map(quote).join(' ')}\n`);
    this.tmux('new-session', '-d', '-x', '110', '-y', '35', `env -i bash ${quote(file)}`);
  }
  private tmux(...args: string[]): string {
    return execFileSync('tmux', ['-L', this.name, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  }
  screen(): string {
    try {
      return this.tmux('capture-pane', '-p', '-S', '-300');
    } catch {
      return '';
    }
  }
  async see(text: string, ms = 40_000): Promise<void> {
    const end = Date.now() + ms;
    while (!this.screen().includes(text)) {
      if (Date.now() > end) throw new Error(`The terminal never showed ${JSON.stringify(text)}. It shows:\n${this.screen()}`);
      await sleep(150);
    }
  }
  /** Type a line and press Enter. */
  async say(text: string): Promise<void> {
    this.tmux('send-keys', '-l', text);
    await sleep(500);
    this.tmux('send-keys', 'Enter');
  }
  /** Close the terminal window. */
  close(): void {
    try {
      this.tmux('kill-server');
    } catch {
      /* it is closed already */
    }
  }
}

/** Another `codex app-server` that has the conversation loaded, as the one behind Codex's own screen has. Works on every system. */
export async function holdCodexThread(bin: string, ctx: TestContext, threadId: string): Promise<() => Promise<void>> {
  const child = spawnCli(bin, ['app-server', '-c', 'thread_unload_delay_secs=0'], { cwd: ctx.cwd()!, env: ctx.env! });
  let out = '';
  child.stdout.on('data', (d: Buffer) => (out += d.toString()));
  const ask = async (id: number, method: string, params: unknown) => {
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
    const end = Date.now() + 30_000;
    for (;;) {
      const line = out.split('\n').find((l) => l.startsWith('{') && l.endsWith('}') && (JSON.parse(l) as { id?: number }).id === id);
      if (line) {
        const answer = JSON.parse(line) as { error?: { message: string } };
        if (answer.error) throw new Error(answer.error.message);
        return;
      }
      if (Date.now() > end) throw new Error(`codex app-server did not answer ${method}: ${out.slice(-500)}`);
      await sleep(50);
    }
  };
  await ask(1, 'initialize', { clientInfo: { name: 'other_side', version: '1' }, capabilities: { experimentalApi: true } });
  child.stdin.write('{"jsonrpc":"2.0","method":"initialized"}\n');
  await ask(2, 'thread/resume', { threadId, excludeTurns: true });
  return async () => {
    const gone = new Promise<void>((r) => child.once('exit', () => r()));
    killTree(child);
    await gone;
  };
}

/** Another Claude Code that has the conversation open, without a screen. Works on every system. */
export function otherClaude(bin: string, ctx: TestContext, cliId: string): { say(text: string): void; out(): string; close(): Promise<void> } {
  const child = spawnCli(bin, ['-p', '--output-format', 'stream-json', '--input-format', 'stream-json', '--verbose', '--resume', cliId], { cwd: ctx.cwd()!, env: ctx.env! });
  let out = '';
  child.stdout.on('data', (d: Buffer) => (out += d.toString()));
  child.stderr.on('data', (d: Buffer) => (out += d.toString()));
  return {
    say: (text) => void child.stdin.write(`${JSON.stringify({ type: 'user', message: { role: 'user', content: text } })}\n`),
    out: () => out,
    close: async () => {
      const gone = new Promise<void>((r) => child.once('exit', () => r()));
      child.stdin.end();
      setTimeout(() => killTree(child), 5000).unref();
      await gone;
    },
  };
}

/** Let Codex's screen start in this folder without asking whether it is trusted. */
export function trustForCodex(ctx: TestContext): void {
  const config = path.join(ctx.env!.CODEX_HOME!, 'config.toml');
  if (!readFileSync(config, 'utf8').includes('trust_level')) appendFileSync(config, `\n[projects.${JSON.stringify(realpathSync(ctx.cwd()!))}]\ntrust_level = "trusted"\n`);
}

/**
 * Let Claude Code's screen start in this folder without its first-start questions. Call it before any
 * Claude Code runs with this home: it rewrites the whole file several times during a reply, from what
 * it read before, so what is added then can be gone a moment later.
 */
export function trustForClaude(ctx: TestContext): void {
  const file = path.join(ctx.env!.HOME!, '.claude.json');
  let known: Record<string, unknown> = {};
  try {
    known = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    /* it has not run yet */
  }
  const projects = { ...(known.projects as Record<string, unknown> | undefined) };
  for (const dir of new Set([ctx.cwd()!, realpathSync(ctx.cwd()!)])) projects[dir] = { ...(projects[dir] as object | undefined), hasTrustDialogAccepted: true };
  writeFileSync(file, JSON.stringify({ ...known, hasCompletedOnboarding: true, theme: 'dark', customApiKeyResponses: { approved: ['sk-mock'], rejected: [] }, projects }));
}
