import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { CATALOG } from '../core/harnessCatalog';
import { addEverywhere, removeFromClaude, removeFromCodex, removeFromGrok, removeFromOpencode, resolveServer } from '../core/mcpInstall';
import type { McpAddResult, McpTargets } from '../core/mcpInstall';
import { findExecutable, runCapture } from '../core/process';
import { folderChecksum, readFolder } from '../core/skillArchive';
import type { ArchiveFile } from '../core/skillArchive';
import { checkSkillFiles } from '../core/skillChecks';
import { SkillInstaller, scopeDirs, skillDescription } from '../core/skillInstaller';
import type { InstallerEnv, ManifestServer, ManifestSkill } from '../core/skillInstaller';
import type { KeyValueStore } from '../core/usageLedger';
import { NO_AGENT_SETUP, catalogRequestUrl, scopeFolder, sourceUrl, withRequires } from '../shared/agentSetup';
import { isOwnSkill, readSkillText, skillFilesOf } from '../shared/skillOffers';
import type { SkillText } from '../shared/skillOffers';
import type { AgentSetupAction, AgentSetupView, CatalogEntry, EngineReach, EngineResult, Finding, InstalledItem, NeedsYou, ProgressRow, SetupOpenView, SetupRun, SetupScope } from '../shared/agentSetup';
import { repoSlug } from '../shared/feedback';
import type { ViewState } from '../shared/protocol';
import { ENGINE_LABELS } from '../shared/types';
import type { EngineId } from '../shared/types';
import type { ControllerHost } from './controller';

/**
 * What agent setup needs from the machine the extension host runs on. `src/extension.ts` gives
 * the real one; the tests give a temporary home and a local archive instead of GitHub.
 */
export interface AgentSystem {
  home: string;
  platform: NodeJS.Platform;
  env: NodeJS.ProcessEnv;
  /** GitHub's archive of a pinned commit (`downloadArchive`), only ever on the user's click. */
  fetchArchive(repo: string, commit: string, signal?: AbortSignal): Promise<Uint8Array>;
  /** Show a folder in the system's file manager. */
  reveal(folder: string): Promise<void>;
  /** Whether VS Code offers chat models (Copilot). */
  copilot(): Promise<boolean>;
  /** Tests only: fixture entries instead of the shipped catalog (whose pins need GitHub's archives). */
  catalog?: CatalogEntry[];
}

export interface AgentSetupHost {
  host: ControllerHost;
  state(): Readonly<ViewState>;
  set(patch: Partial<AgentSetupView>): void;
  openSheet(): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  /** A skill was installed, changed or removed: the engines and the suggestions look again. */
  skillsChanged?(): void;
}

/** "Not now" and "Don't show again" of the welcome line, in the storage every window shares. */
const OFFER_KEY = 'agentSetup.offer';
const LATER_MS = 7 * 24 * 60 * 60_000;
/** Programs the catalog's "needs" lines name. */
const TOOLS = ['node', 'npx', 'git', 'python3', 'python', 'uv', 'uvx', 'gh', 'databricks', 'ggshield', 'soffice', 'pandoc', 'serena'];
const DATABRICKS_DOCS = 'https://docs.databricks.com/aws/en/dev-tools/cli/install';

/**
 * Agent setup for `ChatController` (owned as `controller.agentSetup`): the welcome line, the
 * setup sheet's data, installs and removals. Every change happens on the user's click; the only
 * request is GitHub's archive of a pinned commit (see `src/core/skillDownload.ts`).
 */
export class AgentSetup {
  private installer: SkillInstaller | undefined;
  private running: AbortController | undefined;
  private exes = new Map<string, string | undefined>();

  constructor(private readonly c: AgentSetupHost) {}

  private get v(): AgentSetupView {
    return this.c.state().agentSetup;
  }
  private get system(): AgentSystem | undefined {
    return this.c.host.agentSystem;
  }
  private get list(): CatalogEntry[] {
    return this.system?.catalog ?? CATALOG.entries;
  }
  entries(): CatalogEntry[] {
    return this.list;
  }
  private entry(id: string): CatalogEntry | undefined {
    return this.list.find((e) => e.id === id);
  }
  private store(): KeyValueStore {
    return this.c.host.globalState ?? this.c.host.state;
  }

  initial(): AgentSetupView {
    return { ...NO_AGENT_SETUP, hasProject: !!this.c.host.cwd() };
  }

  /** A tool's own page with its setup steps: the link comes from the catalog, never from the message. */
  private async setupSteps(id: string): Promise<void> {
    const e = this.entry(id);
    if (e?.kind === 'tool' && e.setupUrl && /^https:\/\//.test(e.setupUrl)) await this.c.host.openExternal(e.setupUrl);
  }

  dispose(): void {
    this.running?.abort();
  }

  private env(): InstallerEnv | undefined {
    const sys = this.system;
    const storageDir = this.c.host.storageDir;
    if (!sys || !storageDir) return undefined;
    return {
      home: sys.home,
      cwd: this.c.host.cwd(),
      platform: sys.platform,
      claudeDir: sys.env.CLAUDE_CONFIG_DIR || undefined,
      opencodeConfigDir: path.join(sys.env.XDG_CONFIG_HOME || path.join(sys.home, '.config'), 'opencode'),
      storageDir,
      fetchArchive: (repo, commit, signal) => sys.fetchArchive(repo, commit, signal),
    };
  }

  private skills(): SkillInstaller | undefined {
    const env = this.env();
    if (!env) return undefined;
    // The project can change (another folder opened in this window): the installer follows it.
    if (!this.installer || this.installer.env.cwd !== env.cwd) this.installer = new SkillInstaller(env);
    return this.installer;
  }

  /** At start: should the welcome screen offer setup? Not once something is installed or the user said no. */
  async check(): Promise<void> {
    const o = this.store().get<{ later?: number; never?: boolean }>(OFFER_KEY) ?? {};
    const answered = o.never || (o.later !== undefined && Date.now() - o.later < LATER_MS);
    const installed = (await this.skills()?.manifest())?.items.length ?? 0;
    this.c.set({ offer: !answered && installed === 0 && !!this.system, hasProject: !!this.c.host.cwd() });
  }

  async handle(a: AgentSetupAction): Promise<void> {
    switch (a.kind) {
      case 'open':
        await this.open(a.view);
        return;
      case 'offer': {
        const o = this.store().get<{ later?: number; never?: boolean }>(OFFER_KEY) ?? {};
        await this.store().update(OFFER_KEY, a.answer === 'never' ? { ...o, never: true } : { ...o, later: Date.now() });
        this.c.set({ offer: false });
        return;
      }
      case 'install':
        return this.install(a.ids, a.scope, a.inputs ?? {}, a.acceptFindings ?? []);
      case 'update':
        return this.install([a.id], a.scope, {}, [], true);
      case 'remove':
        return this.remove(a.id, a.scope);
      case 'linkClaude':
        return this.linkFound(a.folder);
      case 'openFolder':
        return this.openFolder(a.folder, a.scope);
      case 'readSkill':
        return this.readSkill(a.id);
      case 'setupSteps':
        return this.setupSteps(a.id);
      case 'request':
        return this.request(a);
      case 'runCommand': {
        const need = this.v.run?.result?.needs.find((n) => n.id === a.id);
        if (need?.command) this.c.host.runInTerminal('OpenHub: agent setup', need.command);
        else if (need?.link) await this.c.host.openExternal(need.link);
        return;
      }
      case 'refresh':
        return this.refresh();
      case 'dismissRun':
        this.c.set({ run: undefined });
        return;
    }
  }

  /** Open the sheet on Start here, Installed or the MCP servers of Browse all, with the catalog and what is there now. */
  async open(view: SetupOpenView): Promise<void> {
    const tab: SetupOpenView = view === 'manage' || view === 'servers' ? view : 'setup';
    this.c.set({ catalog: this.list, installsDate: this.system?.catalog ? undefined : CATALOG.installsDate, open: { view: tab, nonce: Date.now() }, offer: false, hasProject: !!this.c.host.cwd() });
    this.c.openSheet();
    await this.refresh();
  }

  private async exe(name: string): Promise<string | undefined> {
    if (this.exes.has(name)) return this.exes.get(name);
    const sys = this.system;
    const configured = name === 'opencode' ? this.c.host.config<string>('opencode.path', '') : name === 'claude' ? this.c.host.config<string>('claudeCode.path', '') : name === 'codex' ? this.c.host.config<string>('codex.path', '') : name === 'grok' ? this.c.host.config<string>('grok.path', '') : '';
    const found = sys ? await findExecutable(name, configured, sys.env, sys.home, sys.platform).catch(() => undefined) : undefined;
    this.exes.set(name, found);
    return found;
  }

  /** Which engines are installed (opencode, Claude Code and Codex on PATH; Copilot models; a Direct provider). */
  async engines(): Promise<EngineReach[]> {
    const sys = this.system;
    const [oc, claude, codex, grok] = await Promise.all([this.exe('opencode'), this.exe('claude'), this.exe('codex'), this.exe('grok')]);
    let version: string | undefined;
    if (oc) {
      const out = await runCapture(oc, ['--version'], { env: sys?.env, timeoutMs: 15_000 }).catch(() => undefined);
      version = /(\d+)\.\d+/.exec(out?.stdout ?? '')?.[1];
    }
    const copilot = (await sys?.copilot().catch(() => false)) ?? false;
    const direct = this.c.host.config<unknown[]>('providers', []).length > 0;
    return [
      { engine: 'opencode', found: !!oc, version },
      { engine: 'claude-code', found: !!claude },
      { engine: 'codex', found: !!codex },
      { engine: 'grok', found: !!grok },
      { engine: 'vscode-lm', found: copilot },
      { engine: 'direct', found: direct },
    ];
  }

  /** Read again: engines, programs, what is installed and what else is on this computer. */
  async refresh(): Promise<void> {
    this.exes.clear();
    const inst = this.skills();
    const [engines, tools] = await Promise.all([this.engines(), this.tools()]);
    if (!inst) return this.c.set({ engines, tools });
    const reach = new Set(engines.filter((e) => e.found).map((e) => e.engine));
    const manifest = await inst.manifest();
    const installed: InstalledItem[] = [];
    for (const item of manifest.items) {
      const entry = this.entry(item.id);
      if (item.kind === 'skill') {
        if (item.scope === 'project' && path.resolve(item.project ?? '') !== path.resolve(this.c.host.cwd() ?? '')) continue;
        const sees: EngineId[] = [];
        if (reach.has('opencode')) sees.push('opencode');
        if (reach.has('claude-code') && (await inst.claudeSees(item.folder, item.scope))) sees.push('claude-code');
        if (reach.has('codex')) sees.push('codex');
        if (reach.has('grok')) sees.push('grok');
        if (reach.has('vscode-lm')) sees.push('vscode-lm');
        if (reach.has('direct')) sees.push('direct');
        installed.push({ id: item.id, kind: 'skill', name: item.name, publisher: entry?.publisher ?? (isOwnSkill(item.id) ? 'You' : ''), scope: item.scope, checksum: item.checksum, folder: item.folder, engines: sees, update: !!entry?.source.checksum && entry.source.checksum !== item.checksum, problem: await inst.intact(item, isOwnSkill(item.id)) });
      } else {
        installed.push({ id: item.id, kind: 'mcp', name: entry?.name ?? item.name, publisher: entry?.publisher ?? '', scope: 'user', engines: Object.keys(item.engines).filter((e): e is EngineId => e in ENGINE_LABELS) });
      }
    }
    this.c.set({ engines, tools, installed, found: await inst.found() });
  }

  private async tools(): Promise<Record<string, boolean>> {
    const out: Record<string, boolean> = {};
    await Promise.all(TOOLS.map(async (t) => (out[t] = !!(await this.exe(t)))));
    return out;
  }

  /* ----------------------------------------------------------------- install */

  private setRun(run: SetupRun | undefined): void {
    this.c.set({ run });
  }

  private row(run: SetupRun, id: string, patch: Partial<ProgressRow>): void {
    run.rows = run.rows.map((r) => (r.id === id ? { ...r, ...patch } : r));
    this.setRun({ ...run });
  }

  /**
   * Install the selection (with what each entry requires) for a scope. Skills are downloaded at
   * their pinned commit, checked against the pin, scanned, written and linked; Databricks' skills
   * are handed to its CLI in a terminal; MCP servers are added to every installed engine.
   */
  async install(ids: string[], scope: SetupScope, inputs: Record<string, Record<string, string>>, accept: string[], update = false): Promise<void> {
    if (this.v.run && !this.v.run.done) return this.c.notify('info', 'Agent setup is still working. Wait for it to finish.');
    const inst = this.skills();
    if (!inst) return this.c.notify('error', 'Agent setup is not available in this window: OpenHub has no storage folder here.');
    if (scope === 'project' && !this.c.host.cwd()) return this.c.notify('warn', 'Open a folder first: "This project" installs into its .agents/skills.');
    // A tool is set up by the user from its own page: OpenHub installs none, whatever the message asks for.
    const tools = ids.map((id) => this.entry(id)).filter((e) => e?.kind === 'tool');
    const entries = withRequires(ids, this.list).map((id) => this.entry(id)).filter((e): e is CatalogEntry => !!e && e.kind !== 'tool');
    if (tools.length) this.c.notify('warn', `${tools.map((e) => e!.name).join(', ')}: OpenHub does not install external tools. Open ${tools.length === 1 ? 'its' : 'their'} setup steps instead.`);
    if (!entries.length) return;
    const run: SetupRun = { scope, done: false, rows: entries.map((e) => ({ id: e.id, name: e.name, state: 'waiting', note: 'waiting' })) };
    this.setRun(run);
    this.running = new AbortController();
    const signal = this.running.signal;
    const engines = await this.engines();
    const found = (e: EngineId) => engines.some((x) => x.engine === e && x.found);
    const findings: Finding[] = [];
    const needs: NeedsYou[] = [];
    let skills = 0;
    let servers = 0;
    let failed = 0;
    const added: { entry: CatalogEntry; results: McpAddResult[] }[] = [];

    for (const e of entries.filter((x) => x.kind === 'skill' && !x.install)) {
      if (signal.aborted) break;
      this.row(run, e.id, { state: 'running', note: 'downloading…' });
      try {
        const files = await inst.fetchSkill(e, signal);
        this.row(run, e.id, { note: 'checking files…' });
        // The lines the checks flag in this pin were read when it was pinned (`source.findings`); more than that holds it back.
        const flagged = checkSkillFiles(e.id, files);
        const reviewed = e.source.findings ?? 0;
        if (flagged.length > reviewed && !accept.includes(e.id)) {
          findings.push(...flagged);
          failed++;
          this.row(run, e.id, { state: 'failed', note: `held back: ${flagged.length === 1 ? '1 line' : `${flagged.length} lines`} to read` });
          continue;
        }
        await inst.install(e, files, scope, { claude: found('claude-code') });
        skills++;
        const known = flagged.length ? ` · ${flagged.length} flagged ${flagged.length === 1 ? 'line' : 'lines'}, reviewed` : '';
        this.row(run, e.id, { state: 'done', note: `${update ? 'checked · updated' : 'checked · installed'}${known}` });
      } catch (err) {
        failed++;
        this.row(run, e.id, { state: 'failed', note: err instanceof Error ? err.message : String(err) });
      }
    }
    inst.clearCache();

    const databricks = entries.filter((e) => e.install === 'databricks-cli');
    if (databricks.length) {
      const cli = await this.exe('databricks');
      const command = databricks.map((e) => `databricks aitools install ${e.source.skill}`).join('; ');
      for (const e of databricks) this.row(run, e.id, cli ? { state: 'done', note: 'handed to databricks aitools' } : { state: 'skipped', note: 'needs the Databricks CLI' });
      if (cli) this.c.host.runInTerminal('Databricks skills', command);
      needs.push(cli ? { id: 'databricks', title: 'Databricks skills', text: `Installing in a terminal with \`${command}\`. Databricks' CLI writes them into each engine's folder; update them later with \`databricks aitools update\`.` } : { id: 'databricks', title: 'Databricks skills', text: 'These are installed by the Databricks CLI, which is not on this computer. Install it, then choose them again.', link: DATABRICKS_DOCS });
    }

    const mcp = entries.filter((e) => e.kind === 'mcp' && e.mcp);
    if (mcp.length) {
      const targets = await this.targets(engines);
      for (const e of mcp) {
        const m = e.mcp!;
        this.row(run, e.id, { state: 'running', note: 'adding to your engines…' });
        try {
          const server = resolveServer(m, inputs[e.id]);
          const results = await addEverywhere(server, targets);
          const ok = results.filter((r) => r.ok);
          if (!ok.length) throw new Error(results.map((r) => r.error).filter(Boolean).join(' ') || 'No engine to add it to.');
          await inst.updateManifest((man) => {
            const prev = man.items.find((i): i is ManifestServer => i.kind === 'mcp' && i.id === e.id);
            const where: ManifestServer['engines'] = { ...(prev?.engines ?? {}) };
            // Only what OpenHub added is OpenHub's to remove later; a server that was there already stays the user's.
            for (const r of results.filter((x) => x.state === 'added')) for (const id of r.engine === 'settings' ? (['direct', 'vscode-lm'] as const) : [r.engine]) where[id] = r.where ?? '';
            man.items = man.items.filter((i) => !(i.kind === 'mcp' && i.id === e.id));
            man.items.push({ id: e.id, kind: 'mcp', scope: 'user', name: m.server, engines: where, installedAt: Date.now() });
          });
          servers++;
          added.push({ entry: e, results });
          const bad = results.filter((r) => !r.ok);
          this.row(run, e.id, { state: bad.length ? 'failed' : 'done', note: bad.length ? `added to ${ok.length}, failed in ${bad.map((r) => label(r.engine)).join(', ')}` : 'added' });
          if (bad.length) failed++;
          if (m.needsCommand && !(await this.exe(m.needsCommand))) needs.push({ id: `cmd-${e.id}`, title: e.name, text: m.needsCommand === 'serena' ? 'Serena is not installed yet. Install it with uv, then restart your engines.' : `${m.needsCommand} was not found on this computer. ${m.needsCommand === 'npx' ? 'Install Node.js' : m.needsCommand === 'uvx' ? 'Install uv' : `Install ${m.needsCommand}`} before the server can start.`, command: m.needsCommand === 'serena' ? 'uv tool install -p 3.13 serena-agent' : undefined });
          if (m.signIn === 'oauth') needs.push({ id: `signin-${e.id}`, title: e.name, text: `Sign in once in each engine you use it with: open MCP servers from the / menu and click Sign in next to ${e.name}.` });
          if (m.signIn === 'env' && m.envVars?.length) needs.push({ id: `env-${e.id}`, title: e.name, text: `Set ${m.envVars.join(' and ')} in your environment before VS Code starts (for example in your shell profile). OpenHub never stores it; each engine reads it by name.` });
        } catch (err) {
          failed++;
          this.row(run, e.id, { state: 'failed', note: err instanceof Error ? err.message : String(err) });
        }
      }
    }

    if (findings.length) needs.unshift({ id: 'findings', title: 'Held back for you to read', text: `${findings.length === 1 ? 'One line' : `${findings.length} lines`} in these skills looked like a secret or a risky command. Read them; install anyway only if they are what the skill is about.` });
    const skillsSeen = skills + (await inst.skills(scope)).filter((i) => !entries.some((e) => e.id === i.id)).length;
    const engineLines: EngineResult[] = engines.map((x) => {
      if (!x.found) return { engine: x.engine, ok: true, text: 'not set up · nothing to do' };
      const srv = added.filter((a) => a.results.some((r) => r.ok && (r.engine === x.engine || (r.engine === 'settings' && (x.engine === 'direct' || x.engine === 'vscode-lm'))))).map((a) => a.entry.name);
      const how = x.engine === 'claude-code' ? ` (linked into ${scope === 'user' ? '~/.claude/skills' : '.claude/skills'})` : x.engine === 'direct' || x.engine === 'vscode-lm' ? ' loaded by OpenHub' : '';
      const parts = [skillsSeen ? `${skillsSeen === 1 ? '1 skill' : `${skillsSeen} skills`}${how}` : '', ...srv].filter(Boolean);
      return { engine: x.engine, ok: true, text: parts.join(', ') || 'nothing new' };
    });
    this.running = undefined;
    if (skills) this.c.skillsChanged?.();
    this.setRun({ ...run, done: true, findings, result: { skills, servers, failed, folder: scopeFolder(scope), engines: engineLines, needs } });
    await this.refresh();
  }

  /** Where MCP servers go: every installed engine. */
  private async targets(engines: EngineReach[]): Promise<McpTargets> {
    const sys = this.system!;
    const has = (e: EngineId) => engines.find((x) => x.engine === e);
    const oc = has('opencode');
    const [claude, codex, grok] = await Promise.all([this.exe('claude'), this.exe('codex'), this.exe('grok')]);
    return {
      env: sys.env,
      opencode: oc?.found ? { configDir: path.join(sys.env.XDG_CONFIG_HOME || path.join(sys.home, '.config'), 'opencode'), major: Number(oc.version ?? 1) || 1 } : undefined,
      claude: claude ? { exe: claude } : undefined,
      codex: codex ? { exe: codex, home: sys.env.CODEX_HOME || path.join(sys.home, '.codex') } : undefined,
      grok: grok ? { exe: grok } : undefined,
      settings:
        has('direct')?.found || has('vscode-lm')?.found
          ? {
              read: () => ({ ...this.c.host.config<Record<string, unknown>>('mcp.servers', {}) }),
              write: (value) => this.c.host.updateConfig('mcp.servers', value),
            }
          : undefined,
    };
  }

  async remove(id: string, scope: SetupScope): Promise<void> {
    const inst = this.skills();
    if (!inst) return;
    const item = (await inst.manifest()).items.find((i) => i.id === id && (i.kind === 'mcp' || i.scope === scope));
    if (!item) return;
    try {
      if (item.kind === 'skill') await inst.remove(id, scope);
      else await this.removeServer(item);
      if (item.kind === 'skill') this.c.skillsChanged?.();
      this.c.notify('info', `Removed ${item.name}.`);
    } catch (err) {
      this.c.notify('error', `Could not remove ${item.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
    await this.refresh();
  }

  private async removeServer(item: ManifestServer): Promise<void> {
    const sys = this.system!;
    const engines = await this.engines();
    const t = await this.targets(engines);
    if (item.engines.opencode && t.opencode) await removeFromOpencode(item.name, t.opencode.configDir, t.opencode.major);
    if (item.engines['claude-code'] && t.claude) await removeFromClaude(item.name, t.claude.exe, sys.env);
    if (item.engines.codex && t.codex) await removeFromCodex(item.name, t.codex.exe, t.codex.home, sys.env);
    if (item.engines.grok && t.grok) await removeFromGrok(item.name, t.grok.exe, sys.env);
    if (item.engines.direct || item.engines['vscode-lm']) {
      const current = { ...this.c.host.config<Record<string, unknown>>('mcp.servers', {}) };
      if (current[item.name]) {
        delete current[item.name];
        await this.c.host.updateConfig('mcp.servers', current);
      }
    }
    await this.skills()!.updateManifest((m) => {
      m.items = m.items.filter((i) => !(i.kind === 'mcp' && i.id === item.id));
    });
  }

  private async linkFound(folder: string): Promise<void> {
    const inst = this.skills();
    if (!inst) return;
    const listed = this.v.found.find((f) => f.folder === folder && f.canLinkClaude);
    if (!listed) return;
    try {
      const kind = await inst.linkFound(folder);
      this.c.notify('info', kind ? `Claude Code now sees ${listed.name}${kind === 'copy' ? ' (a copy: this system does not allow links here)' : ''}.` : `${listed.name} is already in Claude Code's folder.`);
    } catch (err) {
      this.c.notify('error', `Could not link ${listed.name}: ${err instanceof Error ? err.message : String(err)}`);
    }
    await this.refresh();
  }

  /* ------------------------------------------ for the skill suggestions */

  entryOf(id: string): CatalogEntry | undefined {
    return this.entry(id);
  }

  /** What is there already, from OpenHub or anyone else: ids, folder names, and the jobs they do. */
  async present(): Promise<{ ids: Set<string>; names: Set<string>; jobs: Set<string> }> {
    const inst = this.skills();
    const items = (await inst?.skills()) ?? [];
    const found = (await inst?.found()) ?? [];
    const names = new Set([...items.map((i) => i.name), ...found.map((f) => f.name)]);
    return { ids: new Set(items.map((i) => i.id)), names, jobs: new Set(this.list.filter((e) => e.kind === 'skill' && names.has(e.name)).flatMap((e) => e.similar ?? [])) };
  }

  /** Whether a program is on this computer. */
  async has(program: string): Promise<boolean> {
    return !!(await this.exe(program));
  }

  /** Install one skill without the sheet. When something needs the user (a line to read, a failed download), the sheet opens with it. */
  async installOne(id: string, all: boolean): Promise<{ item: ManifestSkill; also: string[] } | undefined> {
    const scope: SetupScope = all ? 'user' : 'project';
    if (this.v.run && !this.v.run.done) return void this.c.notify('info', 'Agent setup is still working. Wait for it to finish.');
    const before = new Set(((await this.skills()?.skills(scope)) ?? []).map((i) => i.id));
    await this.install([id], scope, {}, []);
    const run = this.v.run;
    if (!run) return undefined;
    const item = (await this.skills()?.skills(scope))?.find((i) => i.id === id);
    if (!item || run.rows.some((r) => r.state === 'failed')) {
      this.c.openSheet();
      return undefined;
    }
    this.c.set({ run: undefined });
    // What came with it, for Undo: not a skill that was there before.
    return { item, also: run.rows.map((r) => r.id).filter((x) => x !== id && !before.has(x)) };
  }

  /** The user's own skills here. */
  async own(): Promise<ManifestSkill[]> {
    return ((await this.skills()?.skills()) ?? []).filter((i) => isOwnSkill(i.id));
  }

  /** The skill's SKILL.md as it is now. */
  async textOf(id: string): Promise<{ item: ManifestSkill; md: string; text: SkillText } | undefined> {
    const item = (await this.skills()?.skills())?.find((i) => i.id === id);
    const md = item && (await fs.readFile(path.join(item.folder, 'SKILL.md'), 'utf8').catch(() => undefined));
    return item && md !== undefined ? { item, md, text: readSkillText(md, item.name, skillDescription(md) ?? '') } : undefined;
  }

  /** Write an own skill. `was`: the one it replaces, which may have had another name or place. */
  async saveOwn(id: string, s: SkillText, all: boolean, was?: string): Promise<ManifestSkill> {
    const inst = this.skills();
    if (!inst) throw new Error('OpenHub has no storage folder in this window.');
    const scope: SetupScope = all ? 'user' : 'project';
    if (!all && !this.c.host.cwd()) throw new Error('Open a folder first, or save it for all projects.');
    const old = was ? (await inst.skills()).find((i) => i.id === was) : undefined;
    const before = old ? await readFolder(old.folder).catch(() => []) : [];
    const md = before.find((f) => f.path === 'SKILL.md');
    const files: ArchiveFile[] = skillFilesOf(s, md && new TextDecoder().decode(md.data)).map((f) => ({ path: f.path, data: new TextEncoder().encode(f.text), executable: false }));
    // Scripts and references the user put beside it come along.
    files.push(...before.filter((f) => f.path !== 'SKILL.md' && f.path !== 'agents/openai.yaml'));
    const flagged = checkSkillFiles(id, files);
    if (flagged.length) throw new Error(`Held back: ${flagged[0].file}, line ${flagged[0].line}. ${flagged[0].what}`);
    const folder = path.join(scopeDirs(inst.env, scope).skills, s.name);
    // The installer replaces what OpenHub itself put there; a checked skill of that name is not this one.
    if ((await inst.skills(scope)).some((i) => i.id !== was && path.resolve(i.folder) === path.resolve(folder))) throw new Error(`There is already a skill called ${s.name}. Choose another name.`);
    const checksum = folderChecksum(files);
    const entry: CatalogEntry = { id, kind: 'skill', name: s.name, publisher: 'You', publisherType: 'community', category: '', description: s.when, licence: '', source: { checksum } };
    const claude = (await this.engines()).some((e) => e.engine === 'claude-code' && e.found);
    const item = await inst.install(entry, files, scope, { claude });
    if (old && (old.id !== item.id || old.scope !== item.scope || path.resolve(old.folder) !== path.resolve(item.folder))) await inst.remove(old.id, old.scope);
    this.c.skillsChanged?.();
    return item;
  }

  async removeSkill(id: string): Promise<boolean> {
    const inst = this.skills();
    const item = (await inst?.skills())?.find((i) => i.id === id);
    if (!inst || !item) return false;
    await inst.remove(id, item.scope);
    this.c.skillsChanged?.();
    return true;
  }

  private async openFolder(folder: string | undefined, scope: SetupScope | undefined): Promise<void> {
    const env = this.env();
    if (!env || !this.system) return;
    const known = [...this.v.installed.map((i) => i.folder), ...this.v.found.map((f) => f.folder)].filter(Boolean);
    const target = folder && known.includes(folder) ? folder : scopeDirs(env, scope ?? 'user').skills;
    await this.system.reveal(target);
  }

  private async readSkill(id: string): Promise<void> {
    const item = this.v.installed.find((i) => i.id === id && i.folder);
    if (item?.folder) return this.c.host.openFile(path.join(item.folder, 'SKILL.md'));
    const e = this.entry(id);
    if (e?.kind === 'tool') return this.setupSteps(id);
    const url = e && (e.kind === 'skill' ? sourceUrl(e) : e.source.repo ? `https://github.com/${e.source.repo}` : undefined);
    if (url) await this.c.host.openExternal(url);
  }

  private async request(r: { name: string; link: string; purpose: string; engines: string }): Promise<void> {
    const slug = repoSlug(this.c.host.repository()) ?? 'rohit-chandra/openhub';
    await this.c.host.openExternal(catalogRequestUrl(slug, r));
  }
}

const label = (e: McpAddResult['engine']): string => (e === 'settings' ? 'Direct BYOK and Copilot' : ENGINE_LABELS[e]);

