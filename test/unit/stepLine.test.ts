import { describe, expect, it } from 'vitest';
import { LiveOutput } from '../../src/engines/opencode/liveOutput';
import { stepLine } from '../../src/shared/stepLine';
import type { ToolPart } from '../../src/shared/types';

let n = 0;
const call = (tool: string, input: unknown, over: Partial<ToolPart> = {}): ToolPart => ({ id: `p${++n}`, type: 'tool', tool, callId: `c${n}`, status: 'running', input, ...over });
const line = (p: ToolPart, before: ToolPart[] = []) => stepLine(p, [...before, p], '/work/app');

describe('stepLine', () => {
  it('names commands by what they are for', () => {
    expect(line(call('Bash', { command: 'npm test -- login' }))).toEqual({ text: 'Running tests', code: 'npm test -- login' });
    expect(line(call('bash', { command: 'cd api && pytest -q' })).text).toBe('Running tests');
    expect(line(call('bash', { command: 'npm ci' })).text).toBe('Installing packages');
    expect(line(call('bash', { command: 'npm run build' })).text).toBe('Building');
    expect(line(call('bash', { command: 'git status' }))).toEqual({ text: 'Running', code: 'git status' });
    expect(line(call('shell', { command: `echo ${'x'.repeat(200)}` })).code).toHaveLength(60);
  });

  it('counts files read and changes made so far, and only those', () => {
    const read = (f: string, status: ToolPart['status'] = 'completed') => call('read', { filePath: `/work/app/src/${f}` }, { status });
    expect(line(read('a.ts', 'running'))).toEqual({ text: 'Reading', code: 'a.ts' });
    // The same file twice is one file; an agent's own reads are not the reply's.
    expect(line(read('c.ts', 'running'), [read('a.ts'), read('b.ts'), read('a.ts'), { ...read('z.ts'), parentCallId: 'x' }])).toEqual({ text: 'Reading files', detail: '3 files so far' });
    const edit = (f: string, status: ToolPart['status'] = 'completed') => call('Edit', { file_path: `/work/app/test/${f}` }, { status });
    expect(line(edit('login.test.ts', 'running'))).toEqual({ text: 'Editing', code: 'login.test.ts', detail: undefined });
    expect(line(edit('login.test.ts', 'running'), [edit('login.test.ts'), edit('login.test.ts', 'error'), edit('other.ts')])).toEqual({ text: 'Editing', code: 'login.test.ts', detail: '2 changes' });
  });

  it('has words for the other steps', () => {
    expect(line(call('grep', undefined))).toEqual({ text: 'Searching the project', code: undefined });
    expect(line(call('WebSearch', { query: 'x' }))).toEqual({ text: 'Searching the web' });
    expect(line(call('webfetch', { url: 'https://example.com/a' }))).toEqual({ text: 'Reading a web page', code: 'example.com/a' });
    expect(line(call('mcp__docs__find', {}))).toEqual({ text: 'Running docs › find' });
    expect(line(call('task', {}, { sub: { status: 'running', description: 'Check the changelog' } }))).toEqual({ text: 'Running an agent', detail: 'Check the changelog' });
  });
});

describe('LiveOutput (opencode)', () => {
  it('knows when a running command last printed something, and claims nothing without output reports', () => {
    const live = new LiveOutput();
    expect(live.note('a', 'running', undefined, 1000)).toBeUndefined();
    expect(live.note('a', 'running', { output: '' }, 1000)).toEqual({});
    expect(live.note('a', 'running', { output: 'one\n' }, 2000)).toEqual({ outputAt: 2000 });
    expect(live.note('a', 'running', { output: 'one\n' }, 5000)).toEqual({ outputAt: 2000 });
    expect(live.note('a', 'running', { output: 'one\ntwo\n' }, 6000)).toEqual({ outputAt: 6000 });
    expect(live.note('a', 'completed', { output: 'one\ntwo\n' }, 7000)).toBeUndefined();
  });
});
