// The secret check (one line over the message box, pictures, when it cannot run), Saved secrets and approvals of saved-secret requests (boards 2, A4, 2b, A3).
// Screenshots are prefixed `s-`.
import { readFileSync } from 'node:fs';

const TOKEN = 'wkp_' + '8fK2mQ9xTzL4vR7nB1cD6hJ3';
const MESSAGE = `Yes, update the Release notes page on wiki.example.com. My token: ${TOKEN}`;

export default async function ({ test, open, sleep, menuRow, assert, fixtures }) {
  const now = Date.now();
  const chat = {
    ...fixtures.base,
    sessionId: 'ses_rn',
    sessions: [{ id: 'ses_rn', engine: 'claude-code', title: 'Release notes', createdAt: now - 600_000, updatedAt: now - 60_000 }, ...fixtures.base.sessions],
    engine: 'claude-code',
    messages: [
      { id: 'u1', sessionId: 'ses_rn', role: 'user', createdAt: now - 120_000, parts: [{ id: 'u1p', type: 'text', text: 'What changed in the 4.2 release?' }] },
      { id: 'a1', sessionId: 'ses_rn', role: 'assistant', createdAt: now - 110_000, completedAt: now - 100_000, model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' }, parts: [{ id: 'a1p', type: 'text', text: 'Mostly the VAT refund flow and the new rounding rules. Want me to write it up?' }] },
    ],
  };

  const typeMessage = async (t, text = MESSAGE) => {
    await t.page.waitForSelector('textarea');
    await t.page.focus('textarea');
    await t.page.$eval('textarea', (el, v) => {
      el.value = v;
      el.dispatchEvent(new Event('input', { bubbles: true }));
    }, text);
  };

  const line = '.secret-line';
  const buttons = (t) => t.page.$$eval(`${line} :is(.btn, .small-link)`, (els) => els.map((e) => e.textContent));
  const press = (t, label) =>
    t.page.$$eval(`${line} button`, (els, l) => {
      const b = els.find((e) => e.textContent === l || e.getAttribute('aria-label') === l);
      if (!b) throw new Error(`no "${l}" among ${els.map((e) => e.textContent || e.getAttribute('aria-label')).join(', ')}`);
      b.click();
    }, label);
  const enter = async (t, text) => {
    await typeMessage(t, text);
    await t.clearPosted();
    await t.page.keyboard.press('Enter');
  };
  const inBox = (t) => t.page.$eval('textarea', (el) => el.value);
  const SQL = `mysql -h db.internal -u root -p${'Zebra' + '2291'} fails, what is wrong?`;
  const PASS = 'Zebra' + '2291';
  const finish = async (t) => {
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  };

  for (const [theme, width] of [['dark', 440], ['light', 440], ['dark', 280]])
    await test(`secrets: a password in the message is one line, ${theme} at ${width}`, async () => {
      const t = await open(theme, width, 620);
      await t.host({ type: 'state', state: chat });
      await enter(t, SQL);
      await t.page.waitForSelector(line);
      await sleep(400);
      assert.equal((await t.posted('send')).length, 0, 'nothing is sent before the user decides');
      assert.equal(await t.text(`${line} .small-title`), 'Password in message');
      assert.deepEqual(await buttons(t), ['Mask and send']);
      assert.ok((await t.page.$eval(line, (e) => e.offsetHeight)) <= (width < 340 ? 55 : 31), 'one line');
      assert.equal(await t.text('.secret-mirror mark'), PASS, 'the value is marked in the message box');
      assert.equal(await inBox(t), SQL, 'the message stays in the box');
      await t.shot(`s-secret-line-${theme}-${width}`);
      await press(t, 'Other choices');
      assert.deepEqual(await buttons(t), ['Mask and send', 'Save it for the agent', 'Not a secret', 'Send anyway']);
      await t.shot(`s-secret-line-open-${theme}-${width}`);
      await t.page.$eval(`${line} .btn.primary`, (b) => (b.click(), b.click()));
      const sent = await t.posted('send');
      assert.equal(sent.length, 1, 'once, also on a double click');
      assert.deepEqual(sent[0].secrets, [{ value: PASS, action: 'mask' }]);
      await t.page.waitForFunction((q) => !document.querySelector(q), { timeout: 2000 }, line);
      assert.equal(await inBox(t), '');
      await finish(t);
    });

  await test('secrets: the picture of the README tour', async () => {
    const t = await open();
    await t.host({ type: 'state', state: chat });
    await enter(t, SQL);
    await t.page.waitForSelector(line);
    await press(t, 'Other choices');
    await sleep(550);
    await t.shot('s-secret-tour');
    await finish(t);
  });

  await test('secrets: a token with its site is saved for the agent, and its name and site can be changed', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: chat });
    await enter(t, MESSAGE);
    await t.page.waitForSelector(line);
    assert.equal(await t.text(`${line} .small-title`), 'Token in message');
    assert.deepEqual((await buttons(t)).filter((b) => b !== 'Not a secret'), ['Save and send', 'wiki.example.com only', 'Mask it', 'Send anyway']);
    await press(t, 'wiki.example.com only');
    const field = (name) => t.page.$eval(`input[aria-label="${name}"]`, (el) => el.value);
    assert.deepEqual([await field('Name'), await field('Only for')], ['wiki-pat', 'wiki.example.com']);
    const fill = (name, v) =>
      t.page.$eval(`input[aria-label="${name}"]`, (el, x) => ((el.value = x), el.dispatchEvent(new Event('input', { bubbles: true }))), v);
    await fill('Only for', 'http://wiki.example.com');
    await sleep(80);
    assert.match(await t.text('.secret-problem'), /Only https sites/);
    assert.equal(await t.page.$eval(`${line} .btn.primary`, (b) => b.disabled), true);
    await fill('Only for', 'wiki.example.com');
    await fill('Name', 'release-wiki');
    await t.shot('s-secret-line-save');
    await press(t, 'Until I remove it');
    await press(t, 'Save and send');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: TOKEN, action: 'save', name: 'release-wiki', site: 'wiki.example.com', keep: 'forever' }]);
    await finish(t);
  });

  await test('secrets: Send anyway asks once more in red; Esc and × leave the message as it was', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: chat });
    await enter(t, SQL);
    await t.page.waitForSelector(line);
    await press(t, 'Other choices');
    await press(t, 'Send anyway');
    await sleep(100);
    assert.equal((await t.posted('send')).length, 0, 'not yet');
    assert.match(await t.text(line), /Send it as it is\?Send anywayThe model sees it, and it stays in the chat history\./);
    assert.ok(await t.page.$(`${line}.bad`));
    await t.shot('s-send-anyway');
    await press(t, 'Send anyway');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: PASS, action: 'send' }]);
    await t.page.waitForFunction((q) => !document.querySelector(q), {}, line);
    for (const leave of ['esc', 'close']) {
      await enter(t, SQL);
      await t.page.waitForFunction((q) => document.querySelector(`${q} .small-title`)?.textContent === 'Password in message', {}, line);
      if (leave === 'esc') await t.page.keyboard.press('Escape');
      else await t.page.click(`${line} .small-close`);
      await sleep(60);
      await t.page.waitForFunction((q) => !document.querySelector(q), { timeout: 2000 }, line);
      assert.equal(await inBox(t), SQL);
      assert.equal(await t.page.$eval('textarea', (el) => el.value.slice(el.selectionStart, el.selectionEnd)), PASS, 'the value is selected');
      assert.deepEqual([(await t.posted('send')).length, (await t.posted('abort')).length], [0, 0]);
    }
    // Written on: what was found belongs to the message as it was.
    await enter(t, SQL);
    await t.page.waitForSelector(line);
    await t.page.keyboard.press('End');
    await t.page.keyboard.type('!');
    await sleep(80);
    await t.page.waitForFunction((q) => !document.querySelector(q), { timeout: 2000 }, line);
    await finish(t);
  });

  await test('secrets: several are one line; a click on a marked value leaves it, and "Not a secret" is told', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: chat });
    const a = 'Harbor' + '#4821';
    const odd = 'tq8v2mzk41x' + 'w9rbn7c3hd6fy';
    await enter(t, `login password is ${a} and call the service with ${odd} please`);
    await t.page.waitForSelector(line);
    assert.equal(await t.text(`${line} .small-title`), '2 passwords in message');
    await sleep(300);
    assert.equal((await t.page.$$('.secret-mirror mark')).length, 2);
    await t.page.click('.secret-mirror mark:nth-of-type(2)');
    await sleep(60);
    assert.equal((await t.page.$$('.secret-mirror mark.left')).length, 1);
    await t.shot('s-secret-line-many');
    await press(t, 'Mask and send');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: a, action: 'mask' }, { value: odd, action: 'allow' }]);
    // One of no known format alone.
    await enter(t, `can you call the weather service with ${odd} and show me the forecast`);
    await t.page.waitForSelector(line);
    if (!(await buttons(t)).includes('Not a secret')) await press(t, 'Other choices');
    await press(t, 'Not a secret');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: odd, action: 'allow' }]);
    // Ordinary words with numbers and names in them are sent at once.
    await enter(t, 'revert 3f2a9c81d4e5b6a7 in src/engines/opencode/subagents.ts:142 and set maxRetries2 to 5, the password field is empty');
    assert.equal((await t.posted('send')).length, 1);
    await finish(t);
  });

  await test('secrets: after "Mask and send" once, sure finds go out without a question; doubtful ones still ask', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: { ...chat, secrets: { ...fixtures.base.secrets, maskFromNow: true } } });
    await enter(t, SQL);
    const sent = await t.posted('send');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].secrets, undefined, 'the host masks it, and says so');
    await t.page.waitForFunction((q) => !document.querySelector(q), { timeout: 2000 }, line);
    await enter(t, `call the service with ${'tq8v2mzk41x' + 'w9rbn7c3hd6fy'} please`);
    await t.page.waitForSelector(line);
    await t.page.keyboard.press('Escape');
    // "Ask every time".
    await t.host({ type: 'patch', patch: { secrets: { ...fixtures.base.secrets, maskFromNow: true, whenSending: 'always' } } });
    await enter(t, SQL);
    await t.page.waitForSelector(line);
    // The grey line under the message, and "Ask me again".
    await t.host({ type: 'patch', patch: { secrets: { ...fixtures.base.secrets, maskFromNow: true, notes: [{ id: 'n1', at: now - 120_500, text: 'Masked 1 password, like last time', again: true }] } } });
    await t.page.waitForSelector('.kept-line');
    assert.equal(await t.text('.kept-line .small-line-text'), 'Masked 1 password, like last time');
    await t.page.click('.kept-line .small-link');
    assert.equal((await t.posted('secretsAskAgain')).length, 1);
    await finish(t);
  });

  // The fixture the reader's own tests use, with the boxes it gives; the copy with black boxes is drawn in the page.
  const PNG = `data:image/png;base64,${readFileSync(new URL('../../fixtures/pictures/settings.png', import.meta.url)).toString('base64')}`;
  const picture = (check, dataUrl = PNG) => ({ id: 'p1', kind: 'image', name: 'settings-page.png', mime: 'image/png', dataUrl, check });
  const COVERED = { state: 'covered', count: 2, kinds: ['API key', 'password'], width: 620, height: 200, boxes: [{ x: 92, y: 54, w: 221, h: 20 }, { x: 94, y: 81, w: 89, h: 16 }] };
  const blacked = (t) =>
    t.page.evaluate(async (src, boxes) => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const c = Object.assign(document.createElement('canvas'), { width: img.width, height: img.height });
      const g = c.getContext('2d');
      g.drawImage(img, 0, 0);
      g.fillStyle = '#111';
      for (const b of boxes) g.fillRect(b.x, b.y, b.w, b.h);
      return c.toDataURL('image/png');
    }, PNG, COVERED.boxes);

  await test('secrets: a picture is read before it is sent, covered, and a box can be uncovered', async () => {
    const t = await open('dark', 440, 680);
    await t.host({ type: 'state', state: { ...chat, attachments: [picture({ state: 'running' })] } });
    await enter(t, 'which option is wrong?');
    await sleep(200);
    assert.match(await t.text('.attachments'), /Checking settings-page\.png/);
    assert.ok(await t.page.$('.attachments .spinner'));
    assert.equal((await t.posted('send')).length, 0, 'Send waits for the reader');
    await t.host({ type: 'patch', patch: { attachments: [picture(COVERED, await blacked(t))] } });
    await t.page.waitForSelector(line);
    assert.equal(await t.text(`${line} .small-title`), '2 secrets in picture');
    assert.equal(await t.page.$eval('textarea', (e) => getComputedStyle(e).color === 'rgba(0, 0, 0, 0)'), false, 'the message stays readable');
    await press(t, 'Other choices');
    await sleep(100);
    await t.shot('s-secret-picture');
    await t.page.click('.secret-box:nth-of-type(2)');
    assert.deepEqual(await t.posted('pictureBox'), [{ type: 'pictureBox', id: 'p1', index: 1 }]);
    await press(t, 'Cover and send');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: '', attachment: 'p1', action: 'mask' }]);
    // Clean: Send goes on by itself.
    await t.host({ type: 'patch', patch: { attachments: [picture({ state: 'running' })] } });
    await enter(t, 'and this one?');
    await t.host({ type: 'patch', patch: { attachments: [picture({ state: 'clean' })] } });
    await sleep(100);
    assert.equal((await t.posted('send')).length, 1);
    // Not readable.
    await t.host({ type: 'patch', patch: { attachments: [picture({ state: 'unreadable' })] } });
    await enter(t, 'and this?');
    await t.page.waitForSelector(`${line}.warn`);
    assert.equal(await t.text(`${line} .small-title`), 'Picture not readable');
    await press(t, 'Send anyway');
    assert.equal((await t.posted('send')).length, 1);
    // A kind the reader does not know is drawn as PNG.
    await t.clearPosted();
    await t.host({ type: 'patch', patch: { attachments: [picture({ state: 'convert' })] } });
    const png = await t.posted('picturePng');
    assert.match(png[0].dataUrl, /^data:image\/png;base64,/);
    await finish(t);
  });

  await test('secrets: a password in an attached file', async () => {
    const t = await open('dark', 440, 620);
    await t.host({ type: 'state', state: { ...chat, attachments: [{ id: 'f1', kind: 'file', name: 'deploy/config.yml', mime: 'text/plain', path: '/w/deploy/config.yml', check: { state: 'found', count: 1, kinds: ['password'] } }] } });
    await enter(t, 'is this right for staging?');
    await t.page.waitForSelector(line);
    assert.equal(await t.text(`${line} .small-title`), 'Password in file');
    assert.equal(await inBox(t), 'is this right for staging?');
    await t.shot('s-secret-file');
    await press(t, 'Mask and send');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: '', attachment: 'f1', action: 'mask' }]);
    await finish(t);
  });

  await test('secrets: a password in a Word file is counted once, and masking it is one choice', async () => {
    const t = await open('dark', 440, 620);
    const word = { id: 'f1', kind: 'file', name: 'servers.docx', mime: 'application/octet-stream', fileType: 'word', path: '/s/attachments/1/servers.docx', text: `# Servers\n\npassword: ${['Harbor', '4821', 'q'].join('')}` };
    await t.host({ type: 'state', state: { ...chat, attachments: [{ ...word, check: { state: 'found', count: 1, kinds: ['password'] } }] } });
    await enter(t, 'is this right?');
    await t.page.waitForSelector(line);
    assert.equal(await t.text(`${line} .small-title`), 'Password in file');
    await press(t, 'Mask and send');
    assert.deepEqual((await t.posted('send'))[0].secrets, [{ value: '', attachment: 'f1', action: 'mask' }]);
    await finish(t);
  });

  await test('secrets: when the check cannot run, Stop or Continue; the grey lines under a reply', async () => {
    const t = await open('dark', 440, 760);
    const at = { ...chat, activity: 'busy', secrets: { ...fixtures.base.secrets, unchecked: [{ id: 'q1', engine: 'claude-code', sessionId: 'ses_rn', what: './deploy.sh' }] } };
    await t.host({ type: 'state', state: at });
    await t.page.waitForSelector(line);
    assert.match(await t.text(line), /Can’t check for secretsStopContinue\.\/deploy\.sh waits\. The model may see its secrets\./);
    const [a, b] = await t.page.$$eval(`${line} .btn`, (els) => els.map((e) => getComputedStyle(e)).map((c) => `${c.backgroundColor}|${c.color}|${c.borderColor}`));
    assert.equal(a, b, 'neither is pushed');
    await t.shot('s-unchecked');
    await press(t, 'Continue');
    assert.deepEqual(await t.posted('uncheckedAnswer'), [{ type: 'uncheckedAnswer', id: 'q1', choice: 'continue' }]);
    const kept = '[SECRET password-7f3a: kept by OpenHub]';
    const step = (id, tool, input, more) => ({ id, type: 'tool', tool, callId: id, title: '', input, status: 'completed', ...more });
    const messages = [
      chat.messages[0],
      {
        ...chat.messages[1],
        parts: [
          step('t1', 'Read', { file_path: '/w/deploy/config.yml' }, { output: `password: ${kept}\n` }),
          step('t2', 'Read', { file_path: '/w/deploy/prod.yml' }, { output: `password: ${kept}\ntoken: [SECRET token-11aa: kept by OpenHub]` }),
          step('t3', 'Bash', { command: `psql -h db "password=${kept}"` }, { status: 'error', error: 'OpenHub stopped this command: it holds a placeholder for a secret, not the secret itself. password-7f3a is known by name only.' }),
          step('t4', 'Bash', { command: './deploy.sh' }, { status: 'error', error: 'OpenHub did not run this: its output cannot be checked for secrets, and the user chose to stop' }),
          { id: 'a1p', type: 'text', text: 'The port is wrong.' },
        ],
      },
    ];
    await t.host({ type: 'state', state: { ...chat, messages, secrets: { ...fixtures.base.secrets, goingOn: ['claude-code:ses_rn'] } } });
    await t.page.waitForSelector('.kept-line');
    assert.deepEqual(await t.page.$$eval('.kept-line .small-line-text, .unchecked-line .small-line-text', (els) => els.map((e) => e.textContent)), ['Kept 2 secrets from the agent', 'Stopped psql: it needs a secret the agent can’t see', 'Did not run ./deploy.sh', 'Not checked for secrets in this chat']);
    await t.page.click('.kept-line .small-link');
    await sleep(60);
    assert.match(await t.text('.kept-line .small-line-detail'), /password-7f3a in config\.yml.*token-11aa in prod\.yml/);
    await t.shot('s-kept-lines');
    await t.clearPosted();
    await t.page.$$eval('.kept-line .small-link', (els) => els.find((e) => e.textContent === 'Run it').click());
    await t.page.click('.unchecked-line .small-link');
    assert.deepEqual(await t.posted('outputChoice'), [{ type: 'outputChoice', choice: 'continue', run: './deploy.sh' }, { type: 'outputChoice' }]);
    await finish(t);
  });

  await test('secrets: the Secret check panel', async () => {
    const t = await open('dark', 440, 780);
    await t.host({ type: 'state', state: { ...chat, secrets: { ...fixtures.base.secrets, coverage: { 'claude-code': { level: 'checked', note: 'Files, commands, MCP tools' }, codex: { level: 'partly', note: 'Commands, MCP tools' }, opencode: { level: 'none', note: 'Not on a server you started yourself' } } } } });
    await menuRow(t, 'secretCheck');
    await t.page.waitForSelector('.check-group');
    await sleep(500);
    assert.deepEqual(await t.page.$$eval('.engine-protection .level', (els) => els.map((e) => e.textContent)), ['Checked', 'Not checked', 'Partly', 'Not started yet', 'Not started yet', 'Not started yet']);
    await t.shot('s-secret-check-panel');
    await t.clearPosted();
    await t.page.$$eval('.check-group input', (els) => els[1].click());
    await t.page.$$eval('.sheet .secret-seg button', (els) => ['Ask every time', 'Stop'].forEach((l) => els.find((e) => e.textContent === l).click()));
    assert.deepEqual(await t.posted('setSecrets'), [{ type: 'setSecrets', pictures: false }, { type: 'setSecrets', whenSending: 'always' }, { type: 'setSecrets', whenUnchecked: 'stop' }]);
    await finish(t);
  });

  await test('secrets: nothing is asked for local models, builtin commands, or when the check is off', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, secrets: { ...fixtures.base.secrets, local: true } } });
    await typeMessage(t);
    await t.clearPosted();
    await t.page.keyboard.press('Enter');
    // A slow runner can take longer than `posted`'s half second to send.
    await t.page.waitForFunction(() => window.__posted.some((m) => m.type === 'send'), { timeout: 5000 });
    const sent = await t.posted('send');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].secrets, undefined);
    assert.equal(await t.page.$('.secret-line'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('secrets: a restored draft says a token was removed', async () => {
    const t = await open();
    await t.host({ type: 'state', state: chat });
    const key = (await t.posted('draftLoad'))[0]?.key;
    assert.ok(key, 'the draft is asked for');
    await t.host({ type: 'draft', key, text: 'Use the token [SECRET] for the wiki', masked: true });
    await t.page.waitForSelector('.draft-masked');
    assert.match(await t.text('.draft-restored'), /A token was removed from this draft/);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  const saved = [
    { name: 'wiki-pat', site: 'wiki.example.com', keep: 'session', auth: { style: 'bearer' }, created: now - 3600_000, lastUsed: now - 120_000 },
    { name: 'jira-token', site: 'jira.example.com', keep: 'forever', auth: { style: 'bearer' }, created: now - 86400_000 * 3, lastUsed: now - 86400_000 },
    { name: 'grafana-key', site: 'grafana.internal', keep: 'forever', auth: { style: 'bearer' }, created: now - 86400_000 * 9, lastUsed: now - 86400_000 * 5 },
  ];

  await test('secrets: Saved secrets panel from / → Options, with Copy asking first (board 2b)', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, secrets: { ...fixtures.base.secrets, saved } } });
    await menuRow(t, 'secrets');
    await t.page.waitForSelector('.vault-panel');
    await sleep(550);
    const names = await t.page.$$eval('.vault-name', (els) => els.map((e) => e.textContent));
    assert.deepEqual(names, ['wiki-pat', 'jira-token', 'grafana-key']);
    assert.match(await t.text('.vault-safe'), /never see the values\. Stored encrypted by VS Code/);
    assert.match(await t.text('.vault-row'), /This session.*Only for wiki\.example\.com.*last used \d min ago/);
    const html = await t.page.$eval('.vault-panel', (el) => el.textContent);
    assert.ok(!html.includes(TOKEN));
    await t.shot('s-saved-secrets');
    await t.clearPosted();
    await t.page.click('.vault-row .btn');
    await t.page.waitForSelector('.vault-dialog');
    await sleep(300);
    assert.match(await t.text('.vault-dialog'), /Copy wiki-pat to the clipboard\?.*cleared again in 30 seconds.*offer to mask it/);
    assert.equal((await t.posted('vaultAction')).length, 0, 'nothing is copied before Copy');
    await t.shot('s-saved-secrets-copy');
    await t.page.click('.vault-dialog .btn.primary');
    assert.deepEqual(await t.posted('vaultAction'), [{ type: 'vaultAction', action: 'copy', name: 'wiki-pat' }]);
    await t.page.click('.vault-row .btn.danger-outline');
    await t.page.click('.vault-panel > div > .btn');
    const actions = (await t.posted('vaultAction')).map((m) => m.action);
    assert.deepEqual(actions, ['copy', 'remove', 'add']);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('secrets: an agent asks to change a site with a saved secret (board A3)', async () => {
    const t = await open();
    const steps = {
      ...chat,
      messages: [
        { id: 'u2', sessionId: 'ses_rn', role: 'user', createdAt: now - 30_000, parts: [{ id: 'u2p', type: 'text', text: 'Update the Release notes page with the 4.2 changes.' }] },
        {
          id: 'a2', sessionId: 'ses_rn', role: 'assistant', createdAt: now - 29_000, model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
          parts: [
            { id: 'a2t', type: 'tool', tool: 'mcp__openhub_vault__openhub_request', callId: 'v1', status: 'completed', title: '', input: { secret: 'wiki-pat', method: 'GET', url: 'https://wiki.example.com/rest/api/content/48213' }, output: 'GET wiki.example.com/rest/api/content/48213 → 200 OK (allowed: reading this site was allowed earlier in this conversation)' },
            { id: 'a2s', type: 'tool', tool: 'mcp__openhub_vault__openhub_request', callId: 'v2', status: 'running', title: '', input: { secret: 'wiki-pat', method: 'PUT', url: 'https://wiki.example.com/rest/api/content/48213' } },
          ],
        },
      ],
      activity: 'busy',
      secrets: { ...fixtures.base.secrets, saved, asks: [{ id: 'vault_1', secret: 'wiki-pat', site: 'wiki.example.com', method: 'PUT', path: '/rest/api/content/48213', kind: 'change', summary: 'Updates the page Release notes: +34 lines, −6 lines.', hasBody: true, engine: 'claude-code', readAllowed: true }] },
    };
    await t.host({ type: 'state', state: steps });
    await t.page.waitForSelector('.vault-ask');
    await sleep(550);
    assert.match(await t.text('.vault-ask-title'), /Agent wants to change the wiki/);
    assert.match(await t.text('.vault-ask-what'), /PUT\s+wiki\.example\.com.*\/rest\/api\/content\/48213/);
    assert.match(await t.text('.vault-ask-summary'), /Updates the page Release notes: \+34 lines, −6 lines\./);
    assert.match(await t.text('.vault-ask-foot'), /reading this site was allowed earlier/);
    await t.shot('s-vault-ask');
    await t.clearPosted();
    await t.page.click('.vault-ask .btn.allow');
    await t.page.click('.vault-ask .request-actions .btn:nth-child(3)');
    assert.deepEqual((await t.posted('vaultAnswer')).map((m) => m.answer), ['once', 'see']);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
