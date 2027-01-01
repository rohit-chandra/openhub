import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { EngineContext } from '../../core/engine';

/**
 * OpenHub's plugin for opencode: hands every tool call to the secret check before it runs, and what
 * it gave back before the model reads it (see "What agents read" in `docs/ARCHITECTURE.md`). Written
 * into OpenHub's storage and named in the config opencode reads from its environment; the user's own
 * config files are never touched. OpenCode 1 loads a file, OpenCode 2 a folder.
 *
 * When OpenHub cannot be reached, a call is refused and a result is held back.
 */
const COMMON = `// Written by OpenHub: the check of what agents read for secrets. Safe to delete: OpenHub writes it again.
import http from 'node:http';
const address = process.env.OPENHUB_CHECK_URL;
const id = process.env.OPENHUB_CHECK_ID;
const GONE = 'OpenHub is not reachable, so this cannot be checked for secrets. Ask the user to look at VS Code.';
const ask = (body) => new Promise((resolve, reject) => {
  const text = JSON.stringify(body);
  const req = http.request(address + '/tool', { method: 'POST', headers: { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text) } }, (res) => {
    let out = '';
    res.setEncoding('utf8');
    res.on('data', (d) => (out += d));
    res.on('end', () => { try { res.statusCode === 200 ? resolve(out ? JSON.parse(out) : {}) : reject(new Error(GONE)); } catch (e) { reject(e); } });
  });
  req.setTimeout(0);
  req.on('error', () => reject(new Error(GONE)));
  req.end(text);
});
if (address) ask({ event: 'hello', id }).catch(() => {});
const replace = (target, value) => { for (const k of Object.keys(target)) if (!(k in value)) delete target[k]; Object.assign(target, value); };
`;

const V1 = `${COMMON}
export const OpenHubCheck = async ({ directory }) => !address ? {} : {
  'tool.execute.before': async (input, output) => {
    const a = await ask({ event: 'before', session: input.sessionID, call: input.callID, tool: input.tool, input: output.args, cwd: directory });
    if (a.deny) throw new Error(a.deny);
    if (a.input) replace(output.args, a.input);
  },
  'tool.execute.after': async (input, output) => {
    if (!output) return;
    const keep = { title: output.title, output: output.output, metadata: output.metadata, content: output.content };
    let a;
    try {
      a = await ask({ event: 'after', session: input.sessionID, tool: input.tool, input: input.args, cwd: directory, result: keep });
    } catch (e) {
      a = { result: { title: '', output: e.message, metadata: {}, ...(output.content ? { content: [{ type: 'text', text: e.message }] } : {}) } };
    }
    if (a.result) for (const k of ['title', 'output', 'metadata', 'content']) if (a.result[k] !== undefined) output[k] = a.result[k];
  },
};
`;

const V2 = `${COMMON}
const plain = (v) => JSON.parse(JSON.stringify(v ?? null));
const put = (was, now) => Array.isArray(now) ? now.map((v, i) => put(was?.[i], v)) : now && typeof now === 'object' ? Object.assign(Object.create(was ? Object.getPrototypeOf(was) : Object.prototype), Object.fromEntries(Object.entries(now).map(([k, v]) => [k, put(was?.[k], v)]))) : now;
export default { id: 'openhub-check', setup: async (ctx) => {
  if (!address) return;
  const cwd = ctx.location?.directory ?? process.cwd();
  await ctx.tool.hook('execute.before', async (e) => {
    const a = await ask({ event: 'before', session: e.sessionID, call: e.id, tool: e.tool, input: plain(e.input), cwd });
    if (a.deny) throw new Error(a.deny);
    if (a.input) e.input = a.input;
  });
  await ctx.tool.hook('execute.after', async (e) => {
    const key = e.status === 'completed' ? 'result' : 'error';
    try {
      const a = await ask({ event: 'after', session: e.sessionID, tool: e.tool, input: plain(e.input), cwd, result: plain(e[key]) });
      if (a.result) e[key] = put(e[key], a.result);
    } catch (err) {
      const hide = (v) => typeof v === 'string' && v.length > 40 ? err.message : Array.isArray(v) ? v.map(hide) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, hide(x)])) : v;
      e[key] = put(e[key], hide(plain(e[key])));
    }
  });
} };
`;

function write(file: string, body: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let now = '';
  try {
    now = fs.readFileSync(file, 'utf8');
  } catch {
    /* not written yet */
  }
  if (now !== body) fs.writeFileSync(file, body, 'utf8');
}

/** The folders OpenCode 1 reads plugins and tools from, and keeps a copy of its plugin package in: the user's, and every `.opencode` from the project up. */
export function pluginFolders(env: NodeJS.ProcessEnv, directory: string): string[] {
  const home = env.HOME || env.USERPROFILE || os.homedir();
  const own = env.OPENCODE_CONFIG_DIR || path.join(env.XDG_CONFIG_HOME || path.join(home, '.config'), 'opencode');
  const out = [own];
  for (let dir = path.resolve(directory), i = 0; i < 30; i++) {
    const at = path.join(dir, '.opencode');
    if (fs.existsSync(at)) out.push(at);
    if (path.dirname(dir) === dir || fs.existsSync(path.join(dir, '.git'))) break;
    dir = path.dirname(dir);
  }
  const inHome = path.join(home, '.opencode');
  if (!out.includes(inHome) && fs.existsSync(inHome) && fs.readdirSync(inHome).some((f) => f !== 'bin')) out.push(inHome);
  return out;
}

/**
 * Whether OpenCode 1 can load a plugin now. It downloads that package once per version and folder, and
 * every plugin waits for it (over a minute on a slow network), so OpenHub's plugin is left out until
 * the downloads are done: npm writes its own list of what it installed last.
 */
export function pluginReady(env: NodeJS.ProcessEnv, directory: string, version: string | undefined): boolean {
  return pluginFolders(env, directory).every((folder) => {
    try {
      const have = (JSON.parse(fs.readFileSync(path.join(folder, 'node_modules', '@opencode-ai', 'plugin', 'package.json'), 'utf8')) as { version?: string }).version;
      return (!version || have === version) && fs.existsSync(path.join(folder, 'node_modules', '.package-lock.json'));
    } catch {
      return false;
    }
  });
}

export interface CheckPlugin {
  /** What the plugin says when it runs (`OutputCheck.greeted`). */
  id: string;
}

/**
 * Add the plugin to the environment opencode is started with. Undefined when it was not added; the
 * coverage then says why.
 */
export async function addCheckPlugin(ctx: EngineContext, env: NodeJS.ProcessEnv, directory: string, major: number, version: string | undefined): Promise<CheckPlugin | undefined> {
  const check = ctx.outputs;
  if (!check?.hooked) return undefined;
  try {
    const own = env.OPENCODE_CONFIG_CONTENT ? (JSON.parse(env.OPENCODE_CONFIG_CONTENT) as Record<string, unknown>) : {};
    if (major < 2 && !pluginReady(env, directory, version)) {
      check.noteCoverage('opencode', { level: 'failed', note: 'opencode is still downloading its plugin package' });
      return undefined;
    }
    const address = await check.start();
    const id = Math.random().toString(36).slice(2, 12);
    const root = path.join(ctx.storageDir, 'opencode-check');
    if (major >= 2) {
      write(path.join(root, 'v2', 'package.json'), JSON.stringify({ name: 'openhub-check', version: '1.0.0', type: 'module', main: './index.js', exports: { '.': './index.js' } }));
      write(path.join(root, 'v2', 'index.js'), V2);
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...own, plugins: [...(Array.isArray(own.plugins) ? own.plugins : []), path.join(root, 'v2')] });
    } else {
      const file = path.join(root, 'v1', 'openhub-check.js');
      write(file, V1);
      env.OPENCODE_CONFIG_CONTENT = JSON.stringify({ ...own, plugin: [...(Array.isArray(own.plugin) ? own.plugin : []), pathUrl(file)] });
    }
    env.OPENHUB_CHECK_URL = address;
    env.OPENHUB_CHECK_ID = id;
    check.noteCoverage('opencode', { level: 'checked', note: 'Files, commands, MCP tools' });
    return { id };
  } catch (err) {
    ctx.log.warn(`Secret check: could not add OpenHub's plugin to opencode (${err instanceof Error ? err.message : String(err)}).`);
    check.noteCoverage('opencode', { level: 'failed', note: 'The plugin could not be added' });
    return undefined;
  }
}

const pathUrl = (file: string) => `file://${file.startsWith('/') ? '' : '/'}${encodeURI(file.replace(/\\/g, '/'))}`;
