import { createHash } from 'node:crypto';
import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { claudeToolSearch, installedSkills, instructionFiles } from '../core/promptSources';
import type { KeyValueStore } from '../core/usageLedger';
import type { McpServerConfig } from '../mcp/manager';
import { measureServers, toolsSize } from '../mcp/measure';
import type { ServerSize } from '../mcp/measure';
import { LARGE_FIRST_REQUEST, engineTokens, projectOff } from '../shared/promptSize';
import type { FirstRequest, ProjectOff, PromptPart, PromptSizeView } from '../shared/promptSize';
import { roughTokens } from '../shared/shell';
import { ENGINE_LABELS } from '../shared/types';
import type { ChatMessage, EngineId, PromptInput } from '../shared/types';
import { AGENT_TOOLS } from '../shared/agentTools';
import { VAULT_SERVER, VAULT_TOOLS } from '../shared/vault';

const OFF_KEY = 'promptSize.off';
const SIZES_KEY = 'promptSize.servers';
const FIRST_KEY = 'promptSize.first';
const QUIET_KEY = 'promptSize.quiet';

/** Direct BYOK and Copilot share one MCP client and one list of skills, so they share the switches. */
const slot = (engine: EngineId): EngineId => (engine === 'vscode-lm' ? 'direct' : engine);

/** What the user turned off for this project and engine; engines read it through `EngineContext.projectOff`. */
export function readProjectOff(state: KeyValueStore, engine: EngineId): ProjectOff {
  return projectOff(state.get<Record<string, unknown>>(OFF_KEY)?.[slot(engine)]);
}

interface KnownSize extends ServerSize {
  /** What the definition looked like when it was measured (without the values of secrets). */
  config: string;
}

export interface PromptSizeHost {
  log: Logger;
  state: KeyValueStore;
  cwd(): string | undefined;
  env(): NodeJS.ProcessEnv;
  config<T>(key: string, fallback: T): T;
  cleanEnv?(engine: EngineId, env: Record<string, string>, explicit: string[]): NodeJS.ProcessEnv;
  engine(): Engine;
  /** A reply is being written in this engine, in any session. */
  working(): boolean;
  /** Names of OpenHub's own tools that the agents get now. */
  ownTools?(): string[];
  view(): PromptSizeView | undefined;
  show(view: PromptSizeView | undefined): void;
  offer(offer: { engine: EngineId; sessionId: string; tokens: number } | undefined): void;
  open(): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  mcpChanged(): Promise<void>;
}

/**
 * "What is slowing my replies": the size of what the open engine sends before the first message,
 * and switches for this project. File sizes are read, servers are asked for their tools (only
 * when the user presses the button, as that starts them), and the engine's own part is what is
 * left of the last first request the provider counted. What is not known is said to be not known.
 */
export class PromptSize {
  /** Why a server could not be measured, in this window. */
  private failed = new Map<string, string>();
  private run = 0;

  constructor(private readonly c: PromptSizeHost) {}

  async open(): Promise<void> {
    this.c.open();
    await this.refresh();
  }

  /** The engine changed: the sheet of another engine says nothing about this one. */
  engineChanged(): void {
    if (this.c.view()) void this.refresh();
  }

  private sizes(): Record<string, KnownSize> {
    return this.c.state.get<Record<string, KnownSize>>(SIZES_KEY) ?? {};
  }

  private first(engine: EngineId): FirstRequest | undefined {
    const f = this.c.state.get<Record<string, FirstRequest>>(FIRST_KEY)?.[engine];
    return f && Number.isFinite(f.tokens) ? { ...f, off: projectOff(f.off) } : undefined;
  }

  async refresh(): Promise<void> {
    const engine = this.c.engine();
    const run = ++this.run;
    const before = this.c.view();
    if (before?.engine !== engine.id) this.c.show({ engine: engine.id, parts: [], measurable: [], busy: 'files' });
    const view = await this.collect(engine).catch((err): PromptSizeView => {
      this.c.log.warn(`Prompt size: ${errorMessage(err)}`);
      return { engine: engine.id, parts: [], measurable: [], why: `The sizes could not be read: ${errorMessage(err)}` };
    });
    if (run === this.run && engine.id === this.c.engine().id) this.c.show(view);
  }

  private async collect(engine: Engine): Promise<PromptSizeView> {
    const id = engine.id;
    const cwd = this.c.cwd();
    const env = this.c.env();
    const off = readProjectOff(this.c.state, id);
    const switches = engine.projectSwitches?.() ?? {};
    const [servers, configs, files, skills] = await Promise.all([engine.listMcp().catch(() => []), engine.mcpConfigs?.().catch(() => undefined), instructionFiles(id, cwd, env), installedSkills(id, cwd, env)]);
    const live = engine.mcpTools?.();
    const namesOnly = id === 'claude-code' && (await claudeToolSearch(cwd, env));
    const known = this.sizes();
    const measurable: string[] = [];
    const parts: PromptPart[] = [];
    for (const s of servers) {
      const isOff = off.mcp.includes(s.name);
      // Switched off for good in the engine's own settings or the MCP panel: it is not sent.
      if (!s.enabled && !isOff) continue;
      // Counted below, the same way for every engine.
      if (s.name === VAULT_SERVER) continue;
      const part: PromptPart = { id: `mcp:${s.name}`, kind: 'mcp', name: s.name, off: isOff };
      if (s.canToggle && switches.mcp && (id !== 'codex' || /^[A-Za-z0-9_-]+$/.test(s.name))) part.timing = switches.mcp;
      const own = live?.filter((t) => t.server === s.name) ?? [];
      const config = configs?.[s.name];
      const kept = known[`${id}|${s.name}`];
      const size = own.length ? toolsSize(s.name, own) : kept && (!config || kept.config === shape(config)) ? kept : undefined;
      if (size) {
        part.tokens = namesOnly ? size.names : size.full;
        part.detail = `${size.tools} ${size.tools === 1 ? 'tool' : 'tools'}${namesOnly ? ', names only' : ''}`;
        if (namesOnly) part.note = 'Claude Code sends the names and looks a tool up when it needs it.';
      } else if (s.status === 'failed' || s.status === 'needs_auth') {
        part.tokens = 0;
        part.detail = s.status === 'failed' ? 'not connected, so it adds nothing' : 'not signed in, so it adds nothing';
      } else {
        const why = this.failed.get(`${id}|${s.name}`);
        part.detail = why ? `size not known: ${why}` : 'size not known yet';
        if (config && !why) measurable.push(s.name);
        else if (!config && !live) part.detail = `size not known: ${ENGINE_LABELS[id]} does not say`;
      }
      parts.push(part);
    }
    const names = this.c.ownTools?.() ?? [];
    const own = [...VAULT_TOOLS, ...AGENT_TOOLS].filter((t) => names.includes(t.name)).map((t) => ({ ...t, server: VAULT_SERVER, tool: t.name, inputSchema: t.inputSchema as Record<string, unknown> }));
    if (own.length) {
      const size = toolsSize(VAULT_SERVER, own);
      parts.push({ id: 'openhub', kind: 'mcp', name: 'OpenHub', tokens: namesOnly ? size.names : size.full, detail: `${own.length} of its own ${own.length === 1 ? 'tool' : 'tools'}${namesOnly ? ', names only' : ''}`, note: 'Switch them off in Agent helpers (the / menu), or by removing the saved secrets.' });
    }
    parts.sort((a, b) => (b.tokens ?? -1) - (a.tokens ?? -1) || a.name.localeCompare(b.name));
    for (const f of files) parts.push({ id: `file:${f.path}`, kind: 'file', name: f.path.split(/[\\/]/).pop()!, detail: f.personal ? 'your own, in every project' : 'this project', tokens: roughTokens('x'.repeat(f.chars)), path: f.path });
    const personal = id === 'direct' || id === 'vscode-lm' ? this.c.config<string>('systemPrompt', '').trim() : '';
    if (personal) parts.push({ id: 'file:setting', kind: 'file', name: 'Your system prompt', detail: 'opencodeHub.systemPrompt', tokens: roughTokens(personal) });
    const listed = skills.filter((s) => !(id === 'claude-code' && s.manual));
    if (listed.length) parts.push({ id: 'skills', kind: 'skills', name: `${listed.length} ${listed.length === 1 ? 'skill' : 'skills'}`, detail: 'names and descriptions', tokens: roughTokens(listed.map((s) => `- ${s.name}: ${s.description}`).join('\n')), off: off.skills, ...(switches.skills ? { timing: switches.skills } : {}) });
    const first = this.first(id);
    const rest = engineTokens(parts, first);
    parts.push({ id: 'engine', kind: 'engine', name: `${ENGINE_LABELS[id]} itself`, detail: rest === undefined ? 'size not known yet' : 'cannot be turned off', ...(rest === undefined ? {} : { tokens: rest }) });
    return { engine: id, parts, measurable, first, ...(switches.why ? { why: switches.why } : {}) };
  }

  /** Ask the servers that are not measured yet for their tools: each is started, listed and stopped. */
  async measure(): Promise<void> {
    const engine = this.c.engine();
    const view = this.c.view();
    if (!view || view.engine !== engine.id || view.busy || !view.measurable.length) return;
    this.c.show({ ...view, busy: 'servers' });
    try {
      const all = (await engine.mcpConfigs?.()) ?? {};
      const configs = Object.fromEntries(Object.entries(all).filter(([name]) => view.measurable.includes(name)));
      const { sizes, failed } = await measureServers(configs, { log: this.c.log, cwd: () => this.c.cwd(), cleanEnv: this.c.cleanEnv && ((env, explicit) => this.c.cleanEnv!(engine.id, env, explicit)) });
      const next = { ...this.sizes() };
      for (const [name, size] of Object.entries(sizes)) next[`${engine.id}|${name}`] = { ...size, config: shape(configs[name]) };
      for (const [name, why] of Object.entries(failed)) this.failed.set(`${engine.id}|${name}`, why.slice(0, 200));
      await this.c.state.update(SIZES_KEY, next);
    } catch (err) {
      this.c.notify('warn', `The servers could not be asked for their tools: ${errorMessage(err)}`);
    }
    await this.refresh();
  }

  /** "Use for this project": keep the switches and have the engine apply them. */
  async apply(mcpOff: readonly string[], skillsOff: boolean): Promise<void> {
    const engine = this.c.engine();
    const view = this.c.view();
    if (!view || view.engine !== engine.id) return;
    const before = readProjectOff(this.c.state, engine.id);
    const has = (kind: string, name?: string) => view.parts.find((p) => p.kind === kind && (name === undefined || p.id === `mcp:${name}`))?.timing;
    // Only what has a switch can change; a server that is not listed now stays as it was.
    const listed = view.parts.filter((p) => p.kind === 'mcp' && p.timing).map((p) => p.name);
    const next = projectOff({ mcp: [...before.mcp.filter((n) => !listed.includes(n)), ...mcpOff.filter((n) => listed.includes(n))], skills: has('skills') ? skillsOff : before.skills });
    const skillsChanged = next.skills !== before.skills;
    if (!skillsChanged && next.mcp.join('\n') === before.mcp.join('\n')) return this.c.notify('info', 'Nothing changed.');
    if (skillsChanged && engine.id === 'opencode' && this.c.working()) return this.c.notify('warn', 'opencode has to start again to change its skills. Wait for the reply to end, then try again.');
    await this.save(engine.id, next);
    try {
      await engine.projectOffChanged?.(before);
    } catch (err) {
      await this.save(engine.id, before);
      this.c.notify('error', `${ENGINE_LABELS[engine.id]} did not take the change: ${errorMessage(err)}`);
      return this.refresh();
    }
    await this.c.mcpChanged();
    await this.refresh();
    const mcpChanged = next.mcp.join('\n') !== before.mcp.join('\n');
    const skillsWhen = has('skills') === 'new' ? 'your next new chat' : 'your next message';
    this.c.notify('info', `Saved for this project. ${mcpChanged ? `Servers change with your next message.` : ''}${skillsChanged ? `${mcpChanged ? ' ' : ''}Skills change with ${skillsWhen}.` : ''} Your own config files are not touched.`);
  }

  /** A server switched on in the MCP panel is on for this project too. */
  async allow(name: string): Promise<void> {
    const engine = this.c.engine();
    const off = readProjectOff(this.c.state, engine.id);
    if (off.mcp.includes(name)) await this.save(engine.id, { ...off, mcp: off.mcp.filter((n) => n !== name) });
  }

  private async save(engine: EngineId, off: ProjectOff): Promise<void> {
    await this.c.state.update(OFF_KEY, { ...(this.c.state.get<Record<string, ProjectOff>>(OFF_KEY) ?? {}), [slot(engine)]: off });
  }

  /** A reply ended: when it was the first of its chat, its first request says how much was sent before the message. */
  async turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], sent: PromptInput | undefined): Promise<void> {
    const real = messages.filter((m) => !m.id.startsWith('local_'));
    if (real.filter((m) => m.role === 'user').length !== 1) return;
    const reply = real.find((m) => m.role === 'assistant' && m.usage);
    const read = reply && firstRead(reply);
    if (!read) return;
    const own = roughTokens(textOf(real[0])) + (sent?.attachments ?? []).reduce((n, a) => n + (a.text ? roughTokens(a.text) : 0), 0);
    // A picture, or a file the engine read itself, is in there too, and its size is not known.
    if ((sent?.attachments ?? []).some((a) => a.text === undefined)) return;
    const first: FirstRequest = { tokens: Math.max(0, read - own), at: Date.now(), off: readProjectOff(this.c.state, engine), ...(reply.model ? { model: reply.model.modelId } : {}) };
    await this.c.state.update(FIRST_KEY, { ...(this.c.state.get<Record<string, FirstRequest>>(FIRST_KEY) ?? {}), [engine]: first });
    if (first.tokens >= LARGE_FIRST_REQUEST && !(this.c.state.get<string[]>(QUIET_KEY) ?? []).includes(engine)) this.c.offer({ engine, sessionId, tokens: first.tokens });
  }

  async dismissOffer(engine: EngineId | undefined): Promise<void> {
    this.c.offer(undefined);
    if (engine) await this.c.state.update(QUIET_KEY, [...new Set([...(this.c.state.get<string[]>(QUIET_KEY) ?? []), engine])]);
  }
}

/** Tokens the first model call of a reply read; undefined when the engine only counts the reply as a whole and it took several. */
export function firstRead(reply: ChatMessage): number | undefined {
  const u = reply.usage;
  if (!u || u.estimated) return undefined;
  if (reply.firstCallTokens) return reply.firstCallTokens;
  if (reply.calls !== undefined ? reply.calls !== 1 : reply.parts.some((p) => p.type === 'tool')) return undefined;
  return u.input + u.cacheRead + u.cacheWrite;
}

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');

/** A definition as a short fingerprint, so a changed server is measured again. Values that may be secret are not part of it. */
function shape(c: McpServerConfig): string {
  return createHash('sha256').update(JSON.stringify([c.command, c.args, c.url, Object.keys(c.env ?? {}).sort(), Object.keys(c.headers ?? {}).sort()])).digest('hex').slice(0, 16);
}
