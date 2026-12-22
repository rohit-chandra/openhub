// A long conversation is drawn from its end; older messages come in as the reader scrolls up.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const { conversation } = fixtures;
  const sid = 'ses_1';
  /** `n` questions with their answers; the first and one in the middle hold words nothing else has. */
  const long = (n) => {
    const messages = [];
    for (let i = 0; i < n; i++) {
      const extra = i === 0 ? ' The word zebra is here.' : i === 60 ? ' Another **zebra** in the middle.' : '';
      messages.push({ id: `u${i}`, sessionId: sid, role: 'user', createdAt: 1000 + i * 10, parts: [{ id: `up${i}`, type: 'text', text: `Question ${i + 1}` }] });
      messages.push({ id: `a${i}`, sessionId: sid, role: 'assistant', createdAt: 1005 + i * 10, completedAt: 1006 + i * 10, parts: [{ id: `ap${i}`, type: 'text', text: `Answer ${i + 1}, with enough words in it to wrap over a couple of lines in a narrow side bar.${'\n\nAnd one more paragraph.'.repeat(i % 4)}${extra}` }] });
    }
    return messages;
  };
  const live = { id: 'live', sessionId: sid, role: 'assistant', createdAt: 900_000, parts: [{ id: 'lp', type: 'text', text: 'Start. ' }] };
  const openLong = async (n, patch = {}) => {
    const t = await open('dark', 420, 640);
    await t.host({ type: 'state', state: { ...conversation, bookmarks: [], avatar: { enabled: false, style: 'buddy' }, messages: long(n), ...patch } });
    await t.page.waitForSelector('.messages');
    return t;
  };
  const drawn = (t) => t.page.$$eval('.msg', (els) => els.length);
  const gap = (t) => t.page.$eval('.messages', (el) => Math.round(el.scrollHeight - el.scrollTop - el.clientHeight));
  const inView = (t, id) =>
    t.page.evaluate((m) => {
      const r = document.querySelector(`[data-message-id="${m}"]`)?.getBoundingClientRect();
      const box = document.querySelector('.messages').getBoundingClientRect();
      return !!r && r.bottom > box.top && r.top < box.bottom;
    }, id);

  await test('older messages: a long chat opens at its end, and scrolling up adds the rest without a jump', async () => {
    const t = await openLong(150);
    assert.ok(await t.page.$('[data-message-id="a149"]'));
    assert.ok((await drawn(t)) < 140, `only the end is drawn (${await drawn(t)} of 300)`);
    assert.ok((await gap(t)) <= 2, 'opens at the end');
    const box = await (await t.page.$('.messages')).boundingBox();
    await t.page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    // Each turn of the wheel moves what is on screen by that much and nothing else, also when older messages come in above.
    let grew = 0;
    let steps = 0;
    for (; steps < 400; steps++) {
      const before = await t.page.evaluate(() => {
        const list = document.querySelector('.messages');
        const at = document.elementFromPoint(200, list.getBoundingClientRect().top + 200)?.closest('.msg') ?? document.querySelector('.msg');
        window.__mark = at;
        return { top: at.getBoundingClientRect().top, n: document.querySelectorAll('.msg').length, scroll: list.scrollTop };
      });
      if (before.scroll <= 0) break;
      await t.page.mouse.wheel({ deltaY: -400 });
      await t.page.evaluate(async () => {
        const read = () => window.__mark.getBoundingClientRect().top;
        for (let same = 0, last = read(); same < 4; ) {
          await new Promise((r) => requestAnimationFrame(r));
          same = read() === last ? same + 1 : 0;
          last = read();
        }
      });
      const after = await t.page.evaluate(() => ({ top: window.__mark.getBoundingClientRect().top, n: document.querySelectorAll('.msg').length }));
      const moved = after.top - before.top;
      if (before.scroll > 400) assert.ok(Math.abs(moved - 400) <= 1, `moved by ${moved} px at ${before.scroll} (${before.n} to ${after.n} messages)`);
      if (after.n > before.n) grew++;
    }
    assert.ok(grew >= 5, `older messages came in on the way (${grew} times)`);
    assert.equal(await drawn(t), 300);
    assert.ok(await inView(t, 'u0'), 'the first message can be reached');
    // Latest goes back to the end, and a reply is followed from there.
    await t.page.click('.jump');
    await t.page.waitForFunction(() => {
      const el = document.querySelector('.messages');
      return el.scrollHeight - el.scrollTop - el.clientHeight <= 2;
    });
    // Another session opens at its end again.
    await t.host({ type: 'patch', patch: { sessionId: 'ses_2', messages: long(150).map((m) => ({ ...m, sessionId: 'ses_2', id: `x${m.id}` })) } });
    assert.ok((await drawn(t)) < 140);
    assert.ok((await gap(t)) <= 2);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('older messages: a page put before the first one leaves the reader where they are', async () => {
    const all = long(150);
    const t = await openLong(150, { messages: all.slice(240) });
    assert.equal(await drawn(t), 60);
    const where = () => t.page.$eval('[data-message-id="a149"]', (el) => Math.round(el.getBoundingClientRect().top));
    const at = await where();
    await t.host({ type: 'patch', patch: { messages: all } });
    await sleep(100);
    assert.equal(await where(), at);
    assert.ok((await drawn(t)) < 200, `the older page is not drawn all at once (${await drawn(t)})`);
    await t.page.keyboard.press('Home');
    await t.page.waitForSelector('[data-message-id="u0"]');
    assert.equal(await drawn(t), 300);
    await t.page.close();
  });

  await test('older messages: a bookmark far up is drawn and stays in view while a reply streams', async () => {
    const t = await openLong(150, { bookmarks: ['a3'], activity: 'busy' });
    await t.host({ type: 'patch', patch: { messages: [...long(150), live] } });
    assert.equal(await t.page.$('[data-message-id="a3"]'), null);
    await t.host({ type: 'patch', patch: { panel: { name: 'bookmarks', nonce: 9001 } } });
    await t.page.waitForSelector('.bookmark-row .row-main');
    await t.page.click('.bookmark-row .row-main');
    await t.page.waitForSelector('[data-message-id="a3"]');
    for (let i = 0; i < 5; i++) {
      await t.host({ type: 'event', event: { type: 'part.delta', sessionId: sid, messageId: 'live', partId: 'lp', delta: 'More of the reply.\n\n' } });
      await sleep(60);
    }
    assert.ok(await inView(t, 'a3'), 'the bookmarked reply is on screen');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('older messages: search finds what is not drawn yet, and select all takes the whole conversation', async () => {
    const t = await openLong(150);
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('KeyF');
    await t.page.keyboard.up('Control');
    await t.page.waitForSelector('.find-input');
    await t.page.type('.find-input', 'zebra');
    await t.page.waitForFunction(() => document.querySelector('.find-count')?.textContent === '1 of 2');
    await sleep(120);
    assert.ok(await inView(t, 'a0'), 'the first match is shown');
    await t.page.keyboard.press('Enter');
    await sleep(120);
    assert.equal(await t.page.$eval('.find-count', (e) => e.textContent), '2 of 2');
    assert.ok(await inView(t, 'a60'));
    await t.page.close();

    const u = await openLong(150);
    await u.page.evaluate(() => document.activeElement?.blur());
    await u.page.keyboard.down('Control');
    await u.page.keyboard.press('KeyA');
    await u.page.keyboard.up('Control');
    const picked = await u.page.evaluate(() => window.getSelection().toString());
    assert.match(picked, /The word zebra is here/);
    assert.match(picked, /Answer 150/);
    await u.page.close();
  });

  await test('older messages: the agent map goes to an agent far above the end', async () => {
    const agent = { id: 'ag', type: 'tool', tool: 'task', callId: 'cag', status: 'completed', startedAt: 1, endedAt: 2, title: 'Look around', input: {}, output: 'Done', sub: { status: 'completed', description: 'Look around', prompt: 'Look', result: 'All fine' } };
    const notes = Array.from({ length: 120 }, (_, i) => ({ id: `local_${i}`, sessionId: sid, role: 'assistant', createdAt: 800_000 + i, completedAt: 800_000 + i, parts: [{ id: `ln${i}`, type: 'text', text: `Note ${i}` }] }));
    const t = await openLong(3, { messages: [...long(3), { id: 'ask', sessionId: sid, role: 'user', createdAt: 700_000, parts: [{ id: 'askp', type: 'text', text: 'Go' }] }, { id: 'work', sessionId: sid, role: 'assistant', createdAt: 700_001, completedAt: 700_002, parts: [agent] }, ...notes] });
    assert.equal(await t.page.$('[data-part="ag"]'), null);
    await t.host({ type: 'patch', patch: { panel: { name: 'agents', nonce: 9002 } } });
    await t.page.waitForSelector('.agent-map-row, .agent-row, .agent-node');
    await t.page.evaluate(() => (document.querySelector('.agent-detail') ? undefined : document.querySelector('.agent-map-row, .agent-row, .agent-node').click()));
    await sleep(100);
    await t.page.evaluate(() => [...document.querySelectorAll('.agent-detail button')].find((b) => /in (the )?chat/i.test(b.textContent)).click());
    await sleep(200);
    assert.ok(await inView(t, 'work'));
    await t.page.close();
  });
}
