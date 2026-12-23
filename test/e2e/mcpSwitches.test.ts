import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { CodexEngine } from '../../src/engines/cli/codex';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { makeOpencodeProject, makeOpencodeV2Project } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * An MCP server switched on or off in OpenHub stays that way when VS Code starts again: the
 * engine is closed and a new one made on the same storage, as a restart does, with the real CLIs.
 */
const MCP = [process.execPath, path.resolve('test/fixtures/mock-mcp.mjs')];

interface Case {
  name: string;
  bin: string | undefined;
  /** A project with `offmcp` off and `onmcp` on in the CLI's own configuration, and that file. */
  make(port: number): { ctx: TestContext; config: string; engine(): Engine; cleanup(): void };
}

const opencode = (name: string, bin: string | undefined, v2: boolean): Case => ({
  name,
  bin,
  make(port) {
    const p = v2 ? makeOpencodeV2Project(port) : makeOpencodeProject(port);
    const config = path.join(p.dir, 'opencode.json');
    const json = JSON.parse(readFileSync(config, 'utf8')) as { mcp: Record<string, unknown> };
    const servers = { offmcp: { type: 'local', command: MCP, ...(v2 ? { disabled: true } : { enabled: false }) }, onmcp: { type: 'local', command: MCP } };
    json.mcp = v2 ? { servers } : servers;
    writeFileSync(config, JSON.stringify(json));
    const ctx = makeContext({ cwd: p.dir, env: p.env, settings: { 'opencode.path': bin } });
    return { ctx, config, engine: () => new OpencodeEngine(ctx), cleanup: () => (p.cleanup(), ctx.cleanup()) };
  },
});

const CASES: Case[] = [
  opencode('OpenCode 1', await findBin('opencode', 'OPENCODE_BIN'), false),
  opencode('OpenCode 2', await findBin('opencode2', 'OPENCODE2_BIN'), true),
  {
    name: 'Codex',
    bin: await findBin('codex', 'CODEX_BIN'),
    make() {
      const ctx = makeContext({ settings: { 'codex.path': process.env.CODEX_BIN } });
      const home = path.join(ctx.dir, 'codex-home');
      const project = path.join(ctx.dir, 'project');
      mkdirSync(home, { recursive: true });
      mkdirSync(project, { recursive: true });
      const config = path.join(home, 'config.toml');
      const server = (name: string, more = '') => `[mcp_servers.${name}]\ncommand = ${JSON.stringify(MCP[0])}\nargs = [${JSON.stringify(MCP[1])}]\n${more}`;
      writeFileSync(config, `${server('offmcp', 'enabled = false\n')}\n${server('onmcp')}`);
      Object.assign(ctx, { cwd: () => project, env: { ...process.env, CODEX_HOME: home } });
      return { ctx, config, engine: () => new CodexEngine(ctx), cleanup: () => ctx.cleanup() };
    },
  },
];

for (const c of CASES) {
  describe.skipIf(!c.bin)(`MCP switches with ${c.name}`, () => {
    let mock: { listen(): Promise<number>; close(): Promise<void> };
    let p: ReturnType<Case['make']>;
    let engine: Engine | undefined;
    const start = async () => {
      engine = p.engine();
      const status = await engine.start();
      expect(status.state, status.detail).toBe('ready');
      return engine;
    };
    const restart = async () => {
      await engine!.dispose();
      await sleep(300);
      return start();
    };
    const on = async () => {
      // OpenCode 2 reads its servers for a moment after it has started.
      for (let i = 0; i < 50; i++) {
        const list = await engine!.listMcp();
        if (list.length >= 2 && !list.some((s) => s.status === 'connecting')) return Object.fromEntries(list.map((s) => [s.name, s.enabled]));
        await sleep(200);
      }
      return Object.fromEntries((await engine!.listMcp()).map((s) => [s.name, s.enabled]));
    };

    beforeAll(async () => {
      mock = createMockLlm();
      p = c.make(await mock.listen());
      await start();
    }, 60_000);
    afterAll(async () => {
      await engine?.dispose();
      await mock?.close();
      await sleep(300);
      p?.cleanup();
    });

    it('keeps what was switched on and off after a restart, and follows the CLI\'s own file for the rest', async () => {
      const file = readFileSync(p.config, 'utf8');
      expect(await on()).toEqual({ offmcp: false, onmcp: true });
      await restart();
      expect(await on(), 'nothing was switched: as the file says').toEqual({ offmcp: false, onmcp: true });

      await engine!.setMcpEnabled('offmcp', true);
      expect(await on()).toEqual({ offmcp: true, onmcp: true });
      await restart();
      expect(await on(), 'switched on, after a restart').toEqual({ offmcp: true, onmcp: true });

      await engine!.setMcpEnabled('onmcp', false);
      await restart();
      expect(await on(), 'one on, one off, after a restart').toEqual({ offmcp: true, onmcp: false });

      await engine!.setMcpEnabled('offmcp', false);
      await engine!.setMcpEnabled('onmcp', true);
      await restart();
      expect(await on(), 'and back').toEqual({ offmcp: false, onmcp: true });
      expect(readFileSync(p.config, 'utf8'), "the user's own file is not written").toBe(file);
    }, 180_000);
  });
}
