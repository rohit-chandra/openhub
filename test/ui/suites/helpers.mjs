// The helpers around an agent: OpenHub's own messages, circles, the automatic reviewer, the sheet
// with switches and project card, "Think hard, then work fast". `UI_ONLY=helpers` runs them. Screenshots: `hp-`.
export default async function ({ test, open, slashMenu, menuRow, modelPopup, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' };
  const user = (id, text, at, more = {}) => ({ id, sessionId: 'ses_hp', role: 'user', createdAt: at, parts: [{ id: `${id}p`, type: 'text', text }], ...more });
  const said = (id, at, ...parts) => ({ id, sessionId: 'ses_hp', role: 'assistant', createdAt: at, completedAt: at + 4000, model, parts: parts.map((p, i) => ({ id: `${id}p${i}`, ...p })) });
  const edit = (file, id) => ({ type: 'tool', tool: 'Edit', callId: id, status: 'completed', title: file, input: { file_path: `/work/${file}` }, output: 'ok' });
  const text = (t) => ({ type: 'text', text: t });
  const aids = (over) => ({ ...fixtures.base.aids, ...over });
  const note = '[OpenHub] 2 new errors in users.ts, sent to the agent\n\nAfter your edits the editor reports these errors:\n- src/users.ts:12: Property token is missing (ts 2741)';
  const chat = (over = {}) => ({
    ...fixtures.base,
    sessionId: 'ses_hp',
    model,
    messages: [
      user('u1', 'Cache the token', now - 90_000),
      said('a1', now - 88_000, edit('src/auth.ts', 'c1')),
      user('n1', note, now - 80_000, { steered: true }),
      said('a2', now - 79_000, edit('src/users.ts', 'c2'), text('Done. The token is now cached, and both callers are updated.')),
    ],
    changes: { turns: [{ turnId: 'u1', files: ['src/auth.ts', 'src/users.ts', 'test/auth.test.ts'].map((path) => ({ path, status: 'M', added: 20, removed: 3 })), review: {}, at: now }], session: [] },
    ...over,
  });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.sheet *, .tool-card *, .small-card *, .oh-note *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));

  for (const [theme, width] of [['dark', 440], ['light', 300]]) {
    await test(`helpers: a message of OpenHub's own is one quiet line, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      await t.host({ type: 'state', state: chat({ steered: ['n1'] }) });
      await t.page.waitForSelector('.oh-note');
      assert.equal((await t.text('.oh-note summary')).trim(), '2 new errors in users.ts, sent to the agent');
      assert.equal((await t.page.$$('.msg.user .bubble')).length, 1, 'only what the user wrote is a bubble');
      assert.equal(await t.page.$eval('.oh-note', (el) => el.open), false);
      await t.host({ type: 'patch', patch: { aids: aids({ check: { engine: fixtures.base.engine, sessionId: 'ses_hp', status: 'clear', note: note.split('\n')[0] } }) } });
      await t.page.waitForSelector('.oh-note-clear');
      assert.match(await t.text('.oh-note-clear'), /No problems left/);
      await t.page.click('.oh-note summary');
      assert.match(await t.text('.oh-note-body'), /users\.ts:12: Property token is missing/);
      assert.ok(await fits(t));
      await t.shot(`hp-01-note-${theme}-${width}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`helpers: going in circles offers to step in, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      const circle = { engine: fixtures.base.engine, sessionId: 'ses_hp', title: 'Same command failed 3 times', detail: 'npx vitest run test/very/long/path/to/login.test.ts --reporter=verbose', told: true };
      await t.host({ type: 'state', state: chat({ activity: 'busy', aids: aids({ circle }) }) });
      await t.page.waitForSelector('[data-circle="told"]');
      await t.page.click('[data-circle] .small-fold');
      assert.match(await t.text('[data-circle]'), /npx vitest run test\/very\/long\/path\/to\/login\.test\.ts --reporter=verbose/, 'the whole command');
      assert.match(await t.text('[data-circle] .small-detail'), /question its first idea/);
      assert.ok(await fits(t));
      await t.shot(`hp-02-circle-${theme}-${width}`);
      await t.page.$$eval('[data-circle] :is(.btn, .small-link)', (b) => b.forEach((x) => x.click()));
      assert.deepEqual(await acts(t), [{ kind: 'circleDiscuss' }, { kind: 'circleCarryOn' }]);
      await t.host({ type: 'patch', patch: { aids: aids({ circle: { ...circle, sessionId: 'other' } }) } });
      await t.page.waitForFunction(() => !document.querySelector('[data-circle]'));
      await t.page.close();
    });

    await test(`helpers: the sheet with its switches and the project card, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 860);
      await t.host({ type: 'state', state: chat({ newFeatures: ['agentHelpers'], aids: aids({ appWhy: 'Needs Chrome, Edge or Chromium on this computer.' }) }) });
      await slashMenu(t);
      assert.match(await t.text('[data-row="helpers"]'), /Agent helpers.*NEW.*11 on/s);
      await menuRow(t, 'helpers');
      assert.deepEqual(await acts(t), [{ kind: 'cardOpen' }]);
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('.helper-list');
      assert.equal((await t.page.$$('.helper-list [role="switch"][aria-checked="true"]')).length, 7);
      assert.match(await t.text('[data-helper="app"]'), /Needs Chrome/);
      await t.clearPosted();
      await t.page.click('[data-helper="reviewer"] [role="switch"]');
      await t.page.click('.project-card[aria-label="Project card"] .tool-actions .btn');
      assert.deepEqual(await acts(t), [{ kind: 'switch', name: 'reviewer', on: false }, { kind: 'cardWrite' }]);
      const card = { name: 'openhub', checkedAt: now, lines: [{ label: 'Test', value: 'npm test', kind: 'command', check: 'works', said: '58s' }, { label: 'Build', value: 'npm run build', kind: 'command', check: 'failed', said: 'exit 2' }, { label: 'Run', value: 'npm run dev', kind: 'command' }, { label: 'Chat window', value: 'webview/src', kind: 'place' }, { label: 'Old engine folder', value: 'src/old/engines/with/a/long/path', kind: 'place', check: 'gone', said: 'not there any more' }] };
      await t.host({ type: 'patch', patch: { aids: aids({ project: { card } }) } });
      await t.page.waitForSelector('.card-lines');
      assert.match(await t.text('.project-card[aria-label="Project card"]'), /One line is no longer true and not sent/);
      assert.ok(await fits(t));
      await t.shot(`hp-03-sheet-${theme}-${width}`);
      await t.clearPosted();
      const press = (name) => t.page.$$eval('.project-card[aria-label="Project card"] .tool-actions button', (b, n) => b.find((x) => x.textContent.trim() === n).click(), name);
      await press('Edit');
      await t.page.waitForSelector('.card-edit');
      assert.match(await t.page.$eval('.card-edit', (el) => el.value), /^Test: npm test\nBuild: npm run build\n/);
      await t.page.focus('.card-edit');
      await t.page.keyboard.type('Tip: x\n');
      await press('Save');
      const saved = (await acts(t)).at(-1);
      assert.equal(saved.kind, 'cardSave');
      assert.ok(saved.text.includes('Tip: x'));
      await t.page.waitForFunction(() => !document.querySelector('.card-edit'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`helpers: without a folder, or in one that is not trusted, the project card says so and has the way out, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 860);
      const card = '.project-card[aria-label="Project card"]';
      await t.host({ type: 'state', state: chat({ folder: undefined }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector(card);
      const buttons = () => t.page.$$eval(`${card} .tool-actions button`, (b) => b.map((x) => x.textContent.trim()));
      assert.deepEqual(await buttons(), ['Open folder']);
      assert.match(await t.text(card), /No folder is open/);
      await t.page.$eval(card, (e) => e.scrollIntoView({ block: 'center' }));
      await t.shot(`hp-07-no-folder-${theme}-${width}`);
      await t.clearPosted();
      await t.page.click(`${card} .tool-actions .btn`);
      await t.host({ type: 'patch', patch: { folder: '/work/app', trusted: false } });
      await t.page.waitForFunction((c) => /not trusted yet/.test(document.querySelector(c).textContent), {}, card);
      assert.deepEqual(await buttons(), ['Trust folder']);
      await t.page.click(`${card} .tool-actions .btn`);
      assert.deepEqual(await t.posted('hostPage'), [{ type: 'hostPage', page: 'folder' }, { type: 'hostPage', page: 'trust' }]);
      await t.host({ type: 'patch', patch: { trusted: true } });
      await t.page.waitForFunction((c) => /Write the card/.test(document.querySelector(c).textContent), {}, card);
      assert.ok(await fits(t));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`helpers: think hard, then work fast sits under the effort slider, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 700);
      const provider = fixtures.conversation.providers[0];
      const with_ = (efforts) => ({ providers: [{ ...provider, models: [{ ...provider.models[0], efforts: efforts.map((id) => ({ id })), defaultEffort: efforts[0] }] }], model: { providerId: provider.models[0].providerId, modelId: provider.models[0].modelId } });
      await t.host({ type: 'state', state: chat(with_(['low', 'medium', 'high', 'xhigh'])) });
      await modelPopup(t);
      await t.page.waitForSelector('.effort-mix-switch');
      assert.equal(await t.page.$('.mix-steps'), null);
      await t.page.click('.effort-mix-switch');
      assert.deepEqual(await acts(t), [{ kind: 'mix', on: true }]);
      await t.host({ type: 'patch', patch: { aids: aids({ mix: true }) } });
      await t.page.waitForSelector('.mix-steps');
      assert.match((await t.text('.mix-steps')).replace(/\s+/g, ' '), /Plan ?Extra high ?Build ?Medium ?Check ?Extra high/i);
      assert.equal(await t.text('.effort-now'), 'Set by the steps below');
      assert.equal(await t.page.$eval('.chip-effort', (el) => el.textContent), 'Mixed');
      await t.shot(`hp-04-mix-${theme}-${width}`);
      // A model without a lower and a higher level has nothing to switch between.
      await t.host({ type: 'patch', patch: with_(['low', 'medium']) });
      await t.page.waitForFunction(() => !document.querySelector('.effort-mix'));
      await t.page.close();
    });

    await test(`helpers: the automatic review says it reviewed, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 700);
      const o = { id: 'o1', engine: fixtures.base.engine, sessionId: 'ses_hp', turnId: 'u1', status: 'done', tokens: 2400, auto: true, model: 'Claude Haiku 5.5', used: 2600, findings: [{ title: 'You asked for a limit of three tries; the code has no limit', file: 'src/auth.ts', line: 12 }] };
      const state = chat({ steered: ['n1'], replyTools: { ...fixtures.base.replyTools, opinions: [o] } });
      await t.host({ type: 'state', state });
      await t.page.waitForSelector('[data-opinion="done"]');
      assert.match(await t.text('.opinion'), /Reviewed: 1 thing to look at/);
      assert.ok(await fits(t));
      await t.shot(`hp-05-review-${theme}-${width}`);
      await t.page.$$eval('.opinion .tool-actions button', (b) => b.forEach((x) => x.click()));
      assert.deepEqual((await t.posted('replyTools')).map((m) => m.action), [{ kind: 'opinionFix', id: 'o1', picked: [0] }, { kind: 'opinionClose', id: 'o1' }]);
      await t.page.close();
    });
  }
}
