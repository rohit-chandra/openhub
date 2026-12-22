// The last chat is on screen while its engine starts (mock "Your last chat, at once").
export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const chat = {
    ...fixtures.base,
    sessionId: 'ses_1',
    loading: true,
    engines: fixtures.base.engines.map((e) => (e.engine === 'opencode' ? { engine: 'opencode', state: 'starting', detail: 'Starting opencode…' } : e)),
    messages: [
      { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: now - 60_000, parts: [{ id: 'u1p', type: 'text', text: 'Does it back off between tries?' }] },
      { id: 'a1', sessionId: 'ses_1', role: 'assistant', createdAt: now - 59_000, completedAt: now - 50_000, parts: [{ id: 'a1p', type: 'text', text: 'Yes. It waits 1, 2, then 4 seconds, and stops after three tries.' }] },
    ],
  };
  const queued = { id: 'later_1', engine: 'opencode', sessionId: 'ses_1', text: 'And on a 429?', attachments: [], sendAt: now, createdAt: now, queued: true };

  await test('start: the last chat can be read and typed in while the engine starts, also 300 px wide', async () => {
    const t = await open();
    await t.page.setViewport({ width: 300, height: 640 });
    await t.host({ type: 'state', state: chat });
    await sleep(200);
    assert.equal(await t.page.$eval('.starting-note', (e) => e.textContent.trim()), 'opencode is starting');
    assert.equal(await t.page.$('.status-line'), null);
    const note = await t.page.$eval('.starting-note', (e) => [e.getBoundingClientRect().right, document.querySelector('.history-btn').getBoundingClientRect().left, document.querySelector('.new-anchor').getBoundingClientRect().right]);
    assert.ok(note[0] <= note[1] && note[2] <= 294, `the top bar fits (${note})`);
    // The unsent draft of this chat is asked for at once, so typing never meets a late one.
    assert.ok((await t.posted()).some((m) => m.type === 'draftLoad' && m.key === 'opencode:ses_1'));
    await t.page.type('.composer textarea', 'And on a 429?');
    await t.page.keyboard.press('Enter');
    assert.ok((await t.posted()).some((m) => m.type === 'send' && m.text === 'And on a 429?'));
    await t.host({ type: 'patch', patch: { scheduled: [queued] } });
    await sleep(150);
    assert.match(await t.page.$eval('.queue-hint', (e) => e.textContent), /goes when opencode is ready/);
    await t.shot('s-start-last-chat-300');
    await t.page.setViewport({ width: 480, height: 560, deviceScaleFactor: 2 });
    await sleep(550);
    await t.shot('s-start-last-chat-480');
    await t.page.setViewport({ width: 300, height: 640 });
    await sleep(150);
    const top = await t.page.$eval('.messages', (e) => e.scrollTop);
    await t.host({ type: 'patch', patch: { messages: chat.messages.map((m) => ({ ...m })) } });
    await t.host({ type: 'patch', patch: { loading: false, engines: fixtures.base.engines } });
    await sleep(150);
    assert.equal(await t.page.$('.starting-note'), null);
    assert.equal(await t.page.$eval('.messages', (e) => e.scrollTop), top);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
