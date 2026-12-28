import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import { CodexEngine } from '../../src/engines/cli/codex';
import { readNote } from '../../src/shared/agentNote';
import { declinedWord } from '../../src/shared/steps';
import type { EngineId, ToolPart } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
import { cachePluginPackage, dropPluginPackage } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Learning from what the user does, in whole chats with each engine's real CLI: files on disk say
 * what was changed and put back, and the model's server what it was asked and told.
 */
type LearnMock = Mock & { lessons: { reply?: string }; learn: { did?: string; line?: string; requests: { kind: string; text: string }[] } };
const DIST = path.resolve('dist');

for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin || !existsSync(path.join(DIST, 'outputHook.js')))(`learning: ${e.name}`, () => {
    let mock: LearnMock;
    let r: Awaited<ReturnType<(typeof EVERY_ENGINE)[number]['make']>>;
    let host: FakeHost;
    let chat: ChatController;
    const aids = () => host.view!.aids;
    const file = (name: string) => path.join(host.cwd()!, name);
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    const idle = (before: number, what: string) => host.until((v) => v.activity === 'idle' && replies() > before, 90_000, what);
    const say = async (text: string) => {
      const before = replies();
      const from = mock.log.length;
      await chat.handleMessage({ type: 'send', text });
      await idle(before, `the reply to "${text.slice(0, 30)}"`);
      // The workspace's picture at the end of the reply: what the user changes comes after it.
      await sleep(700);
      return mock.log.slice(from).map((l) => JSON.stringify(l.body)).join('\n');
    };
    const act = (action: object) => chat.handleMessage({ type: 'aids', action } as never);
    const shell = (command: string) => ('shell' in r && r.shell ? r.shell(command) : '');
    const fresh = () => chat.handleMessage({ type: 'newSession' });

    beforeAll(async () => {
      if (e.name === 'OpenCode 1') cachePluginPackage(e.bin!, true);
      mock = createMockLlm() as LearnMock;
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false, 'secrets.checkOutput': false, 'agentHelpers.reviewer': false });
      r.ctx.outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: DIST, key: () => 'k', enabled: () => r.ctx.config('secrets.checkOutput', true), whenUnchecked: () => 'stop', options: () => ({}), ask: async () => 'stop', rule: (c) => chat?.aids.lessons.before(c), hasRules: () => chat?.aids.lessons.stops() ?? false });
      if (e.id === 'codex') {
        await r.engine.dispose();
        r.engine = new CodexEngine(r.ctx);
        await r.engine.start();
      }
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      // Writes one of three files, each with a comment that says what the code says.
      writeFileSync(file('make.cjs'), "const n = process.argv[2]; require('fs').writeFileSync('part' + n + '.ts', '// add ' + n + ' to the total\\nexport const part' + n + ' = ' + n + ';\\n');");
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
    }, 300_000);
    beforeEach(async () => {
      await host.until((v) => v.activity === 'idle', 60_000, 'the chat to be idle');
      await host.state.update('learn.did', undefined);
      host.confirms.push(true);
      await act({ kind: 'lessonsClear' });
      host.confirms.length = 0;
      mock.learn.requests.length = 0;
      mock.learn.did = mock.learn.line = mock.lessons.reply = undefined;
      for (const n of [1, 2, 3, 4]) rmSync(file(`part${n}.ts`), { force: true });
      await fresh();
    });
    afterAll(async () => {
      chat?.dispose();
      r?.ctx.outputs?.dispose();
      await r?.engine.dispose();
      await r?.close();
      await mock?.close();
      dropPluginPackage();
    }, 60_000);

    // Direct BYOK has no shell of its own; its files come from MCP servers, which change them the same way.
    it.skipIf(e.id === 'direct')('offers one rule at the third change of a kind that is put back, from the chat or a review, and holds it', async () => {
      mock.learn.did = JSON.stringify({ common: 'comments that repeat the code', rule: 'No comments that repeat the code' });
      for (const n of [1, 2, 3]) {
        if (n > 1) await fresh();
        await say(`Write part ${n} ${shell(`node make.cjs ${n}`)}`);
        const v = await host.until((s) => s.changes.turns.at(-1)?.files.some((f) => f.path === `part${n}.ts`) === true, 30_000, 'the change');
        const { turnId } = v.changes.turns.at(-1)!;
        // The second one from the editor's title bar, which was not noticed before.
        if (n === 2) {
          await chat.handleMessage({ type: 'reviewChanges', turnId, path: `part${n}.ts` });
          await chat.reviewAction('undo');
        } else await chat.handleMessage({ type: 'undoChanges', turnId, paths: [`part${n}.ts`] });
        expect(existsSync(file(`part${n}.ts`)), 'put back').toBe(false);
        if (n < 3) expect(mock.learn.requests).toEqual([]);
      }
      const v = await host.until((s) => !!s.aids.lessons.offer, 60_000, 'the rule');
      expect(v.aids.lessons.offer).toMatchObject({ text: 'No comments that repeat the code', from: 'undid', did: { title: 'You undid this 3 times.', asks: [1, 2, 3].map((n) => ({ text: `// add ${n} to the total` })) } });
      expect(mock.learn.requests).toHaveLength(1);
      expect(mock.learn.requests[0].text).toContain('+ // add 2 to the total');
      await act({ kind: 'lessonSave', text: v.aids.lessons.offer!.text, all: false });
      expect(aids().lessons.list).toMatchObject([{ text: 'No comments that repeat the code', from: 'undid' }]);
      await fresh();
      expect(await say('Write part 4')).toContain('- No comments that repeat the code');
    }, 400_000);

    it.skipIf(e.id === 'direct')('notices lines the user writes again by hand, and no formatting', async () => {
      mock.learn.did = JSON.stringify({ common: 'named exports', rule: 'Use functions, not constants' });
      for (const n of [1, 2, 3]) {
        if (n > 1) await fresh();
        await say(`Write part ${n} ${shell(`node make.cjs ${n}`)}`);
        const text = readFileSync(file(`part${n}.ts`), 'utf8');
        writeFileSync(file(`part${n}.ts`), text.replace(/\n/g, '\n  '));
        await say('Thanks');
        expect((host.state.get('learn.did') as unknown[] | undefined) ?? [], 'indenting is no rewrite').toHaveLength(n - 1);
        writeFileSync(file(`part${n}.ts`), `export function part() {\n  return ${n};\n}\n`);
        await say('Go on');
        if (n < 3) await host.until(() => (host.state.get('learn.did') as unknown[] | undefined)?.length === n, 20_000, `rewrite ${n}`);
      }
      const v = await host.until((s) => !!s.aids.lessons.offer, 60_000, 'the rule');
      expect(v.aids.lessons.offer).toMatchObject({ text: 'Use functions, not constants', from: 'rewrote' });
    }, 400_000);

    it('offers the line an own skill lacks, adds it for every engine, and goes back', async () => {
      const steps = '1. Raise the version.\n2. Tag and push.';
      await act({ kind: 'skillDraft' });
      await act({ kind: 'skillSave', name: 'ship it', when: 'When a version is released', steps, auto: false, all: false });
      const id = aids().skills.own.find((o) => o.name === 'ship-it')!.id;
      const onDisk = () => readFileSync(path.join(host.cwd()!, '.agents', 'skills', 'ship-it', 'SKILL.md'), 'utf8');
      try {
        await say('/ship-it 1.9');
        await say('Which version is that?');
        expect(aids().learn.skill, 'the model sees no gap').toBeUndefined();
        await fresh();
        mock.learn.line = JSON.stringify({ lacks: true, line: 'Run pnpm test. Stop if it fails.', after: 1 });
        await say('/ship-it 2.0');
        await say('You forgot to run the tests before the tag');
        const v = await host.until((s) => !!s.aids.learn.skill, 60_000, 'the line');
        expect(v.aids.learn.skill).toMatchObject({ name: 'ship-it', line: 'Run pnpm test. Stop if it fails.', diff: [{ sign: ' ' }, { sign: '+', text: '2. Run pnpm test. Stop if it fails.' }, { sign: ' ', text: '3. Tag and push.' }] });
        expect(onDisk(), 'nothing before the click').not.toContain('pnpm test');
        await act({ kind: 'skillLineAdd' });
        expect(aids().learn.changed).toMatchObject({ name: 'ship-it' });
        expect(onDisk()).toContain('2. Run pnpm test. Stop if it fails.\n3. Tag and push.');
        await fresh();
        expect(await say('/ship-it 2.1'), 'the engine gets the new text').toContain('Run pnpm test. Stop if it fails.');

        const own = () => aids().skills.own.find((o) => o.id === id)!;
        expect(own().versions!.map((x) => x.what)).toEqual(['Run pnpm test. Stop if it fails.', 'First version']);
        // Changed by hand in between: that text is kept as a version too.
        writeFileSync(path.join(host.cwd()!, '.agents', 'skills', 'ship-it', 'SKILL.md'), onDisk().replace('3. Tag and push.', '3. Tag only.'));
        await act({ kind: 'skillBack', id, at: own().versions!.at(-1)!.at });
        expect(onDisk()).toContain(steps);
        expect(onDisk()).not.toContain('pnpm test');
        expect(own().versions!.map((x) => x.what)).toEqual(['Back to: First version', 'Edited by hand', 'Run pnpm test. Stop if it fails.', 'First version']);
      } finally {
        host.confirms.push(true);
        await act({ kind: 'skillRemove', id });
        host.confirms.length = 0;
      }
    }, 400_000);

    it.skipIf(e.id === 'direct')('asks why after Deny, tells the agent, learns from the reason, and offers to stop what is denied three times', async () => {
      const was = { ...r.ctx.settings };
      Object.assign(r.ctx.settings, { 'claudeCode.permissionMode': 'default', 'codex.sandbox': 'workspace-write' });
      chat.onGuardConfigChanged();
      await chat.setApprovals('ask');
      // Codex asks only before a step leaves its sandbox.
      const publish = (n: number) => (e.id === 'codex' ? `[[tool:exec_command ${JSON.stringify({ cmd: `npm publish --tag t${n}`, sandbox_permissions: 'require_escalated', justification: 'Publish it?', yield_time_ms: 20_000 })}]]` : shell(`npm publish --tag t${n}`));
      try {
        const deny = async (n: number) => {
          void chat.handleMessage({ type: 'send', text: `Do it ${n} ${publish(n)}` });
          const v = await host.until((s) => s.permissions.length > 0, 60_000, 'the question');
          await chat.handleMessage({ type: 'permissionReply', requestId: v.permissions[0].id, reply: 'reject' });
          await host.until((s) => s.activity === 'idle', 60_000, 'the end of the turn');
          await sleep(300);
        };
        await deny(1);
        expect(aids().learn.denied).toMatchObject({ command: 'npm publish --tag t1' });
        mock.lessons.reply = JSON.stringify({ holds: 'later chats', lesson: 'We never publish from a laptop', when: '', always: true, never: '', replaces: 0 });
        const from = mock.log.length;
        const before = replies();
        await act({ kind: 'denyWhy', text: 'Our CI does that' });
        await idle(before, 'the answer to the reason');
        expect(aids().learn.denied).toBeUndefined();
        expect(mock.log.slice(from).map((l) => JSON.stringify(l.body)).join('\n')).toContain('Our CI does that');
        mock.lessons.reply = undefined;

        for (const n of [2, 3]) {
          await fresh();
          await deny(n);
        }
        const v = await host.until((s) => !!s.aids.lessons.offer, 30_000, 'the rule');
        expect(v.aids.lessons.offer).toMatchObject({ text: 'Never run `npm publish`', from: 'denied', stop: true });
        await act({ kind: 'lessonSave', text: v.aids.lessons.offer!.text, all: false });
        expect(aids().lessons.list.find((l) => l.from === 'denied')!.run).toMatchObject({ never: 'npm publish', stop: true });
        // How the step reads in the chat: denied, not failed.
        const steps = host.view!.messages.flatMap((m) => m.parts).filter((p): p is ToolPart => p.type === 'tool');
        expect(steps.map((p) => declinedWord(p)), JSON.stringify(steps)).toEqual([e.id === 'codex' ? 'Declined' : 'You denied']);
      } finally {
        await chat.setApprovals('auto');
        Object.assign(r.ctx.settings, was);
        chat.onGuardConfigChanged();
      }
    }, 400_000);

    it('tells once that a newer version of the model is out, switches with the effort, and goes back', async () => {
      const real = r.engine.listProviders.bind(r.engine);
      const provider = r.model.providerId;
      const sends = e.id === 'claude-code' || e.id === 'direct';
      const levels = [{ id: 'low' }, { id: 'medium' }, { id: 'high' }];
      let out = ['claude-opus-5-5'];
      // Claude Code's own list has both. The other engines get them beside the test's models.
      if (e.id !== 'claude-code') r.engine.listProviders = async () => (await real()).map((p) => (p.id === provider ? { ...p, models: [...p.models, ...out.map((modelId) => ({ providerId: provider, modelId, name: modelId.replace('claude-opus-5-', 'Claude Opus 5.'), efforts: levels, supportsTools: true }))] } : p));
      const list = async (what: string, ok: (v: NonNullable<typeof host.view>) => boolean) => {
        // One that is asked for while the list is being read joins that reading, which may have the old list.
        for (let i = 0; i < 20 && !ok(host.view!); i++) {
          await chat.handleMessage({ type: 'modelsShown' });
          await sleep(1000);
        }
        await host.until(ok, 1_000, what);
      };
      const has = (id: string) => (v: NonNullable<typeof host.view>) => v.providers.some((p) => p.models.some((m) => m.modelId === id));
      const old = { providerId: provider, modelId: 'claude-opus-5-5' };
      const was = { effort: host.view!.effort, model: host.view!.model };
      const newer = () => aids().learn.newer;
      chat.modelCheckIntervalMs = 0;
      try {
        await fresh();
        await list('Opus 5.5', has('claude-opus-5-5'));
        await chat.handleMessage({ type: 'setModel', model: old });
        await chat.handleMessage({ type: 'setEffort', effort: 'medium' });
        expect(host.view!.effort).toBe('medium');
        if (e.id === 'claude-code') {
          expect(newer(), 'picked with the newer one in the list: that was the answer').toBeUndefined();
          await host.state.update('models.told', undefined);
        }
        out = ['claude-opus-5-5', 'claude-opus-5-6', 'claude-opus-5-6-fast', 'claude-sonnet-5-6'];
        await list('the newer model', (v) => !!v.aids.learn.newer);
        expect(newer()).toMatchObject({ engine: e.id, from: 'Opus 5.5', to: 'Opus 5.6' });
        expect(newer()!.note).toContain('Your medium effort stays.');
        expect(host.view!.model, 'nothing switches by itself').toEqual(old);

        await act({ kind: 'newerSwitch' });
        const chosen = host.view!.providers.flatMap((p) => p.models).find((m) => m.modelId === host.view!.model!.modelId)!;
        // The account's own list may call it `opus`.
        expect(chosen.resolvedId ?? chosen.modelId).toBe('claude-opus-5-6');
        expect(host.view!.effort).toBe('medium');
        expect(host.state.get(`model.${e.id}`)).toMatchObject({ modelId: chosen.modelId });
        expect(newer()).toBeUndefined();
        expect(aids().learn.moved).toMatchObject({ from: 'Opus 5.5', text: 'Opus 5.6 from now on, medium effort' });
        if (sends) {
          expect(await say('Which model are you?')).toContain('"model":"claude-opus-5-6"');
          expect(aids().learn.moved, 'over with the next message').toBeUndefined();
          await chat.handleMessage({ type: 'setModel', model: old });
          await host.state.update('models.told', undefined);
          await list('the card again', (v) => !!v.aids.learn.newer);
          await act({ kind: 'newerSwitch' });
        }
        await act({ kind: 'newerBack' });
        expect(host.view!.model).toEqual(old);
        expect(host.view!.effort).toBe('medium');
        expect(newer(), 'going back is a no').toBeUndefined();
        if (sends) expect(await say('And now?')).toContain('"model":"claude-opus-5-5"');

        await host.state.update('models.told', undefined);
        await list('the card a third time', (v) => !!v.aids.learn.newer);
        await act({ kind: 'newerKeep' });
        await chat.handleMessage({ type: 'modelsShown' });
        await sleep(800);
        expect(newer(), 'kept: not told about this one again').toBeUndefined();

        await host.state.update('models.told', undefined);
        await list('the card a fourth time', (v) => !!v.aids.learn.newer);
        await act({ kind: 'newerNever' });
        expect(r.ctx.config('chat.newerModels', true)).toBe(false);
        await chat.handleMessage({ type: 'modelsShown' });
        await sleep(800);
        expect(newer()).toBeUndefined();
      } finally {
        r.engine.listProviders = real;
        delete (r.ctx.settings as Record<string, unknown>)['chat.newerModels'];
        await chat.handleMessage({ type: 'modelsShown' });
        await sleep(500);
        await chat.handleMessage({ type: 'setModel', model: was.model! });
        await chat.handleMessage({ type: 'setEffort', effort: was.effort ?? null });
        chat.modelCheckIntervalMs = 15_000;
      }
    }, 240_000);

    it('starts a project without a model with the one the user works with', async () => {
      expect(host.view!.messages.some((m) => m.parts.some((p) => p.type === 'text' && readNote(p.text)))).toBe(false);
      for (let i = 0; i < 3; i++) await say(`Hello ${i}`);
      const shared = host.state;
      expect(JSON.stringify((shared.get('learn.models') as Record<string, unknown>)[e.id])).toContain(r.model.modelId);
      const saved = host.state.get(`model.${e.id}`);
      await host.state.update(`model.${e.id}`, undefined);
      try {
        chat.modelCheckIntervalMs = 0;
        await chat.handleMessage({ type: 'modelsShown' });
        await sleep(1500);
        expect(host.view!.model).toMatchObject(r.model);
      } finally {
        chat.modelCheckIntervalMs = 15_000;
        await host.state.update(`model.${e.id}`, saved);
      }
    }, 240_000);
  });
}
