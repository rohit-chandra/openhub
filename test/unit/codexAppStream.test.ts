import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { CodexAppTranslator } from '../../src/engines/cli/codexAppStream';
import { CodexSessionFiles, projectFiles, stampFiles } from '../../src/engines/cli/codexFiles';
import { CodexServer, serverKey } from '../../src/engines/cli/codexServer';
import type { TurnSink } from '../../src/engines/cli/claudeStream';

/** Notifications as `codex app-server` (0.179) sends them. */
const T = 'thread-1';
function setup(before?: ConstructorParameters<typeof CodexAppTranslator>[2]) {
  const log: string[] = [];
  const tools = new Map<string, Record<string, unknown>>();
  let usage: unknown;
  const sink: TurnSink = {
    text: (d) => void log.push(`text:${d}`),
    reasoning: (d) => void log.push(`think:${d}`),
    breakText: () => void log.push('break'),
    tool: (id, patch) => {
      log.push(`tool:${id}:${patch.status ?? ''}`);
      tools.set(id, { ...tools.get(id), ...Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined)) });
    },
    hasTool: (id) => tools.has(id),
    notice: (level, t) => void log.push(`${level}:${t}`),
    setUsage: (u) => (usage = u),
  };
  const t = new CodexAppTranslator(sink, T, before);
  t.turnId = 'turn-1';
  const on = (method: string, params: Record<string, unknown> = {}) => t.handle(method, { threadId: T, turnId: 'turn-1', ...params });
  return { t, on, log, tools, usage: () => usage };
}
const command = (status: string, more: Record<string, unknown> = {}) => ({ item: { type: 'commandExecution', id: 'c1', command: 'npm test', status, aggregatedOutput: null, exitCode: null, ...more } });
const end = { turn: { id: 'turn-1', status: 'completed', error: null } };
const tokens = (n: number) => ({ tokenUsage: { total: { inputTokens: 100 * n, cachedInputTokens: 20 * n, cacheWriteInputTokens: 0, outputTokens: 30 * n, reasoningOutputTokens: 10 * n } } });

describe('codex app-server notifications', () => {
  afterEach(() => vi.useRealTimers());

  it('passes text and thoughts on in pieces, and adds only what was missing at the end', () => {
    const { on, log } = setup();
    on('item/reasoning/summaryPartAdded', { itemId: 'r', summaryIndex: 0 });
    on('item/reasoning/summaryTextDelta', { itemId: 'r', delta: 'First' });
    on('item/reasoning/summaryPartAdded', { itemId: 'r', summaryIndex: 1 });
    on('item/reasoning/summaryTextDelta', { itemId: 'r', delta: 'Second' });
    on('item/completed', { item: { type: 'reasoning', id: 'r', summary: ['First', 'Second'], content: [] } });
    on('item/agentMessage/delta', { itemId: 'm', delta: 'Hel' });
    on('item/agentMessage/delta', { itemId: 'm', delta: 'lo' });
    on('item/completed', { item: { type: 'agentMessage', id: 'm', text: 'Hello!' } });
    expect(log).toEqual(['think:First', 'think:\n\n', 'think:Second', 'break', 'text:Hel', 'text:lo', 'text:!', 'break']);
  });

  it('shows a message whole when it came without pieces, also when an id is used twice', () => {
    const { on, log } = setup();
    for (const text of ['one', 'two']) on('item/completed', { item: { type: 'agentMessage', id: 'm', text } });
    expect(log).toEqual(['text:one', 'break', 'text:two', 'break']);
  });

  it('shows pictures it looked at, hooks, other tools and what an MCP server says it is doing', () => {
    const { on, tools } = setup();
    on('item/completed', { item: { type: 'imageView', id: 'v', path: '/work/design.png' } });
    on('item/completed', { item: { type: 'hookPrompt', id: 'h', fragments: [{ text: 'Use tabs.', hookRunId: 'r' }, { text: 'No emoji.', hookRunId: 'r' }] } });
    on('item/completed', { item: { type: 'dynamicToolCall', id: 'd', namespace: 'app', tool: 'lookup', arguments: {}, status: 'failed', success: false } });
    const mcp = { type: 'mcpToolCall', id: 'm', server: 'figma', tool: 'get_file', arguments: {}, status: 'inProgress' };
    on('item/started', { item: mcp });
    on('item/mcpToolCall/progress', { itemId: 'm', message: 'Reading frame 12 of 40' });
    expect(tools.get('v')).toMatchObject({ tool: 'view_image', title: '/work/design.png', status: 'completed' });
    expect(tools.get('h')).toMatchObject({ tool: 'hook', output: 'Use tabs.\n\nNo emoji.' });
    expect(tools.get('d')).toMatchObject({ tool: 'app.lookup', status: 'error' });
    expect(tools.get('m')).toMatchObject({ tool: 'figma › get_file', title: 'Reading frame 12 of 40', status: 'running' });
    on('item/completed', { item: { ...mcp, status: 'completed', result: { content: [{ type: 'text', text: 'ok' }] } } });
    expect(tools.get('m')).toMatchObject({ title: '', status: 'completed', output: 'ok' });
  });

  it('shows an agent that was interrupted as stopped', () => {
    const { on, tools } = setup();
    const call = (id: string, tool: string, more: object) => ({ item: { type: 'collabAgentToolCall', id, tool, status: 'completed', receiverThreadIds: ['a1'], agentsStates: {}, ...more } });
    on('item/completed', call('s', 'spawnAgent', { prompt: 'look around' }));
    on('item/completed', call('i', 'interruptAgent', { agentsStates: { a1: { status: 'interrupted', message: null } } }));
    expect(tools.get('s')).toMatchObject({ sub: { status: 'stopped' } });
  });

  it('names a step it does not know once, and nothing of what it holds', () => {
    const names: string[] = [];
    const t = new CodexAppTranslator({ text() {}, reasoning() {}, breakText() {}, tool() {}, hasTool: () => false, notice() {}, setUsage() {} }, T, undefined, (k) => names.push(k));
    t.turnId = 'turn-1';
    for (const id of ['1', '2']) t.handle('item/completed', { threadId: T, turnId: 'turn-1', item: { type: 'teleport', id, secret: 'x' } });
    for (const type of ['plan', 'contextCompaction', 'imageGeneration', 'subAgentActivity']) t.handle('item/completed', { threadId: T, turnId: 'turn-1', item: { type, id: type } });
    expect(names).toEqual(['teleport']);
  });

  it('does not cut a message in two when a background command reports during it', () => {
    const { on, log } = setup();
    on('item/started', command('inProgress'));
    on('item/agentMessage/delta', { itemId: 'm', delta: 'a' });
    on('item/completed', command('completed', { aggregatedOutput: 'ok', exitCode: 0 }));
    on('item/agentMessage/delta', { itemId: 'm', delta: 'b' });
    on('item/completed', { item: { type: 'agentMessage', id: 'm', text: 'ab' } });
    expect(log).toEqual(['tool:c1:running', 'text:a', 'text:b', 'break', 'tool:c1:completed']);
  });

  it('passes the output of a running command on a few times a second, and the complete one at its end', () => {
    vi.useFakeTimers();
    const { on, log, tools } = setup();
    on('item/started', command('inProgress'));
    for (let i = 0; i < 50; i++) on('item/commandExecution/outputDelta', { itemId: 'c1', delta: `${i}\n` });
    expect(log.length).toBe(2);
    vi.advanceTimersByTime(250);
    expect(log.length).toBe(3);
    expect(tools.get('c1')).toMatchObject({ status: 'running', title: 'npm test' });
    expect(String(tools.get('c1')!.output)).toContain('49\n');
    on('item/commandExecution/outputDelta', { itemId: 'c1', delta: 'late' });
    on('item/completed', command('failed', { aggregatedOutput: 'all of it', exitCode: 2 }));
    vi.advanceTimersByTime(1000);
    expect(tools.get('c1')).toMatchObject({ status: 'error', error: 'all of it\n(exit code 2)' });
    expect(log.at(-1)).toBe('tool:c1:error');
  });

  it('counts only this turn: what loading the conversation reported is where it starts from', () => {
    const { on, usage, t } = setup({ input: 5, cached: 0, cacheWrite: 0, output: 5, reasoning: 0 });
    on('thread/tokenUsage/updated', { turnId: 'older-turn', ...tokens(3) });
    on('thread/tokenUsage/updated', tokens(4));
    on('thread/tokenUsage/updated', tokens(5));
    on('turn/completed', end);
    expect(usage()).toEqual({ input: 160, cacheRead: 40, cacheWrite: 0, output: 40, reasoning: 20, cost: 0 });
    expect(t.totals).toMatchObject({ input: 500 });
  });

  it('counts a stopped reply as far as it got', () => {
    const { on, usage, t, tools } = setup({ input: 100, cached: 20, cacheWrite: 0, output: 30, reasoning: 10 });
    on('item/started', command('inProgress'));
    on('thread/tokenUsage/updated', tokens(2));
    on('turn/completed', { turn: { id: 'turn-1', status: 'interrupted', error: null } });
    expect(t.finished).toBe(true);
    expect(usage()).toMatchObject({ input: 80, cacheRead: 20, output: 20, reasoning: 10 });
    expect(tools.get('c1')).toMatchObject({ status: 'running' });
  });

  it('ignores other conversations, and knows the agents of this turn', () => {
    const { on, log, t } = setup();
    on('item/agentMessage/delta', { threadId: 'x', itemId: 'm', delta: 'not ours' });
    on('turn/completed', { threadId: 'x', ...end });
    on('turn/started', { threadId: 'x', turn: { id: 'tx', rootTurnId: 'somebody-else' } });
    expect(t.startedAgents).toBe(false);
    const spawn = (status: string, receivers: string[]) => ({ item: { type: 'collabAgentToolCall', id: 's', tool: 'spawnAgent', status, prompt: 'look around', receiverThreadIds: receivers, agentsStates: {} } });
    on('item/started', spawn('inProgress', []));
    on('item/completed', spawn('completed', ['a']));
    on('turn/started', { threadId: 'a', turn: { id: 'ta', rootTurnId: 'turn-1' } });
    expect(t.workingAgents()).toEqual([{ threadId: 'a', turnId: 'ta' }]);
    on('turn/completed', { threadId: 'a', turn: { id: 'ta' } });
    expect(t.workingAgents()).toEqual([]);
    expect(t.startedAgents).toBe(true);
    expect(t.finished).toBe(false);
    expect(log).toEqual(['tool:s:running', 'tool:s:completed']);
  });

  it('follows an agent to its end', () => {
    const { on, tools } = setup();
    on('item/completed', { item: { type: 'collabAgentToolCall', id: 's', tool: 'spawnAgent', status: 'completed', prompt: 'p', receiverThreadIds: ['a'], agentsStates: { a: { status: 'pendingInit' } } } });
    on('item/completed', { item: { type: 'collabAgentToolCall', id: 'w', tool: 'wait', status: 'completed', receiverThreadIds: ['a'], agentsStates: { a: { status: 'completed', message: 'found it' } } } });
    expect(tools.get('s')).toMatchObject({ tool: 'spawn_agent', sub: { status: 'completed', result: 'found it' } });
  });

  it('shows edits, MCP calls, searches and the plan like `codex exec` does', () => {
    const { on, tools } = setup();
    on('item/fileChange/patchUpdated', { itemId: 'e', changes: [{ path: 'a.ts', kind: { type: 'add' }, diff: '+x' }] });
    expect(tools.get('e')).toMatchObject({ tool: 'edit', title: 'a.ts', status: 'running' });
    on('item/completed', { item: { type: 'fileChange', id: 'e', status: 'completed', changes: [{ path: 'a.ts', kind: { type: 'add' }, diff: '+x' }, { path: 'b.ts', kind: { type: 'update', move_path: null }, diff: '' }] } });
    expect(tools.get('e')).toMatchObject({ status: 'completed', output: 'add a.ts\nupdate b.ts', input: { changes: [{ path: 'a.ts', kind: 'add' }, { path: 'b.ts', kind: 'update' }] } });
    on('item/completed', { item: { type: 'mcpToolCall', id: 'x', server: 'docs', tool: 'find', status: 'completed', arguments: { q: 1 }, result: { content: [{ type: 'text', text: 'hit' }], structuredContent: null }, error: null } });
    expect(tools.get('x')).toMatchObject({ tool: 'docs › find', output: 'hit' });
    on('item/completed', { item: { type: 'webSearch', id: 'q', query: 'codex' } });
    expect(tools.get('q')).toMatchObject({ tool: 'web_search', title: 'codex' });
    on('turn/plan/updated', { plan: [{ step: 'one', status: 'completed' }, { step: 'two', status: 'inProgress' }] });
    expect(tools.get('plan_turn-1')).toMatchObject({ tool: 'todo', title: '1/2 done', status: 'running', output: '[x] one\n[ ] two' });
    on('turn/completed', end);
    expect(tools.get('plan_turn-1')).toMatchObject({ status: 'completed' });
  });

  it('a retried connection is no error, a failed turn is; the same warning is shown once', () => {
    const a = setup();
    a.on('error', { willRetry: true, error: { message: 'Reconnecting... 1/5' } });
    a.on('warning', { message: 'careful' });
    a.on('warning', { message: 'careful' });
    a.on('turn/completed', end);
    expect(a.t.error).toBeUndefined();
    expect(a.log).toEqual(['warn:careful']);
    const b = setup();
    b.on('turn/completed', { turn: { id: 'turn-1', status: 'failed', error: { message: 'no credit' } } });
    expect(b.t.error).toBe('no credit');
  });
});

describe('the kept codex process', () => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-codex-'));
  afterEach(() => rmSync(path.join(dir, 'sessions'), { recursive: true, force: true }));

  it('is started again when anything it was started with changed', () => {
    const spec = { exe: 'codex', args: ['-c', 'sandbox_mode=read-only'], env: { A: '1', B: '2' }, cwd: '/p', stamp: 's' };
    expect(serverKey({ ...spec, env: { B: '2', A: '1' } })).toBe(serverKey(spec));
    for (const other of [{ exe: 'x' }, { args: [] }, { env: { A: '1' } }, { cwd: '/q' }, { stamp: 't' }]) expect(serverKey({ ...spec, ...other })).not.toBe(serverKey(spec));
  });

  it('ends after a while without a reply, not during one; a retired one ends after its last reply', async () => {
    // Stands in for the CLI: it answers every request and ends when its stdin does.
    const script = path.join(dir, 'app-server');
    writeFileSync(script, "require('readline').createInterface({input:process.stdin}).on('line',(l)=>{const m=JSON.parse(l);if(m.id!==undefined)process.stdout.write(JSON.stringify({id:m.id,result:{}})+'\\n')})");
    const start = (idleMs: number) => new CodexServer({ exe: process.execPath, args: [], env: process.env, cwd: dir, stamp: '' }, { version: '0', log: () => undefined, idleMs });
    const a = start(150);
    a.hold();
    await a.ready;
    await new Promise((r) => setTimeout(r, 400));
    expect(a.alive).toBe(true);
    a.release();
    await new Promise<void>((r) => a.onGone(() => r()));
    expect(a.alive).toBe(false);
    const b = start(60_000);
    b.hold();
    b.hold();
    await b.ready;
    b.retire();
    expect(b.usable).toBe(false);
    b.release();
    expect(b.alive).toBe(true);
    b.release();
    await new Promise<void>((r) => b.onGone(() => r()));
    await expect(b.request('thread/start', {})).rejects.toThrow(/exited/);
  }, 15_000);

  it('finds the file of a conversation by its id, and notices a changed config', async () => {
    const id = '01a29ba0-7cc3-7272-a506-1dca9cb17701';
    const files = new CodexSessionFiles(() => ({ CODEX_HOME: dir }));
    expect(await files.get(id)).toBeUndefined();
    const day = path.join(dir, 'sessions', '2026', '12', '21');
    mkdirSync(day, { recursive: true });
    const file = path.join(day, `rollout-2026-12-21T10-00-00-${id}.jsonl`);
    writeFileSync(file, '{}\n');
    expect(await files.get(id)).toMatchObject({ cliId: id, file, size: 3 });
    writeFileSync(file, '{}\n{}\n');
    expect((await files.get(id))!.size).toBe(6);
    const config = projectFiles(dir);
    expect(config[0]).toBe(path.join(dir, '.codex', 'config.toml'));
    const before = await stampFiles(config);
    mkdirSync(path.join(dir, '.codex'), { recursive: true });
    writeFileSync(config[0], 'a = 1');
    expect(await stampFiles(config)).not.toBe(before);
  });
});
