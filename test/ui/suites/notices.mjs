// One notice at a time over the message box: order, "+3", what hides them, and offers once a day.
// Screenshots are prefixed `no-`.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const at = { engine: 'claude-code', sessionId: 'ses_no' };
  const today = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}-${String(new Date().getDate()).padStart(2, '0')}`;
  const weak = { ...at, turnId: 'u1', checks: [{ kind: 'off', file: 'test/refund.test.ts', line: 5, code: "it.skip('refunds part of an order', () => {" }] };
  const state = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_no',
    sessions: [{ id: 'ses_no', engine: 'claude-code', title: 'Refund test', createdAt: now - 6e5, updatedAt: now }],
    messages: [
      { id: 'u1', sessionId: 'ses_no', role: 'user', createdAt: now - 90_000, parts: [{ id: 'u1p', type: 'text', text: 'No, use pnpm. Now fix the refund test' }] },
      { id: 'a1', sessionId: 'ses_no', role: 'assistant', createdAt: now - 80_000, completedAt: now - 70_000, parts: [{ id: 'a1p', type: 'text', text: 'Done. The refund test passes.' }] },
    ],
    auth: { engine: 'claude-code', mode: 'subscription', signedIn: true, billing: 'subscription', label: 'Claude account', expiresAt: now + 2 * 86_400_000 },
    aids: { ...fixtures.base.aids, weak, lessons: { ...fixtures.base.aids.lessons, offer: { ...at, text: 'use pnpm, never npm' } } },
    workflow: { ...fixtures.base.workflow, budgetCard: { text: "86% of this month's $50 budget used ($43.10). At this pace you pass it around 24 Dec.", over: false } },
    ...over,
  });
  const lines = (t) => t.page.$$eval('.notice-line', (els) => els.map((e) => e.querySelector('.small-title').textContent));

  for (const [theme, width] of [['dark', 440], ['light', 440], ['dark', 280]])
    await test(`notices: four at once are one line, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 620);
      await t.host({ type: 'state', state: state() });
      await t.page.waitForSelector('.notice-line');
      await sleep(300);
      assert.deepEqual(await lines(t), ['A test was switched off']);
      assert.equal(await t.text('.notice-plus'), '+3');
      assert.ok((await t.page.$eval('.notice-line', (e) => e.offsetHeight)) <= (width < 340 ? 55 : 31));
      await t.shot(`no-one-${theme}-${width}`);
      await t.page.click('.notice-plus');
      await sleep(80);
      const rows = await t.page.$$eval('.notice-row', (els) => els.map((e) => [e.querySelector('.notice-row-text').textContent, e.querySelector('.small-link')?.textContent, e.offsetHeight]));
      assert.equal(rows.length, 3);
      assert.ok(rows.every((r) => r[2] <= 24));
      assert.deepEqual(rows.map((r) => r[1]).sort(), ['Change budget', 'Save', 'Sign in again']);
      assert.match(rows.at(-1)[0], /^Remember: use pnpm/, 'an offer comes last');
      await t.shot(`no-all-${theme}-${width}`);
      await t.page.click('.notice-plus');
      assert.equal(await t.page.$('.notice-rows'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  for (const [width, spot] of [[440, 'left'], [440, 'middle'], [300, 'middle'], [760, 'middle']])
    await test(`notices: Agent Smith in the ${spot} stays there, behind the line, and never covers it, at ${width}`, async () => {
      const t = await open('dark', width, 620);
      await t.host({ type: 'state', state: state({ aids: fixtures.base.aids, workflow: fixtures.base.workflow, auth: undefined }) });
      await t.page.waitForSelector('.roamer');
      await sleep(400);
      const smith = () => t.page.$eval('.roamer', (e) => (({ x, y, width: w, height }) => ({ x, y, w, height }))(e.getBoundingClientRect()));
      const goal = spot === 'left' ? 50 : width / 2;
      const carry = async () => {
        const at = await smith();
        await t.page.mouse.move(at.x + at.w / 2, at.y + at.height / 2);
        await t.page.mouse.down();
        await t.page.mouse.move(goal, 300, { steps: 6 });
        await t.page.mouse.up();
        await sleep(1500);
      };
      /** The words and buttons of the line, its rows and what it opened, that something lies over. */
      const under = () =>
        t.page.evaluate(() =>
          [...document.querySelectorAll('.notice-line :is(.small-title, button, .small-note, .small-code), .notice-row :is(.notice-row-text, button)')].filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width && [0.1, 0.3, 0.5, 0.7, 0.9].some((f) => {
              const top = document.elementFromPoint(b.left + b.width * f, b.top + b.height / 2);
              return top && !e.contains(top) && !top.contains(e);
            });
          }).map((e) => e.textContent || e.title),
        );
      const stays = async (why) => assert.ok(Math.abs((await smith()).x - own) < 6, `he stays where he is ${why}: ${(await smith()).x} and ${own}`);
      await carry();
      const own = (await smith()).x;
      assert.ok(Math.abs(own + 28 - goal) < 40, `he stands where he was put (${own})`);
      await t.host({ type: 'state', state: state() });
      await t.page.waitForSelector('.notice-line');
      await sleep(1500);
      assert.deepEqual(await under(), []);
      await stays('with a line');
      // He looks over it, and his feet are behind it.
      const [top, bottom] = await t.page.$eval('.notice-line', (e) => [e.getBoundingClientRect().top, e.getBoundingClientRect().bottom]);
      const him = await smith();
      assert.ok(him.y + 20 < top && him.y + him.height < bottom, JSON.stringify({ him, top, bottom }));
      await t.page.click('.notice-plus');
      await t.page.click('.notice-line .small-fold');
      await sleep(1500);
      assert.deepEqual(await under(), [], 'opened');
      await t.shot(`no-smith-${spot}-${width}`);
      // The line is gone: back to his own spot.
      await t.host({ type: 'state', state: state({ aids: fixtures.base.aids, workflow: fixtures.base.workflow, auth: undefined }) });
      await sleep(1500);
      assert.ok(Math.abs((await smith()).x - own) < 40, `${(await smith()).x} and ${own}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  await test('notices: they wait while an approval is open, and the next one comes when one is answered', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: state() });
    await t.page.waitForSelector('.notice-line');
    await t.host({ type: 'patch', patch: { permissions: [{ id: 'p1', sessionId: 'ses_no', kind: 'bash', title: 'Run a command', detail: 'pnpm test' }] } });
    assert.deepEqual(await lines(t), []);
    // What stops the user's own message still shows.
    await t.host({ type: 'patch', patch: { secrets: { ...fixtures.base.secrets, unchecked: [{ id: 'q', engine: 'claude-code', what: './x.sh' }] } } });
    assert.deepEqual(await lines(t), ['Can’t check for secrets']);
    await t.host({ type: 'patch', patch: { permissions: [], secrets: fixtures.base.secrets } });
    assert.deepEqual(await lines(t), ['A test was switched off']);
    await t.host({ type: 'patch', patch: { aids: { ...state().aids, weak: undefined } } });
    assert.equal((await lines(t)).length, 1);
    assert.equal(await t.text('.notice-plus'), '+2');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('notices: one offer a day, and none while an agent works', async () => {
    const t = await open('dark', 440, 620);
    const only = { auth: undefined, workflow: fixtures.base.workflow, aids: { ...state().aids, weak: undefined } };
    await t.clearPosted();
    await t.host({ type: 'state', state: state({ ...only, activity: 'busy' }) });
    await sleep(100);
    assert.deepEqual(await lines(t), []);
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    await t.page.waitForSelector('.notice-line');
    const key = (await t.posted('offerShown'))[0]?.key;
    assert.equal(key, 'remember-this-for-later-chats-');
    // The host has noted it: it stays today; another offer does not come.
    await t.host({ type: 'patch', patch: { notices: { offer: { key, day: today } } } });
    assert.equal((await lines(t)).length, 1);
    await t.host({ type: 'patch', patch: { notices: { offer: { key: 'dictation', day: today } } } });
    assert.deepEqual(await lines(t), []);
    await t.host({ type: 'patch', patch: { notices: { offer: { key: 'dictation', day: '2026-01-01' } } } });
    assert.equal((await lines(t)).length, 1);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
