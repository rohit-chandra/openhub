import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { LESSON_CHARS, cleanLesson } from '../shared/lessons';
import type { ClaudeNoteKind } from '../shared/lessons';
import { findExecutable, runCapture } from './process';
import { claudeDir, homeOf } from './promptSources';

/**
 * The notes Claude Code writes for itself about a project ("auto memory"): one Markdown file each,
 * with its kind in the front matter (https://code.claude.com/docs/en/memory). Only read, and only
 * while the user looks at the memory or sends a message with a note that was taken over.
 */
export interface ClaudeNote {
  /** The file's name, by which a note is known. */
  id: string;
  kind: ClaudeNoteKind;
  text: string;
  at: number;
}

const KINDS: ClaudeNoteKind[] = ['feedback', 'user', 'project', 'reference'];
const MAX_FILES = 200;
const MAX_BYTES = 64 * 1024;

async function userSettings(env: NodeJS.ProcessEnv): Promise<Record<string, unknown>> {
  try {
    const v: unknown = JSON.parse(await fs.readFile(path.join(claudeDir(env), 'settings.json'), 'utf8'));
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

/** Whether Claude Code reads its notes at all, as far as the user's own settings say. */
export async function claudeReadsNotes(env: NodeJS.ProcessEnv): Promise<boolean> {
  return env.CLAUDE_CODE_DISABLE_AUTO_MEMORY !== '1' && (await userSettings(env)).autoMemoryEnabled !== false;
}

/**
 * Where a project's notes may be. A folder named in the user's own settings counts; one that a
 * project's settings name does not: a repository must not say which files OpenHub reads. All
 * worktrees and folders of a repository share the notes of its main folder.
 */
export async function noteFolders(cwd: string, env: NodeJS.ProcessEnv): Promise<string[]> {
  const own = (await userSettings(env)).autoMemoryDirectory;
  if (typeof own === 'string' && own) {
    const dir = /^~[\\/]/.test(own) ? path.join(homeOf(env), own.slice(2)) : own;
    return path.isAbsolute(dir) ? [dir] : [];
  }
  const projects = path.join(claudeDir(env), 'projects');
  if (env.CLAUDE_CONFIG_DIR && env.CLAUDE_CODE_PROJECT_DIR_NAME) return [path.join(projects, path.basename(env.CLAUDE_CODE_PROJECT_DIR_NAME), 'memory')];
  let root = cwd;
  const git = await findExecutable('git').catch(() => undefined);
  if (git) {
    const r = await runCapture(git, ['rev-parse', '--git-common-dir'], { cwd, timeoutMs: 5_000 }).catch(() => undefined);
    const common = r?.code === 0 ? path.resolve(cwd, r.stdout.trim()) : '';
    if (path.basename(common) === '.git') root = path.dirname(common);
  }
  // As VS Code has the folder, and with links and Windows' short names resolved.
  const real = await fs.realpath(root).catch(() => root);
  return [...new Set([root, real])].map((p) => path.join(projects, p.replace(/[^a-zA-Z0-9]/g, '-'), 'memory'));
}

/** The rule of a note: its first paragraph; what follows says why. */
export function readClaudeNote(id: string, md: string, at: number): ClaudeNote | undefined {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n([\s\S]*))?$/.exec(md);
  if (!m) return undefined;
  const field = (name: string): string => (new RegExp(`^[ \\t]*${name}:[ \\t]*(.+)$`, 'm').exec(m[1])?.[1] ?? '').trim().replace(/^(["'])(.*)\1$/, '$2');
  const kind = KINDS.find((k) => k === field('type'));
  if (!kind) return undefined;
  const plain = (t: string): string => t.replace(/\[\[([^\]]+)\]\]/g, '$1').replace(/\*\*|__/g, '').replace(/^#+\s*/gm, '').replace(/\s+/g, ' ').trim();
  const first = plain((m[2] ?? '').trim().split(/\r?\n\s*\r?\n|\r?\n(?=\s*(?:[-*]|\*\*(?:Why|How)\b))/)[0] ?? '');
  const said = plain(field('description'));
  const text = first && first.length <= LESSON_CHARS ? first : said && said.length <= LESSON_CHARS ? said : first || said;
  const clean = cleanLesson(text);
  if (!clean) return undefined;
  const modified = Date.parse(field('modified'));
  return { id, kind, text: clean, at: Number.isFinite(modified) ? modified : at };
}

export async function claudeNotes(cwd: string, env: NodeJS.ProcessEnv): Promise<ClaudeNote[]> {
  const out: ClaudeNote[] = [];
  for (const dir of await noteFolders(cwd, env)) {
    const names = (await fs.readdir(dir, { withFileTypes: true }).catch(() => [])).filter((f) => f.isFile() && /\.md$/i.test(f.name) && f.name !== 'MEMORY.md').map((f) => f.name).sort();
    for (const name of names.slice(0, MAX_FILES)) {
      if (out.some((n) => n.id === name)) continue;
      const file = path.join(dir, name);
      try {
        const st = await fs.stat(file);
        if (st.size > MAX_BYTES) continue;
        const note = readClaudeNote(name, await fs.readFile(file, 'utf8'), st.mtimeMs);
        if (note) out.push(note);
      } catch {
        /* gone meanwhile, or not readable: the others count */
      }
    }
  }
  return out.sort((a, b) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.at - a.at);
}
