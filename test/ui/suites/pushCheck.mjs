// The secret check before an agent pushes, as the user meets it: the tick box under "Pushes" in
// the "Commits and pull requests" sheet, the same setting as the first row of agent setup's
// essentials, and a stopped push as a failed command that carries the hook's message.
// Screenshots are prefixed `pc-`; two of them feed the feature gallery (docs/images/features/sources.json).
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
// What `blockMessage` (src/core/pushCheck.ts) prints for one invented finding; test/unit/pushCheck.test.ts keeps the file equal to it.
const blocked = readFileSync(path.join(root, 'test/fixtures/push-blocked.txt'), 'utf8');
const catalog = JSON.parse(readFileSync(path.join(root, 'src/core/harnessCatalog.json'), 'utf8')).entries;

export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const git = (patch = {}) => ({ ...fixtures.base.git, ...patch });
  const chat = {
    ...fixtures.base,
    sessionId: 'ses_p',
    sessions: [{ id: 'ses_p', engine: 'claude-code', title: 'Add the staging config', createdAt: now - 600_000, updatedAt: now - 60_000 }, ...fixtures.base.sessions],
    messages: [
      { id: 'u1', sessionId: 'ses_p', role: 'user', createdAt: now - 120_000, parts: [{ id: 'u1p', type: 'text', text: 'Commit the staging config and push it.' }] },
      {
        id: 'a1',
        sessionId: 'ses_p',
        role: 'assistant',
        createdAt: now - 110_000,
        completedAt: now - 100_000,
        parts: [
          { id: 'a1t', type: 'tool', tool: 'Bash', callId: 'c1', status: 'completed', title: 'git commit -m "Add the staging config"', input: { command: 'git commit -m "Add the staging config"', description: 'Commit' }, output: '[main 0000000] Add the staging config', startedAt: now - 109_000, endedAt: now - 108_000 },
          { id: 'a1u', type: 'tool', tool: 'Bash', callId: 'c2', status: 'error', title: 'git push origin main', input: { command: 'git push origin main', description: 'Push' }, error: `${blocked}error: failed to push some refs to 'origin'`, startedAt: now - 107_000, endedAt: now - 105_000 },
          { id: 'a1p', type: 'text', text: 'The push was stopped: line 3 of config/example.env holds a password. I will not work around the check. Shall I take the value out and rewrite the commit?' },
        ],
      },
    ],
  };

  for (const [width, theme] of [[400, 'dark'], [400, 'light'], [300, 'dark']]) {
    await test(`push check: the tick box under Pushes in the Commits and pull requests sheet (${width} px, ${theme})`, async () => {
      // A short panel, so the sheet's title and its last sections are in one picture.
      const t = await open(theme, width, width === 400 ? 700 : 900);
      await t.host({ type: 'state', state: { ...fixtures.base, git: git({ removed: 3, vscodeCoAuthor: 'off' }) } });
      await t.host({ type: 'patch', patch: { panel: { name: 'git', nonce: 7300 + width } } });
      await t.page.waitForSelector('.sheet[aria-label="Commits and pull requests"]');
      const row = '.git-check[data-git="secret-check"]';
      // Its own heading, between the pull request check and "Outside OpenHub".
      assert.deepEqual(await t.page.$$eval('.sheet h3.guard-section', (els) => els.map((e) => e.textContent).slice(-2)), ['Pushes', 'Outside OpenHub']);
      assert.equal(await t.page.$eval(row, (el) => el.previousElementSibling.textContent), 'Pushes');
      assert.equal(await t.text(row), 'Check for secrets before an agent pushesStops the push when its commits add a token, key or password. Checked on this computer; your own pushes are never checked.');
      assert.equal(await t.page.$eval(`${row} input`, (el) => el.checked), true);
      await t.page.$eval('.sheet-body', (el) => (el.scrollTop = el.scrollHeight));
      await sleep(550);
      const inView = await t.page.$eval(row, (el) => { const r = el.getBoundingClientRect(); const b = el.closest('.sheet-body').getBoundingClientRect(); return r.top >= b.top && r.bottom <= b.bottom && r.right <= b.right + 1; });
      assert.ok(inView, `the row is in view and fits at ${width} px`);
      await t.shot(`pc-01-sheet-pushes-${width}-${theme}`);
      // Unticking asks the host to turn the setting off; the box follows what the host says.
      await t.clearPosted();
      await t.page.click(`${row} input`);
      assert.deepEqual((await t.posted('git')).map((m) => m.action), [{ kind: 'secretCheckBeforePush', on: false }]);
      await t.host({ type: 'patch', patch: { git: git({ removed: 3, vscodeCoAuthor: 'off', secretCheckBeforePush: false }) } });
      assert.equal(await t.page.$eval(`${row} input`, (el) => el.checked), false);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('push check: agent setup shows the same setting, Off when it is off, and a click posts the git action', async () => {
    const t = await open('dark', 400, 900);
    const state = { ...fixtures.base, git: git({ secretCheckBeforePush: false }), agentSetup: { ...fixtures.base.agentSetup, catalog, open: { view: 'setup', nonce: 1 } }, panel: { name: 'agentSetup', nonce: 7400 } };
    await t.host({ type: 'state', state });
    const row = '[data-builtin="secretCheck"]';
    await t.page.waitForSelector(row);
    // Off from the first paint, not only after a click.
    assert.deepEqual(await t.page.$eval(row, (b) => [b.getAttribute('role'), b.getAttribute('aria-checked'), b.querySelector('.as-onoff').textContent, b.title]), ['switch', 'false', 'Off', 'Click to turn it on']);
    await t.clearPosted();
    await t.page.click(row);
    assert.deepEqual(await t.posted('git'), [{ type: 'git', action: { kind: 'secretCheckBeforePush', on: true } }]);
    assert.deepEqual(await t.posted('agentSetup'), [], 'no message of agent setup carries the setting');
    // The row only changes when the host's state does.
    assert.equal(await t.text(`${row} .as-onoff`), 'Off');
    await t.host({ type: 'patch', patch: { git: git({ secretCheckBeforePush: true }) } });
    assert.deepEqual(await t.page.$eval(row, (b) => [b.getAttribute('aria-checked'), b.querySelector('.as-onoff').textContent]), ['true', 'On']);
    // The safety information says the same.
    await t.page.$$eval('.as-links .link-btn', (els) => els[0].click());
    await t.page.waitForSelector('.sheet-back');
    assert.match(await t.text('.sheet-body'), /Secret check before pushOn/);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const [width, theme] of [[400, 'dark'], [300, 'light']]) {
    await test(`push check: a stopped push is a failed command with the hook's message (${width} px, ${theme})`, async () => {
      const t = await open(theme, width, 980);
      await t.host({ type: 'state', state: chat });
      await t.page.waitForSelector('.msg.assistant');
      // The message is what the hook printed, with an invented finding and no value in it.
      assert.ok(blocked.startsWith('OpenHub stopped this push: its secret check found what looks like a secret in the commits being pushed.\n\n  commit 0000000000  config/example.env:3  password  exam••••••\n'));
      assert.doesNotMatch(blocked, /example-password/);
      // Open the failed step if it is folded, and read what it shows.
      const step = await t.page.evaluateHandle(() => [...document.querySelectorAll('.msg.assistant .step, .msg.assistant [data-call], .msg.assistant .tool')].find((el) => el.textContent.includes('git push origin main')));
      assert.ok(step.asElement(), 'the push is a step of the reply');
      if (!(await t.page.evaluate(() => document.querySelector('.msg.assistant').textContent.includes('Nothing was pushed')))) {
        await step.asElement().evaluate((el) => (el.querySelector('button, summary, [role="button"]') ?? el).click());
        await sleep(100);
      }
      const text = await t.text('.msg.assistant');
      assert.ok(text.includes('OpenHub stopped this push: its secret check found what looks like a secret in the commits being pushed.'), 'the first line of the message');
      assert.ok(text.includes('config/example.env:3  password  exam••••••'), 'the finding, masked');
      assert.ok(text.includes('Nothing was pushed. What to do:'), 'the next steps');
      assert.ok(text.includes('Only the user can turn it off: the setting opencodeHub.git.secretCheckBeforePush'), 'who may turn it off');
      const over = await t.page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      assert.ok(over <= 1, `the page does not scroll sideways (${over}px)`);
      await t.page.evaluate(() => [...document.querySelectorAll('.msg.assistant *')].find((el) => el.children.length === 0 && el.textContent.includes('git push origin main'))?.scrollIntoView({ block: 'start' }));
      await sleep(550);
      await t.shot(`pc-02-blocked-push-${width}-${theme}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }
}
