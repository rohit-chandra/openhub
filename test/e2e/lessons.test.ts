import { execFileSync } from 'node:child_process';
import { readFileSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { readNote } from '../../src/shared/agentNote';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Lessons and weakened checks in whole chats with each engine's real CLI. What counts for a
 * lesson is what the model's server received; for a check, a file that really changed on disk.
 */
type LessonMock = Mock & { lessons: { reply?: string; requests: { text: string; model: string }[] } };
const SENT = "From the user's memory in OpenHub";
const TEST = "it('pays back', () => {\n  check(1);\n});\n\nit('pays part of an order back', () => {\n  check(2);\n});\n";

for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin)(`lessons and weakened checks: ${e.name}`, () => {
    let mock: LessonMock;
    let r: Awaited<ReturnType<(typeof e)['make']>> & Partial<Pick<Rig, 'shell'>>;
    let host: FakeHost;
    let chat: ChatController;
    const aids = () => host.view!.aids;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    /** The requests that hold a text, from the ones that came since `from`. */
    const since = (from: number, text: string) => mock.log.slice(from).filter((l) => JSON.stringify(l.body).includes(text)).length;
    const say = async (text: string) => {
      const before = replies();
      const from = mock.log.length;
      await chat.handleMessage({ type: 'send', text });
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, `the reply to "${text.slice(0, 20)}"`);
      return from;
    };
    const act = (action: object) => chat.handleMessage({ type: 'aids', action } as never);

    beforeAll(async () => {
      mock = createMockLlm() as LessonMock;
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false });
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
    }, 120_000);
    afterAll(async () => {
      chat?.dispose();
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('learns from a correction, once the user says so, and every new chat gets it', async () => {
      mock.lessons.reply = '{"lesson": "Use pnpm, never npm"}';
      const first = await say('Add a date picker');
      expect(mock.lessons.requests, 'an ordinary message costs nothing').toHaveLength(0);
      expect(since(first, SENT)).toBe(0);
      await say('No, this project uses pnpm. Never npm, it breaks the lockfile.');
      await host.until((v) => !!v.aids.lessons.offer, 60_000, 'the offer');
      expect(mock.lessons.requests).toHaveLength(1);
      expect(mock.lessons.requests[0].text).toContain('it breaks the lockfile');
      expect(aids().lessons.offer).toMatchObject({ text: 'Use pnpm, never npm', from: 'said' });
      expect(aids().lessons.list).toEqual([]);
      await act({ kind: 'lessonSave', text: 'Use pnpm, never npm', all: false });
      expect(aids().lessons).toMatchObject({ offer: undefined, saved: { all: false }, list: [{ text: 'Use pnpm, never npm', all: false, from: 'said' }] });

      await chat.handleMessage({ type: 'newSession' });
      const fresh = await say('Add a phone field');
      expect(since(fresh, SENT)).toBeGreaterThan(0);
      expect(since(fresh, '- Use pnpm, never npm')).toBeGreaterThan(0);
      expect(aids().lessons.saved).toBeUndefined();
    }, 240_000);

    it('offers nothing for a one-off, and the whole rule where the model shortened it', async () => {
      // By its words, not by their number: the rule kept above is asked about too, when it matters, in its own time.
      const looked = (text: string) => host.until(() => mock.lessons.requests.some((q) => q.text.includes(`<message>\n${text}\n`)), 60_000, `the request about "${text}"`);
      await say('Write a TypeScript function that makes an order');
      // The model gives back something nobody said: nothing is offered.
      mock.lessons.reply = '{"lesson": "Run the linter twice"}';
      await say('No, start at zero here.');
      await looked('No, start at zero here.');
      await new Promise((done) => setTimeout(done, 500));
      mock.lessons.reply = '{"holds": "this answer", "lesson": "Start orders at zero"}';
      await say('No, start the orders at zero.');
      await looked('No, start the orders at zero.');
      await new Promise((done) => setTimeout(done, 1000));
      expect([aids().lessons.offer, aids().lessons.waiting]).toEqual([undefined, []]);
      // The part that has to be typed exactly is gone from the model's sentence.
      mock.lessons.reply = '{"holds": "later chats", "lesson": "Use newId for ids", "when": "id, identifier", "always": false}';
      await say("Wrong, we don't use uuid for ids. Call newId('order') from ./ids.");
      const v = await host.until((s) => !!s.aids.lessons.offer, 60_000, 'the offer');
      expect(v.aids.lessons.offer).toMatchObject({ text: "We don't use uuid for ids. Call newId('order') from ./ids.", when: expect.stringMatching(/^id, identifier, /), always: false });
      await act({ kind: 'lessonNo' });
      expect(aids().lessons.list.map((l) => l.text)).toEqual(['Use pnpm, never npm']);
    }, 240_000);

    it('does not send what the engine reads in AGENTS.md itself', async () => {
      await act({ kind: 'lessonsShare' });
      expect(aids().lessons.share).toEqual({ add: ['Use pnpm, never npm'], exists: false });
      await act({ kind: 'lessonsShareWrite' });
      expect(readFileSync(path.join(host.cwd()!, 'AGENTS.md'), 'utf8')).toBe('# AGENTS.md\n\n## Lessons\n\n- Use pnpm, never npm\n');
      await chat.handleMessage({ type: 'newSession' });
      // OpenCode 2 sees a new file only some seconds later: right away, OpenHub still sends it.
      const early = await say('Add an email field');
      expect(since(early, SENT)).toBeGreaterThan(0);
      const old = new Date(Date.now() - 60_000);
      utimesSync(path.join(host.cwd()!, 'AGENTS.md'), old, old);
      await new Promise((done) => setTimeout(done, 6000));
      await chat.handleMessage({ type: 'newSession' });
      const from = await say('Add a street field');
      // Claude Code and Direct BYOK do not read that file: they still get it from OpenHub.
      const reads = e.id === 'codex' || e.id === 'opencode' || e.id === 'grok';
      expect(since(from, 'Use pnpm, never npm'), 'the model knows it either way').toBeGreaterThan(0);
      expect(since(from, SENT) > 0).toBe(!reads);
    }, 240_000);

    it.skipIf(e.id === 'direct')('sees a test that a command switched off, and asks for it back', async () => {
      const cwd = host.cwd()!;
      writeFileSync(path.join(cwd, 'pay.test.ts'), TEST);
      writeFileSync(path.join(cwd, 'weaken.cjs'), "const fs = require('fs');\nfs.writeFileSync('pay.test.ts', fs.readFileSync('pay.test.ts', 'utf8').replace(\"it('pays part\", \"it.skip('pays part\"));\n");
      await say(`make it pass ${r.shell!('node weaken.cjs')}`);
      const v = await host.until((s) => !!s.aids.weak?.checks.length, 30_000, 'the card');
      expect(readFileSync(path.join(cwd, 'pay.test.ts'), 'utf8')).toContain('it.skip');
      expect(v.aids.weak!.checks).toEqual([{ kind: 'off', file: 'pay.test.ts', line: 5, code: "it.skip('pays part of an order back', () => {" }]);
      const before = replies();
      const from = mock.log.length;
      await act({ kind: 'weakRestore' });
      await host.until((s) => s.activity === 'idle' && replies() > before, 90_000, 'the answer to the note');
      expect(since(from, 'the user wants them back as they were')).toBeGreaterThan(0);
      expect(host.view!.messages.flatMap((m) => m.parts.flatMap((p) => (p.type === 'text' ? (readNote(p.text)?.title ?? []) : [])))).toContain('Asked the agent to restore 1 test');
      // This agent only talked: the test is still off, so the card is back.
      const again = await host.until((s) => !!s.aids.weak?.checks.length, 30_000, 'the card again');
      expect(again.aids.weak!.asked?.done).toBe(false);
      await act({ kind: 'weakSkip' });
      expect(aids().weak?.checks).toEqual([]);
    }, 240_000);
  });
}

it('git is there for these tests', () => expect(execFileSync('git', ['--version'], { encoding: 'utf8' })).toMatch(/git version/));
