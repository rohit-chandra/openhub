const at = Date.now() - 60_000;
const model = { providerId: 'openrouter', modelId: 'qwen/qwen3-coder' };
const user = (id, text) => ({ id, sessionId: 'ses_d', role: 'user', createdAt: at, completedAt: at, parts: [{ id: `${id}p`, type: 'text', text }] });
const reply = (id, parts, more = {}) => ({ id, sessionId: 'ses_d', role: 'assistant', createdAt: at + 1000, completedAt: at + 9000, model, parts, ...more });
const SUMMARY = '**Goal**\n- Refund rules for the shop. Never touch `main.ts`.\n\n**Decided**\n- Refunds: 40 euros at most (legal limit)\n\n**Changed**\n- `src/refund.ts`, `test/refund.test.ts`\n\n**Long outputs kept**\n- bash, id "call_7"';

export default async function ({ test, open, sleep, assert, fixtures }) {
  const state = (messages, more = {}) => ({
    type: 'state',
    state: { ...fixtures.base, engine: 'direct', model, sessions: [{ id: 'ses_d', engine: 'direct', title: 'Refund limit', createdAt: at, updatedAt: at }], sessionId: 'ses_d', messages, ...more },
  });

  await test('a reply whose connection broke says so, with Continue', async () => {
    const t = await open();
    const half = reply('a1', [{ id: 'p1', type: 'text', text: 'There are three causes:\n\n1. The CSV has a byte order mark.\n2. The job starts too early.\n3. The retry' }], { cutBy: 'Groq' });
    await t.host(state([user('u1', 'Why does the nightly import fail?'), half]));
    await t.page.waitForSelector('.cut-card');
    assert.match(await t.text('.cut-card'), /The reply was cut off/);
    assert.match(await t.text('.cut-card'), /The connection to Groq ended before it was complete\./);
    await sleep(550);
    await t.shot('long-cut-off');
    await t.clearPosted();
    await t.page.click('.cut-card .btn.primary');
    assert.deepEqual(await t.posted('continueReply'), [{ type: 'continueReply' }]);
    // While the rest is written there is no card, and a whole reply has none.
    await t.host(state([user('u1', 'Why?'), half], { activity: 'busy' }));
    await sleep(100);
    assert.equal(await t.page.$('.cut-card'), null);
    await t.host(state([user('u1', 'Why?'), half]));
    await t.page.waitForSelector('.cut-card');
    await t.page.click('.cut-card .small-close');
    await sleep(100);
    assert.equal(await t.page.$('.cut-card'), null);
    await t.host(state([user('u1', 'Why?'), half, user('u2', 'Continue'), reply('a2', [{ id: 'p2', type: 'text', text: 'comes too late.' }])]));
    await sleep(100);
    assert.equal(await t.page.$('.cut-card'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('the line about summarized messages opens the summary', async () => {
    const t = await open();
    await t.host(state([user('u1', 'Use the same limit for invoices'), reply('a1', [{ id: 'n1', type: 'notice', level: 'info', text: 'Earlier messages were summarized', detail: SUMMARY }, { id: 'p1', type: 'text', text: 'Invoices over **40 euros** are refused now.' }])]));
    await t.page.waitForSelector('.notice.has-detail');
    assert.match(await t.text('.notice.has-detail'), /^\s*Earlier messages were summarized\s*Show\s*$/);
    await t.page.click('.notice.has-detail .small-link');
    assert.match(await t.text('.notice-detail'), /Never touch main\.ts/);
    assert.equal(await t.page.$eval('.notice.has-detail .small-link', (b) => `${b.textContent} ${b.getAttribute('aria-expanded')}`), 'Hide true');
    await sleep(400);
    await t.shot('long-summarized');
    await t.page.click('.notice.has-detail .small-link');
    assert.equal(await t.page.$('.notice-detail'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('a busy provider is a line over the message box, not an error', async () => {
    const t = await open();
    await t.host(state([user('u1', 'Write a test for the refund limit'), { ...reply('a1', []), completedAt: undefined }], { activity: 'retry', activityDetail: 'Groq is busy, trying again' }));
    await t.page.waitForFunction(() => /Groq is busy, trying again/.test(document.body.textContent));
    await sleep(400);
    await t.shot('long-busy');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
