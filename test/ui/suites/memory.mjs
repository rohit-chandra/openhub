// The memory beyond one lesson: rules that were broken, what waits, what was removed, which went with
// a chat, and what an agent changes in OpenHub. `UI_ONLY=memory` runs them. Screenshots: `mem-`.
export default async function ({ test, open, assert, fixtures }) {
  const now = Date.now();
  const DAY = 86_400_000;
  const engine = fixtures.base.engine;
  const at = { engine, sessionId: 'ses_mem' };
  const user = (id, text, files = []) => ({ id, sessionId: 'ses_mem', role: 'user', createdAt: now - 60_000, parts: [{ id: `${id}p`, type: 'text', text }, ...files.map((f, i) => ({ id: `${id}f${i}`, type: 'file', filename: f, mime: 'text/plain' }))] });
  const said = (id, ...parts) => ({ id, sessionId: 'ses_mem', role: 'assistant', createdAt: now - 50_000, completedAt: now - 40_000, parts });
  const text = (t) => ({ id: `t${t.length}`, type: 'text', text: t });
  const aids = (over) => ({ ...fixtures.base.aids, ...over });
  const lessons = (over = {}) => ({ ...fixtures.base.aids.lessons, ...over });
  const mem = (id, t, over = {}) => ({ id, text: t, all: false, from: 'said', at: now - 2 * DAY, always: true, ...over });
  const RULE = mem('pm', 'Use pnpm, never npm', { here: true, run: { never: 'npm', met: 3, right: 3 } });
  const LIST = [RULE, mem('plain', 'Explain changes in plain words', { all: true, here: true }), mem('mig', 'Migrations need a down step', { always: false, when: 'database, migration, schema', here: true }), mem('btn', 'Buttons use the design tokens', { always: false, when: 'button, color, style' })];
  const chat = (aidsOver = {}, over = {}) => ({ ...fixtures.base, sessionId: 'ses_mem', messages: [user('u1', 'Add a birthday column to the users table', ['3 memories']), said('a1', text('The column is there, with a migration.'))], aids: aids(aidsOver), ...over });
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.sheet *, .tool-card *, .small-card *, .small-line *, .mem-sent *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => x.textContent.trim() === n || x.getAttribute('aria-label') === n).click(), name);
  const plain = async (t, sel) => (await t.text(sel)).replace(/\s+/g, ' ');

  for (const [theme, width] of [['dark', 440], ['light', 300]]) {
    await test(`memory: a rule that was broken, asked about and held, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      const met = (over) => ({ lessons: lessons({ list: LIST, met: { ...at, id: 'pm', text: RULE.text, command: 'npm install zod', kind: 'broke', times: 1, ...over } }) });
      await t.host({ type: 'state', state: chat(met()) });
      await t.page.waitForSelector('[data-rule="broke"]');
      assert.match(await plain(t, '[data-rule="broke"]'), /Broke your rule: Use pnpm, never npm ?Fix it/);
      assert.ok(await fits(t));
      await t.shot(`mem-01-broke-${theme}-${width}`);
      await t.page.click('[data-rule="broke"] .small-fold');
      assert.match(await plain(t, '[data-rule="broke"]'), /npm install zod ?It was fine ?Change rule/);
      await t.shot(`mem-02-broke-open-${theme}-${width}`);
      await press(t, '[data-rule="broke"]', 'It was fine');
      await press(t, '[data-rule="broke"]', 'Fix it');
      assert.deepEqual(await acts(t), [{ kind: 'ruleFine' }, { kind: 'ruleFix' }]);
      await t.clearPosted();
      await t.host({ type: 'patch', patch: { aids: aids(met({ kind: 'ask', times: 3, command: 'npm' })) } });
      await t.page.waitForSelector('[data-rule="ask"]');
      assert.match(await plain(t, '[data-rule="ask"]'), /Right 3 times\. Stop npm from now on\? ?Stop it/);
      assert.ok(await fits(t));
      await t.shot(`mem-03-ask-${theme}-${width}`);
      await press(t, '[data-rule="ask"]', 'Stop it');
      // Held: a quiet line, and the step in the reply is no failure.
      const step = { id: 's', type: 'tool', tool: 'Bash', callId: 's', status: 'error', input: { command: 'npm install zod' }, error: 'The user\'s rule stopped this command: "Use pnpm, never npm". `npm install zod` was not run.' };
      await t.host({ type: 'state', state: chat(met({ kind: 'stopped' }), { messages: [user('u1', 'Add zod'), said('a1', step, text('Added zod with pnpm.'))] }) });
      await t.page.waitForSelector('[data-rule="stopped"]');
      assert.match(await plain(t, '[data-rule="stopped"]'), /Stopped 1 command: Use pnpm, never npm ?Allow once ?Only warn/);
      assert.match(await plain(t, '.msg.assistant'), /Stopped by your rule/);
      assert.doesNotMatch(await plain(t, '.msg.assistant'), /failed/);
      assert.ok(await fits(t));
      await t.shot(`mem-04-stopped-${theme}-${width}`);
      await press(t, '[data-rule="stopped"]', 'Allow once');
      await press(t, '[data-rule="stopped"]', 'Only warn');
      assert.deepEqual(await acts(t), [{ kind: 'lessonStop', id: 'pm', on: true }, { kind: 'ruleOnce' }, { kind: 'lessonStop', id: 'pm', on: false }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`memory: what this chat was given, and leaving one out, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      await t.host({ type: 'state', state: chat({ lessons: lessons({ list: LIST }) }) });
      await t.page.waitForSelector('.msg.user .chip');
      await press(t, '.msg.user', '3 memories');
      await t.page.waitForSelector('.mem-sent');
      assert.equal((await t.page.$$('.mem-sent > div')).length, 3, 'the one that did not fit is not there');
      assert.ok(await fits(t));
      await t.shot(`mem-05-sent-${theme}-${width}`);
      await press(t, '.mem-sent > div:nth-child(3)', 'Not in this chat');
      await t.host({ type: 'patch', patch: { aids: aids({ lessons: lessons({ list: LIST.map((l) => (l.id === 'mig' ? { ...l, here: false, skipped: true } : l)) }) }) } });
      await t.page.waitForSelector('.mem-sent .off');
      await press(t, '.mem-sent .off', 'Use it again');
      await press(t, '.mem-sent', 'All memory');
      assert.deepEqual(await acts(t), [{ kind: 'lessonSkip', id: 'mig', on: true }, { kind: 'lessonSkip', id: 'mig', on: false }, { kind: 'cardOpen' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`memory: the list with what waits, what fits and what was removed, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 1240);
      const waiting = [mem('w1', 'Keep functions short', { at: now - 8 * DAY }), mem('w2', 'When pnpm test fails, try pnpm codegen first', { from: 'fixed' })];
      const removed = [mem('r1', 'Use tabs, not spaces')];
      const list = [...LIST, mem('old', 'Use npm for scripts', { against: { id: 'pm', text: RULE.text } })];
      await t.host({ type: 'state', state: chat({ lessons: lessons({ list, waiting, removed }) }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('[data-memory="waiting"]');
      const kept = await plain(t, '[data-memory="kept"]');
      assert.match(kept, /In every chat.*Use pnpm, never npm.*Warns about npm, broken 3 times · Stop it instead.*Says the opposite of: Use pnpm, never npm Keep this one Keep the other ?Only when it fits · 2 ?Removed · 1/);
      assert.match(kept, /5 saved · 3 sent in this chat, about \d+ tokens/);
      assert.doesNotMatch(kept, /Buttons use the design tokens/, 'folded');
      assert.ok(await fits(t));
      await new Promise((r) => setTimeout(r, 550));
      await t.shot(`mem-06-list-${theme}-${width}`);
      const folds = await t.page.$$('.mem-fold');
      for (const f of folds) await f.click();
      await t.page.waitForSelector('[data-removed-id="r1"]');
      assert.match(await plain(t, '[data-memory="kept"]'), /Buttons use the design tokens.*Use tabs, not spaces ?Restore ?Erase for good/);
      assert.ok(await fits(t));
      await t.shot(`mem-07-open-${theme}-${width}`);
      await t.clearPosted();
      await press(t, '[data-waiting-id="w1"]', 'Keep');
      await press(t, '[data-waiting-id="w2"]', 'No');
      await press(t, '[data-removed-id="r1"]', 'Restore');
      await press(t, '[data-removed-id="r1"]', 'Erase for good');
      await press(t, '[data-lesson-id="pm"]', 'Stop it instead');
      await press(t, '[data-lesson-id="old"]', 'Keep the other');
      await press(t, '.lessons', 'Export');
      assert.deepEqual(await acts(t), [{ kind: 'lessonKeep', id: 'w1' }, { kind: 'lessonRemove', id: 'w2' }, { kind: 'lessonRestore', id: 'r1' }, { kind: 'lessonErase', id: 'r1' }, { kind: 'lessonStop', id: 'pm', on: true }, { kind: 'lessonRemove', id: 'old' }, { kind: 'lessonsExport' }]);
      await t.clearPosted();
      await press(t, '[data-lesson-id="btn"]', 'Edit: Buttons use the design tokens');
      await t.page.waitForSelector('.lesson-editor');
      await press(t, '.lesson-editor', 'Every chat');
      assert.ok(await fits(t));
      await t.shot(`mem-08-when-${theme}-${width}`);
      await press(t, '.lesson-editor', 'Save');
      assert.deepEqual(await acts(t), [{ kind: 'lessonEdit', id: 'btn', text: 'Buttons use the design tokens', all: false, always: true }]);
      await t.clearPosted();
      const input = await t.page.$('.lessons input[type="file"]');
      await t.page.evaluate((el) => {
        const d = new DataTransfer();
        d.items.add(new File(['{"openhubMemory":1}'], 'm.json', { type: 'application/json' }));
        el.files = d.files;
        el.dispatchEvent(new Event('change', { bubbles: true }));
      }, input);
      for (let i = 0; i < 40 && !(await acts(t)).length; i++) await new Promise((r) => setTimeout(r, 50));
      assert.deepEqual(await acts(t), [{ kind: 'lessonsImport', content: '{"openhubMemory":1}' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`memory: what an agent changes in OpenHub, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 640);
      const done = { ...at, changes: [{ key: 'notifications.sound', label: 'Notifications: sound', from: true, to: false }, { key: 'avatar.moves', label: 'Avatar: moves', from: 'all', to: 'subtle' }] };
      const call = (args, output) => ({ id: args.what, type: 'tool', tool: 'mcp__openhub_vault__openhub_app', callId: args.what, status: 'completed', input: args, output });
      await t.host({ type: 'state', state: chat({ app: { done } }, { messages: [user('u1', 'Turn the sound off and calm Agent Smith down'), said('a1', call({ action: 'set', what: 'notifications.sound', value: 'false' }, 'ok'), text('Both are changed.'))] }) });
      await t.page.waitForSelector('[data-app="done"]');
      assert.match(await plain(t, '[data-app="done"]'), /Changed 2 settings: Notifications: sound off, Avatar: moves subtle ?Undo/);
      assert.match(await plain(t, '.msg.assistant'), /OpenHub ?set notifications\.sound/);
      assert.ok(await fits(t));
      await t.shot(`mem-09-changed-${theme}-${width}`);
      await press(t, '[data-app="done"]', 'Undo');
      const ask = { id: 'app1', engine, kind: 'set', title: 'Turn on Auto mode?', note: 'Agents then run commands without asking you.', yes: 'Turn on', no: 'Keep asking' };
      await t.host({ type: 'state', state: chat({ app: { ask } }, { activity: 'busy' }) });
      await t.page.waitForSelector('[data-app="set"]');
      // What it means is in view before anyone clicks.
      assert.match(await plain(t, '[data-app="set"]'), /Turn on Auto mode\? ?Turn on ?Agents then run commands without asking you\. ?Keep asking/);
      assert.ok(await fits(t));
      await t.shot(`mem-10-ask-${theme}-${width}`);
      await press(t, '[data-app="set"]', 'Keep asking');
      await t.host({ type: 'patch', patch: { aids: aids({ app: { ask: { ...ask, id: 'app2', kind: 'forget', title: 'Forget: Use pnpm, never npm?', note: 'The agent asked for this. You can restore it later.', yes: 'Forget', no: 'Keep it' } } }) } });
      await t.page.waitForSelector('[data-app="forget"]');
      await t.shot(`mem-11-forget-${theme}-${width}`);
      await press(t, '[data-app="forget"]', 'Forget');
      await t.host({ type: 'state', state: chat({ app: { place: { ...at, text: 'Only you can type a key', label: 'Open API keys', key: 'providers' } } }) });
      await t.page.waitForSelector('[data-app="place"]');
      await t.shot(`mem-12-key-${theme}-${width}`);
      await press(t, '[data-app="place"]', 'Open API keys');
      assert.deepEqual(await acts(t), [{ kind: 'appUndo' }, { kind: 'appNo', id: 'app1' }, { kind: 'appYes', id: 'app2' }, { kind: 'appOpen' }]);
      // Asked by the user, saved at once; and what came back after a loss.
      await t.host({ type: 'state', state: chat({ lessons: lessons({ list: LIST, restored: 4, saved: { ...at, id: 'x', all: false, asked: 'Show dates in local time' } }) }) });
      await t.page.waitForSelector('[data-lesson="saved"]');
      assert.match(await plain(t, '.messages'), /Saved, because you asked: Show dates in local time ?Undo ?All memory.*4 memories came back from the copy in your home folder/);
      assert.ok(await fits(t));
      await t.shot(`mem-13-saved-${theme}-${width}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }
}
