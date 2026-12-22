import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { atomicWrite } from './atomicFile';
import type { Logger } from './engine';
import { findExecutable, runCapture } from './process';

/** Which snapshots were taken lately, one `<time> <tree>` per line, beside the snapshots. */
const RECENT = 'openhub-recent';
/** Its time says when the folder was last cleaned. */
const CLEANED = 'openhub-cleaned';
const REFS = 'refs/openhub/keep/';
const DAY = 86_400_000;
/** Nothing younger than this is ever removed, whether or not something is known to need it. */
export const KEEP_DAYS = 14;
const EVERY_MS = 7 * DAY;
const TREE = /^[0-9a-f]{40,64}$/;

/** A snapshot was taken: a turn may be about to start from it, before anything else says so. */
export function noteSnapshot(dir: string, tree: string): void {
  void fs.appendFile(path.join(dir, RECENT), `${Date.now()} ${tree}\n`).catch(() => undefined);
}

/**
 * Every snapshot a saved list of changes still names, so every one an offered Undo, a diff or the
 * note about the user's own edits needs. Undefined when one list could not be read: then nothing
 * may be removed. Lists of sessions OpenHub itself has deleted (after `sessions.keepDays`) are taken away.
 */
export async function neededTrees(storageDir: string): Promise<Set<string> | undefined> {
  const need = new Set<string>();
  const root = path.join(storageDir, 'changes');
  for (const engine of await fs.readdir(root).catch(() => [] as string[])) {
    const names = (await fs.readdir(path.join(root, engine)).catch(() => [] as string[])).filter((n) => n.endsWith('.json'));
    // Read after the lists: a session is always in its index before anything changed in it.
    const kept = await sessionFiles(storageDir, engine);
    for (const name of names) {
      const file = path.join(root, engine, name);
      if (kept && !kept.has(name)) {
        await fs.rm(file, { force: true }).catch(() => undefined);
        continue;
      }
      try {
        // Whatever looks like a snapshot counts, wherever it stands.
        const text = await fs.readFile(file, 'utf8');
        JSON.parse(text);
        for (const [, tree] of text.matchAll(/"([0-9a-f]{40,64})"/g)) need.add(tree);
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') continue;
        return undefined;
      }
    }
  }
  return need;
}

/** File names of the sessions OpenHub keeps for an engine; undefined for an engine that keeps its own (opencode), or an unreadable index. */
async function sessionFiles(storageDir: string, engine: string): Promise<Set<string> | undefined> {
  try {
    const raw = JSON.parse(await fs.readFile(path.join(storageDir, 'sessions', engine, 'index.json'), 'utf8')) as { sessions?: { info?: { id?: string } }[] };
    if (!Array.isArray(raw.sessions)) return undefined;
    return new Set(raw.sessions.map((s) => `${String(s.info?.id).replace(/[^A-Za-z0-9._-]/g, '_')}.json`));
  } catch {
    return undefined;
  }
}

/**
 * Remove what no Undo needs from a folder's snapshots (`dir`, a private git repository), at most
 * once a week. The needed ones, and all of the last two weeks, get a ref each; git then removes
 * only what neither a ref nor the current index reaches and what is older than two weeks. Any
 * doubt on the way ends it with nothing removed. Resolves to whether it ran.
 */
export async function cleanSnapshots(options: { storageDir: string; dir: string; log: Logger; git?: string; now?: number; force?: boolean }): Promise<boolean> {
  const { dir, log } = options;
  const now = options.now ?? Date.now();
  const stamp = path.join(dir, CLEANED);
  const st = await fs.stat(path.join(dir, 'HEAD')).catch(() => undefined);
  if (!st) return false;
  const last = await fs.stat(stamp).catch(() => undefined);
  // Before the first one: snapshots of versions that did not note what they took must have aged.
  if (!last) {
    await fs.writeFile(stamp, '');
    if (!options.force) return false;
  } else if (!options.force && now - last.mtimeMs < EVERY_MS) return false;

  const git = options.git ?? (await findExecutable('git'));
  if (!git) return false;
  const env: NodeJS.ProcessEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.toUpperCase().startsWith('GIT_')));
  const run = async (args: string[], input?: string): Promise<string | undefined> => {
    const r = await runCapture(git, ['--git-dir', dir, ...args], { env, cwd: dir, input, timeoutMs: 5 * 60_000 });
    if (r.code === 0) return r.stdout;
    log.warn(`Snapshots: cleaning up stopped, nothing was removed (git ${args[0]}: ${r.stderr.trim().slice(0, 200)})`);
    return undefined;
  };

  const need = await neededTrees(options.storageDir);
  if (!need) return false;
  const lines = (await fs.readFile(path.join(dir, RECENT), 'utf8').catch(() => '')).split('\n').filter((l) => now - Number(l.split(' ')[0]) < KEEP_DAYS * DAY && TREE.test(l.split(' ')[1] ?? ''));
  for (const l of lines) need.add(l.split(' ')[1]);

  // Trees of other folders' snapshots are not in this repository.
  const checked = await run(['cat-file', '--batch-check=%(objectname) %(objecttype)'], [...need].join('\n') + '\n');
  const refs = await run(['for-each-ref', '--format=%(refname)', REFS]);
  if (checked === undefined || refs === undefined) return false;
  const here = new Set(checked.split(/\r?\n/).filter((l) => l.endsWith(' tree')).map((l) => l.split(' ')[0]));
  const had = new Set(refs.split(/\r?\n/).filter(Boolean).map((r) => r.slice(REFS.length)));
  const change = [...[...here].filter((t) => !had.has(t)).map((t) => `update ${REFS}${t} ${t}`), ...[...had].filter((t) => !here.has(t)).map((t) => `delete ${REFS}${t}`)];
  if (change.length && (await run(['update-ref', '--stdin'], `${change.join('\n')}\n`)) === undefined) return false;
  if ((await run(['pack-refs', '--all'])) === undefined) return false;
  if ((await run(['prune', `--expire=${KEEP_DAYS}.days.ago`])) === undefined) return false;
  // Rewritten only when it has got long: another window may be adding a line.
  if (((await fs.stat(path.join(dir, RECENT)).catch(() => undefined))?.size ?? 0) > 256 * 1024) await atomicWrite(path.join(dir, RECENT), `${lines.join('\n')}\n`).catch(() => undefined);
  await fs.utimes(stamp, new Date(now), new Date(now)).catch(() => undefined);
  return true;
}
