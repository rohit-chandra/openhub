import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { splitPreviewPrompt } from '../../src/shared/htmlPreview';
import type { ViewState } from '../../src/shared/protocol';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { RIGS, freePort, makeScripts, until, up } from '../helpers/backgroundRigs';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore, sleep } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Background commands as the user meets them: the whole chat (`ChatController`) on the real CLIs.
 * What the webview draws from this state is in `test/ui/suites/background.mjs`.
 */
for (const rig of RIGS) {
  describe.skipIf(!rig.bin)(`the chat goes on while commands run: ${rig.name} (real CLI + mock model)`, () => {
    let mock: Mock;
    let r: Rig;
    let host: FakeHost;
    let chat: ChatController;
    let node: ReturnType<typeof makeScripts>;
    const id = rig.name === 'Claude Code' ? 'claude-code' : rig.name === 'Codex' ? 'codex' : rig.name === 'Grok' ? 'grok' : 'opencode';
    const say = (text: string) => chat.handleMessage({ type: 'send', text });
    const words = (v: ViewState) => v.messages.map((m) => `${m.role}:${splitPreviewPrompt(m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('')).text}`).join('\n');
    const idle = (what = 'the reply to end') => host.until((v) => v.activity === 'idle', 60_000, what);
    /** What the model was given with the message that contains `text`. */
    const given = (text: string) => mock.log.map((l) => JSON.stringify(l.body)).filter((b) => b.includes(text)).at(-1) ?? '';
    const marks = () => host.view!.backgroundMarks.flatMap((m) => m.tasks);

    beforeAll(async () => {
      mock = createMockLlm();
      const port = await mock.listen();
      r = await rig.make(mock, port);
      Object.assign(r.ctx.settings, { defaultEngine: id, 'sessions.autoName': false, suggestNext: false });
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      chat.tasks.tickMs = 100;
      chat.tasks.serverMs = 1500;
      node = makeScripts(r.ctx.dir);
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

    it('a server does not hold the chat: it goes behind it, messages are answered, and it stops from its card', async () => {
      // A second try in CI starts in a chat of its own: the first one's server may still run in the other.
      if (host.view!.messages.length) await chat.handleMessage({ type: 'newSession' });
      const port = await freePort();
      // Codex's model says itself how long it waits for a command (at most 30 s); the others are moved by OpenHub.
      await say(`start it ${r.shell(node('serve.js', port), { waitMs: 1500 })}`);
      const free = await host.until((v) => v.activity === 'idle' && v.background.tasks.length === 1, 60_000, 'the chat to be free with the server running');
      // On a busy computer the chat is free before the server listens.
      await until(() => up(port), 20_000, 'the server');
      expect(free.background.replyEndedAt, 'the turn is over, not waiting').toBeUndefined();
      expect(free.background.tasks[0]).toMatchObject({ kind: 'command', canStop: true, command: expect.stringContaining('serve.js') });
      expect(free.attention.some((i) => i.kind === 'waiting'), 'nothing waits').toBe(false);

      await say('is it raining');
      expect(host.view!.scheduled, 'sent at once, not queued').toEqual([]);
      await host.until((v) => v.activity === 'idle' && words(v).includes('user:is it raining'), 60_000, 'the answer');
      expect(await up(port)).toBe(true);
      expect(host.view!.background.tasks).toHaveLength(1);

      const last = host.view!.messages.filter((m) => !m.id.startsWith('local_')).at(-1)!.id;
      await chat.handleMessage({ type: 'backgroundStop', taskId: host.view!.background.tasks[0].id });
      await until(async () => !(await up(port)), 15_000, 'the server to stop');
      await host.until((v) => v.background.tasks.length === 0 && v.backgroundMarks.length === 1, 15_000, 'its card in the conversation');
      expect(host.view!.backgroundMarks[0]).toMatchObject({ afterId: last, tasks: [{ stoppedBy: 'you', command: expect.stringContaining('serve.js') }] });
      await sleep(1500);
      await idle();

      // The model hears of it: by its own CLI, or with the next message.
      await say('and now');
      await host.until((v) => v.activity === 'idle' && words(v).includes('user:and now'), 60_000, 'the next answer');
      expect(mock.log.some((l) => /stopped|killed|cancel/i.test(JSON.stringify(l.body)) && JSON.stringify(l.body).includes('serve.js'))).toBe(true);
      if (id !== 'claude-code') expect(given('and now')).toContain('The user stopped the background command');
      expect(words(host.view!), 'nor what the CLI tells its own model').not.toMatch(/^user:(User requested that active|<background-result|<task-notification)/m);
      expect(words(host.view!), 'what OpenHub tells the agent is not shown').not.toContain('The user stopped the background command');

      // It is still there after the chat was closed and opened again.
      const session = host.view!.sessionId!;
      await chat.handleMessage({ type: 'newSession' });
      expect(host.view!.backgroundMarks).toEqual([]);
      await chat.handleMessage({ type: 'switchSession', sessionId: session });
      await host.until((v) => v.sessionId === session && v.backgroundMarks.length === 1, 15_000, 'the card again');
    }, 240_000);

    it('a queued message waits for the running command; Send now does not, and tells the agent it has no result', async () => {
      await chat.handleMessage({ type: 'newSession' });
      // Two minutes, as a tenth of a second: only the queue keeps the command in front.
      r.ctx.settings['chat.backgroundAfter'] = 0.05;
      const command = node('wait.js', rig.moves ? 25 : 20);
      await say(`run the suite ${r.shell(command, { waitMs: 8000 })}`);
      await host.until((v) => v.messages.some((m) => m.parts.some((p) => p.type === 'tool' && p.status === 'running')), 60_000, 'the command to run');
      await say('commit it');
      await host.until((v) => v.scheduled.filter((m) => m.queued).length === 1, 10_000, 'the message in the queue');
      await sleep(rig.moves ? 5000 : 1500);
      expect(host.view!.activity, 'the command was not moved while a message waits for it').toBe('busy');
      expect(host.view!.scheduled).toHaveLength(1);

      await chat.handleMessage({ type: 'steerQueued', id: host.view!.scheduled[0].id });
      const v = await host.until((x) => x.activity === 'idle' && words(x).includes('user:commit it'), 60_000, 'the message to be answered');
      expect(v.scheduled).toEqual([]);
      // OpenCode names it half a second after its call returned.
      await host.until((x) => x.background.tasks.length === 1, 5000, 'the command behind the chat');
      expect(given('commit it')).toContain('was still running and its result was not known');
      expect(words(v)).not.toContain('its result was not known');

      // It ends by itself: a plain card, and the model learns the result.
      await host.until((x) => x.backgroundMarks.length === 1, 60_000, 'the command to end');
      expect(marks()[0]).not.toHaveProperty('stoppedBy');
      expect(marks()[0].output).toContain('all done');
      await sleep(1500);
      await idle('the report');
      if (!rig.moves) {
        await say('anything new');
        await host.until((x) => x.activity === 'idle' && words(x).includes('user:anything new'), 60_000, 'the answer');
        expect(given('anything new')).toContain('finished with exit code 0');
        expect(words(host.view!)).not.toContain('finished with exit code 0');
      } else await until(() => mock.log.some((l) => /all done|completed/.test(JSON.stringify(l.body)) && JSON.stringify(l.body).includes('wait.js')), 20_000, 'the model to be told');
      r.ctx.settings['chat.backgroundAfter'] = 2;
    }, 240_000);

    it('Stop on the running command ends it and lets the reply go on', async () => {
      await chat.handleMessage({ type: 'newSession' });
      await say(`wait ${r.shell(node('wait.js', 60))}`);
      const v = await host.until((x) => x.messages.some((m) => m.parts.some((p) => p.type === 'tool' && p.status === 'running')), 60_000, 'the command to run');
      const call = v.messages.flatMap((m) => m.parts).find((p) => p.type === 'tool' && p.status === 'running') as { callId: string };
      await sleep(1000);
      await chat.handleMessage({ type: 'commandStop', callId: call.callId });
      const done = await idle('the reply to go on and end');
      expect(done.background.tasks).toEqual([]);
      expect(done.canRetry, 'the reply was not stopped').toBeFalsy();
      expect(done.messages.at(-1)!.parts.some((p) => p.type === 'text' && p.text.trim())).toBe(true);
    }, 120_000);

    if (rig.moves)
      it('a long command moves by itself after the set time, or at once with Run in background; Stop all asks first', async () => {
        await chat.handleMessage({ type: 'newSession' });
        r.ctx.settings['chat.backgroundAfter'] = 0.05;
        await say(`first ${r.shell(node('wait.js', 90))}`);
        await host.until((v) => v.activity === 'idle' && v.background.tasks.length === 1, 60_000, 'the command to move by itself');
        // 0: never by itself.
        r.ctx.settings['chat.backgroundAfter'] = 0;
        await say(`second ${r.shell(node('wait.js', 91))}`);
        await host.until((v) => v.activity !== 'idle' && !!chat.tasks.inFront(), 60_000, 'the second command');
        await sleep(4500);
        expect(host.view!.activity).toBe('busy');
        await chat.handleMessage({ type: 'backgroundMove' });
        await host.until((v) => v.activity === 'idle' && v.background.tasks.length === 2, 60_000, 'both behind the chat');
        host.confirms = [false, true];
        await chat.handleMessage({ type: 'backgroundStopAll' });
        expect(host.view!.background.tasks, 'asked, and the answer was no').toHaveLength(2);
        await chat.handleMessage({ type: 'backgroundStopAll' });
        await host.until((v) => v.background.tasks.length === 0 && marks().length === 2, 30_000, 'both stopped');
        expect(host.view!.backgroundMarks, 'one card').toHaveLength(1);
        r.ctx.settings['chat.backgroundAfter'] = 2;
        await sleep(1000);
        await idle();
      }, 240_000);
  });
}
