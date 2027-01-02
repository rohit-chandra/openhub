// "A stronger model when the agent is stuck": the card in circles and under failing checks, and the line after it.
// `UI_ONLY=stronger:` runs them. Screenshots: `st-`.
export default async function ({ test, open, assert, fixtures }) {
  const now = Date.now();
  const sonnet = { providerId: 'claude-code', modelId: 'claude-sonnet-5-5' };
  const opus = { providerId: 'claude-code', modelId: 'claude-opus-5-6' };
  const at = { engine: 'claude-code', sessionId: 'ses_st' };
  const offer = { from: sonnet, label: 'Let Opus 5.6 try', note: 'Included in your Claude plan. Uses more of it than Sonnet.' };
  const circle = { ...at, title: 'Same command failed 3 times', detail: 'npm test -- login', told: true, offer };
  const failed = { ...at, status: 'failed', title: '2 tests still fail', tries: 1, many: true, output: '$ npm test\nexpected 41 to be 40', offer };
  const aids = (over = {}) => ({ ...fixtures.base.aids, ...over });
  const work = (view) => ({ view, commands: [], error: undefined });
  const run = (id) => ({ id, type: 'tool', tool: 'Bash', callId: id, status: 'error', input: { command: 'npm test -- login' }, error: 'Exit code 1' });
  const chat = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_st',
    model: sonnet,
    effort: undefined,
    providers: [{ id: 'claude-code', name: 'Claude Code', connected: true, models: [{ ...sonnet, name: 'Sonnet 5.5' }, { ...opus, name: 'Opus 5.6' }] }],
    messages: [
      { id: 'u1', sessionId: 'ses_st', role: 'user', createdAt: now - 60_000, parts: [{ id: 'u1p', type: 'text', text: 'The login test fails, please fix it' }] },
      { id: 'a1', sessionId: 'ses_st', role: 'assistant', createdAt: now - 58_000, completedAt: now - 40_000, model: sonnet, parts: [run('c1'), run('c2'), run('c3'), { id: 't1', type: 'text', text: 'The session cookie is probably not set.' }] },
    ],
    ...over,
  });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.small-card *, .small-line *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => (x.getAttribute('aria-label') ?? x.textContent).trim() === n).click(), name);
  const said = async (t, scope) => (await t.text(scope)).replace(/\s+/g, ' ').trim();

  for (const [theme, width] of [['dark', 400], ['dark', 300], ['light', 400], ['light', 300]]) {
    await test(`stronger: the card of an agent in circles, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      await t.host({ type: 'state', state: chat({ activity: 'busy', aids: aids({ circle }) }) });
      await t.page.waitForSelector('.notice-line[data-circle]');
      assert.equal(await said(t, '[data-circle]'), 'Same command failed 3 timesLet Opus 5.6 tryIncluded in your Claude plan. Uses more of it than Sonnet.Stop and discussCarry on');
      const look = await t.page.evaluate(() => {
        const b = document.querySelector('[data-circle] .btn');
        const accent = document.createElement('i');
        accent.style.color = 'var(--oh-accent)';
        b.parentElement.append(accent);
        const out = { main: b.classList.contains('primary'), same: getComputedStyle(b).backgroundColor === getComputedStyle(accent).color };
        accent.remove();
        return out;
      });
      assert.deepEqual(look, { main: true, same: true }, "the main button in the engine's colour");
      assert.ok(await fits(t));
      await t.shot(`st-01-circle-${width}-${theme}`);
      await t.page.click('[data-circle] .small-fold');
      assert.match(await said(t, '[data-circle] .small-detail'), /npm test -- login .*question its first idea/);
      assert.ok(await fits(t));
      await t.shot(`st-02-circle-open-${width}-${theme}`);
      for (const b of ['Let Opus 5.6 try', 'Stop and discuss', 'Carry on', 'Dismiss']) await press(t, '[data-circle]', b);
      assert.deepEqual(await acts(t), ['strongerTry', 'circleDiscuss', 'circleCarryOn', 'strongerNo'].map((kind) => ({ kind })));
      // The reply ended: nothing is left to stop. Another model chosen, or none stronger: the card as it always was.
      await t.host({ type: 'patch', patch: { activity: 'idle' } });
      await t.page.waitForFunction(() => /tryIncluded.*Sonnet\.\s*Discuss$/.test(document.querySelector('[data-circle]')?.textContent.trim()) || document.querySelector('[data-circle] .small-links')?.textContent === 'Discuss');
      await t.host({ type: 'patch', patch: { model: opus } });
      await t.page.waitForFunction(() => document.querySelector('[data-circle] .btn').textContent === 'Discuss');
      await t.host({ type: 'patch', patch: { model: sonnet, aids: aids({ circle: { ...circle, offer: undefined } }) } });
      await t.page.waitForFunction(() => document.querySelector('[data-circle] .btn').classList.contains('soft'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`stronger: the card of failing checks, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      await t.host({ type: 'state', state: chat({ aids: aids({ work: work(failed) }) }) });
      await t.page.waitForSelector('.notice-line[data-check="failed"]');
      assert.equal(await said(t, '[data-check]'), '2 tests still failLet Opus 5.6 tryIncluded in your Claude plan. Uses more of it than Sonnet.Try again');
      assert.ok(await fits(t));
      await t.shot(`st-03-checks-${width}-${theme}`);
      await t.page.click('[data-check] .small-fold');
      assert.match(await said(t, '[data-check] .small-detail'), /one try at fixing them\..*expected 41 to be 40/);
      for (const b of ['Let Opus 5.6 try', 'Try again', 'Dismiss']) await press(t, '[data-check]', b);
      assert.deepEqual(await acts(t), ['strongerTry', 'workAgain', 'strongerNo'].map((kind) => ({ kind })));
      await t.page.close();
    });

    await test(`stronger: what came of it is one quiet line, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      const stronger = { ...at, on: opus, solved: 'Opus 5.6 solved it', back: 'Back to Sonnet 5.5' };
      const passed = work({ ...at, status: 'passed', title: 'Tests passed', output: 'ok' });
      await t.host({ type: 'state', state: chat({ model: opus, aids: aids({ stronger, work: passed }) }) });
      await t.page.waitForSelector('[data-stronger="solved"]');
      assert.equal(await said(t, '[data-stronger]'), 'Opus 5.6 solved itBack to Sonnet 5.5');
      assert.equal(await t.page.$('[data-check]'), null, 'one line, not two');
      assert.ok(await fits(t));
      await t.shot(`st-04-solved-${width}-${theme}`);
      await press(t, '[data-stronger]', 'Back to Sonnet 5.5');
      assert.deepEqual(await acts(t), [{ kind: 'strongerBack' }]);
      await t.host({ type: 'patch', patch: { aids: aids({ stronger: { ...stronger, solved: undefined } }) } });
      await t.page.waitForSelector('[data-stronger="open"]');
      assert.equal(await said(t, '[data-stronger]'), 'Back to Sonnet 5.5', 'no claim');
      await t.shot(`st-05-back-${width}-${theme}`);
      await t.host({ type: 'patch', patch: { aids: aids({ stronger, work: work({ ...at, status: 'running', title: 'Running tests', startedAt: Date.now() }) }) } });
      await t.page.waitForSelector('[data-check="running"]');
      assert.equal(await t.page.$('[data-stronger]'), null, 'not while the checks run');
      await t.host({ type: 'patch', patch: { model: sonnet, aids: aids({ stronger }) } });
      await t.page.waitForFunction(() => !document.querySelector('[data-check]'));
      assert.equal(await t.page.$('[data-stronger]'), null, 'another model was chosen');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }
}
