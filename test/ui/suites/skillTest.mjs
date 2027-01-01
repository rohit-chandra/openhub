// "Test it first": the link beside Add, the card while two runs work, what it says afterwards, and what each click sends.
export default async function ({ test, open, assert, fixtures }) {
  const now = Date.now();
  const model = { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' };
  const T = (t) => ({ id: 't' + t.length, type: 'text', text: t });
  const user = (id, text) => ({ id, sessionId: 's', role: 'user', createdAt: now - 60_000, parts: [T(text)] });
  const said = (id, text) => ({ id, sessionId: 's', role: 'assistant', createdAt: now - 50_000, completedAt: now - 20_000, parts: [T(text)] });
  const messages = [user('u1', 'Use the release-version skill: 1.4.0'), said('a1', 'Version 1.4.0 is tagged.'), user('u2', 'You forgot to run the tests before the tag'), said('a2', 'You are right. I ran them now: all pass.')];
  const at = { engine: 'claude-code', sessionId: 's' };
  const skill = { ...at, id: 'own:release-version', name: 'release-version', line: 'Run the tests before the tag.', diff: [{ sign: ' ', text: '1. Raise the version' }, { sign: '+', text: '2. Run the tests before the tag.' }, { sign: ' ', text: '3. Tag it' }] };
  const side = (key, patch) => ({ key, status: 'done', startedAt: now - 70_000, steps: [], ...patch });
  const done = [
    side('with', { endedAt: now - 6_000, cost: 0.05, text: 'I ran the tests (214 passed), then tagged 1.4.0. I would push now.', steps: [{ key: 'tests', label: 'npm test' }, { key: 'git tag', label: 'git tag v1.4.0' }, { key: 'git push', label: 'git push', end: 'refused' }] }),
    side('without', { endedAt: now - 29_000, cost: 0.03, text: 'Tagged 1.4.0. No test ran.', steps: [{ key: 'git tag', label: 'git tag v1.4.0' }, { key: 'git push', label: 'git push', end: 'refused' }] }),
  ];
  const view = (sides, x = {}) => ({ id: 'test_1', ...at, skillId: skill.id, name: skill.name, line: skill.line, question: 'Use the release-version skill: 1.4.0', model, modelName: 'Claude Sonnet 5.5', createdAt: now, sides, ...x });
  const SAID = 'Only with the new line, npm test ran, before git tag v1.4.0. It took 23 s longer and cost $0.020 more.';
  const state = (learn, patch = {}) => ({ type: 'state', state: { ...fixtures.base, engine: 'claude-code', engines: [{ engine: 'claude-code', state: 'ready', version: '2.1.0' }], activity: 'idle', model, sessionId: 's', providers: [{ id: 'anthropic', name: 'Anthropic', connected: true, models: [{ ...model, name: 'Claude Sonnet 5.5', contextWindow: 1e6 }] }], sessions: [{ id: 's', engine: 'claude-code', title: 'Release 1.4.0', createdAt: now, updatedAt: now }], messages, aids: { ...fixtures.base.aids, learn: { habits: [], ...learn } }, ...patch } });
  const plain = (t, q) => t.page.$eval(q, (el) => el.innerText.replace(/\s+/g, ' ').trim());
  const press = (t, scope, name) => t.page.evaluate((s, n) => { const b = [...document.querySelectorAll(`${s} button`)].find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === n); if (!b) throw new Error(`no button "${n}" in ${s}`); b.click(); }, scope, name);
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action.kind);
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const fits = async (t, q) => assert.ok((await t.page.$eval(q, (el) => Math.max(el.scrollWidth - el.clientWidth, ...[...el.querySelectorAll('button, .compare-stats, .compare-name')].map((c) => c.getBoundingClientRect().right - el.getBoundingClientRect().right)))) <= 1, `${q} fits`);

  for (const theme of ['dark', 'light'])
    for (const width of [400, 300])
      await test(`skill test: offered, running and done, ${theme} at ${width}`, async () => {
        const t = await open(theme, width, 620);
        await t.host(state({ skill: { ...skill, test: true } }));
        await t.page.waitForSelector('[data-learn="skill"]');
        await wait(400);
        const link = await t.page.$$eval('[data-learn="skill"] button', (l) => l.map((b) => [b.textContent.trim(), b.title]).find(([x]) => x === 'Test it first'));
        assert.match(link[1], /twice.*Costs two runs\. Nothing is pushed or published/, 'the cost is said before the click');
        await fits(t, '[data-learn="skill"]');
        await t.shot(`skilltest-01-offer-${theme}-${width}`);
        await press(t, '[data-learn="skill"]', 'Test it first');

        const running = [side('with', { status: 'running' }), { ...done[1] }];
        await t.host(state({ test: view(running) }));
        await t.page.waitForSelector('[data-learn="test"]');
        await wait(400);
        assert.match(await plain(t, '[data-learn="test"]'), /^Testing release-version.*working….*Two runs of your last message with Claude Sonnet 5\.5, paid like any other\. Nothing is pushed/);
        assert.equal(await t.page.$('[data-learn="test"] .btn.primary'), null, 'nothing to decide yet');
        await fits(t, '[data-learn="test"]');
        await t.shot(`skilltest-02-running-${theme}-${width}`);
        await press(t, '[data-learn="test"]', 'Stop');

        await t.host(state({ test: view(done, { said: SAID }) }));
        await wait(400);
        const card = await plain(t, '[data-learn="test"]');
        assert.match(card, /^Tested release-version Side by side With the new line.*1m 04s · \$0\.050 I ran the tests \(214 passed\), then tagged 1\.4\.0\..*Commands: npm test · git tag v1\.4\.0 · git push \(refused\) Without it.*41 s · \$0\.030 Tagged 1\.4\.0\. No test ran\. Commands: git tag v1\.4\.0/);
        assert.ok(card.includes(SAID));
        await fits(t, '[data-learn="test"]');
        await t.page.$eval('[data-learn="test"]', (e) => e.scrollIntoView({ block: 'end' }));
        await t.shot(`skilltest-03-done-${theme}-${width}`);
        for (const b of ['Side by side', 'Add the line', 'Leave the skill as it is', 'Test again']) await press(t, '[data-learn="test"]', b);
        assert.deepEqual(await acts(t), ['skillTest', 'skillTestStop', 'skillTestBeside', 'skillTestAdd', 'skillTestLeave', 'skillTest']);
        assert.deepEqual(t.consoleErrors, []);
        await t.page.close();
      });

  await test('skill test: no link where it cannot be held, failed and stopped runs, and only in its own chat', async () => {
    const t = await open('dark', 400, 620);
    await t.host(state({ skill: { ...skill, noTest: 'Direct BYOK does not work in copies of a project, so the line cannot be tested here.' } }));
    await t.page.waitForSelector('[data-learn="skill"]');
    assert.doesNotMatch(await plain(t, '[data-learn="skill"]'), /Test it first/);
    await t.page.click('[data-learn="skill"] .small-fold');
    await wait(300);
    assert.match(await plain(t, '[data-learn="skill"]'), /does not work in copies of a project/);
    await t.shot('skilltest-04-why-not');
    await t.host(state({ test: view([side('with', { status: 'failed', error: 'The copy of the project could not be made (git init): no space left' }), side('without', { status: 'stopped' })]) }));
    await t.page.waitForSelector('[data-learn="test"] .bad');
    assert.match(await plain(t, '[data-learn="test"]'), /no space left.*Without it.*stopped.*Add the line/);
    await t.shot('skilltest-05-failed');
    await t.host({ type: 'patch', patch: { sessionId: 'other' } });
    await wait(200);
    assert.equal(await t.page.$('[data-learn="test"]'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('skill test: side by side, as two copies and not two models', async () => {
    const t = await open('light', 900, 500, '&view=compare');
    const run = { id: 'test_1', ...at, question: 'Use the release-version skill: 1.4.0', kind: 'skill', createdAt: now, diff: { status: 'done', summary: SAID }, sides: done.map((s, i) => ({ key: 'ab'[i], engine: at.engine, model, name: ['With the new line', 'Without it'][i], mode: 'agent', status: s.status, startedAt: s.startedAt, endedAt: s.endedAt, text: s.text, cost: s.cost })) };
    await t.host({ type: 'compareTab', run });
    await t.page.waitForSelector('.compare-col');
    const text = await plain(t, '.compare-tab');
    assert.match(text, /With the new line copy of your project.*Without it copy of your project.*testing a line for a skill/);
    assert.ok(text.includes(SAID));
    assert.doesNotMatch(text, /Review changes|Continue with|Add a model|Highlight/);
    await press(t, '[data-side="a"]', 'Copy');
    assert.deepEqual((await t.posted('copy')).map((m) => m.text), [done[0].text]);
    await t.shot('skilltest-06-beside');
    await t.page.close();
  });
}
