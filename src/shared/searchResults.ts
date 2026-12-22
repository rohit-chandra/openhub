import type { ToolPart } from './types';

/**
 * What a search, a file read or a page fetch found, read from the output its tool gave the model,
 * so an opened step can show links instead of raw text.
 *
 * The rule is "certain or nothing": every line of the output has to fit one of the shapes known
 * from the engines (OpenCode's and Claude Code's grep and glob, ripgrep's own lines, a plain list
 * of files). One line that does not fit, and the caller shows the output as it is.
 *
 * This file must stay free of `vscode` and Node imports.
 */

export interface SearchHit {
  /** As the tool wrote it: absolute, or relative to the folder the session works in. */
  path: string;
  line?: number;
  /** The line that matched, for the tooltip. */
  text?: string;
  /** Matches in the file, where the tool only counted them. */
  count?: number;
}

export interface SearchResults {
  hits: SearchHit[];
  /** How many places matched; undefined for a search that lists files only. */
  matches?: number;
  files: number;
  /** The tool stopped early: there may be more than it listed. */
  more: boolean;
}

/** Results drawn before "Show all". */
export const RESULTS_PREVIEW = 10;

type Input = Record<string, unknown>;
const inputOf = (part: Pick<ToolPart, 'input'>): Input => (part.input && typeof part.input === 'object' ? (part.input as Input) : {});

/** The tool's own name, without the MCP server it comes from. */
const ownName = (tool: string): string => (/^mcp__.+?__(.+)$/.exec(tool)?.[1] ?? tool.split(' › ').pop() ?? tool).toLowerCase().replace(/[\s-]+/g, '_');
/** Tools that search the text of files. */
const isGrep = (name: string): boolean => /(^|_)(grep|rg|ripgrep)(_|$)|^(code_?search|search_(code|text|content|in_files)|openhub_code_search|find_in_files|search_?file_?content)$/.test(name);
/** Tools that look for files by name. */
const isGlob = (name: string): boolean => /(^|_)glob(_|$)|^(find|find_?files?|search_?files?|file_?search|list_?files?)$/.test(name);

/** Whether a step of an MCP server is a search of files (its line keeps the tool's name). */
export function isFileSearch(tool: string): boolean {
  const name = ownName(tool);
  return isGrep(name) || isGlob(name);
}

const NOTHING = /^(No files found|No matches found|No matches|No files matched( the pattern)?)\.?$/i;
/** "(Results truncated. …)", "[Showing results with pagination = limit: 250]": notes of the tool below its list. */
const NOTE = /^(\(.*\)|\[Showing results with pagination.*\])$/;
const CUT = /truncat|more matches|showing first|limit:|limit reached|pagination/i;

/** A name that can be a file's: no address, nothing a message would hold. */
function isPath(text: string): boolean {
  // eslint-disable-next-line no-control-regex
  if (!text || text !== text.trim() || text.length > 1000 || /[\u0000-\u001f<>|"*?]/.test(text) || text.includes('://')) return false;
  // A colon only belongs to a drive ("C:\…").
  if (/:/.test(text.replace(/^[A-Za-z]:(?=[\\/])/, ''))) return false;
  // Words with spaces are a file only when they look like one.
  return !/\s/.test(text) || /[\\/]/.test(text) || /\.\w{1,12}$/.test(text);
}

const filesOf = (hits: SearchHit[]): number => new Set(hits.map((h) => h.path)).size;

/** "Found 4 matches", then a file per block and "  Line 12: text" below it (OpenCode). */
function openCodeGrep(lines: string[]): SearchResults | undefined {
  const head = /^Found (\d+) match(?:es)?( \(.*\))?$/.exec(lines[0]);
  if (!head) return undefined;
  const hits: SearchHit[] = [];
  let more = !!head[2] && CUT.test(head[2]);
  let path: string | undefined;
  for (const line of lines.slice(1)) {
    if (!line.trim()) continue;
    const hit = /^ {2}Line (\d+): ?(.*)$/.exec(line);
    if (hit) {
      if (!path) return undefined;
      hits.push({ path, line: Number(hit[1]), text: hit[2].trim() });
    } else if (NOTE.test(line)) more ||= CUT.test(line);
    else if (line.endsWith(':') && isPath(line.slice(0, -1))) path = line.slice(0, -1);
    else return undefined;
  }
  const matches = Number(head[1]);
  if (hits.length === 0 || hits.length > matches) return undefined;
  return { hits, matches, files: filesOf(hits), more: more || hits.length < matches };
}

/** "Found 2 files" and their names (Claude Code's Grep in its usual mode). */
function claudeFiles(lines: string[]): SearchResults | undefined {
  const head = /^Found (\d+) files?((?: (?:limit|offset): \d+,?)*)$/.exec(lines[0]);
  if (!head) return undefined;
  const paths = lines.slice(1).filter((l) => l.trim() && !NOTE.test(l));
  if (paths.length !== Number(head[1]) || !paths.every(isPath)) return undefined;
  return { hits: paths.map((path) => ({ path })), files: paths.length, more: /limit/.test(head[2]) || lines.slice(1).some((l) => NOTE.test(l) && CUT.test(l)) };
}

/** "src/a.ts:2" and a total below (Claude Code's Grep, `output_mode: count`). */
function claudeCount(lines: string[]): SearchResults | undefined {
  const last = lines[lines.length - 1];
  const foot = /^Found (\d+) total occurrences? across (\d+) files?\.(.*)$/.exec(last);
  if (!foot) return undefined;
  const hits: SearchHit[] = [];
  for (const line of lines.slice(0, -1)) {
    if (!line.trim()) continue;
    const row = /^(.+):(\d+)$/.exec(line);
    if (!row || !isPath(row[1])) return undefined;
    hits.push({ path: row[1], count: Number(row[2]) });
  }
  return hits.length ? { hits, matches: Number(foot[1]), files: Number(foot[2]), more: hits.length < Number(foot[2]) } : undefined;
}

/** ripgrep's lines: "src/a.ts:12:text", with context lines "src/a.ts-13-text" and "--" between blocks. */
function ripgrep(lines: string[], input: Input): SearchResults | undefined {
  // Asked for the lines without their numbers: a number in there is the text's own.
  if (input['-n'] === false || input.output_mode === 'count') return undefined;
  const hits: SearchHit[] = [];
  const rest: string[] = [];
  let more = false;
  // One file was searched: its lines come without its name.
  const only = typeof input.path === 'string' && lines.some((l) => l.trim()) && lines.every((l) => !l.trim() || l === '--' || NOTE.test(l) || /^\d+[:-]/.test(l)) ? input.path : undefined;
  if (only !== undefined && !isPath(only)) return undefined;
  for (const line of lines) {
    if (!line.trim() || line === '--') continue;
    const row = only !== undefined ? /^()(\d+):(.*)$/.exec(line) : /^((?:[A-Za-z]:[\\/])?[^:]+):(\d+)(?::(.*))?$/.exec(line);
    const path = only ?? row?.[1];
    if (row && path && isPath(path) && (only !== undefined || !/^\d+$/.test(path))) hits.push({ path, line: Number(row[2]), ...(row[3]?.trim() ? { text: row[3].trim() } : {}) });
    else if (NOTE.test(line)) more ||= CUT.test(line);
    else rest.push(line);
  }
  if (!hits.length) return undefined;
  // What is left has to be context of a file that has a match.
  const paths = [...new Set(hits.map((h) => h.path))];
  const context = (line: string) => (only !== undefined ? /^\d+-/.test(line) : paths.some((p) => line.startsWith(`${p}-`) && /^\d+-/.test(line.slice(p.length + 1))));
  if (!rest.every(context)) return undefined;
  return { hits, matches: hits.length, files: paths.length, more };
}

/** One file per line (glob, find). */
function fileList(lines: string[]): SearchResults | undefined {
  const paths = lines.filter((l) => l.trim() && !NOTE.test(l));
  if (!paths.length || !paths.every(isPath)) return undefined;
  return { hits: paths.map((path) => ({ path })), files: new Set(paths).size, more: lines.some((l) => NOTE.test(l) && CUT.test(l)) };
}

/** The results of a finished search of files, or undefined when its output is not certainly one. */
export function searchResults(part: Pick<ToolPart, 'tool' | 'status' | 'input' | 'output' | 'error'>): SearchResults | undefined {
  const name = ownName(part.tool);
  const grep = isGrep(name);
  if (part.status !== 'completed' || part.error || !part.output?.trim() || (!grep && !isGlob(name))) return undefined;
  const lines = part.output.replace(/\r\n/g, '\n').replace(/^\n+|\s+$/g, '').split('\n');
  if (lines.length === 1 && NOTHING.test(lines[0])) return { hits: [], ...(grep ? { matches: 0 } : {}), files: 0, more: false };
  if (!grep) return fileList(lines);
  const input = inputOf(part);
  return openCodeGrep(lines) ?? claudeFiles(lines) ?? claudeCount(lines) ?? ripgrep(lines, input);
}

const n = (count: number, one: string, many: string): string => `${count.toLocaleString('en-US')} ${count === 1 ? one : many}`;

/** "2 matches in 2 files", "14 files", "Nothing found". */
export function resultsLine(r: SearchResults): string {
  if (!r.hits.length) return 'Nothing found';
  const files = n(r.files, 'file', 'files');
  return `${r.matches === undefined ? files : `${n(r.matches, 'match', 'matches')} in ${files}`}${r.more ? ', there may be more' : ''}`;
}

/** What a search looked for, exactly as the agent typed it. */
export function searchPattern(input: unknown): string | undefined {
  const i = inputOf({ input });
  for (const key of ['pattern', 'query', 'regex', 'glob']) {
    const v = i[key];
    if (typeof v === 'string' && v.trim()) return v;
  }
  return undefined;
}

export interface FileRead {
  path: string;
  /** First and last line that were read, when the output numbers its lines. */
  from?: number;
  to?: number;
}

/** The file a finished read opened and which of its lines, or undefined when that is not certain. */
export function fileRead(part: Pick<ToolPart, 'tool' | 'status' | 'input' | 'output' | 'error'>): FileRead | undefined {
  if (part.status !== 'completed' || part.error || !/^(read|view|cat|open)(_?file)?$/.test(ownName(part.tool))) return undefined;
  const i = inputOf(part);
  const path = [i.filePath, i.file_path, i.path].find((v): v is string => typeof v === 'string' && isPath(v));
  if (!path) return undefined;
  const output = (part.output ?? '').replace(/\r\n/g, '\n');
  // A folder's listing is worth reading as it is.
  if (/<type>directory<\/type>|<entries>/.test(output.slice(0, 2000))) return undefined;
  // "12: text" between the <content> tags (OpenCode), "12<tab>text" (Claude Code).
  const body = /<content>\n([\s\S]*?)(?:\n<\/content>|$)/.exec(output);
  const number = body ? /^(\d+): ?/ : /^\s*(\d+)[\t→]/;
  const lines = (body ? body[1] : output).split('\n');
  const from = number.exec(lines[0] ?? '');
  if (!from) return { path };
  for (let at = lines.length - 1; at >= 0; at--) {
    const to = number.exec(lines[at]);
    // The lines count up from the first: anything else is text that only looks like a number.
    if (to && Number(to[1]) === Number(from[1]) + at) return { path, from: Number(from[1]), to: Number(to[1]) };
  }
  return { path };
}

/** The address a finished fetch read, or undefined (a web search, a saved-secret request, no address). */
export function pageFetched(part: Pick<ToolPart, 'tool' | 'status' | 'input' | 'error'>): string | undefined {
  if (part.status !== 'completed' || part.error || /openhub_request$|search/i.test(part.tool)) return undefined;
  const url = inputOf(part).url;
  return typeof url === 'string' && /^https?:\/\/[^\s<>"]+$/i.test(url.trim()) ? url.trim() : undefined;
}
