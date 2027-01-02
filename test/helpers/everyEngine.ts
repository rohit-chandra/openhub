import { mkdtempSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { McpManager } from '../../src/mcp/manager';
import type { EngineId } from '../../src/shared/types';
import { RIGS } from './backgroundRigs';
import type { Mock, Rig } from './backgroundRigs';
import { findBin, makeContext, sleep } from './context';
import { makeOpencodeProject } from './opencodeProject';

/** Every engine that runs without an editor, with its real CLI (or the built-in one) on the mock model. */
const opencodeBin = await findBin('opencode', 'OPENCODE_BIN');
export const EVERY_ENGINE: { name: string; id: EngineId; bin: string | undefined; make(mock: Mock, port: number): Promise<Omit<Rig, 'shell'> & Partial<Pick<Rig, 'shell'>>> }[] = [
  ...RIGS.map((r) => ({ name: r.name, bin: r.bin, id: (r.name === 'Claude Code' ? 'claude-code' : r.name === 'Codex' ? 'codex' : r.name === 'Grok' ? 'grok' : 'opencode') as EngineId, make: r.make })),
  {
    name: 'OpenCode 1',
    id: 'opencode',
    bin: opencodeBin,
    async make(_mock, port) {
      const project = makeOpencodeProject(port);
      const ctx = makeContext({ cwd: project.dir, env: project.env, settings: { 'opencode.path': opencodeBin, approvals: 'auto' } });
      const engine = new OpencodeEngine(ctx);
      await engine.start();
      return { engine, ctx, model: { providerId: 'mock', modelId: 'mock-small' }, shell: (command) => `[[tool:bash ${JSON.stringify({ command, description: 'run it' })}]]`, close: async () => (await engine.dispose(), await sleep(300), project.cleanup(), ctx.cleanup()) };
    },
  },
  {
    name: 'Direct BYOK',
    id: 'direct',
    bin: 'built in',
    async make(_mock, port) {
      const ctx = makeContext({ cwd: mkdtempSync(path.join(os.tmpdir(), 'oh-keys-')), settings: { approvals: 'auto', providers: [{ id: 'mockoai', name: 'Mock', type: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1` }] } });
      await ctx.secrets.set(secretKeyFor('mockoai'), 'k');
      const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
      const engine = new DirectEngine(ctx, mcp);
      return { engine, ctx, model: { providerId: 'mockoai', modelId: 'mock-small' }, close: async () => (await engine.dispose(), await mcp.dispose(), ctx.cleanup()) };
    },
  },
];
