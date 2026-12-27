import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import * as os from 'node:os';
import * as path from 'node:path';
import { pluginFolders } from '../../src/engines/opencode/checkPlugin';

/** By its real name: the temporary folder has a second one on a Mac (`/var`) and on Windows (`RUNNER~1`), and under that one opencode takes its files for files outside the project. */
const tempFolder = (name: string): string => realpathSync.native(mkdtempSync(path.join(os.tmpdir(), name)));

/**
 * A throw-away project configured so the real opencode server talks to the mock LLM,
 * with one MCP server, one custom command and `bash` set to ask for permission.
 * XDG dirs are redirected so the developer's own opencode data is never touched.
 */
export function makeOpencodeProject(mockPort: number): { dir: string; env: NodeJS.ProcessEnv; cleanup(): void } {
  const root = tempFolder('ochub-oc-');
  const dir = path.join(root, 'project');
  mkdirSync(path.join(dir, '.opencode', 'command'), { recursive: true });
  writeFileSync(
    path.join(dir, 'opencode.json'),
    JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        model: 'mock/mock-small',
        small_model: 'mock/mock-small',
        autoupdate: false,
        share: 'disabled',
        permission: { bash: 'ask' },
        provider: {
          mock: {
            npm: '@ai-sdk/openai-compatible',
            name: 'Mock Provider',
            options: { baseURL: `http://127.0.0.1:${mockPort}/v1`, apiKey: 'sk-mock' },
            models: { 'mock-small': { name: 'Mock Small' }, 'mock-large': { name: 'Mock Large', reasoning: true, variants: { low: { reasoningEffort: 'low' }, high: { reasoningEffort: 'high' } } } },
          },
        },
        mcp: { mockmcp: { type: 'local', command: [process.execPath, path.resolve('test/fixtures/mock-mcp.mjs')], enabled: true } },
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(dir, '.opencode', 'command', 'greet.md'), '---\ndescription: Greet someone\n---\nSay hello to $ARGUMENTS\n');
  writeFileSync(path.join(dir, 'hello.txt'), 'the secret word is pineapple\n');
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
  } catch {
    /* git is optional */
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_DATA_HOME: path.join(root, 'data'),
    XDG_CONFIG_HOME: path.join(root, 'config'),
    XDG_CACHE_HOME: path.join(root, 'cache'),
    XDG_STATE_HOME: path.join(root, 'state'),
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    // The tests bring their own models. Without this the server downloads the public model catalogue
    // while it runs, and stops answering for as long as that host is slow.
    OPENCODE_DISABLE_MODELS_FETCH: '1',
  };
  // Keep provider credentials of the host machine out of the test server.
  for (const k of Object.keys(env)) if (/^(AWS_|ANTHROPIC_|OPENAI_|GITHUB_TOKEN|GH_TOKEN|GOOGLE_|GEMINI_|OPENROUTER_)/.test(k)) delete env[k];
  offline(env);
  if (pluginPackage) for (const folder of pluginFolders(env, dir)) cpSync(pluginPackage, folder, { recursive: true });
  return {
    dir,
    env,
    cleanup: () => {
      try {
        // The server may still be flushing files while it shuts down.
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* best effort: it is a temp directory */
      }
    },
  };
}

/**
 * The same throw-away project in OpenCode 2's configuration format (`providers`, `permissions`,
 * `mcp.servers`, `commands`).
 */
export function makeOpencodeV2Project(mockPort: number): { dir: string; env: NodeJS.ProcessEnv; cleanup(): void } {
  const root = tempFolder('ochub-oc2-');
  const dir = path.join(root, 'project');
  mkdirSync(dir, { recursive: true });
  writeFileSync(
    path.join(dir, 'opencode.json'),
    JSON.stringify(
      {
        $schema: 'https://opencode.ai/config.json',
        model: 'mock/mock-small',
        update: 'disable',
        share: 'disabled',
        permissions: [{ action: 'shell', resource: '*', effect: 'ask' }],
        providers: {
          mock: {
            name: 'Mock Provider',
            package: '@opencode/ai/providers/openai-compatible',
            settings: { baseURL: `http://127.0.0.1:${mockPort}/v1`, apiKey: 'sk-from-config' },
            models: {
              'mock-small': { name: 'Mock Small' },
              'mock-large': { name: 'Mock Large', variants: [{ id: 'low', body: { reasoning_effort: 'low' } }, { id: 'high', body: { reasoning_effort: 'high' } }] },
            },
          },
        },
        mcp: { servers: { mockmcp: { type: 'local', command: [process.execPath, path.resolve('test/fixtures/mock-mcp.mjs')] } } },
        commands: { greet: { description: 'Greet someone', template: 'Say hello to $ARGUMENTS' } },
      },
      null,
      2,
    ),
  );
  writeFileSync(path.join(dir, 'hello.txt'), 'the secret word is pineapple\nsecond line\nthird line\n');
  try {
    execFileSync('git', ['init', '-q'], { cwd: dir });
  } catch {
    /* git is optional */
  }
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_DATA_HOME: path.join(root, 'data'),
    XDG_CONFIG_HOME: path.join(root, 'config'),
    XDG_CACHE_HOME: path.join(root, 'cache'),
    XDG_STATE_HOME: path.join(root, 'state'),
  };
  for (const k of Object.keys(env)) if (/^(AWS_|ANTHROPIC_|OPENAI_|GITHUB_TOKEN|GH_TOKEN|COPILOT_|GOOGLE_|GEMINI_|OPENROUTER_|OPENCODE_)/.test(k)) delete env[k];
  offline(env);
  return {
    dir,
    env,
    cleanup: () => {
      try {
        rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      } catch {
        /* best effort: it is a temp directory */
      }
    },
  };
}

/**
 * Keeps the opencode under test off the internet: everything but this machine goes to a proxy
 * address nothing listens on, so it fails at once. The tests bring their own model server, and an
 * opencode that can reach the internet stops answering whenever one of the hosts it contacts in
 * the background is slow, which fails whatever test happens to be running.
 */
function offline(env: NodeJS.ProcessEnv): void {
  for (const k of Object.keys(env)) if (/^(npm_config_)?((https?|all|no)_)?(no)?proxy$/i.test(k)) delete env[k];
  env.HTTP_PROXY = env.HTTPS_PROXY = env.http_proxy = env.https_proxy = 'http://127.0.0.1:9';
  env.NO_PROXY = env.no_proxy = 'localhost,127.0.0.1,::1';
}

/** An installed copy of opencode's plugin package, for `makeOpencodeProject`. */
let pluginPackage: string | undefined;

/** Projects made from now on start without the package again. */
export function dropPluginPackage(): void {
  if (pluginPackage) rmSync(pluginPackage, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  pluginPackage = undefined;
}

/**
 * OpenCode 1 downloads its plugin package before it loads any plugin, OpenHub's too, and the tests
 * keep it off the internet. So npm fetches that package once here: opencode then finds it in npm's
 * cache, as on a computer that has used it before.
 *
 * Even from the cache opencode needs about a minute for it without a network, two on GitHub's Windows
 * machines. With `installed`, projects made after this have the package in place, as after opencode's
 * first start; `outputCheck.test.ts` tests the first start itself.
 */
export function cachePluginPackage(opencodeBin: string, installed = false): void {
  const shell = process.platform === 'win32';
  const quoted = shell ? `"${opencodeBin}"` : opencodeBin;
  const version = execFileSync(quoted, ['--version'], { shell, encoding: 'utf8', timeout: 60_000 }).trim().replace(/^v/, '');
  if (!/^\d+\.\d+\.\d+[\w.-]*$/.test(version)) throw new Error(`opencode --version said ${JSON.stringify(version)}`);
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-plugin-'));
  try {
    writeFileSync(path.join(dir, 'package.json'), '{"private":true}');
    execFileSync('npm', ['install', '--ignore-scripts', '--no-audit', '--no-fund', `@opencode-ai/plugin@${version}`], { cwd: dir, shell, stdio: 'pipe', timeout: 180_000 });
    if (installed) {
      pluginPackage = tempFolder('ochub-plugin-ready-');
      cpSync(dir, pluginPackage, { recursive: true });
    }
  } finally {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}
