// Personalize in the "/" menu, the weather for each engine, and the windy start screen with Agent
// Smith's scarf. The scenes of the day are in startScene.mjs. Screenshots are prefixed `wx-`.
import { narrow } from '../narrow.mjs';

export default async function ({ test, open, sleep, assert, fixtures, slashMenu, menuRow }) {
  const clock = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const weather = (over = {}) => ({ all: 'snow', engines: {}, random: false, ...over });
  const start = (over = {}) => ({ ...fixtures.base, mcp: [], livingStart: true, weather: weather(), winterLook: true, windowFocused: true, messages: [], sessionId: undefined, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: false }, ...over });
  const state = (t) => t.page.evaluate(() => document.querySelector('.start-back').__start.state);
  const rows = (t) => t.page.$$eval('.cmd-menu [data-row]', (els) => els.map((e) => e.dataset.row));
  const value = (t, row) => t.page.$eval(`.cmd-menu [data-row="${row}"]`, (e) => e.querySelector('.cmd-value-text')?.textContent ?? '');
  const last = async (t, type) => (await t.posted(type)).at(-1);
  async function show(over, { iso = '2027-04-01T14:00:00', theme = 'dark', width = 440, height = 700 } = {}) {
    const t = await open(theme, width, height);
    await clock(t, iso);
    await t.host({ type: 'state', state: start(over) });
    await t.page.waitForSelector('.sky', { timeout: 15_000 });
    // A date that jumped ahead finds him asleep: a key wakes him.
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.frames > 0, { timeout: 15_000 });
    await t.page.waitForFunction(() => {
      const awake = document.querySelector('canvas.oki').dataset.mood === 'idle';
      if (!awake) window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Shift', bubbles: true }));
      return awake;
    }, { timeout: 5000, polling: 200 });
    await t.page.keyboard.press('Shift');
    return t;
  }

  await test('weather: Companion is two rows, and Personalize holds the rest', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show({ newFeatures: ['weather'], engine: 'claude-code' }, { theme, iso: '2026-12-26T09:00:00' });
      await slashMenu(t);
      assert.deepEqual(await t.page.$$eval('.cmd-section', (els) => [...els.at(-1).querySelectorAll('[data-row]')].map((r) => r.dataset.row)), ['avatar', 'personalize']);
      assert.equal(await value(t, 'personalize'), 'Snow');
      assert.equal(await t.text('.cmd-menu [data-row="personalize"] .new-tag'), 'NEW');
      await t.page.$eval('.cmd-list', (el) => (el.scrollTop = el.scrollHeight));
      await t.shot(`wx-01-menu-${theme}`);
      await menuRow(t, 'personalize');
      assert.deepEqual(await last(t, 'seenFeature'), { type: 'seenFeature', id: 'weather' });
      assert.deepEqual(await rows(t), ['back', 'living-start', 'weather', 'your-name', 'avatar-moves', 'outfit', 'avatar-remarks', 'winter', 'avatar-style']);
      await t.shot(`wx-02-personalize-${theme}`);
      // Without him only the start screen is left; without the living start screen there is no weather to pick.
      await t.host({ type: 'patch', patch: { avatar: { enabled: false, style: 'buddy' }, livingStart: false } });
      await t.page.waitForFunction(() => document.querySelectorAll('.cmd-menu [data-row]').length === 4);
      assert.equal(await t.page.$eval('[data-row="weather"]', (e) => e.getAttribute('aria-disabled')), 'true');
      await menuRow(t, 'weather');
      assert.ok(await t.page.$('.cmd-menu [data-row="living-start"]'), 'a greyed row does nothing');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('weather: each engine can have its own, Random greys the picks out and keeps them', async () => {
    const t = await show({ engine: 'claude-code' });
    await menuRow(t, 'personalize');
    await menuRow(t, 'weather');
    const picks = ['snow', 'northern-lights', 'windy', 'rain', 'thunderstorm', 'clear'];
    const engines = fixtures.base.engines.map((e) => `weather-${e.engine}`);
    assert.deepEqual(await rows(t), ['back', 'weather-all', ...picks.map((p) => `pick-all-${p}`), ...engines, 'weather-random']);
    await t.shot('wx-03-weather');
    const checked = () => t.page.$$eval('.weather-picks [aria-checked="true"]', (els) => els.map((e) => e.dataset.row));
    assert.deepEqual(await checked(), ['pick-all-snow']);
    await menuRow(t, 'pick-all-rain');
    assert.deepEqual(await last(t, 'weather'), { type: 'weather', pick: 'rain' });
    // One row is unfolded at a time.
    await menuRow(t, 'weather-codex');
    assert.equal(await t.page.$('[data-row^="pick-all-"]'), null);
    assert.deepEqual(await checked(), ['pick-codex-same']);
    await menuRow(t, 'pick-codex-northern-lights');
    assert.deepEqual(await last(t, 'weather'), { type: 'weather', engine: 'codex', pick: 'northern-lights' });
    await t.host({ type: 'patch', patch: { weather: weather({ engines: { codex: 'northern-lights' } }) } });
    await t.page.waitForFunction(() => document.querySelector('[data-row="weather-codex"] .cmd-value-text').textContent === 'Northern lights');
    assert.deepEqual([await value(t, 'weather-all'), await value(t, 'weather-opencode')], ['Snow', 'Same']);
    assert.ok(await t.page.$('.sky.snow'), 'this engine keeps its snow');
    await t.shot('wx-04-codex');
    await menuRow(t, 'pick-codex-same');
    assert.deepEqual(await last(t, 'weather'), { type: 'weather', engine: 'codex' });
    await menuRow(t, 'weather-random');
    assert.deepEqual(await last(t, 'weather'), { type: 'weather', random: true });
    await t.host({ type: 'patch', patch: { weather: weather({ engines: { codex: 'northern-lights' }, random: true }) } });
    await t.page.waitForFunction(() => document.querySelector('[data-row="weather-codex"]').getAttribute('aria-disabled') === 'true');
    assert.equal(await t.page.$('.weather-picks'), null);
    assert.equal(await value(t, 'weather-codex'), 'Northern lights', 'kept for later');
    const before = (await t.posted('weather')).length;
    await menuRow(t, 'weather-codex');
    assert.deepEqual([await t.page.$('.weather-picks'), (await t.posted('weather')).length], [null, before]);
    // Another engine, another sky, at once.
    await t.host({ type: 'patch', patch: { weather: weather({ engines: { codex: 'northern-lights' } }) } });
    await t.page.keyboard.press('Escape');
    await t.host({ type: 'patch', patch: { engine: 'codex' } });
    await t.page.waitForSelector('.sky .aurora canvas');
    assert.equal(await t.text('h1'), 'Good afternoon', 'by day too, and the greeting keeps to the clock');
    await sleep(900);
    await t.shot('wx-05-codex-lights');
    await t.host({ type: 'patch', patch: { engine: 'claude-code' } });
    await t.page.waitForFunction(() => document.querySelector('.sky.snow') && !document.querySelector('.aurora'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('weather: the keyboard walks both pages, goes back one at a time, and typing looks through the whole menu', async () => {
    const t = await show();
    await slashMenu(t);
    const cursor = () => t.page.$eval('.cmd-menu .cursor', (el) => el.dataset.row);
    const press = async (...keys) => { for (const k of keys) await t.page.keyboard.press(k); await sleep(80); };
    await press('ArrowUp', 'Enter');
    assert.equal(await cursor(), 'back');
    await press('ArrowDown', 'ArrowDown', 'Enter');
    assert.ok(await t.page.$('[data-row="weather-all"]'));
    await press('ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'Enter');
    assert.deepEqual(await last(t, 'weather'), { type: 'weather', pick: 'windy' });
    await press('ArrowLeft');
    assert.ok(await t.page.$('[data-row="living-start"]'), 'back to Personalize');
    await press('ArrowLeft');
    assert.ok(await t.page.$('[data-row="personalize"]'), 'and to the menu');
    await press('ArrowUp', 'Enter');
    await t.page.keyboard.type('remarks');
    await sleep(80);
    assert.deepEqual((await rows(t)).filter((r) => !r.startsWith('/')), ['personalize', 'avatar-remarks']);
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('.cmd-menu'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('weather: the sun follows the clock, in a clear sky only', async () => {
    const t = await open('dark', 440, 700);
    const sun = () => t.page.evaluate(() => { const s = document.querySelector('.sun'); return s && { x: parseFloat(s.style.left), y: parseFloat(s.style.top), evening: s.classList.contains('eve') }; });
    await clock(t, '2027-04-01T06:10:00');
    await t.host({ type: 'state', state: start({ weather: weather({ all: 'clear' }) }) });
    await t.page.waitForSelector('.sun', { timeout: 15_000 });
    const seen = [await sun()];
    for (const at of ['09:00', '12:00', '15:00', '18:05']) {
      await clock(t, `2027-04-01T${at}:00`);
      await t.host({ type: 'patch', patch: { canRetry: false, loading: false } });
      await sleep(250);
      seen.push(await sun());
    }
    // From the left to the right, up to the top at noon and down again.
    for (let i = 1; i < 5; i++) assert.ok(seen[i].x > seen[i - 1].x + 5, JSON.stringify(seen));
    assert.ok(Math.abs(seen[2].x - 50) < 0.5 && seen[2].y < 60, JSON.stringify(seen[2]));
    assert.ok(seen[0].y > seen[1].y + 100 && seen[1].y > seen[2].y && seen[3].y > seen[2].y && seen[4].y > seen[3].y + 100, JSON.stringify(seen));
    assert.deepEqual(seen.map((s) => s.evening), [false, false, false, true, true]);
    await t.shot('wx-06-sunset');
    await clock(t, '2027-04-01T22:30:00');
    await t.host({ type: 'patch', patch: { canRetry: false } });
    await t.page.waitForFunction(() => !document.querySelector('.sun') && document.querySelector('.moon-slot canvas') && document.querySelector('.star'));
    await clock(t, '2027-04-01T12:00:00');
    for (const all of ['snow', 'northern-lights', 'windy', 'rain', 'thunderstorm']) {
      await t.host({ type: 'patch', patch: { weather: weather({ all }) } });
      await sleep(350);
      assert.equal(await sun(), null, `${all} covers the sun`);
      assert.equal(await t.page.$('.sky .glow'), null, all);
    }
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('weather: windy: leaves, lines of air and clouds go with the wind, and nothing jumps', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show({ weather: weather({ all: 'windy' }) }, { theme });
      await t.page.waitForSelector('.sky.wind .weather');
      assert.equal(await t.page.$('.drift'), null, 'nothing lies on the message box');
      // Twenty seconds of it, a sixtieth at a time.
      const far = await t.page.evaluate(() => {
        const s = document.querySelector('.start-back').__start;
        const box = document.querySelector('.sky').getBoundingClientRect();
        let was = s.state.windy, most = 0, lines = 0, loops = 0;
        for (let i = 0; i < 1200; i++) {
          s.step(1 / 60);
          const now = s.state.windy;
          now.leaves.forEach((l, j) => {
            // One that has left the view comes in again on the other side: only what can be seen counts.
            const from = was.leaves[j], seen = (o) => o.x > -8 && o.x < box.width + 8 && o.y > -8 && o.y < box.height + 8;
            if (seen(from) || seen(l)) most = Math.max(most, Math.hypot(l.x - from.x, l.y - from.y));
          });
          now.lines.forEach((l) => {
            for (let k = 2; k < l.way.length; k += 2) lines = Math.max(lines, Math.hypot(l.way[k] - l.way[k - 2], l.way[k + 1] - l.way[k - 1]));
            // How far round it has gone: a full turn is a loop.
            let turn = 0, a0;
            for (let k = 2; k < l.way.length; k += 2) { const a = Math.atan2(l.way[k + 1] - l.way[k - 1], l.way[k] - l.way[k - 2]); if (a0 !== undefined) turn += Math.atan2(Math.sin(a - a0), Math.cos(a - a0)); a0 = a; }
            if (Math.abs(turn) > 5.5) loops++;
          });
          was = now;
        }
        return { most, lines, loops };
      });
      assert.ok(far.most < 14, `the fastest leaf moves ${far.most.toFixed(1)} px in a frame`);
      assert.ok(far.lines < 9, `a line of air has no gap: ${far.lines.toFixed(1)} px`);
      assert.ok(far.loops > 0, 'some of them loop round');
      // The picture in a gust: it is the gallery's. The next one can be minutes away, so the wind's clock runs ahead to it.
      await t.page.evaluate(() => {
        const now = performance.now.bind(performance);
        window.__ahead = 0;
        performance.now = () => now() + window.__ahead;
      });
      await t.page.waitForFunction(() => Math.abs(document.querySelector('.start-back').__start.state.windy.wind) > 0.62 || void (window.__ahead += 250), { timeout: 30_000 });
      await sleep(900);
      await t.shot(`wx-07-windy-${theme}`);
      if (theme === 'dark') await narrow(t, 440, 'wx-07-windy-440');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('weather: his scarf blows with it, hangs when everything rests, and comes off with the scene', async () => {
    const t = await show({ weather: weather({ all: 'windy' }) });
    const oki = (key) => t.page.$eval('canvas.oki', (c, k) => c.dataset[k] ?? '', key);
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.wind === 'blows' && document.querySelector('canvas.oki').dataset.reach === '1.6');
    assert.equal(await oki('hold'), '', 'his hands are free');
    assert.notEqual(await oki('winter'), 'true', 'in April it is the scarf alone');
    await t.host({ type: 'patch', patch: { windowFocused: false } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.wind === 'still');
    const drawn = (await state(t)).drawn;
    await sleep(500);
    assert.equal((await state(t)).drawn, drawn, 'the sky rests too');
    await t.host({ type: 'patch', patch: { windowFocused: true } });
    await t.page.mouse.move(210, 300);
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.wind === 'blows');
    await t.host({ type: 'patch', patch: { weather: weather({ all: 'clear' }) } });
    await t.page.waitForFunction(() => { const c = document.querySelector('canvas.oki').dataset; return c.wind === '' && c.reach === '1'; }, { timeout: 8000 });
    // And with a message.
    await t.host({ type: 'patch', patch: { weather: weather({ all: 'windy' }) } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.wind === 'blows');
    await t.host({ type: 'state', state: { ...fixtures.conversation, livingStart: true, weather: weather({ all: 'windy' }), winterLook: true, windowFocused: true, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all' } } });
    await t.page.waitForFunction(() => { const c = document.querySelector('canvas.oki').dataset; return !document.querySelector('.sky, .weather') && c.wind === '' && c.reach === '1'; }, { timeout: 8000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('weather: windy and clear nights have the moon and shooting stars, covered ones do not', async () => {
    const t = await show({ weather: weather({ all: 'windy' }) }, { iso: '2026-12-26T23:00:00' });
    const night = () => t.page.evaluate(() => { document.querySelector('.start-back').__start.star(true); return { moon: !!document.querySelector('.moon-slot canvas'), star: !!document.querySelector('.meteor'), stars: !!document.querySelector('.star') }; });
    assert.deepEqual(await night(), { moon: true, star: true, stars: true });
    await sleep(1200);
    await t.shot('wx-08-windy-night');
    for (const [all, has] of [['clear', { moon: true, star: true, stars: true }], ['northern-lights', { moon: false, star: true, stars: true }], ['snow', { moon: false, star: false, stars: false }], ['rain', { moon: false, star: false, stars: false }]]) {
      await t.host({ type: 'patch', patch: { weather: weather({ all }) } });
      await sleep(400);
      assert.deepEqual(await night(), has, all);
    }
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('weather: with reduced motion a windy screen is the greeting alone, and he stands still', async () => {
    const t = await open('dark', 440, 700);
    await t.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await clock(t, '2027-04-01T09:00:00');
    await t.host({ type: 'state', state: start({ weather: weather({ all: 'windy' }) }) });
    await sleep(1200);
    assert.equal(await t.text('h1'), 'Good morning');
    assert.deepEqual(await t.page.evaluate(() => [document.querySelectorAll('.sky, .weather').length, document.querySelector('canvas.oki')?.dataset.wind ?? '']), [0, '']);
    await t.page.close();
  });

  await test('weather: without the winter outfit he plays in the snow, but throws no ball he has not got', async () => {
    const t = await show({ winterLook: false });
    await t.page.waitForFunction(() => document.querySelector('.start-back').__start.state.ground === 'snow');
    const act = (move) => t.page.evaluate((m) => document.querySelector('.start-back').__start.act(m), move);
    assert.deepEqual([await act('tossLeft'), await act('tossRight')], [false, false]);
    await t.page.waitForFunction(() => document.querySelector('.start-back').__start.act('snowAngel') === true, { timeout: 30_000, polling: 300 });
    await t.page.close();
  });
}
