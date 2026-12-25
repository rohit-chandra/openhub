import { existsSync, readFileSync } from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ChatController } from '../../src/ui/controller';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import type { FilePreview } from '../../src/shared/fileTypes';
import type { UploadedFile } from '../../src/shared/protocol';
import type { EngineId } from '../../src/shared/types';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Files of any type, attached the way the chat does it (their content from the computer's file
 * window, or a path from the Explorer), through the real controller and the real engines. What the
 * mock model was sent is the proof that the engine passed it on.
 */
const fixture = (name: string) => path.join(__dirname, '../fixtures/attach', name);
const file = (name: string, data?: Buffer): UploadedFile => {
  const bytes = data ?? readFileSync(fixture(name));
  // An ArrayBuffer of its own, as VS Code hands it over.
  return { name, data: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer };
};

/** A one-page PDF with these lines, not compressed. */
function pdfOf(lines: string[]): Buffer {
  const text = `BT /F1 12 Tf 50 700 Td ${lines.map((l) => `(${l}) Tj 0 -20 Td`).join(' ')} ET`;
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>', '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', `<< /Length ${text.length} >>\nstream\n${text}\nendstream`, '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>'];
  return Buffer.from(`%PDF-1.4\n${objects.map((o, i) => `${i + 1} 0 obj\n${o}\nendobj\n`).join('')}trailer << /Root 1 0 R /Size 6 >>\n%%EOF\n`, 'latin1');
}

for (const e of EVERY_ENGINE) {
  describe.skipIf(!e.bin)(`attached files with ${e.name}`, () => {
    let mock: Mock;
    let r: Omit<Rig, 'shell'>;
    let host: FakeHost;
    let chat: ChatController;
    const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
    /** Send, and return everything the model was sent for it. */
    const say = async (text: string) => {
      const before = replies();
      const from = mock.log.length;
      await chat.handleMessage({ type: 'send', text });
      await host.until((v) => v.activity === 'idle' && replies() > before, 90_000, `the reply to "${text}"`);
      return JSON.stringify(mock.log.slice(from).map((l) => l.body)).normalize('NFC');
    };
    const preview = async (m: { id?: string; name: string; path?: string }): Promise<FilePreview> => {
      const key = `k${Math.random()}`;
      await chat.handleMessage({ type: 'previewFile', key, sessionId: host.view!.sessionId, ...m });
      const got = host.posted.filter((p) => p.type === 'filePreview').at(-1)!;
      expect(got.key).toBe(key);
      return got.preview;
    };

    beforeAll(async () => {
      mock = createMockLlm();
      r = await e.make(mock, await mock.listen());
      Object.assign(r.ctx.settings, { defaultEngine: e.id });
      host = new FakeHost(r.ctx);
      chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
      (chat as unknown as { isLocalModel: () => boolean }).isLocalModel = () => false;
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

    it.runIf(e.id === 'claude-code')('repeat', async () => {
      const slow: string[] = []; const ms: number[] = [];
      for (let n = 0; n < Number(process.env.N ?? 40); n++) {
        r.ctx.settings['claudeCode.permissionMode'] = n % 2 ? 'default' : 'plan';
        const at = Date.now(); const from = r.ctx.logs.length;
        try { await say(`hello ${n}`); } catch (err) { slow.push(`HANG at ${n}: ${String(err).slice(0, 200)}\n${r.ctx.logs.slice(from).join('\n')}`); break; }
        ms.push(Date.now() - at); if (ms.at(-1)! > 5000) slow.push(`SLOW ${n} ${ms.at(-1)} ${r.ctx.logs.slice(from).join(' | ')}`);
      }
      console.error(`REP ${ms.length} ok, median ${[...ms].sort((a, b) => a - b)[ms.length >> 1]}, max ${Math.max(...ms)}\n${slow.join('\n')}`);
    }, 1_500_000);
  });
}
