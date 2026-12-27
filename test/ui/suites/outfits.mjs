// Agent Smith's outfits (the setting, the page in the / menu, on him with everything he does) and the
// juice bar he waits at while a plan limit lasts. Screenshots: `of-` and `jb-`.
export default async function ({ test, open, sleep, assert, fixtures, slashMenu, browser, origin }) {
  const OUTFITS = ['wizard', 'chef', 'builder', 'pirate', 'astronaut', 'cowboy', 'royal', 'graduate'];
  const sid = 'ses_of';
  const buddy = (over = {}) => ({ enabled: true, style: 'buddy', moves: 'all', project: 'openhub', ...over });
  const user = () => ({ id: 'u', sessionId: sid, role: 'user', createdAt: Date.now() - 60_000, parts: [{ id: 'up', type: 'text', text: 'Move the refund rules into their own module.' }] });
  const reply = (over = {}) => ({ id: 'a', sessionId: sid, role: 'assistant', createdAt: Date.now() - 50_000, completedAt: Date.now(), parts: [{ id: 'ap', type: 'text', text: 'The rules are in `src/refunds/rules.ts`.' }], ...over });
  const him = (t, f, ...a) => t.page.waitForFunction(f, { timeout: 15_000 }, ...a);
  const data = (t) => t.page.$eval('canvas.oki', (c) => ({ ...c.dataset }));

  await test('outfits: each one is made and given back, in 3D and flat, with everything he does', async () => {
    for (const query of ['?size=48', '?size=48&renderer=2d', '?size=48&light']) {
      const page = await browser.newPage();
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('THREE.WebGLRenderer') && errors.push(m.text()));
      await page.goto(`${origin}/test/ui/acts.html${query}`);
      await page.waitForFunction(() => window.OkiAvatar?.acts);
      const out = await page.evaluate(async (names) => {
        window.__fresh();
        await window.__settle();
        const h = window.__h, run = (n) => { for (let i = 0; i < n; i++) window.__advance(50); };
        run(20);
        // What the moves themselves keep for a while is not the outfits'.
        for (const m of ['danceTwist', 'scrTerminal', 'climb']) {
          h.play(m);
          run(150);
        }
        h.setMood('working');
        run(10);
        h.setMood('idle');
        run(20);
        const before = h.stats?.().geometries ?? 0, calls = [];
        for (const n of names) {
          h.setOutfit(n);
          h.setMood('idle');
          run(4);
          calls.push(h.stats?.().calls ?? 0);
          for (const m of ['danceTwist', 'scrTerminal', 'climb']) {
            h.play(m);
            run(30);
          }
          h.setMood('working');
          h.setWork('build');
          run(10);
          h.setCarried(true);
          run(4);
          h.setCarried(false);
        }
        const worn = window.__c.dataset.outfit;
        h.setOutfit(undefined);
        h.setMood('idle');
        run(80);
        return { worn, off: window.__c.dataset.outfit, left: (h.stats?.().geometries ?? 0) - before, most: Math.max(...calls) };
      }, OUTFITS);
      assert.deepEqual([out.worn, out.off, errors], ['graduate', '', []], query);
      assert.ok(out.left <= 1 && out.most <= 45, `${query} ${JSON.stringify(out)}`);
      await page.close();
    }
  });

  await test('outfits: the page in the / menu, one everywhere or one for each project', async () => {
    const t = await open('dark', 440, 640);
    await t.host({ type: 'state', state: { ...fixtures.base, sessionId: sid, newFeatures: ['outfit'], messages: [user(), reply()], avatar: buddy() } });
    await slashMenu(t);
    await t.page.click('[data-row="personalize"]');
    await t.page.waitForSelector('[data-row="outfit"]');
    assert.match(await t.text('[data-row="outfit"]'), /Outfit\s*NEW[\s\S]*None/);
    await t.page.click('[data-row="outfit"]');
    await t.page.waitForSelector('[data-row="outfit-wizard"]');
    assert.deepEqual(await t.posted('seenFeature'), [{ type: 'seenFeature', id: 'outfit' }]);
    assert.equal(await t.page.$$eval('[data-row^="outfit-"][role="menuitemradio"]', (b) => b.length), 9);
    await t.page.click('[data-row="outfit-wizard"]');
    await t.page.click('[data-row="outfit-each"]');
    await t.page.click('[data-row="outfit-none"]');
    assert.deepEqual(await t.posted('setAvatar'), [{ type: 'setAvatar', outfit: 'wizard' }, { type: 'setAvatar', outfitEach: true }, { type: 'setAvatar', outfit: 'none' }]);
    await t.host({ type: 'patch', patch: { avatar: buddy({ outfit: 'wizard', outfitEach: true }) } });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.outfit === 'wizard');
    assert.equal(await t.page.$eval('[data-row="outfit-wizard"]', (b) => b.getAttribute('aria-checked')), 'true');
    assert.match(await t.text('[data-row="outfit-each"]'), /Now: openhub/);
    await sleep(900);
    await t.shot('of-01-menu');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('outfits: one he was given goes before the winter clothes', async () => {
    const t = await open('dark', 440, 640, '', { from: Date.UTC(2026, 11, 28, 15) });
    await t.host({ type: 'state', state: { ...fixtures.base, sessionId: sid, winterLook: true, messages: [user(), reply()], avatar: buddy() } });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.winter === 'true');
    await t.host({ type: 'patch', patch: { avatar: buddy({ outfit: 'cowboy' }) } });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.winter === 'false' && document.querySelector('canvas.oki')?.dataset.outfit === 'cowboy');
    await slashMenu(t);
    await t.page.click('[data-row="personalize"]');
    await t.page.waitForSelector('[data-row="outfit"]');
    assert.equal(await t.page.$('[data-row="winter"]'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  const card = (status, resetAt) => ({ backup: { target: undefined, cards: [{ id: 'b', engine: 'opencode', sessionId: sid, kind: 'limit', title: 'Claude plan limit reached', status, resetAt }] } });
  const limited = (ms, over = {}) => {
    const at = Date.now() + ms;
    return { ...fixtures.base, sessionId: sid, activity: 'idle', messages: [user(), reply({ error: `You've hit your session limit. Try again in ${Math.round(ms / 1000)} seconds` })], replyTools: { ...fixtures.base.replyTools, ...card('waiting', at) }, avatar: buddy(), ...over };
  };
  const places = (t) =>
    t.page.evaluate(() => {
      const box = (q) => document.querySelector(q)?.getBoundingClientRect();
      const c = box('canvas.oki'), r = box('.roamer'), i = box('.input-box');
      let words = 0, top = window.innerHeight;
      for (const el of document.querySelectorAll('.app > .notice-line, .app > .notice-rows')) {
        const walk = document.createTreeWalker(el, 4 /* text */);
        while (walk.nextNode()) {
          const range = document.createRange();
          range.selectNodeContents(walk.currentNode);
          const q = range.getBoundingClientRect();
          if (q.width) [words, top] = [Math.max(words, q.right), Math.min(top, q.top)];
        }
      }
      const z = (q) => Number(getComputedStyle(document.querySelector(q) ?? document.body).zIndex) || 0;
      return { seen: z('.roamer-layer') > z('.app > .notice-line'), left: c.left, right: c.right, foot: r.top + window.OkiAvatar.layout.footline * 60, box: i.top, words, top, view: window.innerWidth, scroll: document.documentElement.scrollWidth };
    });

  await test('juice bar: he waits beside the line, everyone holds still between two rounds, and there is a toast at the end', async () => {
    const t = await open('dark', 440, 520);
    await t.host({ type: 'state', state: limited(72 * 60_000) });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.move === 'bar');
    await sleep(3000);
    const at = await places(t);
    // On the message box, to the right of the words, inside the view.
    assert.ok(at.seen && Math.abs(at.foot - at.box) < 2 && at.left >= at.words && at.right <= at.view && at.scroll <= at.view, JSON.stringify(at));
    await t.shot('jb-01-bar');
    // After the round nothing is drawn.
    await him(t, () => document.querySelector('canvas.oki')?.dataset.loop === 'off');
    const frames = (await data(t)).frames;
    await sleep(3000);
    assert.equal((await data(t)).frames, frames, 'he draws while nobody moves');
    // The line is closed: he stays.
    await t.host({ type: 'patch', patch: { replyTools: { ...fixtures.base.replyTools } } });
    await sleep(1500);
    assert.equal((await data(t)).move, 'bar');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();

    const s = await open('dark', 440, 520);
    await s.host({ type: 'state', state: limited(9000) });
    await him(s, () => document.querySelector('canvas.oki')?.dataset.move === 'bar');
    await sleep(9500);
    assert.equal((await data(s)).move, 'bar');
    await s.shot('jb-02-back');
    await him(s, () => !document.querySelector('canvas.oki')?.dataset.move && document.querySelector('.roamer').dataset.reach === '1');
    await sleep(2500);
    assert.notEqual((await data(s)).move, 'bar');
    assert.deepEqual(s.consoleErrors, []);
    await s.page.close();
  });

  await test('juice bar: over as soon as something goes on, and a dance or a walk in the air is only a break', async () => {
    const t = await open('light', 440, 520);
    await t.host({ type: 'state', state: limited(40 * 60_000) });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.move === 'bar');
    await sleep(1500);
    await t.shot('jb-03-light');
    const hit = await (await t.page.$('.roamer-hit')).boundingBox();
    await t.page.mouse.click(hit.x + hit.width / 2, hit.y + hit.height / 2, { count: 2 });
    await him(t, () => /^(dance|juggle)/.test(document.querySelector('canvas.oki')?.dataset.move ?? ''));
    await him(t, () => document.querySelector('canvas.oki')?.dataset.move === 'bar');
    await t.host({ type: 'patch', patch: { activity: 'busy', messages: [user(), reply(), { ...user(), id: 'u2' }] } });
    await him(t, () => document.querySelector('canvas.oki')?.dataset.move !== 'bar');
    await sleep(1500);
    assert.notEqual((await data(t)).move, 'bar');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('juice bar: in a narrow chat it takes the room there is and covers no words', async () => {
    for (const status of ['waiting', 'offer']) {
      const t = await open('dark', 300, 520);
      const state = limited(40 * 60_000);
      await t.host({ type: 'state', state: { ...state, replyTools: { ...fixtures.base.replyTools, ...card(status, Date.now() + 40 * 60_000) } } });
      await him(t, () => document.querySelector('canvas.oki')?.dataset.move === 'bar');
      await sleep(2500);
      const at = await places(t);
      await t.shot(`jb-04-narrow-${status}`);
      assert.ok(at.left >= -1 && at.right <= at.view + 1 && ((at.seen && at.left >= at.words) || at.foot <= at.top + 2), `${status} ${JSON.stringify(at)}`);
      await t.page.close();
    }
  });

  await test('juice bar: none without a time, with his moves off, or as dots', async () => {
    for (const over of [{ messages: [user(), reply({ error: 'You have hit your weekly limit.' })], replyTools: fixtures.base.replyTools }, { avatar: buddy({ moves: 'off' }) }, { avatar: buddy({ style: 'dots' }) }]) {
      const t = await open('dark', 440, 520);
      await t.host({ type: 'state', state: limited(40 * 60_000, over) });
      await him(t, () => Number(document.querySelector('canvas.oki')?.dataset.frames) > 3);
      await sleep(2500);
      assert.notEqual((await data(t)).move, 'bar');
      await t.page.close();
    }
  });
}
