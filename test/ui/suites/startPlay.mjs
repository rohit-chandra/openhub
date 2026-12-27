import path from 'node:path';

// What Agent Smith does by himself on the start screen: he plays in the snow, shows how he feels, and
// sulks; and the small cloud over his head after three failures in a row. Screenshots: `play-`.

const SNOW = '2027-01-01T14:10:00'; // a day with snow (src/shared/startScene.ts)
const CLEAR = '2026-12-30T14:10:00';
const BEFORE = '2026-12-01T12:00:00'; // the page starts here, so that he sleeps after the jump to a day above, whatever today is

export default async function ({ test, open, sleep, assert, fixtures, menuRow, browser, origin, outDir }) {
  /** The page's clock: from this moment on, or so much later. */
  const clock = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const later = (t, s) => t.page.evaluate((ms) => ((was) => (Date.now = () => was() + ms))(Date.now), s * 1000);
  const avatar = (over = {}) => ({ enabled: true, style: 'buddy', moves: 'all', remarks: false, ...over });
  const start = (over = {}) => ({ ...fixtures.base, mcp: [], livingStart: true, weather: { all: 'snow', engines: {}, random: false }, winterLook: true, windowFocused: true, messages: [], sessionId: undefined, activity: 'idle', avatar: avatar(), ...over });
  const state = (t) => t.page.evaluate(() => document.querySelector('.start-back').__start.state);
  const oki = (t, key) => t.page.$eval('canvas.oki', (c, k) => c.dataset[k] ?? '', key);
  const mid = (t, sel) => t.page.$eval(sel, (el) => ((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(el.getBoundingClientRect()));
  const area = (s) => s.heights.reduce((n, h) => n + h * 2, 0);

  async function show({ theme = 'dark', width = 760, height = 620, iso = SNOW, over, before, fall = 12 } = {}) {
    const t = await open(theme, width, height, '', BEFORE);
    // No stroll of his own in the middle of a test: walking through the snow is drawn, and it moves him.
    await t.page.evaluate(() => (document.getElementById('root').dataset.roamIdleMs = '3600000'));
    await before?.(t);
    await clock(t, iso);
    await t.host({ type: 'state', state: start(over) });
    await t.page.waitForSelector('.sky', { timeout: 15_000 });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'sleepy' && document.querySelector('.start-back').__start);
    await t.page.keyboard.press('Shift');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.mood === 'idle', { timeout: 3000 });
    if (fall) await t.page.evaluate((m) => document.querySelector('.start-back').__start.fall(m), fall);
    return t;
  }
  /** Half a minute after his last move he may play: asks until he does. */
  async function amuse(t, what) {
    await t.page.waitForFunction(() => !document.querySelector('canvas.oki').dataset.move, { timeout: 8000 });
    await later(t, 30);
    await t.page.waitForFunction((w) => document.querySelector('.start-back').__start.amuse(w) === w, { timeout: 15_000, polling: 100 }, what);
  }
  /** He stands in the middle, with room on both sides. */
  async function middle(t) {
    const him = await mid(t, '.roamer-hit'), box = await mid(t, '.input-box');
    await t.page.mouse.move(him.x, him.y);
    await t.page.mouse.down();
    await t.page.mouse.move(box.x - 40, him.y - 30, { steps: 5 });
    await t.page.mouse.up();
    await t.page.waitForFunction(() => document.querySelector('.roamer').dataset.state === 'stand', { timeout: 8000 });
    await t.page.mouse.move(20, 200);
    await sleep(400);
  }
  /** Notes every piece that falls: where it ends, and that it is behind the message box. */
  const watch = (t) =>
    t.page.evaluate(() => {
      window.__fell = [];
      const root = document.querySelector('.start-back');
      new window.MutationObserver((l) => l.forEach((m) => m.addedNodes.forEach((n) => {
        if (n.className !== 'snow-piece') return;
        const a = n.getAnimations()[0], box = root.getBoundingClientRect();
        window.__fell.push({ end: box.top + parseFloat(n.style.top) + new window.DOMMatrix(a.effect.getKeyframes().at(-1).transform).f, props: Object.keys(a.effect.getKeyframes()[0]).filter((k) => !['offset', 'easing', 'composite', 'computedOffset'].includes(k)).join(), w: parseFloat(n.style.width) });
      }))).observe(root, { childList: true });
    });

  await test('play: a snowman of the snow he stands in, which falls behind the message box when the snow under it breaks', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show({ theme });
      await middle(t);
      await t.page.evaluate(() => ((s) => (s.fall = () => undefined))(document.querySelector('.start-back').__start));
      await amuse(t, 'man');
      const was = await state(t);
      assert.match(await oki(t, 'move'), /^pack(Left|Right)$/);
      await sleep(2600);
      await t.shot(`play-01-building-${theme}`);
      await t.page.waitForFunction(() => document.querySelector('.start-back').__start.state.play.man?.done, { timeout: 12_000 });
      const now = await state(t);
      const taken = area(was) - area(now);
      // It goes on snowing meanwhile, a little.
      assert.ok(taken > now.play.man.taken * 0.75 && taken < now.play.man.taken * 1.15, `${Math.round(taken)} px² left the drift, ${Math.round(now.play.man.taken)} are in the snowman`);
      await sleep(900);
      await t.shot(`play-01-snowman-${theme}`);
      // Nothing runs for it once it stands there: only the snow that piles up is drawn, twice a second.
      await t.page.waitForFunction(() => !document.querySelector('canvas.oki').dataset.move, { timeout: 5000 });
      await sleep(1500);
      const { steps } = await state(t);
      await sleep(4000);
      const drawn = (await state(t)).steps - steps;
      assert.ok(drawn >= 4 && drawn <= 11, `${drawn} pictures in four seconds, about 8 expected`);
      await watch(t);
      const { man } = now.play, x = now.origin.x + man.x;
      await t.page.mouse.click(x, now.origin.y - 6);
      await t.page.waitForFunction(() => !document.querySelector('.start-back').__start.state.play.man, { timeout: 3000 });
      await sleep(120);
      await t.shot(`play-01-falls-${theme}`);
      const fell = await t.page.evaluate(() => window.__fell), tall = await t.page.evaluate(() => window.innerHeight);
      assert.ok(fell.length >= 4, `three balls and the snow under them: ${fell.length}`);
      for (const f of fell) assert.ok(f.end >= tall && f.props === 'transform', JSON.stringify(f));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('play: in a side bar he builds only where no word is, and a snowman makes way when the view gets lower', async () => {
    const t = await show({ width: 300, height: 640 });
    await middle(t);
    await amuse(t, 'man');
    await t.page.waitForFunction(() => document.querySelector('.start-back').__start.state.play.man?.done, { timeout: 12_000 });
    await t.page.waitForFunction(() => !document.querySelector('canvas.oki').dataset.move, { timeout: 5000 });
    await t.shot('play-01-snowman-300');
    await t.page.setViewport({ width: 300, height: 360, deviceScaleFactor: 2 });
    await t.page.waitForFunction(() => !document.querySelector('.start-back').__start.state.play.man, { timeout: 5000 });
    await sleep(700);
    await t.shot('play-01-low-view');
    await later(t, 30);
    assert.equal(await t.page.evaluate(() => document.querySelector('.start-back').__start.amuse('man')), undefined);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('play: a snow angel, in front of the drift, then he jumps clear of it, and it breaks with the snow', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show({ theme });
      await middle(t);
      await amuse(t, 'angel');
      const from = await mid(t, '.roamer-hit');
      await t.page.waitForFunction(() => document.querySelector('.roamer-layer.in-snow') && document.querySelector('.start-back').__start.state.play.angel?.k > 0.9, { timeout: 8000 });
      await t.shot(`play-02-lies-${theme}`);
      await t.page.waitForFunction(() => { const p = document.querySelector('.start-back').__start.state.play; return p.angel && !p.busy && document.querySelector('.roamer').dataset.state === 'stand'; }, { timeout: 12_000 });
      assert.ok(Math.abs((await mid(t, '.roamer-hit')).x - from.x) > 45, 'he is beside it');
      assert.equal(await t.page.$('.roamer-layer.in-snow'), null);
      await sleep(900);
      await t.shot(`play-02-angel-${theme}`);
      const s = await state(t), x = s.origin.x + s.play.angel.x;
      await t.page.mouse.click(x - 30, s.origin.y - 6);
      await sleep(200);
      const { whole } = (await state(t)).play.angel;
      assert.ok(whole > 0.2 && whole < 0.8, `a part of it broke off: ${whole}`);
      await t.page.mouse.click(x + 20, s.origin.y - 6);
      await t.page.waitForFunction(() => !(document.querySelector('.start-back').__start.state.play.angel?.whole > 0.3), { timeout: 3000 });
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('play: a snowball flies behind the words and lands in the drift', async () => {
    const t = await show();
    await middle(t);
    await amuse(t, 'throw');
    assert.match(await oki(t, 'move'), /^toss(Left|Right)$/);
    const seen = await t.page.evaluate(async () => {
      const api = document.querySelector('.start-back').__start, out = [], from = performance.now();
      while (performance.now() - from < 4000) {
        const s = api.state, b = s.bits.find((x) => x.thrown);
        if (b) out.push({ x: b.x, up: s.origin.y - b.y });
        await new Promise(requestAnimationFrame);
      }
      return { out, behind: !!document.querySelector('.start-back .snow-fx'), pieces: api.state.pieces };
    });
    assert.ok(seen.out.length > 1, 'it was in the air');
    assert.ok(Math.max(...seen.out.map((b) => b.up)) < 130 && Math.min(...seen.out.map((b) => b.up)) > 0, 'over the drift, not high');
    assert.ok(seen.behind);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('play: a message is sent in the middle of it: he stops, everything falls, and nothing of it is left or runs', async () => {
    for (const [what, wait] of [['man', 2300], ['angel', 1500], ['throw', 900]]) {
      const t = await show();
      await middle(t);
      await amuse(t, what);
      await sleep(wait);
      await watch(t);
      await t.host({ type: 'state', state: { ...fixtures.conversation, livingStart: true, winterLook: true, windowFocused: true, activity: 'busy', avatar: avatar() } });
      await sleep(250);
      assert.doesNotMatch(await oki(t, 'move'), /snowAngel|pack|toss/, `${what}: he has stopped`);
      await t.page.waitForFunction(() => !document.querySelector('.snow-piece, .drift, .sky, .snow-fx, .roamer-layer.in-snow'), { timeout: 6000 });
      const fell = await t.page.evaluate(() => window.__fell), tall = await t.page.evaluate(() => window.innerHeight);
      assert.ok(fell.length > 3);
      for (const f of fell) assert.ok(f.end >= tall, `${what}: ${JSON.stringify(f)}`);
      assert.equal(await t.page.$eval('.roamer', (e) => parseFloat(e.style.getPropertyValue('--on-snow') || '0')), 0);
      await sleep(1500);
      assert.equal((await state(t)).ground, undefined, 'and the ball he was about to throw never flies');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('play: by himself every now and then, but not while there is text, with calm moves, as dots, or over a pause', async () => {
    const quick = (t) => t.page.evaluate(() => (document.getElementById('root').dataset.startPlayMs = '400'));
    // Each time he thinks of something 25 seconds have gone by, but the user was there.
    const busy = (t) => t.page.evaluate(() => {
      window.__moves = [];
      new window.MutationObserver(() => ((m) => m && window.__moves.at(-1) !== m && window.__moves.push(m))(document.querySelector('canvas.oki').dataset.move)).observe(document.querySelector('canvas.oki'), { attributes: true, attributeFilter: ['data-move'] });
      window.__tick = window.setInterval(() => {
        const was = Date.now;
        Date.now = () => was() + 21_000;
        window.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Shift' }));
      }, 700);
    });
    const own = async (t) => (await t.page.evaluate(() => window.__moves)).filter((m) => /snowAngel|pack|toss|hum|bored|juggle|proud|sigh/.test(m));
    const t = await show({ before: quick });
    await busy(t);
    await t.page.waitForFunction(() => window.__moves.some((m) => /snowAngel|pack|toss/.test(m)), { timeout: 40_000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();

    const text = await show({ before: quick });
    await text.page.type('textarea', 'hello');
    await sleep(1800);
    await busy(text);
    await sleep(4000);
    assert.deepEqual(await own(text), [], 'someone is writing');
    await text.page.close();

    const calm = await show({ before: quick, over: { avatar: avatar({ moves: 'subtle' }) } });
    await busy(calm);
    await sleep(5000);
    assert.ok((await own(calm)).every((m) => /hum|bored|proud|sigh/.test(m)), `calm moves only: ${await own(calm)}`);
    await calm.page.close();

    const off = await show({ before: quick, over: { avatar: avatar({ moves: 'off' }) } });
    await busy(off);
    await sleep(3000);
    assert.deepEqual(await own(off), []);
    await off.page.close();

    const dots = await show({ before: quick, over: { avatar: avatar({ style: 'dots' }) } });
    await sleep(2500);
    assert.deepEqual([(await state(dots)).play.man, (await state(dots)).play.angel], [undefined, undefined], 'dots build nothing');
    await dots.page.close();

    const paused = await show({ before: quick });
    await paused.host({ type: 'patch', patch: { windowFocused: false } });
    await busy(paused);
    await sleep(3000);
    assert.deepEqual(await own(paused), [], 'another window is the active one');
    await paused.page.close();
  });

  await test('play: five pats in a row are too many: he turns his back, does not care for more, and comes round', async () => {
    const t = await show({ iso: CLEAR, fall: 0, over: { avatar: avatar({ remarks: true }) } });
    // His hello first: a move turns him round for its time.
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === 'wave', { timeout: 8000 });
    await t.page.waitForFunction(() => !document.querySelector('canvas.oki').dataset.move, { timeout: 8000 });
    const him = await mid(t, '.roamer-hit');
    const pat = () => t.page.$eval('.roamer-hit', (e) => e.click());
    await t.page.mouse.move(him.x, him.y);
    for (let i = 0; i < 4; i++) await pat();
    assert.notEqual(await oki(t, 'turned'), 'true');
    assert.equal(await oki(t, 'reaction'), 'poke');
    await pat();
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.turned === 'true');
    await sleep(1300);
    await t.shot('play-03-sulks');
    // No loop at full speed while he stands there with his back to you.
    const a = Number(await oki(t, 'frames'));
    await sleep(1500);
    const rate = (Number(await oki(t, 'frames')) - a) / 1.5;
    assert.ok(rate < 40, `${rate} pictures a second`);
    // A new message is worth turning round for.
    await t.host({ type: 'state', state: { ...fixtures.conversation, livingStart: true, windowFocused: true, activity: 'busy', avatar: avatar() } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.turned === 'false', { timeout: 3000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('play: three failures in a row in the chat: one small cloud over his own head, once, and never weather', async () => {
    const t = await open('dark', 440, 620);
    const sid = 'ses_cloud', ask = { id: 'u', sessionId: sid, role: 'user', createdAt: Date.now() - 1000, parts: [{ id: 'p', type: 'text', text: 'Run the check' }] };
    const calls = [];
    const push = async (status) => {
      const id = `c${calls.length}`, call = { id, type: 'tool', tool: 'bash', callId: id, status: 'running', input: { command: `./check ${calls.length}` } };
      calls.push(call);
      const send = () => t.host({ type: 'patch', patch: { messages: [ask, { id: 'a', sessionId: sid, role: 'assistant', createdAt: Date.now(), parts: calls.map((c) => ({ ...c })) }] } });
      await send();
      Object.assign(call, status === 'error' ? { status, error: 'Exit code 2' } : { status, output: 'ok' });
      await send();
    };
    await t.host({ type: 'state', state: { ...fixtures.base, sessionId: sid, activity: 'busy', messages: [ask], avatar: avatar() } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.renderer === 'webgl', { timeout: 15_000 });
    await t.page.evaluate(() => {
      window.__moves = [];
      new window.MutationObserver(() => window.__moves.push(document.querySelector('canvas.oki').dataset.move)).observe(document.querySelector('canvas.oki'), { attributes: true, attributeFilter: ['data-move'] });
    });
    const clouds = () => t.page.evaluate(() => window.__moves.filter((m, i, l) => m === 'cry' && l[i - 1] !== 'cry').length);
    await push('error');
    await push('error');
    await sleep(300);
    assert.equal(await clouds(), 0);
    await push('error');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === 'cry', { timeout: 3000 });
    await sleep(1700);
    await t.shot('play-04-cloud');
    assert.equal(await t.page.$('.sky, .says, .start-back .weather'), null, 'his mood, not weather, and no words');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === '', { timeout: 8000 });
    for (let i = 0; i < 3; i++) await push('error');
    await later(t, 10);
    await sleep(600);
    assert.equal(await clouds(), 1, 'once for each streak');
    await push('completed');
    for (let i = 0; i < 3; i++) await push('error');
    await t.page.waitForFunction(() => window.__moves.filter((m, i, l) => m === 'cry' && l[i - 1] !== 'cry').length === 2, { timeout: 12_000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('play: his new moves play in WebGL and in the flat drawing, end, and one that is cut short eases out', async () => {
    const moves = ['snowAngel', 'packLeft', 'packRight', 'tossLeft', 'tossRight', 'cry', 'juggle', 'hum', 'proud', 'sigh', 'bored'];
    for (const renderer of ['webgl', '2d']) {
      const page = await browser.newPage();
      await page.setViewport({ width: 900, height: 640, deviceScaleFactor: 2 });
      const errors = [];
      page.on('pageerror', (e) => errors.push(String(e)));
      await page.goto(`${origin}/test/ui/moves.html${renderer === '2d' ? '?renderer=2d' : ''}`);
      await page.waitForFunction((r) => document.querySelectorAll(`canvas[data-renderer="${r}"]`).length === 16, { timeout: 20_000 }, renderer);
      const at = (seconds) => page.evaluate((n) => { for (let i = 0; i < n; i++) window.__advance(1000 / 30); }, Math.round(seconds * 30));
      await page.evaluate((all) => {
        const h = window.__handles;
        h.forEach((x) => (x.setMood('idle'), x.setWinter(false)));
        all.forEach((m, i) => (m.startsWith('toss') && h[i].setWinter(true), h[i].play(m)));
        h[12].setTurned(true);
      }, moves);
      await at(2);
      const now = await page.$$eval('canvas', (els) => els.map((c) => c.dataset.move ?? ''));
      assert.deepEqual(now.slice(0, 11), moves.map((m) => (m.startsWith('toss') ? '' : m)), 'a throw is over by now');
      assert.equal(await page.$$eval('canvas', (els) => els[12].dataset.turned), 'true');
      await page.screenshot({ path: path.join(outDir, `play-06-moves-${renderer}.png`) });
      // Only the moves that are named are ended.
      await page.evaluate(() => (window.__handles[0].stop(['juggle']), window.__handles[1].stop(['packLeft', 'packRight']), window.__handles[12].setTurned(false)));
      const some = await page.$$eval('canvas', (els) => els.map((c) => c.dataset.move ?? ''));
      assert.deepEqual([some[0], some[1], some[2]], ['snowAngel', '', 'packRight']);
      await at(5);
      assert.ok((await page.$$eval('canvas', (els) => els.map((c) => `${c.dataset.move ?? ''}${c.dataset.reach}`))).every((m) => m === '1'), 'all are over, and the canvas has its size again');
      assert.deepEqual(errors, []);
      await page.evaluate(() => window.__handles.forEach((h) => h.dispose()));
      await page.close();
    }
  });

  await test('play: the meme lines have one switch, off at first, beside his remarks, and go with them', async () => {
    const t = await open('dark', 400, 760);
    await t.host({ type: 'state', state: { ...fixtures.base, avatar: avatar({ remarks: true }) } });
    await menuRow(t, 'personalize');
    const row = '.cmd-menu [data-row="avatar-memes"]';
    await t.page.waitForSelector(row);
    assert.equal(await t.page.$eval(`${row}`, (e) => (e.querySelector('[role="switch"]') ?? e).getAttribute('aria-checked')), 'false');
    await t.page.$eval(row, (e) => e.scrollIntoView({ block: 'center' }));
    await t.shot('play-05-meme-switch');
    await t.page.$eval(row, (e) => e.click());
    assert.deepEqual((await t.posted('setAvatar')).at(-1), { type: 'setAvatar', memes: true });
    await t.host({ type: 'patch', patch: { avatar: avatar({ remarks: false, memes: true }) } });
    await t.page.waitForFunction((r) => !document.querySelector(r), {}, row);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
