import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { opencodeConfigFiles, setInOpencodeServer } from '../../src/core/mcpInstall';
import { mapV2Mcp } from '../../src/engines/opencode/mappingV2';
import { mcpProblem } from '../../src/shared/mcpHelp';
import type { McpServerInfo } from '../../src/shared/types';

const server = (o: Partial<McpServerInfo>): McpServerInfo => ({ name: 'x', status: 'failed', enabled: true, canToggle: true, source: '~/.claude.json', ...o }) as McpServerInfo;

describe('what a server that does not work needs', () => {
  it.each([
    [{ status: 'needs_auth' }, 'signIn', /Sign in to use it/],
    [{ error: 'spawn headroom ENOENT' }, 'retry', /The program headroom was not found/],
    [{ error: 'NotFound: ChildProcess.spawn (uvx serena)' }, 'retry', /was not found/],
    [{ error: 'Executable not found in $PATH: "uvx"' }, 'retry', /The program uvx was not found/],
    [{ error: 'program not found' }, 'retry', /Its program was not found/],
    [{ error: 'HTTP 401 Unauthorized' }, 'retry', /refused the token/],
    [{ error: 'request timed out' }, 'retry', /did not answer in time/],
    [{ error: 'connect ECONNREFUSED 127.0.0.1:9' }, 'retry', /cannot be reached/],
    [{ error: 'MCP error -32000: Connection closed' }, 'retry', /stopped while it was starting/],
    [{ fix: '"protocol": "2026-07-28"', error: 'x' }, 'fix', /protocol/],
    [{}, 'retry', /could not be connected/],
  ] as const)('%j', (o, action, text) => {
    const p = mcpProblem(server(o as Partial<McpServerInfo>))!;
    expect(p.action).toBe(action);
    expect(p.text).toMatch(text);
  });
  it('is quiet about one that works or is switched off', () => {
    expect(mcpProblem(server({ status: 'connected' }))).toBeUndefined();
    expect(mcpProblem(server({ status: 'needs_auth', enabled: false }))).toBeUndefined();
  });
});

describe('the protocol of a slow server in opencode 2', () => {
  // The words opencode 2.6.7 reported for Serena 2.1.0.
  const error = 'connection is serving the 2026-07-28 protocol; the initialize handshake is not accepted (the server supports 2026-07-28). Set "protocol" for this server in its configuration.';
  let dir = '';
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
  it('is read from the error, and offered as a fix only then', () => {
    const [a, b] = mapV2Mcp([{ name: 'a', status: { status: 'failed', error } }, { name: 'b', status: { status: 'failed', error: 'exited' } }]);
    expect(a.fix).toBe('"protocol": "2026-07-28"');
    expect(b.fix).toBeUndefined();
  });
  it('goes into the file that sets the server up, and leaves the rest of it as it was', async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'openhub-fix-'));
    const file = path.join(dir, 'opencode.json');
    writeFileSync(file, '{\n  // mine\n  "model": "a/b",\n  "mcp": {\n    "serena": { "type": "local", "command": ["uvx", "serena"] }\n  }\n}\n');
    const files = opencodeConfigFiles({ HOME: path.join(dir, 'home'), USERPROFILE: path.join(dir, 'home') }, dir);
    expect(await setInOpencodeServer('serena', 'protocol', '2026-07-28', files)).toBe(file);
    const text = readFileSync(file, 'utf8');
    expect(text).toContain('// mine');
    expect(text).toContain('"model": "a/b"');
    expect(text).toMatch(/"protocol": "2026-07-28"/);
    expect(await setInOpencodeServer('other', 'protocol', 'x', files)).toBeUndefined();
    expect(readFileSync(file, 'utf8')).toBe(text);
  });
});
