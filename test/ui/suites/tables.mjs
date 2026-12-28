// Tables of a reply and of a file: both ways to scroll, the names that stay, the accent, Copy table
// and Download; an SVG as a picture; Copy and Download on every kind of drawing. Screenshots: `tab-`.
export default async function ({ test, open, sleep, assert, fixtures, browser, origin }) {
  const now = Date.now();
  const say = (text, ask = 'How many refunds did we have per month?') => [
    { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: now - 9000, completedAt: now - 9000, parts: [{ id: 'pu', type: 'text', text: ask }] },
    { id: 'm1', sessionId: 'ses_1', role: 'assistant', createdAt: now - 8000, completedAt: now, parts: [{ id: 't1', type: 'text', text }] },
  ];
  const show = async (state, theme = 'dark', width = 400, height = 560) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'idle', ...state } });
    await sleep(300);
    return t;
  };
  const done = async (t) => (assert.deepEqual(t.consoleErrors, []), t.page.close());
  const clipboard = (on) => browser.defaultBrowserContext().overridePermissions(origin, on ? ['clipboard-read', 'clipboard-write', 'clipboard-sanitized-write'] : []);
  const items = (t) => t.page.$$eval('.diagram-menu [role="menuitem"]', (els) => els.map((e) => e.textContent));
  const choose = (t, label) => t.page.$$eval('.diagram-menu [role="menuitem"]', (els, l) => els.find((e) => e.textContent === l).click(), label);
  const bar = async (t, block, action) => {
    await t.page.hover(block);
    await sleep(200);
    await t.page.click(`${block} [data-action="${action}"]`);
  };
  /** What pasting puts into a document: the cells, row by row. */
  const pasted = async (t) => {
    await t.page.evaluate(() => {
      const e = document.createElement('div');
      e.id = 'paste';
      e.contentEditable = 'true';
      e.style.cssText = 'position:fixed;inset:0;z-index:999;background:#fff';
      document.body.append(e);
      e.focus();
    });
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('v');
    await t.page.keyboard.up('Control');
    await t.page.waitForFunction(() => document.querySelector('#paste').textContent, { timeout: 5000 });
    return t.page.evaluate(() => {
      const e = document.querySelector('#paste');
      const cells = [...e.querySelectorAll('tr')].map((r) => [...r.cells].map((c) => c.innerText));
      e.remove();
      return cells;
    });
  };
  const box = (t, sel) =>
    t.page.$eval(sel, (e) => {
      const th = e.querySelector('th').getBoundingClientRect(), r = e.getBoundingClientRect();
      return { wide: e.scrollWidth > e.clientWidth, tall: e.scrollHeight > e.clientHeight, nameTop: Math.round(th.top - r.top), right: r.right, height: r.height, left: e.scrollLeft, top: e.scrollTop };
    });

  const CSV = 'month,orders,refunds,refund rate,revenue\nJuly,1204,38,3.2%,48160.00\nAugust,1187,41,3.5%,47480.00\nNovember,1968,97,4.9%,78720.00';
  const MONTHS = CSV.split('\n').map((l) => l.split(','));
  const COLUMNS = ['order', 'customer', 'city', 'country', 'method', 'reason', 'approved by', 'total'];
  const BIG = `${COLUMNS.join(',')}\n${Array.from({ length: 1204 }, (_, i) => `R-${10421 + i},Customer ${i},${['Lisbon', 'Berlin', 'Dublin'][i % 3]},${['PT', 'DE', 'IE'][i % 3]},card,"damaged, on arrival",Kim,${(i * 1.25 + 10).toFixed(2)}`).join('\n')}`;
  const MD = `| ${COLUMNS.join(' | ')} |\n|${COLUMNS.map((_, i) => (i === 7 ? '---:' : '---')).join('|')}|\n${Array.from({ length: 40 }, (_, i) => `| R-${i} | Customer ${i} | Lisbon | Portugal | card | damaged | Kim | ${i}.50 |`).join('\n')}`;
  const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 320 120"><rect x="6" y="36" width="78" height="44" rx="8" fill="none" stroke="#7aa2f7"/><text x="45" y="62" text-anchor="middle" fill="#8a8f98" font-size="11">Order</text><script>window.pwned=1</script><circle cx="200" cy="58" r="20" fill="#e0af68" onclick="window.pwned=1"/></svg>';

  await test('tables: one the model wrote as text, lined up with spaces, is a table too', async () => {
    const BASKET = `change  productName                        price  category
ADD     $20 Kaffa® Welcome Gift            0      HARDWARE
ADD     Starter Kit with Two Filters       0      HARDWARE  (tier: Standard Shipping)
ADD     250 Pods                           55     HARDWARE
ADD     Compact Milk Frother               0      HARDWARE
ADD     Monthly & Paperless discount      -10     HARDWARE
ADD     2-Year Price Guarantee discount   -25     HARDWARE
ADD     1 Travel Mug refill for 1 month    0      HARDWARE
ADD     Decaf Sampler                      0      COFFEE`;
    const LONG = 'Rows where the order was placed twice within a minute, which the old check counted as one';
    const reply = `What is in the basket:\n\n\`\`\`\n${BASKET}\n\`\`\`\n\nThe basket totals $20.\n\n\`\`\`text\n+-------+-------+\n| check | note  |\n+-------+-------+\n| dupes | ${LONG} |\n| nulls | none  |\n+-------+-------+\n\`\`\`\n\n\`\`\`\nsrc/\n├── ui/     the chat\n└── core/   engines\n\`\`\``;
    await clipboard(true);
    for (const [theme, width] of [['dark', 760], ['light', 400], ['dark', 300]]) {
      const t = await show({ messages: say(reply, 'What is in the basket?') }, theme, width, 640);
      const [first, second, tree] = await t.page.$$('.code');
      assert.equal(await tree.evaluate((e) => e.matches('.previewing') || !!e.querySelector('table')), false);
      const cells = await first.$$eval('tr', (rows) => rows.map((r) => [...r.cells].map((c) => c.innerText)));
      assert.equal(cells.length, 9);
      assert.deepEqual(cells[0], ['change', 'productName', 'price', 'category', '']);
      assert.deepEqual(cells[2], ['ADD', 'Starter Kit with Two Filters', '0', 'HARDWARE', '(tier: Standard Shipping)']);
      assert.equal(await first.$eval('pre', (e) => e.offsetHeight), 0);
      // The prices stand under each other, and the card stays in the chat.
      assert.equal(await first.$eval('tbody tr:nth-child(5) td:nth-child(3)', (e) => getComputedStyle(e).textAlign), 'end');
      assert.ok(await first.evaluate((e) => e.getBoundingClientRect().right <= e.closest('.md').getBoundingClientRect().right + 1));
      // A sentence wraps: nothing of it is cut.
      assert.ok(await second.$$eval('td', (els) => els.every((e) => e.scrollWidth <= e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis')));
      await t.shot(`tab-text-${theme}-${width}`);
      if (width === 760) {
        const block = '.code[data-table]';
        await bar(t, block, 'copy-table');
        await t.page.waitForFunction(() => document.querySelector('.code[data-table] [data-action="copy-table"]').textContent === 'Copied', { timeout: 5000 });
        assert.deepEqual((await pasted(t))[5], ['ADD', 'Monthly & Paperless discount', '-10', 'HARDWARE', '']);
        await bar(t, block, 'download-table');
        await t.clearPosted();
        await choose(t, 'Excel file');
        assert.deepEqual((await t.posted('saveTable'))[0].rows[1], ['ADD', '$20 Kaffa® Welcome Gift', '0', 'HARDWARE', '']);
        await bar(t, block, 'preview');
        assert.equal(await first.$eval('pre', (e) => e.innerText.trim()), BASKET);
      }
      await done(t);
    }
  });

  await test('tables: one written as text is code until all of it is there, and in a block of a language', async () => {
    const table = 'name    count  total\nfirst   1      10\nsecond  2      20\nthird   3      30';
    const written = (text, over) => {
      const messages = say(text);
      if (!over) delete messages[1].completedAt;
      return { messages, activity: over ? 'idle' : 'busy' };
    };
    const t = await show(written(`Here:\n\n\`\`\`\n${table}`, false));
    await t.page.waitForFunction(() => document.querySelector('.code')?.textContent.includes('third'), { timeout: 5000 });
    assert.equal(await t.page.$('.code table'), null);
    await t.host({ type: 'state', state: { ...fixtures.conversation, ...written(`Here:\n\n\`\`\`\n${table}\n\`\`\`\n\nThree rows.\n\n\`\`\`bash\n${table}\n\`\`\``, true) } });
    await t.page.waitForFunction(() => document.querySelectorAll('.code').length === 2 && document.querySelector('.code table'), { timeout: 5000 });
    assert.equal(await t.page.$$eval('.code table', (e) => e.length), 1);
    assert.equal(await t.page.$$eval('.code table tbody tr', (e) => e.length), 3);
    await done(t);
  });

  await test('tables: a CSV in a reply is a table in the accent, with its code one click away', async () => {
    for (const [theme, width, engine] of [['dark', 400, 'claude-code'], ['light', 300, 'codex']]) {
      const model = engine === 'codex' ? { providerId: 'codex', modelId: 'gpt-6' } : fixtures.conversation.model;
      const t = await show({ engine, model, messages: say(`November had the most:\n\n\`\`\`csv\n${CSV}\n\`\`\`\n\nThe rate went down.`) }, theme, width);
      assert.deepEqual(await t.page.$$eval('.table-scroll.data tr', (rs) => rs.map((r) => [...r.cells].map((c) => c.textContent))), MONTHS);
      assert.deepEqual(await t.page.$$eval('.table-scroll.data th', (els) => els.map((e) => e.className)), ['', 'num', 'num', 'num', 'num']);
      assert.equal(await t.text('.table-count'), '3 rows');
      const look = await t.page.$eval('.table-scroll.data', (e) => {
        const accent = document.createElement('i');
        accent.style.color = 'var(--oh-accent)';
        e.append(accent);
        const a = getComputedStyle(accent).color;
        accent.remove();
        const th = getComputedStyle(e.querySelector('th')), td = getComputedStyle(e.querySelector('td'));
        return { names: th.color === a, line: th.borderBottomColor === a, faint: td.borderBottomColor !== a };
      });
      assert.deepEqual(look, { names: true, line: true, faint: true });
      await t.page.hover('.code[data-table]');
      await sleep(250);
      // The buttons stand in the head of the card: nothing of the table is covered.
      const [table, buttons] = await t.page.evaluate(() => ['.table-scroll.data', '.code[data-table] .code-actions'].map((q) => { const r = document.querySelector(q).getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right }; }));
      assert.ok(buttons.bottom <= table.top + 1 && buttons.left >= 0 && buttons.right <= table.right + 1 && table.right <= width, JSON.stringify([table, buttons]));
      await t.shot(`tab-csv-${engine}-${theme}-${width}`);
      await t.page.click('.code[data-table] [data-action="preview"]');
      assert.ok(await t.page.$eval('.code[data-table] pre', (e) => e.offsetHeight > 0 && e.textContent.startsWith('month,orders')));
      await t.page.click('.code[data-table] [data-action="copy"]');
      assert.equal((await t.posted('copy')).at(-1).text.trim(), CSV);
      await done(t);
    }
  });

  await test('tables: a large one scrolls both ways inside its box, and the names stay', async () => {
    for (const [name, text, sel] of [['csv', `\`\`\`csv\n${BIG}\n\`\`\``, '.table-scroll.data'], ['reply', MD, '.md-table .table-scroll']]) {
      const t = await show({ messages: say(`All of them:\n\n${text}\n\nThat is all.`) }, 'dark', 400, 640);
      const at = await box(t, sel);
      assert.ok(at.wide && at.tall && at.right <= 400 && at.height <= 341, JSON.stringify(at));
      await t.page.$eval(sel, (e) => e.scrollIntoView({ block: 'center' }));
      await t.page.hover(`${sel} td`);
      await t.page.mouse.wheel({ deltaY: 300 });
      await t.page.mouse.wheel({ deltaX: 200 });
      await sleep(400);
      const then = await box(t, sel);
      assert.ok(then.top > 100 && then.left > 100, JSON.stringify(then));
      assert.ok(Math.abs(then.nameTop) <= 1, `the names stay at the top (${then.nameTop})`);
      assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), true, 'the chat itself does not scroll sideways');
      await t.shot(`tab-large-${name}`);
      if (name === 'csv') {
        assert.equal(await t.text('.table-count'), 'First 1,000 of 1,204 rows');
        await bar(t, '.code[data-table]', 'expand');
        assert.ok((await box(t, sel)).height > at.height + 80);
      } else {
        const rows = await t.page.$$eval(`${sel} tr`, (els) => els.map((e) => e.offsetHeight));
        assert.ok(Math.max(...rows) < 30, `a short value stays on one line (${Math.max(...rows)})`);
      }
      await done(t);
    }
  });

  await test('tables: a table is a card that folds to one line, by mouse and by keyboard', async () => {
    for (const [theme, width, text] of [['dark', 400, `\`\`\`csv\n${CSV}\n\`\`\``], ['light', 300, MD]]) {
      const t = await show({ messages: say(`Here:\n\n${text}\n\nThat is all.`) }, theme, width);
      const block = '.table-card';
      const heights = () => t.page.$eval(block, (e) => [Math.round(e.getBoundingClientRect().height), e.querySelector('.table-scroll').offsetHeight]);
      const [open_] = await heights();
      await t.page.mouse.click(...(await t.page.$eval('.table-count', (e) => { const r = e.getBoundingClientRect(); return [r.left + 4, r.top + 5]; })));
      await sleep(250);
      assert.deepEqual(await heights(), [28, 0]);
      assert.equal(await t.page.$eval('.table-toggle', (e) => e.getAttribute('aria-expanded')), 'false');
      assert.match(await t.text('.table-names'), /^(month, orders|order, customer)/);
      assert.equal(await t.page.$('.sheet'), null);
      // Folded, it can still be copied and downloaded.
      await t.page.hover('.table-toggle');
      await sleep(200);
      assert.ok(await t.page.$eval('[data-action="download-table"]', (e) => e.offsetWidth > 0));
      await t.page.mouse.move(5, 500);
      await sleep(200);
      await t.shot(`tab-folded-${theme}-${width}`);
      await t.page.focus('.table-toggle');
      await t.page.keyboard.press('Enter');
      assert.deepEqual((await heights())[0], open_);
      await done(t);
    }
  });

  await test('tables: the search opens a folded table and brings the row into view, once per match', async () => {
    const t = await show({ messages: say(`\`\`\`csv\n${BIG}\n\`\`\`\n\nDone.`) }, 'dark', 400, 640);
    await t.page.click('.table-toggle');
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('f');
    await t.page.keyboard.up('Control');
    await t.page.keyboard.type('R-11199');
    await t.page.waitForFunction(() => /1/.test(document.querySelector('.find-count').textContent), { timeout: 5000 });
    await sleep(300);
    assert.match(await t.text('.find-count'), /1\D+1$/);
    assert.ok(await t.page.evaluate(() => {
      const td = [...document.querySelectorAll('.table-scroll td')].find((e) => e.textContent === 'R-11199').getBoundingClientRect();
      const box = document.querySelector('.table-scroll').getBoundingClientRect(), list = document.querySelector('.messages').getBoundingClientRect();
      return td.height > 0 && td.top >= box.top + 20 && td.bottom <= box.bottom && td.left >= box.left - 1 && td.top >= list.top && td.bottom <= list.bottom;
    }), 'the row is on screen');
    await t.shot('tab-find');
    await done(t);
  });

  await test('tables: Copy table gives cells to a spreadsheet, also the rows that are not drawn', async () => {
    await clipboard(true);
    const t = await show({ messages: say(`\`\`\`csv\n${BIG}\n\`\`\`\n\n| Name | Note |\n|---|---|\n| **Tea** | \`a\\|b\` & \`<b>\` |\n| 00123 | =1+1 |`) }, 'dark', 460, 760);
    await t.page.bringToFront();
    await bar(t, '.code[data-table]', 'copy-table');
    await t.page.waitForFunction(() => document.querySelector('.code[data-table] [data-action="copy-table"]').textContent === 'Copied', { timeout: 5000 });
    const text = await t.page.evaluate(() => window.navigator.clipboard.readText());
    assert.equal(text.split('\n').length, 1205);
    assert.deepEqual(text.split('\n')[1].split('\t'), ['R-10421', 'Customer 0', 'Lisbon', 'PT', 'card', 'damaged, on arrival', 'Kim', '10.00']);
    const cells = await pasted(t);
    assert.equal(cells.length, 1205);
    assert.deepEqual(cells[0], COLUMNS);
    await bar(t, '.md-table', 'copy-table');
    await sleep(200);
    assert.deepEqual((await pasted(t)).map((r) => r.map((c) => c.trim())), [['Name', 'Note'], ['Tea', 'a|b & <b>'], ['00123', '=1+1']]);
    // Without a clipboard of its own the chat has VS Code copy the text.
    await t.clearPosted();
    await t.page.evaluate(() => (window.navigator.clipboard.write = () => Promise.reject(new window.DOMException('no', 'NotAllowedError'))));
    await sleep(1300);
    await bar(t, '.md-table', 'copy-table');
    await sleep(200);
    assert.match((await t.posted('copy'))[0].text, /^Name\tNote\nTea\t/);
    await done(t);
  });

  await test('tables: Download asks for CSV or Excel, by mouse and by keyboard', async () => {
    const t = await show({ messages: say(`\`\`\`csv\n${CSV}\n\`\`\``) }, 'dark', 400, 560);
    await bar(t, '.code[data-table]', 'download-table');
    assert.deepEqual(await items(t), ['CSV file', 'Excel file']);
    await sleep(150);
    await t.shot('tab-download');
    await choose(t, 'Excel file');
    assert.deepEqual(await t.posted('saveTable'), [{ type: 'saveTable', format: 'xlsx', rows: MONTHS }]);
    assert.equal(await t.page.$('.diagram-menu'), null);
    await t.page.focus('.code[data-table] [data-action="download-table"]');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('.diagram-menu');
    await t.page.keyboard.press('Enter');
    assert.equal((await t.posted('saveTable')).at(-1).format, 'csv');
    await done(t);
  });

  await test('tables: an SVG is a picture that runs nothing, with Copy and Download', async () => {
    await clipboard(true);
    const t = await show({ messages: say(`For the handbook:\n\n\`\`\`svg\n${SVG}\n\`\`\``) });
    assert.ok(await t.page.$eval('.code[data-drawing] .preview-host', (e) => e.offsetHeight > 60 && !!e.shadowRoot.querySelector('svg rect') && !e.shadowRoot.querySelector('script, [onclick]')));
    await bar(t, '.code[data-drawing]', 'download');
    assert.deepEqual(await items(t), ['PNG picture', 'SVG file']);
    await sleep(150);
    await t.shot('tab-svg');
    await choose(t, 'SVG file');
    const { svg } = (await t.posted('saveDrawing'))[0];
    assert.ok(svg.startsWith('<svg') && svg.includes('Order') && !/script|onclick/.test(svg));
    await bar(t, '.code[data-drawing]', 'download');
    await choose(t, 'PNG picture');
    await t.page.waitForFunction(() => window.__posted.some((m) => m.type === 'savePicture'), { timeout: 10_000 });
    assert.equal((await t.page.evaluate(() => window.__posted.find((m) => m.type === 'savePicture').name)), 'picture');
    await t.page.bringToFront();
    await bar(t, '.code[data-drawing]', 'copy');
    assert.deepEqual(await items(t), ['Copy as picture', 'Copy code']);
    await choose(t, 'Copy as picture');
    await t.page.waitForFunction(() => document.querySelector('.code[data-drawing] [data-action="copy"]').textContent === 'Copied', { timeout: 10_000 });
    assert.deepEqual(await t.page.evaluate(async () => (await window.navigator.clipboard.read())[0].types), ['image/png']);
    assert.equal(await t.page.evaluate(() => window.pwned), undefined);
    await done(t);
  });

  await test('tables: with HTML previews off, CSV and SVG stay code', async () => {
    const t = await show({ htmlPreview: false, messages: say(`\`\`\`csv\n${CSV}\n\`\`\`\n\n\`\`\`svg\n${SVG}\n\`\`\``) });
    assert.equal(await t.page.$('.table-scroll.data, .preview-host, [data-action="download"], [data-action="download-table"]'), null);
    await done(t);
  });

  await test('tables: a chart copies as a picture and downloads its numbers', async () => {
    await clipboard(true);
    const spec = { type: 'bar', title: 'Refunds per month', labels: ['July', 'August'], series: [{ name: 'Refunds', values: [38, 41] }, { name: 'Orders', values: [1204, null] }] };
    const t = await show({ messages: say(`\`\`\`openhub-chart\n${JSON.stringify(spec)}\n\`\`\``) }, 'dark', 460, 560);
    await t.page.waitForSelector('.chart-btn');
    await t.page.bringToFront();
    const press = (label) => t.page.$$eval('.chart-btn', (els, l) => els.find((e) => e.textContent === l).click(), label);
    await t.page.click('.chart');
    const at = await t.page.evaluateHandle(() => [...document.querySelectorAll('.chart-btn')].find((b) => b.textContent === 'Copy'));
    await at.click();
    await t.page.waitForFunction(() => [...document.querySelectorAll('.chart-btn')].some((b) => b.textContent === 'Copied'), { timeout: 10_000 });
    assert.ok(await t.page.evaluate(async () => (await window.createImageBitmap(await (await window.navigator.clipboard.read())[0].getType('image/png'))).width > 400));
    await press('Download');
    await sleep(150);
    await t.shot('tab-chart-menu');
    await t.page.keyboard.press('Escape');
    // At full size the chart covers the page: its menu is over it.
    await press('Full size');
    await press('Download');
    assert.deepEqual(await items(t), ['PNG picture', 'SVG file', 'Excel file (the numbers)']);
    assert.ok(await t.page.$eval('.diagram-menu', (e) => { const r = e.getBoundingClientRect(); return document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)?.closest('.diagram-menu') === e; }), 'the menu can be clicked');
    await t.shot('tab-chart');
    await choose(t, 'Excel file (the numbers)');
    assert.deepEqual(await t.posted('saveTable'), [{ type: 'saveTable', format: 'xlsx', name: 'refunds-per-month', rows: [['', 'Refunds', 'Orders'], ['July', '38', '1204'], ['August', '41', '']] }]);
    await done(t);
  });

  await test('tables: attached and changed files open in the card, with Copy and Download', async () => {
    await clipboard(true);
    const files = [{ id: 'f1', kind: 'file', name: 'refunds.csv', path: '/w/refunds.csv', mime: 'text/plain' }, { id: 'f2', kind: 'file', name: 'flow.svg', path: '/w/flow.svg', mime: 'text/plain' }];
    const FILES = [{ path: 'reports/refunds.csv', status: 'A', added: 1205, removed: 0 }, { path: 'docs/flow.svg', status: 'M', added: 6, removed: 2 }, { path: 'old.csv', status: 'D', added: 0, removed: 9 }, { path: 'src/report.ts', status: 'M', added: 24, removed: 3 }];
    const t = await show({ messages: say('Done.'), attachments: files, changes: { turns: [{ turnId: 'u1', files: FILES, review: {}, at: now }], session: FILES.map((f) => ({ ...f, turns: ['u1'] })) } }, 'dark', 400, 700);
    let asked = 0;
    const answer = async (preview) => {
      await t.page.waitForFunction((n) => window.__posted.filter((m) => m.type === 'previewFile').length > n, { timeout: 5000 }, asked++);
      const ask = (await t.posted('previewFile')).at(-1);
      await t.host({ type: 'filePreview', key: ask.key, preview });
      await t.page.waitForSelector('.file-preview');
      return ask;
    };
    const rows = BIG.split('\n').slice(0, 1001).map((l) => l.replace('"damaged, on arrival"', 'damaged').split(','));
    const sheet = { name: 'refunds.csv', size: 41200, type: 'sheet', sheets: [{ name: 'refunds.csv', rows, total: 1205 }] };
    await t.page.click('[aria-label="Show refunds.csv"]');
    await answer(sheet);
    const at = await box(t, '.file-preview .table-scroll');
    const middles = await t.page.$$eval('.file-preview .file-head .icon-btn .icon', (els) => els.map((e) => e.getBoundingClientRect()).filter((r) => r.height).map((r) => r.top + r.height / 2));
    assert.ok(middles.length === 3 && Math.max(...middles) - Math.min(...middles) <= 1, `the icons stand on one line (${middles})`);
    const card = await t.page.$eval('.file-preview', (e) => [e.scrollHeight - e.clientHeight, e.scrollWidth - e.clientWidth]);
    assert.ok(at.wide && at.tall, JSON.stringify(at));
    assert.deepEqual(card.map((n) => n <= 1), [true, true], `only the table scrolls, not the card (${card})`);
    assert.equal(await t.text('.file-preview .file-note'), 'First 1,000 of 1,204 rows');
    await t.shot('tab-card');
    await t.page.click('.file-preview [aria-label="Download table refunds.csv"]');
    assert.deepEqual(await items(t), ['CSV file', 'Excel file']);
    await t.page.click('.diagram-menu [role="menuitem"]:last-child');
    assert.ok(await t.page.$('.file-preview'), 'the card stays open');
    const { file, format, rows: sent } = (await t.posted('saveTable'))[0];
    assert.deepEqual([format, file.id, file.sheet, sent], ['xlsx', 'f1', 0, undefined]);
    await t.page.keyboard.press('Escape');
    // The eye: for tables and pictures that are still there.
    await t.page.click('.change-toggle');
    assert.deepEqual(await t.page.$$eval('.change-preview', (els) => els.map((e) => e.getAttribute('aria-label'))), ['Show reports/refunds.csv', 'Show docs/flow.svg']);
    await t.shot('tab-changed');
    await t.page.click('.change-preview[aria-label="Show docs/flow.svg"]');
    const ask = await answer({ name: 'flow.svg', size: 1240, type: 'image', image: `data:image/svg+xml;base64,${Buffer.from(SVG).toString('base64')}` });
    assert.equal(ask.path, 'docs/flow.svg');
    await t.page.bringToFront();
    await t.page.click('.file-preview [aria-label="Copy flow.svg as a picture"]');
    await t.page.waitForSelector('.file-preview .two-icons.done', { timeout: 5000 });
    await t.shot('tab-card-svg');
    await t.page.click('.file-preview [aria-label="Download flow.svg"]');
    assert.equal((await t.posted('saveCopy'))[0].file.path, 'docs/flow.svg');
    assert.equal(await t.page.evaluate(() => window.pwned), undefined);
    await done(t);
  });
}
