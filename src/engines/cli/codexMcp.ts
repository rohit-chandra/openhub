import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { parse as parseToml } from 'smol-toml';
import { codexHome } from './cliHistory';
import { homeFiles, projectFiles } from './codexFiles';

/**
 * Where an MCP server that `codex mcp list` names is defined. It decides how it is switched for
 * one run: `mcp_servers.<name>.enabled` works only for a server of a config file. For one that a
 * plugin brings, that override makes a second server of the same name with neither a command nor
 * an address, and Codex refuses to start ("invalid transport in `mcp_servers.<name>`"). A
 * plugin's server is switched under the plugin: `plugins.<id>.mcp_servers.<name>.enabled`.
 */
export interface CodexMcpSources {
  /** Servers of the config files. */
  config: Set<string>;
  /** Servers of installed plugins: name → plugin id (`name@marketplace`). */
  plugins: Map<string, string>;
}

type Table = Record<string, unknown>;
const table = (v: unknown): Table => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Table) : {});
const readJson = async (file: string): Promise<Table | undefined> => {
  try {
    return table(JSON.parse(await fs.readFile(file, 'utf8')));
  } catch {
    return undefined;
  }
};

/** The servers in a plugin's folder: `mcpServers` of its manifest (a file or the servers themselves), else `.mcp.json`. */
async function pluginServers(dir: string): Promise<string[]> {
  const listed = (await readJson(path.join(dir, '.codex-plugin', 'plugin.json')))?.mcpServers;
  if (listed && typeof listed === 'object') return Object.keys(listed);
  const file = await readJson(path.join(dir, typeof listed === 'string' ? listed : '.mcp.json'));
  return Object.keys(table(file?.mcpServers ?? file));
}

export async function codexMcpSources(env: NodeJS.ProcessEnv, cwd: string | undefined): Promise<CodexMcpSources> {
  const config = new Set<string>();
  const ids = new Set<string>();
  for (const file of [...homeFiles(env), ...projectFiles(cwd)].filter((f) => f.endsWith('config.toml'))) {
    try {
      const toml = parseToml(await fs.readFile(file, 'utf8')) as Table;
      // Only a server that says how it is reached: a table without that defines nothing.
      for (const [name, def] of Object.entries(table(toml.mcp_servers))) if (table(def).command !== undefined || table(def).url !== undefined) config.add(name);
      for (const id of Object.keys(table(toml.plugins))) ids.add(id);
    } catch {
      /* not there, or not TOML: Codex says so itself */
    }
  }
  const plugins = new Map<string, string>();
  const cache = path.join(codexHome(env), 'plugins', 'cache');
  // The plugins Codex brings itself need not be in config.toml: the folder of what is installed counts too.
  for (const market of await fs.readdir(cache).catch(() => [] as string[])) for (const name of await fs.readdir(path.join(cache, market)).catch(() => [] as string[])) ids.add(`${name}@${market}`);
  for (const id of ids) {
    const at = id.lastIndexOf('@');
    if (at < 1) continue;
    const dir = path.join(cache, id.slice(at + 1), id.slice(0, at));
    for (const version of await fs.readdir(dir).catch(() => [] as string[])) for (const name of await pluginServers(path.join(dir, version))) plugins.set(name, id);
  }
  return { config, plugins };
}

/**
 * The `-c` override that switches a server for one run; undefined when there is none that Codex
 * takes. No quotes, so it survives the `.cmd` shim on Windows: names that would need them have none.
 */
export function codexMcpSwitch(name: string, on: boolean, from: CodexMcpSources): string | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(name)) return undefined;
  if (from.config.has(name)) return `mcp_servers.${name}.enabled=${on}`;
  const plugin = from.plugins.get(name);
  return plugin && /^[A-Za-z0-9_@-]+$/.test(plugin) ? `plugins.${plugin}.mcp_servers.${name}.enabled=${on}` : undefined;
}
