import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { chmodSync, mkdirSync, readFileSync, readdirSync, realpathSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { runCapture } from '../../src/core/process';
import { CodexEngine } from '../../src/engines/cli/codex';
import type { EngineEvent } from '../../src/shared/types';
import { findBin, makeContext, record, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
// @ts-expect-error plain JS fixture
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Codex replies streamed from one kept `codex app-server` (real CLI, mock model), and
 * `codex exec` as the fallback without a message ever being sent twice.
 */
type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: Record<string, unknown> }[] };
const codexBin = await findBin('codex', 'CODEX_BIN');
const MODEL = { providerId: 'codex', modelId: 'default' };
const posix = process.platform !== 'win32';

function cleanEnv(extra: Record<string, string>): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC_|OPENAI_|CODEX_)/.test(k)) delete env[k];
  return { ...env, ...extra };
}

const alive = (pid: number) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
async function until(what: string, f: () => boolean, ms = 10_000): Promise<void> {
  const end = Date.now() + ms;
  while (!f()) {
    if (Date.now() > end) throw new Error(`timed out waiting for ${what}`);
    await sleep(20);
  }
}

describe.skipIf(!codexBin)('Codex replies as they are written (real `codex app-server`)', () => {
  let mock: Mock;
  let ctx: TestContext;
  let engine: CodexEngine;
  let project: string;
  let home: string;
  const extra: { engine: CodexEngine; ctx: TestContext }[] = [];

  const engineWith = async (settings: Record<string, unknown>) => {
    const c = Object.assign(makeContext({ settings: { 'codex.path': codexBin, 'codex.sandbox': 'danger-full-access', ...settings } }), { cwd: () => project, env: ctx.env });
    const e = new CodexEngine(c);
    expect((await e.start()).state).toBe('ready');
    extra.push({ engine: e, ctx: c });
    return e;
  };
  const sent = (marker: string) => mock.log.filter((l) => l.path === '/responses' && JSON.stringify(l.body.input).includes(marker));
  const turn = async (e: CodexEngine, sessionId: string, text: string, more: { modelId?: string; effort?: string } = {}) => {
    const rec = record(e);
    await e.sendPrompt(sessionId, { text, attachments: [], model: { providerId: 'codex', modelId: more.modelId ?? 'default' }, effort: more.effort });
    await rec.waitIdle(sessionId, 60_000);
    return (await e.getMessages(sessionId)).at(-1)!;
  };
  const textOf = (m: { parts: { type: string; text?: string }[] }) => m.parts.filter((p) => p.type === 'text').map((p) => p.text).join('|');
  /** Time and size of every piece of text and reasoning. */
  const pieces = (e: CodexEngine, sessionId: string) => {
    const out: { at: number; type: string }[] = [];
    e.onEvent((ev: EngineEvent) => {
      if (ev.type === 'part.delta' && ev.sessionId === sessionId) out.push({ at: Date.now(), type: 'delta' });
      else if (ev.type === 'part.updated' && ev.sessionId === sessionId && (ev.part.type === 'text' || ev.part.type === 'reasoning')) out.push({ at: Date.now(), type: ev.part.type });
    });
    return out;
  };

  beforeAll(async () => {
    mock = createMockLlm();
    const port = await mock.listen();
    ctx = makeContext();
    project = path.join(ctx.dir, 'project');
    home = path.join(ctx.dir, 'codex-home');
    mkdirSync(project, { recursive: true });
    mkdirSync(home, { recursive: true });
    writeFileSync(path.join(home, 'config.toml'), ['model = "mock-small"', 'model_provider = "mock"', '', '[model_providers.mock]', 'name = "Mock"', `base_url = "http://127.0.0.1:${port}/v1"`, 'env_key = "MOCK_KEY"', 'wire_api = "responses"', ''].join('\n'));
    ctx.env = cleanEnv({ CODEX_HOME: home, MOCK_KEY: 'sk-mock' });
    engine = await engineWith({});
  }, 60_000);

  afterAll(async () => {
    for (const e of extra) await e.engine.dispose().catch(() => undefined);
    await mock?.close();
    for (const e of extra) e.ctx.cleanup();
    ctx?.cleanup();
  });

  it('shows words and thoughts in pieces while the model still writes, and keeps the process', async () => {
    const session = await engine.createSession();
    const seen = pieces(engine, session.id);
    const message = await turn(engine, session.id, '[[slow]] [[think]] one two three four five six seven eight nine ten');
    const done = Date.now();
    expect(message.error).toBeUndefined();
    expect(message.parts.filter((p) => p.type !== 'notice').map((p) => p.type)).toEqual(['reasoning', 'text']);
    expect(message.parts.find((p) => p.type === 'reasoning')).toMatchObject({ text: 'Thinking about it...' });
    expect(textOf(message)).toBe('MOCK[mock-small]: one two three four five six seven eight nine ten');
    expect(seen.filter((s) => s.type === 'delta').length).toBeGreaterThan(5);
    // 150 ms a piece: the first is on screen long before the reply is complete.
    expect(done - seen[0].at).toBeGreaterThan(1000);
    expect(message.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    const [pid] = engine.serverPids();
    expect(pid).toBeGreaterThan(0);
    const second = await turn(engine, session.id, 'and again');
    expect(engine.serverPids()).toEqual([pid]);
    // The thread reports its running total; the reply gets its own share.
    expect(second.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    expect(JSON.stringify(sent('and again')[0].body.input)).toContain('one two three');
  }, 60_000);

  it('runs two chats at once on one process, each with its own reply', async () => {
    const [a, b] = [await engine.createSession(), await engine.createSession()];
    const [ra, rb] = await Promise.all([turn(engine, a.id, '[[slow]] alpha alpha alpha'), turn(engine, b.id, '[[slow]] beta beta beta')]);
    expect(textOf(ra)).toBe('MOCK[mock-small]: alpha alpha alpha');
    expect(textOf(rb)).toBe('MOCK[mock-small]: beta beta beta');
    expect(engine.serverPids()).toHaveLength(1);
  }, 60_000);

  it.skipIf(!posix)('shows the output of a command while it runs', async () => {
    const session = await engine.createSession();
    const outputs: string[] = [];
    engine.onEvent((ev) => {
      if (ev.type === 'part.updated' && ev.sessionId === session.id && ev.part.type === 'tool' && ev.part.status === 'running' && ev.part.output) outputs.push(ev.part.output);
    });
    const message = await turn(engine, session.id, `go [[tool:exec_command ${JSON.stringify({ cmd: 'for i in 1 2 3 4; do echo line $i; sleep 0.4; done' })}]]`);
    expect(outputs.length).toBeGreaterThan(0);
    expect(outputs[0]).not.toContain('line 4');
    expect(message.parts.find((p) => p.type === 'tool')).toMatchObject({ status: 'completed', output: 'line 1\nline 2\nline 3\nline 4\n' });
  }, 60_000);

  it('Stop ends the reply; the next message goes on in the same conversation and process', async () => {
    const session = await engine.createSession();
    await turn(engine, session.id, 'before the stop');
    const pids = engine.serverPids();
    const rec = record(engine);
    const seen = pieces(engine, session.id);
    await engine.sendPrompt(session.id, { text: `[[slow]] ${'word '.repeat(200)}`, attachments: [], model: MODEL });
    await until('the first words', () => seen.length > 2);
    const at = Date.now();
    await engine.abort(session.id);
    await rec.waitIdle(session.id, 10_000);
    expect(Date.now() - at).toBeLessThan(2500);
    const stopped = (await engine.getMessages(session.id)).at(-1)!;
    expect(textOf(stopped)).toContain('MOCK[mock-small]: word');
    expect(stopped.error).toBeUndefined();
    expect(stopped.parts.at(-1)).toMatchObject({ type: 'notice', text: 'Stopped' });
    const after = await turn(engine, session.id, 'after the stop');
    expect(textOf(after)).toBe('MOCK[mock-small]: after the stop');
    expect(after.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    expect(engine.serverPids()).toEqual(pids);
    expect(JSON.stringify(sent('after the stop')[0].body.input)).toContain('before the stop');
    expect((await engine.getMessages(session.id)).filter((m) => m.role === 'user')).toHaveLength(3);
  }, 60_000);

  it.skipIf(!posix)('Stop ends the command that was running; one in the background lives on until it is stopped', async () => {
    const left = async (n: string) => (await runCapture('ps', ['-eo', 'args'])).stdout.split('\n').filter((l) => l.trim() === `sleep ${n}`).length;
    const session = await engine.createSession();
    const rec = record(engine);
    await engine.sendPrompt(session.id, { text: 'run [[tool:exec_command {"cmd":"sleep 7311"}]]', attachments: [], model: MODEL });
    await until('the command', () => rec.messages(session.id).some((m) => m.parts.some((p) => p.type === 'tool')));
    // The call is shown before the shell has started it.
    await expect.poll(() => left('7311'), { timeout: 20_000, interval: 100 }).toBe(1);
    await engine.abort(session.id);
    await rec.waitIdle(session.id, 10_000);
    expect(await left('7311')).toBe(0);
    // In the background, with another chat's reply running on the same process: it outlives its own reply, and ends alone.
    const other = await engine.createSession();
    const long = turn(engine, other.id, `[[slow]] ${'long '.repeat(50)}`);
    await sleep(400);
    const message = await turn(engine, session.id, 'bg [[tool:exec_command {"cmd":"sleep 7312","yield_time_ms":300}]]');
    expect(message.error).toBeUndefined();
    expect(message.parts.find((p) => p.type === 'tool')).toMatchObject({ status: 'completed' });
    await sleep(500);
    await expect.poll(() => left('7312'), { timeout: 20_000, interval: 100 }).toBe(1);
    const [task] = engine.background(session.id).tasks;
    expect(await engine.stopBackgroundTask(session.id, task.id)).toBe(true);
    for (let i = 0; i < 50 && (await left('7312')) > 0; i++) await sleep(100);
    expect(await left('7312')).toBe(0);
    expect(textOf(await long)).toContain('long long');
  }, 90_000);

  it('continues a conversation made by `codex exec`, and the other way round', async () => {
    const old = await engineWith({ 'codex.stream': false });
    const session = await old.createSession();
    await turn(old, session.id, 'made by exec');
    expect(old.serverPids()).toEqual([]);
    const settings = extra.at(-1)!.ctx.settings;
    settings['codex.stream'] = true;
    const streamed = await turn(old, session.id, 'went on streamed');
    expect(old.serverPids()).toHaveLength(1);
    expect(streamed.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    expect(JSON.stringify(sent('went on streamed')[0].body.input)).toContain('made by exec');
    settings['codex.stream'] = false;
    const back = await turn(old, session.id, 'and back');
    expect(back.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    settings['codex.stream'] = true;
    await turn(old, session.id, 'streamed once more');
    expect(JSON.stringify(sent('streamed once more')[0].body.input)).toContain('and back');
  }, 90_000);

  it('leaves the conversation free for a terminal, sees what was added there, and counts only its own tokens', async () => {
    const session = await engine.createSession();
    await turn(engine, session.id, 'ours first');
    const store = engine as unknown as { store: { get(id: string): Promise<{ meta: Record<string, unknown> }> } };
    const thread = (await store.store.get(session.id)).meta.codexThreadId as string;
    const r = await runCapture(codexBin!, ['exec', 'resume', thread, '--skip-git-repo-check', '--json', 'theirs in between'], { cwd: project, env: ctx.env, timeoutMs: 60_000, input: '' });
    expect(r.code, r.stderr).toBe(0);
    const message = await turn(engine, session.id, 'ours again');
    const input = JSON.stringify(sent('ours again')[0].body.input);
    expect(input).toContain('ours first');
    expect(input).toContain('theirs in between');
    expect(message.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
    expect((await engine.getMessages(session.id)).filter((m) => m.role === 'user').map((m) => textOf(m))).toEqual(['ours first', 'theirs in between', 'ours again']);
  }, 60_000);

  it('changes model and effort from one message to the next', async () => {
    const session = await engine.createSession();
    const last = () => mock.log.filter((l) => l.path === '/responses').at(-1)!.body as { model: string; reasoning?: { effort?: string } };
    await turn(engine, session.id, 'm1', { modelId: 'mock-large', effort: 'high' });
    expect([last().model, last().reasoning?.effort]).toEqual(['mock-large', 'high']);
    await turn(engine, session.id, 'm2', { modelId: 'mock-small', effort: 'low' });
    expect([last().model, last().reasoning?.effort]).toEqual(['mock-small', 'low']);
    // No effort given any more: the config's again, as `codex exec resume -m` does it.
    await turn(engine, session.id, 'm3', { modelId: 'mock-small' });
    expect(last().reasoning?.effort).not.toBe('low');
  }, 60_000);

  it('reads changed instructions and config with the next message', async () => {
    const session = await engine.createSession();
    // Sentences with spaces: every request also holds the temporary folder's name, which a short
    // marker can match ("i2" did, in `ochub-test-i2vBVP`). The rule is another one on a second try.
    const rule = `NEW-RULE-IN-AGENTS ${session.id}`;
    await turn(engine, session.id, 'before the new rule');
    const [before] = engine.serverPids();
    writeFileSync(path.join(project, 'AGENTS.md'), rule);
    await turn(engine, session.id, 'after the new rule');
    expect(JSON.stringify(sent('after the new rule').at(-1)!.body)).toContain(rule);
    const [second] = engine.serverPids();
    expect(second).toBe(before);
    const config = path.join(home, 'config.toml');
    const later = new Date(Date.now() + 5000);
    utimesSync(config, later, later);
    await turn(engine, session.id, 'after the new config');
    // The old process gets a moment to end by itself before it is killed; on Windows that takes longest.
    await until('the old process to end', () => engine.serverPids().length === 1 && !alive(second), 15_000);
    expect(engine.serverPids()[0]).not.toBe(second);
    // Signing in with another account ends the process too.
    const [third] = engine.serverPids();
    engine.invalidateModels();
    await until('the process to end', () => !alive(third), 15_000);
  }, 60_000);

  it('reports a failed reply, and a process that dies during one, without sending it again', async () => {
    const e = await engineWith({});
    const session = await e.createSession();
    expect((await turn(e, session.id, '[[error]] boom')).error).toContain('mock failure');
    const rec = record(e);
    const seen = pieces(e, session.id);
    await e.sendPrompt(session.id, { text: `[[slow]] DIES-HERE ${'word '.repeat(50)}`, attachments: [], model: MODEL });
    await until('the first words', () => seen.length > 2);
    process.kill(e.serverPids()[0], 'SIGKILL');
    await rec.waitIdle(session.id, 10_000);
    const message = (await e.getMessages(session.id)).at(-1)!;
    expect(message.error).toMatch(/Codex exited .*before finishing/);
    expect(sent('DIES-HERE')).toHaveLength(1);
    expect(textOf(await turn(e, session.id, 'and on'))).toBe('MOCK[mock-small]: and on');
  }, 60_000);

  it('ends the process with a reply that started an agent, as the agent would work on without it', async () => {
    const e = await engineWith({});
    const session = await e.createSession();
    const message = await turn(e, session.id, 'delegate [[tool:multi_agent_v1.spawn_agent {"message":"[[slow]] say a lot of words that take a while to write, one after the other"}]]');
    expect(message.parts.find((p) => p.type === 'tool')).toMatchObject({ tool: 'spawn_agent', status: 'completed', sub: { status: expect.stringMatching(/^(running|completed|done)$/) } });
    // Only this conversation's words are in the reply, not the agent's.
    expect(textOf(message)).toMatch(/^TOOL_RESULT: /);
    // A quick agent may be done before the reply is: Codex then tells the model, which answers with that note in this test.
    expect(textOf(message).replace(/<subagent_notification>[\s\S]*?<\/subagent_notification>/g, '')).not.toContain('say a lot of words');
    expect(e.serverPids()).toEqual([]);
  }, 60_000);

  it('passes an image on, and the MCP servers of a trusted project', async () => {
    const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    const trusted = path.join(ctx.dir, 'trusted');
    mkdirSync(path.join(trusted, '.codex'), { recursive: true });
    writeFileSync(path.join(trusted, '.codex', 'config.toml'), `[mcp_servers.projmcp]\ncommand = ${JSON.stringify(process.execPath)}\nargs = [${JSON.stringify(path.resolve('test/fixtures/mock-mcp.mjs'))}]\n`);
    const ownHome = path.join(ctx.dir, 'trusting-home');
    mkdirSync(ownHome, { recursive: true });
    writeFileSync(path.join(ownHome, 'config.toml'), `${readFileSync(path.join(home, 'config.toml'), 'utf8')}\n[projects.${JSON.stringify(trusted)}]\ntrust_level = "trusted"\n`);
    const c = Object.assign(makeContext({ settings: { 'codex.path': codexBin, 'codex.sandbox': 'read-only' } }), { cwd: () => trusted, env: { ...ctx.env, CODEX_HOME: ownHome } });
    const e = new CodexEngine(c);
    await e.start();
    extra.push({ engine: e, ctx: c });
    const session = await e.createSession();
    const rec = record(e);
    await e.sendPrompt(session.id, { text: 'LOOK-AT-THIS', attachments: [{ id: 'img1', kind: 'image', name: 'dot.png', mime: 'image/png', dataUrl: `data:image/png;base64,${png}` }], model: MODEL });
    await rec.waitIdle(session.id, 60_000);
    expect((await e.getMessages(session.id)).at(-1)!.error).toBeUndefined();
    expect(e.serverPids()).toHaveLength(1);
    const body = JSON.stringify(sent('LOOK-AT-THIS')[0].body);
    expect(body).toContain('data:image/png;base64,');
    expect(body).toContain('mcp__projmcp');
  }, 60_000);

  it('ends its process when it is disposed in the middle of a reply', async () => {
    const e = await engineWith({});
    const session = await e.createSession();
    const seen = pieces(e, session.id);
    await e.sendPrompt(session.id, { text: `[[slow]] ${'word '.repeat(100)}`, attachments: [], model: MODEL });
    await until('the first words', () => seen.length > 0);
    const pids = e.serverPids();
    expect(pids).toHaveLength(1);
    await e.dispose();
    expect(alive(pids[0])).toBe(false);
  }, 60_000);

  /** A `codex` in front of the real one that notes how it is started and can misbehave. */
  describe.skipIf(!posix)('with a codex that cannot stream', () => {
    const shim = (name: string, appServer: string) => {
      const file = path.join(ctx.dir, name);
      const log = `${file}.log`;
      writeFileSync(log, '');
      writeFileSync(file, `#!/bin/sh\necho "$1 $2" >> '${log}'\nif [ "$1" = app-server ]; then ${appServer}; fi\nexec '${codexBin}' "$@"\n`);
      chmodSync(file, 0o755);
      return { file, runs: (prefix: string) => readFileSync(log, 'utf8').split('\n').filter((l) => l.startsWith(prefix)).length };
    };

    it('falls back to `codex exec` when the app-server is unknown, and does not try it for each message', async () => {
      const s = shim('old-codex', "echo \"error: unrecognized subcommand 'app-server'\" >&2; exit 2");
      const e = await engineWith({ 'codex.path': s.file });
      const session = await e.createSession();
      expect(textOf(await turn(e, session.id, 'FALLBACK-ONE'))).toBe('MOCK[mock-small]: FALLBACK-ONE');
      const second = await turn(e, session.id, 'FALLBACK-TWO');
      expect(textOf(second)).toBe('MOCK[mock-small]: FALLBACK-TWO');
      expect(second.usage).toMatchObject({ input: 100, output: 30, cacheRead: 20 });
      expect(sent('FALLBACK-TWO')).toHaveLength(1);
      expect(s.runs('exec ')).toBe(2);
      // One try of ours; the model list asks an app-server of its own.
      expect(e.serverPids()).toEqual([]);
    }, 60_000);

    /** Answers the requests before `turn/start`, then does `then`. */
    const fake = (name: string, then: string) => {
      const script = path.join(ctx.dir, `${name}.cjs`);
      writeFileSync(script, `const rl=require('readline').createInterface({input:process.stdin});const out=(m)=>process.stdout.write(JSON.stringify(m)+'\\n');rl.on('line',(l)=>{const m=JSON.parse(l);if(m.id===undefined)return;if(m.method==='turn/start'){${then}}else out({id:m.id,result:m.method.startsWith('thread/')?{thread:{id:'01a00000-0000-7000-8000-000000000000'}}:{}})});`);
      return shim(name, `exec '${process.execPath}' '${script}'`);
    };

    it('uses `codex exec` when the turn was refused', async () => {
      const e = await engineWith({ 'codex.path': fake('refuses', "out({id:m.id,error:{code:-32600,message:'no'}})").file });
      const session = await e.createSession();
      expect(textOf(await turn(e, session.id, 'REFUSED-ONCE'))).toBe('MOCK[mock-small]: REFUSED-ONCE');
      expect(sent('REFUSED-ONCE')).toHaveLength(1);
    }, 60_000);

    it('never sends the message again when it may have arrived', async () => {
      const s = fake('dies', 'process.exit(7)');
      const e = await engineWith({ 'codex.path': s.file });
      const session = await e.createSession();
      const message = await turn(e, session.id, 'MAYBE-SENT');
      expect(message.error).toMatch(/was not sent again/);
      expect(s.runs('exec ')).toBe(0);
      expect(sent('MAYBE-SENT')).toHaveLength(0);
    }, 60_000);

    it('ends a process that does not stop when asked', async () => {
      const s = fake('hangs', "out({id:m.id,result:{turn:{id:'t1'}}});process.stdin.removeAllListeners('end');setInterval(()=>{},1000)");
      const e = await engineWith({ 'codex.path': s.file });
      const session = await e.createSession();
      const rec = record(e);
      await e.sendPrompt(session.id, { text: 'HANGS', attachments: [], model: MODEL });
      await until('the process', () => e.serverPids().length === 1);
      await sleep(1000);
      const [pid] = e.serverPids();
      await e.abort(session.id);
      await rec.waitIdle(session.id, 12_000);
      expect(alive(pid)).toBe(false);
      expect((await e.getMessages(session.id)).at(-1)!.parts.at(-1)).toMatchObject({ type: 'notice', text: 'Stopped' });
    }, 60_000);

    it('asks for the MCP servers once, not before every message', async () => {
      const s = shim('counting', ':');
      const e = await engineWith({ 'codex.path': s.file });
      const session = await e.createSession();
      for (const t of ['c1', 'c2', 'c3']) await turn(e, session.id, t);
      expect(s.runs('mcp list')).toBe(1);
    }, 60_000);
  });

  it('checks only the one file of a conversation, wherever Codex keeps it', async () => {
    const session = await engine.createSession();
    await turn(engine, session.id, 'known file');
    const spy = engine as unknown as { cliSessions(): Promise<unknown>; cliSession(id: string): Promise<{ file: string; size: number }>; store: { get(id: string): Promise<{ meta: Record<string, unknown> }> } };
    let scans = 0;
    const original = spy.cliSessions.bind(engine);
    spy.cliSessions = () => (scans++, original());
    await turn(engine, session.id, 'second');
    await engine.getMessages(session.id);
    expect(scans).toBe(0);
    const meta = (await spy.store.get(session.id)).meta;
    const found = await spy.cliSession(meta.codexThreadId as string);
    expect(found.size).toBe(statSync(found.file).size);
    expect(meta.cliSize).toBe(found.size);
    // An engine that was not told the file finds it by its name.
    const fresh = await engineWith({});
    // Codex names the file by its real path; macOS reaches its temp folder through a link.
    expect(realpathSync.native((await (fresh as unknown as typeof spy).cliSession(meta.codexThreadId as string)).file)).toBe(realpathSync.native(found.file));
    expect(readdirSync(path.dirname(found.file))).toContain(path.basename(found.file));
    delete (engine as unknown as Record<string, unknown>).cliSessions;
  }, 60_000);
});
