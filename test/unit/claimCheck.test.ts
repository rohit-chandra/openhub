import { describe, expect, it } from 'vitest';
import { noteText } from '../../src/shared/agentNote';
import { checksIn } from '../../src/shared/checkCommands';
import { claimButton, claimFinding, claimNote, claimRequest, claimTitle } from '../../src/shared/claimCheck';
import type { OwnRun } from '../../src/shared/claimCheck';
import { mapPart } from '../../src/engines/opencode/mapping';
import type { ChatMessage, Part, ToolPart } from '../../src/shared/types';

let n = 0;
const at = () => 1_700_000_000_000 + ++n * 1000;
const tool = (name: string, over: Partial<ToolPart> = {}): ToolPart => ({ id: `p${++n}`, type: 'tool', tool: name, callId: `c${n}`, status: 'completed', output: '', ...over });
const run = (command: string, output = '', over: Partial<ToolPart> = {}) => tool('Bash', { input: { command }, output, ...over });
const broke = (command: string, error = 'Exit code 1') => run(command, undefined, { status: 'error', output: undefined, error });
const edit = (file = 'src/refund.ts', over: Partial<ToolPart> = {}) => tool('Edit', { input: { file_path: file }, output: 'ok', ...over });
const say = (text: string): Part => ({ id: `t${++n}`, type: 'text', text });
const user = (text = 'Give refunds a limit', parts: Part[] = []): ChatMessage => ({ id: `u${++n}`, sessionId: 's', role: 'user', createdAt: at(), parts: [say(text), ...parts] });
const bot = (...parts: Part[]): ChatMessage => ({ id: `a${++n}`, sessionId: 's', role: 'assistant', createdAt: at(), completedAt: at(), parts });
const PASS = 'Done. All 214 tests pass.';
const look = (messages: ChatMessage[], own?: OwnRun[], folder = '/work/app') => claimFinding(messages, () => false, { folder, own });
const why = (...parts: Part[]) => look([user(), bot(...parts, say(PASS))])?.why;

describe('which checks a command runs', () => {
  it.each([
    ['npm test', ['Test']],
    ['cd app && npx vitest run test/a.test.ts 2>&1 | tail -20', ['Test']],
    ['CI=1 pnpm run test:unit -- --bail', ['Test']],
    ['python -m unittest', ['Test']],
    ['node --test test/', ['Test']],
    ['npm run lint -- --fix', ['Lint']],
    ['uv run ruff check .', ['Lint']],
    ['npx tsc --noEmit', ['Types']],
    ['yarn typecheck', ['Types']],
    ['vite build', ['Build']],
    ['npm run build && npm test', ['Test', 'Build']],
    ["bash -lc 'npm test'", ['Test']],
  ])('%s', (command, kinds) => expect(checksIn(command).kinds).toEqual(kinds));

  it.each(['ls -la && git status', 'cat package.json | grep vitest', 'npm install vitest', 'npx vitest --version', 'rm -rf dist; mkdir dist', 'git diff HEAD~1', "cat > src/a.ts <<'EOF'\nnpm test\nEOF", 'echo "npm test"'])('none: %s', (command) => expect(checksIn(command)).toEqual({ kinds: [], maybe: [] }));

  it.each(['./scripts/verify.sh', 'make', 'npm run check', 'bash ci.sh', 'node scripts/all.js', 'git commit -m "x"', 'git push', 'docker compose run app', '$(cat cmd)'])('may be any: %s', (command) => {
    const c = checksIn(command);
    expect(c.kinds).toEqual([]);
    expect(c.maybe).toHaveLength(4);
  });
  it('a script may do more than its name says, a runner does not', () => {
    expect(checksIn('npm test').maybe).toEqual(['Types', 'Build', 'Lint']);
    expect(checksIn('npx vitest run').maybe).toEqual([]);
  });
});

describe('a claim against the steps', () => {
  it('no such command ran: says so with its words, the steps and the last run', () => {
    const f = look([user(), bot(edit(), broke('npm test', 'Exit code 1\n      Tests  2 failed | 212 passed (214)'), say('Two tests fail.')), user('why'), bot(say('The limit is off by one.')), user('fix it'), bot(edit(), say('Refunds over 40 euros are refused. I ran the test suite and **all 214 tests pass**.'))])!;
    expect(f).toMatchObject({ kind: 'Test', why: 'none', words: 'all 214 tests pass', more: [] });
    expect(f.detail).toBe('Steps in this reply\n  Edit  src/refund.ts\n\nLast test run\n  npm test, 2 replies ago\n  212 passed, 2 failed');
    expect([claimTitle(f), claimNote(f), claimButton(f.kind)]).toEqual(['No test ran in this reply', 'It says “all 214 tests pass”.', 'Run tests']);
  });
  it('the last run failed', () => {
    expect(why(edit(), broke('npm test'))).toBe('failed');
    expect(why(run('npm test', 'ok'), broke('npm test'))).toBe('failed');
    expect(why(broke('npm test'), edit(), run('npm test', '214 passed')), 'then it passed').toBeUndefined();
    expect(why(run('npm test 2>&1 | tail -5', '      Tests  2 failed | 212 passed (214)')), 'the pipe hid the exit code').toBe('failed');
    expect(why(tool('shell', { input: { command: 'npm test' }, status: 'error', error: 'x\n(exit code 1)' })), 'as Codex says it').toBe('failed');
    expect(look([user(), bot(broke("/bin/bash -lc 'npm test'"), say(PASS))])!.detail).toContain('Ran   npm test: failed');
    const pwsh = '"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -Command \'npm test\'';
    expect(look([user(), bot(broke(pwsh), say(PASS))])!.detail).toContain('Ran   npm test: failed');
    expect(why(run(pwsh, '214 passed'), edit())).toBe('stale');
  });
  it('OpenCode 1 reports a failed command as completed, with its exit code beside the output', () => {
    const part = (exit: number) => mapPart({ id: 'x', type: 'tool', tool: 'bash', callID: 'c', state: { status: 'completed', input: { command: 'npm test' }, output: 'no count here', metadata: { exit } } } as never)!;
    expect(why(part(1))).toBe('failed');
    expect(why(part(0))).toBeUndefined();
  });
  it('code was edited after the last run', () => {
    expect(why(edit(), run('npm test', '214 passed'), edit())).toBe('stale');
    expect(why(run('npm test', '214 passed'), edit('README.md'), edit('package.json'), edit('.github/workflows/ci.yml')), 'no code').toBeUndefined();
    expect(why(run('npm test', '214 passed'), edit('/tmp/scratch.ts')), 'not of the project').toBeUndefined();
    expect(why(run('npm test', '214 passed'), edit('/work/app/src/a.ts'))).toBe('stale');
    expect(why(run('npm test', '214 passed'), edit('src/a.ts', { status: 'error', error: 'no match' })), 'it was not made').toBeUndefined();
    expect(why(run('npm test', '', { startedAt: 2000, endedAt: 3000 }), edit('src/a.ts', { startedAt: 1000, endedAt: 1500 })), 'made before, told after').toBeUndefined();
    expect(look([user(), bot(run('npm test'), edit(), say('I ran the tests.'))]), 'that they ran is true').toBeUndefined();
  });
  it('says nothing when it is not certain', () => {
    for (const p of [run('npm test', '214 passed'), run('./verify.sh'), run('npm run check'), tool('mcp__ci__run_tests'), tool('ci › run'), run('npm test', '', { status: 'running' }), run('npm test', 'Command running in background with ID: b1'), run('npm test', '', { input: { command: 'npm test', run_in_background: true } }), tool('BashOutput', { input: { bash_id: 'b1' } }), run('npm run build && npm test', undefined, { status: 'error', error: 'Exit code 1' }), broke('npm test', 'The operation was aborted')]) expect(why(edit(), p), JSON.stringify(p.input ?? p.tool)).toBeUndefined();
  });
  it('a command that was denied did not run', () => {
    expect(why(run('npm test', undefined, { status: 'error', error: 'The user denied this' }))).toBe('none');
  });
  it('a sub-agent that ran them, or may have, counts', () => {
    const sub = (over: object, more: Partial<ToolPart> = {}) => tool('Task', { sub: { status: 'completed', ...over }, ...more });
    expect(why(sub({ tools: [{ tool: 'bash', title: 'npm test', status: 'completed' }], toolCount: 1 }))).toBeUndefined();
    expect(why(sub({})), 'its steps are not known').toBeUndefined();
    expect(why(sub({ tools: [{ tool: 'read', title: 'a.ts', status: 'completed' }], toolCount: 40 })), 'only the latest are kept').toBeUndefined();
    expect(why(sub({ tools: [{ tool: 'bash', title: 'Check everything', status: 'completed' }], toolCount: 1 })), 'a description').toBeUndefined();
    expect(why(sub({ tools: [{ tool: 'read', title: 'a.ts', status: 'completed' }, { tool: 'bash', title: 'git log', status: 'completed' }], toolCount: 2 })), 'it only read').toBe('none');
    const task = sub({ toolCount: 1 });
    expect(why(task, run('npm test', 'ok', { parentCallId: task.callId }))).toBeUndefined();
    expect(why(task, run('ls', '', { parentCallId: task.callId }))).toBe('none');
  });
  it('an earlier run bears it out while no code changed since', () => {
    const before = [user(), bot(edit(), run('npm test', '214 passed'), say(PASS))];
    expect(look([...before, user('commit it'), bot(say('Committed. All tests pass.'))])).toBeUndefined();
    expect(look([...before, user('one more'), bot(edit(), say(PASS))])).toMatchObject({ why: 'none' });
    const edited = [user(), bot(edit(), say('Done.'))];
    const own: OwnRun[] = [{ kind: 'Test', command: 'npm test', at: at(), passed: true }];
    expect(look([...edited, user('and?'), bot(say(PASS))], own), 'OpenHub ran them').toBeUndefined();
  });
  it('what the user ran or wrote is theirs', () => {
    const shell: ChatMessage = { ...user(''), shell: { id: 'x', command: 'npm test', cwd: '/work/app', status: 'done', exitCode: 0, startedAt: 1, lines: 1, preview: [] } as unknown as ChatMessage['shell'] };
    expect(look([shell, user(), bot(say(PASS))])).toBeUndefined();
    expect(look([user('npm test printed: 214 passed. What does it mean?'), bot(say('All 214 tests pass, so the change is safe.'))])).toBeUndefined();
    expect(look([user('what is this?', [{ id: 'f', type: 'file', filename: 'npm test · exit 0 · 40 lines', mime: 'text/plain' }]), bot(say(PASS))])).toBeUndefined();
    expect(look([user('make sure all tests pass'), bot(edit(), say(PASS))]), 'a wish is no result').toMatchObject({ why: 'none' });
  });
  it('a message of OpenHub belongs to the same reply', () => {
    const f = look([user(), bot(edit(), run('npm test', '214 passed'), say('Done.')), user(noteText('1 new error, sent to the agent', 'x')), bot(edit(), say(PASS))]);
    expect(f?.why).toBe('stale');
  });
  it('only the answer counts, not what was said on the way', () => {
    expect(look([user(), bot(say('All tests pass.'), edit(), say('The limit is in place.'))])).toBeUndefined();
  });
  it('an engine without commands: certain without an MCP call, silent with one', () => {
    expect(look([user(), bot(say('I ran the tests and they all pass.'))])).toMatchObject({ why: 'none' });
    expect(look([user(), bot(tool('shell › exec', { input: { command: 'npm test' } }), say(PASS))])).toBeUndefined();
  });
  it('several checks: the first in the line, the others behind the arrow', () => {
    const f = look([user(), bot(edit(), run('npx eslint .', 'x'), say('Tests, lint and type check all pass.'))])!;
    expect(f).toMatchObject({ kind: 'Test', more: ['Types'] });
    expect(f.detail).toContain('Ran   npx eslint .: passed');
    expect(f.detail).toContain('Also\n  No type check ran in this reply');
  });
  it('asks the agent in words that fit', () => {
    expect(claimRequest({ kind: 'Types', why: 'stale', words: 'the "type check" passes' })).toEqual({ title: 'Asked the agent to run the type check', body: `Your reply says "the 'type check' passes", but code was changed after the last run that OpenHub saw. Run the type check now and say what came of it. Change nothing to make it pass. If you cannot run it, say so.` });
  });
});
