import { createHash } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { ChatMessage, EngineId, Part, SessionInfo } from '../shared/types';
import { atomicWrite, slicer } from './atomicFile';

/** The conversation that was open last, as it is shown while its engine starts. */
export interface ChatCopy {
  info: SessionInfo;
  messages: ChatMessage[];
}

const VERSION = 1;
/** The newest messages only, and only this many characters of them: the rest comes with the engine. */
const MAX_MESSAGES = 40;
const MAX_CHARS = 300_000;
/** Of one text, and of what one tool was given or printed (it is folded in the chat). */
const MAX_TEXT = 60_000;
const MAX_TOOL_TEXT = 4_000;
const MAX_SESSIONS = 200;
/** Copies of a workspace that has not been opened for this long are removed. */
const PRUNE_AFTER_MS = 30 * 24 * 3600_000;

const clip = (text: string, max: number): string => (text.length > max ? `${text.slice(0, max)}…` : text);

/**
 * A text cleaned, then cut to `max`. Of a very long one only the start is cleaned, and what stands
 * near that cut is not kept: a secret the cut went through would not be recognised.
 */
function cleanClip(text: string, max: number, clean: (text: string) => string): string {
  if (text.length <= max * 4) return clip(clean(text), max);
  const start = clean(text.slice(0, max * 4));
  return `${start.slice(0, Math.max(0, Math.min(max, start.length - max)))}…`;
}

/** Every text inside a value, cleaned and cut; pasted images are left out. */
function cleanDeep(value: unknown, clean: (text: string) => string, key = '', depth = 0): unknown {
  if (typeof value === 'string') {
    if (value.startsWith('data:')) return undefined;
    // A password under its own key is only known for one together with the key.
    if (key && value.length < 1000 && !clean(`${key}="${value}"`).includes(value)) return '[SECRET]';
    return cleanClip(value, MAX_TOOL_TEXT, clean);
  }
  if (!value || typeof value !== 'object') return value;
  if (depth > 6) return undefined;
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => cleanDeep(v, clean, key, depth + 1) ?? null);
  return Object.fromEntries(Object.entries(value as Record<string, unknown>).map(([k, v]) => [clean(k), cleanDeep(v, clean, k, depth + 1)]));
}

function copyPart(part: Part, clean: (text: string) => string): Part {
  if (part.type === 'text' || part.type === 'reasoning' || part.type === 'notice') return { ...part, text: cleanClip(part.text, MAX_TEXT, clean) };
  if (part.type === 'file') return { ...part, filename: clean(part.filename), url: part.url && !part.url.startsWith('data:') ? clean(part.url) : undefined };
  // Whatever still ran when this was saved is over by the time it is shown.
  const over = part.status === 'running' || part.status === 'pending';
  return {
    ...part,
    title: part.title === undefined ? undefined : clean(part.title),
    input: cleanDeep(part.input, clean),
    output: part.output === undefined ? undefined : cleanClip(part.output, MAX_TOOL_TEXT, clean),
    error: part.error === undefined ? undefined : cleanClip(part.error, MAX_TOOL_TEXT, clean),
    ...(over ? { status: 'error' as const, error: 'Stopped' } : {}),
    ...(part.sub ? { sub: { ...(cleanDeep(part.sub, clean) as typeof part.sub), ...(part.sub.status === 'running' ? { status: 'error' as const } : {}) } } : {}),
  };
}

const sizeOf = (m: ChatMessage): number => JSON.stringify(m).length;

/** The end of a conversation, small and without secrets, for the disk. Gives way to other work while it runs. */
export async function chatCopy(messages: readonly ChatMessage[], clean: (text: string) => string): Promise<ChatMessage[]> {
  const out: ChatMessage[] = [];
  const pause = slicer();
  let chars = 0;
  // `local_`: cards of this window (a `!` command, /help), which no engine brings back.
  const real = messages.filter((m) => !m.id.startsWith('local_') && !m.shell);
  for (let i = real.length - 1; i >= 0 && out.length < MAX_MESSAGES; i--) {
    const m = real[i];
    const parts: Part[] = [];
    for (const p of m.parts) {
      parts.push(copyPart(p, clean));
      await pause();
    }
    const copy: ChatMessage = { ...m, parts, ...(m.error === undefined ? {} : { error: cleanClip(m.error, MAX_TOOL_TEXT, clean) }) };
    chars += sizeOf(copy);
    if (chars > MAX_CHARS) break;
    out.unshift(copy);
  }
  return out;
}

/**
 * What the chat shows while an engine starts: the conversation that was open last and the list of
 * sessions, per engine and workspace folder, in the extension's own storage on this machine.
 * They are copies to look at. The engine's own history replaces them as soon as it is there, and
 * nothing is ever sent or continued from them.
 *
 * Every text goes through `clean` (the secret check's masking, and saved secrets' names in place
 * of their values) before it is written.
 */
export class StartCopies {
  private lists = new Map<string, SessionInfo[]>();
  private writes = new Map<string, Promise<void>>();
  /** The newest content each file waits for; an older one that has not been written yet is skipped. */
  private wanted = new Map<string, symbol>();
  private pruned = false;

  constructor(
    private readonly dir: string | undefined,
    private readonly clean: (text: string) => string,
    /** Resolves when `clean` knows the saved secrets' values. */
    private readonly ready: () => Promise<unknown>,
    private readonly log?: { debug(message: string): void },
  ) {}

  private file(kind: 'chat' | 'list', engine: EngineId, folder: string | undefined): string {
    return path.join(this.dir!, `${engine}-${createHash('sha256').update(folder ?? '').digest('hex').slice(0, 16)}.${kind}.json`);
  }

  private async read(file: string): Promise<Record<string, unknown> | undefined> {
    try {
      const raw = JSON.parse(await fs.readFile(file, 'utf8')) as Record<string, unknown>;
      return raw?.v === VERSION ? raw : undefined;
    } catch {
      return undefined;
    }
  }

  /** The copy of `sessionId`, when that is the conversation that was kept. */
  async chat(engine: EngineId, folder: string | undefined, sessionId: string): Promise<ChatCopy | undefined> {
    if (!this.dir) return undefined;
    const raw = (await this.read(this.file('chat', engine, folder))) as { chat?: ChatCopy } | undefined;
    const c = raw?.chat;
    if (c?.info?.id !== sessionId || !Array.isArray(c.messages) || c.messages.length === 0) return undefined;
    return c.messages.every((m) => m && typeof m.id === 'string' && m.sessionId === sessionId && Array.isArray(m.parts)) ? c : undefined;
  }

  async sessions(engine: EngineId, folder: string | undefined): Promise<SessionInfo[]> {
    if (!this.dir) return [];
    const file = this.file('list', engine, folder);
    const known = this.lists.get(file);
    if (known) return known;
    const raw = (await this.read(file)) as { sessions?: SessionInfo[] } | undefined;
    return Array.isArray(raw?.sessions) ? raw.sessions.filter((s) => s && typeof s.id === 'string' && s.engine === engine && typeof s.title === 'string') : [];
  }

  saveChat(engine: EngineId, folder: string | undefined, info: SessionInfo, messages: readonly ChatMessage[]): void {
    if (!this.dir) return;
    this.write(this.file('chat', engine, folder), async () => {
      const copy: ChatCopy = { info: { ...info, title: this.clean(info.title) }, messages: await chatCopy(messages, this.clean) };
      return copy.messages.length ? { v: VERSION, chat: copy } : undefined;
    });
  }

  saveSessions(engine: EngineId, folder: string | undefined, sessions: readonly SessionInfo[]): void {
    if (!this.dir) return;
    const file = this.file('list', engine, folder);
    const newest = sessions.slice(0, MAX_SESSIONS);
    const before = this.lists.get(file);
    this.lists.set(file, newest);
    if (before && JSON.stringify(before) === JSON.stringify(newest)) return;
    this.write(file, async () => ({ v: VERSION, sessions: newest.map((s) => ({ ...s, title: this.clean(s.title) })) }));
  }

  /** The conversation was deleted: its copy goes too. */
  async forget(engine: EngineId, folder: string | undefined, sessionId: string): Promise<void> {
    if (!this.dir) return;
    const file = this.file('chat', engine, folder);
    await this.writes.get(file)?.catch(() => undefined);
    const raw = (await this.read(file)) as { chat?: ChatCopy } | undefined;
    if (raw?.chat?.info?.id === sessionId) this.write(file, async () => undefined);
    await this.writes.get(file)?.catch(() => undefined);
  }

  /** `make` returns what to write, or undefined to remove the file. */
  private write(file: string, make: () => Promise<unknown>): void {
    const mine = Symbol('write');
    this.wanted.set(file, mine);
    const next = (this.writes.get(file) ?? Promise.resolve())
      .then(async () => {
        if (this.wanted.get(file) !== mine) return;
        await this.ready();
        const content = await make();
        if (content === undefined) await fs.rm(file, { force: true });
        else await atomicWrite(file, JSON.stringify(content));
        await this.prune();
      })
      .catch((err) => this.log?.debug(`Could not save a copy for the next start: ${err instanceof Error ? err.message : String(err)}`))
      .finally(() => {
        if (this.writes.get(file) === next) this.writes.delete(file);
      });
    this.writes.set(file, next);
  }

  private async prune(): Promise<void> {
    if (this.pruned) return;
    this.pruned = true;
    const now = Date.now();
    for (const name of await fs.readdir(this.dir!)) {
      const file = path.join(this.dir!, name);
      const st = await fs.stat(file).catch(() => undefined);
      if (st?.isFile() && now - st.mtimeMs > PRUNE_AFTER_MS) await fs.rm(file, { force: true }).catch(() => undefined);
    }
  }

  async flush(): Promise<void> {
    while (this.writes.size) await Promise.all([...this.writes.values()]);
  }
}
