import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { CliSession, CliTranscript } from '../../core/localEngine';
import { Conversation, eachLine, samePath, spellings, titleOf as shorten } from './cliHistory';
import { pooled } from './headCache';
import { grokOutput, grokTool, obj } from '../../shared/grokTools';

/**
 * The conversations Grok keeps itself (`~/.grok/sessions/<folder>/<id>/`): `summary.json` names one,
 * `updates.jsonl` holds what was said. Only read, never written.
 */
export function grokHome(env: NodeJS.ProcessEnv): string {
  return env.GROK_HOME || path.join(env.HOME ?? env.USERPROFILE ?? os.homedir(), '.grok');
}

const READ_WIDTH = 16;
/** Newest conversations looked at. */
const MAX_SESSIONS = 3000;

async function entry(dir: string): Promise<CliSession | undefined> {
  try {
    const file = path.join(dir, 'updates.jsonl');
    const [text, stat] = await Promise.all([fs.readFile(path.join(dir, 'summary.json'), 'utf8'), fs.stat(file)]);
    const s = JSON.parse(text) as { info?: { id?: string; cwd?: string }; session_summary?: string; generated_title?: string; title?: string; created_at?: string; num_messages?: number; parent_session_id?: string; session_kind?: string };
    const title = [s.title, s.generated_title, s.session_summary].find((t) => typeof t === 'string' && t.trim());
    // Without a message it was only opened. An agent's conversation belongs to the one that started it.
    if (!stat.size || !s.info?.id || !s.info.cwd || /subagent/i.test(s.session_kind ?? '')) return undefined;
    return { cliId: s.info.id, file, title: shorten(title ?? 'Grok session'), createdAt: Date.parse(String(s.created_at)) || stat.mtimeMs, updatedAt: stat.mtimeMs, size: stat.size, directory: s.info.cwd };
  } catch {
    return undefined;
  }
}

const decoded = (name: string): string | undefined => {
  try {
    return decodeURIComponent(name);
  } catch {
    return undefined;
  }
};

async function scan(env: NodeJS.ProcessEnv, want: (folder: string) => boolean): Promise<CliSession[]> {
  const root = path.join(grokHome(env), 'sessions');
  const names = async (d: string) => (await fs.readdir(d, { withFileTypes: true }).catch(() => [])).filter((e) => e.isDirectory()).map((e) => path.join(d, e.name));
  // A folder is named after the project, URL-encoded; a very long name is cut, and then the conversation says which project it is.
  const groups = (await names(root)).filter((d) => {
    const folder = decoded(path.basename(d));
    return !folder || folder === path.basename(d) || want(folder);
  });
  const dirs = (await pooled(groups, READ_WIDTH, names)).flat().sort((a, b) => (path.basename(a) < path.basename(b) ? 1 : -1)).slice(0, MAX_SESSIONS);
  const found = await pooled(dirs, READ_WIDTH, entry);
  return found.filter((c): c is CliSession => !!c && want(c.directory!)).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Grok's conversations of this project, newest first. */
export async function grokSessions(env: NodeJS.ProcessEnv, cwd: string | undefined): Promise<CliSession[]> {
  if (!cwd) return [];
  const folders = await spellings(cwd);
  return scan(env, (dir) => folders.some((f) => samePath(dir, f)));
}

export const grokAllSessions = (env: NodeJS.ProcessEnv): Promise<CliSession[]> => scan(env, () => true);

export async function grokSession(env: NodeJS.ProcessEnv, id: string, known?: string): Promise<CliSession | undefined> {
  if (known) return entry(path.dirname(known));
  return (await grokAllSessions(env)).find((s) => s.cliId === id);
}

/** What the user typed, without what Grok puts around it. */
function typed(text: string): string | undefined {
  const steered = /^The user sent a message while you were working:\s*<user_query>\s*([^]*?)\s*<\/user_query>/.exec(text);
  const t = (steered?.[1] ?? text).trim();
  return !t || /^<(?:system-reminder|user_info|git_status)\b/.test(t) ? undefined : t;
}

/** `updates.jsonl` (from byte `from` on) as chat messages. */
export async function readGrokSession(file: string, sessionId: string, from = 0): Promise<CliTranscript> {
  const conv = new Conversation(sessionId);
  const tools = new Map<string, string>();
  const own = path.basename(path.dirname(file));
  let model: string | undefined;
  const size = await eachLine(file, from, (line) => {
    if (!line) return;
    let e: { timestamp?: number; params?: { sessionId?: string; update?: Record<string, unknown> } };
    try {
      e = JSON.parse(line) as typeof e;
    } catch {
      return;
    }
    const u = e.params?.update;
    if (!u || (e.params?.sessionId && e.params.sessionId !== own)) return;
    const at = typeof e.timestamp === 'number' ? e.timestamp * 1000 : Date.now();
    const text = obj(u.content).text;
    if (u.sessionUpdate === 'user_message_chunk' && typeof text === 'string') {
      const m = obj(u._meta).modelId;
      if (typeof m === 'string') model = m;
      const said = typed(text);
      if (said) conv.user(said, at);
    } else if (u.sessionUpdate === 'agent_message_chunk' && typeof text === 'string') conv.text('text', text, at, model, 'grok');
    else if (u.sessionUpdate === 'agent_thought_chunk' && typeof text === 'string') conv.text('reasoning', text, at, model, 'grok');
    else if ((u.sessionUpdate === 'tool_call' || u.sessionUpdate === 'tool_call_update') && typeof u.toolCallId === 'string') {
      const name = obj(obj(u._meta)['x.ai/tool']).name;
      if (!tools.has(u.toolCallId) && typeof name === 'string') {
        const t = grokTool(name, u.rawInput);
        tools.set(u.toolCallId, name);
        conv.tool(u.toolCallId, t.tool, t.input, at, model, 'grok');
      }
      if (u.status === 'completed' || u.status === 'failed') conv.result(u.toolCallId, grokOutput(u.content, u.rawOutput), u.status === 'failed', at);
    }
  });
  return { messages: conv.messages, size };
}
