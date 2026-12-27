// Lessons (the offer under a reply, the list in Agent helpers, AGENTS.md) and the card for weakened
// checks. `UI_ONLY=lessons` runs them. Screenshots: `ls-`.
export default async function ({ test, open, assert, fixtures }) {
  const now = Date.now();
  const DAY = 86_400_000;
  const engine = fixtures.base.engine;
  const at = { engine, sessionId: 'ses_ls' };
  const user = (id, text, when, files = []) => ({ id, sessionId: 'ses_ls', role: 'user', createdAt: when, parts: [{ id: `${id}p`, type: 'text', text }, ...files.map((f, i) => ({ id: `${id}f${i}`, type: 'file', filename: f, mime: 'text/plain' }))] });
  const said = (id, when, text) => ({ id, sessionId: 'ses_ls', role: 'assistant', createdAt: when, completedAt: when + 4000, parts: [{ id: `${id}p`, type: 'text', text }] });
  const lessons = (over = {}) => ({ ...fixtures.base.aids.lessons, ...over });
  const aids = (over) => ({ ...fixtures.base.aids, ...over });
  const chat = (over = {}) => ({
    ...fixtures.base,
    sessionId: 'ses_ls',
    messages: [user('u1', 'Add a date picker', now - 90_000, ['Project card', '2 memories']), said('a1', now - 88_000, 'Added it with npm.'), user('u2', 'No, this project uses pnpm. Never npm.', now - 80_000), said('a2', now - 79_000, 'You are right, it uses pnpm now.')],
    changes: { turns: [{ turnId: 'u2', files: ['test/refund.test.ts', 'src/refund.ts', 'tsconfig.json'].map((path) => ({ path, status: 'M', added: 1, removed: 1 })), review: {}, at: now }], session: [] },
    ...over,
  });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.sheet *, .tool-card *, .small-card *, .small-line *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => x.textContent.trim() === n || x.getAttribute('aria-label') === n).click(), name);
  const LIST = [
    { id: 'l1', text: 'Use pnpm, never npm', all: false, from: 'said', at: now, always: true, here: true, run: { never: 'npm', met: 2 } },
    { id: 'l2', text: 'When pnpm test fails, try pnpm codegen first', all: false, from: 'fixed', at: now - 2 * DAY, always: true },
    { id: 'l3', text: 'Dates are stored in UTC, shown in local time', all: false, from: 'own', at: now - 61 * DAY, old: true, always: true },
    { id: 'l4', text: 'Explain changes in plain words', all: true, from: 'said', at: now - 12 * DAY, always: true, here: true },
  ];
  const SHEET = { panel: { name: 'helpers', nonce: 1 } };

  for (const [theme, width] of [['dark', 440], ['light', 300]]) {
    await test(`lessons: the offer is one line, and one click saves it, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      const offer = { ...at, text: 'Use pnpm, never npm', from: 'said' };
      await t.host({ type: 'state', state: chat({ aids: aids({ lessons: lessons({ offer }) }) }) });
      await t.page.waitForSelector('[data-lesson="offer"]');
      assert.match((await t.text('[data-lesson="offer"]')).replace(/\s+/g, ' '), /Remember: Use pnpm, never npm ?Save$/);
      assert.ok(await fits(t));
      await t.shot(`ls-01-offer-${theme}-${width}`);
      await t.page.click('[data-lesson="offer"] .small-fold');
      await press(t, '[data-lesson="offer"]', 'Save for all projects');
      await t.page.click('[data-lesson="offer"] .small-close');
      assert.deepEqual(await acts(t), [{ kind: 'lessonSave', text: 'Use pnpm, never npm', all: true }, { kind: 'lessonNo' }]);
      // Edited in place, saved with the keyboard.
      await t.clearPosted();
      await press(t, '[data-lesson="offer"]', 'Edit');
      await t.page.waitForSelector('[data-lesson="offer"] .card-edit');
      await t.page.keyboard.type('. It breaks the lockfile');
      assert.ok(await fits(t));
      await t.shot(`ls-02-edit-${theme}-${width}`);
      await t.page.keyboard.press('Enter');
      assert.deepEqual(await acts(t), [{ kind: 'lessonSave', text: 'Use pnpm, never npm. It breaks the lockfile', all: false }]);
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ list: LIST, saved: { ...at, id: 'l1', all: false } }) }) } });
      await t.page.waitForSelector('[data-lesson="saved"]');
      assert.match(await t.text('[data-lesson="saved"]'), /Saved for this project, on every engine/);
      await t.shot(`ls-03-saved-${theme}-${width}`);
      await t.clearPosted();
      await press(t, '[data-lesson="saved"]', 'Undo');
      await press(t, '[data-lesson="saved"]', 'All memory');
      assert.deepEqual(await acts(t), [{ kind: 'lessonUndo' }, { kind: 'cardOpen' }]);
      // A repeated fix says when it was made before; another conversation shows nothing.
      const fixed = { ...at, text: 'When pnpm test fails, try pnpm codegen first', from: 'fixed', before: now - DAY };
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ offer: fixed }) }) } });
      await t.page.waitForSelector('[data-lesson="offer"]');
      assert.match(await t.text('[data-lesson="offer"]'), /Same fix as yesterday\. Remember: When pnpm test/);
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ offer: { ...fixed, sessionId: 'other' } }) }) } });
      await t.page.waitForFunction(() => !document.querySelector('[data-lesson]'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`lessons: the list, its editor, AGENTS.md and sync, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 1240);
      await t.host({ type: 'state', state: chat({ newFeatures: ['memory', 'weakenedChecks', 'askOpenHub'], aids: aids({ lessons: lessons({ list: LIST }) }) }) });
      await t.host({ type: 'patch', patch: SHEET });
      await t.page.waitForSelector('.lessons .lesson');
      const all = (await t.text('.lessons')).replace(/\s+/g, ' ');
      assert.match(all, /Memory ?NEW/);
      assert.match(all, /This project · you said so/);
      assert.match(all, /This project · fixed the same failure twice/);
      assert.match(all, /All projects · you said so/);
      assert.match(all, /4 saved · 2 sent in this chat, about \d+ tokens/);
      assert.match(all, /Warns about npm, broken twice/);
      assert.equal(await t.page.$eval('[data-helper="lessonsSync"] [role="switch"]', (e) => e.getAttribute('aria-checked')), 'false', 'sync is off by default');
      assert.ok(await fits(t));
      // The sheet fades in; the feature gallery uses this picture.
      await new Promise((r) => setTimeout(r, 550));
      await t.shot(`ls-04-list-${theme}-${width}`);
      await press(t, '[data-lesson-id="l3"]', 'Yes, keep');
      await press(t, '[data-lesson-id="l2"]', 'Remove: When pnpm test fails, try pnpm codegen first');
      await press(t, '.lessons', 'Copy to AGENTS.md');
      await press(t, '.lessons', 'Erase all');
      await t.page.click('[data-helper="lessonsSync"] [role="switch"]');
      await t.page.click('[data-helper="lessons"] [role="switch"]');
      assert.deepEqual(await acts(t), [{ kind: 'lessonKeep', id: 'l3' }, { kind: 'lessonRemove', id: 'l2' }, { kind: 'lessonsShare' }, { kind: 'lessonsClear' }, { kind: 'lessonsSync', on: true }, { kind: 'switch', name: 'lessons', on: false }]);
      await t.clearPosted();
      await press(t, '[data-lesson-id="l4"]', 'Edit: Explain changes in plain words');
      await t.page.waitForSelector('.lesson-editor');
      assert.equal(await t.page.$eval('[aria-label="Where it counts"] [aria-checked="true"]', (e) => e.textContent), 'All projects');
      await press(t, '[aria-label="Where it counts"]', 'This project');
      assert.ok(await fits(t));
      await t.shot(`ls-05-editor-${theme}-${width}`);
      await press(t, '.lesson-editor', 'Save');
      await t.page.waitForFunction(() => !document.querySelector('.lesson-editor'));
      await press(t, '.lessons', 'Add');
      await t.page.waitForSelector('.lesson-editor');
      await t.page.keyboard.type('Tabs, not spaces');
      await t.page.keyboard.press('Enter');
      assert.deepEqual(await acts(t), [{ kind: 'lessonEdit', id: 'l4', text: 'Explain changes in plain words', all: false }, { kind: 'lessonAdd', text: 'Tabs, not spaces', all: false }]);
      await t.clearPosted();
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ list: LIST, share: { add: LIST.slice(0, 3).map((l) => l.text), exists: true } }) }) } });
      await t.page.waitForSelector('[data-lesson="share"]');
      assert.match(await t.text('[data-lesson="share"]'), /Add 3 rules to AGENTS\.md\?/);
      assert.match(await t.text('.lesson-diff'), /^\+ ## Lessons\n\+ - Use pnpm, never npm\n/);
      assert.ok(await fits(t));
      await t.shot(`ls-06-share-${theme}-${width}`);
      await press(t, '[data-lesson="share"]', 'Add to file');
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ list: LIST, share: { add: [], exists: true, done: 3 } }) }) } });
      await t.page.waitForFunction(() => /Added 3 rules to AGENTS\.md/.test(document.querySelector('.lessons').textContent));
      assert.deepEqual(await acts(t), [{ kind: 'lessonsShareWrite' }]);
      // Closing the sheet is seeing it: the NEW tags go.
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction(() => !document.querySelector('.helper-list'));
      assert.deepEqual((await t.posted('seenFeature')).map((m) => m.id).sort(), ['askOpenHub', 'memory', 'weakenedChecks']);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`lessons: a weakened check is a card, several fold, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      const off = { kind: 'off', file: 'test/refund.test.ts', line: 5, code: "it.skip('refunds part of an order', () => {" };
      const weak = (checks, more = {}) => ({ aids: aids({ weak: { ...at, turnId: 'u2', checks, ...more } }) });
      await t.host({ type: 'state', state: chat({ activity: 'busy', ...weak([off]) }) });
      await t.page.waitForSelector('.msg');
      assert.equal(await t.page.$('[data-weak]'), null, 'not while the agent may still be at it');
      await t.host({ type: 'patch', patch: { activity: 'idle' } });
      await t.page.waitForSelector('[data-weak="1"]');
      await t.page.click('[data-weak] .small-fold');
      assert.match((await t.text('[data-weak]')).replace(/\s+/g, ' '), /A test was switched off.*it\.skip\('refunds part of an order'.*test\/refund\.test\.ts/);
      assert.ok(await fits(t));
      await t.shot(`ls-07-weak-${theme}-${width}`);
      const three = [off, { kind: 'lint', file: 'src/refund.ts', line: 9, code: '// eslint-disable-next-line no-floating-promises' }, { kind: 'removed', file: 'test/refund.test.ts', code: "it('refunds twice', () => {" }];
      await t.host({ type: 'patch', patch: weak(three) });
      await t.page.waitForSelector('[data-weak="3"]');
      assert.match(await t.text('[data-weak]'), /3 checks were weakened/);
      // The same card, opened before: it stays open.
      assert.match(await t.text('[data-weak]'), /2 tests, 1 lint rule/);
      assert.equal((await t.page.$$('.weak-check')).length, 3);
      assert.ok(await fits(t));
      await t.shot(`ls-08-weak-open-${theme}-${width}`);
      await press(t, '.weak-check:nth-child(2)', 'src/refund.ts');
      assert.deepEqual((await t.posted('reviewChanges')).map(({ turnId, path }) => ({ turnId, path })), [{ turnId: 'u2', path: 'src/refund.ts' }]);
      await press(t, '[data-weak]', 'Restore them');
      await press(t, '[data-weak]', 'Skip');
      assert.deepEqual(await acts(t), [{ kind: 'weakRestore' }, { kind: 'weakSkip' }]);
      // A file the user undid needs no warning any more.
      const c = chat().changes;
      await t.host({ type: 'patch', patch: { changes: { ...c, turns: [{ ...c.turns[0], review: { 'test/refund.test.ts': 'undone' } }] } } });
      await t.page.waitForSelector('[data-weak="1"]');
      assert.match(await t.text('[data-weak]'), /A lint rule was switched off/);
      const note = { ...user('n1', '[OpenHub] Asked the agent to restore 1 test\n\nRestore it.', now - 5000) };
      await t.host({ type: 'state', state: chat({ messages: [...chat().messages, note, said('a3', now - 4000, 'It is back on.')], ...weak([], { asked: { note: 'Asked the agent to restore 1 test', checks: [off], done: true } }) }) });
      await t.page.waitForSelector('.oh-note-clear');
      assert.match(await t.text('.oh-note-clear'), /Test is back on/);
      await t.shot(`ls-09-restored-${theme}-${width}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }
}
