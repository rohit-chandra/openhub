// Learning from what the user does: what the chat shows, and what each click sends.
export default async function ({ test, open, assert, sleep, fixtures }) {
  const now = Date.now(), DAY = 86_400_000;
  const E = {
    claude: { engine: 'claude-code', providerId: 'anthropic', modelId: 'claude-opus-5-6', name: 'Claude Opus 5.6' },
    codex: { engine: 'codex', providerId: 'codex', modelId: 'gpt-6.3-astra', name: 'GPT-6.3 Astra' },
  };
  const efforts = [{ id: 'low' }, { id: 'medium' }, { id: 'high' }];
  const user = (id, text) => ({ id, sessionId: 's', role: 'user', createdAt: now - 60_000, parts: [{ id: id + 'p', type: 'text', text }] });
  const T = (t) => ({ id: 't' + t.length, type: 'text', text: t });
  const run = (command, status = 'completed') => ({ id: command, type: 'tool', tool: 'Bash', callId: command, status, input: { command }, ...(status === 'error' ? { error: 'The user denied this action.' } : { output: 'ok' }) });
  const said = (id, ...parts) => ({ id, sessionId: 's', role: 'assistant', createdAt: now - 50_000, completedAt: now - 20_000, parts });
  const state = (e, messages, { lessons = {}, learn = {}, skills = {}, effort, busy } = {}) => {
    const m = E[e], ref = { providerId: m.providerId, modelId: m.modelId }, at = { engine: m.engine, sessionId: 's' };
    const mine = (o, keys) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, keys.includes(k) && v ? { ...at, ...v } : v]));
    return { ...fixtures.base, engine: m.engine, engines: Object.values(E).map((x) => ({ engine: x.engine, state: 'ready', version: '2.1.0' })), activity: busy ? 'busy' : 'idle', model: ref, effort, sessionId: 's', guard: { ...fixtures.base.guard, codexInfoSeen: true }, providers: [{ id: m.providerId, name: m.name, connected: true, models: [{ ...ref, name: m.name, contextWindow: 1e6, efforts }] }], sessions: [{ id: 's', engine: m.engine, title: 'Learning', createdAt: now, updatedAt: now }], messages, aids: { ...fixtures.base.aids, lessons: { ...fixtures.base.aids.lessons, ...mine(lessons, ['offer']) }, learn: { habits: [], ...mine(learn, ['denied', 'skill', 'changed', 'habit', 'used']) }, skills: { ...fixtures.base.aids.skills, ...skills } } };
  };
  const plain = (t, q) => t.page.$eval(q, (el) => el.innerText.replace(/\s+/g, ' ').trim());
  const press = (t, scope, name) => t.page.evaluate((s, n) => { const b = [...document.querySelectorAll(`${s} button`)].find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === n); if (!b) throw new Error(`no button "${n}" in ${s}`); b.click(); }, scope, name);
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action).filter((a) => a.kind !== 'lessonsLooked');
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));

  for (const [theme, width] of [['dark', 440], ['light', 300]]) {
    await test(`learning: a rule from three undos, and why something was denied, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      const cart = [user('u1', 'Add tax to the cart total'), said('a1', T('The total now includes tax.'))];
      const did = { title: 'You undid this 3 times.', asks: [{ day: 'Tue', text: '// add the tax to the total' }, { day: 'Thu', text: '// return the user' }, { day: 'Today', text: '// loop over the items' }] };
      await t.host({ type: 'state', state: state('claude', cart, { lessons: { offer: { text: 'No comments that repeat the code', from: 'undid', did } } }) });
      await t.page.waitForSelector('[data-lesson="offer"]');
      await t.page.click('[data-lesson="offer"] .small-fold');
      await wait(200);
      assert.match(await plain(t, '[data-lesson="offer"]'), /Remember: No comments that repeat the code.*Tue ?\/\/ add the tax to the total ?Thu .*Today.*You undid this 3 times\./);
      await t.shot(`learn-01-undo-${theme}-${width}`);
      await t.host({ type: 'state', state: state('codex', [user('u2', 'Show the due date as "3 days ago"'), said('a2', run('npm install moment', 'error'))], { learn: { denied: { command: 'npm install moment' } } }) });
      await t.page.waitForSelector('[data-learn="denied"]');
      assert.match(await plain(t, '.messages'), /You denied ?npm install moment/);
      await t.shot(`learn-02-denied-${theme}-${width}`);
      await press(t, '[data-learn="denied"]', 'Say why');
      await t.page.waitForSelector('[data-learn="why"] input');
      assert.equal(await t.page.evaluate(() => document.activeElement?.closest('[data-learn]')?.dataset.learn), 'why', 'the keyboard is in the box');
      await t.page.keyboard.type('We use date-fns, moment is too big');
      await t.shot(`learn-03-why-${theme}-${width}`);
      await t.page.keyboard.press('Enter');
      assert.deepEqual(await acts(t), [{ kind: 'denyWhy', text: 'We use date-fns, moment is too big' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`learning: a line for an own skill, its versions, and the usual effort, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 620);
      const rel = [user('u1', 'Use the release-version skill: 1.9'), said('a1', run('git tag v1.9.0'), T('v1.9.0 is tagged.')), user('u2', 'You forgot to run the tests before the tag'), said('a2', run('pnpm test'), T('All tests pass now.'))];
      const diff = [{ sign: ' ', text: '1. Raise the version' }, { sign: '+', text: '2. Run pnpm test. Stop if it fails' }, { sign: ' ', text: '3. Tag and push' }];
      await t.host({ type: 'state', state: state('claude', rel, { learn: { skill: { id: 'own:release-version', name: 'release-version', line: 'Run pnpm test. Stop if it fails', diff } } }) });
      await t.page.waitForSelector('[data-learn="skill"]');
      await t.page.click('[data-learn="skill"] .small-fold');
      await wait(200);
      assert.match(await plain(t, '[data-learn="skill"]'), /Add to \/release-version: Run pnpm test.*\+ 2\. Run pnpm test\. Stop if it fails/);
      await t.shot(`learn-04-skill-${theme}-${width}`);
      await press(t, '[data-learn="skill"]', 'Remember for every chat instead');
      await press(t, '[data-learn="skill"]', 'Add');
      assert.deepEqual(await acts(t), [{ kind: 'skillLineRemember' }, { kind: 'skillLineAdd' }]);
      await t.clearPosted();
      const own = [{ id: 'own:release-version', name: 'release-version', all: false, used: 9, versions: [{ at: now, what: 'Run pnpm test. Stop if it fails' }, { at: now - 12 * DAY, what: 'Edited by you' }, { at: now - 25 * DAY, what: 'First version' }] }];
      await t.host({ type: 'state', state: state('claude', rel, { learn: { changed: { id: 'own:release-version', name: 'release-version' }, habits: [{ job: 'review', text: 'High effort for reviews', at: now }] }, skills: { own }, lessons: { list: [{ id: 'pm', text: 'Use pnpm, never npm', all: false, from: 'said', at: now, always: true }] } }) });
      await t.page.waitForSelector('[data-learn="changed"]');
      assert.match(await plain(t, '[data-learn="changed"]'), /\/release-version changed, for every engine ?Undo ?Open skill/);
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('[data-own] .mem-fold');
      await press(t, '[data-own]', 'Versions · 3');
      await t.page.$eval('[data-own]', (e) => e.scrollIntoView({ block: 'center' }));
      await wait(550);
      assert.match(await plain(t, '[data-own]'), /changed 2 times · asked for 9 times.*Now.*Edited by you ?Go back.*First version ?Go back/);
      await t.shot(`learn-05-versions-${theme}-${width}`);
      await press(t, '[data-own]', 'Go back to: First version');
      await press(t, '.lessons', 'Usual effort · 1');
      await t.page.$eval('.lessons', (e) => e.scrollIntoView());
      await wait(550);
      assert.match(await plain(t, '.lessons'), /Learn from what I do.*High effort for reviews/);
      await t.shot(`learn-06-list-${theme}-${width}`);
      await press(t, '[data-habit]', 'Remove: High effort for reviews');
      await press(t, '[data-helper="learn"]', 'Learn from what I do');
      assert.deepEqual((await acts(t)).filter((a) => a.kind !== 'cardOpen'), [{ kind: 'skillBack', id: 'own:release-version', at: now - 25 * DAY }, { kind: 'habitStop', job: 'review' }, { kind: 'switch', name: 'learn', on: false }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`learning: the usual effort is offered, then used, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      const rev = [user('u1', 'Review my changes on this branch'), said('a1', T('Two things to fix.'))];
      await t.host({ type: 'state', state: state('codex', rev, { effort: 'high', learn: { habit: { job: 'review', effort: 'high', title: 'High effort for reviews: 8 of your last 10' } } }) });
      await t.page.waitForSelector('[data-learn="habit"]');
      await t.page.click('[data-learn="habit"] .small-fold');
      await wait(200);
      await t.shot(`learn-07-habit-${theme}-${width}`);
      await press(t, '[data-learn="habit"]', 'Always');
      await t.host({ type: 'state', state: state('codex', rev, { effort: 'medium', learn: { used: { job: 'review', text: 'High effort, as usual for reviews' } } }) });
      await t.page.waitForSelector('[data-learn="used"]');
      await t.shot(`learn-08-used-${theme}-${width}`);
      await press(t, '[data-learn="used"]', 'Stop doing this');
      assert.deepEqual(await acts(t), [{ kind: 'habitYes' }, { kind: 'habitStop', job: 'review' }]);
      // Another chat has nothing of it.
      await t.host({ type: 'patch', patch: { sessionId: 'other' } });
      await wait(100);
      assert.equal(await t.page.$('[data-learn="used"]'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('learning: a newer version of the model is out', async () => {
    const opus = (n) => ({ providerId: 'anthropic', modelId: `claude-opus-5-${n}`, name: `Claude Opus 5.${n}` });
    const newer = { engine: 'claude-code', key: 'claude-opus-5-6', from: 'Opus 5.5', to: 'Opus 5.6', note: 'Your medium effort stays. Same price: $4 in, $20 out per million tokens.' };
    const at = (n, learn, x = {}) => ({ type: 'state', state: { ...fixtures.base, engine: 'claude-code', engines: fixtures.base.engines.map((e) => (e.id === 'claude-code' ? { ...e, state: 'ready' } : e)), sessionId: 's1', providers: [{ id: 'anthropic', name: 'Anthropic', connected: true, models: [opus(6), opus(5)] }], model: { providerId: 'anthropic', modelId: `claude-opus-5-${n}` }, effort: 'medium', messages: [user('u1', 'Add tax to the cart total'), said('a1', T('The total now includes tax.'))], aids: { ...fixtures.base.aids, learn: { habits: [], ...learn } }, ...x } });
    for (const [theme, width] of [['dark', 440], ['light', 300]]) {
      const t = await open(theme, width, 420);
      await t.host(at(5, { newer }));
      await t.page.waitForSelector('[data-learn="newer"]');
      const line = await t.page.$eval('[data-learn="newer"]', (e) => ({ text: e.textContent, wide: e.scrollWidth - e.clientWidth }));
      assert.match(line.text, /Opus 5\.6 is out/);
      assert.ok(line.wide <= 1, `the line fits in ${width} px`);
      await sleep(600);
      await t.shot(`learn-09-newer-${theme}-${width}`);
      await t.page.click('[data-learn="newer"] .small-fold');
      await sleep(400);
      assert.match(await t.page.$eval('[data-learn="newer"]', (e) => e.textContent), /Your medium effort stays.*Keep Opus 5\.5.*Never tell me/);
      await t.shot(`learn-10-newer-open-${theme}-${width}`);
      const press = (label) => t.page.evaluate((l) => [...document.querySelectorAll('[data-learn] button')].find((b) => b.textContent.trim() === l).click(), label);
      await press('Switch');
      await press('Keep Opus 5.5');
      await press('Never tell me');
      const sent = (await t.posted()).filter((m) => m.type === 'aids').map((m) => m.action.kind);
      assert.deepEqual(sent, ['newerSwitch', 'newerKeep', 'newerNever']);
      await t.host(at(6, { moved: { engine: 'claude-code', sessionId: 's1', from: 'Opus 5.5', text: 'Opus 5.6 from now on, medium effort' } }));
      await t.page.waitForSelector('[data-learn="moved"]');
      assert.equal(await t.page.$('[data-learn="newer"]'), null);
      await sleep(400);
      await t.shot(`learn-11-moved-${theme}-${width}`);
      await press('Back to Opus 5.5');
      assert.equal((await t.posted()).filter((m) => m.type === 'aids').at(-1).action.kind, 'newerBack');
      // The start screen has both too, and Agent Smith covers neither.
      await t.host(at(6, { moved: { engine: 'claude-code', sessionId: undefined, from: 'Opus 5.5', text: 'Opus 5.6 from now on, medium effort' } }, { messages: [], sessionId: undefined }));
      await t.page.waitForSelector('.learn-start');
      await sleep(400);
      await t.shot(`learn-12-moved-start-${theme}-${width}`);
      assert.equal(await t.page.$$eval('[data-learn="moved"]', (l) => l.length), 1);
      await t.host(at(5, { newer }, { messages: [], sessionId: undefined }));
      await t.page.waitForSelector('[data-learn="newer"]');
      // Another engine's news is not this one's.
      await t.host(at(5, { newer: { ...newer, engine: 'codex' } }));
      await sleep(200);
      assert.equal(await t.page.$('[data-learn="newer"]'), null);
      await t.page.close();
    }
  });
}
