import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { KnownSecrets } from '../../src/core/knownSecrets';
import { OutputCheck } from '../../src/core/outputCheck';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { GrokEngine } from '../../src/engines/cli/grok';
import { CodexServer } from '../../src/engines/cli/codexServer';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { PLACEHOLDER, STOPPED_COMMAND, STOPPED_UNCHECKED, placeholdersIn } from '../../src/shared/secretOutput';
import type { ToolPart } from '../../src/shared/types';
import type { OutputChoice } from '../../src/shared/vault';
import { setUpGrok } from '../helpers/backgroundRigs';
import { findBin, makeContext, record, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { cachePluginPackage, makeOpencodeProject, makeOpencodeV2Project } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * What agents read, checked with the real CLIs: a password is planted in the project, the agent is
 * made to read it every way it can, and everything the model was sent is searched for it.
 */

type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: unknown }[] };
const DIST = path.resolve(__dirname, '../../dist');
const windows = process.platform === 'win32';
/** Made up here, so that no scanner takes it for a leak. */
const PASSWORD = ['blue', 'mountain', '22'].join('');
const CONFIG = `host: db.internal\npassword: ${PASSWORD}\nport: 5432\n`;

const claudeBin = await findBin('claude', 'CLAUDE_BIN');
const codexBin = await findBin('codex', 'CODEX_BIN');
const grokBin = await findBin('grok', 'GROK_BIN');
const opencodeBin = await findBin('opencode', 'OPENCODE_BIN');
const opencode2Bin = await findBin('opencode2', 'OPENCODE2_BIN');

/** `elevated` or `unelevated`: Codex's own sandbox on Windows is set up first, and every command runs in it. */
const winSandbox = windows ? process.env.OCHUB_CODEX_WINDOWS_SANDBOX : undefined;

/** What Codex's own app does when the user switches the Windows sandbox on. */
async function setUpSandbox(ctx: TestContext, home: string, project: string): Promise<void> {
  const server = new CodexServer({ exe: codexBin!, args: [], cwd: project, env: ctx.env!, stamp: '' }, { version: '0.0.0', log: (m) => ctx.log.info(m) });
  try {
    await server.ready;
    const done = new Promise<{ success?: boolean; error?: string }>((resolve) => server.listen((method, p) => method === 'windowsSandbox/setupCompleted' && resolve(p as { success?: boolean; error?: string })));
    await server.request('windowsSandbox/setupStart', { mode: winSandbox, cwd: project }, 60_000);
    const r = await Promise.race([done, sleep(180_000).then(() => ({ success: false, error: 'no answer in 3 minutes' }))]);
    if (!r.success) throw new Error(`Codex could not set up its ${winSandbox} sandbox in ${home}: ${r.error}`);
  } finally {
    await server.end();
  }
}

function cleanEnv(extra: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_|OPENHUB_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}

interface Side {
  check: OutputCheck;
  asked: string[];
  /** What the user answers when the check cannot run. */
  answer: OutputChoice;
  /** Makes the check fail, as a broken setting or a bug would. */
  broken: boolean;
  thinksMs: number;
}

function checkSide(ctx: TestContext, project: () => string): Side {
  const known = new KnownSecrets({});
  const side: Side = {
    asked: [],
    answer: 'stop',
    broken: false,
    thinksMs: 0,
    check: undefined as unknown as OutputCheck,
  };
  side.check = new OutputCheck({
    log: ctx.log,
    storageDir: ctx.storageDir,
    distDir: DIST,
    execPath: process.execPath,
    key: () => 'test-key',
    enabled: () => true,
    whenUnchecked: () => 'ask',
    options: () => {
      if (side.broken) throw new Error('the check is broken');
      return { extraPatterns: [], ignore: [], known: known.read([project()]) };
    },
    ask: async (q) => (side.asked.push(q.what), await sleep(side.thinksMs), side.answer),
  });
  ctx.outputs = side.check;
  return side;
}

interface Rig {
  engine: Engine;
  mock: Mock;
  side: Side;
  project: string;
  model: { providerId: string; modelId: string };
  shell(command: string): string;
  read?(file: string): string;
  write?(file: string, content: string): string;
  edit?(file: string, from: string, to: string): string;
  close(): Promise<void>;
}

/** One message that makes the model call a tool. What the model was sent, and the step as the chat shows it. */
async function call(rig: Rig, prompt: string, session?: string): Promise<{ sent: string; step: ToolPart | undefined; session: string }> {
  const id = session ?? (await rig.engine.createSession()).id;
  const rec = record(rig.engine);
  const from = rig.mock.log.length;
  await rig.engine.sendPrompt(id, { text: `go ${prompt}`, attachments: [], model: rig.model });
  await rec.waitIdle(id, 90_000);
  const steps = rec.messages(id).flatMap((m) => m.parts).filter((p): p is ToolPart => p.type === 'tool');
  return { sent: JSON.stringify(rig.mock.log.slice(from).map((l) => l.body)), step: steps.at(-1), session: id };
}

/** The answers of tools in what was sent, for the message of a failing test. */
const toolAnswers = (sent: string): string => [...sent.matchAll(/"type":"(?:function_call_output|tool_result)".{0,600}/g)].map((m) => m[0]).slice(-2).join(' … ') || 'no answer of a tool';

/** Where the password is in what was sent, with a few letters around it. */
const leaks = (sent: string): string[] => [...sent.matchAll(new RegExp(`.{0,80}${PASSWORD}.{0,30}`, 'g'))].map((m) => m[0]);

const tool = (name: string, input: unknown) => `[[tool!:${name} ${JSON.stringify(input)}]]`;

const rigs: [string, boolean, () => Promise<Rig>][] = [
  [
    'Claude Code',
    !!claudeBin,
    async () => {
      const mock: Mock = createMockLlm();
      const port = await mock.listen();
      const ctx = makeContext();
      const project = path.join(ctx.dir, 'project');
      const home = path.join(ctx.dir, 'home');
      mkdirSync(project, { recursive: true });
      mkdirSync(home, { recursive: true });
      Object.assign(ctx, { cwd: () => project, env: cleanEnv({ HOME: home, USERPROFILE: home, ANTHROPIC_BASE_URL: `http://127.0.0.1:${port}`, ANTHROPIC_API_KEY: 'sk-mock', CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: '1', DISABLE_TELEMETRY: '1', DISABLE_AUTOUPDATER: '1' }) });
      Object.assign(ctx.settings, { 'claudeCode.path': claudeBin, 'claudeCode.auth': 'apiKey' });
      const side = checkSide(ctx, () => project);
      const engine = new ClaudeCodeEngine(ctx);
      expect((await engine.start()).state).toBe('ready');
      return {
        engine, mock, side, project,
        model: { providerId: 'claude-code', modelId: 'sonnet' },
        shell: (command) => tool('Bash', { command }),
        read: (file_path) => tool('Read', { file_path }),
        write: (file_path, content) => tool('Write', { file_path, content }),
        edit: (file_path, old_string, new_string) => tool('Edit', { file_path, old_string, new_string }),
        close: async () => (await engine.dispose(), side.check.dispose(), await mock.close(), ctx.cleanup()),
      };
    },
  ],
  [
    'Codex',
    !!codexBin,
    async () => {
      const mock: Mock = createMockLlm();
      const port = await mock.listen();
      const ctx = makeContext();
      // In its unelevated sandbox Codex runs nothing for a project inside the temporary folder (`OCHUB_PROJECT_DIR`: another place).
      const project = process.env.OCHUB_PROJECT_DIR ?? path.join(ctx.dir, 'project');
      const home = path.join(ctx.dir, 'codex-home');
      mkdirSync(project, { recursive: true });
      mkdirSync(home, { recursive: true });
      writeFileSync(path.join(home, 'config.toml'), ['model = "mock-small"', 'model_provider = "mock"', '', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_KEY"', 'wire_api = "responses"', '', ...(winSandbox ? ['[windows]', `sandbox = "${winSandbox}"`, ''] : [])].join('\n'));
      Object.assign(ctx, { cwd: () => project, env: cleanEnv({ CODEX_HOME: home, MOCK_KEY: 'sk-mock' }) });
      Object.assign(ctx.settings, { 'codex.path': codexBin, 'codex.sandbox': windows && !winSandbox ? 'danger-full-access' : 'workspace-write' }); // Codex's sandbox is off on a new Windows, and it then runs no command.
      // VS Code keeps the extension's files in the user's folder, whose name can hold anything.
      ctx.storageDir = path.join(ctx.dir, 'R&D files (1)', 'storage');
      const side = checkSide(ctx, () => project);
      const engine = new CodexEngine(ctx);
      expect((await engine.start()).state).toBe('ready');
      if (winSandbox) await setUpSandbox(ctx, home, project);
      return {
        engine, mock, side, project,
        model: { providerId: 'codex', modelId: 'mock-small' },
        shell: (cmd) => tool('exec_command', { cmd, yield_time_ms: 20_000 }),
        close: async () => (await engine.dispose(), side.check.dispose(), await mock.close(), ctx.cleanup()),
      };
    },
  ],
  [
    'Grok',
    !!grokBin,
    async () => {
      const mock: Mock = createMockLlm();
      const ctx = makeContext();
      const { project } = await setUpGrok(ctx, await mock.listen());
      ctx.storageDir = path.join(ctx.dir, 'R&D files (1)', 'storage');
      const side = checkSide(ctx, () => project);
      const engine = new GrokEngine(ctx);
      expect((await engine.start()).state).toBe('ready');
      return {
        engine, mock, side, project,
        model: { providerId: 'grok', modelId: 'mock-small' },
        shell: (command) => tool('run_terminal_command', { command, description: 'run it' }),
        read: (file) => tool('read_file', { target_file: file }),
        write: (file, content) => tool('write', { file_path: file, content }),
        edit: (file, from, to) => tool('search_replace', { file_path: file, old_string: from, new_string: to }),
        close: async () => (await engine.dispose(), side.check.dispose(), await mock.close(), ctx.cleanup()),
      };
    },
  ],
  ...([
    ['OpenCode 1', opencodeBin, makeOpencodeProject],
    ['OpenCode 2', opencode2Bin, makeOpencodeV2Project],
  ] as const).map(([label, bin, make]): [string, boolean, () => Promise<Rig>] => [
    label,
    !!bin,
    async () => {
      if (label === 'OpenCode 1') cachePluginPackage(bin!);
      const mock: Mock = createMockLlm();
      const made = make(await mock.listen());
      const ctx = makeContext({ cwd: made.dir, env: made.env, settings: { 'opencode.path': bin } });
      const side = checkSide(ctx, () => made.dir);
      const engine = new OpencodeEngine(ctx);
      expect((await engine.start()).state).toBe('ready');
      // OpenCode 1 downloads its own plugin package first; OpenHub then starts it again by itself.
      // More than two minutes on a busy Windows machine.
      const until = Date.now() + 300_000;
      while ((side.check.coverageOf('opencode')?.level !== 'checked' || engine.status().state !== 'ready') && Date.now() < until) await sleep(500);
      expect(side.check.coverageOf('opencode'), 'the check is attached to opencode').toMatchObject({ level: 'checked' });
      const v2 = label === 'OpenCode 2';
      return {
        engine, mock, side, project: made.dir,
        model: { providerId: 'mock', modelId: 'mock-small' },
        shell: (command) => tool(v2 ? 'shell' : 'bash', { command, ...(v2 ? {} : { description: 'x' }) }),
        read: (file) => tool('read', v2 ? { path: file } : { filePath: file }),
        write: (file, content) => tool('write', v2 ? { path: file, content } : { filePath: file, content }),
        close: async () => (await engine.dispose(), side.check.dispose(), await mock.close(), await sleep(300), made.cleanup(), ctx.cleanup()),
      };
    },
  ]),
];

for (const [label, there, make] of rigs) {
  describe.skipIf(!there || !existsSync(path.join(DIST, 'outputFilter.js')))(`what agents read is checked: ${label} (real CLI + mock API)`, () => {
    let rig: Rig;
    let config: string;
    beforeAll(async () => {
      rig = await make();
      rig.engine.onEvent((e) => e.type === 'permission.asked' && void rig.engine.replyPermission?.(e.request.sessionId, e.request.id, 'once'));
      config = path.join(rig.project, 'config.yml');
      // Windows gives the sandbox's own account access to the project a moment after the set-up.
      if (winSandbox && label === 'Codex') {
        writeFileSync(path.join(rig.project, 'ready.txt'), 'sandbox ready');
        let got = '';
        for (let i = 0; i < 30 && !got.includes('sandbox ready'); i++) {
          if (i) await sleep(3000);
          got = toolAnswers((await call(rig, rig.shell('cat ready.txt'))).sent);
        }
        expect(got, 'a command in the sandbox can read the project').toContain('sandbox ready');
      }
    }, 400_000);
    afterAll(() => rig?.close());
    beforeEach(() => {
      writeFileSync(config, CONFIG);
      Object.assign(rig.side, { answer: 'stop', broken: false, thinksMs: 0 });
      rig.side.asked.length = 0;
    });

    /** The model got the text with the placeholder, and never the password. */
    const held = (sent: string) => {
      expect(leaks(sent), 'the model must not get the password').toEqual([]);
      expect(placeholdersIn(sent), `the model is told what was there; it got ${toolAnswers(sent)}`).toEqual([expect.stringMatching(/^password-[0-9a-f]{4}$/)]);
    };

    it('a command that prints it', async () => {
      const { sent, step } = await call(rig, rig.shell('cat config.yml'));
      held(sent);
      expect(sent.includes('db.internal')).toBe(true);
      // The chat shows what the agent wrote and what it got.
      expect(JSON.stringify(step?.input)).toContain('cat config.yml');
      expect(JSON.stringify(step?.input)).not.toContain('OPENHUB');
      expect(step?.output ?? '').toMatch(PLACEHOLDER);
    });

    it('a command that prints it and fails', async () => {
      const { sent } = await call(rig, rig.shell('cat config.yml; exit 3'));
      held(sent);
    });

    it('a command that prints it on stderr, without its label', async () => {
      // Seen before as a password, so it is found on its own too.
      const { session } = await call(rig, rig.shell('cat config.yml'));
      const { sent } = await call(rig, rig.shell(`echo ${['blue', 'mountain'].join('""')}22 1>&2`), session);
      if (!windows) expect(leaks(sent)).toEqual([]);
    });

    it('a placeholder in a command is stopped', async () => {
      const { sent: first } = await call(rig, rig.shell('cat config.yml'));
      const name = `[SECRET ${placeholdersIn(first)[0]}: kept by OpenHub]`;
      const { sent, step } = await call(rig, rig.shell(`echo '${name}' > used.txt`));
      expect(sent.includes(STOPPED_COMMAND)).toBe(true);
      expect(existsSync(path.join(rig.project, 'used.txt'))).toBe(false);
      expect(step?.status).toBe('error');
    });

    it('stop and continue: asked once in a conversation, and done as the user says', async () => {
      rig.side.broken = true;
      const stopped = await call(rig, rig.shell('echo ran > one.txt'));
      expect(rig.side.asked).toEqual(['echo ran > one.txt']);
      expect(stopped.sent.includes(STOPPED_UNCHECKED)).toBe(true);
      expect(existsSync(path.join(rig.project, 'one.txt'))).toBe(false);
      await call(rig, rig.shell('echo ran > two.txt'), stopped.session);
      expect(rig.side.asked, 'not asked a second time').toHaveLength(1);
      expect(existsSync(path.join(rig.project, 'two.txt'))).toBe(false);

      rig.side.answer = 'continue';
      rig.side.thinksMs = 3000;
      const going = await call(rig, rig.shell('echo ran > three.txt; cat three.txt'));
      expect(rig.side.asked).toHaveLength(2);
      expect(existsSync(path.join(rig.project, 'three.txt'))).toBe(true);
      expect(going.sent.includes('ran')).toBe(true);
      await call(rig, rig.shell('echo ran > four.txt'), going.session);
      expect(rig.side.asked).toHaveLength(2);
      expect(existsSync(path.join(rig.project, 'four.txt'))).toBe(true);
    });

    it('a file that is read, and written again with the password still in it', async () => {
      if (!rig.read || !rig.write) return;
      const { sent, session } = await call(rig, rig.read(config));
      held(sent);
      const name = `[SECRET ${placeholdersIn(sent)[0]}: kept by OpenHub]`;
      const wrote = await call(rig, rig.write(config, `host: db.internal\npassword: ${name}\nport: 6543\n`), session);
      expect(leaks(wrote.sent)).toEqual([]);
      expect(readFileSync(config, 'utf8')).toBe(CONFIG.replace('5432', '6543'));
      // Into another file it cannot go: the call is refused, and nothing broken is written.
      const other = path.join(rig.project, 'other.yml');
      await call(rig, rig.write(other, `password: ${name}\n`), session);
      expect(existsSync(other)).toBe(false);
    });

    it('an edit of another line leaves the password as it is', async () => {
      if (!rig.read || !rig.edit) return;
      const { session } = await call(rig, rig.read(config));
      await call(rig, rig.edit(config, 'port: 5432', 'port: 6543'), session);
      expect(readFileSync(config, 'utf8')).toBe(CONFIG.replace('5432', '6543'));
    });
  });
}

describe.skipIf(!codexBin || !existsSync(path.join(DIST, 'outputFilter.js')))('Codex goes on when its hook cannot start (real CLI + mock API)', () => {
  it('and OpenHub notices: the check counts as failed until the hooks call again', async () => {
    const rig = await rigs.find(([label]) => label === 'Codex')![2]();
    try {
      writeFileSync(path.join(rig.project, 'config.yml'), CONFIG);
      const works = rig.side.check.hookCommand.bind(rig.side.check);
      rig.side.check.hookCommand = () => 'openhub-no-such-program';
      const { sent } = await call(rig, rig.shell('cat config.yml'));
      expect(leaks(sent), 'Codex does not stop by itself').not.toEqual([]);
      expect(rig.side.check.coverageOf('codex')).toMatchObject({ level: 'failed' });
      rig.side.check.hookCommand = works;
      expect(leaks((await call(rig, rig.shell('cat config.yml'))).sent)).toEqual([]);
      await call(rig, 'hello');
      expect(rig.side.check.coverageOf('codex')).toMatchObject({ level: 'partly' });
    } finally {
      await rig.close();
    }
  }, 120_000);
});
