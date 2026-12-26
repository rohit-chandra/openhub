// Approvals as two slim lines beside Agent Smith (webview/src/components/Ask.tsx), Codex asking to leave
// its sandbox, and what Codex's own reviewer decided under a reply. Screenshots: ask-*, codex-*.
const now = Date.now();
const SID = 'ses_ask';
const usage = { input: 900, output: 120, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.004 };
const MODELS = {
  'claude-code': { ref: { providerId: 'claude-code', modelId: 'claude-sonnet-5-5' }, provider: 'Claude Code', name: 'Sonnet 5.5' },
  codex: { ref: { providerId: 'codex', modelId: 'gpt-6' }, provider: 'Codex', name: 'GPT-6' },
};

export default async function ({ test, open, sleep, assert, fixtures }) {
  const state = (engine, text, said, more = {}) => {
    const m = MODELS[engine];
    return {
      ...fixtures.base,
      engine,
      engines: fixtures.base.engines.map((e) => (e.engine === engine ? { engine, state: 'ready', version: '1' } : e)),
      sessionId: SID,
      activity: 'busy',
      model: m.ref,
      providers: [{ id: m.ref.providerId, name: m.provider, connected: true, models: [{ ...m.ref, name: m.name, contextWindow: 400000 }] }],
      sessions: [{ id: SID, engine, title: 'New session', createdAt: now - 60_000, updatedAt: now }],
      guard: { ...fixtures.base.guard, codexInfoSeen: true },
      messages: [
        { id: 'u1', sessionId: SID, role: 'user', createdAt: now - 30_000, parts: [{ id: 'u1p', type: 'text', text }] },
        { id: 'r1', sessionId: SID, role: 'assistant', createdAt: now - 29_000, model: m.ref, usage, parts: [{ id: 'r1p', type: 'text', text: said }] },
      ],
      ...more,
    };
  };
  const ask = (id, more) => ({ id, sessionId: SID, kind: 'bash', title: 'Run a command?', detail: 'npm test', ...more });
  const boxOf = (t, sel) => t.page.$eval(sel, (e) => { const r = e.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height }; });
  /** Agent Smith's body: his canvas has air around him. */
  const smith = async (t) => {
    const r = await boxOf(t, '.roamer-hit');
    return r;
  };
  const apart = (a, b) => a.right <= b.left + 0.5 || b.right <= a.left + 0.5 || a.bottom <= b.top + 0.5 || b.bottom <= a.top + 0.5;
  /** He covers nothing of the lines, and nothing is cut or runs out of the view. */
  const clear = async (t) => {
    const him = await smith(t);
    const parts = await t.page.$$eval('.ask-line :is(.att-dot, code, button, .ask-note, .ask-why, .ask-sandbox)', (els) => els.flatMap((e) => [...e.getClientRects()].map((r) => ({ what: e.textContent.slice(0, 30), left: r.left, right: r.right, top: r.top, bottom: r.bottom, scroll: e.scrollWidth - e.clientWidth }))));
    const width = await t.page.evaluate(() => document.documentElement.clientWidth);
    for (const p of parts) {
      assert.ok(apart(p, him), `Agent Smith covers "${p.what}": ${JSON.stringify({ p, him })}`);
      assert.ok(p.left >= 0 && p.right <= width, `"${p.what}" is in the view`);
    }
    assert.ok(parts.length >= 4);
  };
  const line = (t) => t.page.$eval('.ask-line .ask-what', (e) => e.textContent.replace(/\s+/g, ' ').trim());
  const buttons = (t, nth = 1) => t.page.$$eval(`.ask-line:nth-child(${nth}) .ask-acts button`, (els) => els.map((e) => e.textContent));
  const show = async (s, theme = 'dark', width = 400, height = 330) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state: s });
    await t.page.waitForSelector('.ask-line');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'waiting');
    await sleep(500);
    return t;
  };
  const close = async (t) => (assert.deepEqual(t.consoleErrors, []), await t.page.close());

  await test('approvals: a command is two slim lines without a box, in place of the status line', async () => {
    const t = await show(state('claude-code', 'Add the date picker library and use it in the form', 'I need the library first.', { permissions: [ask('p1', { detail: 'npm install react-day-picker' })] }));
    assert.equal(await line(t), 'Run npm install react-day-picker');
    assert.deepEqual(await buttons(t), ['Allow once', 'Deny', 'Always']);
    assert.equal(await t.page.$('.status-line'), null);
    assert.equal(await t.page.$('.requests'), null);
    // Slim: no border, no ground of its own, two lines high; directly in the app, over the message box.
    const look = await t.page.$eval('.ask-lines', (e) => ({ direct: e.parentElement.classList.contains('app'), height: e.offsetHeight, border: getComputedStyle(e.firstElementChild).borderTopWidth, ground: getComputedStyle(e.firstElementChild).backgroundColor }));
    assert.deepEqual([look.direct, look.border, look.ground], [true, '0px', 'rgba(0, 0, 0, 0)']);
    assert.ok(look.height <= 50, `two lines: ${look.height}px`);
    // The main button is in the engine's colour; the keys are named in the tooltips, not on the buttons.
    const [main, send] = await t.page.evaluate(() => [getComputedStyle(document.querySelector('.ask-once')).backgroundColor, getComputedStyle(document.querySelector('.att-dot')).backgroundColor]);
    assert.equal(main, send);
    assert.deepEqual(await t.page.$$eval('.ask-acts button', (els) => els.map((e) => [e.title, e.getAttribute('aria-keyshortcuts')])), [['Allow once (Alt+1)', 'Alt+1'], ['Deny (Alt+3)', 'Alt+3'], ['Always allow (Alt+2)', 'Alt+2']]);
    assert.deepEqual(await t.page.$eval('.ask-line', (e) => [e.getAttribute('role'), e.getAttribute('aria-label')]), ['alertdialog', 'Run npm install react-day-picker']);
    await clear(t);
    await t.shot('ask-command');
    await t.clearPosted();
    await t.page.click('.copy-icon');
    assert.deepEqual(await t.posted('copy'), [{ type: 'copy', text: 'npm install react-day-picker' }]);
    await t.page.click('.ask-always');
    assert.deepEqual(await t.posted('permissionReply'), [{ type: 'permissionReply', requestId: 'p1', reply: 'always' }]);
    await close(t);
  });

  await test('approvals: a long command is shown whole, also in a narrow view', async () => {
    const long = 'npm run build && npm test && npm version minor && git push --follow-tags && npm publish';
    for (const [theme, width, name] of [['dark', 400, 'ask-long'], ['light', 300, 'ask-long-narrow-light']]) {
      const t = await show(state('claude-code', 'Release the new version', 'The build is ready. This publishes it.', { permissions: [ask('p1', { detail: long })] }), theme, width, 360);
      assert.equal(await line(t), `Run ${long}`);
      assert.equal(await t.page.$('.ask-lines.long'), null);
      await clear(t);
      await t.shot(name);
      await close(t);
    }
    // Longer than the view: it scrolls, its end can be reached, and so can the buttons.
    const script = Array.from({ length: 60 }, (_, i) => `echo "step ${i + 1} of the release script"`).join('\n');
    const t = await show(state('claude-code', 'Release', 'This is the script.', { permissions: [ask('p1', { detail: script })] }), 'dark', 400, 500);
    await t.page.waitForSelector('.ask-lines.long');
    assert.ok(await t.page.$eval('.ask-line code', (e, s) => e.textContent === s, script));
    await t.page.$eval('.ask-once', (e) => e.scrollIntoView({ block: 'nearest' }));
    const [button, input] = [await boxOf(t, '.ask-once'), await boxOf(t, '.input-box')];
    assert.ok(button.bottom <= input.top, 'the buttons are over the message box');
    await t.page.click('.ask-once');
    assert.equal((await t.posted('permissionReply')).length, 1);
    await close(t);
  });

  await test('approvals: an edit opens its change in the editor', async () => {
    const t = await show(state('claude-code', 'Give refunds a limit of 40 euros', 'The limit belongs in the refund service.', { permissions: [ask('p1', { kind: 'edit', title: 'Edit /work/app/src/refund.ts?', detail: 'x', edits: [{ path: '/work/app/src/refund.ts', replace: [{ from: 'a', to: 'b' }] }] })] }));
    assert.equal(await line(t), 'Edit src/refund.ts');
    assert.deepEqual(await buttons(t), ['Allow once', 'Deny', 'Always', 'Change']);
    await clear(t);
    await t.shot('ask-edit');
    await t.clearPosted();
    await t.page.click('.ask-change');
    assert.deepEqual(await t.posted('permissionChange'), [{ type: 'permissionChange', requestId: 'p1' }]);
    // Looking is not answering.
    assert.deepEqual(await t.page.evaluate(() => window.__posted.filter((m) => m.type === 'permissionReply')), []);
    // A file outside the project is named in full.
    await t.host({ type: 'patch', patch: { permissions: [ask('p2', { kind: 'write', title: 'Write', edits: [{ path: '/etc/app/hosts.conf', content: 'x' }] })] } });
    assert.equal(await line(t), 'Write /etc/app/hosts.conf');
    await close(t);
  });

  await test('approvals: a tool of a server says what it does, and Details what is sent', async () => {
    const request = ask('p1', { kind: 'mcp', title: 'Allow linear › list_issues?', detail: JSON.stringify({ team: 'Shop', state: 'open' }, null, 2), mcp: { server: 'linear', tool: 'list_issues' }, readOnlyServer: 'linear' });
    const t = await show(state('claude-code', 'Which issues are open for the next release?', 'I will look in Linear.', { permissions: [request] }), 'light');
    assert.equal(await line(t), 'Use Linear: list issues · only reads');
    assert.deepEqual(await buttons(t), ['Allow once', 'Deny', 'Always', 'Details']);
    await clear(t);
    await t.shot('ask-tool-light');
    await t.page.click('.ask-details');
    assert.equal(await t.page.$eval('.ask-details', (e) => e.getAttribute('aria-expanded')), 'true');
    assert.match(await t.text('.ask-sent pre'), /"team": "Shop"/);
    await sleep(100);
    await clear(t);
    await t.shot('ask-tool-details-light');
    await t.clearPosted();
    await t.page.click('.ask-sent .small-link');
    assert.deepEqual((await t.posted('mcpReadOnly')).map(({ name, on }) => [name, on]), [['linear', true]]);
    assert.deepEqual((await t.posted('permissionReply')).map((m) => m.reply), ['once']);
    // opencode names only the tool: the server is one it has, and what is sent is in the step.
    await t.host({ type: 'patch', patch: { mcp: [{ name: 'linear', status: 'connected', enabled: true, canToggle: true }], permissions: [ask('p3', { kind: 'linear_save_issue', title: 'Allow linear_save_issue: *?', detail: '*', callId: 'c7' })], messages: [{ id: 'r1', sessionId: SID, role: 'assistant', createdAt: now, parts: [{ id: 'x', type: 'tool', tool: 'linear_save_issue', callId: 'c7', status: 'running', input: { title: 'Rounding' } }] }] } });
    assert.equal(await line(t), 'Use Linear: save issue');
    await t.page.click('.ask-details');
    assert.match(await t.text('.ask-sent pre'), /"title": "Rounding"/);
    await close(t);
  });

  await test('approvals: a dangerous command is red, Deny is its button, and there is no Always', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await show(state('claude-code', 'Clean up the old build folders', 'These folders are not used any more.', { permissions: [ask('p1', { detail: 'rm -rf ../builds', danger: { rule: 'delete outside the project', reason: 'Deletes files outside this project (../builds) with no way back.', emphasis: 'outside this project' } })] }), theme);
      assert.equal(await line(t), 'rm -rf ../builds outside the project');
      assert.deepEqual(await buttons(t), ['Deny', 'Allow once']);
      const colours = await t.page.evaluate(() => ['.ask-reject', '.ask-line > .att-dot'].map((s) => getComputedStyle(document.querySelector(s)).backgroundColor).concat(getComputedStyle(document.querySelector('.ask-why')).color));
      assert.equal(new Set(colours).size, 1, `button, dot and reason are the same red: ${colours}`);
      assert.match(await t.page.$eval('.ask-line', (e) => e.getAttribute('aria-label')), /^Dangerous command: rm -rf \.\.\/builds\. Deletes files outside this project/);
      assert.match(await t.page.$eval('.ask-why', (e) => e.title), /with no way back/);
      await clear(t);
      await t.shot(theme === 'dark' ? 'ask-danger' : 'ask-danger-light');
      await close(t);
    }
  });

  await test('approvals: several at once stay small, the keys answer the first, and Agent Smith stands clear of them wherever he was put', async () => {
    const t = await open('dark', 300, 520);
    await t.host({ type: 'state', state: state('claude-code', 'Set up the project', 'Three things at once.') });
    await t.page.waitForSelector('.roamer-hit');
    await sleep(500);
    // He is carried to the left end, where the lines will be.
    const from = await smith(t);
    await t.page.mouse.move(from.left + from.width / 2, from.top + from.height / 2);
    await t.page.mouse.down();
    await t.page.mouse.move(40, from.top + from.height / 2 - 30, { steps: 6 });
    await t.page.mouse.up();
    await t.page.waitForFunction(() => document.querySelector('.roamer').dataset.state === 'stand' && document.querySelector('.roamer-hit').getBoundingClientRect().left < 80);
    await t.host({ type: 'patch', patch: { permissions: [ask('p1', { detail: 'npm install' }), ask('p2', { kind: 'edit', title: 'Edit', edits: [{ path: '/work/app/package.json', content: '{}' }] }), ask('p3', { detail: 'npm run build' })] } });
    await t.page.waitForFunction(() => document.querySelector('.roamer-hit').getBoundingClientRect().left > 190);
    assert.equal((await t.page.$$('.ask-line')).length, 3);
    await sleep(100);
    await t.shot('ask-several-narrow');
    await clear(t);
    const high = (await boxOf(t, '.ask-lines')).height;
    // Two lines each, and at 300 px a third for the links that do not fit beside the button (more of them with a wide font).
    assert.ok(high <= 225, `three approvals: ${high}px`);
    // Only the first has keys.
    assert.deepEqual(await t.page.$$eval('.ask-once', (els) => els.map((e) => e.title)), ['Allow once (Alt+1)', 'Allow once', 'Allow once']);
    await t.clearPosted();
    await t.page.keyboard.down('Alt');
    await t.page.keyboard.press('Digit3');
    await t.page.keyboard.up('Alt');
    assert.deepEqual(await t.posted('permissionReply'), [{ type: 'permissionReply', requestId: 'p1', reply: 'reject' }]);
    // Answered: he goes back to where the user put him.
    await t.host({ type: 'patch', patch: { permissions: [] } });
    await t.page.waitForFunction(() => document.querySelector('.roamer-hit').getBoundingClientRect().left < 80);
    await close(t);
  });

  await test('approvals: Codex says "no sandbox", and why when it is pointed at or reached with the keyboard', async () => {
    for (const [theme, width, name] of [['dark', 400, 'codex-ask'], ['light', 300, 'codex-ask-narrow-light']]) {
      const t = await show(state('codex', 'Add the date picker library and use it in the form', 'I need the library first.', { permissions: [ask('p1', { detail: 'npm install react-day-picker', outside: { reason: 'Do you want to download the library from the npm registry?' } })] }), theme, width);
      assert.deepEqual(await buttons(t), ['Allow once', 'Deny', 'Always']);
      assert.match(await t.text('.ask-sandbox'), /^· no sandbox/);
      const tip = () => t.page.$eval('.ask-tip', (e) => getComputedStyle(e).display);
      assert.equal(await tip(), 'none');
      await clear(t);
      await t.shot(name);
      await t.page.focus('.ask-always');
      await t.page.keyboard.press('Tab');
      assert.equal(await tip(), 'block');
      const r = await boxOf(t, '.ask-tip');
      assert.ok(r.left >= 0 && r.right <= width && r.top >= 0, `the reason is in the view: ${JSON.stringify(r)}`);
      const seen = await t.page.$eval('.ask-tip', (e) => { const r = e.getBoundingClientRect(); return [r.top + 4, r.bottom - 4].every((y) => document.elementFromPoint(r.left + 6, y) === e); });
      assert.ok(seen, 'nothing cuts off or covers the reason');
      assert.equal(await t.text('.ask-tip'), 'Do you want to download the library from the npm registry?');
      await t.shot(`${name}-why`);
      await t.page.focus('textarea[aria-label="Message"]');
      assert.equal(await tip(), 'none');
      await t.page.hover('.ask-sandbox');
      assert.equal(await tip(), 'block');
      await close(t);
    }
    // One that Codex asks about but would run in its sandbox does not claim to leave it.
    const t = await show(state('codex', 'x', 'y', { permissions: [ask('p1', { outside: { sandboxed: true } })] }));
    assert.equal(await t.page.$('.ask-sandbox'), null);
    await close(t);
  });

  const reviewed = (reviews, more = {}) => {
    const s = state('codex', 'Add the date picker library and use it in the form', 'The form uses the new date picker now.', { activity: 'idle', approvals: 'auto' });
    s.messages[1] = { ...s.messages[1], completedAt: now - 20_000, reviews, ...more };
    return s;
  };

  await test("approvals: Codex's reviewer in Auto mode is one quiet line, with the commands behind Show", async () => {
    const t = await open('dark', 400, 400);
    await t.host({ type: 'state', state: reviewed([{ id: 'a', text: 'npm install react-day-picker', command: true, allowed: true, why: 'Asked for.' }]) });
    await t.page.waitForSelector('.sandbox-review');
    assert.match(await t.text('.sandbox-review'), /^Codex's reviewer let 1 command out of the sandboxShow$/);
    assert.equal(await t.page.$('.sandbox-review code'), null);
    await sleep(300);
    await t.shot('codex-auto');
    await t.page.click('.sandbox-review .small-link');
    assert.equal(await t.text('.sandbox-review code'), 'npm install react-day-picker');
    await t.shot('codex-auto-open');
    await t.host({ type: 'state', state: reviewed([{ id: 'a', text: 'npm i', command: true, allowed: true }, { id: 'b', text: 'edit /etc/hosts', allowed: true }]) });
    assert.match(await t.text('.sandbox-review'), /let 2 steps out of the sandbox/);
    await close(t);
  });

  await test("approvals: what Codex's reviewer refused can be allowed once, under the latest reply only", async () => {
    const refusal = { id: 'r', text: 'rm -r ~/builds/old-1', command: true, allowed: false, why: 'It deletes files outside the project that you did not name.' };
    for (const [theme, width, name] of [['dark', 400, 'codex-refused'], ['light', 300, 'codex-refused-narrow-light']]) {
      const t = await open(theme, width, 400);
      await t.host({ type: 'state', state: reviewed([refusal]) });
      await t.page.waitForSelector('.sandbox-review.refused');
      assert.match(await t.text('.sandbox-review .small-line-text'), /^Refused: rm -r ~\/builds\/old-1$/);
      assert.deepEqual(await t.page.$$eval('.sandbox-review > .small-link', (els) => els.map((e) => e.textContent)), ['Allow once', 'Why']);
      await sleep(300);
      await t.shot(name);
      await t.page.click('.sandbox-review > .small-link:last-of-type');
      assert.match(await t.text('.sandbox-review .small-line-detail'), /did not name/);
      await t.clearPosted();
      await t.page.click('.sandbox-review > .small-link');
      assert.deepEqual(await t.posted('reviewAllow'), [{ type: 'reviewAllow', reviewId: 'r' }]);
      // Allowed: it says so and offers it no more.
      await t.host({ type: 'state', state: reviewed([{ ...refusal, allowedOnce: true }]) });
      await t.page.waitForFunction(() => /you allowed it once/.test(document.querySelector('.sandbox-review').textContent));
      assert.deepEqual(await t.page.$$eval('.sandbox-review > .small-link', (els) => els.map((e) => e.textContent)), ['Why']);
      await close(t);
    }
    // Not while Codex works, not under an older reply, and not when it was let through after all.
    const t = await open('dark', 400, 400);
    const links = () => t.page.$$eval('.sandbox-review > .small-link', (els) => els.map((e) => e.textContent));
    const old = reviewed([refusal]);
    await t.host({ type: 'state', state: { ...old, messages: [...old.messages, { id: 'u2', sessionId: SID, role: 'user', createdAt: now, parts: [{ id: 'u2p', type: 'text', text: 'Thanks' }] }] } });
    await t.page.waitForSelector('.sandbox-review');
    assert.deepEqual(await links(), ['Why']);
    await t.host({ type: 'state', state: reviewed([refusal, { ...refusal, id: 's', allowed: true }]) });
    await t.page.waitForFunction(() => /let 1 command out/.test(document.querySelector('.sandbox-review').textContent));
    assert.equal(await t.page.$('.sandbox-review.refused'), null);
    await close(t);
  });
}
