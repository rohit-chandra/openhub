// The start screen keeps quiet: one line about secrets, waiting sessions as rows of the list, and
// nothing cut off however short the view is. Screenshots: q-*.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const home = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: undefined,
    messages: [],
    guard: { ...fixtures.base.guard, notices: { 'claude-code': { engine: 'claude-code', removed: [{ name: 'GITHUB_TOKEN', kind: 'token' }], kept: [] } } },
    // The waiting ones are the oldest here: they still come first.
    sessions: [...(over.attention ?? []).map((a) => ({ id: a.sessionId, engine: 'claude-code', title: a.title, createdAt: now - 9e6, updatedAt: now - 9e6 + a.since / 1e9 })), { id: 'new', engine: 'claude-code', title: 'Newest session', createdAt: now, updatedAt: now }],
    ...over,
  });
  const waits = (id, title, event, text, ago) => ({ engine: 'claude-code', sessionId: id, title, kind: 'needs', event, text, since: now - ago });

  for (const [theme, width, height] of [['dark', 400, 760], ['dark', 400, 360], ['light', 260, 480]])
    await test(`quiet start: everything can be scrolled to at ${width} x ${height}, ${theme}`, async () => {
      const t = await open(theme, width, height);
      await t.host({ type: 'state', state: home({ attention: [waits('w1', 'Multiplication question', 'question', 'Asked a question', 60_000), waits('w2', 'Fix the login', 'approval', 'Wants to run npm test', 30_000)] }) });
      await t.page.waitForSelector('.welcome');
      await sleep(300);
      // The top of the start screen is not above the scroll area, where nobody could get to it.
      const top = await t.page.evaluate(() => {
        let box = document.querySelector('.welcome');
        while (box && !(box.scrollHeight > box.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
        if (box) box.scrollTop = 0;
        const from = box ? box.getBoundingClientRect().top : 0;
        return Math.min(...[...document.querySelectorAll('.welcome > *')].filter((e) => e.offsetHeight).map((e) => e.getBoundingClientRect().top - from));
      });
      assert.ok(top >= -1, `the first thing starts ${top} px from the top`);
      // The waiting sessions are said once: as rows, first in the list, with what they wait for.
      assert.equal(await t.page.$('.att-line-row'), null);
      assert.deepEqual((await t.page.$$eval('.recent .recent-row', (els) => els.slice(0, 2).map((e) => e.querySelector('.recent-time.needs')?.textContent))).sort(), ['Approval', 'Question']);
      assert.ok((await t.page.$eval('.env-line', (e) => e.offsetHeight)) <= 30);
      assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
      await t.shot(`q-start-${width}x${height}-${theme}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  await test('quiet start: more than three waiting sessions are one more line, and a row opens its session', async () => {
    const t = await open('dark', 400, 760);
    await t.host({ type: 'state', state: home({ attention: Array.from({ length: 5 }, (_, i) => waits(`w${i}`, `Session ${i}`, 'question', 'Asked a question', 60_000 - i * 1000)) }) });
    await t.page.waitForSelector('.recent-time.needs');
    assert.equal((await t.page.$$('.recent-time.needs')).length, 3);
    assert.match(await t.page.$eval('.welcome', (e) => e.textContent), /2 more need you/);
    await t.clearPosted();
    await t.page.evaluate(() => document.querySelector('.recent-time.needs').closest('button').click());
    assert.equal((await t.posted('switchSession'))[0].sessionId, await t.page.$eval('.recent-row', (e) => /\d/.exec(e.textContent)[0]).then((n) => `w${n}`));
    await t.page.close();
  });
}
