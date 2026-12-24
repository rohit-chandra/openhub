// How far to go, what is sent before the first message, second opinions and the backup model.
// Every test's name starts with "reply tools", so `UI_ONLY="reply tools"` runs them. Screenshots: `rt-`.

export default async function ({ test, open, sleep, slashMenu, nextMessage, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' };
  const tools = (over) => ({ ...fixtures.base.replyTools, ...over });
  const chat = (over = {}) => ({
    ...fixtures.base,
    sessionId: 'ses_rt',
    model,
    messages: [
      { id: 'u1', sessionId: 'ses_rt', role: 'user', createdAt: now - 120_000, parts: [{ id: 'u1p', type: 'text', text: 'Add retry to the upload client' }] },
      { id: 'a1', sessionId: 'ses_rt', role: 'assistant', createdAt: now - 110_000, completedAt: now - 20_000, model, parts: [{ id: 'a1p', type: 'text', text: 'Retries are in, with a test for each failure type.' }] },
    ],
    changes: { turns: [{ turnId: 'u1', files: [{ path: 'src/upload.ts', status: 'M', added: 20, removed: 3 }], review: {}, at: now }], session: [] },
    ...over,
  });
  const acts = async (t, kind) => (await t.posted('replyTools')).map((m) => m.action).filter((a) => a.kind === kind);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth);
  const inside = (t, sel) =>
    t.page.$eval(sel, (el) => {
      const r = el.getBoundingClientRect();
      return r.left >= 0 && r.top >= 0 && r.right <= document.documentElement.clientWidth + 0.5 && r.bottom <= document.documentElement.clientHeight + 0.5 && [...el.querySelectorAll('button, label, p')].every((c) => c.getBoundingClientRect().right <= r.right + 0.5);
    });
  const click = (t, sel) => t.page.click(sel);
  const type = async (t, text) => (await t.page.focus('.input-box textarea'), await t.page.keyboard.type(text));

  for (const [theme, width, height] of [['dark', 400, 700], ['light', 270, 420]]) {
    await test(`reply tools: the info buttons say what each choice does and when to use it, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, height);
      await t.host({ type: 'state', state: chat() });
      await nextMessage(t, 'run');
      assert.equal(await t.page.$('.run-info'), null);
      assert.deepEqual(await t.page.$$eval('[data-info]', (b) => b.map((x) => x.getAttribute('aria-label'))), ['What "Depth" does', 'What "Aim for" does', 'What "Tests" does', 'What "Keep for the messages after it" does']);
      await t.clearPosted();
      for (const [id, labels, words] of [
        ['depth', ['Quick pass', 'Normal', 'Polished'], /about to commit/],
        ['time', ['No limit', '10 min', '1 hour'], /not cut off/],
        ['tests', ['Agent decides', 'What changed', 'None'], /only the tests for the code it edited/i],
        ['keep', ['Off', 'On'], /until you untick it/],
      ]) {
        await t.page.$eval(`[data-info="${id}"]`, (b) => b.click());
        await t.page.waitForSelector(`#run-info-${id}`);
        assert.equal((await t.page.$$('.run-info')).length, 1, 'one explanation at a time');
        assert.match(await t.text('.run-info'), words);
        // The names are the ones on the buttons.
        assert.deepEqual(await t.page.$$eval('.run-info strong', (e) => e.map((x) => x.textContent)), labels);
        if (id !== 'keep') assert.deepEqual(await t.page.$eval(`#run-info-${id}`, (e) => [...e.parentElement.querySelectorAll('.run-seg button')].map((b) => b.textContent)), labels);
        assert.ok(await t.page.$eval('.run-info', (e) => { const r = e.getBoundingClientRect(); const l = document.querySelector('.next-menu .cmd-list').getBoundingClientRect(); return r.right <= l.right + 0.5 && r.top < l.bottom && r.bottom > l.top; }), `${id} can be seen`);
        assert.ok(await fits(t));
        await t.shot(`rt-01b-info-${id}-${theme}-${width}`);
      }
      assert.equal(await t.page.$eval('.run-keep input', (i) => i.checked), false, 'its info button does not tick the box');
      assert.deepEqual(await acts(t, 'run'), [], 'reading changes no setting');
      await t.page.$eval('[data-info="keep"]', (b) => b.click());
      await t.page.waitForFunction(() => !document.querySelector('.run-info'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  for (const [theme, width] of [['dark', 460], ['light', 300]]) {
    await test(`reply tools: how far to go, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 700);
      await t.host({ type: 'state', state: chat() });
      await type(t, 'Add retry');
      await nextMessage(t, 'run');
      assert.match(await t.text('.run-added'), /^Nothing is added/);
      await click(t, '[data-run="polished"]');
      await click(t, '[data-run="1h"]');
      assert.equal(await t.text('.run-added'), 'Added to your message: This is final work: review it once yourself before you finish. Aim for about 1 hour.');
      assert.ok(await inside(t, '.next-menu'), 'the sheet is on screen');
      assert.ok(await fits(t));
      await t.shot(`rt-01-run-${theme}-${width}`);
      // Esc goes back to the list, then closes it, and the box has the keyboard again.
      await t.page.keyboard.press('Escape');
      assert.equal(await t.text('.next-menu [data-row="run"] .cmd-value-text'), 'Polished, 1 hour');
      await t.page.keyboard.press('Escape');
      assert.equal(await t.page.$('.next-menu'), null);
      assert.equal(await t.page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
      await t.clearPosted();
      await t.page.keyboard.press('Enter');
      assert.deepEqual((await t.posted('send')).map((m) => m.text), ['Add retry\n\nThis is final work: review it once yourself before you finish. Aim for about 1 hour.']);
      // Back to Normal for the next one.
      assert.deepEqual((await acts(t, 'run')).at(-1).run, { depth: 'normal', time: 'none', tests: 'agent', keep: false });
      await t.clearPosted();
      await type(t, 'Next');
      await t.page.keyboard.press('Enter');
      assert.deepEqual((await t.posted('send')).map((m) => m.text), ['Next']);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('reply tools: the options stay when kept, go with a steered and a queued message, and leave commands alone', async () => {
    const t = await open('dark', 640, 700);
    const run = { depth: 'quick', time: 'none', tests: 'none', keep: true };
    await t.host({ type: 'state', state: chat({ activity: 'busy', replyTools: tools({ run }) }) });
    const line = '\n\nA quick first pass is enough. Do not run tests.';
    await type(t, 'Queued');
    await t.page.keyboard.press('Enter');
    assert.equal((await t.posted('send'))[0].text, `Queued${line}`);
    await type(t, 'Steered');
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('Enter');
    await t.page.keyboard.up('Control');
    assert.equal((await t.posted('steer'))[0].text, `Steered${line}`);
    await t.clearPosted();
    await type(t, '!npm test');
    await t.page.keyboard.press('Enter');
    assert.equal((await t.posted('send'))[0].text, '!npm test');
    assert.equal(await t.text('.options-btn .pill-text'), 'Quick pass, no tests');
    assert.deepEqual(await acts(t, 'run'), []);
    // The button closes it too.
    await nextMessage(t, 'run');
    await click(t, '.options-btn');
    assert.equal(await t.page.$('.next-menu'), null);
    await t.page.close();
  });

  await test('reply tools: at 300 px with Stop and Send, options that are set stay in view and the row fits', async () => {
    const t = await open('dark', 300, 700);
    await t.host({ type: 'state', state: chat({ activity: 'busy', replyTools: tools({ run: { depth: 'quick', time: 'none', tests: 'agent', keep: false } }) }) });
    await type(t, 'more');
    await t.page.waitForSelector('.send.stop.beside');
    assert.ok(await t.page.$('.options-btn.set'));
    assert.equal(await t.page.$eval('.input-row', (el) => el.scrollWidth <= el.clientWidth), true);
    await t.page.close();
  });

  const prompt = {
    engine: 'opencode',
    measurable: ['linear'],
    first: { tokens: 225_000, at: now, off: { mcp: [], skills: false } },
    parts: [
      { id: 'mcp:jira', kind: 'mcp', name: 'jira', detail: '84 tools', tokens: 118_000, off: false, timing: 'next' },
      { id: 'mcp:github', kind: 'mcp', name: 'github', detail: '61 tools', tokens: 74_000, off: false, timing: 'next' },
      { id: 'mcp:linear', kind: 'mcp', name: 'linear', detail: 'size not known yet', off: false, timing: 'next' },
      { id: 'file:/work/app/AGENTS.md', kind: 'file', name: 'AGENTS.md', detail: 'this project', tokens: 22_000, path: '/work/app/AGENTS.md' },
      { id: 'skills', kind: 'skills', name: '14 skills', detail: 'names and descriptions', tokens: 2_000, off: false, timing: 'next' },
      { id: 'engine', kind: 'engine', name: 'opencode itself', detail: 'size not known yet' },
    ],
  };
  for (const [theme, width] of [['dark', 460], ['light', 300]]) {
    await test(`reply tools: what is slowing my replies, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 860);
      await t.host({ type: 'state', state: { ...fixtures.base, replyTools: tools({ prompt }), panel: { name: 'promptSize', nonce: 1 } } });
      await t.page.waitForSelector('.prompt-size');
      assert.equal(await t.text('.ps-number'), 'about 216k');
      assert.match(await t.text('.ps-total'), /plus 2 parts whose size is not known/);
      // Only what can really be turned off has a switch.
      assert.deepEqual(await t.page.$$eval('.ps-line', (els) => els.filter((e) => e.querySelector('[role=switch]')).map((e) => e.dataset.part)), ['mcp:jira', 'mcp:github', 'mcp:linear', 'skills']);
      assert.equal(await t.page.$eval('.ps-apply', (b) => b.disabled), true);
      await click(t, '[data-part="mcp:jira"] .switch');
      assert.equal(await t.text('.ps-number'), 'about 98k');
      await sleep(300);
      assert.ok(await fits(t));
      await t.shot(`rt-02-prompt-${theme}-${width}`);
      await click(t, '.ps-apply');
      assert.deepEqual(await acts(t, 'promptApply'), [{ kind: 'promptApply', mcpOff: ['jira'], skillsOff: false }]);
      await click(t, '.ps-measure .btn');
      assert.equal((await acts(t, 'promptMeasure')).length, 1);
      await click(t, '[data-part^="file:"] button');
      assert.equal((await t.posted('openFile'))[0].path, '/work/app/AGENTS.md');
      await t.page.keyboard.press('Escape');
      assert.equal(await t.page.$('.prompt-size'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('reply tools: a large first request offers the sheet, in its own chat only', async () => {
    const t = await open('dark', 400, 700);
    const promptOffer = { engine: 'opencode', sessionId: 'ses_rt', tokens: 361_000 };
    await t.host({ type: 'state', state: chat({ replyTools: tools({ promptOffer }) }) });
    await t.page.waitForSelector('[data-card="prompt-offer"]');
    assert.match(await t.text('[data-card="prompt-offer"]'), /about 361k tokens/);
    await t.shot('rt-03-offer');
    await click(t, '[data-card="prompt-offer"] .btn');
    assert.equal((await acts(t, 'promptOpen')).length, 1);
    await t.host({ type: 'patch', patch: { replyTools: tools({ promptOffer: { ...promptOffer, sessionId: 'other' } }) } });
    await sleep(50);
    assert.equal(await t.page.$('[data-card="prompt-offer"]'), null);
    await t.page.close();
  });

  const opinion = (over) => ({ id: 'o1', engine: 'opencode', sessionId: 'ses_rt', turnId: 'u1', status: 'ready', tokens: 12_100, ...over });
  const withOpinion = (o) => ({ type: 'patch', patch: { replyTools: tools({ opinions: [opinion(o)] }) } });
  for (const [theme, width] of [['dark', 460], ['light', 300]]) {
    await test(`reply tools: second opinion, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 760);
      await t.host({ type: 'state', state: chat() });
      // The size is asked for before anything can be started.
      await sleep(80);
      assert.deepEqual(await acts(t, 'opinionEstimate'), [{ kind: 'opinionEstimate', turnId: 'u1' }]);
      assert.equal(await t.page.$('[data-opinion]'), null);
      await t.host(withOpinion({}));
      await t.page.waitForSelector('.opinion-row');
      assert.equal(await t.text('.opinion-row'), 'Second opinionabout 12k tokens');
      await t.shot(`rt-04-opinion-ready-${theme}-${width}`);
      await click(t, '.opinion-row .btn');
      assert.deepEqual(await acts(t, 'opinionStart'), [{ kind: 'opinionStart', turnId: 'u1' }]);
      await t.host(withOpinion({ status: 'running' }));
      await t.page.waitForSelector('.opinion .spinner');
      // The model's words are text, never markup.
      await t.host(withOpinion({ status: 'done', findings: [{ title: 'No <b>upper</b> limit', file: 'src/retry.ts', line: 12 }] }));
      await t.page.waitForSelector('.opinion-list');
      assert.match(await t.text('.opinion-list'), /<b>upper<\/b>/);
      assert.equal(await t.page.$('.opinion-list b'), null);
      await t.host(withOpinion({ status: 'running' }));
      await t.page.waitForSelector('.opinion .spinner');
      const findings = [{ title: 'A cancelled upload still retries', why: 'The signal is never checked.', file: 'src/upload.ts', line: 48 }, { title: 'The wait has no upper limit', why: 'After many tries it would wait for hours.', file: 'src/retry.ts', line: 12 }];
      await t.host(withOpinion({ status: 'done', findings, model: 'Claude Sonnet 5.5', used: 12_800, cost: 0.05 }));
      await t.page.waitForFunction(() => /2 things to look at/.test(document.querySelector('.opinion .tool-head').textContent));
      await t.page.$$eval('.opinion-list input', (els) => els[1].click());
      await sleep(550);
      assert.ok(await fits(t));
      await t.shot(`rt-05-opinion-${theme}-${width}`);
      await click(t, '.opinion .btn.primary');
      assert.deepEqual(await acts(t, 'opinionFix'), [{ kind: 'opinionFix', id: 'o1', picked: [0] }]);
      await t.host(withOpinion({ status: 'done', findings: [] }));
      await sleep(50);
      assert.match(await t.text('.opinion'), /Nothing to fix found/);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  const target = { engine: 'codex', model: { providerId: 'codex', modelId: 'gpt-6' }, name: 'GPT-6' };
  const at = new Date();
  at.setHours(23, 59, 0, 0);
  const card = (over) => ({ id: 'b1', engine: 'opencode', sessionId: 'ses_rt', kind: 'limit', title: 'Claude plan limit reached', status: 'offer', resetAt: at.getTime(), target, billing: 'subscription', ...over });
  const withCard = (o) => tools({ backup: { target, cards: [card(o)] } });
  for (const [theme, width] of [['dark', 460], ['light', 300]]) {
    await test(`reply tools: backup model, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 700);
      await t.host({ type: 'state', state: chat({ canRetry: true, changes: { turns: [], session: [] }, replyTools: withCard({}) }) });
      await t.page.waitForSelector('[data-backup="offer"]');
      const text = await t.text('[data-backup]');
      assert.match(text, /Claude plan limit reached/);
      assert.match(text, /Use GPT-6/);
      assert.match(text, /Resets .*GPT-6: included in your ChatGPT plan\./);
      assert.ok(await fits(t));
      await sleep(300);
      await t.shot(`rt-06-backup-${theme}-${width}`);
      await click(t, '[data-backup] .btn.primary');
      assert.equal((await acts(t, 'backupContinue')).length, 1);
      await t.host({ type: 'patch', patch: { replyTools: withCard({ billing: 'billed', resetAt: undefined }) } });
      await sleep(50);
      assert.match(await t.text('[data-backup]'), /billed per token/);
      assert.equal((await t.page.$$('[data-backup] :is(.btn, .small-link)')).length, 1, 'no waiting for a reset nobody knows');
      await t.host({ type: 'patch', patch: { replyTools: withCard({ status: 'moved', title: 'Continuing with GPT-6 on Codex', from: { engine: 'claude-code', sessionId: 'x', name: 'Claude' } }) } });
      await sleep(50);
      assert.match(await t.text('[data-backup]'), /Back to Claude/);
      await click(t, '[data-backup] .small-close');
      assert.equal((await acts(t, 'backupDismiss')).length, 1);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('reply tools: the / menu has the sheet and the backup model', async () => {
    const t = await open('dark', 400, 760);
    await t.host({ type: 'state', state: chat({ replyTools: tools({ backup: { target, cards: [] } }) }) });
    await slashMenu(t);
    assert.match(await t.text('[data-row="backup"]'), /GPT-6/);
    await click(t, '[data-row="prompt-size"]');
    assert.equal((await acts(t, 'promptOpen')).length, 1);
    await t.page.close();
  });
}
