import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { EndedTask } from '../../src/shared/background';
import type { EngineEvent, ToolPart } from '../../src/shared/types';
import { RIGS, freePort, makeScripts, until, up } from '../helpers/backgroundRigs';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { sleep } from '../helpers/context';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Commands that run on behind the chat, with the real CLIs and the mock model: they outlive the
 * reply, the next message is answered while they run, Stop ends only what it should, and each can
 * be stopped by itself. The commands are Node scripts, so the same tests run on every system.
 */

for (const rig of RIGS) {
  describe.skipIf(!rig.bin)(`background commands with ${rig.name} (real CLI + mock model)`, () => {
    let mock: Mock;
    let r: Rig;
    const events: EngineEvent[] = [];
    const ended = (sid: string): EndedTask[] => events.flatMap((e) => (e.type === 'background.ended' && e.sessionId === sid ? [e.task] : []));
    const tasks = (sid: string) => r.engine.background!(sid).tasks;
    const idle = (sid: string) => until(async () => (await r.engine.sessionActivity!(sid)) === 'idle', 40_000, 'the reply to end');
    const texts = async (sid: string) => (await r.engine.getMessages(sid)).map((m) => `${m.role}: ${m.parts.map((p) => (p.type === 'text' ? p.text : p.type === 'tool' ? `[${p.status}]` : '')).join(' ')}`);
    const say = (sid: string, text: string) => r.engine.sendPrompt(sid, { text, attachments: [], model: r.model });
    /** The user's message is in the conversation, a finished reply follows it, and the model was given it. (After a stopped command the mock answers with that command's result, so its words are not looked at.) */
    const answered = (sid: string, text: string) =>
      until(async () => {
        const all = await r.engine.getMessages(sid);
        const at = all.findIndex((m) => m.role === 'user' && m.parts.some((p) => p.type === 'text' && p.text === text));
        return at >= 0 && all.slice(at + 1).some((m) => m.role === 'assistant' && m.parts.some((p) => p.type === 'text' && p.text.trim() !== '')) && mock.log.some((l) => JSON.stringify(l.body).includes(text));
      }, 40_000, `the answer to "${text}"`).catch(async (e) => {
        throw new Error(`${String(e)}\n${(await texts(sid)).join('\n')}`);
      });
    let node: ReturnType<typeof makeScripts>;
    const runningCall = async (sid: string): Promise<ToolPart | undefined> => (await r.engine.getMessages(sid)).flatMap((m) => m.parts).find((p): p is ToolPart => p.type === 'tool' && p.status === 'running');

    beforeAll(async () => {
      mock = createMockLlm();
      const port = await mock.listen();
      r = await rig.make(mock, port);
      r.engine.onEvent((e) => events.push(e));
      node = makeScripts(r.ctx.dir);
    }, 90_000);
    afterAll(async () => {
      await r?.close();
      await mock?.close();
    }, 60_000);

    it('a server outlives its reply, later messages are answered while it runs, Stop leaves it, and its own Stop ends it', async () => {
      const port = await freePort();
      const s = await r.engine.createSession();
      await say(s.id, `start it ${r.shell(node('serve.js', port), { background: true })}`);
      if (rig.name === 'OpenCode 2') {
        await until(() => up(port), 20_000, 'the server');
        expect(await r.engine.moveToBackground!(s.id)).toBe(true);
      }
      await idle(s.id);
      await until(() => up(port), 20_000, 'the server');
      await until(() => tasks(s.id).length === 1, 10_000, 'the task on the list');
      expect(tasks(s.id)[0]).toMatchObject({ kind: 'command', canStop: true, command: expect.stringContaining('serve.js') });

      await say(s.id, 'first question');
      await answered(s.id, 'first question');
      await idle(s.id);
      expect(await up(port)).toBe(true);

      // Stop during a later reply ends that reply and its command, not the server.
      await say(s.id, `wait ${r.shell(node('wait.js', 60))}`);
      await until(async () => !!(await runningCall(s.id)), 20_000, 'the second command');
      await sleep(1500);
      await r.engine.abort(s.id);
      await idle(s.id);
      await sleep(1500);
      expect(await up(port)).toBe(true);
      expect(tasks(s.id).map((t) => t.command)).toEqual([expect.stringContaining('serve.js')]);

      await say(s.id, 'second question');
      await answered(s.id, 'second question');
      await idle(s.id);
      expect(await up(port)).toBe(true);
      // Codex keeps what a command printed before the model went on to itself until the command ends.
      if (rig.name !== 'Codex') await until(() => /Listening on/.test(tasks(s.id)[0]?.output ?? ''), 12_000, 'its output');

      expect(await r.engine.stopBackgroundTask!(s.id, tasks(s.id)[0].id)).toBe(true);
      await until(async () => !(await up(port)), 10_000, 'the server to stop');
      await until(() => ended(s.id).length === 1, 10_000, 'the end of the task');
      expect(ended(s.id)[0]).toMatchObject({ stoppedBy: 'you', command: expect.stringContaining('serve.js') });
      expect(ended(s.id)[0].output).toContain('Listening on');
      expect(tasks(s.id)).toEqual([]);
      await sleep(1000);
      await idle(s.id);

      // The conversation goes on as before.
      await say(s.id, 'third question');
      await answered(s.id, 'third question');
      await idle(s.id);
      const said = (await texts(s.id)).filter((t) => t.startsWith('user')).map((t) => t.replace(/\[\[.*\]\]/, '').trim());
      expect(said).toEqual(['user: start it', 'user: first question', 'user: wait', 'user: second question', 'user: third question']);
    }, 180_000);

    it('a command that ends by itself says how, with its output', async () => {
      // On Windows Codex lets a command go later than the model asks (a 7 s one ended first), at the latest after 30 s.
      const seconds = process.platform === 'win32' && rig.name === 'Codex' ? 38 : 7;
      const s = await r.engine.createSession();
      await say(s.id, `run ${r.shell(node('wait.js', seconds, 3), { background: true })}`);
      if (rig.name === 'OpenCode 2') {
        await until(async () => r.engine.moveToBackground!(s.id), 20_000, 'the command to move');
      }
      await idle(s.id);
      await say(s.id, 'meanwhile');
      await answered(s.id, 'meanwhile');
      await until(() => ended(s.id).length === 1, 60_000, 'the end of the task');
      // OpenCode 2 and Codex run commands in PowerShell on Windows, which says 1 for every failure.
      expect(ended(s.id)[0]).toMatchObject({ exitCode: process.platform === 'win32' && rig.name !== 'Claude Code' ? 1 : 3, failed: true });
      expect(ended(s.id)[0].stoppedBy).toBeUndefined();
      expect(ended(s.id)[0].output).toContain('all done');
      if (r.engine.capabilities.background === 'move') {
        // These two tell the model by themselves, and it answers.
        await until(async () => (await texts(s.id)).filter((t) => t.startsWith('assistant')).length >= 3, 20_000, 'the report');
        await idle(s.id);
        expect((await texts(s.id)).filter((t) => t.startsWith('user'))).toHaveLength(2);
      }
      await say(s.id, 'and now');
      await answered(s.id, 'and now');
      await idle(s.id);
    }, 180_000);

    it('a message sent while a command runs is read before the command ends, and the command runs on', async () => {
      const s = await r.engine.createSession();
      await say(s.id, `long ${r.shell(node('wait.js', 45), { waitMs: 8000 })}`);
      await until(async () => !!(await runningCall(s.id)), 20_000, 'the command');
      const at = Date.now();
      expect(await r.engine.steer!(s.id, { id: 'now1', text: 'right away', attachments: [], model: r.model })).toBe(true);
      if (rig.moves) expect(await r.engine.moveToBackground!(s.id)).toBe(true);
      await until(async () => (await texts(s.id)).some((t) => t === 'user: right away'), 20_000, 'the message to be read');
      await idle(s.id);
      expect(Date.now() - at).toBeLessThan(25_000);
      await until(() => tasks(s.id).length === 1, 10_000, 'the task on the list');
      expect(mock.log.some((l) => JSON.stringify(l.body).includes('right away'))).toBe(true);
      expect(await r.engine.stopBackgroundTask!(s.id, tasks(s.id)[0].id)).toBe(true);
      await until(() => tasks(s.id).length === 0, 10_000, 'the task to go');
      await sleep(500);
      await idle(s.id);
    }, 120_000);

    it('one command of a reply can be stopped, and the reply goes on', async () => {
      const s = await r.engine.createSession();
      await say(s.id, `one ${r.shell(node('wait.js', 60))}`);
      await until(async () => !!(await runningCall(s.id)), 20_000, 'the command');
      const call = (await runningCall(s.id))!;
      const at = Date.now();
      await until(() => r.engine.stopCommand!(s.id, call.callId), 10_000, 'the command to be stopped');
      await idle(s.id);
      expect(Date.now() - at).toBeLessThan(20_000);
      const all = await r.engine.getMessages(s.id);
      expect(all.flatMap((m) => m.parts).filter((p) => p.type === 'text').length).toBeGreaterThanOrEqual(2);
      expect(all.some((m) => m.parts.some((p) => p.type === 'notice' && p.text === 'Stopped'))).toBe(false);
      expect(tasks(s.id)).toEqual([]);
      expect(ended(s.id)).toEqual([]);
    }, 90_000);

    it('another model does not end what runs in the background', async () => {
      const port = await freePort();
      const s = await r.engine.createSession();
      await say(s.id, `serve ${r.shell(node('serve.js', port), { background: true })}`);
      if (rig.name === 'OpenCode 2') await until(async () => (await up(port)) && r.engine.moveToBackground!(s.id), 20_000, 'the command to move');
      await idle(s.id);
      await until(async () => (await up(port)) && tasks(s.id).length === 1, 20_000, 'the server');
      const other = { ...r.model, modelId: rig.name === 'Claude Code' ? 'claude-sonnet-5-5' : 'mock-large' };
      if (r.engine.tasksEndedBy) expect(await r.engine.tasksEndedBy(s.id, { model: other, effort: 'low' })).toEqual([]);
      await r.engine.sendPrompt(s.id, { text: 'other model', attachments: [], model: other, effort: rig.name === 'OpenCode 2' ? undefined : 'low' });
      await answered(s.id, 'other model');
      await idle(s.id);
      expect((await texts(s.id)).at(-1)).toContain(`MOCK[${other.modelId}]`);
      expect(await up(port)).toBe(true);
      await r.engine.stopBackgroundTask!(s.id, tasks(s.id)[0].id);
      await until(async () => !(await up(port)), 10_000, 'the server to stop');
    }, 120_000);
  });
}
