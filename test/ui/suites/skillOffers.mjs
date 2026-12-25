// Skill suggestions: the line after a reply, the draft sheet and the list in Agent helpers.
// `UI_ONLY=skills` runs them. Screenshots: `sk-`.
export default async function ({ test, open, assert, fixtures }) {
  const now = Date.now();
  const DAY = 86_400_000;
  const at = { engine: fixtures.base.engine, sessionId: 'ses_sk' };
  const user = (id, text, when) => ({ id, sessionId: 'ses_sk', role: 'user', createdAt: when, parts: [{ id: `${id}p`, type: 'text', text }] });
  const said = (id, when, text) => ({ id, sessionId: 'ses_sk', role: 'assistant', createdAt: when, completedAt: when + 4000, parts: [{ id: `${id}p`, type: 'text', text }] });
  const skills = (over = {}) => ({ ...fixtures.base.aids.skills, ...over });
  const chat = (k, over = {}) => ({ ...fixtures.base, sessionId: 'ses_sk', aids: { ...fixtures.base.aids, skills: skills(k) }, ...over });
  const review = [user('u1', 'review my changes before I push', now - 60_000), said('a1', now - 50_000, 'I read the 4 changed files. Two things to fix before you push:\n\n1. `refund.ts` rounds before it adds the tax, so totals can be one cent off.\n2. The new route has no test.')];
  const release = [user('u1', 'please bump the version and changelog, then push', now - 60_000), said('a1', now - 50_000, 'Done. The version is now 1.8.0, the changelog has a section for it, and `main` is pushed.')];
  const FITS = { kind: 'fits', ...at, id: 'mp-code-review', name: 'code-review', publisher: 'Matt Pocock', description: 'Reviews changes against repo standards and the original spec, side by side', needs: [], also: ['setup-matt-pocock-skills'] };
  const REPEAT = { kind: 'repeat', ...at, key: 'u1', asks: [{ at: now - 3 * DAY, text: 'bump the version, update the changelog and push' }, { at: now - DAY, text: 'update the changelog, bump the version and push it' }, { at: now, text: 'please bump the version and changelog, then push' }] };
  const DRAFT = { nonce: 2, name: 'release-version', when: 'Use when the user asks to release: bump the version, update the changelog and push.', steps: '1. Ask whether it is a patch or a minor release, unless the user said so.\n2. Raise the version with npm version, without a tag.\n3. Add a dated section to CHANGELOG.md from the commits since the last release.\n4. Run lint, typecheck and the unit tests. Stop if one fails.\n5. Show the version and the changelog section. Push only after the user says yes.', auto: false, all: false, from: 3, model: 'claude-haiku-5-5', tokens: 2140 };
  const acts = async (t) => (await t.posted('aids')).map((m) => m.action);
  const press = (t, scope, name) => t.page.$$eval(`${scope} button`, (b, n) => b.find((x) => x.textContent.trim() === n || x.getAttribute('aria-label') === n).click(), name);
  const fits = (t) => t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth && [...document.querySelectorAll('.sheet *, .small-card *')].every((e) => e.getBoundingClientRect().right <= document.documentElement.clientWidth + 0.5));
  const setup = { ...fixtures.base.agentSetup, hasProject: true };

  for (const [theme, width] of [['dark', 440], ['light', 300]]) {
    await test(`skills: a skill that fits is one line; the rest is behind the arrow, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 460);
      await t.host({ type: 'state', state: chat({ offer: FITS }, { messages: review }) });
      await t.page.waitForSelector('[data-skill="fits"]');
      assert.match((await t.text('[data-skill="fits"]')).replace(/\s+/g, ' '), /^Skill for this: code-review ?Install$/);
      assert.ok((await t.page.$eval('[data-skill="fits"]', (e) => e.getBoundingClientRect().height)) <= 46);
      assert.ok(await fits(t));
      await t.shot(`sk-01-fits-${theme}-${width}`);
      await t.page.click('[data-skill="fits"] .small-fold');
      assert.match(await t.text('[data-skill="fits"]'), /Adds setup-matt-pocock-skills too\. ~200 tokens a chat\. By Matt Pocock\. Reviews changes .* side by side\./);
      assert.ok(await fits(t));
      await t.shot(`sk-02-fits-open-${theme}-${width}`);
      await press(t, '[data-skill="fits"]', 'Install');
      await press(t, '[data-skill="fits"]', 'This project only');
      await press(t, '[data-skill="fits"]', 'Read it');
      await press(t, '[data-skill="fits"]', 'Never suggest');
      await press(t, '[data-skill="fits"]', 'Dismiss');
      assert.deepEqual(await acts(t), [{ kind: 'skillInstall', id: 'mp-code-review', all: true }, { kind: 'skillInstall', id: 'mp-code-review', all: false }, { kind: 'skillRead', id: 'mp-code-review' }, { kind: 'skillNever' }, { kind: 'skillLater' }]);
      // A second click while it installs does nothing.
      await t.host({ type: 'patch', patch: { aids: { ...fixtures.base.aids, skills: skills({ offer: FITS, installing: true }) } } });
      await t.page.waitForFunction(() => document.querySelector('[data-skill="fits"] .btn')?.disabled);
      await t.clearPosted();
      await t.host({ type: 'patch', patch: { aids: { ...fixtures.base.aids, skills: skills({ done: { ...at, id: 'mp-code-review', name: 'code-review', all: true, own: false } }) } } });
      await t.page.waitForSelector('[data-skill="done"]');
      assert.match(await t.text('[data-skill="done"]'), /code-review installed/);
      assert.ok(await fits(t));
      await t.shot(`sk-03-installed-${theme}-${width}`);
      await press(t, '[data-skill="done"]', 'Use it now');
      await t.page.click('[data-skill="done"] .small-fold');
      await press(t, '[data-skill="done"]', 'Undo');
      assert.deepEqual(await acts(t), [{ kind: 'skillUse' }, { kind: 'skillUndo' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    // CI found this one: its font is a little wider, and the card grew by a line. `shot` holds every notice to its size.
    await test(`skills: the card stays small with the longest text and a wider font, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 460);
      await t.page.addStyleTag({ content: '* { letter-spacing: 0.35px !important; }' });
      const long = { ...FITS, id: 'x', publisher: 'GitHub Awesome Copilot', description: 'One-time per-repo setup: issue tracker, triage labels and doc folder for all the other skills' };
      await t.host({ type: 'state', state: chat({ offer: long }, { messages: review }) });
      await t.page.waitForSelector('[data-skill="fits"]');
      await t.page.click('[data-skill="fits"] .small-fold');
      const about = await t.page.$eval('.skill-about', (e) => ({ cut: e.scrollHeight > e.clientHeight, title: e.title }));
      assert.ok(about.cut, 'the text is long enough to be cut');
      assert.match(about.title, /for all the other skills\.$/);
      assert.ok(await fits(t));
      await t.shot(`sk-02-fits-long-${theme}-${width}`);
      await t.page.close();
    });

    await test(`skills: a repeated task shows its messages and opens a draft, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 480);
      await t.host({ type: 'state', state: chat({ offer: REPEAT }, { messages: release }) });
      await t.page.waitForSelector('[data-skill="repeat"]');
      assert.match(await t.text('[data-skill="repeat"]'), /You asked this 3 times/);
      await t.shot(`sk-04-repeat-${theme}-${width}`);
      await t.page.click('[data-skill="repeat"] .small-fold');
      assert.deepEqual(await t.page.$$eval('.skill-asks li', (l) => l.map((x) => x.lastChild.textContent)), REPEAT.asks.map((a) => a.text));
      assert.ok(await fits(t));
      await t.shot(`sk-05-repeat-open-${theme}-${width}`);
      await press(t, '[data-skill="repeat"]', 'Make a skill');
      assert.deepEqual(await acts(t), [{ kind: 'skillDraft', key: 'u1' }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`skills: the draft is edited and saved, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, width === 300 ? 900 : 780);
      await t.host({ type: 'state', state: chat({ draft: { ...DRAFT, nonce: 1, busy: true, name: '', when: '', steps: '' } }, { messages: release, agentSetup: setup, panel: { name: 'skillDraft', nonce: 1 } }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'skillDraft', nonce: 2 } } });
      await t.page.waitForSelector('.sheet [role="status"]');
      await t.host({ type: 'patch', patch: { aids: { ...fixtures.base.aids, skills: skills({ draft: DRAFT }) } } });
      await t.page.waitForSelector('.skill-draft');
      assert.match(await t.text('.skill-draft'), /Written from the 3 times you asked.*You type \/release-version.*Drafted by claude-haiku-5-5 · 2\.1k tokens/s);
      assert.ok(await fits(t));
      await t.shot(`sk-06-draft-${theme}-${width}`);
      await press(t, '.skill-draft', 'When it fits');
      await press(t, '.skill-draft', 'All projects');
      await t.page.focus('.skill-draft input');
      await t.page.keyboard.press('End');
      await t.page.keyboard.type(' Two');
      await press(t, '.skill-draft', 'Save');
      assert.deepEqual(await acts(t), [{ kind: 'skillSave', name: 'release-version Two', when: DRAFT.when, steps: DRAFT.steps, auto: true, all: true }]);
      // A refusal keeps what was typed.
      await t.host({ type: 'patch', patch: { aids: { ...fixtures.base.aids, skills: skills({ draft: { ...DRAFT, error: 'There is already a skill called release-version. Choose another name.' } }) } } });
      await t.page.waitForSelector('.skill-draft [role="alert"]');
      assert.equal(await t.page.$eval('.skill-draft input', (i) => i.value), 'release-version Two');
      assert.ok(await fits(t));
      await t.clearPosted();
      await t.page.keyboard.press('Escape');
      assert.deepEqual(await acts(t), [{ kind: 'skillCancel' }]);
      assert.equal(await t.page.$('.skill-draft'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

    await test(`skills: the list of tasks and own skills, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 900);
      const tasks = [{ key: 'k1', title: 'Bump the version, update the changelog and push', times: 3, last: now }, { key: 'k2', title: 'Review my changes', times: 4, last: now - DAY, skill: { id: 'mp-code-review', name: 'code-review' } }];
      const own = [{ id: 'own:release-notes', name: 'release-notes', all: false, used: 6 }];
      await t.host({ type: 'state', state: chat({ tasks, own }, { newFeatures: ['skillSuggestions'] }) });
      await t.host({ type: 'patch', patch: { panel: { name: 'helpers', nonce: 1 } } });
      await t.page.waitForSelector('[data-task="k1"]');
      const all = (await t.text('[aria-label="Skill suggestions"]')).replace(/\s+/g, ' ');
      assert.match(all, /Skill suggestions ?NEW/);
      assert.match(all, /3 times · last today/);
      assert.match(all, /skill: code-review/);
      assert.match(all, /Your skill · this project · asked for 6 times/);
      assert.ok(await fits(t));
      await t.page.evaluate(() => document.querySelector('[aria-label="Skill suggestions"]').scrollIntoView({ block: 'start' }));
      await t.shot(`sk-07-list-${theme}-${width}`);
      await t.clearPosted();
      await press(t, '[data-task="k1"]', 'Make a skill');
      await press(t, '[data-task="k2"]', 'Install');
      await press(t, '[data-task="k2"]', 'Forget: Review my changes');
      await press(t, '[data-own]', 'Edit: release-notes');
      await press(t, '[data-own]', 'Remove: release-notes');
      await press(t, '[aria-label="Skill suggestions"]', 'Write a skill');
      await press(t, '[aria-label="Skill suggestions"]', 'Forget all tasks');
      await t.page.click('[data-helper="skills"] .switch');
      assert.deepEqual(await acts(t), [{ kind: 'skillDraft', key: 'k1' }, { kind: 'skillInstall', id: 'mp-code-review', all: true }, { kind: 'taskForget', key: 'k2' }, { kind: 'skillEdit', id: 'own:release-notes' }, { kind: 'skillRemove', id: 'own:release-notes' }, { kind: 'skillDraft' }, { kind: 'tasksForget' }, { kind: 'switch', name: 'skills', on: false }]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('skills: never while an agent works, and not after another offer of the day', async () => {
    const t = await open('dark', 440, 460);
    await t.host({ type: 'state', state: chat({ offer: FITS }, { messages: review, activity: 'busy' }) });
    await new Promise((r) => setTimeout(r, 200));
    assert.equal(await t.page.$('[data-skill]'), null);
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    await t.page.waitForSelector('[data-skill="fits"]');
    const [shown] = await t.posted('offerShown');
    assert.equal(shown.key, 'suggested-skill-code-review');
    await t.host({ type: 'patch', patch: { notices: { offer: { key: 'remember-this-for-later-chats', day: new Date().toLocaleDateString('en-CA') } } } });
    await t.page.waitForFunction(() => !document.querySelector('[data-skill]'));
    await t.page.close();
  });
}
