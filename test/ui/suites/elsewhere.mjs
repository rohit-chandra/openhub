// A session that a terminal has open too: the card over the message box and the line of a copy. Screenshots: el-*.
const now = Date.now();
const usage = { input: 900, output: 120, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.004 };
const step = (id, tool, title) => ({ id, type: 'tool', tool, callId: id, status: 'completed', title, input: {}, output: 'ok', startedAt: now - 50_000, endedAt: now - 49_000 });
const ENGINES = {
  codex: { ref: { providerId: 'codex', modelId: 'gpt-6.3' }, name: 'GPT-6.3', provider: 'Codex' },
  'claude-code': { ref: { providerId: 'claude-code', modelId: 'claude-opus-5-6' }, name: 'Opus 5.6', provider: 'Claude Code' },
  opencode: { ref: { providerId: 'anthropic', modelId: 'claude-sonnet-5-6' }, name: 'Claude Sonnet 5.6', provider: 'Anthropic' },
};

export default async function ({ test, open, sleep, assert, fixtures }) {
  const chat = (engine, extra = {}) => {
    const { ref, name, provider } = ENGINES[engine];
    return {
      ...fixtures.base,
      engine,
      engines: fixtures.base.engines.map((e) => (e.engine === engine ? { engine, state: 'ready', version: '1' } : e)),
      capabilities: { ...fixtures.base.capabilities, agents: false },
      agents: [],
      agent: undefined,
      mcp: [],
      sessionId: 's1',
      sessions: [{ id: 's1', engine, title: 'Speed up the auth middleware', createdAt: now - 9e5, updatedAt: now }],
      model: ref,
      providers: [{ id: ref.providerId, name: provider, connected: true, models: [{ ...ref, name, contextWindow: 1_000_000 }] }],
      messages: [
        { id: 'u1', sessionId: 's1', role: 'user', createdAt: now - 60_000, parts: [{ id: 'up', type: 'text', text: 'Why is every request so slow after the auth change?' }] },
        { id: 'a1', sessionId: 's1', role: 'assistant', createdAt: now - 59_000, completedAt: now - 40_000, model: ref, usage, parts: [step('t1', 'Read', 'src/middleware/auth.ts'), step('t2', 'Edit', 'src/middleware/auth.ts'), { id: 'x', type: 'text', text: '`verify()` ran on every request. I cached the decoded claims on `req.auth` and skipped the health check. `/api/users` went from 41 ms to 12 ms.' }] },
      ],
      ...extra,
    };
  };
  const at = (state, more = {}) => ({ elsewhere: { sessions: [{ sessionId: 's1', state, ...more }], closed: [], copied: undefined } });
  const show = async (state, theme = 'dark', width = 400, height = 720) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state });
    await sleep(400);
    return t;
  };
  const buttons = (t) => t.page.$$eval('.elsewhere :is(.btn, .small-link)', (b) => b.map((x) => x.textContent));
  const press = (t, label) => t.page.$$eval('.elsewhere :is(.btn, .small-link)', (b, l) => b.find((x) => x.textContent === l).click(), label);
  const type = async (t, text) => {
    await t.page.click('.composer textarea');
    await t.page.keyboard.type(text);
    await sleep(100);
  };
  const box = (t) => t.page.$eval('.composer textarea', (el) => el.value);
  /** Every button can be read and clicked: nothing of the page (Agent Smith too) lies over it. */
  const clear = (t) =>
    t.page.$$eval('.elsewhere button', (list) =>
      list.filter((b) => {
        const r = b.getBoundingClientRect();
        const ends = [[r.left + 3, r.top + 3], [r.right - 3, r.top + 3], [r.left + 3, r.bottom - 3], [r.right - 3, r.bottom - 3], [(r.left + r.right) / 2, (r.top + r.bottom) / 2]];
        return ends.some(([x, y]) => !b.contains(document.elementFromPoint(x, y)));
      }).map((b) => b.textContent || b.title),
    );
  const done = async (t) => {
    assert.ok(await t.page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'nothing sticks out');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  };

  for (const theme of ['dark', 'light']) {
    await test(`elsewhere: Codex did not take the message, ${theme}`, async () => {
      const t = await show(chat('codex', at('held')), theme);
      assert.deepEqual(await buttons(t), ['Use a copy'], 'nothing to send: nothing to send later');
      await t.host({ type: 'insertText', text: 'Also add a test for the 401 case' });
      await sleep(100);
      assert.match(await t.text('.elsewhere'), /Not sent: open in a terminal.*Your message is still in the box\./s);
      assert.deepEqual(await buttons(t), ['Send when free', 'Use a copy']);
      assert.deepEqual(await clear(t), []);
      await t.shot(`el-codex-held-${theme}`);
      await t.clearPosted();
      await press(t, 'Send when free');
      const [msg] = await t.posted('schedule');
      assert.equal(msg.text, 'Also add a test for the 401 case');
      assert.ok(msg.at <= Date.now());
      assert.equal(await box(t), '');
      await done(t);
    });
  }

  await test('elsewhere: a waiting message, "Use a copy" and closing the card', async () => {
    const queued = { id: 'q1', engine: 'codex', sessionId: 's1', text: 'Also add a test', attachments: [], sendAt: now - 1000, createdAt: now - 1000, queued: true };
    const t = await show(chat('codex', { ...at('held'), scheduled: [queued] }));
    assert.match(await t.text('.elsewhere'), /Waiting for the terminal.*goes out by itself/s);
    assert.match(await t.text('.queue-head'), /goes when the terminal is done/);
    await t.shot('el-codex-waiting-dark');
    await type(t, 'one more thing');
    await t.clearPosted();
    await press(t, 'Use a copy');
    assert.deepEqual((await t.posted('elsewhere'))[0].action, { do: 'copy', text: 'one more thing' });
    assert.equal(await box(t), '', 'the text goes to the copy');
    await t.clearPosted();
    await t.page.click('.elsewhere .small-close');
    assert.deepEqual((await t.posted('elsewhere'))[0].action, { do: 'close' });
    await t.host({ type: 'patch', patch: { elsewhere: { ...at('held').elsewhere, closed: ['s1'] } } });
    assert.equal(await t.page.$('.elsewhere'), null);
    await done(t);
  });

  await test('elsewhere: no card for another session, while a reply is written, or on an empty chat', async () => {
    const t = await show(chat('codex', { elsewhere: { ...at('held').elsewhere, sessions: [{ sessionId: 'other', state: 'held' }] } }));
    assert.equal(await t.page.$('.elsewhere'), null);
    await t.host({ type: 'patch', patch: { ...at('held'), activity: 'busy' } });
    assert.equal(await t.page.$('.elsewhere'), null);
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    assert.ok(await t.page.$('.elsewhere'));
    await done(t);
  });

  await test('elsewhere: a copy says where it began, in dark, light and a narrow view', async () => {
    const base = chat('codex');
    const more = [
      { id: 'u2', sessionId: 's1', role: 'user', createdAt: now - 9000, parts: [{ id: 'up2', type: 'text', text: 'Also add a test for the 401 case' }] },
      { id: 'a2', sessionId: 's1', role: 'assistant', createdAt: now - 8500, completedAt: now - 1000, model: base.model, usage, parts: [{ id: 'x2', type: 'text', text: 'Added `auth.test.ts` with a request that has no token. It expects 401 and passes.' }] },
    ];
    const state = { ...base, sessions: [{ ...base.sessions[0], title: 'Speed up the auth middleware (copy)' }], messages: [...base.messages, ...more], elsewhere: { sessions: [], closed: [], copied: { upTo: 'a1', by: 'terminal' } } };
    for (const [theme, width] of [['dark', 400], ['light', 400], ['dark', 270]]) {
      const t = await show(state, theme, width);
      const order = await t.page.$eval('.messages-list', (el) => {
        const text = el.textContent;
        return [text.indexOf('41 ms to 12 ms'), text.indexOf('Copied here. The terminal keeps the original.'), text.indexOf('Also add a test')];
      });
      assert.ok(order[0] > -1 && order[0] < order[1] && order[1] < order[2], `the line is between the two: ${order}`);
      if (width === 400) await t.shot(`el-copy-${theme}`);
      await done(t);
    }
  });

  for (const theme of ['dark', 'light']) {
    await test(`elsewhere: Claude Code is open in a terminal, idle and then working, ${theme}`, async () => {
      const t = await show(chat('claude-code', at('open', { by: 'terminal', since: Date.now() - 12 * 60_000 })), theme);
      assert.match(await t.text('.elsewhere'), /Also open in a terminal.*splits the chat/s);
      await t.page.click('.elsewhere .small-fold');
      assert.match(await t.text('.elsewhere .small-detail'), /idle for 12 min/);
      await t.page.click('.elsewhere .small-fold');
      assert.deepEqual(await buttons(t), ['Use a copy', 'Continue here']);
      assert.deepEqual(await clear(t), []);
      await t.shot(`el-claude-idle-${theme}`);
      await t.host({ type: 'patch', patch: at('busy', { by: 'terminal', since: Date.now() - 40_000 }) });
      assert.deepEqual(await buttons(t), ['Use a copy'], 'nothing in the box to send');
      await type(t, 'Also add a test for the 401 case');
      assert.match(await t.text('.elsewhere'), /Working in a terminal4\d s/);
      assert.deepEqual(await buttons(t), ['Send when done', 'Use a copy', 'Send now']);
      assert.deepEqual(await clear(t), []);
      await t.shot(`el-claude-busy-${theme}`);
      const time = () => t.text('.elsewhere').then((x) => /terminal(\d+) s/.exec(x)[1]);
      const before = await time();
      await sleep(1600);
      assert.notEqual(await time(), before, 'the seconds count');
      await t.clearPosted();
      await press(t, 'Send now');
      assert.deepEqual((await t.posted('elsewhere'))[0].action, { do: 'here' });
      assert.equal((await t.posted('send'))[0].text, 'Also add a test for the 401 case');
      assert.equal(await box(t), '');
      await done(t);
    });

    await test(`elsewhere: OpenCode 2 says it in one quiet line, ${theme}`, async () => {
      const t = await show(chat('opencode', at('busy', { by: 'terminal', shared: true, since: Date.now() - 40_000 })), theme);
      assert.equal(await t.page.$('.elsewhere'), null);
      assert.match(await t.text('.elsewhere-line'), /A terminal is working in this session.*4\d s/s);
      await type(t, 'Also add a test for the 401 case');
      await t.shot(`el-opencode-busy-${theme}`);
      const queued = { id: 'q1', engine: 'opencode', sessionId: 's1', text: 'Also add a test', attachments: [], sendAt: now - 1000, createdAt: now - 1000, queued: true };
      await t.host({ type: 'patch', patch: { scheduled: [queued] } });
      assert.match(await t.text('.queue-head'), /goes when the terminal is done/);
      await t.clearPosted();
      await t.page.$$eval('.queue-steer', (b) => b.find((x) => x.textContent.includes('Send now')).click());
      assert.equal((await t.posted('scheduledSendNow'))[0].id, 'q1');
      await done(t);
    });

    await test(`elsewhere: the history says which sessions are open in a terminal, ${theme}`, async () => {
      const titles = ['Speed up the auth middleware', 'Why is the CI job flaky?', 'Write tests for the usage ledger', 'Rename the billing module'];
      const sessions = titles.map((title, i) => ({ id: `s${i + 1}`, engine: 'claude-code', title, createdAt: now - 9e6, updatedAt: now - [6e4, 72e4, 18e6, 936e5][i] }));
      const elsewhere = { sessions: [{ sessionId: 's2', state: 'open', by: 'terminal' }, { sessionId: 's3', state: 'busy', by: 'terminal' }, { sessionId: 's4', state: 'open', by: 'desktop' }], closed: [], copied: undefined };
      for (const width of [400, 270]) {
        const t = await show(chat('claude-code', { sessions, elsewhere }), theme, width);
        await t.page.click('.history-btn');
        await t.page.waitForSelector('.row-sub');
        await sleep(300);
        const rows = await t.page.$$eval('.row-sub', (r) => r.map((x) => x.textContent));
        assert.doesNotMatch(rows[0], /Open|Working/);
        assert.match(rows[1], /Open in a terminal/);
        assert.match(rows[2], /Working in a terminal/);
        assert.match(rows[3], /Open in the Claude desktop app/);
        if (width === 400) await t.shot(`el-history-${theme}`);
        await done(t);
      }
    });
  }

  await test('elsewhere: the card in a narrow side bar', async () => {
    const t = await show(chat('codex', at('held')), 'dark', 270);
    await type(t, 'x');
    assert.deepEqual(await buttons(t), ['Send when free', 'Use a copy']);
    await t.shot('el-codex-held-narrow');
    await t.host({ type: 'patch', patch: at('busy', { since: Date.now() - 5000 }) });
    assert.deepEqual(await buttons(t), ['Send when done', 'Use a copy', 'Send now']);
    await done(t);
  });

  for (const width of [400, 760])
    await test(`elsewhere: with another session waiting too, the card and its line both stay readable at ${width} px`, async () => {
      const t = await show({ ...chat('claude-code', at('busy', { since: now - 20_000, by: 'terminal' })), attention: [{ engine: 'codex', sessionId: 'cx', title: 'Multiplication question', kind: 'needs', event: 'question', text: 'Asked a question', since: now - 60_000 }] }, 'dark', width);
      await sleep(400);
      assert.deepEqual(await clear(t), []);
      const [card, line, box, smith] = await t.page.evaluate(() => ['.elsewhere', '.att-line-row', '.composer', '.roamer'].map((q) => document.querySelector(q)?.getBoundingClientRect().toJSON()));
      assert.ok(card && line, 'both are there');
      const apart = (a, b) => a.bottom <= b.top + 1 || b.bottom <= a.top + 1;
      assert.ok(apart(card, line) && apart(line, box) && line.height <= 28, JSON.stringify({ card, line, box }));
      const answer = await t.page.$eval('.att-line-row .att-btn.main', (b) => b.contains(document.elementFromPoint(b.getBoundingClientRect().x + b.offsetWidth / 2, b.getBoundingClientRect().y + b.offsetHeight / 2)));
      assert.ok(answer, `the button is free of Agent Smith (${JSON.stringify(smith)})`);
      await t.shot(`el-with-line-${width}`);
      await done(t);
    });
}
