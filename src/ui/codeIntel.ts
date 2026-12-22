import { execFile } from 'node:child_process';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type { CodeIntel, CodePlace, RenamePlan } from './agentTools';
import type { Problem, ProblemSource } from './editorChecks';

/** Largest file loaded only to have it checked. */
const MAX_BYTES = 1_000_000;
const MAX_IMPORTERS = 15;

const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** VS Code's language servers, for the agent's own tools (`agentTools.ts`) and the checks after edits (`editorChecks.ts`). */
export class VscodeCodeIntel implements CodeIntel, ProblemSource {
  constructor(private readonly cwd: () => string | undefined) {}

  /* ------------------------------------------------------------ problems */

  private rel(uri: vscode.Uri): string | undefined {
    const root = this.cwd();
    if (!root || uri.scheme !== 'file') return undefined;
    const r = path.relative(root, uri.fsPath);
    return r && !r.startsWith('..') && !path.isAbsolute(r) ? r.split(path.sep).join('/') : undefined;
  }

  private errors(uri: vscode.Uri, list: readonly vscode.Diagnostic[]): Problem[] {
    const file = this.rel(uri);
    if (!file) return [];
    return list
      .filter((d) => d.severity === vscode.DiagnosticSeverity.Error)
      .map((d) => {
        const code = typeof d.code === 'object' ? d.code.value : d.code;
        return { file, line: d.range.start.line + 1, message: d.message, source: [d.source, code].filter((x) => x !== undefined && x !== '').join(' ') || undefined };
      });
  }

  now(): { problems: Problem[]; files: string[] } {
    const problems = vscode.languages.getDiagnostics().flatMap(([uri, list]) => this.errors(uri, list));
    // A file in a tab without errors is known to have none.
    const tabs = vscode.window.tabGroups.all.flatMap((g) => g.tabs).flatMap((t) => (t.input instanceof vscode.TabInputText ? (this.rel(t.input.uri) ?? []) : []));
    return { problems, files: [...new Set([...tabs, ...problems.map((p) => p.file)])] };
  }

  /**
   * TypeScript and JavaScript, asked directly: VS Code's own extension reports only on files that
   * are open in a tab. Undefined when it does not answer (another TypeScript extension, an older VS Code).
   */
  private async typescript(doc: vscode.TextDocument): Promise<Problem[] | undefined> {
    const file = this.rel(doc.uri);
    if (!file || !/^(java|type)script(react)?$/.test(doc.languageId)) return undefined;
    type Found = { body?: { start?: { line: number }; text?: string; message?: string; category?: string; code?: number }[] };
    try {
      const both = await Promise.all(['syntacticDiagnosticsSync', 'semanticDiagnosticsSync'].map((c) => vscode.commands.executeCommand<Found | undefined>('typescript.tsserverRequest', c, { file: doc.uri })));
      if (!both.every((r) => Array.isArray(r?.body))) return undefined;
      return both.flatMap((r) => r!.body!).filter((d) => d.category === 'error').map((d) => ({ file, line: d.start?.line ?? 1, message: d.text ?? d.message ?? 'Error', source: d.code === undefined ? 'ts' : `ts ${d.code}` }));
    } catch {
      return undefined;
    }
  }

  /** Files that import one of these, by the name in quotes: a language server only reports on files it has been shown. */
  private async importers(files: string[]): Promise<string[]> {
    const root = this.cwd();
    const names = [...new Set(files.map((f) => {
      const base = path.posix.basename(f).replace(/\.[^.]+$/, '');
      return base === 'index' || base === '__init__' ? path.posix.basename(path.posix.dirname(f)) : base;
    }))].filter((n) => /^[\w.-]{2,}$/.test(n));
    if (!root || !names.length) return [];
    const one = names.map((n) => n.replace(/[.]/g, '\\.')).join('|');
    const pattern = `(['"/])(${one})(\\.[a-z]+)?['"]|^(from|import) .*\\b(${one})\\b`;
    const out = await new Promise<string>((done) => execFile('git', ['-c', 'core.quotePath=false', 'grep', '-lIE', '--untracked', '-e', pattern], { cwd: root, timeout: 4000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (_e, stdout) => done(String(stdout ?? ''))));
    return out.split('\n').filter((f) => f && !files.includes(f)).slice(0, MAX_IMPORTERS);
  }

  /** The file as VS Code has it, once that is what is on disk: it picks up another program's change a moment later. */
  private async load(file: string): Promise<vscode.TextDocument | undefined> {
    const uri = vscode.Uri.file(file);
    try {
      if ((await vscode.workspace.fs.stat(uri)).size > MAX_BYTES) return undefined;
      const doc = await vscode.workspace.openTextDocument(uri);
      const plain = (t: string) => t.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
      for (let i = 0; i < 30 && !doc.isDirty; i++) {
        if (plain(doc.getText()) === plain(Buffer.from(await vscode.workspace.fs.readFile(uri)).toString('utf8'))) break;
        await wait(100);
      }
      return doc;
    } catch {
      return undefined;
    }
  }

  async check(files: string[], signal: AbortSignal): Promise<{ problems: Problem[]; looked: string[] }> {
    const root = this.cwd();
    if (!root) return { problems: [], looked: [] };
    let last = Date.now();
    const watch = vscode.languages.onDidChangeDiagnostics(() => (last = Date.now()));
    try {
      const all = [...files, ...(await this.importers(files))];
      const docs = (await Promise.all(all.map((f) => this.load(path.join(root, f))))).filter((d): d is vscode.TextDocument => !!d);
      const problems: Problem[] = [];
      const rest: vscode.TextDocument[] = [];
      for (const doc of docs) {
        if (signal.aborted) break;
        const found = await this.typescript(doc);
        if (found) problems.push(...found);
        else rest.push(doc);
      }
      const from = Date.now();
      last = Math.max(last, from);
      // Settled: nothing new for a moment. Never longer than 8 seconds: a server that is still loading the project says so later.
      while (rest.length && !signal.aborted && Date.now() - from < 8000 && (Date.now() - from < 1500 || Date.now() - last < 1000)) await wait(100);
      problems.push(...rest.flatMap((d) => this.errors(d.uri, vscode.languages.getDiagnostics(d.uri))));
      return { problems, looked: docs.flatMap((d) => this.rel(d.uri) ?? []) };
    } finally {
      watch.dispose();
    }
  }

  /* ------------------------------------------------------------- symbols */

  /** Files of the same language that hold the name, by a text search (`git grep`; none outside a repository). */
  private async mentions(symbol: string, file: string, root: string): Promise<string[]> {
    const ext = path.extname(file).toLowerCase();
    const kin = ['.ts', '.tsx', '.js', '.jsx', '.mts', '.cts', '.mjs', '.cjs', '.vue', '.svelte'];
    const like = (kin.includes(ext) ? kin : [ext]).filter(Boolean).map((e) => `*${e}`);
    const out = await new Promise<string>((done) => execFile('git', ['-c', 'core.quotePath=false', 'grep', '-lIwF', '--untracked', '-e', symbol, '--', ...like], { cwd: root, timeout: 4000, maxBuffer: 4 * 1024 * 1024, windowsHide: true }, (_e, stdout) => done(String(stdout ?? ''))));
    return out.split('\n').filter(Boolean).map((f) => path.join(root, f));
  }

  /**
   * Ask until the answer covers every file that holds the name, or stays the same. A language
   * server that is still loading the project answers with the one file it knows, and says nothing
   * about it: TypeScript is first asked something it can only answer once the project is there.
   */
  private async settled<T>(start: { uri: vscode.Uri }, symbol: string, root: string, ask: () => Promise<T>, filesOf: (r: T) => string[], signal: AbortSignal, first = false): Promise<{ result: T; also: string[] }> {
    // `first`: any answer is the answer (a definition).
    const mentions = first ? [] : await this.mentions(symbol, start.uri.fsPath, root);
    // Shown the files, a server without a project file knows them too.
    await Promise.all(mentions.slice(0, 40).map((f) => this.load(f)));
    const doc = await vscode.workspace.openTextDocument(start.uri);
    await this.typescript(doc);
    const same = (a: string) => (process.platform === 'win32' ? a.toLowerCase() : a);
    let last = -1;
    for (let i = 0; ; i++) {
      const result = await ask();
      const files = new Set(filesOf(result).map(same));
      const also = mentions.filter((f) => !files.has(same(f)));
      if (signal.aborted || i >= 6 || (files.size && !also.length) || (files.size && files.size === last && i >= 2)) return { result, also };
      last = files.size;
      await wait(700);
    }
  }

  /** Where the symbol is written in the file: on the given line, or its first place. */
  private async position(file: string, symbol: string, line: number | undefined): Promise<{ uri: vscode.Uri; at: vscode.Position } | undefined> {
    const uri = vscode.Uri.file(file);
    const doc = await vscode.workspace.openTextDocument(uri);
    const word = new RegExp(`(?<![\\p{L}\\p{N}_$])${symbol.replace(/[$-]/g, '\\$&')}(?![\\p{L}\\p{N}_$])`, 'u');
    // An agent's line number may be off by a little after its own edits.
    const order = line ? [0, 1, -1, 2, -2, 3, -3].map((d) => line - 1 + d) : [];
    for (const n of [...order, ...Array(doc.lineCount).keys()]) {
      if (n < 0 || n >= doc.lineCount) continue;
      const hit = word.exec(doc.lineAt(n).text);
      if (hit) return { uri, at: new vscode.Position(n, hit.index) };
    }
    return undefined;
  }

  private async anywhere(symbol: string, signal: AbortSignal): Promise<{ uri: vscode.Uri; at: vscode.Position } | undefined> {
    for (let i = 0; i < 3 && !signal.aborted; i++) {
      const found = (await vscode.commands.executeCommand<vscode.SymbolInformation[]>('vscode.executeWorkspaceSymbolProvider', symbol)) ?? [];
      const hit = found.find((s) => s.name.replace(/\(.*$/, '') === symbol && this.rel(s.location.uri) && !s.location.uri.fsPath.includes('node_modules'));
      if (hit) return (await this.position(hit.location.uri.fsPath, symbol, hit.location.range.start.line + 1)) ?? undefined;
      await wait(700);
    }
    return undefined;
  }

  async find(what: 'definition' | 'uses', q: { symbol: string; file?: string; line?: number; root: string }, signal: AbortSignal): Promise<{ places: CodePlace[]; also: string[] }> {
    const start = q.file ? await this.position(q.file, q.symbol, q.line) : await this.anywhere(q.symbol, signal);
    if (!start) throw new Error(q.file ? `${q.symbol} is not in that file.` : `The editor knows no symbol called ${q.symbol}. Give a file that contains it, or search the text.`);
    const command = what === 'definition' ? 'vscode.executeDefinitionProvider' : 'vscode.executeReferenceProvider';
    const uriOf = (h: vscode.Location | vscode.LocationLink) => ('targetUri' in h ? h.targetUri : h.uri);
    const { result: hits, also } = await this.settled(start, q.symbol, q.root, async () => (await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(command, start.uri, start.at)) ?? [], (r) => r.map((h) => uriOf(h).fsPath), signal, what === 'definition');
    if (!hits.length) throw new Error('The editor has no language server that answers for this file. Search the text instead.');
    const places: CodePlace[] = [];
    for (const h of hits.slice(0, 500)) {
      const uri = uriOf(h);
      const line = ('targetUri' in h ? (h.targetSelectionRange ?? h.targetRange) : h.range).start.line;
      if (uri.scheme !== 'file' || places.some((p) => p.file === uri.fsPath && p.line === line + 1)) continue;
      const doc = await vscode.workspace.openTextDocument(uri).then((d) => d, () => undefined);
      places.push({ file: uri.fsPath, line: line + 1, text: doc && line < doc.lineCount ? doc.lineAt(line).text : '' });
    }
    return { places: places.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line), also };
  }

  async rename(q: { symbol: string; file: string; line?: number; root: string; to: string }, signal: AbortSignal): Promise<RenamePlan | undefined> {
    const start = await this.position(q.file, q.symbol, q.line);
    if (!start) throw new Error(`${q.symbol} is not in that file.`);
    const { result: edit, also } = await this.settled(start, q.symbol, q.root, async () => vscode.commands.executeCommand<vscode.WorkspaceEdit | undefined>('vscode.executeDocumentRenameProvider', start.uri, start.at, q.to), (r) => r?.entries().map(([uri]) => uri.fsPath) ?? [], signal);
    if (!edit?.size) return undefined;
    const ready = edit;
    const entries = ready.entries();
    const dirty = (uri: vscode.Uri) => vscode.workspace.textDocuments.some((d) => d.isDirty && d.uri.toString() === uri.toString());
    return {
      files: entries.map(([uri, edits]) => ({ file: uri.fsPath, places: edits.length })),
      also,
      unsaved: entries.filter(([uri]) => dirty(uri)).map(([uri]) => uri.fsPath),
      apply: async () => {
        if (!(await vscode.workspace.applyEdit(ready))) return false;
        // The agent and the change list read the files on disk.
        for (const [uri] of entries) await vscode.workspace.openTextDocument(uri).then((d) => d.save());
        return true;
      },
    };
  }
}
