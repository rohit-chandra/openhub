import { describe, expect, it } from 'vitest';
import { LONG_STEP_MS, Speaker, approvalSaid, firstPart, questionSaid, replySaid, spokenText } from '../../webview/src/spoken';
import type { ViewState } from '../../src/shared/protocol';
import type { ChatMessage, Part, ToolPart } from '../../src/shared/types';

const text = (t: string): Part => ({ id: `t${t.length}`, type: 'text', text: t });
const tool = (callId: string, over: Partial<ToolPart> = {}): ToolPart => ({ id: `p_${callId}`, type: 'tool', tool: 'bash', callId, status: 'completed', input: { command: 'npm test' }, ...over });
const user = (id: string, t = 'go'): ChatMessage => ({ id, sessionId: 's', role: 'user', createdAt: 1, parts: [text(t)] });
const reply = (id: string, parts: Part[], over: Partial<ChatMessage> = {}): ChatMessage => ({ id, sessionId: 's', role: 'assistant', createdAt: 2, parts, ...over });
const state = (over: Partial<ViewState> = {}): ViewState => ({ engine: 'opencode', sessionId: 's', loading: false, activity: 'idle', messages: [], steered: [], canRetry: false, permissions: [], questions: [], backgroundMarks: [], plan: undefined, notice: undefined, folder: '/w', ...over }) as ViewState;
const said = (list: { text: string; now?: boolean }[]) => list.map((x) => (x.now ? `! ${x.text}` : x.text));

describe('Markdown as words', () => {
  it('drops the marks and keeps the words', () => {
    expect(spokenText('# Plan\n\nThe **total** is `42`, see [the *docs*](https://x.y/z).\n\n- one\n- [x] two\n1. three\n\n> quoted')).toBe('Plan. The total is 42, see the docs. one. two. 1. three. quoted.');
    expect(spokenText('Fix the **refund** job')).toBe('Fix the refund job');
    expect(spokenText('a snake_case_name and 2 * 3 * 4 stay')).toBe('a snake_case_name and 2 * 3 * 4 stay');
    expect(spokenText('注文を**確認**しました。')).toBe('注文を確認しました。');
  });
  it('names code, diagrams, charts and tables instead of reading them out', () => {
    expect(spokenText('Look:\n```ts\nconst a = 1;\n```\nand\n```mermaid\nflowchart LR\n```\n```openhub-chart\n{}\n```\n| a | b |\n|---|---|\n| 1 | 2 |\n\nDone')).toBe('Look: Code block. and Diagram. Chart. Table. Done');
    // A block that is not closed swallows the rest, as it does on screen.
    expect(spokenText('```\nrm -rf /')).toBe('Code block.');
    expect(spokenText('````md\n```\ninside\n```\n````\nafter')).toBe('Code block. after');
  });
  it('reads a short text whole and of a long one its first sentences', () => {
    expect(firstPart('Short.')).toEqual({ text: 'Short.', whole: true });
    const long = 'This is one sentence of the reply. '.repeat(40).trim();
    const first = firstPart(long);
    expect(first.whole).toBe(false);
    expect(first.text.length).toBeLessThanOrEqual(400);
    expect(first.text.endsWith('reply.')).toBe(true);
    const run = firstPart('word '.repeat(300).trim());
    expect(run.text).toMatch(/word…$/);
  });
});

describe('how a reply ended', () => {
  it('says the answer, not what was written on the way to it', () => {
    const messages = [user('u'), reply('a', [text('Let me look.'), tool('1')]), reply('b', [text('All 3 tests pass.')])];
    expect(replySaid({ messages, steered: [], canRetry: false }).text).toBe('Reply finished. All 3 tests pass.');
  });
  it('a steering message does not begin another turn', () => {
    const messages = [user('u'), reply('a', [text('First.')]), { ...user('u2'), steered: true }, reply('b', [text('Second.')])];
    expect(replySaid({ messages, steered: [], canRetry: false }).text).toBe('Reply finished. First. Second.');
  });
  it('an error interrupts, a stop does not', () => {
    expect(replySaid({ messages: [user('u'), reply('a', [text('Half')], { error: 'Rate limit reached' })], steered: [], canRetry: true })).toEqual({ text: 'The reply failed. Rate limit reached.', now: true });
    expect(replySaid({ messages: [user('u'), reply('a', [tool('1')])], steered: [], canRetry: true })).toEqual({ text: 'The reply stopped before it was finished.' });
    expect(replySaid({ messages: [user('u'), reply('a', [tool('1')])], steered: [], canRetry: false })).toEqual({ text: 'Reply finished.' });
  });
});

describe('what is asked', () => {
  it('an approval: the thing itself, and the keys for the one they answer', () => {
    const p = { id: 'p', sessionId: 's', kind: 'bash', title: 'Run a command', detail: 'npm publish\n --dry-run' };
    expect(approvalSaid(p, true)).toBe('Approval needed: Run a command. npm publish --dry-run. Alt+1 allows it once, Alt+3 denies it.');
    expect(approvalSaid(p, false)).not.toContain('Alt');
    expect(approvalSaid({ ...p, outside: { reason: 'It needs the network' } }, false)).toContain('It would run without the sandbox: It needs the network.');
    expect(approvalSaid({ ...p, danger: { rule: 'r', reason: 'It deletes everything' } }, true)).toBe('Dangerous command, approval needed: Run a command. npm publish --dry-run. It deletes everything. Alt+3 denies it.');
  });
  it('a question with its choices', () => {
    expect(questionSaid({ question: 'Which **database**?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] })).toBe('Question from the agent: Which database? Choose: Postgres, SQLite.');
    expect(questionSaid({ question: 'Name', options: [], multiple: true }, 1, 3)).toBe('Question 2 of 3: Name.');
  });
});

describe('Speaker', () => {
  it('a turn: once at its start, nothing while it streams, once at its end', () => {
    const s = new Speaker();
    expect(s.next(state({ messages: [user('u'), reply('old', [text('Old.')])] }))).toEqual([]);
    expect(said(s.next(state({ activity: 'busy', messages: [user('u2')] })))).toEqual(['Working.']);
    for (const t of ['The', 'The answer', 'The answer is']) expect(s.next(state({ activity: 'busy', messages: [user('u2'), reply('a', [text(t)])] }))).toEqual([]);
    expect(s.next(state({ messages: [user('u2'), reply('a', [text('The answer is')])] }))).toEqual([]);
    expect(s.settling).toBe(true);
    // The last words come after the engine said it was idle.
    expect(s.next(state({ messages: [user('u2'), reply('a', [text('The answer is 42.')])] }))).toEqual([]);
    expect(said(s.settle())).toEqual(['Reply finished. The answer is 42.']);
    expect(s.settle()).toEqual([]);
    expect(s.settling).toBe(false);
  });
  it('a queued message sent straight after: the reply before it is still told', () => {
    const s = new Speaker();
    s.next(state({ activity: 'busy', messages: [user('u')] }));
    s.next(state({ messages: [user('u'), reply('a', [text('One.')])] }));
    expect(said(s.next(state({ activity: 'busy', messages: [user('u'), reply('a', [text('One.')]), user('u2')] })))).toEqual(['Reply finished. One.', 'Working.']);
  });
  it('another conversation is not news, but what waits in it is asked', () => {
    const s = new Speaker();
    s.next(state({ activity: 'busy', messages: [user('u')] }));
    const p = { id: 'p1', sessionId: 't', kind: 'bash', title: 'Run npm test' };
    const other = state({ sessionId: 't', messages: [user('x'), reply('y', [text('Hello')])], permissions: [p], backgroundMarks: [{ id: 'm', at: 1, tasks: [{ id: 'k', label: 'old', startedAt: 0, endedAt: 1 }] }] });
    expect(said(s.next(other))).toEqual(['Approval needed: Run npm test. Alt+1 allows it once, Alt+3 denies it.']);
    expect(s.settling).toBe(false);
    expect(s.next({ ...other })).toEqual([]);
    // Back to the first one, and again here: asked before.
    s.next(state());
    expect(s.next(other)).toEqual([]);
  });
  it('a session that gets its id with its first message is the same one', () => {
    const s = new Speaker();
    s.next(state({ sessionId: undefined }));
    expect(said(s.next(state({ sessionId: undefined, activity: 'busy' })))).toEqual(['Working.']);
    s.next(state({ sessionId: 's', activity: 'busy', messages: [user('u')] }));
    s.next(state({ sessionId: 's', messages: [user('u'), reply('a', [text('Hi.')])] }));
    expect(said(s.settle())).toEqual(['Reply finished. Hi.']);
  });
  it('a long step: told once, when it has run for ten seconds', () => {
    const s = new Speaker();
    const busy = (p: ToolPart) => state({ activity: 'busy', messages: [user('u'), reply('a', [p])] });
    s.next(busy(tool('1', { status: 'running', startedAt: 1000 })));
    expect(s.long(3000)).toBe(LONG_STEP_MS - 2000);
    expect(s.long(1000 + LONG_STEP_MS)).toEqual({ text: 'Still running: npm test.' });
    s.next(busy(tool('1', { status: 'running', startedAt: 1000, output: 'more' })));
    expect(s.long(60_000)).toBeUndefined();
    // Waiting for the user's own answer is not a long step, nor is work an agent does.
    s.next({ ...busy(tool('2', { status: 'pending', startedAt: 1000 })), permissions: [{ id: 'p', sessionId: 's', kind: 'bash', title: 'x' }] });
    expect(s.long(60_000)).toBeUndefined();
    s.next(busy(tool('3', { status: 'running', startedAt: 1000, parentCallId: '1' })));
    expect(s.long(60_000)).toBeUndefined();
  });
  it('errors interrupt, and the same one is not told twice', () => {
    const s = new Speaker();
    s.next(state({ activity: 'busy', messages: [user('u')] }));
    const failed = state({ canRetry: true, messages: [user('u'), reply('a', [], { error: 'Invalid API key' })], notice: { level: 'error', text: 'Invalid API key', nonce: 1 } });
    expect(said(s.next(failed))).toEqual(['! Error: Invalid API key']);
    expect(said(s.settle())).toEqual(['! The reply failed.']);
    expect(s.next({ ...failed })).toEqual([]);
    expect(said(s.next({ ...failed, notice: { level: 'info', text: 'Saved', nonce: 2 } }))).toEqual(['Saved']);
  });
  it('tasks, commands and help that arrive', () => {
    const s = new Speaker();
    s.next(state());
    const task = { id: 'k', label: 'Tests', command: 'npm test', startedAt: 0, endedAt: 9 };
    expect(said(s.next(state({ backgroundMarks: [{ id: 'm', at: 9, tasks: [{ ...task, failed: true, exitCode: 1 }] }] })))).toEqual(['Background task failed: npm test, exit code 1.']);
    const shell = (status: 'running' | 'done') => reply('local_shell1', [], { shell: { command: 'ls', status, exitCode: 0, startedAt: 1, lines: 0, preview: [] } as never });
    expect(s.next(state({ messages: [shell('running')] }))).toEqual([]);
    expect(said(s.next(state({ messages: [shell('done')] })))).toEqual(['ls finished.']);
    expect(s.next(state({ messages: [shell('done')] }))).toEqual([]);
    expect(said(s.next(state({ messages: [shell('done'), reply('local_msg1', [text('**Commands**\n\n- /help')])] })))).toEqual(['Commands. /help.']);
  });
  it('a plan, once for every version', () => {
    const s = new Speaker();
    const plan = { engine: 'opencode', sessionId: 's', sessionTitle: '', source: '', text: '# Keep money in cents\n\n1. a', status: 'waiting', comments: [], revision: 1 } as unknown as NonNullable<ViewState['plan']>;
    const q = { id: 'q', sessionId: 's', questions: [], plan: { text: 'x' } };
    expect(said(s.next(state({ plan, questions: [q] })))).toEqual(['Plan waiting for you: Keep money in cents. Open it to read it, comment on it or approve it.']);
    expect(s.next(state({ plan: { ...plan, comments: [{} as never] } }))).toEqual([]);
    expect(s.next(state({ plan: { ...plan, revision: 2, status: 'revising' } }))).toEqual([]);
    expect(s.next(state({ plan: { ...plan, revision: 2 } }))).toHaveLength(1);
  });
});
