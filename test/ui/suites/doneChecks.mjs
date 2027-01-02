// "Check the work after a change": the offer, the running check, what came of it, and its switch.
// `UI_ONLY=work:` runs them. Screenshots: `dc-`.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'claude-code', modelId: 'claude-sonnet-5-5' };
  const OUT = '$ npm test\n FAIL  test/refund.test.ts > refunds > keeps the limit of 40 euros for every kind of refund\nAssertionError: expected 41 to be 40\n      Tests  2 failed | 212 passed (214)';
  const at = { engine: 'claude-code', sessionId: 'ses_dc' };
  const commands = [
    { command: 'npm test', kind: 'Test', on: true },
    { command: 'npm run lint', kind: 'Lint', on: true },
    { command: 'npm run typecheck', kind: 'Types', on: false },
    { command: 'npx biome check --a-very-long-option=src/billing/refunds/limits', kind: 'own', on: false },
  ];
  const aids = (view, over = {}) => ({ ...fixtures.base.aids, work: { view: view && { ...at, ...view }, commands, error: undefined }, ...over });
  const chat = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_dc',
    model,
    messages: [
      { id: 'u1', sessionId: 'ses_dc', role: 'user', createdAt: now - 60_000, parts: [{ id: 'u1p', type: 'text', text: 'Give refunds a limit of 40 euros' }] },
      { id: 'a1', sessionId: 'ses_dc', role: 'assistant', createdAt: now - 58_000, completedAt: now - 40_000, model, parts: [{ id: 'a1a', type: 'tool', tool: 'Edit', callId: 'c1', status: 'completed', title: 'src/refund.ts', input: { file_path: '/work/src/refund.ts' }, output: 'ok' }, { id: 'a1b', type: 'text', text: 'Refunds over 40 euros now need a second approval.' }] },
    ],
    ...over,
  });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('[data-check] *, .sheet *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === n).click(), name);
  const show = async (t, view) => {
    await t.host({ type: 'patch', patch: { aids: aids(view) } });
    await t.page.waitForSelector(`[data-check="${view.status}"]`);
  };

  for (const [theme, width] of [['dark', 400], ['light', 300]]) {
    await test(`work: the line under a reply, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 560);
      await t.host({ type: 'state', state: chat({ aids: aids({ status: 'offer', title: 'Run tests and lint after each change?' }) }) });
      await t.page.waitForSelector('[data-check="offer"]');
      const below = await t.page.evaluate(() => document.querySelector('[data-check]').getBoundingClientRect().top >= document.querySelector('[data-message-id="a1"], .messages-chunk').getBoundingClientRect().bottom - 1);
      assert.ok(below, 'under the reply');
      assert.deepEqual((await t.posted('offerShown')).map((m) => m.key), ['check-the-work'], 'the one offer of the day');
      assert.ok(await fits(t));
      const level = await t.page.evaluate(() => { const [a, b] = [...document.querySelectorAll('[data-check] button')].map((x) => x.getBoundingClientRect()); return Math.abs(a.top + a.height / 2 - b.top - b.height / 2) < 4; });
      assert.ok(level, '× stays beside Turn on');
      await t.shot(`dc-01-offer-${width}-${theme}`);
      await press(t, '[data-check]', 'Turn on');
      await press(t, '[data-check]', 'Dismiss');
      assert.deepEqual(await acts(t), [{ kind: 'workOn' }, { kind: 'workNo' }]);

      await show(t, { status: 'running', title: 'Running tests', startedAt: Date.now() - 12_000 });
      assert.match(await t.text('[data-check]'), /^Running tests · 1\ds\s*Stop$/);
      await t.page.waitForFunction(() => /· (1[3-9]|[2-9]\d)s/.test(document.querySelector('[data-check]').textContent), { timeout: 20_000 });
      assert.equal(await t.page.$eval('.composer textarea, .composer [contenteditable]', (e) => !!(e.disabled || e.readOnly)), false, 'the user can type on');
      await t.shot(`dc-02-running-${width}-${theme}`);
      await t.clearPosted();
      await press(t, '[data-check]', 'Stop');
      assert.deepEqual(await acts(t), [{ kind: 'workStop' }]);

      await show(t, { status: 'passed', title: 'Tests and lint passed', ms: 31_200, output: '$ npm test\n214 passed\n\n$ npm run lint\n(no output)' });
      assert.match(await t.text('[data-check]'), /^Tests and lint passed · 31s\s*Show$/);
      assert.equal(await t.page.$('.done-output'), null);
      await t.shot(`dc-03-passed-${width}-${theme}`);
      await press(t, '[data-check]', 'Show');
      assert.match(await t.text('.done-output'), /214 passed/);
      assert.ok(await fits(t));
      await t.shot(`dc-04-passed-open-${width}-${theme}`);

      await show(t, { status: 'odd', title: 'Stopped tests after 10 min', output: '$ npm test\nwatching…' });
      assert.match(await t.text('[data-check]'), /^Stopped tests after 10 min\s*Show$/);
      assert.equal(await t.page.$('.done-output'), null, 'another line begins folded');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`work: a failure that stays is one small card, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 560);
      await t.host({ type: 'state', state: chat({ aids: aids({ status: 'failed', title: '2 tests still fail', tries: 1, many: true, output: OUT }) }) });
      await t.page.waitForSelector('.notice-line[data-check="failed"]');
      assert.match(await t.text('[data-check]'), /2 tests still fail\s*Try again\s*The agent has had one try at fixing them\./);
      assert.ok(await fits(t));
      await t.shot(`dc-05-failed-${width}-${theme}`);
      await t.page.click('[data-check] .small-fold');
      assert.match(await t.text('.done-output'), /expected 41 to be 40/);
      assert.ok(await fits(t));
      await t.shot(`dc-06-failed-open-${width}-${theme}`);
      await press(t, '[data-check]', 'Try again');
      await press(t, '[data-check]', 'Dismiss');
      assert.deepEqual(await acts(t), [{ kind: 'workAgain' }, { kind: 'workClose' }]);
      await t.host({ type: 'patch', patch: { sessionId: 'other', messages: [] } });
      await t.page.waitForFunction(() => !document.querySelector('[data-check]'));
      await t.page.close();
    });

    await test(`work: its switch is the first of the agent helpers, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 760);
      await t.host({ type: 'state', state: chat({ newFeatures: ['checkWork'], aids: aids(undefined) }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('.helper-list');
      assert.equal(await t.page.$eval('.helper-list > li', (e) => e.dataset.helper), 'checkWork');
      assert.match(await t.text('[data-helper="checkWork"]'), /Check the work after a change\s*NEW\s*npm test, npm run lint ·\s*Choose/);
      assert.equal(await t.page.$eval('[data-helper="checkWork"] [role="switch"]', (e) => e.getAttribute('aria-checked')), 'false', 'off until it is turned on');
      await t.page.click('[data-helper="checkWork"] [role="switch"]');
      await t.host({ type: 'patch', patch: { aids: aids(undefined, { on: { ...fixtures.base.aids.on, checkWork: true } }) } });
      await t.page.waitForSelector('[data-helper="checkWork"] [aria-checked="true"]');
      await sleep(400); // the switch has moved
      await t.shot(`dc-07-switch-${width}-${theme}`);
      await press(t, '[data-helper="checkWork"]', 'Choose');
      await t.page.waitForSelector('.done-choose');
      assert.deepEqual(await t.page.$$eval('.done-command input', (b) => b.map((x) => x.checked)), [true, true, false, false]);
      await t.page.click('.done-command:nth-child(3) input');
      await press(t, '.done-choose', `Remove: ${commands[3].command}`);
      await t.page.type('.done-add input', 'npm run check');
      await t.page.keyboard.press('Enter');
      assert.deepEqual(await acts(t), [
        { kind: 'switch', name: 'checkWork', on: true },
        { kind: 'workPick', command: 'npm run typecheck', on: true },
        { kind: 'workRemove', command: commands[3].command },
        { kind: 'workAdd', command: 'npm run check' },
      ]);
      assert.ok(await fits(t));
      await t.shot(`dc-08-choose-${width}-${theme}`);
      // The two engines that edit nothing by themselves.
      await t.host({ type: 'patch', patch: { engine: 'direct' } });
      await t.page.waitForFunction(() => /For opencode, Claude Code, Codex and Grok ·/.test(document.querySelector('[data-helper="checkWork"] .helper-row').textContent));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('work: no offer when the day had one, and none while the agent works', async () => {
    const t = await open('dark', 400, 560);
    const day = await t.page.evaluate(() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; });
    const offer = { status: 'offer', title: 'Run tests after each change?' };
    await t.host({ type: 'state', state: chat({ notices: { offer: { key: 'dictation', day } }, aids: aids(offer) }) });
    await t.page.waitForSelector('.messages-chunk');
    assert.equal(await t.page.$('[data-check]'), null);
    await t.host({ type: 'state', state: chat({ activity: 'busy', aids: aids(offer) }) });
    await t.page.waitForFunction(() => !document.querySelector('[data-check]'));
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    await t.page.waitForSelector('[data-check="offer"]');
    await t.page.close();
  });
}
