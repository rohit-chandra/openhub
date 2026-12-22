// A reply being written redraws the reply, not the message box, the panels or the older messages.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const sid = 'ses_1';
  const noAvatar = { enabled: false, style: 'buddy' };

  await test('redraws: a streamed reply leaves the message box alone, and it still follows its own data', async () => {
    const t = await open('dark', 420, 640);
    const live = { id: 'live', sessionId: sid, role: 'assistant', createdAt: Date.now(), parts: [{ id: 'lp', type: 'text', text: '' }] };
    await t.host({ type: 'state', state: { ...fixtures.conversation, avatar: noAvatar, activity: 'busy', messages: [...fixtures.conversation.messages, live] } });
    await t.page.waitForSelector('textarea');
    const words = async (n) => {
      for (let i = 0; i < n; i++) await t.host({ type: 'event', event: { type: 'part.delta', sessionId: sid, messageId: 'live', partId: 'lp', delta: `word${i} ` } });
      await sleep(300);
    };
    await words(3);
    // Handed over inside the page, so the list can count how often the message box goes through it.
    await t.page.evaluate(() => {
      window.__box = 0;
      const providers = [];
      Object.defineProperty(providers, 'some', { value: (f) => (window.__box++, Array.prototype.some.call([], f)) });
      window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'patch', patch: { providers, model: null } } }));
    });
    await sleep(200);
    const before = await t.page.evaluate(() => window.__box);
    assert.ok(before > 0, 'the message box was drawn for its new data');
    await words(10);
    const after = await t.page.evaluate(() => window.__box);
    assert.ok(after - before <= 2, `the message box was drawn ${after - before} times for 10 words`);
    assert.match(await t.page.$eval('[data-message-id="live"]', (el) => el.textContent), /word9/);
    // Its own data still reaches it at once.
    await t.host({ type: 'patch', patch: { approvals: 'auto' } });
    assert.equal(await t.text('.options-btn'), 'Auto');
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    assert.equal(await t.page.$('.send.stop'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('redraws: code being written is coloured line by line and ends up as a finished reply shows it', async () => {
    const t = await open('dark', 420, 640);
    const code = '```ts\n' + Array.from({ length: 120 }, (_, i) => `const value${i} = compute(${i}, 'text'); // line ${i}`).join('\n') + '\n```';
    const plain = 'Plain text in a fence:\n\n```\nno language here\nsecond line\n```\n\nEnd.';
    const mk = (id, value, done) => ({ id, sessionId: sid, role: 'assistant', createdAt: done ? 10 : 20, ...(done ? { completedAt: 11 } : {}), parts: [{ id: `${id}p`, type: 'text', text: value }] });
    for (const [n, whole] of [`Here it is:\n\n${code}\n\nDone.`, plain].entries()) {
      const ids = { ref: `ref${n}`, live: `live${n}` };
      await t.host({ type: 'state', state: { ...fixtures.conversation, avatar: noAvatar, activity: 'busy', messages: [mk(ids.ref, whole, true), { id: `u${n}`, sessionId: sid, role: 'user', createdAt: 12, parts: [{ id: `up${n}`, type: 'text', text: 'Go' }] }, mk(ids.live, '', false)] } });
      let halfway;
      const size = n === 0 ? 97 : 7;
      for (let i = 0; i < whole.length; i += size) {
        await t.host({ type: 'event', event: { type: 'part.delta', sessionId: sid, messageId: ids.live, partId: `${ids.live}p`, delta: whole.slice(i, i + size) } });
        if (n === 0 && !halfway && i > whole.length / 2) {
          await sleep(400);
          halfway = await t.page.evaluate((id) => {
            const el = document.querySelector(`[data-message-id="${id}"] pre > code`);
            return { colours: el.querySelectorAll('.hljs-keyword').length, lines: el.textContent.split('\n').length, text: el.textContent };
          }, ids.live);
        }
      }
      await t.host({ type: 'patch', patch: { activity: 'idle' } });
      await t.page.waitForFunction((a, b) => document.querySelector(`[data-message-id="${a}"] .md`)?.innerHTML === document.querySelector(`[data-message-id="${b}"] .md`)?.innerHTML, { timeout: 4000 }, ids.live, ids.ref);
      if (halfway) {
        assert.ok(halfway.lines > 20 && halfway.colours >= halfway.lines * 0.9, `finished lines are coloured (${halfway.colours} of ${halfway.lines})`);
        assert.ok(code.slice(6).startsWith(halfway.text), 'nothing of the code is missing or doubled');
      }
    }
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('redraws: the first words of a reply show in the frame they arrive in; an @ search waits for a pause', async () => {
    const t = await open('dark', 420, 640);
    await t.host({ type: 'state', state: { ...fixtures.conversation, avatar: noAvatar, activity: 'busy', messages: [...fixtures.conversation.messages, { id: 'live', sessionId: sid, role: 'assistant', createdAt: Date.now(), parts: [] }] } });
    const first = await t.page.evaluate(async () => {
      const part = { id: 'lp', type: 'text', text: 'The tests pass now, and here is what was wrong with them before the change was made.' };
      window.dispatchEvent(new window.MessageEvent('message', { data: { type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'live', part } } }));
      // The frame that draws it, then the end of that frame.
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));
      return document.querySelector('[data-message-id="live"] .md')?.textContent ?? '';
    });
    assert.match(first, /^The tests pass now/, `first frame: "${first}"`);
    assert.ok(first.length <= 60, `about a line at once (${first.length})`);
    await t.page.focus('textarea');
    await t.clearPosted();
    await t.page.keyboard.type('see @usage', { delay: 15 });
    await sleep(400);
    assert.deepEqual((await t.posted('searchFiles')).map((m) => m.query), ['', 'usage']);
    await t.page.close();
  });
}
