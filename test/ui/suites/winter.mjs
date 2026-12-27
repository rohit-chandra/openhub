// The winter look: Agent Smith's outfit and moves, with one switch, on its days and while it snows.
// The scenes themselves are in startScene.mjs. Screenshots are prefixed `win-`.
import { narrow } from '../narrow.mjs';

export default async function ({ test, open, sleep, assert, fixtures, menuRow }) {
  const day = (t, iso) => t.page.evaluate((ms) => ((from) => (Date.now = () => ms + performance.now() - from))(performance.now()), new Date(iso).getTime());
  const start = (over = {}) => ({ ...fixtures.base, winterLook: true, messages: [], sessionId: undefined, avatar: { enabled: true, style: 'buddy', moves: 'all' }, ...over });
  const dressed = (t) => t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.winter === 'true', { timeout: 20_000 });

  await test('winter: the switch is for his outfit alone, and it comes with snow at any time of the year', async () => {
    const t = await open('light', 700, 620);
    await day(t, '2026-12-25T12:00:00');
    await t.host({ type: 'state', state: start({ livingStart: true }) });
    await t.page.waitForSelector('.sky.snow');
    await dressed(t);
    await menuRow(t, 'personalize');
    await menuRow(t, 'winter');
    assert.deepEqual((await t.posted('winterLook')).at(-1), { type: 'winterLook', on: false });
    await t.host({ type: 'patch', patch: { winterLook: false } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.winter === 'false');
    assert.ok(await t.page.$('.sky.snow'), 'it snows on');
    // In July: with snow he is dressed for it, without it he is not, and the switch is there only when it does something.
    await day(t, '2027-07-01T12:00:00');
    await t.host({ type: 'patch', patch: { winterLook: true } });
    await dressed(t);
    assert.ok(await t.page.$('.cmd-menu [data-row="winter"]'));
    await t.host({ type: 'patch', patch: { weather: { all: 'clear', engines: {}, random: false } } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.winter === 'false' && !document.querySelector('.cmd-menu [data-row="winter"]'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('winter: his winter moves play in the chat', async () => {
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
    await t.page.waitForFunction(() => ['caneDance', 'juggle'].includes(document.querySelector('canvas.oki').dataset.move), { timeout: 4000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
