import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { findChrome, lookAtApp, lookText, refusedAddress } from '../../src/core/appView';
import { hasWebApp, projectFiles, scanCommands, shortFileList, staleLines } from '../../src/core/projectScan';
import { noteText, readNote } from '../../src/shared/agentNote';
import { AGENT_TOOLS } from '../../src/shared/agentTools';
import { commandFailed, goingInCircles } from '../../src/shared/circles';
import { MIX_PLAN_LINE, mixLevels, planIsReady } from '../../src/shared/effortMix';
import { cardForAgent, cardText, checkable, parseCard, parsePlaces } from '../../src/shared/projectCard';
import { searchResults } from '../../src/shared/searchResults';
import { smallModel } from '../../src/shared/smallModel';
import { stepKind, stepPhrase, stepTarget } from '../../src/shared/steps';
import type { ChatMessage, EngineId, ModelInfo, ToolPart } from '../../src/shared/types';
import { AgentTools } from '../../src/ui/agentTools';
import type { AgentToolsHost, CodeIntel } from '../../src/ui/agentTools';
import { EditorChecks } from '../../src/ui/editorChecks';
import type { Problem } from '../../src/ui/editorChecks';
import { removeDir } from '../helpers/removeDir.mjs';

const log = { info() {}, warn() {}, error() {}, debug() {} };
const dirs: string[] = [];
const folder = (files: Record<string, string> = {}) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oh-aids-'));
  dirs.push(dir);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  return dir;
};
afterEach(() => {
  for (const d of dirs.splice(0)) removeDir(d);
});

const models = (provider: string, ...ids: string[]): ModelInfo[] => ids.map((id) => ({ providerId: provider, modelId: id, name: id }));

describe('the low-cost model for chat names', () => {
  const pick = (engine: EngineId, provider: string, ...ids: string[]) => smallModel(engine, { providerId: provider, modelId: ids[0] }, models(provider, ...ids))?.modelId;
  it('follows what the user agreed to, engine by engine', () => {
    expect(smallModel('claude-code', { providerId: 'claude-code', modelId: 'opus' }, [...models('claude-code', 'opus'), { providerId: 'claude-code', modelId: 'haiku', name: 'Haiku', resolvedId: 'claude-haiku-5-5' }])?.modelId).toBe('haiku');
    expect(pick('codex', 'codex', 'gpt-6', 'gpt-5.6-luna', 'gpt-6-luna', 'gpt-6-luna-pro')).toBe('gpt-6-luna');
    expect(pick('vscode-lm', 'copilot', 'gpt-6', 'claude-haiku-5.5', 'gpt-6-luna')).toBe('gpt-6-luna');
    expect(pick('vscode-lm', 'copilot', 'gpt-6', 'claude-haiku-5.5')).toBe('claude-haiku-5.5');
    expect(pick('direct', 'anthropic', 'claude-opus-5-6', 'claude-haiku-4-5', 'claude-haiku-5-5')).toBe('claude-haiku-5-5');
    expect(pick('direct', 'google', 'gemini-4-argon', 'gemini-3.1-flash-lite', 'gemini-3.5-flash-lite')).toBe('gemini-3.1-flash-lite');
    expect(pick('direct', 'deepseek', 'deepseek-pro', 'deepseek-flash')).toBe('deepseek-flash');
    expect(pick('opencode', 'openai', 'gpt-6', 'gpt-6-luna')).toBe('gpt-6-luna');
  });
  it("stays with the chat's model for local servers, unknown providers and when none is listed", () => {
    expect(pick('direct', 'ollama', 'qwen3:32b', 'deepseek-flash')).toBeUndefined();
    expect(pick('direct', 'lmstudio', 'x')).toBeUndefined();
    expect(pick('direct', 'openrouter', 'anthropic/claude-haiku-5-5')).toBeUndefined();
    expect(pick('direct', 'anthropic', 'claude-opus-5-6')).toBeUndefined();
    // Another provider's small model is never used.
    expect(smallModel('opencode', { providerId: 'openai', modelId: 'gpt-6' }, models('anthropic', 'claude-haiku-5-5'))).toBeUndefined();
  });
});

describe("OpenHub's own messages", () => {
  it('are told apart from what the user types', () => {
    expect(readNote(noteText('2 new errors in users.ts', 'fix\nthem'))).toEqual({ title: '2 new errors in users.ts', body: 'fix\nthem' });
    expect(readNote('OpenHub is nice')).toBeUndefined();
    expect(readNote('see [OpenHub] x')).toBeUndefined();
  });
});

const tool = (name: string, input: unknown, status: ToolPart['status'] = 'completed', more: Partial<ToolPart> = {}): ToolPart => ({ id: Math.random().toString(36), type: 'tool', tool: name, callId: Math.random().toString(36), status, input, ...more });
const turn = (...parts: ToolPart[]): ChatMessage[] => [{ id: 'a', sessionId: 's', role: 'assistant', createdAt: 0, parts }];

describe('noticing circles', () => {
  const test = (more: Partial<ToolPart> = {}) => tool('Bash', { command: 'npm test 2>&1 | tail -20' }, 'error', { error: 'Exit code 1\nfailed', ...more });
  it('the same command failing three times, whatever is cut off its output', () => {
    expect(goingInCircles(turn(test(), tool('Bash', { command: 'npm test' }, 'error', { error: 'Exit code 1' })))).toBeUndefined();
    expect(goingInCircles(turn(test(), test(), tool('Bash', { command: 'npm test' }, 'error', { error: 'Exit code 1' })))).toMatchObject({ title: 'Same command failed 3 times', detail: 'npm test' });
  });
  it('not when it passed in between, was declined, or only looks around', () => {
    const ok = tool('Bash', { command: 'npm test' }, 'completed', { output: 'all passed' });
    expect(goingInCircles(turn(test(), test(), ok, test()))).toBeUndefined();
    const no = () => test({ error: 'The user declined this tool call.' });
    expect(goingInCircles(turn(no(), no(), no()))).toBeUndefined();
    const grep = () => tool('Bash', { command: 'grep -rn foo src' }, 'error', { error: 'Exit code 1' });
    expect(goingInCircles(turn(grep(), grep(), grep()))).toBeUndefined();
  });
  it('the command without the shell Codex names with it, and what it printed last', () => {
    const codex = (command: string, n: number) => tool('shell', { command }, 'error', { error: `try ${n}\n(exit code 1)` });
    expect(goingInCircles(turn(...[1, 2, 3].map((n) => codex("/bin/bash -lc 'npm test'", n))))).toMatchObject({ detail: 'npm test', command: 'npm test', output: 'try 3\n(exit code 1)' });
    expect(goingInCircles(turn(...[1, 2, 3].map((n) => codex('"C:\\Program Files\\PowerShell\\7\\pwsh.exe" -NoProfile -Command \'npm test\'', n))))).toMatchObject({ command: 'npm test' });
    expect(goingInCircles(turn(...[1, 2, 3].map((n) => codex("/bin/zsh -lc 'grep -rn foo src'", n)))), 'only looking around').toBeUndefined();
    expect(goingInCircles(turn(...[1, 2, 3].map((n) => codex("bash -c 'echo '\\''a'\\'''", n))))?.command, 'quotes inside: left as it is').toContain('bash -c');
  });
  it('one file edited again and again, only when commands failed meanwhile', () => {
    const edit = () => tool('Edit', { file_path: '/p/src/a.ts' });
    expect(goingInCircles(turn(...Array.from({ length: 8 }, edit)))).toBeUndefined();
    expect(goingInCircles(turn(edit(), edit(), tool('Bash', { command: 'npm test' }, 'error', { error: 'Exit code 1' }), edit(), edit(), tool('Bash', { command: 'npm run lint' }, 'error', { error: 'Exit code 1' }), edit(), edit()), '/p')).toMatchObject({ title: 'Same file edited 6 times', detail: 'src/a.ts' });
  });
  it('reads the exit code from outputs that do not say "error"', () => {
    expect(commandFailed(tool('shell', {}, 'completed', { output: 'Exit code: 2\nWall time: 1s\nboom' }))).toBe(true);
    expect(commandFailed(tool('bash', {}, 'completed', { output: 'lots\n<exit_code>1</exit_code>' }))).toBe(true);
    expect(commandFailed(tool('bash', {}, 'completed', { output: 'boom\n(exit code 1)' })), 'OpenCode 1, as `mapping.ts` writes it').toBe(true);
    expect(commandFailed(tool('bash', {}, 'completed', { output: 'exit code: 0' }))).toBe(false);
    expect(commandFailed(tool('bash', {}, 'completed', { output: 'the docs say exit code 1 means failure\n' + 'x\n'.repeat(400) + 'ok' }))).toBe(false);
  });
});

describe('think hard, then work fast', () => {
  it('needs a high and a lower level', () => {
    const efforts = (...ids: string[]) => ({ efforts: ids.map((id) => ({ id })) });
    expect(mixLevels(efforts('low', 'medium', 'high', 'xhigh', 'max'))).toEqual({ plan: 'xhigh', build: 'medium', check: 'xhigh' });
    expect(mixLevels(efforts('low', 'high'))).toEqual({ plan: 'high', build: 'low', check: 'high' });
    expect(mixLevels(efforts('low', 'medium'))).toBeUndefined();
    expect(mixLevels(undefined)).toBeUndefined();
  });
  it('goes on only after a plan that says it is ready', () => {
    expect(planIsReady('1. Do it\n2. Test\n\nPlan ready.')).toBe(true);
    expect(planIsReady('Steps…\n**Plan ready.**\n')).toBe(true);
    expect(planIsReady('The answer is 42.')).toBe(false);
    expect(planIsReady('Which database do you use? The plan ready. depends on it')).toBe(false);
    expect(planIsReady(MIX_PLAN_LINE)).toBe(false);
  });
});

describe('the project card', () => {
  it('finds commands in the files of the project, without guessing', async () => {
    const dir = folder({ 'package.json': JSON.stringify({ scripts: { test: 'vitest', build: 'tsc', dev: 'vite', typecheck: 'tsc' }, devDependencies: { vite: '1' } }), 'pnpm-lock.yaml': '' });
    expect((await scanCommands(dir)).map((l) => `${l.label}: ${l.value}`)).toEqual(['Test: pnpm test', 'Build: pnpm build', 'Run: pnpm dev', 'Types: pnpm typecheck']);
    expect(await hasWebApp(dir)).toBe(true);
    const go = folder({ 'go.mod': 'module x' });
    expect((await scanCommands(go)).map((l) => l.value)).toEqual(['go test ./...', 'go build ./...']);
    expect(await hasWebApp(go)).toBe(false);
    expect(await scanCommands(folder({ 'package.json': JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }) }))).toEqual([]);
  });
  it('says when a line stops being true, and true again', async () => {
    const dir = folder({ 'package.json': JSON.stringify({ scripts: { build: 'x' } }), 'src/a.ts': '' });
    const card = { name: 'p', lines: [{ label: 'Test', value: 'npm test', kind: 'command' as const }, { label: 'Build', value: 'npm run build', kind: 'command' as const }, { label: 'Code', value: 'src', kind: 'place' as const }, { label: 'Docs', value: 'docs', kind: 'place' as const }] };
    const lines = await staleLines(dir, card);
    expect(lines.map((l) => l.check)).toEqual(['gone', undefined, undefined, 'gone']);
    expect(cardForAgent({ ...card, lines })).toBe('About this project (p), kept by the user in OpenHub:\n- Build: npm run build\n- Code: src');
    mkdirSync(path.join(dir, 'docs'));
    expect((await staleLines(dir, { ...card, lines }))[3].check).toBeUndefined();
  });
  it('is edited as text; an unchanged line keeps its check', () => {
    const card = { name: 'p', lines: [{ label: 'Test', value: 'npm test', kind: 'command' as const, check: 'works' as const, said: '4s' }] };
    const next = parseCard(`${cardText(card)}\nEngines: src/engines\nnonsense\nTip: run lint first`, card);
    expect(next.lines).toEqual([card.lines[0], { label: 'Engines', value: 'src/engines', kind: 'place' }, { label: 'Tip', value: 'run lint first', kind: 'note' }]);
    expect(parseCard(`Long: ${'word '.repeat(400)}`, card).lines[0]?.value.length ?? 0).toBeLessThanOrEqual(400);
    expect(cardForAgent({ name: 'p', lines: [] })).toBeUndefined();
  });
  it('only offers to run what ends by itself', () => {
    const l = (label: string, value: string) => checkable({ label, value, kind: 'command' });
    expect([l('Test', 'npm test'), l('Build', 'make build'), l('Run', 'npm run dev'), l('Test', 'vitest --watch')]).toEqual([true, true, false, false]);
  });
  it("takes only places that exist from the model's answer", () => {
    const files = ['webview/src/App.tsx', 'src/engines/direct/engine.ts', 'README.md'];
    expect(parsePlaces('Here: [{"label":"Chat window","path":"webview/src/"},{"label":"Made up","path":"lib"},{"label":"Intro","path":"README.md"}]', files).map((l) => l.value)).toEqual(['webview/src', 'README.md']);
    expect(parsePlaces('no idea', files)).toEqual([]);
  });
  it('shortens the list of a large project to its folders', async () => {
    const many = Array.from({ length: 900 }, (_, i) => `src/part${i % 9}/f${i}.ts`);
    const short = shortFileList([...many, 'README.md']);
    expect(short).toContain('README.md');
    expect(short).toContain('src/part3');
    expect(short.length).toBeLessThan(40);
    expect((await projectFiles(folder({ 'a.txt': '', 'b/c.txt': '' }))).sort()).toEqual(['a.txt', 'b/c.txt']);
  });
});

describe('editor checks', () => {
  const err = (file: string, message: string, line = 1): Problem => ({ file, line, message, source: 'ts 1' });
  function setup(answers: Problem[][], now: Problem[] = []) {
    const told: string[] = [];
    const followed: string[] = [];
    const shown: string[] = [];
    const checked: string[][] = [];
    const c = new EditorChecks({ log, enabled: () => true, source: { now: () => ({ problems: now, files: now.map((p) => p.file) }), check: async (files) => (checked.push(files), { problems: answers.length > 1 ? answers.shift()! : answers[0], looked: files }) }, tell: async (t) => (told.push(t), true), followUp: async (t) => (followed.push(t), true), show: (s) => shown.push(s) });
    c.pauseMs = 20;
    return { c, told, followed, shown, checked };
  }
  const later = (ms = 60) => new Promise((r) => setTimeout(r, ms));

  it('waits for a pause in the edits, tells each new error once, and says when none is left', async () => {
    const s = setup([[err('a.ts', 'old'), err('users.ts', 'token is missing', 12)], [err('users.ts', 'token is missing', 14)], []], [err('a.ts', 'old')]);
    s.c.turnStarted();
    s.c.edited('auth.ts');
    s.c.edited('a.ts');
    await later();
    expect(s.checked).toEqual([['auth.ts', 'a.ts']]);
    expect(s.told).toHaveLength(1);
    expect(s.told[0]).toContain('[OpenHub] 1 error in users.ts, sent to the agent');
    expect(s.told[0]).toContain('users.ts:12: token is missing (ts 1)');
    expect(s.told[0]).toContain('may have been there before');
    expect(s.told[0]).not.toContain('old');
    s.c.edited('b.ts');
    await later();
    expect(s.told, 'the same error on another line is not said twice').toHaveLength(1);
    s.c.edited('users.ts');
    await later();
    expect(s.shown).toEqual(['sent', 'clear']);
  });
  it('sends what is left when the reply ends, twice at most', async () => {
    const s = setup([[err('a.ts', 'broken')]]);
    s.c.turnStarted();
    s.c.edited('a.ts');
    expect(await s.c.turnEnded()).toBe(true);
    expect(s.followed[0]).toContain('1 error in a.ts');
    for (const expected of [true, false]) {
      s.c.turnStarted(true);
      s.c.edited('a.ts');
      expect(await s.c.turnEnded()).toBe(expected);
    }
    expect(s.told, 'the pause never ran out').toEqual([]);
  });
  it('calls an error new only in a file it knew before', async () => {
    const s = setup([[err('a.ts', 'broken')]], [err('a.ts', 'old')]);
    s.c.turnStarted();
    s.c.edited('a.ts');
    await s.c.turnEnded();
    expect(s.followed[0]).toContain('1 new error in a.ts');
    expect(s.followed[0]).not.toContain('before');
  });
  it('does nothing without edits', async () => {
    const s = setup([[err('a.ts', 'broken')]]);
    s.c.turnStarted();
    expect(await s.c.turnEnded()).toBe(false);
    expect(s.checked).toEqual([]);
  });
});

describe("OpenHub's own tools", () => {
  function setup(over: Partial<AgentToolsHost> = {}, code: Partial<CodeIntel> = {}) {
    const root = folder({ 'src/auth.ts': 'export function verifyToken() {}\n', 'index.html': '' });
    const edited: string[][] = [];
    let applied = 0;
    const intel: CodeIntel = {
      find: async () => ({ places: [{ file: path.join(root, 'src/auth.ts'), line: 1, text: 'export function verifyToken() {}' }, { file: path.join(root, 'secret.env'), line: 1, text: 'verifyToken=1' }], also: [] }),
      rename: async () => ({ files: [{ file: path.join(root, 'src/auth.ts'), places: 1 }, { file: path.join(root, 'src/use.ts'), places: 2 }], unsaved: [], also: [path.join(root, 'src/old.ts'), path.join(root, 'secret.env')], apply: async () => (applied++, true) }),
      ...code,
    };
    const tools = new AgentTools({ log, code: intel, cwd: () => root, folders: () => [], config: (_k, f) => f, env: () => process.env, trusted: () => true, protectedBy: (f) => (f.endsWith('.env') ? '*.env' : undefined), mayEdit: () => 'yes', ask: async () => true, edited: (f) => edited.push(f), app: async () => ({ text: 'app', isError: false }), ...over });
    const call = (tool: (typeof AGENT_TOOLS)[number]['name'], args: Record<string, unknown>) => tools.call({ engine: 'codex' }, tool, args, new AbortController().signal);
    return { root, tools, call, edited, applied: () => applied };
  }

  it('answers a search the way grep does, without protected files, and the chat turns it into links', async () => {
    const s = setup();
    const r = await s.call('openhub_code_search', { find: 'uses', symbol: 'Auth.verifyToken()' });
    expect(r).toEqual({ text: 'src/auth.ts:1:export function verifyToken() {}', isError: false });
    const part = tool('mcp__openhub_vault__openhub_code_search', { find: 'uses', symbol: 'verifyToken' }, 'completed', { output: r.text });
    expect(stepKind(part.tool)).toBe('search');
    expect(stepTarget(part, 'search').text).toBe('verifyToken');
    expect(searchResults(part)?.hits[0]).toMatchObject({ path: 'src/auth.ts', line: 1 });
  });
  it('renames, says what changed, and hands the files to the editor checks', async () => {
    const s = setup();
    const r = await s.call('openhub_rename', { symbol: 'verifyToken', new_name: 'checkToken', file: 'src/auth.ts' });
    expect(r.text).toBe('Renamed verifyToken to checkToken: 3 places in 2 files, saved.\nsrc/auth.ts: 1\nsrc/use.ts: 2\nThe name is also in src/old.ts: a comment, a string or another symbol, or a use the editor does not know. Look there if it matters.');
    expect(s.applied()).toBe(1);
    expect(s.edited).toEqual([['src/auth.ts', 'src/use.ts']]);
    expect(stepPhrase(stepKind('openhub_vault › openhub_rename'), 'openhub_vault › openhub_rename', 'done')).toBe('Renamed');
  });
  it('changes nothing in plan mode, when declined, outside the project, with unsaved changes, or in protected files', async () => {
    const args = { symbol: 'verifyToken', new_name: 'checkToken', file: 'src/auth.ts' };
    const none = async (s: ReturnType<typeof setup>, a = args, why = /./) => {
      const r = await s.call('openhub_rename', a);
      expect(r.isError).toBe(true);
      expect(r.text).toMatch(why);
      expect(s.applied()).toBe(0);
    };
    await none(setup({ mayEdit: () => 'no' }), args, /plan/);
    await none(setup({ mayEdit: () => 'ask', ask: async () => false }), args, /declined/);
    await none(setup(), { ...args, file: '../x.ts' }, /outside/);
    await none(setup(), { ...args, file: 'secret.env' }, /protected/);
    await none(setup(), { ...args, new_name: 'a; rm -rf' }, /one name/);
    const with_ = (files: string[], unsaved: string[] = []) => ({ rename: async () => ({ files: files.map((file) => ({ file, places: 1 })), unsaved, also: [], apply: async () => { throw new Error('applied'); } }) });
    await none(setup({}, with_(['/elsewhere/lib.d.ts'])), args, /outside the project/);
    await none(setup({}, with_([path.join(os.tmpdir(), 'x.env')])), args, /outside|protected/);
    const s = setup();
    await none(setup({ cwd: () => s.root }, with_([path.join(s.root, 'src/auth.ts')], [path.join(s.root, 'src/auth.ts')])), args, /unsaved/);
  });
  it('offers only what can work here', async () => {
    const s = setup({ config: (k, f) => (k === 'agentTools.code' || k === 'agentTools.openhub' ? (false as typeof f) : f) });
    expect(s.tools.offered()).toEqual([]);
    expect(setup({ trusted: () => false }).tools.offered()).toEqual([]);
    expect(setup({ code: undefined }).tools.offered()).toEqual(['openhub_app']);
    expect((await s.call('openhub_code_search', { find: 'uses', symbol: 'x' })).isError).toBe(true);
    // The descriptions go out with every chat: they stay small.
    expect(JSON.stringify(AGENT_TOOLS).length).toBeLessThan(3300);
  });
});

describe("a look at the running app", () => {
  it('opens local addresses only, unless the user allowed a host', () => {
    for (const ok of ['http://localhost:3000/x', 'http://127.0.0.1', 'https://app.localhost:8443', 'http://[::1]:5173']) expect(refusedAddress(ok)).toBeUndefined();
    for (const no of ['https://example.com', 'http://localhost.example.com', 'http://192.168.1.4', 'file:///etc/passwd', 'http://user@evil.com:80/localhost', 'nonsense']) expect(refusedAddress(no), no).toBeTruthy();
    expect(refusedAddress('https://dev.example.com', ['dev.example.com'])).toBeUndefined();
  });

  const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
  it.skipIf(!chrome)(
    'takes a picture, reads the errors, and does not follow the page off this computer',
    async () => {
      expect(await findChrome(chrome)).toBe(chrome);
      const asked: string[] = [];
      const s = http.createServer((req, res) => {
        asked.push(req.url!);
        if (req.url === '/away') return res.writeHead(302, { location: 'http://away.invalid/' }).end();
        if (req.url === '/lost.js') return res.writeHead(404).end();
        res.setHeader('content-type', 'text/html');
        res.end('<title>Sign in</title><h1>Sign in</h1><button>Continue</button><script src="/lost.js"></script><script>console.error("boom"); alert("hi"); missing()</script>');
      });
      await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
      const at = `http://127.0.0.1:${(s.address() as AddressInfo).port}`;
      try {
        const l = await lookAtApp({ chrome: chrome!, url: `${at}/`, env: process.env, width: 390 });
        expect(l.title).toBe('Sign in');
        expect([...l.picture.subarray(1, 4)].map((c) => String.fromCharCode(c)).join('')).toBe('PNG');
        const text = lookText(l);
        expect(text).toContain('404 for');
        expect(text).toContain('boom');
        expect(text).toContain('missing is not defined');
        expect(text).toMatch(/button "Continue" at \d+,\d+ size/);
        await expect(lookAtApp({ chrome: chrome!, url: `${at}/away`, env: process.env })).rejects.toThrow(/went on to another address/);
        await expect(lookAtApp({ chrome: chrome!, url: at, env: process.env, signal: AbortSignal.abort() })).rejects.toThrow('Stopped.');
      } finally {
        s.closeAllConnections();
        s.close();
      }
      await expect(lookAtApp({ chrome: chrome!, url: at, env: process.env })).rejects.toThrow(/Nothing answers/);
    },
    240_000,
  );

  // The real browser behind a shell script that starts it late, or never. Windows cannot start a script as a program.
  it.skipIf(!chrome || process.platform === 'win32')(
    'gives the browser time to start, and says so when it does not',
    async () => {
      const dir = mkdtempSync(path.join(os.tmpdir(), 'openhub-slow-chrome-'));
      const script = (name: string, body: string) => {
        writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
        return path.join(dir, name);
      };
      const s = http.createServer((_q, res) => void res.setHeader('content-type', 'text/html').end('<title>Late</title><h1>Hello</h1>'));
      await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
      const url = `http://127.0.0.1:${(s.address() as AddressInfo).port}/`;
      try {
        // Later than the 21 s that starting and loading had together before.
        const late = await lookAtApp({ chrome: script('late', `sleep 23\nexec "${chrome}" "$@"`), url, env: process.env, loadMs: 1000 });
        expect(late.title).toBe('Late');
        await expect(lookAtApp({ chrome: script('never', 'exec sleep 60'), url, env: process.env, startMs: 1000 })).rejects.toThrow('The browser did not start within 1 seconds. The computer may be busy');
      } finally {
        s.closeAllConnections();
        s.close();
        rmSync(dir, { recursive: true, force: true });
      }
    },
    120_000,
  );
});
