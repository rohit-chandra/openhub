import { COMMAND_KINDS } from './attention';
import { commandOf } from './commandGuard';
import type { CommandDanger } from './commandGuard';
import { shortPath } from './steps';
import type { PermissionRequest } from './types';

/**
 * What the first line of an approval says: "Run `npm install`", "Edit `src/refund.ts`",
 * "Use Linear: list issues · only reads". Pure, shared with the webview.
 */
export interface AskText {
  /** Said in plain letters, first. */
  verb: string;
  /** What it is about, as code: always in full. */
  code?: string;
  /** What it is about, in plain letters. */
  text?: string;
  /** Quiet, at the end. */
  note?: string;
  /** `code` is a command: it can be copied. */
  command?: boolean;
  /** The one more link: the difference in the editor, or what is sent to the tool. */
  more?: 'change' | 'details';
}

const EDITS = /^(edit|write|multi_?edit|notebook_?edit|patch|apply_patch|file_change)$/i;
/** Requests of opencode that are about something else than one of its tools, in words. */
const OPENCODE: Record<string, string> = {
  external_directory: 'Use a folder outside the project:',
  doom_loop: 'Do the same step once more:',
  webfetch: 'Fetch',
  websearch: 'Search the web for',
  skill: 'Use the skill',
  task: 'Start the agent',
};

/** A path in the project is short; one outside it is said in full, since that is what matters about it. */
export function askPath(path: string, folder?: string): string {
  const p = path.replace(/\\/g, '/');
  const root = folder?.replace(/\\/g, '/').replace(/\/+$/, '');
  const absolute = /^(\/|~|[A-Za-z]:\/)/.test(p);
  return absolute && !(root && (/^[A-Za-z]:/.test(p) ? p.toLowerCase().startsWith(`${root.toLowerCase()}/`) : p.startsWith(`${root}/`))) ? path : shortPath(path, folder);
}

const words = (name: string) => name.replace(/([a-z\d])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ').trim().toLowerCase();
const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** `server` names as opencode writes them into a tool's name. */
const inToolName = (server: string) => server.replace(/[^a-zA-Z0-9_-]/g, '_');

/** The MCP server and tool of a request. opencode names only `server_tool`: `servers` tells where the one ends. */
export function mcpOf(p: PermissionRequest, servers: readonly string[] = []): { server: string; tool: string } | undefined {
  if (p.mcp) return p.mcp;
  const server = servers.filter((s) => p.kind.startsWith(`${inToolName(s)}_`)).sort((a, b) => b.length - a.length)[0];
  return server ? { server, tool: p.kind.slice(inToolName(server).length + 1) } : undefined;
}

export function askText(p: PermissionRequest, folder?: string, servers?: readonly string[]): AskText {
  if (COMMAND_KINDS.test(p.kind) && p.detail) return { verb: 'Run', code: p.detail, command: true };
  const mcp = mcpOf(p, servers);
  if (p.danger) {
    const command = commandOf(p.kind, p.detail);
    if (command) return { verb: 'Run', code: command, command: true, more: mcp ? 'details' : undefined };
  }
  if (mcp) return { verb: `Use ${capital(mcp.server)}:`, text: words(mcp.tool), note: p.readOnlyServer ? 'only reads' : undefined, more: 'details' };
  const paths = [...new Set((p.edits?.map((e) => e.path) ?? p.paths ?? []).map((f) => askPath(f, folder)))];
  if (EDITS.test(p.kind) && paths.length) return { verb: /^write$/i.test(p.kind) ? 'Write' : 'Edit', code: paths.join(', '), more: p.edits?.length ? 'change' : undefined };
  if (/^read$/i.test(p.kind) && paths.length) return { verb: 'Read', code: paths.join(', ') };
  const details = p.detail ? 'details' : undefined;
  const known = OPENCODE[p.kind];
  if (known && /^Allow /.test(p.title) && p.detail) return { verb: known, code: p.detail.split('\n').join(', ') };
  // A title of its own ("Fetch https://…?"), or an engine's plain "Allow glob: *.ts?".
  const title = p.title.replace(/\?$/, '').replace(/^Allow (?=\S)/, 'Use ');
  return { verb: title, more: details };
}

/** The whole first line as one text, for a screen reader. */
export const askLabel = (t: AskText): string => [t.verb, t.code ?? t.text, t.note && `· ${t.note}`].filter(Boolean).join(' ');

/** Why a command is dangerous, in the few words that stand behind it. The whole sentence is its tooltip. */
export function dangerShort(d: CommandDanger): string {
  switch (d.rule) {
    case 'delete outside the project':
      return d.emphasis && d.emphasis !== 'outside this project' ? `deletes ${d.emphasis.replace(/^the whole project folder$/, 'the whole project')}` : 'outside the project';
    case 'force push':
      return 'overwrites the remote';
    case 'reset --hard':
    case 'discard changes':
      return 'throws away uncommitted changes';
    case 'clean -fdx':
      return 'deletes untracked files';
    case 'drop table':
      return 'deletes data';
    case 'curl | sh':
      return 'runs a downloaded script';
    case 'chmod -R 777':
      return 'writable by every user';
    case 'disk wipes':
      return 'can wipe a disk';
    case 'printing the environment':
      return 'prints every environment variable';
    case 'reading protected files':
      return 'reads a protected file';
    case 'push without the secret check':
      return 'skips the secret check';
    case "OpenHub's memory":
      return "reaches into OpenHub's memory";
    case 'shutdown':
      return 'shuts down this computer';
    case 'your rule':
      return `your rule ${d.emphasis ?? ''}`.trim();
    default:
      return d.rule;
  }
}
