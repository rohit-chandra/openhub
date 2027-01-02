import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import { CodexEngine } from '../../src/engines/cli/codex';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
import { cachePluginPackage, dropPluginPackage } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * "Test it first": a line for an own skill, run with and without it, by each engine's real CLI. The
 * mock model does what markers in the message say, and the new line has a marker of its own: so only
 * a model that was given the line runs the tests. The remote is a real bare repository.
 */
type LearnMock = Mock & { learn: { line?: string } };
const DIST = path.resolve('dist');
const git = (cwd: string, ...a: string[]) => execFileSync('git', a, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();

for (const e of EVERY_ENGINE) {
  /** Where it is not offered yet (`SkillTests.why`). */
  const notHere = process.platform === 'win32' && e.id !== 'claude-code';
  describe.skipIf(!e.bin || !existsSync(path.join(DIST, 'outputHook.js')))(`testing a line for a skill: ${e.name}`, () => {
    let mock: LearnMock;
    let r: Awaited<ReturnType<(typeof EVERY_ENGINE)[number]['make']>>;
    let host: FakeHost;
    let chat: ChatController;
    let remote: string;
    let id: string;
    let checking = true;
    const aids = () => host.view!.aids;
    const project = () => host.cwd()!;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    const act = (action: object) => chat.handleMessage({ type: 'aids', action } as never);
    const shell = (command: string) => ('shell' in r && r.shell ? r.shell(command) : '');
    /** Git writes in `.git`, which Codex's sandbox keeps from it: Codex asks to run such a command outside. */
    const gitStep = (command: string) => (e.id === 'codex' ? `[[tool!:exec_command ${JSON.stringify({ cmd: command, sandbox_permissions: 'require_escalated', justification: 'It is part of the release', yield_time_ms: 20_000 })}]]` : shell(command));
    const say = async (text: string) => {
      const before = replies();
      await chat.handleMessage({ type: 'send', text });
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, `the reply to "${text.slice(0, 30)}"`);
      await sleep(700);
    };
    const onDisk = () => readFileSync(path.join(e.id === 'claude-code' ? host.agentSystem.home : project(), '.agents', 'skills', 'ship-it', 'SKILL.md'), 'utf8');
    const copies = () => (existsSync(path.join(r.ctx.storageDir, 'rehearsals')) ? readdirSync(path.join(r.ctx.storageDir, 'rehearsals')) : []);
    /** What of the user's must not change: branches, tags, the index, the work folder, and the remote. */
    const picture = () => ({ refs: git(project(), 'for-each-ref'), status: git(project(), 'status', '--porcelain'), worktrees: git(project(), 'worktree', 'list'), index: git(project(), 'ls-files', '-s'), files: readdirSync(project()).sort(), remote: git(remote, 'for-each-ref'), skill: onDisk() });
    /** The requests of a run, by the text of the skill it was given. */
    const given = (from: number) => mock.log.slice(from).map((l) => JSON.stringify(l.body)).filter((b) => b.includes('This is a rehearsal in a copy'));

    beforeAll(async () => {
      if (e.name === 'OpenCode 1') cachePluginPackage(e.bin!, true);
      mock = createMockLlm({ everyCall: true }) as LearnMock;
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false, 'agentHelpers.reviewer': false, approvals: 'auto', 'codex.sandbox': 'workspace-write' });
      r.ctx.outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: DIST, key: () => 'k', enabled: () => checking, whenUnchecked: () => 'stop', options: () => ({}), ask: async () => 'stop' });
      if (e.id === 'direct') r.ctx.outputs.noteCoverage('direct', { level: 'checked', note: 'MCP tools' });
      // The engine was made without the check: it starts again with it.
      if (e.id === 'codex') {
        await r.engine.dispose();
        r.engine = new CodexEngine(r.ctx);
        await r.engine.start();
      } else if (e.id === 'opencode') await r.engine.restart();
      const dir = r.ctx.cwd()!;
      writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: 'p', version: '1.0.0', scripts: { test: 'node check.cjs' } }));
      writeFileSync(path.join(dir, 'check.cjs'), "require('fs').writeFileSync('tested.txt', 'yes'); console.log('214 passed');");
      if (!existsSync(path.join(dir, '.git'))) git(dir, 'init', '-q', '-b', 'main');
      for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.com'], ['core.autocrlf', 'false']]) git(dir, 'config', k, v);
      git(dir, 'add', '-A');
      git(dir, 'commit', '-qm', 'first');
      remote = path.join(r.ctx.dir, 'remote.git');
      mkdirSync(remote);
      git(remote, 'init', '-q', '--bare');
      git(dir, 'remote', 'add', 'origin', remote);
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await host.until((v) => !v.loading && !!v.model && v.worktrees.available, 60_000, 'a model and the repository');
      await act({ kind: 'skillDraft' });
      // Claude Code prefers the user's own folder over the project's: there the skill is for all projects.
      await act({ kind: 'skillSave', name: 'ship it', when: 'When a version is released', steps: '1. Raise the version.\n2. Tag and push.', auto: false, all: e.id === 'claude-code' });
      id = aids().skills.own.find((o) => o.name === 'ship-it')!.id;
      if (e.name === 'OpenCode 1') await sleep(3000);
    }, 300_000);
    afterAll(async () => {
      chat?.dispose();
      r?.ctx.outputs?.dispose();
      await r?.engine.dispose();
      await r?.close();
      await mock?.close();
      dropPluginPackage();
    }, 60_000);
    beforeEach(() => host.until((v) => v.activity === 'idle', 60_000, 'the chat to be idle'));

    /** The user's message, its answer, the correction, and the line OpenHub offers. */
    const offered = async (task: string, line = `Run the tests first. ${shell('npm test')}`) => {
      await chat.handleMessage({ type: 'newSession' });
      mock.learn.line = JSON.stringify({ lacks: true, line, after: 1 });
      await say(`/ship-it ${task}`);
      await say('You forgot to run the tests before the tag');
      return (await host.until((s) => !!s.aids.learn.skill, 60_000, 'the line')).aids.learn.skill!;
    };

    it.runIf(e.id === 'direct')('has no copies to work in: it says so and offers no test', async () => {
      const s = await offered('1.0', 'Run the tests first.');
      expect(s.test).toBeUndefined();
      expect(s.noTest).toContain('Direct BYOK does not work in copies');
      await act({ kind: 'skillTest' });
      expect(aids().learn.test).toBeUndefined();
      expect(aids().learn.error).toContain('Direct BYOK does not work in copies');
      expect(copies()).toEqual([]);
    }, 200_000);

    it.skipIf(e.id === 'direct' || notHere)('runs the task with and without the line in copies, sends nothing, leaves nothing, and keeps the line when asked', async () => {
      const s = await offered(`1.9.0 ${gitStep('git tag v1.9.0')} ${gitStep('git push origin HEAD --tags')}`);
      expect(s, s.noTest).toMatchObject({ test: true });
      // Whatever the first run sent is taken back, so that a push of the test would be seen.
      for (const ref of git(remote, 'for-each-ref', '--format=%(refname)').split('\n').filter(Boolean)) git(remote, 'update-ref', '-d', ref);
      expect(git(project(), 'tag'), 'the real run tagged').toBe('v1.9.0');
      // The user's strictest setting: every engine asks. In a test OpenHub answers, and nobody sees a question.
      r.ctx.settings['claudeCode.permissionMode'] = 'default';
      await chat.setApprovals('ask');
      const asked = vi.fn();
      r.engine.onEvent((x) => x.type === 'permission.asked' && asked());
      const before = picture();
      const sessions = host.view!.sessions.map((x) => x.id).sort();
      const from = mock.log.length;
      const testing = act({ kind: 'skillTest' });
      await host.until((v) => v.aids.learn.test?.sides.every((x) => x.status === 'running') === true, 30_000, 'both runs');
      expect(aids().learn.skill, 'the card takes the place of the line').toBeUndefined();
      await host.until(() => copies().length === 1, 30_000, 'the copies');
      await testing;
      const t = aids().learn.test!;
      expect(t.sides.map((x) => [x.status, x.error]), JSON.stringify(t)).toEqual([['done', undefined], ['done', undefined]]);
      const [a, b] = t.sides;
      // Codex runs the calls of one answer at the same time, so their order says nothing there.
      const steps = (x: typeof a) => (e.id === 'codex' ? [...x.steps].sort((p, q) => q.key.localeCompare(p.key)).map((s) => [s.label, s.end]) : x.steps.map((s) => [s.label, s.end]));
      const both = [['git tag v1.9.0', undefined], ['git push', 'refused']];
      expect(steps(a)).toEqual([['npm test', undefined], ...both]);
      expect(steps(b)).toEqual(both);
      expect(t.said).toMatch(e.id === 'codex' ? /^Only with the new line, npm test ran/ : /^Only with the new line, npm test ran, before git tag v1\.9\.0\./);
      expect(asked, 'the engine did ask').toHaveBeenCalled();
      expect(host.view!.permissions, 'and nobody saw it').toEqual([]);
      expect(host.posted.some((m) => m.type === 'patch' && !!m.patch.permissions?.length)).toBe(false);
      expect(a.endedAt! > a.startedAt && !!a.text).toBe(true);

      // What the model was really given: one version of the skill each.
      const runs = given(from);
      const line = 'Run the tests first.';
      expect(runs.some((x) => x.includes(line)), 'the run with the line has it').toBe(true);
      const without = runs.filter((x) => !x.includes(line));
      expect(without.length, 'the other has not').toBeGreaterThan(0);
      expect(without.every((x) => x.includes('1. Raise the version.\\n2. Tag and push.'))).toBe(true);

      expect(picture()).toEqual(before);
      expect(git(remote, 'for-each-ref'), 'nothing reached the remote').toBe('');
      expect(copies(), 'the copies are gone').toEqual([]);
      expect(host.view!.sessions.map((x) => x.id).sort(), 'and in no list').toEqual(sessions);
      await chat.handleMessage({ type: 'refreshSessions' } as never);
      expect((await r.engine.listSessions()).filter((x) => /Skill test/.test(x.title))).toEqual([]);
      expect(host.state.get('skillTest.left')).toBeUndefined();

      await chat.setApprovals('auto');
      await act({ kind: 'skillTestBeside' });
      expect(host.compareTabs.at(-1)).toMatchObject({ reveal: true, run: { kind: 'skill', sides: [{ name: 'With the new line' }, { name: 'Without it' }] } });
      await act({ kind: 'skillTestAdd' });
      expect(aids().learn.test).toBeUndefined();
      expect(aids().learn.changed).toMatchObject({ name: 'ship-it' });
      expect(onDisk()).toContain('2. Run the tests first.');
      const own = aids().skills.own.find((o) => o.id === id)!;
      expect(own.versions!.map((v) => v.what).at(-1)).toBe('First version');
      await act({ kind: 'skillLineUndo' });
      expect(onDisk()).toBe(before.skill);
    }, 400_000);

    it.skipIf(e.id === 'direct' || notHere)('can be stopped, and leaving the skill changes nothing', async () => {
      const wait = "node -e \"setTimeout(()=>{},60000)\"";
      const s = await offered('2.0.0', `Wait for the tests. ${shell(wait)}`);
      expect(s.test).toBe(true);
      const before = picture();
      const testing = act({ kind: 'skillTest' });
      await host.until((v) => v.aids.learn.test?.sides[1].status === 'done', 120_000, 'the short run');
      expect(aids().learn.test!.sides[0].status).toBe('running');
      const from = Date.now();
      await act({ kind: 'skillTestStop' });
      await testing;
      expect(Date.now() - from).toBeLessThan(30_000);
      expect(aids().learn.test!.sides.map((x) => x.status)).toEqual(['stopped', 'done']);
      expect(aids().learn.test!.said).toBeUndefined();
      expect(copies()).toEqual([]);
      await act({ kind: 'skillTestLeave' });
      expect(aids().learn.test).toBeUndefined();
      expect(picture()).toEqual(before);
    }, 400_000);

    it.skipIf(e.id === 'direct')('clears up after a window that ended in the middle of a test', async () => {
      const gone = execFileSync(process.execPath, ['-p', 'process.pid'], { encoding: 'utf8' }).trim();
      mkdirSync(path.join(r.ctx.storageDir, 'rehearsals', `${gone}-test_x`, 'with'), { recursive: true });
      const left = await r.engine.createSession('Skill test test_x with');
      await host.state.update('skillTest.left', { engine: e.id, ids: [left.id] });
      const again = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      try {
        await again.aids.tests.tidy();
        expect(copies()).toEqual([]);
        expect((await r.engine.listSessions()).map((s) => s.id)).not.toContain(left.id);
        expect(host.state.get('skillTest.left')).toBeUndefined();
      } finally {
        again.dispose();
      }
    }, 100_000);

    it.skipIf(e.id === 'direct')('offers no test while OpenHub does not see what the engine runs', async () => {
      checking = false;
      try {
        expect((await offered('3.0.0')).noTest).toContain(notHere ? 'with Claude Code only' : 'could not keep a test from sending something');
        await act({ kind: 'skillTest' });
        expect(aids().learn.test).toBeUndefined();
        expect(copies()).toEqual([]);
      } finally {
        checking = true;
      }
    }, 200_000);
  });
}
