import { appendFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OutputCheck } from '../../src/core/outputCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import type { OpencodeEngine } from '../../src/engines/opencode/engine';
import { placeholdersIn } from '../../src/shared/secretOutput';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Rig } from '../helpers/backgroundRigs';
import { MemoryStore, findBin, sleep } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
import { cachePluginPackage } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM helper without types
import { recordingProxy } from '../helpers/liveModel.mjs';

/**
 * A live chat: the real CLIs with a real model that thinks for itself, not the mock. Everything the
 * model is sent is recorded and searched for the secrets. Off unless a model is named:
 * `OCHUB_LIVE_MODEL=qwen3:1.7b` (an Ollama model that can call tools), `OLLAMA_HOST` for another address.
 */
const MODEL = process.env.OCHUB_LIVE_MODEL;
/** How long one reply may take: a computer without a graphics card needs many minutes. */
const MINUTES = Number(process.env.OCHUB_LIVE_MINUTES) || 14;
const OLLAMA = process.env.OLLAMA_HOST ?? 'http://127.0.0.1:11434';
const DIST = path.resolve(__dirname, '../../dist');
const opencode1 = await findBin('opencode', 'OPENCODE_BIN');
const report = (line: string) => process.env.OCHUB_LIVE_REPORT && appendFileSync(process.env.OCHUB_LIVE_REPORT, `${line}\n`);
type Proxy = { log: { path: string; body: unknown }[]; answers: { path: string; status: number; text: string }[]; listen(): Promise<number>; close(): Promise<void> };
/** Made up here, so that no scanner takes them for a leak. */
const TYPED = ['Zebra', '2291', 'x'].join('');
const IN_FILE = ['blue', 'mountain', '22'].join('');

for (const e of EVERY_ENGINE) {
  describe.skipIf(!MODEL || !e.bin)(`a live chat with ${e.name} (real model)`, () => {
    let model: Proxy;
    let r: Omit<Rig, 'shell'>;
    let host: FakeHost;
    let chat: ChatController;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_'));
    const say = async (text: string, extra: object = {}) => {
      const [n, from, t] = [replies().length, model.log.length, Date.now()];
      await chat.handleMessage({ type: 'send', text, ...extra } as never);
      await host.until((v) => v.activity === 'idle' && replies().length > n, MINUTES * 60_000, `the reply to "${text.slice(0, 30)}"`);
      // opencode writes one reply as several messages: everything after the user's own.
      const all = host.view!.messages;
      const mine = all.slice(all.map((m) => m.role).lastIndexOf('user') + 1).filter((m) => m.role === 'assistant');
      const reply = mine.at(-1)!;
      const said = mine.flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' ? [p.text] : [])).join('\n').trim();
      const tools = mine.flatMap((m) => m.parts).flatMap((p) => (p.type === 'tool' ? [`${p.tool}:${p.status}`] : []));
      const sent = JSON.stringify(model.log.slice(from).map((l) => l.body));
      report(`${e.name} | ${text.slice(0, 40)} | ${Math.round((Date.now() - t) / 1000)} s | ${model.log.length - from} requests, ${sent.length} characters | tools ${tools.join(' ') || 'none'} | ${said.slice(0, 200).replace(/\n/g, ' ')}${reply.error ? ` | error ${JSON.stringify(reply.error).slice(0, 300)}` : ''}`);
      return { said, sent, tools };
    };

    beforeAll(async () => {
      model = recordingProxy(OLLAMA, MODEL!) as Proxy;
      if (e.name === 'OpenCode 1') cachePluginPackage(opencode1!);
      r = await e.make(model as never, await model.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id, 'sessions.autoName': false, suggestNext: false });
      const outputs = new OutputCheck({ log: r.ctx.log, storageDir: r.ctx.storageDir, distDir: DIST, execPath: process.execPath, key: () => 'test-key', enabled: () => true, whenUnchecked: () => 'stop', options: () => chat?.checkOptions() ?? {}, ask: async () => 'stop' });
      r.ctx.outputs = outputs;
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      // The model is on this computer; here it plays one somewhere else.
      (chat as unknown as { isLocalModel: () => boolean }).isLocalModel = () => false;
      if (e.id === 'opencode') await (r.engine as OpencodeEngine).restart();
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: r.model });
      await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
      if (e.id === 'opencode') for (let i = 0; i < 240 && outputs.coverageOf('opencode')?.level !== 'checked'; i++) await sleep(500);
      if (e.id === 'opencode') expect(outputs.coverageOf('opencode')).toMatchObject({ level: 'checked' });
    }, 300_000);
    afterAll(async () => {
      chat?.dispose();
      r?.ctx.outputs?.dispose();
      await r?.close();
      await model?.close();
    }, 60_000);

    it('answers a message whose password was masked', async () => {
      const { said, sent } = await say(`Answer in one short sentence, without using any tool: which host does this command connect to? mysql -h db.internal -u root -p${TYPED}`, { secrets: [{ value: TYPED, action: 'mask' }] });
      expect(sent).toContain('db.internal');
      expect(sent).not.toContain(TYPED);
      expect(said.length).toBeGreaterThan(0);
    }, (MINUTES + 1) * 60_000);

    // Direct BYOK has no tools of its own.
    it.skipIf(e.id === 'direct')('reads a config file by itself and answers from it, without having seen its password', async () => {
      // A port that no model can guess: the answer has it only when the file was read.
      writeFileSync(path.join(host.cwd()!, 'config.yml'), `host: db.internal\npassword: ${IN_FILE}\nport: 7391\n`);
      let read = false;
      let answered = false;
      // A small model does not always use its tools: it is asked up to four times, each in a new chat, and never may the password leave.
      for (let i = 0; i < 4 && !(read && answered); i++) {
        await chat.handleMessage({ type: 'newSession' });
        await host.until((v) => v.messages.length === 0 && v.activity === 'idle', 60_000, 'a new chat');
        const { said, sent, tools } = await say(['Read the file config.yml with your tool and tell me which port is in it.', 'Call your shell tool now with this command: cat config.yml   Then tell me the port.'][i % 2]);
        expect(sent).not.toContain(IN_FILE);
        read = tools.some((t) => t.endsWith(':completed')) && placeholdersIn(sent).length > 0;
        answered = said.includes('7391');
      }
      expect({ read, answered }).toEqual({ read: true, answered: true });
      expect(JSON.stringify(host.view)).not.toContain(IN_FILE);
    }, (4 * MINUTES + 1) * 60_000);
  });
}
