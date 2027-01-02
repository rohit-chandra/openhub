import { promises as fs } from 'node:fs';
import type { Dirent } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { slicer } from '../../core/atomicFile';
import { newId } from '../../core/ids';
import { toolImages } from '../../core/toolImages';
import type { CliSession, CliTranscript } from '../../core/localEngine';
import type { ChatMessage, Part, ToolImage, ToolPart } from '../../shared/types';
import { HeadCache, pooled } from './headCache';
import type { Head } from './headCache';

/**
 * The conversations Claude Code and Codex keep themselves, on this computer, for one project.
 *
 * A chat started here is run by the CLI, so the CLI saves it in its own place too
 * (`~/.claude/projects/<project>/<id>.jsonl`, `~/.codex/sessions/<date>/rollout-…-<id>.jsonl`) and
 * `claude --resume` / `codex resume` find it. This file is the other direction: reading what
 * the CLI saved, so a conversation started in a terminal shows up in the history here, and one
 * that was continued in a terminal shows the turns made there.
 *
 * Everything is read from the user's own files of the user account VS Code runs as. Nothing is
 * sent anywhere, and nothing here writes to the CLI's files.
 */

/** How much of a file's start is read to find its project, title and date. */
const HEAD_BYTES = 256 * 1024;
/** Newest Codex rollouts looked at; older ones are not listed. */
const MAX_CODEX_FILES = 3000;
const TITLE_CHARS = 60;

/** Most of these files say everything in their first few kilobytes: read that first, and on only while something is missing. */
const FIRST_BYTES = 32 * 1024;
/** Files read at once. */
const READ_WIDTH = 16;

/** What is known of the files already, kept between windows once an engine has said where (`rememberHeads`). */
export const heads = new HeadCache();
export const rememberHeads = (storageDir: string): void => heads.use(storageDir);

/**
 * The whole lines of a file's start (`HEAD_BYTES` of it), in pieces, for as long as `take` wants more.
 * A line that a piece cut off is given whole with the next one, and not at all at the very end.
 */
async function headLines(file: string, take: (line: string) => boolean): Promise<void> {
  const fh = await fs.open(file, 'r');
  try {
    let rest = Buffer.alloc(0);
    let at = 0;
    for (let want = FIRST_BYTES; at < HEAD_BYTES; want = HEAD_BYTES - at) {
      const buf = Buffer.alloc(want);
      const { bytesRead } = await fh.read(buf, 0, want, at);
      at += bytesRead;
      const ended = bytesRead < want;
      const text = Buffer.concat([rest, buf.subarray(0, bytesRead)]);
      const end = ended ? text.length : text.lastIndexOf(10) + 1;
      for (const line of text.subarray(0, end).toString('utf8').split('\n')) if (!take(line)) return;
      if (ended) return;
      rest = text.subarray(end);
    }
  } finally {
    await fh.close();
  }
}

function parse(line: string): Record<string, unknown> | undefined {
  try {
    const v = JSON.parse(line) as unknown;
    return v && typeof v === 'object' ? (v as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

export const titleOf = (text: string): string => {
  const one = text.replace(/\s+/g, ' ').trim();
  return one.length > TITLE_CHARS ? `${one.slice(0, TITLE_CHARS - 1)}…` : one;
};

/** Two spellings of one folder: Windows ignores letter case and takes either slash. */
export function samePath(a: string, b: string, platform: NodeJS.Platform = process.platform): boolean {
  const norm = (p: string) => {
    const s = p.replace(/[\\/]+$/, '');
    return platform === 'win32' ? s.replace(/\\/g, '/').toLowerCase() : s;
  };
  return norm(a) === norm(b);
}

/**
 * The spellings of the project folder a CLI may have written down: as VS Code has it, and with
 * links and short names resolved (macOS `/var` → `/private/var`, Windows `RUNNER~1`).
 */
export async function spellings(cwd: string): Promise<string[]> {
  const out = [cwd];
  try {
    // The promise API resolves through the operating system, which also expands Windows short names.
    const real = await fs.realpath(cwd);
    if (real !== cwd) out.push(real);
  } catch {
    /* a folder that is gone has one spelling */
  }
  return out;
}

/* ------------------------------------------------------------------ Claude Code */

/** Claude Code's folder name for a project: every character that is not a letter or digit becomes `-`. */
export function claudeProjectDir(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, '-');
}

export function claudeHome(env: NodeJS.ProcessEnv): string {
  return env.CLAUDE_CONFIG_DIR || path.join(env.HOME ?? env.USERPROFILE ?? os.homedir(), '.claude');
}

/** Text a person typed, as opposed to what Claude Code writes into the conversation itself. */
function claudeUserText(message: Record<string, unknown>): string | undefined {
  const content = message.content;
  const text =
    typeof content === 'string'
      ? content
      : Array.isArray(content)
        ? content
            .filter((b): b is { type: string; text: string } => !!b && typeof b === 'object' && (b as { type?: unknown }).type === 'text' && typeof (b as { text?: unknown }).text === 'string')
            .map((b) => b.text)
            .join('\n')
        : '';
  const t = text.trim();
  if (!t) return undefined;
  // Slash commands and their output, reminders, interruptions.
  if (/^<(command-name|command-message|local-command-stdout|local-command-stderr|local-command-caveat|system-reminder|task-notification|bash-input|bash-stdout|user-prompt-submit-hook)\b/.test(t)) return undefined;
  if (/^(Caveat: The messages below were generated by the user while running local commands|\[Request interrupted by user)/.test(t)) return undefined;
  return t;
}

async function claudeHead(file: string, stat: { mtimeMs: number; size: number }): Promise<Head> {
  const known = heads.get(file, stat);
  if (known) return known;
  const head: Head = { mtimeMs: stat.mtimeMs, size: stat.size, usable: false };
  await headLines(file, (line) => {
    // Once the project and the first message are known, only a title given later is still looked for.
    if (!line.includes('Title"') && ((head.usable && head.cwd) || (!line.includes('"message"') && !line.includes('"cwd"')))) return true;
    if (line.startsWith('{"type":"api-request')) return true;
    const e = parse(line);
    if (!e) return true;
    if (typeof e.customTitle === 'string' && e.customTitle) head.title = titleOf(e.customTitle);
    if (typeof e.aiTitle === 'string' && e.aiTitle && !head.title) head.title = titleOf(e.aiTitle);
    if (typeof e.cwd === 'string' && !head.cwd) head.cwd = e.cwd;
    const message = e.message as Record<string, unknown> | undefined;
    if (!head.usable && message?.role === 'user' && e.isSidechain !== true && e.isMeta !== true) {
      const text = claudeUserText(message);
      if (text) {
        head.usable = true;
        head.title ??= titleOf(text);
        head.createdAt = Date.parse(String(e.timestamp)) || undefined;
      }
    }
    return true;
  });
  heads.set(file, head);
  return head;
}

/** Conversations Claude Code has saved for this project, newest first. */
export async function claudeSessions(env: NodeJS.ProcessEnv, cwd: string | undefined, platform: NodeJS.Platform = process.platform): Promise<CliSession[]> {
  if (!cwd) return [];
  const folders = await spellings(cwd);
  const wanted = folders.map(claudeProjectDir);
  return claudeScan(env, (d) => wanted.some((w) => (platform === 'win32' ? d.toLowerCase() === w.toLowerCase() : d === w)), projectHead(folders, platform));
}

/** Conversations Claude Code has saved for every project, each with its folder. */
export function claudeAllSessions(env: NodeJS.ProcessEnv): Promise<CliSession[]> {
  return claudeScan(env, () => true, (head) => !!head.cwd);
}

/** One transcript as the history lists it; undefined for one that is not the user's conversation, is not wanted or cannot be read. */
async function claudeEntry(file: string, wantHead: (head: Head) => boolean): Promise<CliSession | undefined> {
  try {
    const stat = await fs.stat(file);
    if (!stat.isFile() || stat.size === 0) return undefined;
    const head = await claudeHead(file, stat);
    if (!head.usable || !wantHead(head)) return undefined;
    return { cliId: path.basename(file, '.jsonl'), file, title: head.title ?? 'Claude Code session', createdAt: head.createdAt ?? stat.birthtimeMs ?? stat.mtimeMs, updatedAt: stat.mtimeMs, size: stat.size, directory: head.cwd };
  } catch {
    return undefined;
  }
}

/**
 * The one conversation with this id, when Claude Code has saved it for this project: the same
 * answer as looking it up in `claudeSessions`, from its own file only.
 */
export async function claudeSession(env: NodeJS.ProcessEnv, cwd: string | undefined, cliId: string, platform: NodeJS.Platform = process.platform): Promise<CliSession | undefined> {
  // The id names a file: nothing that could lead out of the folder.
  if (!cwd || !/^[\w-]+$/.test(cliId)) return undefined;
  const folders = await spellings(cwd);
  const wantHead = projectHead(folders, platform);
  const found = await Promise.all([...new Set(folders.map(claudeProjectDir))].map((dir) => claudeEntry(path.join(claudeHome(env), 'projects', dir, `${cliId}.jsonl`), wantHead)));
  return found.filter((f) => f !== undefined).sort((a, b) => b.updatedAt - a.updatedAt)[0];
}

/** The folder name is lossy ("my project" and "my-project" share one): the transcript says which project it is. */
const projectHead = (folders: string[], platform: NodeJS.Platform) => (head: Head) => !head.cwd || folders.some((f) => samePath(head.cwd!, f, platform));

async function claudeScan(env: NodeJS.ProcessEnv, wantDir: (name: string) => boolean, wantHead: (head: Head) => boolean): Promise<CliSession[]> {
  const projects = path.join(claudeHome(env), 'projects');
  let dirs: string[];
  try {
    dirs = (await fs.readdir(projects)).filter(wantDir);
  } catch {
    return [];
  }
  await heads.load();
  const files: string[] = [];
  for (const dir of dirs) {
    let names: string[];
    try {
      names = await fs.readdir(path.join(projects, dir));
    } catch {
      continue;
    }
    files.push(...names.filter((n) => n.endsWith('.jsonl')).map((n) => path.join(projects, dir, n)));
  }
  const scanned = new Set(dirs.map((d) => path.join(projects, d)));
  heads.keepOnly((f) => scanned.has(path.dirname(f)), new Set(files));
  const found = await pooled(files, READ_WIDTH, (file) => claudeEntry(file, wantHead));
  return found.filter((c): c is CliSession => !!c).sort((a, b) => b.updatedAt - a.updatedAt);
}

/** How much of a transcript is read at once. */
const PIECE_BYTES = 1024 * 1024;

/**
 * Every whole line of a file from byte `from` on, a piece at a time, giving way to the editor in
 * between: a long conversation must not freeze it. Returns the byte after the last whole line
 * (a line still being written is read next time).
 */
export async function eachLine(file: string, from: number, take: (line: string) => void): Promise<number> {
  const fh = await fs.open(file, 'r');
  const pause = slicer();
  try {
    let at = from;
    /** The start of a line whose end has not been read yet, in the pieces it came in. */
    let open: Buffer[] = [];
    let done = from;
    for (;;) {
      const buf = Buffer.allocUnsafe(PIECE_BYTES);
      const { bytesRead } = await fh.read(buf, 0, PIECE_BYTES, at);
      if (bytesRead === 0) return done;
      at += bytesRead;
      let start = 0;
      for (let nl = buf.indexOf(10, 0); nl !== -1 && nl < bytesRead; nl = buf.indexOf(10, start)) {
        const piece = buf.subarray(start, nl);
        const line = open.length ? Buffer.concat([...open, piece]) : piece;
        open = [];
        start = nl + 1;
        done = at - bytesRead + start;
        take(line.toString('utf8'));
        await pause();
      }
      if (start < bytesRead) open.push(buf.subarray(start, bytesRead));
    }
  } finally {
    await fh.close();
  }
}

const resultText = (content: unknown): string => {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((b) => (b && typeof b === 'object' && typeof (b as { text?: unknown }).text === 'string' ? (b as { text: string }).text : b && typeof b === 'object' && (b as { type?: unknown }).type === 'image' ? '[image]' : ''))
      .filter(Boolean)
      .join('\n');
  }
  return content === undefined || content === null ? '' : JSON.stringify(content);
};

/** Collects what a transcript says into the messages the chat shows: one reply per question. */
export class Conversation {
  readonly messages: ChatMessage[] = [];
  private reply: ChatMessage | undefined;
  private tools = new Map<string, ToolPart>();

  constructor(private readonly sessionId: string) {}

  user(text: string, at: number): void {
    this.reply = undefined;
    this.messages.push({ id: newId('msg'), sessionId: this.sessionId, role: 'user', createdAt: at, completedAt: at, parts: [{ id: newId('prt'), type: 'text', text }] });
  }

  private open(at: number, model?: string, provider?: string): ChatMessage {
    if (!this.reply) {
      this.reply = { id: newId('msg'), sessionId: this.sessionId, role: 'assistant', createdAt: at, completedAt: at, parts: [] };
      this.messages.push(this.reply);
    }
    if (model && provider && !this.reply.model) this.reply.model = { providerId: provider, modelId: model };
    this.reply.completedAt = at;
    return this.reply;
  }

  text(type: 'text' | 'reasoning', text: string, at: number, model?: string, provider?: string): void {
    if (!text.trim()) return;
    const parts: Part[] = this.open(at, model, provider).parts;
    parts.push({ id: newId('prt'), type, text });
  }

  tool(callId: string, tool: string, input: unknown, at: number, model?: string, provider?: string): void {
    const part: ToolPart = { id: newId('prt'), type: 'tool', tool, callId, status: 'completed', input, startedAt: at, endedAt: at };
    this.tools.set(callId, part);
    this.open(at, model, provider).parts.push(part);
  }

  result(callId: string, output: string, isError: boolean, at: number, images?: ToolImage[]): void {
    const part = this.tools.get(callId);
    if (!part) return;
    part.endedAt = at;
    if (isError) {
      part.status = 'error';
      part.error = output;
    } else {
      part.output = output;
      if (images) part.images = images;
    }
    if (this.reply) this.reply.completedAt = at;
  }

}

/** A Claude Code transcript (from byte `from` on) as chat messages. */
export async function readClaudeSession(file: string, sessionId: string, from = 0): Promise<CliTranscript> {
  const conv = new Conversation(sessionId);
  const size = await eachLine(file, from, (line) => {
    // The lines of a conversation carry a message; the large bookkeeping lines (API requests, snapshots) do not.
    if (!line.includes('"message":{') || line.startsWith('{"type":"api-request')) return;
    const e = parse(line);
    const message = e?.message as Record<string, unknown> | undefined;
    if (!e || !message || e.isSidechain === true || e.isMeta === true || typeof e.uuid !== 'string') return;
    const at = Date.parse(String(e.timestamp)) || Date.now();
    if (message.role === 'user') {
      const content = message.content;
      if (Array.isArray(content)) {
        for (const b of content as Record<string, unknown>[]) {
          if (b?.type === 'tool_result' && typeof b.tool_use_id === 'string') conv.result(b.tool_use_id, resultText(b.content), b.is_error === true, at, toolImages.fromContent(b.content));
        }
      }
      const typed = claudeUserText(message);
      if (typed) conv.user(typed, at);
    } else if (message.role === 'assistant' && Array.isArray(message.content)) {
      const model = typeof message.model === 'string' && message.model !== '<synthetic>' ? message.model : undefined;
      for (const b of message.content as Record<string, unknown>[]) {
        if (b?.type === 'text' && typeof b.text === 'string') conv.text('text', b.text, at, model, 'anthropic');
        else if (b?.type === 'thinking' && typeof b.thinking === 'string') conv.text('reasoning', b.thinking, at, model, 'anthropic');
        else if (b?.type === 'tool_use' && typeof b.id === 'string') conv.tool(b.id, String(b.name ?? 'tool'), b.input, at, model, 'anthropic');
      }
    }
  });
  return { messages: conv.messages, size };
}

/* ------------------------------------------------------------------------ Codex */

export function codexHome(env: NodeJS.ProcessEnv): string {
  return env.CODEX_HOME || path.join(env.HOME ?? env.USERPROFILE ?? os.homedir(), '.codex');
}

/** What Codex itself puts into a conversation as a "user" message: context, instructions. */
const codexWrapper = (text: string) => /^\s*<[a-z_]+[\s>]/i.test(text);

const codexText = (content: unknown, kind: 'input_text' | 'output_text'): string =>
  Array.isArray(content)
    ? content
        .filter((c): c is { type: string; text: string } => !!c && typeof c === 'object' && (c as { type?: unknown }).type === kind && typeof (c as { text?: unknown }).text === 'string')
        .map((c) => c.text)
        .join('\n')
    : '';

async function rollouts(dir: string, depth = 0): Promise<string[]> {
  let entries: Dirent[];
  try {
    entries = await fs.readdir(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const e of entries) {
    const p = path.join(dir, e.name);
    if (e.isDirectory() && depth < 4) out.push(...(await rollouts(p, depth + 1)));
    else if (e.isFile() && /^rollout-.*\.jsonl$/.test(e.name)) out.push(p);
  }
  return out;
}

async function codexHead(file: string, stat: { mtimeMs: number; size: number }): Promise<Head> {
  const known = heads.get(file, stat);
  if (known) return known;
  const head: Head = { mtimeMs: stat.mtimeMs, size: stat.size, usable: false };
  let agent = false;
  await headLines(file, (line) => {
    const e = parse(line);
    const payload = e?.payload as Record<string, unknown> | undefined;
    if (!e || !payload) return true;
    if (e.type === 'session_meta') {
      if (typeof payload.cwd === 'string') head.cwd = payload.cwd;
      if (typeof payload.id === 'string') head.id = payload.id;
      head.createdAt = Date.parse(String(payload.timestamp ?? e.timestamp)) || undefined;
      // A sub-agent's thread is part of the conversation that started it, not one of its own.
      if (typeof payload.thread_source === 'string' && payload.thread_source !== 'user') agent = true;
    } else if (!head.usable && e.type === 'response_item' && payload.type === 'message' && payload.role === 'user') {
      const text = codexText(payload.content, 'input_text').trim();
      if (text && !codexWrapper(text)) {
        head.usable = !agent;
        head.title = titleOf(text);
      }
    }
    return !(head.usable && head.id && head.cwd);
  });
  heads.set(file, head);
  return head;
}

/** Conversations Codex has saved for this project, newest first. */
export async function codexSessions(env: NodeJS.ProcessEnv, cwd: string | undefined, platform: NodeJS.Platform = process.platform): Promise<CliSession[]> {
  if (!cwd) return [];
  const folders = await spellings(cwd);
  return codexScan(env, (dir) => folders.some((f) => samePath(dir, f, platform)));
}

/** Conversations Codex has saved for every project, each with its folder. */
export function codexAllSessions(env: NodeJS.ProcessEnv): Promise<CliSession[]> {
  return codexScan(env, () => true);
}

async function codexScan(env: NodeJS.ProcessEnv, want: (cwd: string) => boolean): Promise<CliSession[]> {
  // File names start with the date and time, so sorting them is sorting by age.
  const root = path.join(codexHome(env), 'sessions');
  await heads.load();
  const every = await rollouts(root);
  heads.keepOnly((f) => f.startsWith(root + path.sep), new Set(every));
  const name = new Map(every.map((f) => [f, path.basename(f)]));
  const files = every.sort((a, b) => (name.get(a)! < name.get(b)! ? 1 : name.get(a)! > name.get(b)! ? -1 : 0)).slice(0, MAX_CODEX_FILES);
  const found = await pooled(files, READ_WIDTH, async (file): Promise<CliSession | undefined> => {
    try {
      const stat = await fs.stat(file);
      if (stat.size === 0) return undefined;
      const head = await codexHead(file, stat);
      if (!head.usable || !head.id || !head.cwd || !want(head.cwd)) return undefined;
      return { cliId: head.id, file, title: head.title ?? 'Codex session', createdAt: head.createdAt ?? stat.mtimeMs, updatedAt: stat.mtimeMs, size: stat.size, directory: head.cwd };
    } catch {
      return undefined; // not listed
    }
  });
  return found.filter((c): c is CliSession => !!c).sort((a, b) => b.updatedAt - a.updatedAt);
}

const jsonOr = (text: unknown): unknown => {
  if (typeof text !== 'string') return text;
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return text;
  }
};

/** A Codex rollout (from byte `from` on) as chat messages. */
export async function readCodexSession(file: string, sessionId: string, from = 0): Promise<CliTranscript> {
  const conv = new Conversation(sessionId);
  let model: string | undefined;
  const size = await eachLine(file, from, (line) => {
    if (!line) return;
    const e = parse(line);
    const p = e?.payload as Record<string, unknown> | undefined;
    if (!e || !p) return;
    const at = Date.parse(String(e.timestamp)) || Date.now();
    if (e.type === 'turn_context' && typeof p.model === 'string') model = p.model;
    if (e.type !== 'response_item') return;
    if (p.type === 'message' && p.role === 'user') {
      const typed = codexText(p.content, 'input_text').trim();
      if (typed && !codexWrapper(typed)) conv.user(typed, at);
    } else if (p.type === 'message' && p.role === 'assistant') {
      conv.text('text', codexText(p.content, 'output_text'), at, model, 'codex');
    } else if (p.type === 'reasoning' && Array.isArray(p.summary)) {
      conv.text('reasoning', (p.summary as { text?: unknown }[]).map((s) => (typeof s?.text === 'string' ? s.text : '')).filter(Boolean).join('\n\n'), at, model, 'codex');
    } else if ((p.type === 'function_call' || p.type === 'custom_tool_call') && typeof p.call_id === 'string') {
      conv.tool(p.call_id, String(p.name ?? 'tool'), jsonOr(p.arguments ?? p.input), at, model, 'codex');
    } else if (p.type === 'local_shell_call' && typeof p.call_id === 'string') {
      conv.tool(p.call_id, 'shell', p.action, at, model, 'codex');
    } else if ((p.type === 'function_call_output' || p.type === 'custom_tool_call_output') && typeof p.call_id === 'string') {
      const output = p.output;
      const body = typeof output === 'string' ? output : resultText((output as { content?: unknown } | undefined)?.content ?? output);
      conv.result(p.call_id, body, false, at);
    }
  });
  return { messages: conv.messages, size };
}
