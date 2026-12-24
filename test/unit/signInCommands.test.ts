import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { describe, expect, it } from 'vitest';
import { LOGIN_HINT } from '../../src/engines/cli/codex';
import { codexMcpSwitch } from '../../src/engines/cli/codexMcp';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { makeContext } from '../helpers/context';

describe('signing in from a terminal', () => {
  it('opencode is started by the path OpenHub found when the terminal would not find it, quoted when it has a space', () => {
    const ctx = makeContext();
    const exe = path.join(ctx.dir, 'My Tools', 'opencode');
    mkdirSync(path.dirname(exe), { recursive: true });
    writeFileSync(exe, '');
    const engine = new OpencodeEngine(ctx);
    expect(engine.terminalExe()).toBe('opencode');
    (engine as unknown as { server: unknown }).server = { exe };
    expect(engine.terminalExe()).toBe(process.platform === 'win32' ? `& "${exe}"` : `"${exe}"`);
    ctx.env = { PATH: path.dirname(exe) };
    expect(engine.terminalExe(), 'on PATH: its name').toBe('opencode');
    ctx.cleanup();
  });

  it('"Use /login" is said for a refused sign-in only', () => {
    for (const text of ['Not logged in. Run `codex login`', 'unexpected status 401 Unauthorized', 'Your session expired. Please log in again.', 'authentication failed']) expect(LOGIN_HINT.test(text), text).toBe(true);
    for (const text of ['Error loading config.toml: invalid transport\nin `mcp_servers.codex_app`', 'Error loading config.toml: unknown field `auth_mode`, run codex login', 'connect ECONNREFUSED 127.0.0.1:4010', 'author not found']) expect(LOGIN_HINT.test(text), text).toBe(false);
  });

  it('a Codex server is switched where it is defined, or not at all', () => {
    const from = { config: new Set(['mine', 'both']), plugins: new Map([['codex_app', 'codex-app-tools@openai-bundled'], ['both', 'x@y']]) };
    expect(codexMcpSwitch('mine', false, from)).toBe('mcp_servers.mine.enabled=false');
    expect(codexMcpSwitch('both', true, from)).toBe('mcp_servers.both.enabled=true');
    expect(codexMcpSwitch('codex_app', false, from)).toBe('plugins.codex-app-tools@openai-bundled.mcp_servers.codex_app.enabled=false');
    expect(codexMcpSwitch('unknown', false, from)).toBeUndefined();
    expect(codexMcpSwitch('a b', false, from)).toBeUndefined();
  });
});
