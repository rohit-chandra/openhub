import { describe, expect, it } from 'vitest';
import { GrokTranslator, grokAsk, grokTasks, grokUsage } from '../../src/engines/cli/grokStream';
import { grokTool } from '../../src/shared/grokTools';
import type { AssistantWriter } from '../../src/core/localEngine';

/** What a real Grok 1.0.122 sent, shortened. */
const S = 'session-1';
const update = (u: object) => ({ sessionId: S, update: u });
const tool = (name: string) => ({ 'x.ai/tool': { version: 1, name } });

function writer() {
  const tools = new Map<string, Record<string, unknown>>();
  const said: string[] = [];
  const out = { hasTool: (id: string) => tools.has(id), tool: (id: string, patch: object) => void tools.set(id, { ...tools.get(id), ...patch }), text: (t: string) => void said.push(t), reasoning: () => undefined } as unknown as AssistantWriter;
  return { t: new GrokTranslator(out, S), tools, said };
}

describe('Grok', () => {
  it('names tools as the chat does, and an MCP call after its server', () => {
    expect(grokTool('run_terminal_command', { variant: 'Bash', command: 'ls' })).toEqual({ tool: 'bash', input: { command: 'ls' } });
    expect(grokTool('use_tool', { tool_name: 'files__read_it', tool_input: { a: 1 } })).toEqual({ tool: 'mcp__files__read_it', input: { a: 1 } });
    expect(grokTool('something_new', undefined)).toEqual({ tool: 'something_new', input: {} });
  });

  it('counts what came from the cache once', () => {
    expect(grokUsage({ inputTokens: 120, outputTokens: 30, cachedReadTokens: 20, cacheCreationTokens: 0, reasoningTokens: 5 })).toMatchObject({ input: 100, cacheRead: 20, output: 30, reasoning: 5 });
    expect(grokUsage({})).toBeUndefined();
  });

  it('answers an approval with one of Grok’s own choices, never with its "always"', () => {
    const ask = grokAsk({ toolCall: { toolCallId: 'c', rawInput: { command: 'npm i' }, _meta: tool('run_terminal_command') }, options: [{ optionId: 'a', kind: 'allow_always' }, { optionId: 'o', kind: 'allow_once' }, { optionId: 'r', kind: 'reject_once' }] });
    expect(ask.request).toMatchObject({ kind: 'bash', detail: 'npm i', callId: 'c' });
    expect(ask.answer('always')).toEqual({ outcome: { outcome: 'selected', optionId: 'o' } });
    expect(ask.answer('reject')).toEqual({ outcome: { outcome: 'selected', optionId: 'r' } });
  });

  it('keeps the name of an MCP tool when a later word about the call has no input', () => {
    const { t, tools } = writer();
    t.handle('session/update', update({ sessionUpdate: 'tool_call', toolCallId: 'c', rawInput: { tool_name: 'files__read_it', tool_input: {} }, _meta: tool('use_tool') }));
    t.handle('session/update', update({ sessionUpdate: 'tool_call_update', toolCallId: 'c', status: 'completed', _meta: tool('use_tool') }));
    expect(tools.get('c')).toMatchObject({ tool: 'mcp__files__read_it', status: 'completed' });
  });

  it('a command that went behind the reply stays finished there, whatever it prints later', () => {
    const { t, tools } = writer();
    t.handle('session/update', update({ sessionUpdate: 'tool_call', toolCallId: 'c', rawInput: { command: 'serve' }, _meta: tool('run_terminal_command') }));
    t.handle('session/update', update({ sessionUpdate: 'tool_call_update', toolCallId: 'c', status: 'in_progress', _meta: tool('run_terminal_command') }));
    expect([...t.commands]).toEqual(['c']);
    t.handle('session/update', update({ sessionUpdate: 'tool_call_update', toolCallId: 'c', status: 'completed' }));
    t.handle('session/update', update({ sessionUpdate: 'tool_call_update', toolCallId: 'c', content: [], rawOutput: { type: 'Bash' } }));
    expect(tools.get('c')).toMatchObject({ status: 'completed' });
    expect(t.commands.size).toBe(0);
  });

  it('lists only the commands that still run', () => {
    const tasks = grokTasks([{ task_id: '1', command: 'serve', status: 'running', started_at: '2027-01-02T04:40:31.198927577+00:00' }, { task_id: '2', command: 'x', status: 'failed' }], new Map([['1', 'call']]));
    expect(tasks).toMatchObject([{ id: '1', command: 'serve', callId: 'call', canStop: true, startedAt: Date.UTC(2027, 0, 2, 4, 40, 31, 198) }]);
  });
});
