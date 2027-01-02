// The new year's wish on the start screen: once with fireworks, by its title until January 8, 2027.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const clock = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const state = (over = {}) => ({ ...fixtures.base, livingStart: true, weather: { all: 'snow', engines: {}, random: false }, winterLook: true, windowFocused: true, messages: [], sessionId: undefined, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: true }, newFeatures: ['newYear2027'], ...over });
  const show = async (theme, width, height, over, day = '2027-01-02T20:10:00', before) => {
    const t = await open(theme, width, height, '', '2026-12-31T12:00:00');
    await clock(t, day);
    await before?.(t);
    await t.host({ type: 'state', state: state(over) });
    return t;
  };
  const h1 = (t) => t.page.$eval('h1', (e) => e.textContent);
  /** Whether anything is drawn from the title down, and how much above it. */
  const ink = (t) =>
    t.page.evaluate(() => {
      const c = document.querySelector('.fireworks');
      if (!c) return undefined;
      const px = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
      let n = 0;
      for (let i = 3; i < px.length; i += 4) if (px[i] > 40) n++;
      return { n, clear: c.getBoundingClientRect().bottom <= document.querySelector('.brand-mark').getBoundingClientRect().top };
    });

  for (const [theme, width, height] of [['dark', 420, 600], ['light', 420, 600], ['dark', 300, 560]])
    await test(`new year: fireworks, confetti and his wish on the first visit, ${theme} at ${width}`, async () => {
      const t = await show(theme, width, height);
      await t.page.waitForSelector('.fireworks', { timeout: 15_000 });
      assert.equal(await h1(t), 'Happy New Year!');
      assert.deepEqual(await t.posted('seenFeature'), [{ type: 'seenFeature', id: 'newYear2027' }]);
      await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'excited');
      await t.page.waitForFunction(() => /Happy 2027!/.test(document.querySelector('.says')?.textContent ?? ''), { timeout: 6000 });
      let most = 0;
      for (let i = 0; i < 8; i++) {
        const now = await ink(t);
        if (!now) break;
        assert.ok(now.clear, 'nothing bursts behind the title');
        most = Math.max(most, now.n);
        await sleep(150);
      }
      assert.ok(most > 150, `they are really drawn (${most})`);
      await t.shot(`new-year-${theme}-${width}`);
      assert.ok(await t.page.evaluate(() => document.querySelector('.fireworks')?.closest('[aria-hidden="true"]') !== null), 'hidden from screen readers');
      // They end by themselves, and he is calm again.
      await t.page.waitForFunction(() => !document.querySelector('.fireworks') && document.querySelector('canvas.oki').dataset.mood !== 'excited', { timeout: 15_000 });
      assert.equal(await h1(t), 'Happy New Year!');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  await test('new year: a message takes the fireworks away, and they wait while a panel covers the screen', async () => {
    const t = await show('dark', 420, 600, { windowFocused: false });
    await t.page.waitForSelector('.sky', { timeout: 15_000 });
    await sleep(1800);
    assert.equal(await t.page.$('.fireworks'), null, 'another window is in front');
    await t.host({ type: 'state', state: state() });
    await t.page.waitForSelector('.fireworks', { timeout: 5000 });
    await t.host({ type: 'state', state: { ...fixtures.conversation, livingStart: true, activity: 'busy', newFeatures: [] } });
    await t.page.waitForFunction(() => !document.querySelector('.fireworks'), { timeout: 1500 });
    assert.notEqual(await t.page.$eval('canvas.oki', (c) => c.dataset.mood), 'excited', 'he works');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('new year: only the title on the next visit and with reduced motion, and nothing from January 9 or without the scene', async () => {
    const still = (t) => t.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    for (const [what, over, day, title, before] of [
      ['seen before', { newFeatures: [] }, undefined, 'Happy New Year!'],
      ['reduced motion', {}, undefined, 'Happy New Year!', still],
      ['January 9', {}, '2027-01-09T09:00:00', 'Good morning'],
      ['December 31', {}, '2026-12-31T23:00:00', 'Hello, night owl'],
      ['switched off', { livingStart: false }, undefined, 'OpenHub'],
    ]) {
      const t = await show('dark', 420, 600, over, day, before);
      await sleep(2600);
      assert.equal(await h1(t), title, what);
      assert.equal(await t.page.$('.fireworks'), null, what);
      assert.deepEqual(await t.posted('seenFeature'), [], what);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });
}
