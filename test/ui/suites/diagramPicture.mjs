import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/**
 * A Mermaid diagram as a picture: the menu behind Copy, and the PNG itself. The page has the real
 * chat's content security policy (read from `chatView.ts`), since a picture made from an SVG depends on it.
 */
const root = path.resolve(import.meta.dirname, '../../..');

export default async function ({ test, sleep, assert, fixtures, browser, origin, outDir }) {
  const { conversation } = fixtures;
  const list = /const csp = \[([\s\S]*?)\]\.join/.exec(readFileSync(path.join(root, 'src/ui/chatView.ts'), 'utf8'))[1].replace(/^\s*\/\/.*$/gm, '');
  const csp = [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1].replaceAll('${webview.cspSource}', origin).replaceAll('${nonce}', 'harness')).join('; ');
  const clipboard = (on) => browser.defaultBrowserContext().overridePermissions(origin, on ? ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'] : []);

  async function open(theme = 'dark', width = 460, height = 760) {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 2 });
    if (process.env.UI_SLOW) await page.emulateCPUThrottling(Number(process.env.UI_SLOW));
    await page.setRequestInterception(true);
    const asked = [];
    page.on('request', (r) => {
      asked.push(r.url());
      if (!r.url().startsWith(`${origin}/?`)) return r.continue();
      return r.respond({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': csp }, body: readFileSync(path.join(root, 'test/ui/harness.html'), 'utf8') });
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
    await page.goto(`${origin}/?theme=${theme}`);
    if (process.env.UI_FONT) await page.addStyleTag({ content: `body { --vscode-font-family: "${process.env.UI_FONT}" !important; }` });
    await page.waitForFunction(() => window.__posted.some((m) => m.type === 'ready'));
    const host = (m) => page.evaluate(async (msg) => (window.__host(msg), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))), m);
    const posted = (type) => page.evaluate((t) => window.__posted.filter((m) => m.type === t), type);
    return { page, host, posted, errors, asked };
  }
  const now = Date.now();
  const say = (text) => [
    { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: now, completedAt: now, parts: [{ id: 'pu', type: 'text', text: 'Draw how a refund works' }] },
    { id: 'm1', sessionId: 'ses_1', role: 'assistant', createdAt: now, completedAt: now, parts: [{ id: 'p1', type: 'text', text }] },
  ];
  const block = (code) => `This is the path a refund takes:\n\n\`\`\`mermaid\n${code}\n\`\`\`\n`;
  const draw = async (t, code) => {
    await t.host({ type: 'state', state: { ...conversation, messages: say(block(code)) } });
    await t.page.waitForFunction((c) => document.querySelector('.diagram-host')?.dataset.source?.trim() === c && document.querySelector('.diagram-host svg'), { timeout: 60_000 }, code.trim());
  };
  const copyButton = '.code[data-mermaid] [data-action="copy"]';
  const items = (t) => t.page.$$eval('.diagram-menu [role="menuitem"]', (els) => els.map((e) => e.textContent));
  const press = async (t) => {
    await t.page.hover('.code[data-mermaid]');
    await t.page.click(copyButton);
    await t.page.waitForSelector('.diagram-menu');
  };
  const download = async (t) => {
    await t.page.hover('.code[data-mermaid]');
    await t.page.click('.code[data-mermaid] [data-action="download"]');
    await t.page.waitForSelector('.diagram-menu');
  };
  const choose = (t, label) => t.page.$$eval('.diagram-menu [role="menuitem"]', (els, l) => els.find((e) => e.textContent === l).click(), label);
  const REFUND = 'flowchart LR\n  A[Order] --> B[Approval] --> C[Refund]';

  /**
   * The saved picture, looked at: its size, its border, and for every piece of text in the drawing
   * whether there is ink where that text belongs.
   */
  const look = (t) =>
    t.page.evaluate(async () => {
      const msg = window.__posted.filter((m) => m.type === 'savePicture').at(-1);
      const bytes = new Uint8Array(msg.data);
      const bitmap = await window.createImageBitmap(new window.Blob([bytes], { type: 'image/png' }));
      const c = document.createElement('canvas');
      c.width = bitmap.width;
      c.height = bitmap.height;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.drawImage(bitmap, 0, 0);
      const { data } = g.getImageData(0, 0, c.width, c.height);
      const px = (x, y) => data.slice((y * c.width + x) * 4, (y * c.width + x) * 4 + 4);
      const back = px(0, 0);
      const differs = (x, y, from, by) => { const p = px(x, y); return Math.max(...[0, 1, 2].map((i) => Math.abs(p[i] - from[i]))) > by; };
      // The outermost pixels are bare: nothing of the drawing is cut.
      let cut = 0;
      for (let x = 0; x < c.width; x++) for (const y of [0, 3, c.height - 4, c.height - 1]) if (differs(x, y, back, 12)) cut++;
      for (let y = 0; y < c.height; y++) for (const x of [0, 3, c.width - 4, c.width - 1]) if (differs(x, y, back, 12)) cut++;
      // Where the texts are, in the picture: the drawing's own frame (its viewBox) with the 16 px margin, or more.
      const svg = document.querySelector('.diagram-host svg');
      const vb = svg.viewBox.baseVal;
      const all = svg.getBBox();
      const left = Math.min(vb.x, all.x) - 16;
      const top = Math.min(vb.y, all.y) - 16;
      const scale = c.width / (Math.max(vb.x + vb.width, all.x + all.width) + 16 - left);
      const inv = svg.getScreenCTM().inverse();
      const missing = [];
      let texts = 0;
      for (const el of svg.querySelectorAll('text')) {
        const word = el.textContent.trim();
        const r = el.getBoundingClientRect();
        if (!word || !r.width || getComputedStyle(el).visibility === 'hidden' || getComputedStyle(el).opacity === '0') continue;
        texts++;
        const a = new window.DOMPoint(r.left, r.top).matrixTransform(inv);
        const b = new window.DOMPoint(r.right, r.bottom).matrixTransform(inv);
        const [x0, y0, x1, y1] = [(a.x - left) * scale, (a.y - top) * scale, (b.x - left) * scale, (b.y - top) * scale].map(Math.round);
        // Ink: neighbouring pixels that differ clearly, over the width of the text.
        let columns = 0;
        for (let x = Math.max(1, x0); x < Math.min(c.width, x1); x++) {
          for (let y = Math.max(1, y0); y < Math.min(c.height, y1); y++) if (differs(x, y, px(x, y - 1), 60)) { columns++; break; }
        }
        if (columns < (x1 - x0) * 0.35) missing.push(`${word}: ${columns} of ${x1 - x0}`);
      }
      return { width: c.width, height: c.height, natural: vb.width, scale, back: [...back], cut, texts, missing, shown: svg.textContent.length, png: window.btoa(Array.from(bytes, (b) => String.fromCharCode(b)).join('')) };
    });
  const keep = (name, p) => writeFileSync(path.join(outDir, `${name}.png`), Buffer.from(p.png, 'base64'));
  const saved = async (t, n = 1) => {
    await t.page.waitForFunction((k) => window.__posted.filter((m) => m.type === 'savePicture').length === k, { timeout: 60_000 }, n);
    return look(t);
  };

  const KINDS = {
    flowchart: 'flowchart TD\n  A["Order <b>paid</b>"] -->|refund asked| B{Approved?}\n  B -->|yes| C[(Ledger)]\n  B -->|no| D([Letter to the customer])\n  subgraph Bank\n    C --> E[Payout]\n  end',
    sequence: 'sequenceDiagram\n  participant U as User\n  participant S as Shop\n  U->>S: Ask for a refund\n  Note over U,S: within thirty days\n  loop every hour\n    S-->>U: Status\n  end',
    class: 'classDiagram\n  class Refund {\n    +int cents\n    +approve() bool\n  }\n  Order "1" --> "many" Refund : has',
    state: 'stateDiagram-v2\n  [*] --> Asked\n  Asked --> Approved : clerk agrees\n  state Approved {\n    Paying --> Paid\n  }\n  Approved --> [*]',
    gantt: 'gantt\n  title Release plan\n  dateFormat YYYY-MM-DD\n  section Build\n  Picture of a diagram :a1, 2026-12-01, 6d\n  section Check\n  Tests on three systems :after a1, 4d',
    pie: 'pie title Where refunds go\n  "Card" : 61\n  "Voucher" : 27\n  "Bank transfer" : 12',
    er: 'erDiagram\n  CUSTOMER ||--o{ ORDER : places\n  ORDER {\n    int id\n    string state\n  }',
    'other writing': 'flowchart LR\n  A[注文を確認する] --> B[Возврат денег] --> C[استرداد المبلغ] --> D[धनवापसी 退款]',
  };
  for (const theme of ['dark', 'light']) {
    await test(`diagram picture: every kind, whole, with its words (${theme})`, async () => {
      const t = await open(theme);
      let n = 0;
      for (const [kind, code] of Object.entries(KINDS)) {
        await draw(t, code);
        const background = await t.page.evaluate(() => getComputedStyle(document.body).backgroundColor.match(/\d+/g).map(Number));
        await download(t);
        await choose(t, 'PNG picture');
        const p = await saved(t, ++n);
        keep(`dp-${kind.replace(' ', '-')}-${theme}`, p);
        assert.ok(p.texts >= 3, `${kind}: ${p.texts} texts`);
        assert.deepEqual(p.missing, [], `${kind}: every word is in the picture`);
        assert.equal(p.cut, 0, `${kind}: nothing is cut`);
        assert.ok(Math.abs(p.scale - 2) < 0.02, `${kind}: twice its size (${p.scale})`);
        assert.deepEqual(p.back, [...background.slice(0, 3), 255], `${kind}: the chat's background`);
      }
      assert.ok(t.asked.every((u) => u.startsWith(origin) || /^(data|blob):/.test(u)), 'nothing is fetched');
      assert.deepEqual(t.errors, []);
      await t.page.close();
    });
  }

  for (const [theme, width] of [['dark', 460], ['light', 300]]) {
    await test(`diagram picture: the menu, by mouse and by keyboard (${theme}, ${width} px)`, async () => {
      await clipboard(true);
      const t = await open(theme, width, 420);
      await draw(t, REFUND);
      await sleep(200);
      await press(t);
      assert.deepEqual(await items(t), ['Copy as picture', 'Copy code']);
      const box = await t.page.$eval('.diagram-menu', (e) => { const r = e.getBoundingClientRect(); return [r.left, r.top, r.right, r.bottom, e.scrollWidth - e.clientWidth, e.scrollHeight - e.clientHeight]; });
      assert.ok(box[0] >= 0 && box[1] >= 0 && box[2] <= width && box[3] <= 420 && box[4] <= 0 && box[5] <= 0, `inside the view (${box})`);
      // The menu holds the bar in view, also when the pointer goes elsewhere.
      await t.page.mouse.move(5, 410);
      await sleep(250);
      assert.equal(await t.page.$eval('.code[data-mermaid] .code-bar', (e) => getComputedStyle(e).opacity), '1');
      await t.page.screenshot({ path: path.join(outDir, `dp-menu-${width}-${theme}.png`) });
      // A click outside closes it and does nothing else; so does the button itself.
      await t.page.mouse.click(5, 410);
      assert.equal(await t.page.$('.diagram-menu'), null);
      await press(t);
      await t.page.click(copyButton);
      assert.equal(await t.page.$('.diagram-menu'), null);
      assert.equal(await t.page.$eval(copyButton, (e) => e.getAttribute('aria-expanded')), 'false');

      // Keyboard: Enter opens it on the first row, the arrows go round, Esc gives the button back.
      const at = () => t.page.evaluate(() => document.activeElement.textContent);
      await t.page.focus(copyButton);
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector('.diagram-menu');
      assert.equal(await at(), 'Copy as picture');
      await t.page.keyboard.press('ArrowUp');
      assert.equal(await at(), 'Copy code');
      await t.page.keyboard.press('ArrowDown');
      assert.equal(await at(), 'Copy as picture');
      await t.page.keyboard.press('Escape');
      assert.equal(await t.page.$('.diagram-menu'), null);
      assert.equal(await t.page.evaluate((s) => document.activeElement === document.querySelector(s), copyButton), true);
      assert.deepEqual(await t.posted('abort'), []);

      // Copy code is what Copy did before.
      await t.page.keyboard.press('Enter');
      await t.page.keyboard.press('ArrowUp');
      await t.page.keyboard.press('Enter');
      assert.deepEqual((await t.posted('copy')).map((m) => m.text.trim()), [REFUND]);
      assert.equal(await t.page.$eval(copyButton, (e) => e.textContent), 'Copied');
      await t.page.waitForFunction((s) => document.querySelector(s).textContent === 'Copy', {}, copyButton);

      // Copy as picture: a PNG is on the clipboard, and nothing went to the host.
      await t.page.bringToFront();
      await press(t);
      await choose(t, 'Copy as picture');
      await t.page.waitForFunction((s) => document.querySelector(s).textContent === 'Copied', { timeout: 30_000 }, copyButton);
      const onClipboard = await t.page.evaluate(async () => {
        const [item] = await window.navigator.clipboard.read();
        const picture = await window.createImageBitmap(await item.getType('image/png'));
        return [item.types, picture.width > 600];
      });
      assert.deepEqual(onClipboard, [['image/png'], true]);
      assert.equal((await t.posted('savePicture')).length, 0);

      // The same while its code shows, and at full size.
      await t.page.click('.code[data-mermaid] [data-action="preview"]');
      await download(t);
      await choose(t, 'PNG picture');
      const behind = await saved(t, 1);
      await t.page.click('.code[data-mermaid] [data-action="preview"]');
      await t.page.click('.code[data-mermaid] [data-action="expand"]');
      await download(t);
      await choose(t, 'PNG picture');
      const full = await saved(t, 2);
      // Download has the drawing as an SVG file too, with nothing in it that could run.
      await download(t);
      assert.deepEqual(await items(t), ['PNG picture', 'SVG file']);
      await choose(t, 'SVG file');
      const { svg, name } = (await t.posted('saveDrawing'))[0];
      assert.equal(name, 'diagram');
      assert.ok(svg.startsWith('<svg') && /viewBox/.test(svg) && svg.includes('Approval') && !/<script|foreignObject|\son\w+=/i.test(svg));
      assert.deepEqual([full.width, full.height], [behind.width, behind.height]);
      assert.deepEqual(full.missing, []);
      assert.deepEqual(t.errors, []);
      await t.page.close();
    });
  }

  await test('diagram picture: a clipboard that takes no pictures says so and offers Download', async () => {
    await clipboard(true);
    const t = await open('dark', 300);
    await draw(t, REFUND);
    await t.page.evaluate(() => (window.navigator.clipboard.write = () => Promise.reject(new window.DOMException('no', 'NotAllowedError'))));
    await press(t);
    await choose(t, 'Copy as picture');
    await t.page.waitForSelector('.diagram-menu .menu-note:not([hidden])', { timeout: 30_000 });
    assert.equal(await t.page.$eval('.diagram-menu .menu-note', (e) => e.textContent), 'Pictures cannot be copied here. Download it instead.');
    assert.deepEqual(await items(t), ['Download as picture', 'Copy code']);
    assert.equal(await t.page.evaluate(() => document.activeElement.textContent), 'Download as picture');
    const [left, right] = await t.page.$eval('.diagram-menu', (e) => [e.getBoundingClientRect().left, e.getBoundingClientRect().right]);
    assert.ok(left >= 8 && right <= 292, `inside the view (${left} to ${right})`);
    await sleep(150);
    await t.page.screenshot({ path: path.join(outDir, 'dp-menu-no-clipboard.png') });
    await t.page.keyboard.press('Enter');
    assert.equal((await saved(t)).cut, 0);
    assert.equal(await t.page.$('.diagram-menu'), null);
    await t.page.close();
  });

  await test('diagram picture: a very large diagram is capped, and the chat stays usable', async () => {
    const t = await open();
    // 220 boxes in a row: far wider than a canvas can be.
    await draw(t, `flowchart LR\n${Array.from({ length: 220 }, (_, i) => `  N${i}[Step number ${i}] --> N${i + 1}[Step number ${i + 1}]`).join('\n')}`);
    await download(t);
    await choose(t, 'PNG picture');
    const p = await saved(t);
    assert.ok(p.natural > 20_000, `${p.natural} px wide`);
    assert.ok(p.width <= 8192 && p.width > 8000 && p.width * p.height <= 24_000_000, `${p.width} x ${p.height}`);
    assert.equal(p.cut, 0);
    await t.page.type('textarea', 'still here');
    assert.equal(await t.page.$eval('textarea', (e) => e.value), 'still here');
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  await test('diagram picture: what a model writes into a diagram stays a drawing', async () => {
    const t = await open();
    await draw(t, '%%{init: {"themeCSS": ".node rect { background: url(https://example.com/a.png) }"}}%%\nflowchart LR\n  A["<img src=x onerror=window.pwned=1> pay"] --> B["<script>window.pwned=1</script> ok"]\n  click A "https://example.com/steal" "tip"');
    await download(t);
    await choose(t, 'PNG picture');
    assert.equal((await saved(t)).cut, 0);
    assert.equal(await t.page.evaluate(() => window.pwned), undefined);
    assert.ok(t.asked.every((u) => u.startsWith(origin) || /^(data|blob):/.test(u)), 'nothing is fetched');
    await t.page.close();
    // One that does not parse is code: Copy copies it at once.
    const u = await open();
    await u.host({ type: 'state', state: { ...conversation, messages: say(block('flowchart LR\n  A[[[ --> ')) } });
    await u.page.waitForSelector('.diagram-failed', { timeout: 30_000 });
    await u.page.click(copyButton);
    assert.equal(await u.page.$('.diagram-menu'), null);
    assert.equal((await u.posted('copy')).length, 1);
    await u.page.close();
  });
}
