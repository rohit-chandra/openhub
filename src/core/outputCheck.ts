import { createHash, randomBytes } from 'node:crypto';
import * as fs from 'node:fs';
import * as http from 'node:http';
import * as path from 'node:path';
import type { CheckOptions } from '../shared/secretCheck';
import { STOPPED_COMMAND, STOPPED_UNCHECKED, checkOutput, maskOutput, placeholderFor, placeholdersIn, restorePlaceholders, worthRemembering } from '../shared/secretOutput';
import type { OutputOptions } from '../shared/secretOutput';
import type { SecretMatch } from '../shared/secretScan';
import type { EngineId } from '../shared/types';
import type { OutputChoice, OutputCoverage } from '../shared/vault';
import { FILTER_ENV } from '../filter/state';
import type { FilterState } from '../filter/state';
import { grokResultText, grokTool } from '../shared/grokTools';
import { shPath } from './gitHooks';
import type { Logger } from './engine';

/** A tool call or its result, whichever engine it comes from. */
export interface ToolCall {
  engine: EngineId;
  /** The conversation, as the engine names it. */
  session?: string;
  tool: string;
  input: unknown;
  cwd?: string;
  /** The engine's id of the call, where it says one. */
  id?: string;
  /** For an MCP tool: whether its server marks it read only, where OpenHub knows. */
  readOnly?: boolean;
}

/** What to do with a call that is about to run. */
export interface CallAnswer {
  /** Why it must not run. */
  deny?: string;
  /** The input to use instead. */
  input?: unknown;
}

export interface OutputCheckHost {
  log: Logger;
  storageDir: string;
  /** Where `outputFilter.js` and `outputHook.js` are. */
  distDir: string;
  /** Runs them: VS Code's own Node (`process.execPath` with `ELECTRON_RUN_AS_NODE`). */
  execPath?: string;
  /** The key placeholders are made with, kept in Secret Storage. */
  key(): string;
  /** `opencodeHub.secrets.checkOutput`. */
  enabled(): boolean;
  /** `opencodeHub.secrets.whenUnchecked`. */
  whenUnchecked(): 'ask' | OutputChoice;
  options(): CheckOptions;
  /** The check could not run, also not after a second try: ask the user, once per conversation. */
  ask(question: { engine: EngineId; session?: string; what: string }): Promise<OutputChoice | undefined>;
  /** What an engine's check covers has changed. */
  covered?(): void;
  /** The user's own rules about commands (`src/shared/ruleCheck.ts`): why this call must not run. Also with the secret check off. */
  rule?(call: ToolCall): string | undefined;
  /** Some rule stops commands. */
  hasRules?(): boolean;
  /** Auto mode after outside content (`src/ui/carefulKeeper.ts`): asks the user about a call that sends something, and says why it must not run. Also with the secret check off. */
  careful?: { on(): boolean; hold(call: ToolCall, signal?: AbortSignal): Promise<string | undefined>; ran(call: ToolCall): Promise<void> };
}

/** Where cmd finds the hook program on Windows (`hookCommand`). */
const HOOK_ENV = 'OPENHUB_CHECK_HOOK';
const SHELL_TOOL = /^(?:bash|shell|powershell|exec_command|local_shell|unified_exec|terminal)$/i;
const WRITE_TOOL = /^(?:write|edit|multiedit|multi_edit|notebookedit|apply_patch|patch|create|str_replace\w*)$/i;
/** A file that people read: a placeholder in it harms nothing. */
const PROSE = /\.(?:md|mdx|txt|rst|adoc)$/i;
const MAX_BODY = 48 * 1024 * 1024;
/** More text than any tool gives back; checking it would keep the editor waiting. */
const MAX_TEXT = 24 * 1024 * 1024;
const MAX_SEEN = 200;

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined);
const record = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The file a call reads or writes. */
export function fileOf(input: unknown): string | undefined {
  const i = record(input);
  return str(i.file_path) ?? str(i.filePath) ?? str(i.notebook_path) ?? str(i.path) ?? str(i.file);
}

/** The files a patch in Codex's form changes. */
export function patchedFiles(text: string): string[] {
  return [...text.matchAll(/^\*\*\* (?:Update|Add) File: (.+?)\r?$/gm)].map((m) => m[1].trim());
}

export function commandOfCall(input: unknown): string | undefined {
  const i = record(input);
  const c = i.command ?? i.cmd ?? i.script;
  return Array.isArray(c) ? c.filter((x) => typeof x === 'string').join(' ') : str(c);
}

/** Every text in a value, changed by `f`. A picture's bytes are left alone. */
export function mapText(value: unknown, f: (s: string) => string): unknown {
  if (typeof value === 'string') return value.length > 20_000 && /^[A-Za-z0-9+/]{20000}/.test(value) ? value : f(value);
  if (Array.isArray(value)) return value.map((v) => mapText(v, f));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, mapText(v, f)]));
  return value;
}

/**
 * The check of what agents read (`src/shared/secretOutput.ts`), for every engine: masks what a tool
 * gives back, puts a value back when the agent writes its file again, stops a command that holds a
 * placeholder, and asks the user what to do when the check itself cannot run. Engines reach it over
 * HTTP on 127.0.0.1 with a token (Claude Code's hooks, Codex's hook program, opencode's plugin), or
 * directly (Direct BYOK, Copilot). See "What agents read" in `docs/ARCHITECTURE.md`.
 */
export class OutputCheck {
  private server: http.Server | undefined;
  private listening: Promise<string> | undefined;
  private readonly token = randomBytes(24).toString('hex');
  /** Secrets seen in this window, so they are found again without a label around them. In memory only. */
  private readonly seen = new Map<string, Pick<SecretMatch, 'kind' | 'name'>>();
  private readonly choices = new Map<string, OutputChoice>();
  private readonly asking = new Map<string, Promise<OutputChoice | undefined>>();
  private readonly coverage = new Map<EngineId, OutputCoverage>();
  private readonly hello = new Set<string>();
  private stateWritten = '';
  private stateFile: string | undefined;

  constructor(private readonly host: OutputCheckHost) {}

  get on(): boolean {
    return this.host.enabled();
  }

  /** Whether engines need their hooks: for the secret check, for a rule that stops commands, or for a careful Auto mode. */
  get hooked(): boolean {
    return this.on || !!this.host.hasRules?.() || !!this.host.careful?.on();
  }

  private options(file?: string): OutputOptions {
    return { ...this.host.options(), key: this.host.key(), seen: this.seen, ...(file ? { file } : {}) };
  }

  /** A secret the user sent, or one that was masked: it is looked for everywhere from now on. */
  remember(m: Pick<SecretMatch, 'kind' | 'name' | 'value'>): void {
    if (!worthRemembering(m.value) || this.seen.has(m.value)) return;
    this.seen.set(m.value, { kind: m.kind, name: m.name });
    if (this.seen.size > MAX_SEEN) this.seen.delete(this.seen.keys().next().value!);
  }

  /** "Not a secret": it is not looked for any more. */
  forget(value: string): void {
    this.seen.delete(value);
  }

  /** The placeholder of a value that is masked in a message; from now on it is found everywhere. */
  nameOf(m: SecretMatch): string {
    this.remember(m);
    return placeholderFor(m, this.host.key());
  }

  /** `text` without its secrets. Throws when it cannot be checked. */
  mask(text: string, file?: string): string {
    if (text.length > MAX_TEXT) throw new Error(`${Math.round(text.length / 1e6)} MB of text is too much to check`);
    const r = maskOutput(text, this.options(file));
    for (const m of r.matches) this.remember(m);
    return r.text;
  }

  /** What this window masks in one place, for text that is not a tool's: the values seen so far. */
  maskSeen(text: string): string {
    if (!this.seen.size || !text) return text;
    return maskOutput(text, { key: this.host.key(), seen: this.seen, extraPatterns: [], ignore: this.host.options().ignore }).text;
  }

  /** Why a call of a rehearsal must not run (`src/ui/skillTest.ts`); undefined for every other call. Asked first, whatever else allows it. */
  rehearsal: ((call: ToolCall) => string | undefined) | undefined;

  /* ------------------------------------------------------- before a call */

  /** A call that is about to run: placeholders in it, and whether the check works at all. */
  async before(call: ToolCall, signal?: AbortSignal): Promise<CallAnswer> {
    const answer = await this.checked(call);
    if (answer.deny) return answer;
    // Last, so the user is not asked about a call that would not run anyway.
    const no = await this.host.careful?.hold(call, signal);
    return no ? { deny: no } : answer;
  }

  /** Why a call may not touch what it names, for an engine whose protected files are held by its hooks (Grok). */
  readonly protects = new Map<EngineId, (call: ToolCall) => Promise<string | undefined>>();

  private async checked(call: ToolCall): Promise<CallAnswer> {
    const kept = await this.protects.get(call.engine)?.(call);
    if (kept) return { deny: kept };
    const broken = this.rehearsal?.(call) ?? this.host.rule?.(call);
    if (broken) return { deny: broken };
    if (!this.on) return {};
    const command = commandOfCall(call.input);
    // An MCP server's tool that takes a command is a shell too, whatever it is called.
    if (command !== undefined && !WRITE_TOOL.test(call.tool)) {
      const patch = /^\s*apply_patch\b/.test(command);
      if (patch) return this.restore(call);
      const names = placeholdersIn(command);
      if (names.length) return { deny: `${STOPPED_COMMAND}. ${names.join(', ')} ${names.length === 1 ? 'is' : 'are'} known to you by name only. Let the program read the value from its config file or an environment variable, or ask the user to save it for you (openhub_request).` };
    }
    if (WRITE_TOOL.test(call.tool)) return this.restore(call);
    try {
      this.selfTest();
    } catch (err) {
      const choice = await this.unchecked(call, err);
      if (choice === 'stop') return { deny: STOPPED_UNCHECKED };
    }
    return {};
  }

  /** Whether the check itself works: a secret in a sample is found. */
  private selfTest(): void {
    // Put together here, so that scanners of this repository do not take it for a real one.
    const sample = ['Zebra', 2291, 'x'].join('');
    if (!placeholdersIn(maskOutput(`password: ${sample}\n`, { key: this.host.key(), file: 'config.yml' }).text).length) throw new Error('the self test found nothing');
    this.host.options();
  }

  private restore(call: ToolCall): CallAnswer {
    const text = JSON.stringify(call.input ?? null);
    if (!text.includes('kept by OpenHub]')) return {};
    const own = fileOf(call.input);
    const files = own ? [own] : patchedFiles(commandOfCall(call.input) ?? str(record(call.input).input) ?? str(record(call.input).patchText) ?? str(record(call.input).patch) ?? '');
    if (files.length && files.every((f) => PROSE.test(f))) return {};
    const now = files.map((f) => {
      try {
        return fs.readFileSync(path.resolve(call.cwd ?? '.', f), 'utf8');
      } catch {
        return '';
      }
    });
    const missing = new Set<string>();
    const input = mapText(call.input, (s) => {
      let out = s;
      let left: string[] = [];
      now.forEach((current, i) => {
        const r = restorePlaceholders(out, current, this.options(files[i]));
        out = r.text;
        left = r.missing;
      });
      if (!now.length) left = placeholdersIn(out);
      for (const m of left) missing.add(m);
      return out;
    });
    if (missing.size) {
      const names = [...missing].join(', ');
      return { deny: `${names}: this is a placeholder for a secret. OpenHub can only put the value back into the file it came from${files.length ? `, and it is not in ${files.join(', ')}` : ''}. Leave the line out, use an environment variable, or ask the user to add the value.` };
    }
    return { input };
  }

  /* -------------------------------------------------------- after a call */

  /** What a tool gave back, for the model. `undefined`: nothing to change. */
  async after(call: ToolCall, result: unknown): Promise<{ result: unknown } | undefined> {
    await this.host.careful?.ran(call);
    if (!this.on) return undefined;
    const file = fileOf(call.input);
    const check = () => mapText(result, (s) => this.mask(s, file));
    let masked: unknown;
    try {
      masked = check();
    } catch {
      try {
        masked = check();
      } catch (err) {
        if ((await this.unchecked(call, err)) === 'continue') return undefined;
        return { result: mapText(result, (s) => (s.length > 40 ? STOPPED_UNCHECKED : s)) };
      }
    }
    this.learn(call, JSON.stringify(masked) ?? '');
    return JSON.stringify(masked) === JSON.stringify(result) ? undefined : { result: masked };
  }

  /**
   * A result with placeholders the filter made inside a sandbox, where it could not tell which values
   * they stand for: the files the command names are looked at for them.
   */
  private learn(call: ToolCall, text: string): void {
    const command = SHELL_TOOL.test(call.tool) ? commandOfCall(call.input) : undefined;
    const names = command ? placeholdersIn(text) : [];
    if (!names.length) return;
    const known = new Set([...this.seen].flatMap(([value, m]) => placeholdersIn(placeholderFor({ ...m, value }, this.host.key()))));
    if (names.every((n) => known.has(n))) return;
    for (const word of new Set(command!.split(/[\s"'`=;|&<>()]+/).filter((w) => /[./\\]/.test(w)).slice(0, 40))) {
      try {
        const file = path.resolve(call.cwd ?? '.', word);
        const st = fs.statSync(file);
        if (!st.isFile() || st.size > 1_000_000) continue;
        for (const m of checkOutput(fs.readFileSync(file, 'utf8'), this.options(file))) this.remember(m);
      } catch {
        /* not a file */
      }
    }
  }

  /** Told about every call that is refused, for an engine that does not report such a step itself. */
  onDeny: ((call: ToolCall, reason: string) => void) | undefined;

  /* ------------------------------------------------- when it cannot run */

  private slot(engine: EngineId, session: string | undefined): string {
    return `${engine}:${session ?? ''}`;
  }

  choice(engine: EngineId, session: string | undefined): OutputChoice | undefined {
    return this.choices.get(this.slot(engine, session));
  }

  setChoice(engine: EngineId, session: string | undefined, choice: OutputChoice | undefined): void {
    if (choice) this.choices.set(this.slot(engine, session), choice);
    else this.choices.delete(this.slot(engine, session));
  }

  /** Conversations that go on without the check, as `engine:session`. */
  continuing(): string[] {
    return [...this.choices].filter(([, c]) => c === 'continue').map(([slot]) => slot);
  }

  /** A new conversation has its id now: a choice made before it had one is its own. */
  adopt(engine: EngineId, session: string): void {
    const c = this.choices.get(this.slot(engine, undefined));
    if (!c) return;
    this.choices.delete(this.slot(engine, undefined));
    this.choices.set(this.slot(engine, session), c);
  }

  /** Stop or continue, asked once per conversation. */
  async unchecked(call: Pick<ToolCall, 'engine' | 'session' | 'tool' | 'input'>, why: unknown): Promise<OutputChoice> {
    const slot = this.slot(call.engine, call.session);
    const known = this.choices.get(slot);
    if (known) return known;
    const setting = this.host.whenUnchecked();
    if (setting !== 'ask') return setting;
    this.host.log.warn(`Secret check: could not check ${call.tool} (${why instanceof Error ? why.message : String(why)}). Asking.`);
    let asked = this.asking.get(slot);
    if (!asked) {
      const what = (commandOfCall(call.input) ?? (fileOf(call.input) ? path.basename(fileOf(call.input)!) : call.tool)).split('\n')[0].slice(0, 60);
      asked = this.host.ask({ engine: call.engine, session: call.session, what }).finally(() => this.asking.delete(slot));
      this.asking.set(slot, asked);
    }
    const choice = await asked;
    // The reply was stopped instead: nothing was chosen for the next one.
    if (!choice) return 'stop';
    this.choices.set(slot, choice);
    this.host.covered?.();
    return choice;
  }

  /* ------------------------------------------------------------ coverage */

  /** What an engine's check covers now, as the panel says it. */
  noteCoverage(engine: EngineId, c: OutputCoverage): void {
    const was = this.coverage.get(engine);
    if (was && was.level === c.level && was.note === c.note) return;
    this.coverage.set(engine, c);
    this.host.covered?.();
  }

  /** An engine hands its calls to OpenHub before they run, whatever they are checked for. */
  holds(engine: EngineId): boolean {
    const level = this.coverage.get(engine)?.level;
    return this.hooked && (level === 'checked' || level === 'partly');
  }

  coverageOf(engine: EngineId): OutputCoverage | undefined {
    if (!this.on) return { level: 'none', note: 'Switched off' };
    return this.coverage.get(engine);
  }

  /** How many times Codex's hooks have called. Codex runs a command even when its hook cannot start, so silence means that nothing was checked. */
  heard = 0;

  /** opencode's plugin has said that it runs, in the server with this id. */
  greeted(id: string): boolean {
    return this.hello.has(id);
  }

  /* --------------------------------------------------- the local address */

  /** `http://127.0.0.1:<port>/<token>`: engines add `/claude`, `/codex` or `/tool`. */
  start(): Promise<string> {
    this.listening ??= new Promise<string>((resolve, reject) => {
      const server = http.createServer((req, res) => void this.serve(req, res));
      server.requestTimeout = 0;
      server.once('error', (err) => {
        this.listening = undefined;
        reject(err);
      });
      server.listen(0, '127.0.0.1', () => {
        server.unref();
        resolve(`http://127.0.0.1:${(server.address() as { port: number }).port}/${this.token}`);
      });
      this.server = server;
    });
    return this.listening;
  }

  dispose(): void {
    this.server?.close();
    this.server?.closeAllConnections?.();
    this.server = undefined;
    this.listening = undefined;
  }

  private async serve(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const [, token, kind] = (req.url ?? '').split('?')[0].split('/');
    const reply = (status: number, body?: unknown) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(body === undefined ? '' : JSON.stringify(body));
    };
    // A web page cannot read the token; the origin is refused all the same.
    if (req.method !== 'POST' || token !== this.token || req.headers.origin) return reply(403);
    try {
      const chunks: Buffer[] = [];
      let size = 0;
      for await (const c of req) {
        size += (c as Buffer).length;
        if (size > MAX_BODY) return reply(413);
        chunks.push(c as Buffer);
      }
      const body = record(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      // The engine gave up on the call (the reply was stopped): a question about it is taken back.
      const gone = new AbortController();
      res.on('close', () => !res.writableFinished && gone.abort());
      if (kind === 'claude') return reply(200, await this.claude(body, gone.signal));
      if (kind === 'codex') return reply(200, await this.codex(body, gone.signal));
      if (kind === 'grok') return reply(200, (await this.grok(body, gone.signal)) ?? {});
      if (kind === 'seen') {
        for (const m of Array.isArray(body.found) ? body.found.map(record) : []) if (str(m.value)) this.remember({ value: str(m.value)!, kind: str(m.kind) ?? 'secret', name: str(m.name) ?? 'secret' });
        return reply(200);
      }
      if (kind === 'tool') return reply(200, await this.plugin(body, gone.signal));
      reply(404);
    } catch (err) {
      this.host.log.warn(`Secret check: ${err instanceof Error ? err.message : String(err)}`);
      if (!res.headersSent) reply(500);
    }
  }

  private hookCall(engine: EngineId, b: Record<string, unknown>): ToolCall {
    return { engine, session: str(b.session_id), tool: str(b.tool_name) ?? 'tool', input: b.tool_input, cwd: str(b.cwd), id: str(b.tool_use_id) };
  }

  /** Claude Code's `PreToolUse` and `PostToolUse` (HTTP hooks). */
  private async claude(b: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const call = this.hookCall('claude-code', b);
    const hookEventName = str(b.hook_event_name);
    if (hookEventName === 'PreToolUse') {
      const a = await this.before(call, signal);
      if (a.deny) return { hookSpecificOutput: { hookEventName, permissionDecision: 'deny', permissionDecisionReason: a.deny } };
      return a.input === undefined ? undefined : { hookSpecificOutput: { hookEventName, updatedInput: a.input } };
    }
    if (hookEventName !== 'PostToolUse') return undefined;
    const r = await this.after(call, b.tool_response);
    return r && { hookSpecificOutput: { hookEventName, updatedToolOutput: r.result } };
  }

  /** Grok's `PreToolUse` and `PostToolUse` (HTTP hooks, in its Claude-like form). */
  private async grok(b: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    const raw = this.hookCall('grok', b);
    const named = grokTool(raw.tool, raw.input);
    const call: ToolCall = { ...raw, ...named };
    const hookEventName = str(b.hook_event_name);
    if (hookEventName === 'PreToolUse') {
      const a = await this.before(call, signal);
      if (a.deny) return { hookSpecificOutput: { hookEventName, permissionDecision: 'deny', permissionDecisionReason: a.deny } };
      // Only a written file gets another input, and its input is the same under both names.
      return a.input === undefined ? undefined : { hookSpecificOutput: { hookEventName, updatedInput: a.input } };
    }
    if (hookEventName !== 'PostToolUse') return undefined;
    const r = await this.after(call, grokResultText(b.tool_response));
    return r && { hookSpecificOutput: { hookEventName, updatedToolOutput: typeof r.result === 'string' ? r.result : JSON.stringify(r.result) } };
  }

  /** The shell filter's sh script, for engines whose commands are started through it. */
  private filter: string | undefined;

  /** Codex's hooks (through `outputHook.js`). A command also gets the filter around it: Codex reads what it prints while it still runs. */
  private async codex(b: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    this.heard++;
    const call = this.hookCall('codex', b);
    const hookEventName = str(b.hook_event_name);
    if (hookEventName === 'PreToolUse') {
      const a = await this.before(call, signal);
      if (a.deny) {
        this.onDeny?.(call, a.deny);
        return { hookSpecificOutput: { hookEventName, permissionDecision: 'deny', permissionDecisionReason: a.deny } };
      }
      const input = record(a.input ?? call.input);
      const command = str(input.command);
      const wrap = this.on && process.platform !== 'win32' && this.filter && call.tool === 'Bash' && command && !/^\s*apply_patch\b/.test(command);
      if (!wrap && a.input === undefined) return undefined;
      return { hookSpecificOutput: { hookEventName, permissionDecision: 'allow', updatedInput: wrap ? { ...input, command: filtered(this.filter!, command) } : input } };
    }
    if (hookEventName !== 'PostToolUse') return undefined;
    const r = await this.after({ ...call, input: mapText(call.input, unfiltered) }, b.tool_response);
    return r && { decision: 'block', reason: typeof r.result === 'string' ? r.result : JSON.stringify(r.result) };
  }

  /** opencode's plugin (`src/engines/opencode/checkPlugin.ts`). */
  private async plugin(b: Record<string, unknown>, signal: AbortSignal): Promise<unknown> {
    if (b.event === 'hello') {
      this.hello.add(str(b.id) ?? '');
      return { ok: true };
    }
    const call: ToolCall = { engine: 'opencode', session: str(b.session), tool: str(b.tool) ?? 'tool', input: b.input, cwd: str(b.cwd), id: str(b.call) };
    if (b.event === 'before') return this.before(call, signal);
    return (await this.after(call, b.result)) ?? {};
  }

  /* ------------------------------------------------- the programs' files */

  /** The state file the filter reads (see `src/filter/state.ts`), written again when a setting changed. */
  syncState(): string {
    const o = this.host.options();
    const file = path.join(this.host.storageDir, 'output-filter', `state-${createHash('sha256').update(this.token).digest('hex').slice(0, 12)}.json`);
    const state: FilterState = { check: this.on, key: this.host.key(), extraPatterns: [...(o.extraPatterns ?? [])], ignore: [...(o.ignore ?? [])], ...(o.allowed?.hashes.length ? { allowed: o.allowed } : {}) };
    const text = JSON.stringify(state);
    if (text === this.stateWritten && fs.existsSync(file)) return file;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text, { encoding: 'utf8', mode: 0o600 });
    this.stateWritten = text;
    return file;
  }

  /** The environment a CLI needs so that the filter finds its state. */
  filterEnv(): Record<string, string> {
    try {
      this.stateFile = this.syncState();
    } catch (err) {
      // The last one written still holds; whether the check works at all is asked before each call.
      this.host.log.warn(`Secret check: ${err instanceof Error ? err.message : String(err)}`);
    }
    return this.stateFile ? { [FILTER_ENV]: this.stateFile } : {};
  }

  private script(name: string, lines: string[], mode = 0o755): string {
    const body = lines.join('\n') + '\n';
    const file = path.join(this.host.storageDir, 'output-filter', name);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    let now = '';
    try {
      now = fs.readFileSync(file, 'utf8');
    } catch {
      /* not written yet */
    }
    if (now !== body) fs.writeFileSync(file, body, { encoding: 'utf8', mode });
    return file;
  }

  /** `filter.sh <command>` runs a command with its output masked. */
  filterScript(): string {
    const node = this.host.execPath ?? process.execPath;
    const file = this.script('filter.sh', ['#!/bin/sh', '# Written by OpenHub: masks secrets in what an agent\'s command prints. Safe to delete: OpenHub writes it again.', 'ELECTRON_RUN_AS_NODE=1', 'export ELECTRON_RUN_AS_NODE', `exec ${quote(shPath(node))} ${quote(shPath(path.join(this.host.distDir, 'outputFilter.js')))} "\${OPENHUB_FILTER_SHELL:--}" "$@"`]);
    this.filter = shPath(file);
    return this.filter;
  }

  /**
   * What Claude Code runs before each shell command (`CLAUDE_ENV_FILE`): it hands the whole command to
   * the filter, which starts the shell again. Not `CLAUDE_CODE_SHELL_PREFIX`: Claude Code starts MCP servers with
   * that too, and on Windows a sh script cannot be started that way, so every one of them failed.
   * @param users the file the user has named there: it still runs
   */
  commandFile(users?: string): string {
    const filter = quote(this.filterScript());
    return this.script('command.sh', [
      '# Written by OpenHub: masks secrets in what an agent\'s command prints. Safe to delete: OpenHub writes it again.',
      'if [ -z "${OPENHUB_FILTERED:-}" ]; then',
      '  OPENHUB_FILTERED=1; export OPENHUB_FILTERED',
      `  if [ -n "\${BASH_EXECUTION_STRING:-}" ]; then exec ${filter} "$BASH_EXECUTION_STRING"; fi`,
      `  if [ -n "\${ZSH_EXECUTION_STRING:-}" ]; then exec ${filter} "$ZSH_EXECUTION_STRING"; fi`,
      'fi',
      'unset OPENHUB_FILTERED',
      ...(users ? [`. ${quote(shPath(users))}`] : []),
    ], 0o644);
  }

  /** What Codex starts as its hook, as one command line. The address is in its environment (`OPENHUB_CHECK_URL`), so the command stays the same and Codex's trust in it too. */
  private hookFile: string | undefined;

  /** What the hooks need in the environment of the engine that starts them. */
  hookEnv(): Record<string, string> {
    this.hookCommand();
    return this.hookFile ? { [HOOK_ENV]: this.hookFile } : {};
  }

  hookCommand(): string {
    const node = this.host.execPath ?? process.execPath;
    const js = path.join(this.host.distDir, 'outputHook.js');
    if (process.platform === 'win32') {
      const file = this.script('hook.cmd', ['@echo off', 'setlocal DisableDelayedExpansion', 'set ELECTRON_RUN_AS_NODE=1', `"${node}" "${js}" "%OPENHUB_CHECK_URL%/codex"`].map((l) => l + '\r'));
      // A quoted path, or one with a space or `&`, does not survive the quotes Codex adds, and Codex then
      // goes on without the hook. So the command names a variable, and the inner cmd reads the quoted
      // path from it. This form runs the same from cmd, Windows PowerShell and PowerShell 7.
      this.hookFile = `"${file}"`;
      return `cmd /d /v:on /c !${HOOK_ENV}!`;
    }
    const file = this.script('hook.sh', ['#!/bin/sh', '# Written by OpenHub: hands a tool call to the secret check. Safe to delete: OpenHub writes it again.', 'ELECTRON_RUN_AS_NODE=1', 'export ELECTRON_RUN_AS_NODE', `exec ${quote(node)} ${quote(js)} "$OPENHUB_CHECK_URL/codex"`]);
    return quote(file);
  }
}

const quote = (s: string) => `'${s.replace(/'/g, `'\\''`)}'`;

/** A command inside the filter, in the shell that runs it (`bash -lc '…'` names itself `$0`). */
export const filtered = (script: string, command: string): string => `OPENHUB_FILTER_SHELL="$0" ${quote(script)} ${quote(command)}`;
const WRAPPED = /^OPENHUB_FILTER_SHELL="\$0" '(?:[^']|'\\'')*' '((?:[^']|'\\'')*)'$/;
/** The command as the agent wrote it, for the chat. */
export function unfiltered(command: string): string {
  const m = WRAPPED.exec(command);
  return m ? m[1].replace(/'\\''/g, "'") : command;
}
