import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { OutputCheck } from '../../src/core/outputCheck';
import type { OpencodeEngine } from '../../src/engines/opencode/engine';
import type { EngineEvent, EngineStatus } from '../../src/shared/types';
import { VaultBridge } from '../../src/core/vaultBridge';
import { VAULT_TOOLS } from '../../src/shared/vault';
import type { Mock } from '../helpers/backgroundRigs';
import { sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { cachePluginPackage, dropPluginPackage } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * OpenHub starts opencode again by itself when the user's first rule that stops commands needs its
 * plugin, or the first saved secret its tool. What the user sends at that moment must arrive. The server is the real one; only the way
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
    let bridge: VaultBridge;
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
      bridge = new VaultBridge({ log: r.ctx.log, script: path.join(DIST, 'vaultServer.js'), execPath: process.execPath, tools: () => VAULT_TOOLS.map((t) => t.name), handler: async () => ({ text: 'ok', isError: false }) });
      await bridge.start();
    }, 300_000);
    afterEach(() => vi.restoreAllMocks());
    afterAll(async () => {
      r?.ctx.outputs?.dispose();
      bridge?.dispose();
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
    const during = async <T>(request: RegExp, call: () => Promise<T>, method = 'POST') => {
      const real = globalThis.fetch;
      let sent = 0;
      vi.spyOn(globalThis, 'fetch').mockImplementation(async (url, init) => {
        if ((init?.method ?? 'GET') === method && request.test(new URL(String(url)).pathname)) {
          sent++;
          await sleep(SLOW);
          init?.signal?.throwIfAborted();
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

    /** A session with a reply that takes some seconds, on a server that has no tool for secrets yet. */
    const LONG = `[[slow]] ${'one two three four five six seven '.repeat(6)}`;
    const send = (id: string, text: string) => engine.sendPrompt(id, { text, attachments: [], model: r.model });
    const runs = (id: string) => vi.waitFor(async () => expect(await engine.sessionActivity(id)).toBe('busy'), { timeout: 10_000, interval: 50 });
    const answered = (id: string, n: number) => vi.waitFor(async () => expect((await engine.getMessages(id)).filter((m) => m.role === 'assistant' && m.completedAt)).toHaveLength(n), { timeout: 60_000, interval: 200 });
    const text = async (id: string, nth: number) => (await engine.getMessages(id)).filter((m) => m.role === 'assistant')[nth].parts.flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('');
/** Whether the model was told of the tool: OpenCode 1 lists it, OpenCode 2 names its server and calls it through `execute`. */
    const offered = (words: string) => mock.log.map((l) => JSON.stringify(l.body)).filter((b) => b.includes(words)).map((b) => b.includes('openhub_vault'));
    const noSecrets = async () => {
      r.ctx.vaultServer = undefined;
      await engine.restart();
      events = [];
      return (await engine.createSession()).id;
    };

    it('lets a reply finish when the first secret is saved, and the next message has the tool', async () => {
      const id = await noSecrets();
      await send(id, `First ${LONG}`);
      await runs(id);
      const was = server();
      r.ctx.vaultServer = (engineId) => bridge.launch(engineId);
      void engine.vaultChanged();
      await answered(id, 1);
      expect(await text(id, 0), 'to its last word').toContain(LONG.replace('[[slow]] ', '').trim());
      // At once, as a queued message goes: faster than OpenHub looks whether the server is quiet.
      await send(id, 'Second, which needs the tool');
      expect(server() === was, 'started again before it went').toBe(false);
      await answered(id, 2);
      expect(offered('First one').some(Boolean)).toBe(false);
      expect((engine as unknown as { server: { vault: boolean } }).server.vault).toBe(true);
      // OpenCode 2 connects its MCP servers after it has started; the tool is there from then on.
      await vi.waitFor(async () => expect((await engine.listMcp()).find((m) => m.name === 'openhub_vault')?.status).toBe('connected'), { timeout: 30_000, interval: 200 });
      await send(id, 'Third, with the tool');
      await answered(id, 3);
      expect(offered('Third, with the tool').some(Boolean)).toBe(true);
      expect(events.filter((x) => x.type === 'error')).toEqual([]);
    }, 180_000);

    it('does not hold a message up while another chat has a reply, and starts again after both', async () => {
      const [a, b] = [await noSecrets(), (await engine.createSession()).id];
      await send(a, LONG);
      await runs(a);
      const was = server();
      r.ctx.vaultServer = (engineId) => bridge.launch(engineId);
      const again = engine.vaultChanged();
      const from = Date.now();
      await send(b, 'Quick question');
      expect(Date.now() - from).toBeLessThan(2500);
      expect(server() === was, 'sent to the server that runs').toBe(true);
      await answered(b, 1);
      await answered(a, 1);
      // From here on it may start again at any time. That it did not before: the long reply is whole.
      expect(await text(a, 0), 'to its last word').toContain(LONG.replace('[[slow]] ', '').trim());
      expect(await text(b, 0)).toContain('Quick question');
      await again;
      expect(server() === was).toBe(false);
    }, 180_000);

    it('two restarts at once, and one during a start, end with one server that works', async () => {
      const said: string[] = [];
      // One at once, and one in the moment the server is up but OpenHub still asks it for its models and logins.
      let third: Promise<EngineStatus> | undefined;
      const log = vi.spyOn(r.ctx.log, 'info').mockImplementation((m: string) => {
        said.push(m);
        if (!third && m.includes('server ready at')) third = sleep(20).then(() => engine.restart());
      });
      const all = await Promise.all([engine.restart(), engine.restart()]);
      expect(third).toBeDefined();
      expect([...all, await third!].map((x) => [x.state, x.detail])).toEqual(Array(3).fill(['ready', undefined]));
      log.mockRestore();
      const id = (await engine.createSession()).id;
      await send(id, 'Still there?');
      await answered(id, 1);
      // Every server that came up and was given up is gone; the one in use answers.
      const now = (server() as { connection: { baseUrl: string } }).connection.baseUrl;
      const up = [...new Set(said.flatMap((m) => /ready at (\S+)/.exec(m)?.[1] ?? []))];
      expect(up).toContain(now);
      for (const url of up.filter((u) => u !== now)) await vi.waitFor(() => expect(fetch(url)).rejects.toThrow(), { timeout: 10_000, interval: 200 });
    }, 180_000);

    it('reads a chat that is opened while a restart comes, and one opened during it', async () => {
      const id = await before();
      expect(await during(/\/message$/, () => engine.getMessages(id), 'GET')).toHaveLength(2);
      vi.restoreAllMocks();
      const again = engine.restart();
      expect(await engine.getMessages(id)).toHaveLength(2);
      expect((await again).state).toBe('ready');
    }, 120_000);

    it('waits for a session that is being forked', async () => {
      const id = await before();
      const copy = await during(/\/fork$/, () => engine.forkSession(id));
      expect((await engine.getMessages(copy.id)).length).toBeGreaterThan(0);
    }, 120_000);
  });
}
