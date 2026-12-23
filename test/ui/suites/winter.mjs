// The winter look: snow behind the empty start screen, Agent Smith's outfit and moves, one switch,
// and only on its days. Screenshots are prefixed `win-`.
import { narrow } from '../narrow.mjs';

export default async function ({ test, open, sleep, assert, fixtures }) {
  const day = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const start = (over = {}) => ({ ...fixtures.base, winterLook: true, messages: [], sessionId: undefined, avatar: { enabled: true, style: 'buddy', moves: 'all' }, ...over });
  const canvas = (t, fn) => t.page.$eval('canvas.oki', fn);
  const dressed = (t) => t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.winter === 'true', { timeout: 20_000 });

  await test('winter: snow on the empty start screen only, behind it, and gone with the first message', async () => {
    const t = await open('dark', 1100, 640);
    await day(t, '2026-12-25T12:00:00');
    await t.host({ type: 'state', state: start() });
    await t.page.waitForSelector('.snow');
    await dressed(t);
    await sleep(1800);
    await t.shot('win-01-start-dark');
    // The gallery's picture: the same in a side bar.
    await narrow(t, 600, 'win-01-start-dark-440');
    const first = await t.page.evaluate(() => {
      const s = document.querySelector('.snow');
      const box = document.querySelector('.input-box').getBoundingClientRect();
      return { events: getComputedStyle(s).pointerEvents, bottom: s.getBoundingClientRect().bottom <= box.top, before: !!(s.compareDocumentPosition(document.querySelector('.welcome')) & 4), hidden: s.getAttribute('aria-hidden'), mask: getComputedStyle(s.querySelector('.far')).maskImage.startsWith('url('), y: new window.DOMMatrix(getComputedStyle(s.querySelector('.far')).transform).m42 };
    });
    assert.deepEqual({ ...first, y: 0 }, { events: 'none', bottom: true, before: true, hidden: 'true', mask: true, y: 0 });
    // It moves by itself: no script of ours asks for a frame for it.
    await sleep(400);
    assert.ok((await t.page.$eval('.snow .far', (el) => new window.DOMMatrix(getComputedStyle(el).transform).m42)) > first.y);
    await t.host({ type: 'state', state: { ...fixtures.conversation, winterLook: true } });
    await t.page.waitForFunction(() => !document.querySelector('.snow') && !!document.querySelector('.msg'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('winter: the switch turns the snow and the outfit off together, and outside its days neither is there', async () => {
    const t = await open('light', 700, 560);
    await day(t, '2027-02-28T23:30:00');
    await t.host({ type: 'state', state: start() });
    await t.page.waitForSelector('.snow');
    await dressed(t);
    await t.page.click('.slash-btn');
    await t.page.waitForSelector('.cmd-menu [data-row="winter"]');
    await t.page.$eval('.cmd-menu [data-row="winter"]', (el) => el.click());
    assert.deepEqual((await t.posted('winterLook')).at(-1), { type: 'winterLook', on: false });
    await t.host({ type: 'patch', patch: { winterLook: false } });
    await t.page.waitForFunction(() => !document.querySelector('.snow') && document.querySelector('canvas.oki').dataset.winter === 'false');
    await day(t, '2027-03-01T00:30:00');
    await t.host({ type: 'patch', patch: { winterLook: true } });
    await sleep(300);
    assert.equal(await t.page.$('.snow'), null);
    assert.equal(await canvas(t, (c) => c.dataset.winter), 'false');
    assert.equal(await t.page.$('.cmd-menu [data-row="winter"]'), null, 'no switch for something that does not show');
    await t.page.close();
  });

  await test('winter: his winter moves play in the chat, and with reduced motion there is neither snow nor a move', async () => {
    const t = await open('dark', 700, 560);
    await day(t, '2026-12-25T12:00:00');
    await t.host({ type: 'state', state: { ...fixtures.conversation, winterLook: true, activity: 'idle', avatar: { enabled: true, style: 'buddy', moves: 'all' } } });
    await dressed(t);
    // The date jumped ahead, so he sleeps: a key press wakes him.
    await t.page.focus('textarea');
    await t.page.keyboard.press('Shift');
    await t.host({ type: 'patch', patch: { canRetry: false, loading: false } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.mood !== 'sleepy');
    await sleep(1700);
    await t.host({ type: 'patch', patch: { background: { tasks: [{ id: 't', kind: 'command', label: 'npm test', command: 'npm test', startedAt: Date.parse('2026-12-25T11:59:20'), canStop: true }] } } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === 'cocoa');
    await sleep(700);
    await t.shot('win-02-cocoa-dark');
    // The gallery's picture: the same in a side bar.
    await narrow(t, 340, 'win-02-cocoa-dark-440');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === '', { timeout: 8000 });
    await sleep(500);
    const box = await t.page.$eval('.roamer-hit', (el) => ((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(el.getBoundingClientRect()));
    await t.page.mouse.click(box.x, box.y, { count: 2 });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.move === 'caneDance', { timeout: 4000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await t.host({ type: 'state', state: start() });
    await t.page.waitForSelector('.welcome');
    assert.equal(await t.page.$eval('.snow', (el) => getComputedStyle(el).display).catch(() => 'none'), 'none');
    await t.page.close();
  });
}
