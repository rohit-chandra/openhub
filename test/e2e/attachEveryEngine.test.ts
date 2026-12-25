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

    it('the model gets the words of every kind of file, and the name of one without any', async () => {
      const files = [
        file('spec.docx'),
        file('prices.xlsx'),
        file('talk.pptx'),
        file('logs.zip'),
        file('größe 1#2 %41.txt', Buffer.from('\ufeffMARK_UTF16 größe', 'utf16le')),
        file('notes.txt', Buffer.from('MARK_PLAIN text')),
        file('logo.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><title>MARK_SVG</title></svg>')),
        file('demo.mp4', Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.alloc(9000, 7)])),
      ];
      for (const f of files) await chat.handleMessage({ type: 'addFiles', files: [f] });
      expect(host.view!.attachments.map((a) => a.name)).toEqual(files.map((f) => f.name));
      expect(host.view!.notice?.level).not.toBe('warn');
      const word = host.view!.attachments[0];
      expect(await preview({ id: word.id, name: word.name, path: word.path })).toMatchObject({ name: 'spec.docx', type: 'word', markdown: true, size: 36_681, text: expect.stringContaining('# Limits & approval') });

      const sent = await say('compare them');
      for (const mark of ['MARK_WORD', 'MARK_EXCEL', '2026-03-04', 'MARK_SLIDES', 'app.log (15 bytes)', 'MARK_UTF16 größe', 'MARK_PLAIN', 'MARK_SVG']) expect(sent, mark).toContain(mark);
      expect(sent).toMatch(/demo\.mp4 is a video, 8\.8 KB\. What is in it could not be read/);
      // None of the packed bytes.
      expect(sent).not.toMatch(/PK\\u0003|\\u0000|\ufffd/);

      // The sent message shows each file, and a click on it still opens it.
      const chips = host.view!.messages.filter((m) => m.role === 'user').at(-1)!.parts.flatMap((p) => (p.type === 'file' ? [p] : []));
      expect(chips.map((c) => path.basename(c.filename)).sort()).toEqual(files.map((f) => f.name).sort());
      const chip = chips.find((c) => c.filename.endsWith('prices.xlsx'))!;
      expect((await preview({ name: chip.filename, path: chip.url })).sheets?.[0].rows[1][0]).toBe('Desk, oak');
    }, 240_000);

    it('a document from the project, and a secret inside a document that is taken out', async () => {
      await chat.handleMessage({ type: 'addPaths', paths: [fixture('spec.odt')] });
      const key = `sk-ant-api03-${'Qx7Zp2Lm9Kd4Vt8'.repeat(6)}`;
      await chat.handleMessage({ type: 'addFiles', files: [file('keys.csv', Buffer.from(`\ufeffname,value\nmain,${key}\nMARK_AFTER,1`, 'utf16le'))] });
      expect(host.view!.attachments[1].text).toContain(key);
      const copy = host.view!.attachments[1].path!;
      expect(existsSync(copy)).toBe(true);
      await host.until((v) => v.attachments[1]?.check?.state === 'found', 20_000, 'the secret check of the file');
      expect(host.view!.attachments[0].check).toEqual({ state: 'clean' });
      const sent = await say('and these');
      expect(sent).toContain('MARK_WORD');
      expect(sent).toContain('MARK_AFTER');
      expect(sent).not.toContain(key);
      // Nor where the file with the secret is: an agent could open it. OpenHub's own copy of it is gone.
      expect(sent).not.toContain(path.basename(path.dirname(copy)));
      expect(existsSync(copy)).toBe(false);
    }, 240_000);

    it('a PDF with a password in it goes as its masked text: not the file, and not its place', async () => {
      const password = ['Harbor', '4821', 'q'].join('');
      const pdf = pdfOf(['MARK_PDF deploy notes', `password: ${password}`]);
      await chat.handleMessage({ type: 'addFiles', files: [file('deploy.pdf', pdf)] });
      const { path: at, text, fileType } = host.view!.attachments[0];
      expect(fileType).toBe('pdf');
      expect(text).toContain(password);
      const sent = await say('what does it say');
      expect(sent).toContain('MARK_PDF');
      expect(sent).toMatch(/SECRET/);
      expect(sent).not.toContain(password);
      expect(sent).not.toContain(pdf.toString('base64').slice(0, 60));
      expect(sent).not.toContain(path.basename(path.dirname(at!)) + '/deploy.pdf');
      expect(sent).not.toContain(JSON.stringify(at).slice(1, -1));
    }, 240_000);

    it.runIf(e.id === 'claude-code')('Claude Code reads an attached PDF itself, without asking for a file the user has just handed over', async () => {
      r.ctx.settings['claudeCode.permissionMode'] = 'default';
      await chat.handleMessage({ type: 'addFiles', files: [file('vat.pdf', readFileSync(path.join(__dirname, '../fixtures/vat-rules.pdf')))] });
      const { path: at, label } = host.view!.attachments[0];
      expect(label).toBe('vat.pdf · 2 pages');
      const asked = host.posted.length;
      const sent = await say(`[[tool:Read ${JSON.stringify({ file_path: at })}]]`);
      expect(host.posted.slice(asked).some((p) => p.type === 'state' && p.state.permissions.length > 0)).toBe(false);
      expect(host.view!.permissions).toEqual([]);
      expect(host.view!.messages.at(-1)!.parts.find((p) => p.type === 'tool')).toMatchObject({ tool: 'Read', status: 'completed' });
      expect(sent).toContain(JSON.stringify(at).slice(1, -1));
    }, 120_000);
  });
}
