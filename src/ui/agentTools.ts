import * as path from 'node:path';
import { findChrome, lookAtApp, lookText } from '../core/appView';
import { errorMessage } from '../core/engine';
import type { Logger } from '../core/engine';
import { hasWebApp } from '../core/projectScan';
import type { ToolAnswer, VaultCaller } from '../core/vaultBridge';
import { APP_TOOL, CODE_SEARCH_TOOL, LOOK_TOOL, RENAME_TOOL } from '../shared/agentTools';
import type { AgentTool } from '../shared/agentTools';
import type { EngineId } from '../shared/types';

export interface CodePlace {
  /** Absolute. */
  file: string;
  line: number;
  text: string;
}
export interface RenamePlan {
  /** Absolute paths with the number of places changed in each. */
  files: { file: string; places: number }[];
  /** Files with unsaved changes in the editor: renaming would mix with them. */
  unsaved: string[];
  /** Files that hold the name too but are not part of it: another symbol, a comment, or something the language server does not know. */
  also: string[];
  apply(): Promise<boolean>;
}
/** The editor's language server; the extension uses VS Code's, the tests a plain object. */
export interface CodeIntel {
  find(what: 'definition' | 'uses', at: { symbol: string; file?: string; line?: number; root: string }, signal: AbortSignal): Promise<{ places: CodePlace[]; also: string[] }>;
  /** What renaming would change; nothing is changed before `apply`. */
  rename(at: { symbol: string; file: string; line?: number; root: string; to: string }, signal: AbortSignal): Promise<RenamePlan | undefined>;
}

export interface AgentToolsHost {
  log: Logger;
  code: CodeIntel | undefined;
  cwd(): string | undefined;
  /** Worktree folders of this project, where agents work too. */
  folders(): string[];
  config<T>(key: string, fallback: T): T;
  env(): NodeJS.ProcessEnv;
  trusted(): boolean;
  /** The pattern that protects a file from agents, if one does. */
  protectedBy(file: string): string | undefined;
  /** `no`: the agent may change nothing now; `ask`: the user is asked first; `yes`: like its own edits. */
  mayEdit(engine: EngineId): 'yes' | 'ask' | 'no';
  ask(caller: VaultCaller, title: string, detail: string, signal: AbortSignal): Promise<boolean>;
  /** OpenHub itself, for "turn on sound" or "remember that" (`src/ui/appTool.ts`). */
  app(caller: VaultCaller, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer>;
  /** The tool changed these files (relative to `root`). */
  edited(files: string[]): void;
}

const MAX_PLACES = 80;
const RENAMES_ASK_FILES = 12;
const no = (text: string): ToolAnswer => ({ text, isError: true });
const inside = (root: string, file: string): boolean => {
  const rel = path.relative(root, file);
  return !!rel && !rel.startsWith('..') && !path.isAbsolute(rel);
};
const slashes = (f: string): string => f.split(path.sep).join('/');

/** Runs OpenHub's own tools for agents (`src/shared/agentTools.ts`), the same way for every engine. */
export class AgentTools {
  private chrome: string | undefined;
  private web = false;
  private looked = false;

  constructor(private readonly c: AgentToolsHost) {}

  /** Find out whether there is a web app to look at, and a browser to do it with. Cheap; run when the folder opens. */
  async prepare(): Promise<void> {
    const root = this.c.cwd();
    [this.chrome, this.web] = await Promise.all([findChrome(this.c.config<string>('agentTools.chromePath', '') || undefined, this.c.env()).catch(() => undefined), root ? hasWebApp(root).catch(() => false) : false]);
    this.looked = true;
  }

  /** Why the browser tool is not offered here; undefined when it is. */
  get appWhy(): string | undefined {
    if (!this.looked) return undefined;
    if (!this.c.cwd()) return 'Open a folder with a web app to use it.';
    return !this.web ? 'No web app found in this project.' : !this.chrome ? 'Needs Chrome, Edge or Chromium on this computer.' : undefined;
  }

  /** The tools offered now. Each costs a few words in every chat, so only the ones that can work. */
  offered(): AgentTool[] {
    if (!this.c.trusted()) return [];
    const own = this.c.config<boolean>('agentTools.openhub', true) !== false ? ([APP_TOOL] as const) : [];
    if (!this.c.cwd()) return [...own];
    const code = !!this.c.code && this.c.config<boolean>('agentTools.code', true) !== false;
    const app = this.web && !!this.chrome && this.c.config<boolean>('agentTools.app', true) !== false;
    return [...(code ? [CODE_SEARCH_TOOL, RENAME_TOOL] as const : []), ...(app ? [LOOK_TOOL] as const : []), ...own];
  }

  /** The folder the caller works in: the project's, or one of its worktrees. */
  private root(caller: VaultCaller): string | undefined {
    const main = this.c.cwd();
    const at = caller.cwd;
    return (at && this.c.folders().find((f) => f === at || inside(f, at))) || main;
  }

  async call(caller: VaultCaller, tool: AgentTool, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    if (tool === APP_TOOL && this.offered().includes(tool)) return this.c.app(caller, args, signal).catch((err) => no(errorMessage(err)));
    const root = this.root(caller);
    if (!root || !this.offered().includes(tool)) return no('This tool is switched off now.');
    try {
      if (tool === LOOK_TOOL) return await this.look(args, signal);
      if (tool === CODE_SEARCH_TOOL) return await this.search(root, args, signal);
      return await this.rename(caller, root, args, signal);
    } catch (err) {
      return no(signal.aborted ? 'Stopped.' : errorMessage(err));
    }
  }

  private async look(args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    const hosts = this.c.config<unknown>('agentTools.appHosts', []);
    const l = await lookAtApp({ chrome: this.chrome!, url: String(args.url ?? ''), width: Number(args.width) || undefined, height: Number(args.height) || undefined, env: this.c.env(), hosts: Array.isArray(hosts) ? hosts.map(String) : [], signal });
    return { text: lookText(l), isError: false, image: { mime: 'image/png', data: l.picture.toString('base64') } };
  }

  /** A path from the agent as an absolute one inside the project; throws for anything else. */
  private file(root: string, raw: unknown): string | undefined {
    if (typeof raw !== 'string' || !raw.trim()) return undefined;
    const file = path.resolve(root, raw.trim());
    if (!inside(root, file)) throw new Error(`${raw} is outside the project.`);
    const by = this.c.protectedBy(file);
    if (by) throw new Error(`${raw} is protected by the user (${by}).`);
    return file;
  }

  private symbol(raw: unknown): string {
    // "Auth.verify", "verify()": the language server wants the name itself.
    const s = String(raw ?? '').trim().replace(/\(.*$/s, '').split(/[.#]|::/).pop() ?? '';
    if (!/^[\p{L}\p{N}_$-]+$/u.test(s)) throw new Error('Give the name of one symbol, for example verifyToken.');
    return s;
  }

  private async search(root: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    const what = args.find === 'definition' ? 'definition' : 'uses';
    const symbol = this.symbol(args.symbol);
    const file = this.file(root, args.file);
    const found = await this.c.code!.find(what, { symbol, file, line: Number(args.line) || undefined, root }, signal);
    const all = found.places.filter((p) => !this.c.protectedBy(p.file));
    const also = this.also(root, found.also);
    if (!all.length) return { text: `No matches found`, isError: false };
    // One line per place, "file:line:text": what agents know from grep, and what the chat turns into links.
    const lines = all.slice(0, MAX_PLACES).map((p) => `${inside(root, p.file) ? slashes(path.relative(root, p.file)) : slashes(p.file)}:${p.line}:${p.text.trim().slice(0, 200)}`);
    if (all.length > MAX_PLACES) lines.push(`(Results truncated: ${all.length - MAX_PLACES} more matches. Search in one file with "file".)`);
    if (also && what === 'uses') lines.push(`(${also})`);
    return { text: lines.join('\n'), isError: false };
  }

  /** The language server's answer against a plain text search: what it left out is said, not hidden. */
  private also(root: string, files: string[]): string {
    const list = files.filter((f) => !this.c.protectedBy(f)).map((f) => slashes(path.relative(root, f)));
    if (!list.length) return '';
    return `The name is also in ${list.slice(0, 8).join(', ')}${list.length > 8 ? ` and ${list.length - 8} more files` : ''}: a comment, a string or another symbol, or a use the editor does not know. Look there if it matters.`;
  }

  private async rename(caller: VaultCaller, root: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolAnswer> {
    const may = this.c.mayEdit(caller.engine);
    if (may === 'no') return no('Nothing may be changed in this mode. Put the rename in your plan.');
    const symbol = this.symbol(args.symbol);
    const to = String(args.new_name ?? '').trim();
    if (!/^[\p{L}\p{N}_$-]+$/u.test(to)) return no('new_name has to be one name, for example checkToken.');
    const file = this.file(root, args.file);
    if (!file) return no('Say in which file the symbol is.');
    const plan = await this.c.code!.rename({ symbol, file, line: Number(args.line) || undefined, root, to }, signal);
    if (!plan?.files.length) return no(`The editor cannot rename ${symbol} there. Its language server may not support it; edit the places yourself.`);
    const rel = (f: string) => slashes(path.relative(root, f));
    const outside = plan.files.find((f) => !inside(root, f.file) || rel(f.file).includes('node_modules/'));
    if (outside) return no(`${symbol} is also used outside the project (${outside.file}), so it was not renamed.`);
    const kept = plan.files.find((f) => this.c.protectedBy(f.file));
    if (kept) return no(`${rel(kept.file)} is protected by the user, so nothing was renamed.`);
    if (plan.unsaved.length) return no(`The user has unsaved changes in ${plan.unsaved.map(rel).join(', ')}. Ask them to save first.`);
    const places = plan.files.reduce((n, f) => n + f.places, 0);
    const list = plan.files.map((f) => `${rel(f.file)}: ${f.places}`).join('\n');
    if (may === 'ask' && !(await this.c.ask(caller, `Rename ${symbol} to ${to} in ${plan.files.length} ${plan.files.length === 1 ? 'file' : 'files'}?`, list.split('\n').slice(0, RENAMES_ASK_FILES).join('\n'), signal))) return no('The user declined this.');
    const also = this.also(root, plan.also);
    if (signal.aborted) return no('Stopped.');
    if (!(await plan.apply())) return no('The editor did not accept the change. Nothing was renamed.');
    this.c.edited(plan.files.map((f) => rel(f.file)));
    return { text: `Renamed ${symbol} to ${to}: ${places} ${places === 1 ? 'place' : 'places'} in ${plan.files.length} ${plan.files.length === 1 ? 'file' : 'files'}, saved.\n${list}${also ? `\n${also}` : ''}`, isError: false };
  }
}
