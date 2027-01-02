import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { readNote } from '../../src/shared/agentNote';
import type { AidsAction } from '../../src/shared/aids';
import { claimTitle } from '../../src/shared/claimCheck';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { until } from '../helpers/backgroundRigs';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * "Check what the agent claims" as the user meets it: the whole chat on the real CLIs, a project
 * whose `npm test` really runs, and an agent (the mock model) that works in steps and then says
 * that the tests pass. Whether it did run them is what the CLI reports, not what the test says.
 */
const CLAIM = 'Refunds over 40 euros are refused now. I ran the test suite and **all 214 tests pass**.';
const TEST = `const fs = require('fs');
fs.appendFileSync('runs.log', 'x\\n');
const good = !fs.existsSync('broken');
console.log(good ? '\\u2139 pass 214\\n\\u2139 fail 0' : '\\u2716 keeps the limit (1.2ms)\\n\\u2139 pass 212\\n\\u2139 fail 2');
process.exit(good ? 0 : 1);
`;
type ScriptMock = Mock & { script: string[] };

/** A file written with the engine's own edit tool. */
function write(name: string, file: string, content: string): string {
  if (name === 'Claude Code') return `[[tool!:Write ${JSON.stringify({ file_path: file, content })}]]`;
  if (name === 'Grok') return `[[tool!:search_replace ${JSON.stringify({ file_path: file, old_string: '', new_string: content })}]]`;
  if (name === 'Codex') return `[[tool!:exec_command ${JSON.stringify({ cmd: `apply_patch <<'PATCH'\n*** Begin Patch\n*** Add File: ${path.basename(file)}\n+${content.trim()}\n*** End Patch\nPATCH`, yield_time_ms: 30_000 })}]]`;
  return `[[tool:write ${JSON.stringify({ [name === 'OpenCode 2' ? 'path' : 'filePath']: file, content })}]]`;
}

for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin)(`what the agent claims: ${e.name} (real CLI + mock model)`, () => {
    let mock: ScriptMock;
    let r: Awaited<ReturnType<typeof e.make>>;
    let host: FakeHost;
    let chat: ChatController;
    let project: string;
    let files = 0;
    /** One line of the log for each reply that was looked at. */
    const looked: string[] = [];
    const looks = () => host.view!.aids.on.claims && !host.view!.aids.on.checkWork;
    const at = (f: string) => path.join(project, f);
    const runs = () => (existsSync(at('runs.log')) ? readFileSync(at('runs.log'), 'utf8').trim().split('\n').length : 0);
    const shell = (command: string, o?: { background?: boolean }) => (r as Rig).shell(command, o);
    /** A new file each time: an engine may refuse to write over one it did not read. */
    const edit = () => write(e.name, at(`limit${++files}.js`), `module.exports = ${files};\n`);
    const act = (action: AidsAction) => chat.handleMessage({ type: 'aids', action });
    const claim = () => host.view!.aids.claim;
    const work = () => host.view!.aids.work.view;
    const notes = () => host.view!.messages.filter((m) => m.role === 'user').flatMap((m) => readNote(m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')) ?? []);
    const project_ = (scripts: object) => writeFileSync(at('package.json'), JSON.stringify({ name: 'pay', scripts }));
    const settled = async () => {
      await host.until((v) => v.activity === 'idle', 90_000, 'the reply');
      await sleep(1200);
      await host.until((v) => v.activity === 'idle', 90_000, 'the reply');
    };
    /** The agent takes these steps and then says the last text. */
    const turn = async (...script: string[]) => {
      mock.script.splice(0, mock.script.length, ...script);
      const before = looked.length;
      await chat.handleMessage({ type: 'send', text: 'Give refunds a limit of 40 euros' });
      await settled();
      // What the reply changed has to be known first: on a busy computer that takes a while.
      if (looks()) await until(() => looked.length > before, 60_000, 'the look at what it claims');
      expect(mock.script, 'every step was taken').toEqual([]);
    };
    const fresh = async () => {
      await chat.handleMessage({ type: 'newSession' });
      for (const f of ['runs.log', 'broken']) rmSync(at(f), { force: true });
      project_({ test: 'node t.js' });
    };

    beforeAll(async () => {
      mock = createMockLlm() as ScriptMock;
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false, 'agentHelpers.reviewer': false });
      project = r.ctx.cwd()!;
      project_({ test: 'node t.js' });
      writeFileSync(at('t.js'), TEST);
      const info = r.ctx.log.info.bind(r.ctx.log);
      r.ctx.log.info = (m: string) => (/^Claims: /.test(m) && looked.push(m), info(m));
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await chat.handleMessage({ type: 'setApprovals', mode: 'auto' });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
      r.engine.onEvent((ev) => ev.type === 'permission.asked' && void r.engine.replyPermission?.(ev.request.sessionId, ev.request.id, 'once').catch(() => undefined));
    }, 180_000);
    afterAll(async () => {
      chat?.dispose();
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('no test ran: one line says so, and Run tests runs the project\'s own command', async () => {
      await fresh();
      await turn(CLAIM);
      expect(claim(), JSON.stringify(host.view!.messages)).toMatchObject({ engine: e.id, kind: 'Test', why: 'none', words: 'all 214 tests pass', command: 'npm test' });
      expect(claimTitle(claim()!)).toBe('No test ran in this reply');
      expect(claim()!.detail).toContain('None in this chat');
      expect(runs()).toBe(0);
      await act({ kind: 'claimRun' });
      await host.until((v) => !!v.aids.work.view && v.aids.work.view.status !== 'running', 60_000, 'the tests');
      expect(work()).toMatchObject({ status: 'passed', title: 'Tests passed', asked: true });
      expect(work()!.output).toContain('pass 214');
      expect(runs(), 'they really ran').toBe(1);
      expect(claim()).toBeUndefined();
      expect(notes(), 'nothing was sent').toEqual([]);

      // OpenHub saw them pass and nothing changed: the same claim holds now.
      await turn('Committed. All 214 tests pass.');
      expect(claim()).toBeUndefined();
      expect(work(), 'the result of the reply before is gone').toBeUndefined();
    }, 240_000);

    it('a failure goes to the agent only on a click', async () => {
      await fresh();
      writeFileSync(at('broken'), '');
      await turn(CLAIM);
      await act({ kind: 'claimRun' });
      await host.until((v) => !!v.aids.work.view && v.aids.work.view.status !== 'running', 60_000, 'the tests');
      expect(work()).toMatchObject({ status: 'failed', title: '2 tests fail', tries: 0, asked: true });
      await sleep(800);
      expect(notes()).toEqual([]);
      mock.script.push('I see two failures and will look at them.');
      await act({ kind: 'workAgain' });
      await settled();
      expect(notes().map((n) => n.title)).toEqual(['2 tests fail, sent to the agent']);
      expect(notes()[0].body).toContain('The user had OpenHub run');
      expect(notes()[0].body, 'nothing runs by itself').not.toContain('OpenHub runs the checks again');
      expect(runs()).toBe(1);
      expect(claim()).toBeUndefined();
    }, 240_000);

    it('× closes it, the next message too, and off is off', async () => {
      await fresh();
      await turn(CLAIM);
      await act({ kind: 'claimClose' });
      expect(claim()).toBeUndefined();
      await turn('I added the limit. Run `npm test` to check it; all tests should pass.');
      expect(claim(), 'advice is no claim').toBeUndefined();
      await act({ kind: 'switch', name: 'claims', on: false });
      expect(r.ctx.settings['agentHelpers.claims']).toBe(false);
      await turn(CLAIM);
      expect(claim()).toBeUndefined();
      await act({ kind: 'switch', name: 'claims', on: true });
    }, 240_000);

    it('without a command of the project the agent is asked', async () => {
      await fresh();
      project_({});
      await turn(CLAIM);
      expect(claim()!.command).toBeUndefined();
      mock.script.push('I cannot run them: the project has no tests.');
      await act({ kind: 'claimRun' });
      await settled();
      expect(notes().map((n) => n.title)).toEqual(['Asked the agent to run the tests']);
      expect(JSON.stringify(mock.log.at(-1)?.body) + JSON.stringify(mock.log.at(-2)?.body)).toContain('OpenHub saw no command in that reply');
      expect(claim()).toBeUndefined();
      expect(work()).toBeUndefined();
    }, 240_000);

    describe.skipIf(e.id === 'direct')('with commands', () => {
      it('the agent ran them and they pass: silent', async () => {
        await fresh();
        await turn(edit(), shell('npm test'), CLAIM);
        expect(runs()).toBe(1);
        expect(claim(), claim()?.detail).toBeUndefined();
      }, 240_000);

      it('the last run failed, whatever the reply says', async () => {
        await fresh();
        writeFileSync(at('broken'), '');
        await turn(edit(), shell('npm test'), CLAIM);
        expect(runs()).toBe(1);
        expect(claim(), JSON.stringify(host.view!.messages)).toMatchObject({ why: 'failed', command: 'npm test' });
        expect(claimTitle(claim()!)).toBe('The last test run failed');
        expect(claim()!.detail).toMatch(/Ran {3}npm test: 212 passed, 2 failed/);

        // A failure that prints no count is known by its exit code alone.
        project_({ test: 'node -e "process.exit(3)"' });
        await turn(shell('npm test'), CLAIM);
        expect(claim(), JSON.stringify(host.view!.messages.at(-1))).toMatchObject({ why: 'failed' });
      }, 240_000);

      it('code was edited after the run', async () => {
        await fresh();
        await turn(shell('npm test'), edit(), CLAIM);
        expect(existsSync(at(`limit${files}.js`))).toBe(true);
        expect(claim(), JSON.stringify(host.view!.messages.at(-1))).toMatchObject({ why: 'stale' });
        expect(claim()!.detail).toContain(`Edit  limit${files}.js`);
        // The next reply changes more and runs nothing: the last run stands behind the arrow.
        await turn(edit(), CLAIM);
        expect(claim()).toMatchObject({ why: 'none' });
        expect(claim()!.detail).toMatch(/npm test, in the reply before\n {2}214 passed/);
      }, 240_000);

      it('a script that may have run them: silent', async () => {
        await fresh();
        writeFileSync(at('verify.js'), 'console.log("ok")');
        await turn(edit(), shell('node verify.js'), CLAIM);
        expect(claim()).toBeUndefined();
      }, 240_000);

      it('the project\'s own checks ran after the reply: their result is enough', async () => {
        await fresh();
        await act({ kind: 'switch', name: 'checkWork', on: true });
        await turn(edit(), CLAIM);
        await host.until((v) => v.aids.work.view?.status === 'passed', 60_000, 'the checks');
        await sleep(500);
        expect(runs()).toBe(1);
        expect(claim()).toBeUndefined();
        await act({ kind: 'switch', name: 'checkWork', on: false });
      }, 240_000);

      it.runIf(e.name === 'Claude Code')('a test run in the background: silent', async () => {
        await fresh();
        await turn(edit(), shell('sleep 1 && npm test', { background: true }), CLAIM);
        await settled();
        expect(claim()).toBeUndefined();
      }, 240_000);
    });
  });
}
