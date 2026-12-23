import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { checkText } from '../../src/shared/secretCheck';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Keys nobody has a pattern for, sent through the whole chat with each engine's real CLI: what
 * counts is every byte the model's server received, from whichever request it came.
 */
const ENGINES = EVERY_ENGINE;

const plain = (n: number) => randomBytes(200).toString('base64').replace(/[^a-z0-9]/g, '').slice(0, n);
/** A key made now that is not one of the rare ones the check may miss (its rate is measured in the unit test). */
const key = (n: number): string => {
  for (;;) {
    const k = plain(n);
    if (k.length === n && checkText(`call it with ${k} now`).length === 1) return k;
  }
};

for (const e of ENGINES) {
  describe.skipIf(!e.bin)(`keys of any format do not reach the model: ${e.name}`, () => {
    let mock: Mock;
    let r: Omit<Rig, 'shell'>;
    let host: FakeHost;
    let chat: ChatController;
    const seen = () => mock.log.map((l) => JSON.stringify(l.body)).join('\n');
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    const say = async (text: string, extra: Record<string, unknown> = {}) => {
      const before = replies();
      await chat.handleMessage({ type: 'send', text, ...extra } as never);
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, `the reply to "${text.slice(0, 20)}"`);
    };

    beforeAll(async () => {
      mock = createMockLlm();
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': true, suggestNext: true });
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      // The mock server is on this computer; here it plays a model somewhere else.
      (chat as unknown as { isLocalModel: () => boolean }).isLocalModel = () => false;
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

    it('a bare key, a password named in words, an attachment, and a value of the .env file', async () => {
      const bare = key(24);
      const pass = `Rainy#${plain(4)}7`;
      const inFile = key(32);
      const fromEnv = 'plum tree lane 42'; // nothing about it looks like a key
      await say(`can you call the weather service with ${bare} and show me the forecast`);
      expect(seen()).toContain('[SECRET: key or password removed]');
      await say(`log in as admin, the password is ${pass}`);
      chat.addAttachment({ id: 'a1', kind: 'selection', name: 'notes.txt', mime: 'text/plain', text: `staging box\nuse ${inFile} for the proxy` });
      await say('look at my notes');
      expect(seen()).toContain('staging box');
      writeFileSync(path.join(host.cwd()!, '.env'), `PORT=3000\nWEB_PASSWORD="${fromEnv}"\n`);
      await say(`does it work with ${fromEnv} too`);
      for (const secret of [bare, pass, inFile, fromEnv]) expect(seen(), secret).not.toContain(secret);
      // Nor is any of it kept by OpenHub on this computer, or shown to the webview as a value.
      expect(JSON.stringify(host.view)).not.toContain(fromEnv);
      expect(host.view!.secrets.known?.hashes.length).toBeGreaterThan(0);
    }, 240_000);

    it('"Not a secret" sends it, and is remembered', async () => {
      const id = key(26);
      await say(`the ticket is ${id}, open it`, { secrets: [{ value: id, action: 'allow' }] });
      expect(seen()).toContain(id);
      const count = seen().split(`again ${id}`).length;
      await say(`again ${id} please`);
      expect(seen().split(`again ${id}`).length).toBeGreaterThan(count);
      expect(JSON.stringify(host.view!.secrets)).not.toContain(id);
    }, 240_000);
  });
}
