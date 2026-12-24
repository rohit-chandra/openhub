// Reply timing in the info card, the report of the first painted text, and a turn whose changes
// are not tracked. Screenshots are prefixed `r-`.

export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' };
  const usage = { input: 1200, output: 300, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.01 };
  const text = 'The client retries on timeouts and on server errors. It waits one, two, then four seconds, and stops after three tries. A refused upload (a 4xx answer) is not tried again. There is a test for each case, and the old ones still pass.';
  const chat = (over = {}) => ({
    ...fixtures.base,
    sessionId: 'ses_r',
    model,
    messages: [
      { id: 'ru1', sessionId: 'ses_r', role: 'user', createdAt: now - 120_000, parts: [{ id: 'ru1p', type: 'text', text: 'Add retry to the upload client' }] },
      { id: 'ra1', sessionId: 'ses_r', role: 'assistant', createdAt: now - 110_000, completedAt: now - 20_000, model, usage, parts: [{ id: 'ra1p', type: 'text', text }] },
    ],
    ...over,
  });
  const inside = (t, sel) => t.page.$eval(sel, (el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= document.documentElement.clientWidth && document.documentElement.scrollWidth <= document.documentElement.clientWidth; });

  await test('reply timing: the info card shows where the time went, in one sentence and four rows', async () => {
    for (const [theme, width] of [['dark', 480], ['light', 300]]) {
      const t = await open(theme, width, 640);
      await t.host({ type: 'state', state: chat({ replyTimings: [{ ids: ['x', 'ra1'], stages: { checks: 9, snapshot: 1540, engine: 2900, show: 60 } }] }) });
      await t.page.waitForSelector('.reply-stages');
      assert.deepEqual(await t.page.$$eval('.reply-stage', (els) => els.map((e) => [...e.children].map((c) => c.textContent).filter(Boolean).join(' '))), ['Checks 9 ms', 'File snapshot 1.5 s', 'Engine and model 2.9 s', 'Showing the text 60 ms']);
      assert.equal(await t.text('.reply-stages .meta-note'), 'The snapshot held this message for 1.5 s. It is prepared ahead from the next one.');
      await t.page.hover('.reply-info .msg-action');
      await t.page.waitForFunction(() => getComputedStyle(document.querySelector('.reply-info-card')).opacity === '1');
      assert.ok(await inside(t, '.reply-info-card'), `the card fits at ${width} px`);
      await t.shot(`r-01-timing-${theme}-${width}`);
      // A reply this window did not time has the card without the rows.
      await t.host({ type: 'patch', patch: { replyTimings: [] } });
      await t.page.waitForFunction(() => !document.querySelector('.reply-stages'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('reply timing: the chat says once when it painted the first text of a reply', async () => {
    const t = await open('dark', 480, 640);
    const messages = chat().messages.slice(0, 1).concat({ id: 'ra2', sessionId: 'ses_r', role: 'assistant', createdAt: now, model, parts: [] });
    await t.host({ type: 'state', state: chat({ messages, activity: 'busy' }) });
    await sleep(200);
    assert.deepEqual(await t.posted('replyShown'), []);
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_r', messageId: 'ra2', part: { id: 'ra2p', type: 'text', text: 'It retries ' } } });
    await t.page.waitForFunction(() => document.querySelector('[data-message-id="ra2"] .md')?.textContent.trim());
    for (const delta of ['on timeouts ', 'and on server errors.']) {
      await t.host({ type: 'event', event: { type: 'part.delta', sessionId: 'ses_r', messageId: 'ra2', partId: 'ra2p', delta } });
      await sleep(120);
    }
    const said = await t.posted('replyShown');
    assert.deepEqual(said.map((m) => m.messageId), ['ra2']);
    await t.page.close();
  });

  await test('changes: a turn that is not tracked says so, offers no Undo and opens Source Control', async () => {
    for (const [theme, width] of [['dark', 480], ['light', 300]]) {
      const t = await open(theme, width, 640);
      const changes = (untracked) => ({ turns: [{ turnId: 'ru1', files: [], review: {}, at: now, untracked }], session: [] });
      await t.host({ type: 'state', state: chat({ changes: changes('git') }) });
      await t.page.waitForSelector('.untracked');
      assert.equal(await t.text('.untracked'), 'Changes not tracked for this turnSource Control');
      assert.ok((await t.page.$eval('.untracked', (e) => e.offsetHeight)) < 72, 'one line, two in a narrow view');
      await t.page.click('.untracked .small-fold');
      assert.equal(await t.text('.untracked .small-detail'), 'The agent began before the snapshot was ready, so Undo could remove the wrong lines. Git still shows every change.');
      assert.ok(await inside(t, '.untracked'));
      await t.shot(`r-02-untracked-${theme}-${width}`);
      await t.page.click('.untracked .btn');
      assert.deepEqual(await t.posted('openSourceControl'), [{ type: 'openSourceControl' }]);
      // A folder without git: nothing to open, and no promise that git shows it.
      await t.host({ type: 'patch', patch: { changes: changes('folder') } });
      await t.page.waitForFunction(() => !document.querySelector('.untracked .btn'));
      assert.doesNotMatch(await t.text('.untracked'), /Git/);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });
}
