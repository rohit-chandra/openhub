// "getting ready" beside the model while a local model is loaded as the user writes. Screenshots: load-*.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const model = { providerId: 'ollama', modelId: 'qwen3-coder:30b' };
  const state = (extra = {}) => ({
    ...fixtures.base,
    engine: 'direct',
    sessionId: undefined,
    messages: [],
    model,
    effort: undefined,
    providers: [{ id: 'ollama', name: 'Ollama', connected: true, local: true, models: [{ ...model, name: 'qwen3-coder:30b' }, { providerId: 'ollama', modelId: 'qwen3:8b', name: 'qwen3:8b' }] }],
    ...extra,
  });
  const show = async (extra, theme = 'dark', width = 420, height = 470) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state: state(extra) });
    await sleep(400);
    return t;
  };
  const label = (t) => t.page.$eval('.chip-loading', (el) => (el.getClientRects().length ? el.textContent : 'hidden')).catch(() => undefined);
  const said = (t) => t.page.evaluate(() => [...document.querySelectorAll('[data-announcer] p')].map((p) => p.textContent));
  const close = async (t) => {
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  };

  await test('loading ahead: the host hears of a message once it is begun, not when the box gets the cursor', async () => {
    const t = await show();
    await t.clearPosted();
    await t.page.focus('.composer textarea');
    await sleep(200);
    assert.equal((await t.posted('composing')).length, 0);
    await t.page.keyboard.type('Explain the refund fl');
    assert.equal((await t.posted('composing')).length, 1);
    // Another model halfway: told again with the next key.
    await t.host({ type: 'patch', patch: { model: { providerId: 'ollama', modelId: 'qwen3:8b' } } });
    await t.page.keyboard.type('ow');
    assert.equal((await t.posted('composing')).length, 2);
    await close(t);
  });

  await test('loading ahead: "getting ready" stands beside the model, is said once, and goes', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show({}, theme);
      await t.page.focus('.composer textarea');
      await t.page.keyboard.type('Explain the refund fl');
      assert.equal(await label(t), undefined);
      await t.host({ type: 'patch', patch: { modelLoading: model } });
      await sleep(200);
      assert.equal(await label(t), 'getting ready');
      assert.match(await t.page.$eval('.model-chip', (b) => b.getAttribute('aria-label')), /^Model: qwen3-coder:30b.*, getting ready\. Engine/);
      assert.deepEqual((await said(t)).filter((x) => /ready/.test(x)), ['qwen3-coder:30b is getting ready.']);
      // The cursor stays where the user writes.
      assert.equal(await t.page.evaluate(() => document.activeElement.tagName), 'TEXTAREA');
      await t.shot(`load-getting-ready-${theme}`);
      await t.host({ type: 'patch', patch: { modelLoading: null } }); // as the host sends what is cleared
      await sleep(100);
      assert.equal(await label(t), undefined);
      assert.doesNotMatch(await t.page.$eval('.model-chip', (b) => b.getAttribute('aria-label')), /getting ready/);
      await close(t);
    }
  });

  await test('loading ahead: only for the model of this chat', async () => {
    const t = await show({ modelLoading: { providerId: 'ollama', modelId: 'qwen3:8b' } });
    assert.equal(await label(t), undefined);
    await t.host({ type: 'patch', patch: { engine: 'codex', modelLoading: model } });
    await sleep(100);
    assert.equal(await label(t), undefined);
    await close(t);
  });

  await test('loading ahead: in a narrow view the label gives way, not a button', async () => {
    for (const width of [300, 240]) {
      const t = await show({}, 'dark', width);
      const controls = () => t.page.$$eval('.input-row button', (els) => els.filter((e) => e.getClientRects().length).map((e) => e.getAttribute('aria-label')?.replace(', getting ready', '') ?? e.title));
      const before = await controls();
      await t.host({ type: 'patch', patch: { modelLoading: model } });
      await sleep(200);
      assert.deepEqual(await controls(), before);
      assert.ok(await t.page.$eval('.input-row', (row) => [...row.children].every((c) => c.getBoundingClientRect().right <= row.getBoundingClientRect().right + 1)), `the row fits at ${width}`);
      assert.match(await t.page.$eval('.model-chip', (b) => b.getAttribute('aria-label')), /getting ready/);
      await t.shot(`load-narrow-${width}`);
      await close(t);
    }
  });
}
