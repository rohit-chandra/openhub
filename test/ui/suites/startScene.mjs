// The living start screen: its scenes, what a click and a landing do, that nothing of it is left or
// runs once a message is sent, and that it never gets in the way of work. Screenshots: `start-`.
import { narrow } from '../narrow.mjs';

/** Days with these scenes, from src/shared/startScene.ts (its unit test holds the rules). */
const DAY = { snow: '2027-01-13', rain: '2026-12-29', storm: '2026-12-27', aurora: '2026-12-26', clear: '2026-12-30', wind: '2027-01-23' };

/** The page starts here, before every day above: he sleeps after the jump, on whatever day the tests run. */
const BEFORE = '2026-12-01T12:00:00';

/** Random: the scene of the day. What the user picks is in weather.mjs. */
const BY_DAY = { all: 'snow', engines: {}, random: true };

export default async function ({ test, open, sleep, assert, fixtures, menuRow }) {
  const day = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const start = (over = {}) => ({ ...fixtures.base, livingStart: true, weather: BY_DAY, winterLook: true, windowFocused: true, messages: [], sessionId: undefined, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: true }, ...over });
  const chat = () => ({ ...fixtures.conversation, livingStart: true, weather: BY_DAY, winterLook: true, windowFocused: true, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: true } });
  /** The page's own hooks (`__start` in webview/src/start/index.ts). */
  const scene = (t) => t.page.evaluate(() => document.querySelector('.start-back').__start.state);
  const call = (t, name, arg) => t.page.evaluate(([n, a]) => document.querySelector('.start-back').__start[n](a), [name, arg]);
  const h1 = (t) => t.page.$eval('h1', (e) => e.textContent);
  async function show(name, { theme = 'dark', width = 760, height = 620, hour = 14, over, before } = {}) {
    const t = await open(theme, width, height, '', BEFORE);
    await before?.(t);
    await day(t, `${DAY[name]}T${String(hour).padStart(2, '0')}:10:00`);
    await t.host({ type: 'state', state: start(over) });
    await t.page.waitForSelector('.sky', { timeout: 15_000 });
    // The date jumped ahead, so he sleeps: the first touch wakes him.
    if (over?.avatar?.enabled !== false) {
      await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'sleepy');
      await t.page.keyboard.press('Shift');
      await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.mood === 'idle', { timeout: 3000 });
    }
    return t;
  }
  const mid = (t, sel) => t.page.$eval(sel, (el) => ((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(el.getBoundingClientRect()));

  await test('start: every scene draws, greets, and stays under the words and out of the way of screen readers', async () => {
    for (const [name, hour, words, has] of [['clear', 9, 'Good morning', '.sun'], ['clear', 23, 'Hello, night owl', '.moon-slot canvas'], ['aurora', 21, 'Northern lights tonight', '.aurora canvas'], ['snow', 14, 'Snow day!', '.weather'], ['rain', 14, 'Rainy day', '.cloud'], ['wind', 14, 'Windy day', '.cloud.blown'], ['storm', 22, 'Stormy night', '.cloud.lit']]) {
      const t = await show(name, { hour });
      assert.equal(await h1(t), words);
      await t.page.waitForSelector(has);
      await sleep(1300);
      if (name === 'storm') {
        await call(t, 'strike');
        await sleep(70);
      }
      if (name === 'snow') {
        await call(t, 'fall', 9);
        await sleep(1200);
      }
      await t.shot(`start-01-${name}-${hour}`);
      if (name === 'snow' || name === 'aurora') await narrow(t, 560, `start-01-${name}-${hour}-440`);
      const facts = await t.page.evaluate(() => ({
        hidden: [...document.querySelectorAll('.start-back, .start-front, .moon-slot')].every((e) => e.getAttribute('aria-hidden') === 'true'),
        clicks: getComputedStyle(document.querySelector('.start-back')).pointerEvents,
        overflow: document.documentElement.scrollWidth <= window.innerWidth,
        row: !!document.elementFromPoint(...((r) => [r.x + 20, r.y + r.height / 2])(document.querySelector('.recent-row').getBoundingClientRect()))?.closest('.recent-row'),
      }));
      assert.deepEqual(facts, { hidden: true, clicks: 'none', overflow: true, row: true }, `${name} ${hour}`);
      if (name === 'aurora') assert.equal(await t.page.$('.moon-slot canvas'), null, 'northern lights have the sky to themselves');
      assert.deepEqual(t.consoleErrors, [], name);
      await t.page.close();
    }
  });

  await test('start: nothing shows through the moon, its dark side included, and a star passes behind it', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await open(theme, 440, 700);
      // A waxing crescent: most of it is in the dark.
      await day(t, '2026-12-13T22:00:00');
      await t.host({ type: 'state', state: start({ weather: { all: 'clear', engines: {}, random: false } }) });
      await t.page.waitForSelector('.moon-slot canvas', { timeout: 15_000 });
      const disc = () => t.page.evaluate(() => {
        const c = document.querySelector('.moon-slot canvas'), q = c.getContext('2d').getImageData(0, 0, 192, 192).data;
        let thin = 0, dark = 0, all = 0;
        for (let y = 0; y < 192; y++) for (let x = 0; x < 192; x++) {
          if (Math.hypot(x - 95.5, y - 95.5) > 92) continue;
          const i = (y * 192 + x) * 4;
          all++;
          if (q[i + 3] !== 255) thin++;
          if (q[i] < 130) dark++;
        }
        return { thin, dark: dark / all };
      });
      await t.page.waitForFunction(() => document.querySelector('.moon-slot canvas').getContext('2d').getImageData(96, 96, 1, 1).data[3] > 0);
      const d = await disc();
      assert.ok(d.dark > 0.5, `most of this moon is dark (${d.dark})`);
      assert.equal(d.thin, 0, 'every point of it is solid');
      // As the eye sees it: the same moon before black and before white.
      await sleep(1500);
      await t.page.evaluate(() => document.querySelector('.moon-slot').style.setProperty('z-index', '5'));
      const box = await t.page.$eval('.moon-slot canvas', (e) => { const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2) - 15, y: Math.round(r.y + r.height / 2) - 15, width: 30, height: 30 }; });
      const before = async (colour) => {
        await t.page.$eval('.moon-slot', (e, c) => (e.style.background = c), colour);
        return (await t.page.screenshot({ clip: box })).toString('base64');
      };
      assert.equal(await before('#fff'), await before('#000'));
      await t.page.$eval('.moon-slot', (e) => (e.style.background = ''));
      await call(t, 'star', true);
      await sleep(350);
      await t.shot(`start-moon-solid-${theme}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('start: the picture of the README banner, without anything that belongs to one season', async () => {
    const t = await show('aurora', { hour: 21, width: 440, height: 600, over: { winterLook: false } });
    await sleep(1300);
    assert.equal(await h1(t), 'Northern lights tonight');
    await t.shot('start-hero');
    await t.page.close();
  });

  await test('start: with the first message all of it goes, nothing of it runs in the chat, and a new session brings it back', async () => {
    const t = await show('storm', { hour: 22 });
    await sleep(900);
    assert.equal((await scene(t)).weather, 'rain');
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.hold), 'umbrella');
    await t.host({ type: 'state', state: chat() });
    await sleep(1500);
    const left = () => t.page.evaluate(() => ({ nodes: document.querySelectorAll('.sky, .drift, .snow-fx, .drift-hit, .weather, .meteor, .says, .moon-slot').length, glass: getComputedStyle(document.querySelector('.input-box')).backgroundColor, hold: document.querySelector('canvas.oki').dataset.hold, lift: document.querySelector('.roamer').style.getPropertyValue('--on-snow'), running: document.getAnimations().filter((a) => a.effect?.target?.closest?.('.start-back, .start-front')).length }));
    const after = await left();
    assert.deepEqual({ ...after, glass: '' }, { nodes: 0, glass: '', hold: '', lift: '', running: 0 });
    assert.doesNotMatch(after.glass, /,\s*0?\.\d+\)|\/\s*0?\.\d+\)/, 'the message box is solid again');
    assert.deepEqual([(await scene(t)).weather, (await scene(t)).ground], [undefined, undefined]);
    // No frame of ours is asked for in the chat: count who asks in a second.
    const asked = await t.page.evaluate(async () => {
      let n = 0;
      const raf = window.requestAnimationFrame;
      window.requestAnimationFrame = (f) => (/pile|flash|sliding/.test(new Error().stack + f) && n++, raf(f));
      await new Promise((r) => setTimeout(r, 1000));
      window.requestAnimationFrame = raf;
      return n;
    });
    assert.equal(asked, 0);
    await t.host({ type: 'state', state: start() });
    await t.page.waitForFunction(() => document.querySelector('.sky.rain') && document.querySelector('.drift'));
    assert.equal(await h1(t), 'Stormy night');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('start: one switch takes the whole of it away, and then its script is not even loaded', async () => {
    const t = await open('dark', 700, 560);
    await day(t, `${DAY.snow}T14:00:00`);
    await t.host({ type: 'state', state: start({ livingStart: false, newFeatures: ['livingStart'] }) });
    await sleep(900);
    assert.equal(await h1(t), 'OpenHub');
    assert.deepEqual(await t.page.evaluate(() => [document.querySelectorAll('.start-back, .start-front, .sky, .says').length, !!window.OpenHubStart, document.querySelector('canvas.oki')?.dataset.hold ?? '']), [0, false, '']);
    await t.host({ type: 'patch', patch: { livingStart: true } });
    await t.page.waitForSelector('.sky.snow');
    await menuRow(t, 'personalize');
    await t.page.waitForSelector('.cmd-menu [data-row="living-start"]');
    assert.equal(await t.text('.cmd-menu [data-row="living-start"] .new-tag'), 'NEW');
    await t.page.$eval('.cmd-menu [data-row="living-start"]', (el) => el.click());
    assert.deepEqual((await t.posted('livingStart')).at(-1), { type: 'livingStart', on: false });
    assert.deepEqual((await t.posted('seenFeature')).at(-1), { type: 'seenFeature', id: 'livingStart' });
    await t.host({ type: 'patch', patch: { newFeatures: [] } });
    await t.page.waitForFunction(() => !document.querySelector('.cmd-menu [data-row="living-start"] .new-tag'));
    await t.page.$eval('.cmd-menu [data-row="avatar-remarks"]', (el) => el.click());
    assert.deepEqual((await t.posted('setAvatar')).at(-1), { type: 'setAvatar', remarks: false });
    await t.host({ type: 'patch', patch: { livingStart: false } });
    await sleep(300);
    assert.equal(await t.page.$('.sky, .drift, .start-back'), null);
    assert.equal(await h1(t), 'OpenHub');
    await t.page.close();
  });

  await test('start: a click clears the snow at that spot only, and it piles up again slowly', async () => {
    const t = await show('snow');
    await sleep(700);
    await call(t, 'fall', 6);
    await sleep(700);
    const was = await scene(t);
    const col = Math.round(was.heights.length * 0.3), x = was.origin.x + col * 2, y = was.origin.y - was.heights[col] / 2;
    assert.ok(was.heights[col] > 8, `there is snow to click (${was.heights[col]})`);
    await t.page.mouse.click(x, y);
    await sleep(120);
    await t.shot('start-02-click');
    await sleep(1600);
    const now = await scene(t);
    assert.ok(now.heights[col] < 2, `cleared: ${now.heights[col]}`);
    const far = was.heights.map((h, i) => [h, now.heights[i], Math.abs(i - col) * 2]).filter(([, , d]) => d > 60);
    assert.ok(far.every(([a, b]) => Math.abs(a - b) < 2.5), 'the rest is as it was');
    assert.ok(now.amount > was.amount * 0.85);
    // Above the snow and on the message box a click is not ours.
    const on = (px, py) => t.page.evaluate(([a, b]) => document.elementFromPoint(a, b)?.className ?? '', [px, py]);
    assert.notEqual(await on(x + 120, was.origin.y - 60), 'drift-hit');
    assert.notEqual(await on(x + 120, was.origin.y + 12), 'drift-hit');
    await call(t, 'fall', 3);
    await sleep(700);
    assert.ok((await scene(t)).heights[col] > 3);
    await t.page.close();
  });

  await test('start: the box is bare at first, the snow gathers on it while it falls, and he rises with it', async () => {
    const t = await show('snow');
    const lift = () => t.page.$eval('.roamer', (e) => -parseFloat(e.style.getPropertyValue('--on-snow') || '0'));
    const first = await scene(t);
    assert.ok(Math.max(...first.heights) < 1.5, `bare: ${Math.max(...first.heights)}`);
    assert.ok((await lift()) < 0.5);
    await t.shot('start-06-bare');
    // Nobody touches anything: it goes on by itself.
    await sleep(2600);
    assert.ok((await scene(t)).amount > first.amount, 'it gathers by itself');
    const seen = [];
    for (const minutes of [2, 2, 3, 5]) {
      await call(t, 'fall', minutes);
      await sleep(1300);
      const s = await scene(t);
      const at = await t.page.$eval('.roamer-hit', (e) => ((r) => r.x + r.width / 2)(e.getBoundingClientRect()));
      seen.push({ lift: await lift(), under: s.heights[Math.round((at - s.origin.x) / 2)], amount: s.amount });
    }
    for (let i = 1; i < seen.length; i++) assert.ok(seen[i].lift > seen[i - 1].lift + 0.5, JSON.stringify(seen));
    for (const s of seen) assert.ok(Math.abs(s.lift - Math.max(0, s.under - 4)) < 4, `his feet are in the snow: ${JSON.stringify(s)}`);
    await t.shot('start-06-deep');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('start: a view that is hidden for a moment keeps the snow as it was, and it rests on the round corners', async () => {
    const t = await show('snow');
    await call(t, 'fall', 9);
    await sleep(900);
    const was = (await scene(t)).heights;
    await t.page.addStyleTag({ content: '.squeezed .input-box { width: 12px !important; min-width: 0 !important; flex: none !important; overflow: hidden; }' });
    await t.page.evaluate(() => document.body.classList.add('squeezed'));
    await sleep(400);
    await t.page.evaluate(() => document.body.classList.remove('squeezed'));
    await sleep(600);
    const now = (await scene(t)).heights;
    assert.equal(now.length, was.length);
    assert.ok(now.every((h, i) => Math.abs(h - was[i]) < 1.5), 'not in steps');
    // What is drawn at both ends: nothing beside the box, and snow down on the curve of its corners.
    const ends = await t.page.evaluate(() => {
      const c = document.querySelector('.drift'), b = c.getBoundingClientRect(), box = document.querySelector('.input-box').getBoundingClientRect(), k = c.width / b.width, g = c.getContext('2d');
      const solid = (x, y) => g.getImageData(Math.round((x - b.left) * k), Math.round((y - b.top) * k), 1, 1).data[3] > 150;
      return [1, -1].map((s) => { const edge = s > 0 ? box.left : box.right; return { beside: solid(edge - s * 3.4, box.top - 1), corner: solid(edge + s * 1.6, box.top + 5) }; });
    });
    assert.deepEqual(ends, [{ beside: false, corner: true }, { beside: false, corner: true }]);
    await t.page.close();
  });

  await test('start: a message is sent: the drift falls past the box in slabs, and stays smooth while the chat is busy', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show('snow', { theme });
      await call(t, 'fall', 14);
      await sleep(900);
      const tall = await t.page.evaluate(() => window.innerHeight);
      await t.page.evaluate(() => {
        window.__slabs = [];
        new window.MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.className === 'snow-piece' && window.__slabs.push(n)))).observe(document.querySelector('.start-back'), { childList: true });
      });
      await t.host({ type: 'state', state: chat() });
      await t.page.waitForFunction(() => window.__slabs.length > 0, { timeout: 2000 });
      const slabs = await t.page.evaluate(() => window.__slabs.map((e) => { const a = e.getAnimations()[0]; return { end: document.querySelector('.start-back').getBoundingClientRect().top + parseFloat(e.style.top) + (a ? new window.DOMMatrix(a.effect.getKeyframes().at(-1).transform).f : 0), left: parseFloat(e.style.left), right: parseFloat(e.style.left) + parseFloat(e.style.width), props: a && Object.keys(a.effect.getKeyframes()[0]).filter((k) => !['offset', 'computedOffset', 'easing', 'composite'].includes(k)) }; }));
      assert.ok(slabs.length >= 5, `${slabs.length} slabs`);
      // Behind the box: the words in it are never covered.
      assert.ok(await t.page.evaluate(() => { const b = document.querySelector('.start-back'), c = document.querySelector('.composer'); return !!(b.compareDocumentPosition(c) & 4) && getComputedStyle(b).zIndex === 'auto' && getComputedStyle(c).position === 'relative'; }), 'the message box is drawn over what falls');
      const glass = await t.page.$eval('.input-box', (e) => getComputedStyle(e).backgroundColor);
      assert.match(glass, /\/ 0\.[4-9]|rgba\(/, `see-through while it falls: ${glass}`);
      // Side by side without a gap: at first the drift looks just as it did.
      slabs.sort((a, b) => a.left - b.left);
      for (let i = 1; i < slabs.length; i++) assert.ok(slabs[i].left <= slabs[i - 1].right, 'no gap between two slabs');
      for (const s of slabs) assert.ok(s.end > tall && s.props.join() === 'transform', JSON.stringify(s));
      await t.shot(`start-07-falls-${theme}`);
      await t.page.waitForFunction(() => !document.querySelector('.snow-piece, .drift, .sky'), { timeout: 4000 });
      assert.equal(await t.page.$eval('.roamer', (e) => parseFloat(e.style.getPropertyValue('--on-snow') || '0')), 0, 'he is down on the box');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('start: flakes fall on behind the see-through box, as many and as bright as above it', async () => {
    const t = await show('snow', { over: { avatar: { enabled: false, style: 'buddy', moves: 'all', remarks: false } } });
    await sleep(1200);
    // The picture the graphics card draws, before the box's own glass lies over it: light per row, over many moments.
    const [above, behind] = await t.page.evaluate(async () => {
      const c = document.querySelector('.weather'), box = document.querySelector('.input-box').getBoundingClientRect(), top = c.getBoundingClientRect().top, k = c.height / c.clientHeight;
      const copy = Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }), g = copy.getContext('2d', { willReadFrequently: true });
      const sum = [0, 0], area = [0, 0];
      for (let i = 0; i < 60; i++) {
        // Drawn and read in one go: the picture is gone from the canvas once the browser has shown it.
        document.querySelector('.start-back').__start.step(0.7);
        g.clearRect(0, 0, c.width, c.height);
        g.drawImage(c, 0, 0);
        const rows = [[(box.top - top - 90) * k, (box.top - top - 10) * k], [(box.top - top + 6) * k, Math.min(c.height, (box.bottom - top) * k)]];
        rows.forEach(([a, b], j) => {
          const d = g.getImageData(Math.round((box.left + 40) * k), Math.round(a), Math.round((box.width - 80) * k), Math.round(b - a)).data;
          for (let p = 3; p < d.length; p += 4) sum[j] += d[p];
          area[j] += d.length;
        });
      }
      return sum.map((s, j) => s / area[j]);
    });
    assert.ok(above > 0, 'it snows');
    assert.ok(behind > above * 0.5, `behind the box there is ${Math.round((behind / above) * 100)}% of the light above it`);
    await t.page.close();
  });

  await test('start: the button held on the snow breaks it off under the pointer, and it falls out of the view', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show('snow', { theme });
      await call(t, 'fall', 12);
      await sleep(700);
      await t.page.click('textarea');
      const was = await scene(t), at = (share) => Math.round(was.heights.length * share), px = (col) => was.origin.x + col * 2, py = (col) => was.origin.y - was.heights[col] / 2;
      const a = at(0.2);
      // Read as each piece starts: on a busy machine it has fallen before a test could look.
      await t.page.evaluate(() => {
        window.__falls = [];
        const read = (e) => { const a = e.getAnimations()[0], k = a.effect.getKeyframes(), g = a.effect.getTiming(), box = e.getBoundingClientRect(); const way = new window.DOMMatrix(k.at(-1).transform).f; return { end: e.offsetParent.getBoundingClientRect().top + parseFloat(e.style.top) + way, g: (2 * way) / (g.duration / 1000) ** 2, easing: k[0].easing === 'linear' ? g.easing : k[0].easing, here: box.width > 0 }; };
        new window.MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => n.className === 'snow-piece' && window.__falls.push(read(n))))).observe(document.querySelector('.start-back'), { childList: true });
      });
      await t.page.mouse.move(px(a), py(a));
      await t.page.mouse.down();
      // At once, not when the button is let go.
      await t.page.waitForFunction((c) => document.querySelector('.start-back').__start.state.heights[c] < 1, { timeout: 1500 }, a);
      const { bits, pieces } = await scene(t), lumps = bits.filter((b) => b.lump);
      assert.ok(pieces >= 1, 'what broke off falls in one piece');
      assert.ok(lumps.length > 1, `with ${lumps.length} crumbs`);
      assert.ok(lumps.every((b) => Math.abs(b.x - px(a)) < 45), 'only where the pointer is');
      await sleep(130);
      await t.shot(`start-02-hold-${theme}`);
      const width = async () => (await scene(t)).heights.filter((h, i) => h < 1 && was.heights[i] > 6).length * 2;
      const early = await width();
      await sleep(1200);
      const held = await width();
      assert.ok(held > early, `held still it goes on (${early} → ${held} px)`);
      assert.ok(held < 170, `and stays there (${held} px)`);
      // Drawn along the snow with the button held, also in one quick move: nothing is left standing on the way.
      const b = at(0.55);
      await t.page.mouse.move(px(b), py(b), { steps: 4 });
      await t.shot(`start-02-along-${theme}`);
      const now = await scene(t);
      assert.ok(now.heights.slice(a, b).every((h) => h < 6), `a clear way: ${Math.max(...now.heights.slice(a, b))}`);
      assert.ok(now.heights[at(0.8)] > was.heights[at(0.8)] - 2.5, 'the rest is as it was');
      // Down past the box and out of the view, faster and faster, as things fall.
      const falls = await t.page.evaluate(() => window.__falls);
      assert.ok(falls.length > 0);
      const tall = await t.page.evaluate(() => window.innerHeight);
      for (const f of falls) assert.ok(f.end > tall && Math.abs(f.g - 760) < 2 && /0\.3333, 0, 0\.6667, 0\.3333/.test(f.easing), JSON.stringify(f));
      await t.page.mouse.up();
      // Let go: moving on breaks nothing more, everything has fallen out of the view, and the loop stops.
      const c = at(0.8);
      await t.page.mouse.move(px(c), py(c), { steps: 5 });
      await t.page.waitForFunction(() => { const s = document.querySelector('.start-back').__start.state; return !s.bits.length && !s.pieces && !document.querySelector('.snow-piece'); }, { timeout: 4000 });
      assert.ok((await scene(t)).heights[c] > was.heights[c] - 2.5);
      assert.equal(await t.page.evaluate(() => document.activeElement?.tagName), 'TEXTAREA', 'the cursor stays in the message box');
      assert.equal(await t.page.evaluate(() => String(window.getSelection())), '');
      // Pressed on the free sky and drawn over the snow: that breaks it too.
      await t.page.mouse.move(px(c), was.origin.y - 90);
      await t.page.mouse.down();
      await t.page.mouse.move(px(c), py(c), { steps: 6 });
      await t.page.waitForFunction((i) => document.querySelector('.start-back').__start.state.heights[i] < 1, { timeout: 1500 }, c);
      await t.page.mouse.up();
      // Text that is being selected in the message box is not a press on the snow.
      const d = at(0.9);
      await t.page.mouse.move(px(d), was.origin.y + 24);
      await t.page.mouse.down();
      await t.page.mouse.move(px(d), py(d), { steps: 6 });
      await sleep(300);
      await t.page.mouse.up();
      assert.ok((await scene(t)).heights[d] > 5);
      await t.page.close();
    }
  });

  await test('start: snow falls from the first moment: before the scene is loaded, on a slow start, and under a window that is not active', async () => {
    const t = await open('dark', 760, 620);
    await day(t, `${DAY.snow}T14:10:00`);
    // What is on screen at every frame, and few frames, like VS Code while it starts.
    await t.page.evaluate(() => {
      const real = window.requestAnimationFrame.bind(window);
      window.__bare = 0;
      new window.MutationObserver(() => {
        const root = document.querySelector('.start-back');
        if (root && !root.querySelector('.early') && !(root.__start?.state.drawn > 0)) window.__bare++;
      }).observe(document.getElementById('root'), { childList: true, subtree: true });
      window.requestAnimationFrame = (f) => setTimeout(() => real(f), 400);
    });
    await t.host({ type: 'state', state: start() });
    await t.page.waitForSelector('.start-back > .snow.early');
    assert.ok(await t.page.$eval('.start-back > .early .mid', (e) => getComputedStyle(e).animationName === 'snow-mid' && e.getBoundingClientRect().height > 300));
    await t.page.waitForSelector('.weather', { timeout: 15_000 });
    const from = await t.page.evaluate(() => ({ clock: document.querySelector('.start-back').__start.state.clock, at: performance.now() }));
    await sleep(3000);
    const to = await t.page.evaluate(() => ({ clock: document.querySelector('.start-back').__start.state.clock, at: performance.now() }));
    const speed = (to.clock - from.clock) / ((to.at - from.at) / 1000);
    assert.ok(speed > 0.7, `with two pictures a second it falls at ${speed.toFixed(2)} of its speed`);
    await t.page.waitForFunction(() => !document.querySelector('.start-back > .early'), { timeout: 8000 });
    assert.equal(await t.page.evaluate(() => window.__bare), 0, 'the sky was never empty');
    await t.page.close();

    const u = await open('dark', 760, 620);
    await day(u, `${DAY.snow}T14:10:00`);
    await u.host({ type: 'state', state: start({ windowFocused: false }) });
    await u.page.waitForFunction(() => document.querySelector('.start-back')?.__start?.state.drawn === 1, { timeout: 15_000 });
    await sleep(500);
    assert.equal((await scene(u)).drawn, 1, 'one picture, and it holds still');
    await u.host({ type: 'patch', patch: { windowFocused: true } });
    await u.page.waitForFunction(() => document.querySelector('.start-back').__start.state.drawn > 3, { timeout: 3000 });
    await u.page.close();
  });

  await test('start: he stands on the snow, leaves a hollow where he lands, and splashes in the rain', async () => {
    const t = await show('snow');
    await sleep(900);
    const lift = () => t.page.$eval('.roamer', (e) => -parseFloat(e.style.getPropertyValue('--on-snow')));
    await call(t, 'fall', 6);
    await sleep(1200);
    assert.ok((await lift()) > 5, `on top of it: ${await lift()}`);
    const him = await mid(t, '.roamer-hit');
    await t.page.mouse.move(him.x, him.y);
    await t.page.mouse.down();
    await t.page.mouse.move(him.x - 160, him.y - 220, { steps: 8 });
    await t.page.mouse.up();
    await t.page.waitForFunction(() => document.querySelector('.roamer').dataset.state === 'stand', { timeout: 8000 });
    await sleep(900);
    const s = await scene(t), at = Math.round((him.x - 160 - s.origin.x) / 2);
    const under = s.heights[at], beside = Math.max(...s.heights.slice(at - 32, at + 33));
    assert.ok(under < beside - 5, `a hollow: ${under.toFixed(1)} under him, ${beside.toFixed(1)} beside`);
    await t.shot('start-03-landed');
    await t.page.close();
    const r = await show('rain');
    await sleep(900);
    const from = await mid(r, '.roamer-hit'), steps = (await scene(r)).steps;
    await r.page.mouse.move(from.x, from.y);
    await r.page.mouse.down();
    await r.page.mouse.move(from.x - 120, from.y - 200, { steps: 8 });
    await r.page.mouse.up();
    await r.page.waitForFunction(() => document.querySelector('.roamer').dataset.state === 'stand', { timeout: 8000 });
    await sleep(120);
    await r.shot('start-03-splash');
    assert.ok((await scene(r)).steps > steps + 10);
    assert.deepEqual([...t.consoleErrors, ...r.consoleErrors], []);
    await r.page.close();
  });

  await test('start: he stands in front of the open "/" menu, and the row behind him still takes the click', async () => {
    for (const name of ['snow', 'rain']) {
      const t = await show(name, { width: 420, height: 640 });
      await sleep(700);
      const him = await mid(t, '.roamer-hit');
      await t.page.mouse.move(him.x, him.y);
      await t.page.mouse.down();
      await t.page.mouse.move(150, him.y - 40, { steps: 8 });
      await t.page.mouse.up();
      await t.page.waitForFunction(() => document.querySelector('.roamer').dataset.state === 'stand', { timeout: 8000 });
      await t.page.click('.slash-btn');
      await t.page.waitForSelector('.cmd-menu [data-row]');
      await sleep(400);
      await t.shot(`start-04-menu-${name}`);
      const facts = await t.page.evaluate(() => {
        const z = (e) => Number(getComputedStyle(e).zIndex), menu = document.querySelector('.cmd-menu'), m = menu.getBoundingClientRect(), h = document.querySelector('.roamer-hit').getBoundingClientRect(), x = h.x + h.width / 2, y = Math.min(m.bottom - 6, h.y + h.height / 2);
        return { overlap: h.left < m.right && h.top < m.bottom, front: z(document.querySelector('.roamer-layer')) > z(menu), snowBehind: z(document.querySelector('.drift')) < z(menu), menuTakesIt: !!document.elementFromPoint(x, y)?.closest('.cmd-menu') };
      });
      assert.deepEqual(facts, { overlap: true, front: true, snowBehind: true, menuTakesIt: true }, name);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => !document.querySelector('.cmd-menu'));
      assert.ok(await t.page.evaluate(() => ((r) => !!document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)?.closest('.roamer-hit'))(document.querySelector('.roamer-hit').getBoundingClientRect())), 'and he can be picked up again');
      await t.page.close();
    }
  });

  await test('start: a full drift does not lie on the attached files', async () => {
    const t = await show('snow', { over: { attachments: [{ id: 'a', kind: 'file', name: 'notes.txt', mime: 'text/plain', path: '/w/notes.txt' }] } });
    await call(t, 'fall', 20);
    await sleep(700);
    assert.ok((await scene(t)).amount > 0.95, 'the drift is full');
    // Read what is really drawn: the highest row of the drift that has snow in it.
    const gap = await t.page.evaluate(() => {
      const c = document.querySelector('.drift');
      const box = c.getBoundingClientRect();
      const { data, width, height } = c.getContext('2d').getImageData(0, 0, c.width, c.height);
      let top = 0;
      for (; top < height; top++) if (Array.from({ length: width }, (_, x) => data[(top * width + x) * 4 + 3]).some((a) => a > 60)) break;
      return box.top + (top / height) * box.height - document.querySelector('.chips.attachments .chip').getBoundingClientRect().bottom;
    });
    assert.ok(gap >= 0 && gap < 40, `${gap} px between the chips and the snow`);
    await t.shot('start-chips-on-snow');
    await t.page.close();
  });

  await test('start: a file dropped on the snow or the message box is attached', async () => {
    const t = await show('snow');
    await sleep(500);
    for (const sel of ['.drift-hit', '.input-box']) {
      await t.clearPosted();
      const hint = await t.page.evaluate(async (s) => {
        const dt = new DataTransfer();
        dt.items.add(new File(['hello'], 'notes.txt', { type: 'text/plain' }));
        const el = document.querySelector(s);
        const fire = (type) => el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer: dt }));
        fire('dragover');
        await new Promise((r) => setTimeout(r, 60));
        const seen = !!document.querySelector('.drop-hint');
        fire('drop');
        return seen;
      }, sel);
      assert.ok(hint, `the hint shows over ${sel}`);
      await t.page.waitForFunction(() => window.__posted.some((m) => m.type === 'addFiles'));
      assert.equal((await t.posted('addFiles')).length, 1, sel);
    }
    await t.page.close();
  });

  await test('start: it holds still when nobody looks: another window, a panel, or three quiet minutes', async () => {
    const t = await open('dark', 760, 620);
    await t.page.evaluate(() => (document.getElementById('root').dataset.startRestMs = '2500'));
    await day(t, `${DAY.snow}T14:00:00`);
    await t.host({ type: 'state', state: start() });
    await t.page.waitForSelector('.weather');
    const drawn = async () => {
      const a = (await scene(t)).drawn;
      await sleep(700);
      return (await scene(t)).drawn - a;
    };
    /** It says that it rests; from then on not one picture is drawn. */
    const rests = () => t.page.waitForSelector('.app.start-paused', { timeout: 5000 });
    const poke = () => t.page.mouse.move(200 + Math.random() * 40, 300);
    /** With somebody there it draws one picture after another, however long a busy computer takes for each. */
    const moves = async (why) => {
      const from = (await scene(t)).drawn;
      const until = Date.now() + 20_000;
      let n = 0;
      while (n <= 3 && Date.now() < until) {
        await poke();
        await sleep(200);
        n = (await scene(t)).drawn - from;
      }
      assert.ok(n > 3, `${why}: ${n} pictures`);
    };
    await moves('it moves');
    await t.host({ type: 'patch', patch: { windowFocused: false } });
    await rests();
    assert.equal(await drawn(), 0, 'VS Code is not the active window');
    await t.host({ type: 'patch', patch: { windowFocused: true } });
    await moves('the window is active again');
    await t.page.click('.session-btn');
    await t.page.waitForSelector('.sheet');
    await rests();
    assert.equal(await drawn(), 0, 'a panel lies over it');
    assert.equal(await t.page.$eval('.drift', (e) => e.getBoundingClientRect().width), 0, 'and no snow lies in front of the panel');
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.querySelector('.sheet'));
    await moves('the panel is closed');
    await rests();
    assert.equal(await drawn(), 0, 'nobody touched it for a while');
    // One touch, and then only a look: it goes on by itself until it rests again.
    const from = (await scene(t)).drawn;
    await poke();
    await t.page.waitForFunction(() => !document.querySelector('.app.start-paused'), { timeout: 5000 });
    await rests();
    assert.ok((await scene(t)).drawn - from > 3, 'and it goes on with the first touch');
    await t.page.close();
  });

  await test('start: only the greeting with reduced motion or high contrast, and the plain snow without WebGL2', async () => {
    for (const [what, before] of [
      ['reduced motion', (t) => t.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }])],
      ['high contrast', (t) => t.page.evaluate(() => document.body.classList.add('vscode-high-contrast'))],
    ]) {
      const t = await open('dark', 700, 560);
      await before(t);
      await day(t, `${DAY.storm}T22:00:00`);
      await t.host({ type: 'state', state: start() });
      await sleep(1200);
      assert.equal(await h1(t), 'Stormy night', what);
      assert.deepEqual(await t.page.evaluate(() => [document.querySelectorAll('.sky, .drift, .weather, .says').length, !!window.OpenHubStart, document.querySelector('canvas.oki')?.dataset.hold ?? '']), [0, false, ''], what);
      await t.page.close();
    }
    const noGl = (t) => t.page.evaluate(() => ((get) => (window.HTMLCanvasElement.prototype.getContext = function (kind, ...a) { return kind === 'webgl2' && this.className === 'weather' ? null : get.call(this, kind, ...a); }))(window.HTMLCanvasElement.prototype.getContext));
    const t = await show('snow', { before: noGl });
    await t.page.waitForSelector('.start-back > .snow .far');
    await sleep(1300);
    assert.ok((await scene(t)).amount > 0, 'it still piles up');
    await t.shot('start-05-no-webgl2');
    await t.page.close();
    const r = await show('storm', { before: noGl, hour: 22 });
    await sleep(500);
    assert.equal(await r.page.$('.weather, .start-back > .snow'), null);
    assert.ok(await r.page.$('.cloud'));
    assert.deepEqual([...t.consoleErrors, ...r.consoleErrors], []);
    await r.page.close();
  });

  await test('start: he says one line at the start, covers no words, is quiet while someone types, and a notice keeps the snow away', async () => {
    const t = await show('snow');
    await t.page.waitForSelector('.says:not(.out)', { timeout: 12_000 });
    const covers = await t.page.evaluate(() => {
      const b = document.querySelector('.says').getBoundingClientRect();
      return [...document.querySelectorAll('.brand-mark, .recent-row, .recent h2, .input-box')].filter((e) => ((r) => r.width && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top)(e.getBoundingClientRect())).length;
    });
    assert.equal(covers, 0);
    assert.equal(await t.page.$eval('.says', (e) => e.getAttribute('aria-hidden')), 'true');
    await t.shot('start-06-remark');
    await t.page.waitForFunction(() => !document.querySelector('.says'), { timeout: 9000 });
    // The gallery's picture: another line, in a side bar.
    const g = await open('dark', 440, 560, '', BEFORE);
    await day(g, `${DAY.clear}T23:10:00`);
    await g.host({ type: 'state', state: start() });
    await g.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'sleepy');
    await g.page.keyboard.press('Shift');
    await g.page.waitForSelector('.says:not(.out)', { timeout: 12_000 });
    await sleep(300);
    await g.shot('start-06-remark-440');
    await g.page.close();
    await t.page.type('textarea', 'h');
    await sleep(350);
    assert.equal(await t.page.$('.says'), null, 'typing has the floor');
    assert.equal(await t.page.evaluate(() => JSON.parse(window.sessionStorage.getItem('oh-state')).remarks.count), 1, 'counted, for every window of the day');
    await t.page.keyboard.press('Backspace');
    // A card of running commands over the message box: he stands on it, and the snow is not between them.
    await t.host({ type: 'patch', patch: { background: { tasks: [{ id: 't', kind: 'command', label: 'npm run dev', command: 'npm run dev', startedAt: Date.now(), canStop: true }] } } });
    await t.page.waitForSelector('.bg-tray');
    await sleep(500);
    assert.equal((await scene(t)).covered, true);
    assert.equal(await t.page.$eval('.drift', (e) => e.getBoundingClientRect().width), 0);
    await t.page.close();
    const quiet = await show('snow', { over: { avatar: { enabled: true, style: 'buddy', moves: 'all', remarks: false } } });
    await sleep(3200);
    assert.equal(await quiet.page.$('.says'), null, 'his remarks are off');
    await quiet.page.close();
    const alone = await open('dark', 700, 560);
    await day(alone, `${DAY.rain}T14:00:00`);
    await alone.host({ type: 'state', state: start({ avatar: { enabled: false, style: 'buddy', moves: 'all' } }) });
    await alone.page.waitForSelector('.weather');
    await sleep(2500);
    assert.deepEqual(alone.consoleErrors, [], 'the scene works without him');
    await alone.page.close();
  });

  await test('start: shooting stars pass above the session list, at most two at once, and leave nothing behind', async () => {
    const t = await show('clear', { hour: 23 });
    await sleep(600);
    for (let i = 0; i < 6; i++) await call(t, 'star', true);
    assert.equal((await t.page.$$('.meteor')).length, 2);
    // Where 150 of them end, whatever their path: read off the animation, not caught by luck.
    const ends = await t.page.evaluate(() => {
      const back = document.querySelector('.start-back');
      const list = document.querySelector('.recent').getBoundingClientRect().top;
      const out = [];
      for (let i = 0; i < 150; i++) {
        document.querySelectorAll('.meteor').forEach((e) => e.remove());
        back.__start.star(i % 2 === 0);
        const e = document.querySelector('.meteor');
        const a = e.getAnimations()[0];
        a.pause();
        for (const at of [0.8, 0.9, 0.98]) {
          a.currentTime = a.effect.getComputedTiming().duration * at;
          out.push(list - e.getBoundingClientRect().bottom);
        }
        e.remove();
      }
      document.querySelectorAll('.ember').forEach((e) => e.remove());
      return Math.min(...out);
    });
    assert.ok(ends >= 0, `the lowest one ends ${-ends} px inside the list`);
    for (let i = 0; i < 2; i++) await call(t, 'star', true);
    let low = 0, long = 0;
    for (let i = 0; i < 45; i++) {
      const m = await t.page.evaluate(() => {
        const list = document.querySelector('.recent').getBoundingClientRect().top;
        return [...document.querySelectorAll('.meteor')].map((e) => ((r) => ({ under: r.bottom > list && Number(getComputedStyle(e).opacity) > 0.02, w: r.width }))(e.getBoundingClientRect()));
      });
      if (i === 14) await t.shot('start-07-shooting-star');
      low += m.filter((x) => x.under).length;
      long = Math.max(long, ...m.map((x) => x.w));
      await sleep(100);
    }
    assert.equal(low, 0);
    assert.ok(long > 40 && long <= 140, `a tail, not a line across the view: ${long}`);
    await t.page.waitForFunction(() => !document.querySelector('.meteor, .ember'), { timeout: 8000 });
    await t.page.close();
  });

  await test('start: words on the see-through message box stay readable in both themes', async () => {
    for (const [name, theme, hour] of [['wind', 'light', 14], ['wind', 'dark', 14], ['snow', 'light', 14], ['clear', 'light', 16], ['rain', 'light', 14], ['aurora', 'light', 21], ['clear', 'dark', 16], ['rain', 'dark', 14], ['aurora', 'dark', 21]]) {
      const t = await show(name, { theme, hour });
      await sleep(1500);
      const ink = await t.page.evaluate(() => {
        const s = document.createElement('style');
        const rgb = (c) => ((d) => ((d.fillStyle = c), d.fillRect(0, 0, 1, 1), [...d.getImageData(0, 0, 1, 1).data].slice(0, 3)))(document.createElement('canvas').getContext('2d'));
        const out = { placeholder: rgb(getComputedStyle(document.querySelector('textarea'), '::placeholder').color), box: ((r) => ({ x: r.x + 24, y: r.y + 12, width: r.width - 48, height: r.height - 20 }))(document.querySelector('.input-box').getBoundingClientRect()) };
        s.textContent = '.input-box > * { visibility: hidden !important }';
        document.head.append(s);
        return out;
      });
      const png = await t.page.screenshot({ clip: ink.box, encoding: 'base64' });
      const ratio = await t.page.evaluate(async (src, fg) => {
        const im = await window.createImageBitmap(await (await fetch(`data:image/png;base64,${src}`)).blob());
        const c = Object.assign(document.createElement('canvas'), { width: im.width, height: im.height }), g = c.getContext('2d');
        g.drawImage(im, 0, 0);
        const lum = ([r, v, b]) => [r, v, b].map((x) => ((x /= 255), x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)).reduce((n, x, i) => n + x * [0.2126, 0.7152, 0.0722][i], 0);
        const f = lum(fg), q = g.getImageData(0, 0, im.width, im.height).data;
        let sum = 0, n = 0;
        // Mean over 12 px tiles: a snowflake that passes is not a background.
        let worst = 99;
        for (let y = 0; y + 24 <= im.height; y += 24) for (let x = 0; x + 24 <= im.width; x += 24) {
          const px = [0, 0, 0];
          for (let j = 0; j < 24; j += 3) for (let i = 0; i < 24; i += 3) for (let k = 0; k < 3; k++) px[k] += q[((y + j) * im.width + x + i) * 4 + k] / 64;
          const l = lum(px), r = (Math.max(l, f) + 0.05) / (Math.min(l, f) + 0.05);
          worst = Math.min(worst, r);
          sum += r;
          n++;
        }
        return { worst, mean: sum / n };
      }, png, ink.placeholder);
      console.log(`        contrast ${name} ${theme} ${hour}h: worst ${ratio.worst.toFixed(2)}`);
      assert.ok(ratio.worst >= 4.2, `${name} ${theme}: ${ratio.worst.toFixed(2)}`);
      await t.page.close();
    }
  });

  for (const [name, width] of [['snow', 760], ['snow', 440], ['rain', 440]])
    await test(`start: a notice on the ${name} screen at ${width} is readable, and nobody stands or snows on its words`, async () => {
      const soon = { engine: 'claude-code', mode: 'subscription', signedIn: true, billing: 'subscription', label: 'Claude account', expiresAt: new Date(`${DAY[name]}T14:10:00`).getTime() + 2 * 86_400_000 };
      const t = await show(name, { width, over: { engine: 'claude-code' } });
      await sleep(1500);
      await t.host({ type: 'state', state: start({ engine: 'claude-code', auth: soon }) });
      await t.page.waitForSelector('.notice-line');
      await sleep(1500);
      await t.shot(`start-12-notice-${name}-${width}`);
      const facts = await t.page.evaluate(() => {
        const line = document.querySelector('.notice-line');
        const r = line.getBoundingClientRect();
        const box = document.querySelector('.input-box').getBoundingClientRect();
        const smith = document.querySelector('canvas.oki').getBoundingClientRect();
        const over = [...line.querySelectorAll('.small-title, button')].filter((e) => {
          const b = e.getBoundingClientRect();
          const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          return !top || !(e.contains(top) || top.contains(e));
        });
        return { covered: over.map((e) => e.textContent), above: r.bottom <= box.top + 1, inside: r.left >= 0 && r.right <= window.innerWidth, smith: { x: smith.x, right: smith.right, bottom: smith.bottom }, line: { top: r.top, z: getComputedStyle(line).zIndex } };
      });
      assert.deepEqual(facts.covered, []);
      assert.ok(facts.above && facts.inside, JSON.stringify(facts));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
}
