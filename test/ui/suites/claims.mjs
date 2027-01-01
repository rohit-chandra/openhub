// "Check what the agent claims": the line over the message box, what the arrow opens, the run in
// its place, and the switch. `UI_ONLY=claims:` runs them. Screenshots: `cl-`.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'claude-code', modelId: 'claude-sonnet-5-5' };
  const at = { engine: 'claude-code', sessionId: 'ses_cl' };
  const claim = (over = {}) => ({ ...at, replyId: 'a1', kind: 'Test', why: 'none', words: 'all 214 tests pass', more: [], command: 'npm test', detail: 'Steps in this reply\n  Edit  src/refund.ts\n\nLast test run\n  npm test, 2 replies ago\n  212 passed, 2 failed', ...over });
  const aids = (c, view, over = {}) => ({ ...fixtures.base.aids, claim: c, work: { ...fixtures.base.aids.work, view: view && { ...at, asked: true, ...view } }, ...over });
  const chat = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_cl',
    model,
    messages: [
      { id: 'u1', sessionId: 'ses_cl', role: 'user', createdAt: now - 60_000, parts: [{ id: 'u1p', type: 'text', text: 'Give refunds a limit of 40 euros' }] },
      { id: 'a1', sessionId: 'ses_cl', role: 'assistant', createdAt: now - 58_000, completedAt: now - 40_000, model, parts: [{ id: 'a1a', type: 'tool', tool: 'Edit', callId: 'c1', status: 'completed', title: 'src/refund.ts', input: { file_path: '/work/src/refund.ts' }, output: 'ok' }, { id: 'a1b', type: 'text', text: 'Refunds over 40 euros are now refused. I ran the test suite and **all 214 tests pass**.' }] },
    ],
    ...over,
  });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.notice-line *, .sheet *')].every((e) => e.closest('pre') || e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === n).click(), name);

  for (const [theme, width] of [['dark', 400], ['light', 400], ['dark', 300], ['light', 300]]) {
    await test(`claims: one line, its steps behind the arrow, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 560);
      await t.host({ type: 'state', state: chat({ aids: aids(claim()) }) });
      await t.page.waitForSelector('.notice-line[data-claim="none"]');
      assert.match(await t.text('[data-claim]'), /^No test ran in this reply\s*Run tests\s*It says “all 214 tests pass”\.$/);
      const look = await t.page.evaluate(() => {
        const b = document.querySelector('[data-claim] .btn');
        return { main: b.classList.contains('primary'), title: b.title, over: document.querySelector('[data-claim]').getBoundingClientRect().bottom <= document.querySelector('.composer').getBoundingClientRect().top + 1, height: document.querySelector('.notice-main').getBoundingClientRect().height };
      });
      assert.deepEqual([look.main, look.title, look.over], [true, 'Runs npm test on this computer', true]);
      assert.ok(look.height < 60, `small: ${look.height}`);
      assert.ok(await fits(t));
      await t.shot(`cl-01-none-${width}-${theme}`);
      await t.page.click('[data-claim] .small-fold');
      assert.match(await t.text('[data-claim] .done-output'), /Edit {2}src\/refund\.ts[\s\S]*npm test, 2 replies ago\s+212 passed, 2 failed/);
      assert.ok(await fits(t));
      await t.shot(`cl-02-open-${width}-${theme}`);
      await press(t, '[data-claim]', 'Run tests');
      await press(t, '[data-claim]', 'Dismiss');
      assert.deepEqual(await acts(t), [{ kind: 'claimRun' }, { kind: 'claimClose' }]);

      // The run and its result stand in the same place.
      await t.clearPosted();
      await t.host({ type: 'patch', patch: { aids: aids(undefined, { status: 'running', title: 'Running tests', startedAt: Date.now() - 12_000 }) } });
      await t.page.waitForSelector('.notice-line[data-check="running"] .spinner');
      assert.match(await t.text('[data-check]'), /^Running tests\s*1\ds\s*Stop$/);
      await t.shot(`cl-03-running-${width}-${theme}`);
      await press(t, '[data-check]', 'Stop');
      await t.host({ type: 'patch', patch: { aids: aids(undefined, { status: 'passed', title: 'Tests passed', ms: 31_200, output: '$ npm test\n214 passed' }) } });
      await t.page.waitForSelector('.notice-line[data-check="passed"]');
      assert.match(await t.text('[data-check]'), /^Tests passed\s*31s$/);
      await t.shot(`cl-04-passed-${width}-${theme}`);
      await press(t, '[data-check]', 'Dismiss');
      await t.host({ type: 'patch', patch: { aids: aids(undefined, { status: 'failed', title: '2 tests fail', tries: 0, many: true, output: '$ npm test\n2 failed' }) } });
      await t.page.waitForSelector('.notice-line[data-check="failed"]');
      assert.match(await t.text('[data-check]'), /^2 tests fail\s*Send to agent\s*Not sent to the agent yet\.$/);
      assert.ok(await fits(t));
      await t.shot(`cl-05-failed-${width}-${theme}`);
      assert.deepEqual(await acts(t), [{ kind: 'workStop' }, { kind: 'workClose' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`claims: its switch stands under weakened checks, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 760);
      await t.host({ type: 'state', state: chat({ newFeatures: ['claims'], aids: aids(undefined) }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('.helper-list');
      const order = await t.page.$$eval('.helper-list > li', (l) => l.map((e) => e.dataset.helper));
      assert.equal(order[order.indexOf('weakened') + 1], 'claims');
      assert.match(await t.text('[data-helper="claims"]'), /^Check what the agent claims\s*NEW\s*It says tests pass, and none ran$/);
      assert.equal(await t.page.$eval('[data-helper="claims"] [role="switch"]', (e) => e.getAttribute('aria-checked')), 'true', 'on by default');
      assert.ok(await fits(t));
      await t.page.$eval('[data-helper="claims"]', (e) => e.scrollIntoView({ block: 'center' }));
      await sleep(300);
      await t.shot(`cl-06-switch-${width}-${theme}`);
      await t.page.click('[data-helper="claims"] [role="switch"]');
      assert.deepEqual(await acts(t), [{ kind: 'switch', name: 'claims', on: false }]);
      await t.page.close();
    });
  }

  await test('claims: other words, another chat, and not while the agent works', async () => {
    const t = await open('dark', 300, 560);
    await t.host({ type: 'state', state: chat({ aids: aids(claim({ why: 'stale', kind: 'Types', words: 'the type check passes', command: undefined })) }) });
    await t.page.waitForSelector('[data-claim="stale"]');
    assert.match(await t.text('[data-claim]'), /^Code changed after the last type check\s*Run type check/);
    assert.equal(await t.page.$eval('[data-claim] .btn', (b) => b.title), 'Asks the agent to run it');
    assert.ok(await fits(t));
    await t.shot('cl-07-stale-300-dark');
    await t.host({ type: 'patch', patch: { activity: 'busy' } });
    await t.page.waitForFunction(() => !document.querySelector('[data-claim]'));
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    await t.page.waitForSelector('[data-claim]');
    await t.host({ type: 'patch', patch: { sessionId: 'other', messages: [] } });
    await t.page.waitForFunction(() => !document.querySelector('[data-claim]'));
    await t.page.close();
  });
}
