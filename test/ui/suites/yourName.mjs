// What the start screen calls the user: asked once, and the name in the greeting.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const clock = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const offers = { dictation: { ...fixtures.base.dictation, welcome: true }, agentSetup: { ...fixtures.base.agentSetup, offer: true }, notices: {} };
  const state = (over = {}) => ({ ...fixtures.base, ...offers, livingStart: true, weather: { all: 'snow', engines: {}, random: false }, winterLook: true, windowFocused: true, messages: [], sessionId: undefined, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: false }, newFeatures: [], yourName: { ask: true, name: 'Rohit' }, ...over });
  const show = async (theme, width, height, over, day = '2027-01-02T20:10:00') => {
    const t = await open(theme, width, height, '', '2026-12-31T12:00:00');
    await clock(t, day);
    await t.host({ type: 'state', state: state(over) });
    await t.page.waitForSelector('h1');
    return t;
  };
  const posted = async (t) => (await t.posted('yourName')).map((m) => Object.fromEntries(Object.entries(m).filter(([k]) => k !== 'type')));

  for (const [theme, width] of [['dark', 420], ['light', 420], ['dark', 300], ['light', 240], ['hc', 420]])
    await test(`your name: the question and the greeting, ${theme} at ${width}`, async () => {
      const t = await show(theme, width, 620);
      await t.page.waitForSelector('.call-you');
      assert.equal(await t.text('h1'), 'Happy New Year, Rohit!');
      assert.equal(await t.page.$eval('.call-you input', (e) => e.value), 'Rohit', 'what it would use is filled in');
      assert.equal(await t.page.$('.dict-offer, .as-offer'), null, 'one thing at a time');
      assert.equal(await t.page.evaluate(() => document.activeElement?.id === 'call-you'), false, 'the keyboard stays with the message box');
      const fits = await t.page.evaluate(() => {
        const wide = document.querySelector('.welcome').getBoundingClientRect();
        return [...document.querySelectorAll('.call-you, .call-you *, .brand-mark h1')].every((e) => { const r = e.getBoundingClientRect(); return r.left >= wide.left - 0.5 && r.right <= wide.right + 0.5; });
      });
      assert.ok(fits, 'nothing is cut off at the side');
      const gap = await t.page.evaluate(() => {
        const words = document.createRange();
        words.selectNodeContents(document.querySelector('h1'));
        return words.getBoundingClientRect().left - document.querySelector('.brand-mark svg').getBoundingClientRect().right;
      });
      assert.ok(gap < 14, `the logo stays beside the words, also over two lines (${gap})`);
      await sleep(900);
      await t.shot(`your-name-${theme}-${width}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  await test('your name: Save, Enter, Escape, × and an emptied box', async () => {
    const t = await show('dark', 420, 620);
    await t.page.waitForSelector('#call-you');
    await t.page.click('.call-you .btn.primary');
    await t.page.click('#call-you', { count: 3 });
    await t.page.keyboard.type('Captain');
    await t.page.keyboard.press('Enter');
    await t.page.click('#call-you', { count: 3 });
    await t.page.keyboard.press('Backspace');
    await t.page.keyboard.press('Enter');
    await t.page.keyboard.press('Escape');
    await t.page.click('.call-you .small-close');
    assert.deepEqual(await posted(t), [{ name: 'Rohit' }, { name: 'Captain' }, { name: '' }, { skip: true }, { skip: true }]);
    assert.deepEqual(await t.posted('send'), [], 'nothing went to the model');
    // Answered: the question goes, the title follows, and one of the offers may come.
    await t.host({ type: 'state', state: state({ yourName: { ask: false, name: 'Captain' } }) });
    await t.page.waitForFunction(() => !document.querySelector('.call-you') && !!document.querySelector('.dict-offer, .as-offer'));
    assert.equal(await t.text('h1'), 'Happy New Year, Captain!');
    // No name known, nothing typed: Save is the same as closing it.
    await t.host({ type: 'state', state: state({ yourName: { ask: true } }) });
    await t.page.waitForSelector('#call-you');
    assert.equal(await t.text('h1'), 'Happy New Year!');
    await t.page.click('.call-you .btn.primary');
    assert.deepEqual((await posted(t)).at(-1), { skip: true });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('your name: in the everyday greeting, never as markup, and not asked where it has no use', async () => {
    for (const [what, over, day, title, asks] of [
      ['morning', {}, '2027-01-09T09:00:00', 'Good morning, Rohit', true],
      ['late', { yourName: { ask: false, name: 'Rohit' } }, '2027-01-09T23:30:00', 'Hello, Rohit', false],
      ['markup', { yourName: { ask: false, name: '<img src=x onerror=1>' } }, '2027-01-09T15:00:00', 'Good afternoon, <img src=x onerror=1>', false],
      ['a long one', { yourName: { ask: false, name: 'W'.repeat(30) } }, '2027-01-02T15:00:00', `Happy New Year, ${'W'.repeat(30)}!`, false],
      ['switched off', { livingStart: false }, '2027-01-02T15:00:00', 'OpenHub', false],
      ['not trusted', { trusted: false, yourName: { ask: true } }, '2027-01-02T15:00:00', 'Happy New Year!', false],
    ]) {
      const t = await show('dark', 300, 560, over, day);
      assert.equal(await t.text('h1'), title, what);
      assert.equal(!!(await t.page.$('.call-you')), asks, what);
      assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth && document.querySelector('h1').getBoundingClientRect().right <= window.innerWidth), `${what}: fits`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('your name: the row under Personalize', async () => {
    const t = await show('dark', 420, 700, { yourName: { ask: false, name: 'Rohit' } });
    await t.page.click('.slash-btn');
    await t.page.waitForSelector('.cmd-menu [data-row="personalize"]');
    await t.page.$eval('.cmd-menu [data-row="personalize"]', (e) => e.click());
    await t.page.waitForSelector('.cmd-menu [data-row="your-name"]');
    assert.match(await t.text('.cmd-menu [data-row="your-name"]'), /Your name.*Rohit/s);
    await t.shot('your-name-menu');
    await t.page.$eval('.cmd-menu [data-row="your-name"]', (e) => e.click());
    assert.deepEqual(await posted(t), [{ edit: true }]);
    await t.page.close();
  });
}
