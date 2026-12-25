import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { DESIGN_MARKER } from '../../src/shared/htmlPreview';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * The design canvas through the whole chat, with each engine's real CLI: the drawing reaches the
 * canvas while the model still writes it, a comment changes one design, and "Build this" sends the
 * agent to a file it can read (or asks for the code where the engine cannot change files).
 */
for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin)(`the design canvas: ${e.name}`, () => {
    let mock: Mock;
    let r: Omit<Rig, 'shell'>;
    let host: FakeHost;
    let chat: ChatController;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    const settled = async (before: number, what: string) => {
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, what);
      await expect.poll(() => host.designTab.view?.busy, { timeout: 5000 }).toBe(false);
    };
    const lastAsked = () => JSON.stringify(mock.log.filter((l) => /messages|completions|responses/.test(l.path)).map((l) => l.body));

    beforeAll(async () => {
      mock = createMockLlm();
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id });
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      chat.namer.settleMs = 30;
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

    it('/design draws three on the canvas while they are written', async () => {
      // A second try (CI, on slow machines) starts with a chat and a canvas of its own, not with what the first one drew.
      host.designTab = { open: false, updates: [], reveals: [] };
      if (replies() > 0) await chat.handleMessage({ type: 'newSession' });
      await chat.handleMessage({ type: 'send', text: '/design a booking confirmation for a hut app [[designs]]' });
      await settled(0, 'the designs');
      const { updates, view, reveals } = host.designTab;
      // It opened by itself, once, and the keyboard stayed in the chat.
      expect(reveals).toEqual(['open']);
      // In real time: many small steps, and the canvas opened on an unfinished design with others still to come.
      // Which one depends on the machine: a slow one gets the start of the reply in one piece, with A complete in it.
      const steps = updates.filter((u) => u.type === 'designText');
      // (OpenCode 1 hands text over about twice a second; the canvas spreads that out.)
      expect(steps.length).toBeGreaterThan(5);
      const first = updates[0].type === 'designs' ? updates[0].view.docs[0] : undefined;
      expect(first?.of).toBe(3);
      expect(first!.boards.length).toBeLessThan(3);
      expect(first!.boards.at(-1)!.drawing).toBe(true);
      // Every design after that was seen while it was drawn.
      const drawn = new Set(updates.flatMap((u) => (u.type === 'designText' ? [u.id] : u.view.docs.flatMap((d) => d.boards.filter((b) => b.drawing).map((b) => b.id)))));
      expect([...drawn]).toEqual(['A', 'B', 'C'].slice(first!.boards.length - 1));
      // Applying the steps one after another gives exactly the finished designs.
      expect(view!.docs).toHaveLength(1);
      expect(view!.docs[0]).toMatchObject({ key: 'hut-booking', title: 'Hut booking', of: 3 });
      expect(view!.docs[0].boards.map((b) => [b.id, b.name, b.width, b.height, b.drawing, b.cut])).toEqual(['A', 'B', 'C'].map((id) => [id, `option ${id}`, 390, 760, false, undefined]));
      for (const b of view!.docs[0].boards) expect(b.html).toMatch(new RegExp(`^<div style="min-height[^]*Heading ${b.id}[^]*Two beds &amp; breakfast[^]*Step 8 of[^]*</div>\\s*$`));
      // The model was told how; the user's own message does not show it.
      expect(lastAsked()).toContain('Draw designs on OpenHub');
    }, 180_000);

    it('a comment on a part changes that design and leaves the others', async () => {
      const [a, , c] = host.designTab.view!.docs[0].boards.map((b) => b.html);
      const n = replies();
      await chat.handleMessage({ type: 'designAction', action: { kind: 'comment', key: 'hut-booking', id: 'B', text: 'Shorter heading', part: 'heading "Heading B"', code: '<h1 style="font-size:28px">' } });
      await settled(n, 'the change');
      const boards = host.designTab.view!.docs[0].boards;
      expect(host.designTab.view!.docs).toHaveLength(1);
      expect(boards.map((b) => b.id)).toEqual(['A', 'B', 'C']);
      expect(boards[1].html).toContain('Changed B');
      expect([boards[0].html, boards[2].html]).toEqual([a, c]);
      const mine = host.view!.messages.filter((m) => m.role === 'user').at(-1)!.parts.map((p) => (p.type === 'text' ? p.text : '')).join('');
      expect(mine.slice(0, mine.indexOf(DESIGN_MARKER)).trim()).toBe('Design B, heading "Heading B":\nShorter heading');
    }, 180_000);

    it('a comment waits while a reply is being written to the session in a terminal, and goes out after it', async () => {
      const id = host.view!.sessionId!;
      const real = r.engine.elsewhere;
      let there = [{ sessionId: id, state: 'busy' as const, since: Date.now(), by: 'terminal' as const }];
      r.engine.elsewhere = async () => there;
      chat.elsewhere.everyMs = 300;
      try {
        const n = replies();
        await chat.handleMessage({ type: 'designAction', action: { kind: 'comment', key: 'hut-booking', id: 'C', text: 'Larger button' } });
        await host.until((v) => v.scheduled.length === 1, 10_000, 'the comment in the queue');
        await sleep(700);
        // (An engine may still ask for a session name meanwhile.)
        expect(lastAsked()).not.toContain('Larger button');
        expect(host.designTab.view!.docs[0].boards[2].html).toContain('Heading C');
        there = [];
        await settled(n, 'the change');
        expect(host.view!.scheduled).toEqual([]);
        expect(host.designTab.view!.docs[0].boards.map((b) => /<h1[^>]*>(.*?)<\/h1>/.exec(b.html)![1])).toEqual(['Heading A', 'Changed B', 'Changed C']);
      } finally {
        r.engine.elsewhere = real;
      }
    }, 120_000);

    it('"Build this" hands the design to the agent', async () => {
      const n = replies();
      await chat.handleMessage({ type: 'designAction', action: { kind: 'build', key: 'hut-booking', id: 'B' } });
      await settled(n, 'the build');
      const file = path.join(host.cwd()!, '.openhub', 'designs', 'hut-booking', 'B.html');
      if (e.id === 'direct') {
        expect(existsSync(file)).toBe(false);
        expect(lastAsked()).toContain('You cannot change files here');
      } else {
        expect(readFileSync(file, 'utf8')).toMatch(/<title>Hut booking: B, option B<\/title>[^]*Changed B/);
        expect(readFileSync(path.join(host.cwd()!, '.openhub', '.gitignore'), 'utf8')).toMatch(/^\*$/m);
        expect(lastAsked()).toContain('.openhub/designs/hut-booking/B.html: read it first');
      }
    }, 180_000);

    it('comes back with the conversation, and keeps still while another one is open', async () => {
      const id = host.view!.sessionId!;
      await chat.handleMessage({ type: 'newSession' });
      await expect.poll(() => host.designTab.view?.away, { timeout: 5000 }).toBe(true);
      expect(host.designTab.view!.docs[0].boards).toHaveLength(3);
      const asked = mock.log.length;
      await chat.handleMessage({ type: 'designAction', action: { kind: 'comment', key: 'hut-booking', id: 'A', text: 'x' } });
      expect(host.view!.notice?.text).toMatch(/another conversation/);
      expect(mock.log.length).toBe(asked);
      await chat.handleMessage({ type: 'designAction', action: { kind: 'goto' } });
      await expect.poll(() => host.designTab.view?.away, { timeout: 20_000 }).toBeUndefined();
      expect(host.view!.sessionId).toBe(id);
      // Read back from the engine's own history.
      await expect.poll(() => host.designTab.view!.docs[0]?.boards.map((b) => b.html.includes(`${b.id === 'A' ? 'Heading' : 'Changed'} ${b.id}`)), { timeout: 20_000 }).toEqual([true, true, true]);
    }, 120_000);
  });
}
