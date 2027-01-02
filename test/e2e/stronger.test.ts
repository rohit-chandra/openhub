import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import { readNote } from '../../src/shared/agentNote';
import type { AidsAction } from '../../src/shared/aids';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { until } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * "A stronger model when the agent is stuck", in whole chats on the real CLIs. The commands really
 * fail, and the model's server says which model each request asked for. What the failing command
 * prints decides what the model does with it: with the marker of a command in it, the model that
 * gets it runs that command, like one that fixes what it read.
 */
const TOKEN = 'gh' + 'p_' + 'aB3dE5gH7jK9mN1pQ3sT5vW7yZ9bD1fH3jL5';
const CHECK = `const fs = require('fs'), path = require('path');
const lab = fs.readFileSync(path.join(__dirname, 'lab.txt'), 'utf8').trim();
const at = (f) => path.join(lab, f);
const good = () => fs.readFileSync(path.join(__dirname, 'pay.js'), 'utf8').trim() === 'module.exports = 40;';
// An engine may start the fix and this at once: with "patient" it waits for the fix.
const end = Date.now() + (fs.existsSync(at('patient')) ? 8000 : 0);
(function look() {
  if (good()) return console.log('\\u2139 fail 0');
  if (Date.now() < end) return setTimeout(look, 100);
  console.log('\\u2716 keeps the limit (1.2ms)\\nExpected 40\\nusing token ${TOKEN}\\n\\u2139 fail 1');
  if (fs.existsSync(at('fix.txt'))) console.log(fs.readFileSync(at('fix.txt'), 'utf8'));
  process.exitCode = 1;
})();
`;
const EDIT = "require('fs').writeFileSync('pay.js', 'module.exports = ' + process.argv[2] + ';\\n');\n";
const SLOW = "require('fs').writeFileSync(require('path').join(require('fs').readFileSync('lab.txt', 'utf8').trim(), 'slow'), '');\nsetTimeout(() => {}, 60000);\n";

// Grok's list has no two models that differ in strength by their names.
for (const e of EVERY_ENGINE.filter((x) => x.id !== 'direct' && x.id !== 'grok')) {
  describe.skipIf(!e.bin)(`a stronger model for a stuck agent: ${e.name} (real CLI + mock model)`, () => {
    const weak = e.id === 'codex' ? 'gpt-6-luna' : 'claude-sonnet-5-5';
    const strong = e.id === 'codex' ? 'gpt-6.2-sol' : 'claude-opus-5-6';
    const names = e.id === 'codex' ? ['GPT-6-Luna', 'GPT-6.2-Sol'] : ['Sonnet 5.5', 'Opus 5.6'];
    const levels = e.id !== 'codex';
    let mock: Mock;
    let r: Awaited<ReturnType<typeof e.make>>;
    let host: FakeHost;
    let chat: ChatController;
    let outputs: OutputCheck;
    let project: string;
    let from: { providerId: string; modelId: string };
    const lab = (f: string) => path.join(r.ctx.dir, f);
    const shell = (c: string) => (r as Rig).shell(c);
    const act = (action: AidsAction) => chat.handleMessage({ type: 'aids', action });
    const say = (text: string) => chat.handleMessage({ type: 'send', text });
    const aids = () => host.view!.aids;
    const notes = () => host.view!.messages.filter((m) => m.role === 'user').flatMap((m) => readNote(m.parts.map((p) => (p.type === 'text' ? p.text : '')).join(''))?.title ?? []);
    /** The models of the requests since `n` that carry the words. */
    const asked = (n: number, words: string) => [...new Set(mock.log.slice(n).filter((l) => JSON.stringify(l.body).includes(words)).map((l) => String(l.body.model)))];
    /** The model of the chosen entry, whatever the account's list calls it. */
    const chosen = () => {
      const m = host.view!.model!;
      const info = host.view!.providers.flatMap((p) => p.models).find((x) => x.providerId === m.providerId && x.modelId === m.modelId)!;
      return info.resolvedId ?? info.modelId;
    };
    const fresh = async (value = 41) => {
      await chat.handleMessage({ type: 'newSession' });
      for (const f of ['fix.txt', 'patient', 'slow']) rmSync(lab(f), { force: true });
      writeFileSync(path.join(project, 'pay.js'), `module.exports = ${value};\n`);
      await chat.handleMessage({ type: 'setModel', model: from });
      if (levels) await chat.handleMessage({ type: 'setEffort', effort: 'low' });
    };

    beforeAll(async () => {
      mock = createMockLlm();
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false, 'agentHelpers.reviewer': false });
      project = r.ctx.cwd()!;
      for (const [f, text] of Object.entries({ 'package.json': JSON.stringify({ name: 'pay', scripts: { test: 'node check.js' } }), 'lab.txt': r.ctx.dir, 'check.js': CHECK, 'edit.js': EDIT, 'slow.js': SLOW, 'pay.js': 'module.exports = 41;\n' })) writeFileSync(path.join(project, f), text);
      if (e.id === 'codex') r.ctx.settings['codex.models'] = [weak, strong];
      if (e.id === 'opencode') {
        // Two models of one maker beside the test's own, as the user's configuration would have them.
        const file = path.join(project, 'opencode.json');
        const config = JSON.parse(readFileSync(file, 'utf8'));
        const two = e.name === 'OpenCode 2';
        for (const id of [weak, strong]) (two ? config.providers : config.provider).mock.models[id] = { name: id.replace('claude-sonnet-5-5', 'Claude Sonnet 5.5').replace('claude-opus-5-6', 'Claude Opus 5.6'), ...(two ? { variants: ['low', 'high'].map((l) => ({ id: l, body: { reasoning_effort: l } })) } : { reasoning: true, variants: { low: { reasoningEffort: 'low' }, high: { reasoningEffort: 'high' } } }) };
        writeFileSync(file, JSON.stringify(config));
        await r.engine.restart();
      }
      host = new FakeHost(r.ctx);
      outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: path.resolve('dist'), key: () => 'test-key', enabled: () => true, whenUnchecked: () => 'stop', options: () => chat.checkOptions(), ask: async () => 'stop' });
      Object.defineProperty(host, 'outputs', { get: () => outputs });
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setApprovals', mode: 'auto' });
      const v = await host.until((s) => s.providers.some((p) => p.models.some((m) => (m.resolvedId ?? m.modelId) === strong && !m.unlisted)), 60_000, 'the models');
      const info = v.providers.flatMap((p) => p.models).find((m) => (m.resolvedId ?? m.modelId) === weak)!;
      from = { providerId: info.providerId, modelId: info.modelId };
      r.engine.onEvent((ev) => ev.type === 'permission.asked' && void r.engine.replyPermission?.(ev.request.sessionId, ev.request.id, 'once').catch(() => undefined));
    }, 180_000);
    afterAll(async () => {
      chat?.dispose();
      outputs?.dispose();
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('circles: one click stops the reply, the other model gets the failure and solves it, and Back restores model and effort', async () => {
      await fresh();
      const test = shell('node check.js');
      await say(`[[all]] The limit is wrong. ${test}${test}${test}${shell('node slow.js')}`);
      const v = await host.until((x) => !!x.aids.circle, 90_000, 'the card');
      expect(v.aids.circle).toMatchObject({ title: 'Same command failed 3 times', detail: 'node check.js' });
      expect(v.aids.circle!.offer!.label).toBe(`Let ${names[1]} try`);
      expect(v.aids.circle!.offer!.note).toMatch(e.name === 'OpenCode 1' ? /^Served from this computer/ : /^Billed per token/);
      expect(chosen(), 'nothing switches by itself').toBe(weak);
      await until(() => existsSync(lab('slow')), 60_000, 'the command that runs on');
      expect(host.view!.activity).not.toBe('idle');

      const n = mock.log.length;
      writeFileSync(lab('patient'), '');
      await act({ kind: 'strongerTry' });
      await host.until((x) => x.activity === 'idle' && !!x.aids.stronger, 90_000, 'the other reply');
      expect(chosen()).toBe(strong);
      const title = `Switched to ${names[1]}: same command failed 3 times`;
      expect(notes().filter((t) => t === title)).toHaveLength(1);
      expect(asked(n, title), 'the request really went to the other model').toEqual([strong]);
      const told = JSON.stringify(mock.log.slice(n).map((l) => l.body));
      expect(told).toContain('question the first idea');
      expect(told).toContain('Expected 40');
      // The chat's own history has what the engine read by itself (`outputCheck.test.ts`); OpenHub's message does not.
      const mine = host.view!.messages.map((x) => x.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')).find((t) => t.includes(title))!;
      expect(mine).toContain('Expected 40');
      expect(mine).not.toContain(TOKEN);
      expect(aids().circle).toBeUndefined();
      expect(aids().stronger!.solved, 'it did not run it: no claim').toBeUndefined();
      expect(aids().stronger!.back).toBe(`Back to ${names[0]}`);

      const m = mock.log.length;
      await say(`[[all]] go on ${shell('node edit.js 40')}${test}`);
      await host.until((x) => x.activity === 'idle' && !!x.aids.stronger?.solved, 90_000, 'solved');
      expect(asked(m, 'go on'), 'later messages stay with it').toEqual([strong]);
      expect(aids().stronger!.solved).toBe(`${names[1]} solved it`);

      await act({ kind: 'strongerBack' });
      expect(host.view!.model).toEqual(from);
      if (levels) expect(host.view!.effort).toBe('low');
      expect(aids().stronger).toBeUndefined();
      const k = mock.log.length;
      await say('and now?');
      await host.until((x) => x.activity === 'idle' && mock.log.length > k, 60_000, 'the last reply');
      expect(asked(k, 'and now?')).toEqual([weak]);
    }, 300_000);

    it('checks that still fail: the other model gets them, fixes it, and the checks say so', async () => {
      await fresh(40);
      r.ctx.settings['agentHelpers.checkWork'] = true;
      try {
        await say(`raise the limit ${shell('node edit.js 41')}`);
        const v = await host.until((x) => x.aids.work.view?.status === 'failed', 120_000, 'the card');
        expect(v.aids.work.view).toMatchObject({ title: '1 test still fails', tries: 1 });
        expect(v.aids.work.view!.offer!.label).toMatch(/^Let .* try$/);
        const n = mock.log.length;
        await act({ kind: 'strongerTry' });
        await host.until((x) => x.activity === 'idle' && x.aids.work.view?.status === 'failed' && !!x.aids.stronger, 120_000, 'its own checks');
        expect(asked(n, 'They still fail after one try at fixing it')).toEqual([strong]);
        expect(aids().work.view!.offer, 'offered once').toBeUndefined();
        expect(aids().stronger!.solved).toBeUndefined();

        await say(`once more ${shell('node edit.js 40')}`);
        await host.until((x) => x.activity === 'idle' && x.aids.work.view?.status === 'passed' && !!x.aids.stronger?.solved, 120_000, 'solved');
        await act({ kind: 'strongerBack' });
        expect(chosen()).toBe(weak);
      } finally {
        r.ctx.settings['agentHelpers.checkWork'] = false;
      }
    }, 300_000);

    it('× is a no for the chat, and the card of an ended reply still works', async () => {
      await fresh();
      const test = shell('node check.js');
      await say(`[[all]] look ${test}${test}${test}`);
      await host.until((x) => x.activity === 'idle' && !!x.aids.circle?.offer, 90_000, 'the card after the reply');
      await act({ kind: 'strongerNo' });
      expect(aids().circle).toBeUndefined();
      await sleep(300);
      await say(`[[all]] look again ${test}${test}${test}`);
      await host.until((x) => !!x.aids.circle, 90_000, 'the card as it was');
      expect(aids().circle!.offer).toBeUndefined();
      await host.until((x) => x.activity === 'idle' && !x.aids.circle, 90_000, 'its end');
      expect(chosen()).toBe(weak);
    }, 240_000);
  });
}
