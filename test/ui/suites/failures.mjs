// A reply that failed for a reason the user can do something about, Codex trying again, OpenCode's
// "Persistent" effort, and Claude's thinking titles. The texts are the ones the engines' real CLIs
// led to (test/e2e/failures.test.ts, thinkingTitles.test.ts). Screenshots are prefixed `fail-`.
export default async function ({ test, open, assert, fixtures, modelPopup }) {
  const now = Date.now();
  const said = (parts, more = {}) => [
    { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: now - 9000, completedAt: now - 9000, parts: [{ id: 'pu', type: 'text', text: 'Give refunds a limit of 40 euros' }] },
    { id: 'm1', sessionId: 'ses_1', role: 'assistant', createdAt: now - 8000, completedAt: now, parts, ...more },
  ];
  const show = async (state, theme = 'dark', width = 400, height = 520) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'idle', ...state } });
    return t;
  };
  const fits = (t) => t.page.$$eval('.app *', (els) => els.filter((e) => e.getClientRects().length && !e.closest('.sr-only, svg') && e.getBoundingClientRect().right > window.innerWidth + 1).map((e) => e.className));
  const done = async (t) => (assert.deepEqual(t.consoleErrors, []), t.page.close());

  const CERT = "This computer does not trust the certificate of the model's server. Behind a company proxy that is usual: set the environment variable NODE_EXTRA_CA_CERTS to your company's certificate file (.pem), then close VS Code and start it again. (unable to verify the first certificate)";
  const MODEL = 'You cannot use this model here. Its name may be wrong, or your account or key has no access to it. Choose another model. (The model `gpt-9` does not exist or you do not have access to it.)';
  await test('failures: a reply says in plain words why it failed, and fits a narrow view', async () => {
    for (const [name, error] of [['certificate', CERT], ['model', MODEL]])
      for (const [theme, width] of [['dark', 400], ['light', 300]]) {
        const t = await show({ messages: said([], { error }), canRetry: true }, theme, width);
        assert.equal(await t.page.$eval('.msg .notice.error', (e) => e.textContent), error);
        assert.deepEqual(await fits(t), []);
        assert.ok(await t.page.$('.btn.retry'), 'it can be sent again');
        await t.shot(`fail-${name}-${width}-${theme}`);
        await done(t);
      }
  });

  await test('failures: Codex that cannot reach its server says that it tries again, and why it may fail', async () => {
    const parts = [{ id: 'n1', type: 'notice', level: 'warn', text: "Codex cannot reach its server and keeps trying. Check your internet connection. Behind a company proxy Codex may not trust its certificate: set the environment variable CODEX_CA_CERTIFICATE to your company's certificate file (.pem), then close VS Code and start it again." }];
    const messages = said(parts);
    delete messages[1].completedAt;
    const t = await show({ engine: 'codex', activity: 'retry', activityDetail: 'Codex: Reconnecting... waiting for network', messages });
    await t.page.waitForFunction(() => /Reconnecting/.test(document.querySelector('.app').innerText), { timeout: 5000 });
    assert.deepEqual(await fits(t), []);
    await t.shot('fail-codex-retry');
    await done(t);
  });

  await test('failures: the titles of a thought are one line each once it is opened', async () => {
    const lines = ['Reading the refund rules.', 'Comparing the two limits.', 'Choosing where the check goes.'];
    const t = await show({ messages: said([{ id: 'r1', type: 'reasoning', text: `${lines.join('\n')}\n` }, { id: 't1', type: 'text', text: 'The check goes into `src/refund.ts`.' }]) });
    await t.page.click('.step.reasoning .step-head').catch(async () => {
      await t.page.click('.steps-head, .work-head, [aria-expanded="false"].step-head, .turn-steps button');
      await t.page.click('.step.reasoning .step-head');
    });
    const tops = await t.page.$eval('.reasoning-text', (e) => { const r = document.createRange(), tops = new Set(); r.selectNodeContents(e); for (const b of r.getClientRects()) tops.add(Math.round(b.top)); return tops.size; });
    assert.equal(tops, 3);
    await t.shot('fail-thinking-titles');
    await done(t);
  });

  await test('failures: OpenCode’s Persistent effort is last, explained, and marked as one that uses more', async () => {
    const model = { ...fixtures.conversation.providers[0].models[0], name: 'GPT-6.3 Astra', efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }, { id: 'persistent' }], defaultEffort: 'medium' };
    const t = await show({ engine: 'opencode', providers: [{ ...fixtures.conversation.providers[0], models: [model] }], effort: 'persistent' }, 'dark', 400, 620);
    await t.page.waitForSelector('.model-chip.costly');
    await modelPopup(t);
    const slider = await t.page.$eval('.effort-row', (e) => e.textContent);
    assert.match(slider, /Persistent/);
    assert.match(slider, /Keeps working until the task is done and checked/);
    assert.match(slider, /Can use your limits much faster/);
    await t.shot('fail-persistent');
    assert.ok(await t.page.$eval('.effort-hint', (e) => { const r = e.getBoundingClientRect(), p = e.closest('.model-pop').getBoundingClientRect(); return r.left >= p.left && r.right <= p.right && e.scrollWidth <= e.clientWidth; }), 'the explanation stays inside the popup');
    await done(t);
  });
}
