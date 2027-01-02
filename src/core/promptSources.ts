import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { McpServerConfig } from '../mcp/manager';
import type { EngineId } from '../shared/types';
import { skillDescription, skillName } from './skillInstaller';

/**
 * Where each engine finds what it sends before the first message: instruction files, installed
 * skills and MCP servers. Used to say how large they are ("What is slowing my replies"). Only
 * reads; a file an engine reads and this list does not know counts as the engine's own part.
 */

export interface InstructionFile {
  path: string;
  /** Characters the engine sends of it. */
  chars: number;
  /** In the user's home rather than in the project. */
  personal: boolean;
}

export interface InstalledSkill {
  name: string;
  /** The folder's own name, by which Claude Code knows the skill. */
  folder: string;
  description: string;
  /** Only the user can start it, so Claude Code does not list it. */
  manual: boolean;
}

/** Codex reads at most this much of a project's AGENTS.md files (`project_doc_max_bytes`). */
const CODEX_DOC_CHARS = 32 * 1024;

export const homeOf = (env: NodeJS.ProcessEnv): string => env.HOME || env.USERPROFILE || os.homedir();
export const claudeDir = (env: NodeJS.ProcessEnv): string => env.CLAUDE_CONFIG_DIR || path.join(homeOf(env), '.claude');
const codexDir = (env: NodeJS.ProcessEnv): string => env.CODEX_HOME || path.join(homeOf(env), '.codex');
const opencodeDir = (env: NodeJS.ProcessEnv): string => path.join(env.XDG_CONFIG_HOME || path.join(homeOf(env), '.config'), 'opencode');
const read = (file: string): Promise<string | undefined> => fs.readFile(file, 'utf8').then((t) => (t.trim() ? t : undefined), () => undefined);

/** `cwd` and the folders above it, nearest first: up to the git repository's own, or to the disk's when `all`. */
async function upward(cwd: string, all = false): Promise<string[]> {
  const out: string[] = [];
  for (let dir = path.resolve(cwd); ; dir = path.dirname(dir)) {
    out.push(dir);
    if (!all && (await fs.stat(path.join(dir, '.git')).then(() => true, () => false))) return out;
    if (path.dirname(dir) === dir) return all ? out : [path.resolve(cwd)];
  }
}

/** The instruction files the engine reads for a chat in `cwd`, the project's first. */
export async function instructionFiles(engine: EngineId, cwd: string | undefined, env: NodeJS.ProcessEnv): Promise<InstructionFile[]> {
  const out: InstructionFile[] = [];
  const add = async (file: string, personal: boolean, max = Infinity): Promise<number> => {
    if (out.some((f) => f.path === file)) return 0;
    const text = await read(file);
    if (!text) return 0;
    const chars = Math.min(text.length, max);
    if (chars > 0) out.push({ path: file, chars, personal });
    return chars;
  };
  if (engine === 'claude-code') {
    for (const dir of cwd ? await upward(cwd, true) : []) for (const f of ['CLAUDE.md', path.join('.claude', 'CLAUDE.md'), 'CLAUDE.local.md']) await add(path.join(dir, f), false);
    await add(path.join(claudeDir(env), 'CLAUDE.md'), true);
  } else if (engine === 'codex') {
    let left = CODEX_DOC_CHARS;
    for (const dir of cwd ? (await upward(cwd)).reverse() : []) {
      for (const f of ['AGENTS.override.md', 'AGENTS.md']) {
        const n = await add(path.join(dir, f), false, left);
        left -= n;
        if (n) break;
      }
    }
    for (const f of ['AGENTS.override.md', 'AGENTS.md']) if (await add(path.join(codexDir(env), f), true)) break;
  } else if (engine === 'grok') {
    for (const dir of cwd ? await upward(cwd) : []) for (const f of ['AGENTS.md', 'CLAUDE.md']) await add(path.join(dir, f), false);
    await add(path.join(env.GROK_HOME || path.join(homeOf(env), '.grok'), 'AGENTS.md'), true);
  } else if (engine === 'opencode') {
    const dirs = cwd ? await upward(cwd) : [];
    // The first name that exists anywhere on the way up is the one that counts.
    for (const f of ['AGENTS.md', 'CLAUDE.md']) {
      let found = 0;
      for (const dir of dirs) found += await add(path.join(dir, f), false);
      if (found) break;
    }
    if (!(await add(path.join(opencodeDir(env), 'AGENTS.md'), true))) await add(path.join(claudeDir(env), 'CLAUDE.md'), true);
  }
  return out;
}

/** The skills the user or the project installed for an engine (not the ones that come with it), each name once. */
export async function installedSkills(engine: EngineId, cwd: string | undefined, env: NodeJS.ProcessEnv): Promise<InstalledSkill[]> {
  const home = homeOf(env);
  const project = cwd ? await upward(cwd) : [];
  const inProject = (...dirs: string[]) => project.flatMap((p) => dirs.map((d) => path.join(p, ...d.split('/'))));
  const agents = path.join(home, '.agents', 'skills');
  const roots: Record<EngineId, string[]> = {
    'claude-code': [...inProject('.claude/skills'), path.join(claudeDir(env), 'skills')],
    codex: [...inProject('.agents/skills'), agents, path.join(codexDir(env), 'skills')],
    grok: [...inProject('.grok/skills', '.agents/skills'), path.join(home, '.grok', 'skills'), agents],
    opencode: [...inProject('.opencode/skills', '.opencode/skill', '.claude/skills', '.agents/skills'), path.join(opencodeDir(env), 'skills'), path.join(opencodeDir(env), 'skill'), path.join(claudeDir(env), 'skills'), agents],
    // These two get OpenHub's own list (`skillLoader.ts`), which looks in the project folder itself.
    direct: [...(cwd ? [path.join(cwd, '.agents', 'skills')] : []), agents],
    'vscode-lm': [...(cwd ? [path.join(cwd, '.agents', 'skills')] : []), agents],
  };
  const out: InstalledSkill[] = [];
  for (const root of roots[engine]) {
    for (const folder of (await fs.readdir(root).catch(() => [] as string[])).sort()) {
      if (folder.startsWith('.')) continue;
      const md = await read(path.join(root, folder, 'SKILL.md'));
      if (!md) continue;
      const name = skillName(md) ?? folder;
      if (out.some((s) => s.name === name)) continue;
      out.push({ name, folder, description: skillDescription(md) ?? '', manual: /^disable-model-invocation:\s*true\s*$/m.test(md.split(/\r?\n---/)[0] ?? '') });
    }
  }
  return out;
}

/** Whether Claude Code sends only the names of MCP tools and looks the rest up when needed (its default). */
export async function claudeToolSearch(cwd: string | undefined, env: NodeJS.ProcessEnv): Promise<boolean> {
  const files = [...(cwd ? [path.join(cwd, '.claude', 'settings.local.json'), path.join(cwd, '.claude', 'settings.json')] : []), path.join(claudeDir(env), 'settings.json')];
  for (const f of files) {
    try {
      const v = (JSON.parse((await read(f)) ?? '{}') as { env?: Record<string, unknown> }).env?.ENABLE_TOOL_SEARCH;
      if (v !== undefined) return !/^(false|0|no|off)$/i.test(String(v));
    } catch {
      /* not JSON: Claude Code does not read it either */
    }
  }
  return !/^(false|0|no|off)$/i.test(env.ENABLE_TOOL_SEARCH ?? '');
}

/* ---------------------------------------------------- MCP server definitions */

type Raw = Record<string, unknown>;
const strings = (v: unknown): Record<string, string> | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.entries(v as Raw).filter(([, x]) => x !== null && x !== undefined).map(([k, x]) => [k, String(x)])) : undefined);
const list = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** `.mcp.json` and `~/.claude.json` entries, with Claude Code's `${NAME}` and `${NAME:-default}` filled in. */
export function claudeMcpConfigs(defs: Record<string, Raw>, env: NodeJS.ProcessEnv): Record<string, McpServerConfig> {
  const fill = (v: string) => v.replace(/\$\{([A-Za-z_][A-Za-z0-9_]*)(?::-([^}]*))?\}/g, (_, name: string, other?: string) => env[name] ?? other ?? '');
  const map = (o: Record<string, string> | undefined) => o && Object.fromEntries(Object.entries(o).map(([k, v]) => [k, fill(v)]));
  return Object.fromEntries(
    Object.entries(defs).map(([name, d]) => [name, typeof d.url === 'string' ? { url: fill(d.url), headers: map(strings(d.headers)) } : { command: fill(String(d.command ?? '')), args: list(d.args).map(fill), env: map(strings(d.env)) }]),
  );
}

/** What `codex mcp list --json` printed. */
export function codexMcpConfigs(stdout: string, env: NodeJS.ProcessEnv): Record<string, McpServerConfig> | undefined {
  const start = stdout.indexOf('[');
  if (start < 0) return undefined;
  let servers: { name?: string; transport?: Raw }[];
  try {
    servers = JSON.parse(stdout.slice(start)) as typeof servers;
  } catch {
    return undefined;
  }
  const out: Record<string, McpServerConfig> = {};
  for (const s of servers) {
    const t = s.transport;
    if (!s.name || !t) continue;
    if (typeof t.url === 'string') {
      const token = typeof t.bearer_token_env_var === 'string' ? env[t.bearer_token_env_var] : undefined;
      const fromEnv = Object.fromEntries(Object.entries(strings(t.env_http_headers) ?? {}).map(([k, v]) => [k, env[v] ?? '']));
      out[s.name] = { url: t.url, headers: { ...strings(t.http_headers), ...fromEnv, ...(token ? { Authorization: `Bearer ${token}` } : {}) } };
    } else {
      const passed = Object.fromEntries(list(t.env_vars).filter((k) => env[k]).map((k) => [k, env[k]!]));
      out[s.name] = { command: String(t.command ?? ''), args: list(t.args), env: { ...passed, ...strings(t.env) }, ...(typeof t.cwd === 'string' ? { cwd: t.cwd } : {}) };
    }
  }
  return out;
}

/** The `mcp` part of opencode's own (merged) configuration. */
export function opencodeMcpConfigs(mcp: unknown): Record<string, McpServerConfig> {
  const out: Record<string, McpServerConfig> = {};
  for (const [name, raw] of Object.entries((mcp && typeof mcp === 'object' ? mcp : {}) as Record<string, Raw>)) {
    if (!raw || typeof raw !== 'object') continue;
    if (typeof raw.url === 'string') out[name] = { url: raw.url, headers: strings(raw.headers) };
    else if (Array.isArray(raw.command) && raw.command.length) out[name] = { command: String(raw.command[0]), args: list(raw.command.slice(1)), env: strings(raw.environment) };
  }
  return out;
}
