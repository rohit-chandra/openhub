import { describe, expect, it } from 'vitest';
import { ARRIVALS, IDLES, LONG_AGENT_MS, LONG_COMMAND_MS, SCREEN_AFTER_MS, THINKS, actFor, better, crewFor, pickOf, saidTo, screenFor, toolAct, vary } from '../../src/shared/actTriggers';
import type { ActState } from '../../src/shared/actTriggers';
import { NO_AIDS } from '../../src/shared/aids';
import { ACT_NAMES, MOVE_NAMES, MOVE_SECONDS } from '../../src/shared/moveNames';
import { NO_REPLY_TOOLS } from '../../src/shared/replyTools';
import { agentTurn } from '../../src/shared/subagents';
import type { ChatMessage, ScheduledMessage, SubAgentRun, ToolPart } from '../../src/shared/types';
import type { TurnStatus } from '../../src/shared/turnStatus';

const NOW = 1_800_000_000_000;
const user = (id = 'u1'): ChatMessage => ({ id, sessionId: 's1', role: 'user', createdAt: NOW - 1000, parts: [{ id: `${id}p`, type: 'text', text: 'go' }] });
const reply = (parts: ChatMessage['parts'], extra: Partial<ChatMessage> = {}): ChatMessage => ({ id: 'a1', sessionId: 's1', role: 'assistant', createdAt: NOW - 500, parts, ...extra });
const sh = (callId: string, command: string, status: ToolPart['status'] = 'completed', output = ''): ToolPart => ({ id: `${callId}p`, type: 'tool', tool: 'bash', callId, status, input: { command }, output });
const agent = (n: number, status: SubAgentRun['status'], over: Partial<ToolPart> = {}): ToolPart => ({ id: `ag${n}`, type: 'tool', tool: 'Task', callId: `c${n}`, status: status === 'running' ? 'running' : 'completed', input: { description: `Job ${n}` }, sub: { status, description: `Job ${n}`, sessionId: `thread-${n}` }, ...over });
const state = (over: Partial<ActState> = {}): ActState => ({
  engine: 'claude-code', sessionId: 's1', messages: [user()], activity: 'busy', activityDetail: undefined, model: undefined,
  providers: [{ id: 'openai', name: 'OpenAI', connected: true, models: [{ providerId: 'openai', modelId: 'gpt-6', name: 'GPT-6' }] }],
  scheduled: [], steering: [], backgroundMarks: [], background: { tasks: [] }, permissions: [], questions: [], replyTools: NO_REPLY_TOOLS, aids: NO_AIDS, companionCue: undefined, ...over,
});
const turn = (parts: ToolPart[], over: Partial<ActState> = {}) => state({ messages: [user(), reply(parts)], ...over });

describe('messages to and from sub-agents', () => {
  const mail = (tool: string, input: unknown, status: ToolPart['status'] = 'completed'): ToolPart => ({ id: 'm', type: 'tool', tool, callId: 'm', status, input });
  const three = [agent(1, 'running'), agent(2, 'running'), agent(3, 'running')];

  it('flies a plane to the agent a Claude Code message is for, by its id, thread or task', () => {
    for (const to of ['thread-2', 'Job 2', 'ag2', 'c2']) {
      const call = actFor(turn([...three, mail('SendMessage', { to }, 'running')]), turn([...three, mail('SendMessage', { to })]));
      expect(call).toMatchObject({ move: 'plane', who: 'ag2' });
    }
  });
  it('and to the one Codex sends input to, or an opencode task goes on with', () => {
    expect(actFor(turn(three), turn([...three, mail('send_input', { to: ['thread-3'] })]))).toMatchObject({ move: 'plane', who: 'ag3' });
    const again: ToolPart = { ...mail('task', { task_id: 'thread-1' }), callId: 'c9' };
    expect(saidTo(again, agentTurn(turn(three).messages, true).agents)).toMatchObject({ id: 'ag1' });
  });
  it('sends one to each when the message is for all, and a letter to another session', () => {
    expect(actFor(turn(three), turn([...three, mail('SendMessage', { to: '*' })]))?.move).toBe('planeAll');
    expect(actFor(turn(three), turn([...three, mail('SendMessage', { to: 'uds:/tmp/x' })]))?.move).toBe('letterOut');
  });
  it('plays nothing for a message that did not arrive, or one an agent sent further down', () => {
    expect(actFor(turn(three), turn([...three, { ...mail('SendMessage', { to: 'ag1' }), status: 'error' }]))).toBeUndefined();
    expect(actFor(turn(three), turn([...three, { ...mail('SendMessage', { to: 'ag1' }), parentCallId: 'c1' }]))).toBeUndefined();
  });
  it('has the answer fly back while others work, a relay after three, and a high five after long work alone', () => {
    expect(actFor(turn(three), turn([agent(1, 'completed'), three[1], three[2]]))).toMatchObject({ move: 'planeBack', who: 'ag1' });
    const done = [1, 2, 3].map((n) => agent(n, 'completed'));
    expect(actFor(turn([done[0], done[1], three[2]]), turn(done))).toMatchObject({ move: 'relay', looks: [expect.any(Number), expect.any(Number), expect.any(Number)] });
    const long = { startedAt: NOW - LONG_AGENT_MS - 1, endedAt: NOW };
    expect(actFor(turn([agent(1, 'running', long)]), turn([agent(1, 'completed', long)]), NOW)?.move).toBe('highFive');
    expect(actFor(turn([agent(1, 'running')]), turn([agent(1, 'completed', { startedAt: NOW - 1000, endedAt: NOW })]), NOW)).toBeUndefined();
  });
  it('lists the helpers with their looks and how they ended, only with all moves on', () => {
    const s = turn([agent(1, 'running'), agent(2, 'completed'), agent(3, 'error')]);
    expect(crewFor(s, 'all').map((c) => c.state)).toEqual(['running', 'done', 'failed']);
    expect(new Set(crewFor(s, 'all').map((c) => c.look)).size).toBe(3);
    expect(crewFor({ ...s, activity: 'idle' }, undefined)[0].state).toBe('stopped');
    expect([crewFor(s, 'subtle'), crewFor(s, 'off')]).toEqual([[], []]);
  });
});

describe('what commands did', () => {
  const after = (first: ToolPart, second: ToolPart) => toolAct(second, [user(), reply([first, second])]);
  it('catches the bug only when tests that failed pass, also with the failure in an earlier turn', () => {
    const red = sh('t1', 'npx vitest run', 'completed', ' Tests  2 failed | 3 passed (5)'), green = sh('t2', 'npx vitest run', 'completed', ' Tests  5 passed (5)');
    expect(after(red, green)).toBe('bug');
    expect(toolAct(green, [user(), reply([red]), user('u2'), { ...reply([green]), id: 'a2' }])).toBe('bug');
    expect(after(green, { ...green, callId: 't3' })).toBeUndefined();
    expect(after(red, { ...red, callId: 't3' })).toBeUndefined();
    // Passed once since: that bug was caught before.
    expect(toolAct({ ...green, callId: 't9' }, [user(), reply([red, green, { ...green, callId: 't9' }])])).toBeUndefined();
  });
  it('puts out the fire when a build works again', () => {
    expect(after(sh('b1', 'npm run build', 'error'), sh('b2', 'npm run build'))).toBe('fire');
    expect(after(sh('b1', 'npm run build'), sh('b2', 'npm run build'))).toBeUndefined();
  });
  it('closes the branches when a conflict is committed or the rebase goes on', () => {
    const clash = sh('m1', 'git merge main', 'completed', 'CONFLICT (content): Merge conflict in a.ts\nAutomatic merge failed; fix conflicts and then commit the result.');
    expect(after(clash, sh('m2', 'git commit --no-edit', 'completed', '[main 1a] Merge'))).toBe('merge');
    expect(after(clash, sh('m2', 'git rebase --continue'))).toBe('merge');
    expect(after(sh('m1', 'git merge main'), sh('m2', 'git commit -m x', 'completed', '[main 1a] x'))).toBeUndefined();
  });
  it('knows releases and merged pull requests from plain pushes, and installs from builds', () => {
    for (const c of ['gh pr merge 12 --squash', 'npm publish', 'gh release create v1.0.0', 'git push origin --tags']) expect(toolAct(sh('r', c), []), c).toBe('rocket');
    expect(toolAct(sh('r', 'git push --tags', 'completed', ' ! [rejected]'), [])).toBeUndefined();
    expect(toolAct({ id: 'x', type: 'tool', tool: 'mcp__github__merge_pull_request', callId: 'x', status: 'completed' }, [])).toBe('rocket');
    for (const c of ['npm ci', 'pnpm add zod', 'pip install -r requirements.txt', 'cd app && yarn install', 'cargo add serde']) expect(toolAct(sh('i', c), []), c).toBe('install');
    for (const c of ['npm run dev', 'git push origin main', 'echo "npm install"x', 'ls']) expect(toolAct(sh('n', c), []), c).toBeUndefined();
  });
});

describe('the other moments', () => {
  it('sleeps at the plan limit, says no at a refusal, and does neither for any other error', () => {
    const end = (error: string) => actFor(state(), state({ activity: 'idle', messages: [user(), reply([], { error })] }), NOW);
    expect(end('You have hit your 5-hour limit. Resets 9pm.')).toMatchObject({ move: 'usageOut', until: expect.any(Number) });
    expect(end('Claude Code is unable to respond to this request, which appears to violate our Usage Policy')?.move).toBe('refuse');
    expect(end('fetch failed')).toBeUndefined();
  });
  it('calls while the engine tries again, and gets through when it does; a limit is no lost connection', () => {
    const retry = state({ activity: 'retry', activityDetail: 'Retrying (attempt 2): connection error' });
    expect(actFor(state(), retry)).toMatchObject({ move: 'offline', until: expect.any(Number) });
    expect(actFor(retry, state())).toMatchObject({ move: 'offline', from: expect.any(Number) });
    expect(actFor(state(), state({ activity: 'retry', activityDetail: 'Rate limit reached, retrying' }))).toBeUndefined();
  });
  it('holds up the sign once when something waits for the user', () => {
    const ask = state({ permissions: [{ id: 'p1' } as never] });
    expect(actFor(state(), ask)?.move).toBe('sign');
    expect(actFor(ask, state({ permissions: [{ id: 'p1' } as never, { id: 'p2' } as never] }))).toBeUndefined();
  });
  it('keeps a queued message, and hands it in when it is sent, not when it is taken back', () => {
    const m: ScheduledMessage = { id: 'q', engine: 'claude-code', sessionId: 's1', text: 'x', attachments: [], sendAt: NOW - 1, createdAt: NOW - 1 };
    const waits = state({ scheduled: [m] });
    expect(actFor(state(), waits, NOW)).toMatchObject({ move: 'queued', until: expect.any(Number) });
    expect(actFor(waits, state({ messages: [user(), reply([]), user('u2')] }), NOW)).toMatchObject({ move: 'queued', from: expect.any(Number) });
    expect(actFor(waits, state(), NOW)).toBeUndefined();
    expect(actFor(state(), state({ scheduled: [{ ...m, sendAt: NOW + 3600_000 }] }), NOW)).toBeUndefined();
    expect(actFor(state(), state({ scheduled: [{ ...m, sessionId: 'other' }] }), NOW)).toBeUndefined();
  });
  it('writes to the model that gives a second opinion, in its colour, and reads its answer', () => {
    const with_ = (status: string) => state({ replyTools: { ...NO_REPLY_TOOLS, opinions: [{ id: 'o', engine: 'claude-code', sessionId: 's1', turnId: 'u1', tokens: 1, status, model: 'gpt-6' } as never] } });
    expect(actFor(with_('ready'), with_('running'))).toEqual({ move: 'letterOut', color: '#10a37f' });
    expect(actFor(with_('running'), with_('done'))).toEqual({ move: 'letterIn', color: '#10a37f' });
    expect(actFor(with_('running'), with_('failed'))).toBeUndefined();
  });
  it('files a lesson, and shows a command that goes on in the background and how it ended', () => {
    const saved = { engine: 'claude-code' as const, sessionId: 's1', id: 'l1', all: false };
    expect(actFor(state(), state({ aids: { ...NO_AIDS, lessons: { ...NO_AIDS.lessons, saved } } }))?.move).toBe('memory');
    const task = { id: 'b', kind: 'command' as const, label: 'npm run dev', startedAt: NOW };
    const runs = state({ background: { tasks: [task] } });
    expect(actFor(state(), runs)).toMatchObject({ move: 'background', until: expect.any(Number) });
    const over = (more: object) => state({ backgroundMarks: [{ id: 'm', at: NOW, tasks: [{ ...task, endedAt: NOW, ...more }] }] });
    expect(actFor(runs, over({}))).toMatchObject({ move: 'background', from: expect.any(Number) });
    // The tick is for a command that ended well by itself.
    expect(actFor(runs, over({ failed: true }))).toBeUndefined();
    expect(actFor(runs, over({ stoppedBy: 'you' }))).toBeUndefined();
  });
  it('takes another session or engine as history, not news', () => {
    const next = turn([sh('r', 'npm publish')]);
    expect(actFor(state(), next)?.move).toBe('rocket');
    expect(actFor(state(), { ...next, sessionId: 's2' })).toBeUndefined();
    expect(actFor(state(), { ...next, engine: 'codex' })).toBeUndefined();
    expect(actFor(undefined, next)).toBeUndefined();
  });
  it('lets what says more win over the plain move, and varies some', () => {
    expect(better('victory', { move: 'bug' })).toEqual({ move: 'bug' });
    expect(better('commit', { move: 'install' })).toEqual({ move: 'commit' });
    expect(better(undefined, undefined)).toBeUndefined();
    expect([vary({ move: 'deepBreath' }, 0.1).move, vary({ move: 'deepBreath' }, 0.9).move]).toEqual(['compact', 'deepBreath']);
    expect(vary({ move: 'plane', who: 'a' }, 0.1)).toEqual({ move: 'call', who: 'a' });
    expect(vary({ move: 'commit' }, 0.1)).toEqual({ move: 'commit' });
    // No nightcap on top of a hat.
    expect([vary({ move: 'usageOut' }, 0.1).move, vary({ move: 'usageOut' }, 0.1, true).move]).toEqual(['nightcap', 'usageOut']);
  });
});

describe('while he works, thinks and waits', () => {
  const status = (kind: TurnStatus['kind'], ago: number): TurnStatus => ({ kind, key: 'k', since: NOW - ago, text: '', icon: 'spinner', timed: true });
  it('shows the kind of step after a while, not at once', () => {
    expect(screenFor(status('tool', SCREEN_AFTER_MS - 1), 'Bash', NOW)).toBeUndefined();
    const at = (tool: string) => screenFor(status('tool', SCREEN_AFTER_MS), tool, NOW);
    expect(['Bash', 'Edit', 'apply_patch', 'Read', 'grep', 'WebFetch', 'Task'].map(at)).toEqual(['scrTerminal', 'scrDiff', 'scrDiff', 'scrRead', 'scrRead', 'scrWeb', undefined]);
    expect(screenFor(status('tool', LONG_COMMAND_MS), 'Bash', NOW)).toBe('bigKeys');
    expect(screenFor(status('writing', SCREEN_AFTER_MS), undefined, NOW)).toBe('scrReply');
    expect(screenFor(status('thinking', 99_999), undefined, NOW)).toBeUndefined();
  });
  it('knows a long command by its start, and is quick on one made to be slow', () => {
    expect(toolAct(sh('r', `npm publish ${'x '.repeat(40_000)}`), [])).toBe('rocket');
    // The time does not grow with the command, whatever the computer: at most a few times a short one's.
    for (const part of ['gradle ', 'mvn x ', 'git push x ', './gradlew ']) {
      const took = (n: number) => {
        const from = performance.now();
        for (let i = 0; i < 5; i++) toolAct(sh('r', part.repeat(n)), []);
        return performance.now() - from;
      };
      took(500);
      expect(took(16_000), part).toBeLessThan(8 * took(1000) + 50);
    }
  }, 60_000);
  it('picks from a list, never the same twice, and nothing on a head with a hat', () => {
    for (const list of [IDLES, ARRIVALS, THINKS])
      for (const last of list)
        for (let d = 0; d <= 1; d += 0.05) {
          expect(pickOf(list, last, false, d)).not.toBe(last);
          expect(['music', 'leaf', 'buildUp', 'sproutIn', 'nightcap']).not.toContain(pickOf(list, last, true, d));
        }
  });
});

it('every name has a length of its own, and no two are the same', () => {
  const all = [...MOVE_NAMES, ...ACT_NAMES];
  expect(new Set(all).size).toBe(all.length);
  for (const n of all) expect(MOVE_SECONDS[n], n).toBeGreaterThan(0.5);
  expect(ACT_NAMES).toHaveLength(60);
});
