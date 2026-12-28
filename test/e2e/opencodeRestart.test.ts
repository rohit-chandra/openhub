import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OutputCheck } from '../../src/core/outputCheck';
import type { OpencodeEngine } from '../../src/engines/opencode/engine';
import type { EngineEvent } from '../../src/shared/types';
import type { Mock } from '../helpers/backgroundRigs';
import { sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { cachePluginPackage, dropPluginPackage } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * OpenHub starts opencode again by itself when the user's first rule that stops commands needs its
 * plugin. What the user sends at that moment must arrive. The server is the real one; only the way
 * to it is slow, so that the restart always falls into the middle of the call and not once in a while.
 */
const DIST = path.resolve('dist');
const SLOW = 1200;

for (const e of EVERY_ENGINE.filter((x) => x.id === 'opencode')) {
  describe.skipIf(!e.bin || !existsSync(path.join(DIST, 'outputHook.js')))(`a restart of ${e.name} by OpenHub`, () => {
    let mock: Mock;
    let r: Awaited<ReturnType<(typeof EVERY_ENGINE)[number]['make']>>;
    let engine: OpencodeEngine;
    let rules = false;
    let events: EngineEvent[];
    /** The server that runs now. Not its address: OpenCode 1 takes the same port again. */
    const server = () => (engine as unknown as { server?: object }).server;
    const inside = () => engine as unknown as { handedAt: number };

    beforeAll(async () => {
      if (e.name === 'OpenCode 1') cachePluginPackage(e.bin!, true);
      mock = createMockLlm() as Mock;
      r = await e.make(mock, await mock.listen());
      engine = r.engine as OpencodeEngine;
      r.ctx.outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: DIST, key: () => 'k', enabled: () => false, whenUnchecked: () => 'stop', options: () => ({}), ask: async () => 'stop', rule: () => undefined, hasRules: () => rules });
      engine.onEvent((x) => events?.push(x));
    }, 300_000);
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      r?.ctx.outputs?.dispose();
      await r?.close();
      await mock?.close();
      dropPluginPackage();
    }, 60_000);

    /** The server without the plugin again. */
    const plain = async () => {
      rules = false;
      if (r.ctx.outputs && (engine as unknown as { server?: { check?: unknown } }).server?.check) await engine.restart();
      events = [];
    };
    /** And a session on it, with one reply. */
    const before = async () => {
      await plain();
      const session = await engine.createSession();
      await engine.sendPrompt(session.id, { text: 'Hello there', attachments: [], model: r.model });
      await vi.waitFor(async () => expect((await engine.getMessages(session.id)).some((m) => m.role === 'assistant' && m.completedAt)).toBe(true), { timeout: 30_000, interval: 200 });
      return session.id;
    };

    /** Runs `call` with a slow way for its request, lets a rule ask for the restart meanwhile, and says what came first. */
    const during = async <T>(request: RegExp, call: () => Promise<T>) => {
      const real = globalThis.fetch;
      let sent = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if (init?.method === 'POST' && request.test(new URL(String(url)).pathname)) {
          sent++;
          await sleep(SLOW);
          init.signal?.throwIfAborted();
        }
        return real(url, init);
      });
      const was = server();
      const going = call();
      going.catch(() => undefined);
      await vi.waitFor(() => expect(sent).toBeGreaterThan(0), 10_000);
      // Nothing was sent for long: only the call that is going can hold the restart back.
      inside().handedAt = 0;
      rules = true;
      const restarted = engine.rulesChanged();
      const result = await going;
      expect(server() === was, 'the server the call was made to is still there when it is answered').toBe(true);
      await restarted;
      expect(server() === was, 'and then it does start again').toBe(false);
      return result;
    };

    it('waits for a session that is being created', async () => {
      await plain();
      const made = await during(/\/session$/, () => engine.createSession());
      expect(await engine.getMessages(made.id)).toEqual([]);
    }, 120_000);

    it('waits for a message on its way, and its reply is not cut off', async () => {
      const id = await before();
      await during(/\/(prompt|prompt_async)$/, () => engine.sendPrompt(id, { text: 'Count the files, please', attachments: [], model: r.model }));
      const said = await engine.getMessages(id);
      expect(said.filter((m) => m.role === 'user')).toHaveLength(2);
      expect(said.at(-1)).toMatchObject({ role: 'assistant', completedAt: expect.any(Number) });
      expect(events.filter((x) => x.type === 'error')).toEqual([]);
    }, 120_000);

    it('waits for a session that is being forked', async () => {
      const id = await before();
      const copy = await during(/\/fork$/, () => engine.forkSession(id));
      expect((await engine.getMessages(copy.id)).length).toBeGreaterThan(0);
    }, 120_000);
  });
}
