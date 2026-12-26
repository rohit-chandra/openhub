import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OutputCheck } from '../../src/core/outputCheck';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { readNote } from '../../src/shared/agentNote';
import type { AidsAction } from '../../src/shared/aids';
import type { ViewState } from '../../src/shared/protocol';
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
 * "Check the work after a change" as the user meets it: the whole chat on the real CLIs, a project
 * whose `npm test` really runs, and an agent (the mock model) that edits through its own shell.
 * What the failing test prints decides what the model does next: with the marker of a command in
 * it, the model runs that command, like an agent that fixes what it read.
 */
const TOKEN = 'gh' + 'p_' + 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5';
const CHECK = `const fs = require('fs'), path = require('path');
const lab = fs.readFileSync(path.join(__dirname, 'lab.txt'), 'utf8').trim();
const at = (f) => path.join(lab, f);
fs.appendFileSync(at('runs.log'), process.cwd() + '\\n');
if (fs.existsSync(at('slow'))) setInterval(() => fs.writeFileSync(at('beat'), String(Date.now())), 50);
else if (fs.readFileSync('pay.js', 'utf8').trim() === 'module.exports = 40;') console.log('\\u2139 fail 0');
else {
  console.log('\\u2716 keeps the limit (1.2ms)\\nExpected 40\\nusing token ${TOKEN}\\n\\u2139 fail 1');
  // "late.txt" is for the second run on: what the user's Try again hands over.
  if (fs.existsSync(at('late.txt')) && fs.readFileSync(at('runs.log'), 'utf8').trim().split('\\n').length > 1) console.log(fs.readFileSync(at('late.txt'), 'utf8'));
  if (fs.existsSync(at('fix.txt'))) console.log(fs.readFileSync(at('fix.txt'), 'utf8'));
  process.exit(1);
}
`;
const EDIT = "require('fs').writeFileSync(process.argv[2], process.argv[2].endsWith('.js') ? 'module.exports = ' + process.argv[3] + ';\\n' : process.argv[3] + '\\n');\n";

for (const e of EVERY_ENGINE.filter((x) => x.id !== 'direct')) {
  describe.skipIf(!e.bin)(`the work is checked after a change: ${e.name} (real CLI + mock model)`, () => {
    let mock: Mock;
    let r: Awaited<ReturnType<typeof e.make>>;
    let host: FakeHost;
    let chat: ChatController;
    let project: string;
    let outputs: OutputCheck;
    const lab = (f: string) => path.join(r.ctx.dir, f);
    const runs = () => (existsSync(lab('runs.log')) ? readFileSync(lab('runs.log'), 'utf8').trim().split('\n') : []);
    const edit = (file: string, value: string | number) => (r as Rig).shell(`node edit.js ${file} ${value}`);
    const act = (action: AidsAction) => chat.handleMessage({ type: 'aids', action });
    const say = (text: string) => chat.handleMessage({ type: 'send', text });
    const work = (v: ViewState = host.view!) => v.aids.work.view;
    const notes = () => host.view!.messages.filter((m) => m.role === 'user').flatMap((m) => readNote(m.parts.map((p) => (p.type === 'text' ? p.text : '')).join(''))?.title ?? []);
    const given = () => JSON.stringify(mock.log.map((l) => l.body));
    const ended = (label: string) => host.until((v) => v.activity === 'idle' && !!work(v) && work(v)!.status !== 'running', 90_000, label);
    const quiet = async (label: string) => {
      await host.until((v) => v.activity === 'idle', 90_000, label);
      await sleep(1500);
      await host.until((v) => v.activity === 'idle', 90_000, label);
    };
    /** A new chat, with nothing left of the test before. */
    const fresh = async (value = 40) => {
      await chat.handleMessage({ type: 'newSession' });
      for (const f of ['runs.log', 'slow', 'beat', 'fix.txt', 'late.txt']) rmSync(lab(f), { force: true });
      writeFileSync(path.join(project, 'pay.js'), `module.exports = ${value};\n`);
    };

    beforeAll(async () => {
      mock = createMockLlm();
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false });
      project = r.ctx.cwd()!;
      writeFileSync(path.join(project, 'package.json'), JSON.stringify({ name: 'pay', scripts: { test: 'node check.js' } }));
      writeFileSync(path.join(project, 'lab.txt'), r.ctx.dir);
      writeFileSync(path.join(project, 'check.js'), CHECK);
      writeFileSync(path.join(project, 'edit.js'), EDIT);
      writeFileSync(path.join(project, 'pay.js'), 'module.exports = 40;\n');
      // A repository with a commit, so that a session can have a worktree.
      if (e.id === 'claude-code') {
        const git = (...a: string[]) => execFileSync('git', a, { cwd: project });
        git('init', '-q');
        git('add', '-A');
        git('-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-qm', 'first');
      }
      host = new FakeHost(r.ctx);
      outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: path.resolve('dist'), key: () => 'test-key', enabled: () => true, whenUnchecked: () => 'stop', options: () => chat.checkOptions(), ask: async () => 'stop' });
      Object.defineProperty(host, 'outputs', { get: () => outputs });
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await chat.handleMessage({ type: 'setApprovals', mode: 'auto' });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
      // OpenCode 1's test project asks before each command.
      r.engine.onEvent((ev) => ev.type === 'permission.asked' && void r.engine.replyPermission?.(ev.request.sessionId, ev.request.id, 'once').catch(() => undefined));
    }, 180_000);
    afterAll(async () => {
      chat?.dispose();
      outputs?.dispose();
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('runs nothing while it is off, and offers itself once; turned on there, the failure goes to the agent and its fix is checked', async () => {
      await fresh();
      writeFileSync(lab('fix.txt'), edit('pay.js', 40));
      await say(`raise the limit ${edit('pay.js', 41)}`);
      const v = await host.until((x) => work(x)?.status === 'offer', 90_000, 'the offer');
      expect(readFileSync(path.join(project, 'pay.js'), 'utf8'), 'the agent did edit').toBe('module.exports = 41;\n');
      expect(work(v)!.title).toBe('Run tests after each change?');
      expect(v.aids.on.checkWork).toBe(false);
      expect(runs()).toEqual([]);

      await act({ kind: 'workOn' });
      expect(r.ctx.settings['agentHelpers.checkWork']).toBe(true);
      const done = await host.until((x) => work(x)?.status === 'passed', 120_000, 'the fix to pass');
      expect(work(done)!.title).toBe('Tests passed');
      expect(notes(), 'told once').toEqual(['1 test fails, sent to the agent']);
      expect(runs()).toHaveLength(2);
      expect(readFileSync(path.join(project, 'pay.js'), 'utf8')).toBe('module.exports = 40;\n');
      const told = given();
      expect(told).toContain('keeps the limit');
      expect(told, 'the model never gets the secret the test printed').not.toContain(TOKEN);
      expect(JSON.stringify(host.view)).not.toContain(TOKEN);
    }, 300_000);

    it('a failure that stays goes to the agent once; then the user decides', async () => {
      await fresh();
      writeFileSync(lab('late.txt'), edit('pay.js', 40));
      await say(`raise the limit again ${edit('pay.js', 42)}`);
      const v = await ended('the card');
      expect(work(v)).toMatchObject({ status: 'failed', title: '1 test still fails', tries: 1, many: false });
      expect(work(v)!.output).toContain('Expected 40');
      expect(work(v)!.output).not.toContain(TOKEN);
      expect(runs()).toHaveLength(2);
      await quiet('nothing more');
      expect(notes(), 'never a loop').toHaveLength(1);
      expect(runs()).toHaveLength(2);

      await act({ kind: 'workAgain' });
      const done = await host.until((x) => work(x)?.status === 'passed', 120_000, 'the second try');
      expect(done.activity).toBe('idle');
      expect(notes()).toEqual(['1 test fails, sent to the agent', '1 test still fails, sent to the agent']);
      expect(runs()).toHaveLength(3);
    }, 300_000);

    it('Stop ends the check, and nothing is said to the agent', async () => {
      await fresh();
      writeFileSync(lab('slow'), '');
      await say(`change it ${edit('pay.js', 43)}`);
      await host.until((v) => work(v)?.status === 'running', 90_000, 'the check');
      expect(work()!.title).toBe('Running tests');
      await until(() => existsSync(lab('beat')), 30_000, 'the test to run');
      await act({ kind: 'workStop' });
      expect(work()).toBeUndefined();
      await sleep(2500);
      const beat = readFileSync(lab('beat'), 'utf8');
      await sleep(700);
      expect(readFileSync(lab('beat'), 'utf8'), 'the test itself ended, not only npm').toBe(beat);
      expect(notes()).toEqual([]);
      expect(work()).toBeUndefined();
    }, 240_000);

    it('a new message stops it and is answered; a change of texts is not checked', async () => {
      await fresh();
      writeFileSync(lab('slow'), '');
      await say(`change it ${edit('pay.js', 44)}`);
      await until(() => existsSync(lab('beat')), 90_000, 'the test to run');
      await say('and what is a limit?');
      expect(host.view!.scheduled, 'not queued behind the check').toEqual([]);
      await quiet('the answer');
      expect(host.view!.messages.some((m) => m.role === 'assistant' && JSON.stringify(m.parts).includes('and what is a limit?'))).toBe(true);
      const beat = readFileSync(lab('beat'), 'utf8');
      await sleep(700);
      expect(readFileSync(lab('beat'), 'utf8')).toBe(beat);
      expect(notes()).toEqual([]);
      expect(runs(), 'a question changed nothing: not checked').toHaveLength(1);

      await say(`write it down ${edit('NOTES.md', 'limit')}`);
      await quiet('the note');
      expect(existsSync(path.join(project, 'NOTES.md'))).toBe(true);
      expect(runs()).toHaveLength(1);
      expect(work()).toBeUndefined();
    }, 240_000);

    it('another chat stops it too, and off is off', async () => {
      await fresh();
      writeFileSync(lab('slow'), '');
      await say(`change it ${edit('pay.js', 45)}`);
      await until(() => existsSync(lab('beat')), 90_000, 'the test to run');
      await fresh();
      expect(work()).toBeUndefined();
      await act({ kind: 'switch', name: 'checkWork', on: false });
      await sleep(2500);
      rmSync(lab('beat'), { force: true });
      rmSync(lab('runs.log'), { force: true });
      await sleep(500);
      expect(existsSync(lab('beat')), 'it no longer runs').toBe(false);
      await say(`change it ${edit('pay.js', 46)}`);
      await quiet('the reply');
      expect(runs()).toEqual([]);
      expect(work(), 'answered: not offered again').toBeUndefined();
      await act({ kind: 'switch', name: 'checkWork', on: true });
    }, 240_000);

    // The compare and worktree tests have every engine's folder; that the check follows it is the same code for all.
    it.runIf(e.id === 'claude-code')('a session in a worktree is checked in its worktree', async () => {
      await fresh();
      await chat.handleMessage({ type: 'worktreeNext', on: true });
      expect(host.view!.worktrees.next).toBe(true);
      await say(`change it there ${edit('pay.js', 47)}`);
      await ended('the check in the worktree');
      const at = realpathSync(runs()[0]);
      expect(at).not.toBe(realpathSync(project));
      expect(at).toBe(realpathSync(host.view!.worktrees.list[0].path));
      expect(readFileSync(path.join(project, 'pay.js'), 'utf8')).toBe('module.exports = 40;\n');
    }, 240_000);
  });
}
