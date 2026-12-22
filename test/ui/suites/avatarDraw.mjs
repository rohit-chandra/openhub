// Agent Smith draws only while he can be seen.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const frames = (t) => t.page.$eval('canvas.oki', (c) => Number(c.dataset.frames || 0));
  const ready = async (t, patch = {}) => {
    await t.host({ type: 'state', state: { ...fixtures.conversation, avatar: { enabled: true, style: 'buddy', moves: 'all' }, activity: 'idle', ...patch } });
    await t.page.waitForFunction(() => Number(document.querySelector('canvas.oki')?.dataset.frames) > 5, { timeout: 20_000 });
  };

  await test('companion drawing: stops while a panel covers him, and goes on when it closes', async () => {
    const t = await open();
    await ready(t);
    await t.host({ type: 'patch', patch: { panel: { name: 'bookmarks', nonce: 9101 } } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.loop === 'off');
    const n = await frames(t);
    await sleep(500);
    assert.equal(await frames(t), n);
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction((from) => Number(document.querySelector('canvas.oki').dataset.frames) > from + 5, {}, n);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
