import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ElsewhereProgram } from '../../shared/elsewhere';

/**
 * The sessions Claude Code has open right now, in any program. Each running Claude Code keeps a
 * small file about itself, `~/.claude/sessions/<pid>.json` (seen with 2.1.357), with the session
 * it has open and whether it is working. It removes the file when it ends; one that crashed leaves
 * it, so the process is checked too. Only these files are read, never the keys beside them.
 */
export interface OpenClaude {
  cliId: string;
  pid: number;
  busy: boolean;
  since: number | undefined;
  /** Undefined for a process without a screen (`claude -p`, the SDK): OpenHub's own are like that. */
  by: ElsewhereProgram | undefined;
}

const PROGRAMS: Record<string, ElsewhereProgram> = { cli: 'terminal', 'claude-desktop': 'desktop', 'claude-vscode': 'extension' };

export interface ProcessCheck {
  platform: string;
  alive(pid: number): boolean;
  /** Linux: when the process started, in the clock ticks Claude Code writes down, and its process namespace. */
  startOf(pid: number): Promise<string | undefined>;
  namespace(): Promise<string | undefined>;
}

export const processes: ProcessCheck = {
  platform: process.platform,
  alive: (pid) => {
    try {
      process.kill(pid, 0);
      return true;
    } catch (err) {
      // Running as another user: it is there.
      return (err as NodeJS.ErrnoException).code === 'EPERM';
    }
  },
  startOf: async (pid) => {
    const stat = await fs.readFile(`/proc/${pid}/stat`, 'utf8').catch(() => undefined);
    // The program's name is in brackets and may hold anything: the fields are counted after it.
    return stat?.slice(stat.lastIndexOf(')') + 2).split(' ')[19];
  },
  namespace: () => fs.readlink('/proc/self/ns/pid').catch(() => undefined),
};

/** What one file says, or undefined when it says nothing useful. */
export function parseOpenClaude(text: string): (OpenClaude & { procStart?: string; domain?: string }) | undefined {
  let j: Record<string, unknown>;
  try {
    j = JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
  if (!j || typeof j.sessionId !== 'string' || !Number.isInteger(j.pid) || (j.pid as number) <= 0) return undefined;
  const entry = typeof j.entrypoint === 'string' ? j.entrypoint : '';
  return {
    cliId: j.sessionId,
    pid: j.pid as number,
    busy: j.status === 'busy',
    since: typeof j.statusUpdatedAt === 'number' ? j.statusUpdatedAt : typeof j.startedAt === 'number' ? j.startedAt : undefined,
    by: PROGRAMS[entry] ?? (/^sdk|^mcp/.test(entry) ? undefined : 'other'),
    procStart: j.procStart === undefined ? undefined : String(j.procStart),
    domain: typeof j.pidDomain === 'string' ? j.pidDomain : undefined,
  };
}

export async function openClaudes(home: string, ownPids: ReadonlySet<number>, check: ProcessCheck = processes): Promise<OpenClaude[]> {
  const dir = path.join(home, 'sessions');
  const files = (await fs.readdir(dir).catch(() => [] as string[])).filter((f) => /^\d+\.json$/.test(f));
  if (!files.length) return [];
  const linux = check.platform === 'linux';
  const namespace = linux ? await check.namespace() : undefined;
  const found = await Promise.all(
    files.map(async (f): Promise<OpenClaude | undefined> => {
      const at = parseOpenClaude(await fs.readFile(path.join(dir, f), 'utf8').catch(() => ''));
      if (!at || ownPids.has(at.pid)) return undefined;
      // A home shared with a container or another machine: its process numbers mean nothing here.
      if (namespace && at.domain?.startsWith('linux:') && !at.domain.endsWith(namespace)) return undefined;
      if (!check.alive(at.pid)) return undefined;
      // The number was given to another process after a crash.
      if (linux && at.procStart && /^\d+$/.test(at.procStart)) {
        const start = await check.startOf(at.pid);
        if (start && start !== at.procStart) return undefined;
      }
      return { cliId: at.cliId, pid: at.pid, busy: at.busy, since: at.since, by: at.by };
    }),
  );
  return found.filter((x): x is OpenClaude => !!x);
}
