// The model picker: the newest version of every family on top, the one in use below it, and a NEW tag.
export default async function ({ test, open, assert, fixtures }) {
  await test('models: a newer version stands above the one in use, with a NEW tag until it was used', async () => {
    const m = (modelId, name, resolvedId) => ({ providerId: 'claude-code', modelId, name, resolvedId });
    const models = [m('opus', 'Opus 5.6', 'claude-opus-5-6'), m('sonnet', 'Sonnet 5.6', 'claude-sonnet-5-6'), m('claude-opus-5-5', 'Opus 5.5'), m('haiku', 'Haiku 5.5', 'claude-haiku-5-5'), m('fable', 'Fable 5.2', 'claude-fable-5-2'), m('claude-opus-4-8', 'Opus 4.8')];
    const t = await open('dark', 700, 640);
    await t.host({ type: 'state', state: { ...fixtures.conversation, engine: 'claude-code', providers: [{ id: 'claude-code', name: 'Claude Code', connected: true, models }], model: { providerId: 'claude-code', modelId: 'claude-opus-5-5' }, recentModels: [{ providerId: 'claude-code', modelId: 'claude-opus-5-5' }] } });
    await t.page.click('.model-chip');
    await t.page.waitForSelector('.model-pop .model-row');
    const groups = () => t.page.$$eval('.model-pop .model-group', (els) => els.map((g) => [g.querySelector('h3').textContent, ...[...g.querySelectorAll('.model-name')].map((e) => e.textContent.trim())]));
    assert.deepEqual(await groups(), [['Newest', 'Opus 5.6NEW', 'Sonnet 5.6NEW', 'Haiku 5.5', 'Fable 5.2'], ['Recently used', 'Opus 5.5']]);
    assert.equal(await t.page.evaluate(() => document.activeElement.closest('.model-row').querySelector('.model-name').textContent), 'Opus 5.5', 'the keyboard starts on the model in use');
    await t.shot('mod-01-newest-dark');
    await t.host({ type: 'patch', patch: { model: { providerId: 'claude-code', modelId: 'opus' }, recentModels: [{ providerId: 'claude-code', modelId: 'opus' }, { providerId: 'claude-code', modelId: 'claude-opus-5-5' }] } });
    await t.page.waitForFunction(() => document.querySelector('.model-pop .model-row.active .model-name')?.textContent === 'Opus 5.6');
    assert.deepEqual(await groups(), [['Newest', 'Opus 5.6', 'Sonnet 5.6', 'Haiku 5.5', 'Fable 5.2'], ['Recently used', 'Opus 5.5']]);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
