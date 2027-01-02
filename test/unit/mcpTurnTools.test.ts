import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { McpManager } from '../../src/mcp/manager';
import type { McpServerConfig } from '../../src/mcp/manager';
import { MissingNotices } from '../../src/mcp/turnTools';

const fixture = (f: string) => path.resolve('test/fixtures', f);
const ready: McpServerConfig = { command: process.execPath, args: [fixture('mock-mcp.mjs')] };
const slow = (ms: number): McpServerConfig => ({ command: process.execPath, args: [fixture('slow-mcp.mjs')], env: { SLOW_MCP_MS: String(ms) } });
/** Starts and never answers. */
const hangs: McpServerConfig = { command: process.execPath, args: ['-e', 'setTimeout(() => {}, 15_000)'] };

describe('MCP servers and a message that is sent', () => {
  let mcp: McpManager | undefined;
  afterEach(async () => {
    // A server that hangs is still being waited for: its process goes with the test's.
    await Promise.race([mcp?.dispose(), new Promise((r) => setTimeout(r, 500))]);
  });
  const manager = (servers: Record<string, McpServerConfig>) => {
    const log = { debug() {}, info() {}, warn() {}, error() {} };
    return (mcp = new McpManager({ log, cwd: () => process.cwd(), readConfig: () => servers, writeEnabled: async () => undefined }));
  };
  const servers = (tools: { server: string }[]) => [...new Set(tools.map((t) => t.server))];
  const timed = async <T>(job: Promise<T>): Promise<[T, number]> => {
    const at = Date.now();
    return [await job, Date.now() - at];
  };

  it('goes on with the servers that are ready after a short wait, and not again with the next message', async () => {
    const m = manager({ good: ready, stuck: hangs });
    await expect.poll(() => (void m.sync(), m.list().find((s) => s.name === 'good')?.status), { timeout: 10_000 }).toBe('connected');
    m.readyWaitMs = 400;
    const [first, ms] = await timed(m.toolsForTurn());
    expect(servers(first.list)).toEqual(['good']);
    expect(first.missing).toEqual([{ name: 'stuck', starting: true, error: undefined }]);
    expect(ms).toBeGreaterThanOrEqual(390);
    expect(ms).toBeLessThan(3000);
    const [second, again] = await timed(m.toolsForTurn());
    expect(servers(second.list)).toEqual(['good']);
    expect(again).toBeLessThan(200);
  }, 20_000);

  it('waits for a server that starts in time, and adds a later one to the reply that is running', async () => {
    const m = manager({ good: ready, late: slow(1200) });
    m.readyWaitMs = 10_000;
    expect(servers((await m.toolsForTurn()).list)).toEqual(['good', 'late']);
    await m.dispose();
    const n = manager({ late: slow(1200) });
    n.readyWaitMs = 100;
    const turn = await n.toolsForTurn();
    expect(turn.list).toEqual([]);
    expect(turn.refresh()).toEqual([]);
    await expect.poll(() => turn.refresh(), { timeout: 10_000 }).toEqual(['late']);
    expect(turn.get('late__add')).toMatchObject({ server: 'late', tool: 'add' });
    expect(turn.refresh()).toEqual([]);
  }, 30_000);

  it('keeps the tools of a conversation in the order it had them, whichever server comes up first', async () => {
    const fast = { a: ready, late: slow(1000) };
    const m = manager({ late: fast.late, a: fast.a });
    m.readyWaitMs = 100;
    await expect.poll(() => (void m.sync(), m.list().find((s) => s.name === 'a')?.status), { timeout: 10_000 }).toBe('connected');
    const first = await m.toolsForTurn('chat');
    expect(servers(first.list)).toEqual(['a']);
    await expect.poll(() => first.refresh(), { timeout: 10_000 }).toEqual(['late']);
    const names = first.list.map((t) => t.name);
    expect(servers(first.list)).toEqual(['a', 'late']);
    // The settings name `late` first, and a new conversation gets them so; this one keeps its own.
    expect((await m.toolsForTurn('chat')).list.map((t) => t.name)).toEqual(names);
    expect(servers((await m.toolsForTurn('another')).list)).toEqual(['late', 'a']);
  }, 30_000);

  it('names a server that cannot start', async () => {
    const m = manager({ broken: { command: path.resolve('no-such-program') } });
    const turn = await m.toolsForTurn();
    expect(turn.missing).toMatchObject([{ name: 'broken', starting: false }]);
    expect(turn.missing[0].error).toBeTruthy();
  });
});

describe('MissingNotices', () => {
  it('tells each conversation once, and again when something changed', () => {
    const n = new MissingNotices();
    const starting = [{ name: 'jira', starting: true }];
    expect(n.text('a', starting)).toBe('The MCP server "jira" is still starting, so this reply begins without its tools. They are added as soon as it is ready.');
    expect(n.text('a', starting)).toBeUndefined();
    expect(n.text('b', starting)).toBeDefined();
    expect(n.text('a', [{ name: 'jira', starting: false, error: 'spawn ENOENT' }])).toBe('The MCP server "jira" is not available, so its tools are missing here (spawn ENOENT). See /mcp.');
    expect(n.text('a', [])).toBeUndefined();
    expect(n.text('a', [{ name: 'x', starting: false }, { name: 'y', starting: false }])).toMatch(/^The MCP servers "x" and "y" are not available, so their tools are missing here\./);
  });
});
