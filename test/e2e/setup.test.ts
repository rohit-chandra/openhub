import { chmodSync, mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { findExecutable } from '../../src/core/process';
import { UsageLedger } from '../../src/core/usageLedger';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { CodexEngine } from '../../src/engines/cli/codex';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { INSTALL_COMMANDS, setupNeed } from '../../src/shared/setup';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';

/**
 * The first start: an engine whose CLI is missing, its install from the card, and the sign-in that
 * follows. The CLI "installed" here is the stand-in of `claudeSignIn.test.ts`, put on disk while the
 * extension waits, as npm would do it.
 */
const FAKE = path.resolve(__dirname, '../fixtures/fake-claude.mjs');
const WIN = process.platform === 'win32';

describe('an engine that is not installed yet', () => {
  let ctx: TestContext;
  let controller: ChatController | undefined;
  let engines: Engine[] = [];
  afterEach(async () => {
    controller?.dispose();
    for (const e of engines) await e.dispose();
    controller = undefined;
    ctx.cleanup();
  });

  const start = async (id: EngineId, make: (c: TestContext) => Engine) => {
    ctx.settings.defaultEngine = id;
    const host = new FakeHost(ctx);
    engines = [make(ctx)];
    controller = new ChatController(new Map([[id, engines[0]]]), new UsageLedger(new MemoryStore()), host);
    controller.installCheckMs = 100;
    await controller.handleMessage({ type: 'ready' });
    await controller.activate();
    const need = () => {
      const v = host.view!;
      return setupNeed({ engine: v.engine, status: v.engines.find((e) => e.engine === v.engine), auth: v.auth, providers: v.providers, modelList: v.modelList, setup: v.setup });
    };
    return { host, need, controller };
  };

  /** A launcher for the stand-in CLI, at the place the setting names. */
  const install = (file: string) => {
    writeFileSync(file, WIN ? `@"${process.execPath}" "${FAKE}" %*\r\n` : `#!/bin/sh\nexec "${process.execPath}" "${FAKE}" "$@"\n`);
    if (!WIN) chmodSync(file, 0o755);
  };
  const claudeAt = () => {
    ctx = makeContext();
    const state = path.join(ctx.dir, 'fake-claude.json');
    writeFileSync(state, JSON.stringify({ loggedIn: false, models: [{ value: 'sonnet', displayName: 'Sonnet', description: 'Sonnet 5.5' }] }));
    const env: NodeJS.ProcessEnv = { ...process.env, FAKE_CLAUDE_STATE: state };
    for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_)/.test(k)) delete env[k];
    ctx.env = env;
    const launcher = path.join(ctx.dir, WIN ? 'claude.cmd' : 'claude');
    ctx.settings['claudeCode.path'] = launcher;
    return launcher;
  };

  it('Install runs the npm command in a terminal, and the engine starts by itself when its CLI is there; then comes the sign-in', async () => {
    const launcher = claudeAt();
    const { host, need, controller: c } = await start('claude-code', (x) => new ClaudeCodeEngine(x));
    await host.until((v) => v.engines.some((e) => e.engine === 'claude-code' && e.state === 'unavailable'), 20_000, 'not there');
    // The user's setting names a file that does not exist: said as such.
    expect(need()).toMatchObject({ kind: 'path', setting: 'opencodeHub.claudeCode.path' });

    await c.handleMessage({ type: 'installEngine' });
    expect(host.terminals.at(-1)!.command).toBe('npm install -g @anthropic-ai/claude-code');
    expect(need()?.kind).toBe('installing');
    await new Promise((r) => setTimeout(r, 400));
    expect(need()?.kind, 'still waiting while npm works').toBe('installing');
    expect(host.terminals).toHaveLength(1);

    install(launcher);
    await host.until((v) => v.engines.some((e) => e.engine === 'claude-code' && e.state === 'ready') && v.auth?.signedIn === false, 20_000, 'started by itself');
    await host.until((v) => !v.setup.installing && !!v.setup.loginCommand, 20_000, 'the sign-in command');
    const now = need();
    expect(now?.kind).toBe('signIn');
    const shown = now?.kind === 'signIn' ? now.command : undefined;
    expect(shown).toMatch(/ auth login --claudeai$/);
    // What the card shows is what the button runs.
    await c.handleMessage({ type: 'signIn' });
    expect(host.terminals.at(-1)!.command).toBe(shown);
    expect(need()?.kind).toBe('pending');
  });

  it('"Check again" ends the wait, and nothing is installed in a folder that is not trusted', async () => {
    claudeAt();
    const { host, need, controller: c } = await start('claude-code', (x) => new ClaudeCodeEngine(x));
    await host.until((v) => v.engines.some((e) => e.state === 'unavailable'), 20_000, 'not there');
    await c.handleMessage({ type: 'installEngine' });
    expect(need()?.kind).toBe('installing');
    await c.handleMessage({ type: 'restartEngine' });
    await host.until((v) => v.engines.some((e) => e.state === 'unavailable'), 20_000, 'looked again');
    expect(need()?.kind).toBe('path');

    host.workspaceTrusted = () => false;
    const before = host.terminals.length;
    await c.handleMessage({ type: 'installEngine' });
    expect(host.terminals).toHaveLength(before);
    await c.handleMessage({ type: 'hostPage', page: 'trust' });
    expect(host.pages).toEqual(['trust']);
  });

  for (const [id, name, make] of [
    ['codex', 'codex', (x: TestContext) => new CodexEngine(x)],
    ['opencode', 'opencode', (x: TestContext) => new OpencodeEngine(x)],
    ['claude-code', 'claude', (x: TestContext) => new ClaudeCodeEngine(x)],
  ] as const)
    it(`${id}: without its CLI anywhere the card has the install command`, async (t) => {
      ctx = makeContext();
      const empty = path.join(ctx.dir, 'empty');
      mkdirSync(empty);
      ctx.env = { ...process.env, PATH: empty, Path: empty };
      // Some machines (CI too) have it in a usual install folder, where it is found without PATH.
      if (await findExecutable(name, '', ctx.env)) return t.skip();
      const { host, need } = await start(id, make);
      await host.until((v) => v.engines.some((e) => e.engine === id && e.state === 'unavailable'), 30_000, 'not there');
      expect(need()).toEqual({ kind: 'install', engine: id, command: INSTALL_COMMANDS[id] });
    });
});
