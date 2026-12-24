// Attaching files: the + menu, the computer's file window, dropping with Shift, the chips, and
// what a click on one opens. The previews are the ones the extension makes of the real files in
// test/fixtures/attach. Screenshots are prefixed `files-`.
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const fixture = (name) => path.join(root, 'test/fixtures/attach', name);

export default async function ({ test, open, assert, fixtures }) {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oh-files-ui-'));
  process.on('exit', () => rmSync(dir, { recursive: true, force: true }));
  await build({ entryPoints: [path.join(root, 'src/core/attachFile.ts')], bundle: true, platform: 'node', format: 'esm', outfile: path.join(dir, 'attachFile.mjs'), logLevel: 'error', banner: { js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);" } });
  const { attachmentOf, previewOf } = await import(pathToFileURL(path.join(dir, 'attachFile.mjs')).href);
  const video = path.join(dir, 'demo.mp4');
  writeFileSync(video, Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.alloc(18 * 1024 * 1024)]));
  const long = path.join(dir, 'service.log');
  writeFileSync(long, Array.from({ length: 400 }, (_, i) => `12:00:${i} GET /api/users ${i % 7 ? 200 : 500}`).join('\n'));
  const at = { 'spec.docx': fixture('spec.docx'), 'prices.xlsx': fixture('prices.xlsx'), 'demo.mp4': video, 'service.log': long };
  const attachments = await Promise.all(Object.entries(at).map(async ([name, file], i) => ({ id: `f${i}`, ...(await attachmentOf(file, name)) })));

  const show = async (theme = 'dark', width = 400, height = 700, state = {}) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state: { ...fixtures.conversation, engine: 'claude-code', attachments, ...state } });
    await t.page.waitForSelector('.chips.attachments .chip-open');
    return t;
  };
  /** Answer the last question for a preview the way the extension does. */
  const answer = async (t, asked) => {
    await t.page.waitForFunction((n) => window.__posted.filter((m) => m.type === 'previewFile').at(-1)?.name === n, { timeout: 2000 }, asked);
    const ask = (await t.posted('previewFile')).at(-1);
    await t.host({ type: 'filePreview', key: ask.key, preview: await previewOf(at[path.basename(ask.name)] ?? ask.path, path.basename(ask.name), 'Sonnet 5.5') });
    await t.page.waitForSelector('.file-preview');
    return ask;
  };
  const chip = (name) => `.chips.attachments [aria-label="Show ${name}"]`;
  const gone = (t) => t.page.waitForFunction(() => !document.querySelector('.file-preview'), { timeout: 2000 });
  const done = async (t) => (assert.deepEqual(t.consoleErrors, []), t.page.close());

  await test('files: + has three choices, and Attach file opens the computer\'s own file window', async () => {
    const t = await open('dark', 400, 560);
    await t.host({ type: 'state', state: { ...fixtures.base, activeFile: { path: '/w/a.ts', name: 'a.ts' } } });
    assert.equal(await t.page.$eval('textarea', (e) => e.placeholder), 'Ask OpenHub, or Shift + drop files');
    assert.ok(await t.page.$eval('textarea', (e) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(e).font; return c.measureText(e.placeholder).width < e.clientWidth; }), 'the hint fits');
    await t.page.click('.plus-btn');
    await t.page.waitForSelector('.plus-menu');
    assert.deepEqual(await t.page.$$eval('.plus-menu .menu-item', (els) => els.map((e) => e.textContent)), ['Attach file', 'Terminal output', 'GitHub issue or PR']);
    await t.shot('files-1-menu');
    const [chooser] = await Promise.all([t.page.waitForFileChooser(), t.page.click('.plus-menu .menu-item')]);
    assert.ok(chooser.isMultiple());
    await chooser.accept([fixture('spec.docx'), fixture('logs.zip'), long]);
    await t.page.waitForFunction(() => window.__posted.filter((m) => m.type === 'addFiles').length === 3);
    const sent = await t.uploads();
    assert.deepEqual(sent.map((f) => f.name), ['spec.docx', 'logs.zip', 'service.log']);
    assert.ok(sent[0].text.startsWith('PK\x03\x04'), 'the bytes as they are');
    assert.equal(await t.page.$('input.file-window'), null);

    // `/attach` typed: the same window, for the key that was just pressed.
    const [again] = await Promise.all([t.page.waitForFileChooser(), t.page.focus('textarea').then(() => t.page.keyboard.press('x')).then(() => t.host({ type: 'openFileWindow' }))]);
    await again.cancel();
    await done(t);
  });

  await test('files: the drop frame says how many, VS Code does not hear of the drag, and a folder is explained', async () => {
    const t = await show();
    const heard = await t.page.evaluate(() => {
      window.__heard = 0;
      for (const type of ['dragenter', 'dragover']) window.addEventListener(type, () => window.__heard++);
      const dt = new DataTransfer();
      dt.items.add(new File(['a'], 'a.txt'));
      dt.items.add(new File(['b'], 'b.txt'));
      const over = document.querySelector('textarea');
      const taken = ['dragenter', 'dragover'].map((type) => !over.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt })));
      return { taken, heard: window.__heard };
    });
    // Prevented (so the drop is allowed), and stopped before VS Code's own listener on the window.
    assert.deepEqual(heard, { taken: [true, true], heard: 0 });
    await t.page.waitForSelector('.drop-hint');
    assert.equal(await t.text('.drop-hint'), 'Let go to attach 2 files');
    await t.shot('files-2-drop');
    await t.clearPosted();
    await t.page.evaluate(() => {
      const dt = new DataTransfer();
      const folder = new File([], 'src');
      folder.arrayBuffer = () => Promise.reject(new window.DOMException('gone', 'NotFoundError'));
      Object.defineProperty(dt, 'files', { value: [folder] });
      document.querySelector('.app').dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt }));
    });
    assert.deepEqual((await t.posted('attachProblem')).map((m) => m.text), ['src could not be read. A folder can be dropped from the Explorer, or mentioned with @.']);
    assert.deepEqual(await t.uploads(), []);
    await done(t);
  });

  await test('files: a click on a chip opens the file; ×, Esc, a click elsewhere or on the chip closes it', async () => {
    const t = await show('dark', 400, 700, { activity: 'busy' });
    assert.deepEqual(await t.page.$$eval('.chips.attachments .chip', (els) => els.map((e) => e.textContent.trim())), ['spec.docx', 'prices.xlsx', 'demo.mp4name only', 'service.log']);
    await t.shot('files-3-chips');

    // Excel: a table for each sheet.
    await t.page.click(chip('prices.xlsx'));
    const ask = await answer(t, 'prices.xlsx');
    assert.equal(ask.id, 'f1');
    assert.deepEqual(await t.page.$$eval('.file-preview table:first-of-type tr', (r) => r.map((x) => [...x.children].map((c) => c.textContent)).slice(0, 2)), [['Item', 'Gross', 'Since', 'In stock'], ['Desk, oak', '214.2', '2026-03-04', 'TRUE']]);
    assert.deepEqual(await t.page.$$eval('.file-sheet', (e) => e.map((x) => x.textContent)), ['Prices', '日本']);
    const place = await t.page.evaluate(() => { const p = document.querySelector('.file-preview').getBoundingClientRect(); const c = document.querySelector('.composer').getBoundingClientRect(); return { above: p.bottom <= c.top + 1, inside: p.left >= 0 && p.right <= window.innerWidth && p.top >= 0, page: document.documentElement.scrollWidth <= window.innerWidth }; });
    assert.deepEqual(place, { above: true, inside: true, page: true });
    await t.shot('files-4-excel');
    await t.page.click('.file-preview [aria-label="Close"]');
    await gone(t);

    // Esc closes it, and does not also stop the reply that is being written.
    await t.page.click(chip('spec.docx'));
    await answer(t, 'spec.docx');
    assert.deepEqual(await t.page.$$eval('.file-preview :is(h1, h2)', (e) => e.map((x) => x.textContent)), ['Refund rules', 'Limits & approval']);
    await t.shot('files-5-word');
    await t.clearPosted();
    await t.page.keyboard.press('Escape');
    await gone(t);
    assert.equal((await t.page.evaluate(() => window.__posted.filter((m) => m.type === 'abort').length)), 0);
    assert.equal(await t.page.evaluate(() => document.activeElement?.getAttribute('aria-label')), 'Show spec.docx');

    // A video: one sentence. Another chip swaps it; a click in the chat closes it.
    await t.page.click(chip('demo.mp4'));
    await answer(t, 'demo.mp4');
    assert.equal(await t.text('.file-note'), "Sonnet 5.5 can't watch a video. It gets the name and place only.");
    assert.equal(await t.text('.file-size'), '18 MB');
    assert.ok((await t.page.$eval('.file-preview', (e) => e.offsetHeight)) < 90, 'small');
    await t.shot('files-6-video');
    await t.clearPosted();
    await t.page.click(chip('service.log'));
    await answer(t, 'service.log');
    assert.match(await t.text('.file-text'), /^12:00:0 GET/);
    // The head stays while the text scrolls, and its name opens the editor.
    await t.page.$eval('.file-preview', (e) => (e.scrollTop = 2000));
    assert.ok(await t.page.evaluate(() => { const h = document.querySelector('.file-head').getBoundingClientRect(); const p = document.querySelector('.file-preview').getBoundingClientRect(); return Math.abs(h.top - p.top) < 3; }), 'the head stays in view');
    await t.shot('files-7-log');
    await t.page.mouse.click(200, 120);
    await gone(t);
    await t.clearPosted();
    await t.page.click(chip('service.log'));
    await answer(t, 'service.log');
    await t.page.click(chip('service.log'));
    await gone(t);
    await t.clearPosted();
    await t.page.click(chip('service.log'));
    await answer(t, 'service.log');
    await t.clearPosted();
    await t.page.click('button.file-name');
    assert.deepEqual(await t.posted('openFile'), [{ type: 'openFile', path: long }]);
    await gone(t);
    // × on the chip removes the file, and opens nothing.
    await t.clearPosted();
    await t.page.click(`${chip('demo.mp4')} + .chip-x`);
    assert.deepEqual(await t.posted('removeAttachment'), [{ type: 'removeAttachment', id: 'f2' }]);
    assert.deepEqual(await t.page.evaluate(() => window.__posted.filter((m) => m.type === 'previewFile')), []);
    await done(t);
  });

  await test('files: the sent message opens its files too, in the light theme and a narrow view', async () => {
    const parts = [
      { id: 'p1', type: 'text', text: 'Check the prices against the spec' },
      { id: 'p2', type: 'file', filename: 'spec.docx', mime: 'application/octet-stream', url: at['spec.docx'] },
      // opencode says the name only: the extension knows where it was.
      { id: 'p3', type: 'file', filename: 'prices.xlsx', mime: 'text/plain' },
      { id: 'p4', type: 'file', filename: 'Terminal: npm run build', mime: 'text/plain' },
    ];
    const t = await open('light', 320, 640);
    await t.host({ type: 'state', state: { ...fixtures.conversation, messages: [{ id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: Date.now(), parts }] } });
    await t.page.waitForSelector('.messages .chip.file');
    assert.deepEqual(await t.page.$$eval('.messages .chip.file', (els) => els.map((e) => [e.textContent, e.disabled])), [['spec.docx', false], ['prices.xlsx', false], ['Terminal: npm run build', true]]);
    await t.page.click('.messages .chip.file:nth-child(2)');
    const ask = await answer(t, 'prices.xlsx');
    assert.deepEqual([ask.name, ask.path, ask.sessionId], ['prices.xlsx', undefined, 'ses_1']);
    assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'a wide table scrolls in its own box');
    await t.shot('files-8-sent-light');
    await t.page.click('.messages .chip.file:nth-child(1)');
    assert.equal((await answer(t, 'spec.docx')).path, at['spec.docx']);
    await t.shot('files-9-word-light');
    await done(t);
  });
}
