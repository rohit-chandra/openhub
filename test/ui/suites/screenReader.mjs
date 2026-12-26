import { nameless } from '../a11y.mjs';

/**
 * The chat for someone who listens to it: what is announced and what is not, a name on everything
 * that can be reached, and a keyboard that goes into what opens and back out of it. No picture of its
 * own: nothing here can be seen.
 */
export default async function ({ test, open, sleep, assert, fixtures, slashMenu, menuRow, nextMessage, modelPopup }) {
  const { base, conversation } = fixtures;
  const now = Date.now();
  const user = (id, text, over = {}) => ({ id, sessionId: 'ses_1', role: 'user', createdAt: now, completedAt: now, parts: [{ id: `${id}p`, type: 'text', text }], ...over });
  const reply = (id, parts, over = {}) => ({ id, sessionId: 'ses_1', role: 'assistant', createdAt: now, parts: parts.map((p, i) => ({ id: `${id}p${i}`, ...p })), ...over });
  const text = (t) => ({ type: 'text', text: t });
  const bash = (command, over = {}) => ({ type: 'tool', tool: 'bash', callId: command, status: 'completed', input: { command }, output: 'ok', ...over });
  const chat = (over = {}) => ({ ...conversation, sessionId: 'ses_1', messages: [user('u1', 'Hello'), reply('a1', [text('Hi.')], { completedAt: now })], ...over });

  /** Writes down every text that any live region of the page got, the way a screen reader hears it. */
  const listen = (t) =>
    t.page.evaluate(() => {
      window.__heard = [];
      const live = (n) => (n.nodeType === 1 ? n : n.parentElement)?.closest('[aria-live], [role="status"], [role="alert"], [role="alertdialog"], [role="log"]');
      new window.MutationObserver((changes) => {
        for (const c of changes) {
          for (const n of c.type === 'characterData' ? [c.target] : c.addedNodes) {
            const words = n.textContent?.trim();
            // An alertdialog is read when it appears, wherever it appears.
            const inside = live(n) ?? (n.nodeType === 1 ? n.querySelector('[role="alert"], [role="status"], [role="alertdialog"], [aria-live]') : null);
            if (words && inside) window.__heard.push(`${/assertive/.test(inside.getAttribute('aria-live')) || /alert/.test(inside.getAttribute('role')) ? '! ' : ''}${words}`);
          }
        }
      }).observe(document.body, { childList: true, subtree: true, characterData: true });
    });
  const heard = (t) => t.page.evaluate(() => window.__heard);
  /** Waits until so many were said, and a little longer, for one too many. */
  const hears = async (t, list) => {
    await t.page.waitForFunction((n) => window.__heard.length >= n, { timeout: 15_000 }, list.length).catch(() => undefined);
    await sleep(450);
    assert.deepEqual(await heard(t), list);
    await t.page.evaluate(() => (window.__heard.length = 0));
  };
  const patch = (t, p) => t.host({ type: 'patch', patch: p });

  await test('screen reader: a streamed reply is announced when it starts and when it ends, not word by word', async () => {
    const t = await open();
    await t.host({ type: 'state', state: chat() });
    await listen(t);
    const words = 'The **refund** job reads the order, checks who approved it, and pays it back.\n\n```ts\nrefund(order);\n```\n'.split(/(?<= )/);
    const u2 = user('u2', 'How does it work?');
    await patch(t, { activity: 'busy', messages: [...chat().messages, u2, reply('a2', [text('')])] });
    for (let i = 1; i <= words.length; i++) {
      await patch(t, { messages: [...chat().messages, u2, reply('a2', [text(words.slice(0, i).join(''))])] });
      if (i % 4 === 0) await sleep(20);
    }
    assert.deepEqual(await heard(t), ['Working.']);
    await patch(t, { activity: 'idle', messages: [...chat().messages, u2, reply('a2', [text(words.join(''))], { completedAt: Date.now() })] });
    await hears(t, ['Working.', 'Reply finished. The refund job reads the order, checks who approved it, and pays it back. Code block.']);
    // Nothing is left behind for someone who reads the page line by line.
    await t.page.waitForFunction(() => [...document.querySelectorAll('[data-announcer]')].every((e) => !e.textContent), { timeout: 15_000 });
    // A long reply: its first sentences only.
    const long = 'Each order keeps its own record of who approved it and when. '.repeat(60);
    await patch(t, { activity: 'busy', messages: [...chat().messages, user('u3', 'More')] });
    await patch(t, { activity: 'idle', messages: [...chat().messages, user('u3', 'More'), reply('a3', [text(long)], { completedAt: Date.now() })] });
    await t.page.waitForFunction(() => window.__heard.length >= 2, { timeout: 15_000 });
    const [, end] = await heard(t);
    assert.match(end, /^Reply finished\. Each order .* and when\. The rest is in the chat\.$/);
    assert.ok(end.length < 480, `${end.length} characters`);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('screen reader: approvals, questions and plans are asked once, whatever else changes', async () => {
    const t = await open();
    await t.host({ type: 'state', state: chat({ activity: 'busy' }) });
    await listen(t);
    const ask = { id: 'per_1', sessionId: 'ses_1', kind: 'bash', title: 'Run a command', detail: 'npm publish --dry-run' };
    await patch(t, { permissions: [ask] });
    // The card is drawn again and again while it waits.
    for (let i = 0; i < 4; i++) await patch(t, { activityDetail: `step ${i}`, permissions: [{ ...ask }] });
    await hears(t, ['Approval needed: Run a command. npm publish --dry-run. Alt+1 allows it once, Alt+3 denies it.']);
    await patch(t, { permissions: [{ ...ask, id: 'per_2', detail: 'rm -rf ~', danger: { rule: 'delete', reason: 'This deletes your home folder.' } }] });
    await hears(t, ['Dangerous command, approval needed: Run a command. rm -rf ~. This deletes your home folder. Alt+3 denies it.']);
    const question = { id: 'q_1', sessionId: 'ses_1', questions: [{ question: 'Which database?', options: [{ label: 'Postgres' }, { label: 'SQLite' }] }, { question: 'Which port?', options: [{ label: '5432' }] }] };
    await patch(t, { permissions: [], questions: [question] });
    await hears(t, ['Question 1 of 2: Which database? Choose: Postgres, SQLite.']);
    await t.page.click('.question-card .option');
    await t.page.click('.question-card .btn.primary');
    await hears(t, ['Question 2 of 2: Which port? Choose: 5432.']);
    const plan = { engine: 'opencode', sessionId: 'ses_1', sessionTitle: 'Money', source: 'opencode', text: '# Keep money in cents\n\n1. Add a column', status: 'waiting', comments: [], revision: 1 };
    await patch(t, { questions: [], plan });
    await patch(t, { plan: { ...plan, comments: [{ id: 'c1', line: 1, text: 'why' }] } });
    await hears(t, ['Plan waiting for you: Keep money in cents. Open it to read it, comment on it or approve it.']);
    await t.page.close();
  });

  await test('screen reader: errors interrupt, once; a finished task and a long command are told once', async () => {
    const t = await open();
    await t.host({ type: 'state', state: chat({ activity: 'busy' }) });
    await listen(t);
    // A failure the engine reports twice, as a message and in the reply.
    const failed = [...chat().messages, user('u2', 'Go'), reply('a2', [], { error: 'Rate limit reached. Try again in 20 s.' })];
    await patch(t, { activity: 'idle', canRetry: true, messages: failed, notice: { level: 'error', text: 'Rate limit reached. Try again in 20 s.', nonce: 7 } });
    await hears(t, ['! Error: Rate limit reached. Try again in 20 s.', '! The reply failed.']);
    await patch(t, { activity: 'busy', canRetry: false, messages: [...chat().messages, user('u3', 'Go')] });
    await patch(t, { activity: 'idle', canRetry: true, messages: [...chat().messages, user('u3', 'Go'), reply('a3', [text('Half a')], { error: 'The connection was lost' })] });
    await hears(t, ['Working.', '! The reply failed. The connection was lost.']);

    const task = { id: 'k1', label: 'Tests', command: 'npm test', startedAt: now - 9000, endedAt: now, exitCode: 1, failed: true, output: '1 failed' };
    await patch(t, { backgroundMarks: [{ id: 'm1', at: now, tasks: [task] }] });
    await patch(t, { backgroundMarks: [{ id: 'm1', at: now, tasks: [{ ...task, output: '1 failed, 3 passed' }] }] });
    await hears(t, ['Background task failed: npm test, exit code 1.']);

    // Its card shows after ten seconds, and it is told then; its timer and its output are not.
    const running = (output, started) => [...chat().messages, user('u4', 'Build it'), reply('a4', [bash('npm run build', { status: 'running', startedAt: started, output })])];
    const started = Date.now() - 9000;
    await patch(t, { activity: 'busy', canRetry: false, messages: running('', started) });
    await t.page.waitForFunction(() => window.__heard.length >= 2, { timeout: 20_000 });
    for (const o of ['a', 'ab', 'abc']) await patch(t, { messages: running(o, started) });
    await sleep(2300);
    await hears(t, ['Working.', 'Still running: npm run build.']);
    await t.page.close();
  });

  await test('screen reader: a notice is told once, a stopped message at once, an offer not at all', async () => {
    const t = await open();
    const card = (used) => ({ ...base.workflow, budgetCard: { text: `${used}% of this month's $50 budget used ($43.10). At this pace you pass it around 24 Dec.`, over: false } });
    await t.host({ type: 'state', state: chat() });
    await listen(t);
    await patch(t, { workflow: card(86) });
    await patch(t, { workflow: card(87) });
    // Something more important takes its place for a while, and it comes back.
    await patch(t, { permissions: [{ id: 'p1', sessionId: 'ses_1', kind: 'bash', title: 'Run it' }] });
    await patch(t, { permissions: [] });
    await hears(t, ["86% of this month's $50 budget used", 'Approval needed: Run it. Alt+1 allows it once, Alt+3 denies it.']);
    // An MCP server that wants a sign-in is an offer: it is there to be found.
    await patch(t, { workflow: base.workflow, mcp: [{ name: 'linear', status: 'needs_auth', enabled: true, canToggle: true, source: 'opencode' }] });
    await t.page.waitForSelector('.mcp-sign-in');
    await hears(t, []);
    // A message with a password in it was not sent: that interrupts.
    await patch(t, { mcp: [] });
    await t.page.focus('textarea[aria-label="Message"]');
    await t.page.keyboard.type(`mysql -u root -p${'Zebra' + '2291'} fails, why?`);
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('.secret-line');
    await sleep(450);
    const [stopped, ...more] = await heard(t);
    assert.match(stopped, /^! .*Password in message/);
    assert.ok(!stopped.includes('Zebra'), 'the value is not read out');
    assert.deepEqual(more, []);
    await t.page.close();
  });

  await test('screen reader: opening the chat or another conversation announces nothing, and no decoration speaks', async () => {
    const t = await open('dark', 400, 760, '&roam=400');
    await listen(t);
    await t.host({ type: 'state', state: { ...base, livingStart: true } });
    await sleep(1500);
    await t.host({ type: 'state', state: chat({ messages: fixtures.conversation.messages }) });
    await sleep(600);
    await t.host({ type: 'state', state: fixtures.stepsState() });
    await sleep(600);
    assert.deepEqual((await heard(t)).filter((x) => x !== 'Working.'), []);
    const regions = await t.page.evaluate(() => [...document.querySelectorAll('[aria-live], [role="status"], [role="alert"], [role="log"]')].map((e) => e.dataset.announcer ?? e.outerHTML.slice(0, 120)));
    assert.deepEqual(regions, ['polite', 'assertive'], 'one announcer, and no live region beside it');
    // Nor can it be seen: the page is as high as the view, so nothing can scroll it.
    assert.deepEqual(await t.page.evaluate(() => [document.documentElement.scrollHeight - window.innerHeight, document.body.scrollHeight - window.innerHeight]), [0, 0]);
    await t.page.close();
  });

  await test('screen reader: messages are named headings to jump to, steps read as one sentence', async () => {
    const t = await open();
    const run = [bash('npm test'), { type: 'tool', tool: 'read', callId: 'r', status: 'error', input: { filePath: '/work/app/src/refund.ts' }, error: 'gone' }];
    await t.host({ type: 'state', state: chat({ messages: [user('u1', 'Fix the **refund** job'), reply('a1', [...run, text('Fixed. All tests pass.\n\n# Details')], { completedAt: now }), reply('local_msg1', [text('Share link copied.')], { completedAt: now })] }) });
    await t.page.waitForSelector('.step');
    const tree = await t.page.accessibility.snapshot({ interestingOnly: false });
    const all = [];
    const walk = (n) => (all.push(n), (n.children ?? []).forEach(walk));
    walk(tree);
    const names = (role) => all.filter((n) => n.role === role).map((n) => n.name);
    assert.deepEqual(names('heading').filter((n) => /^(You|Reply|OpenHub):/.test(n)), ['You: Fix the refund job', 'Reply: Fixed. All tests pass. Details.', 'OpenHub: Share link copied.']);
    assert.deepEqual(names('article'), ['You: Fix the refund job', 'Reply: Fixed. All tests pass. Details.', 'OpenHub: Share link copied.']);
    assert.deepEqual(all.filter((n) => n.role === 'heading').map((n) => [n.name, n.level]).filter(([n]) => n === 'Details' || n.startsWith('Reply')), [['Reply: Fixed. All tests pass. Details.', 2], ['Details', 3]]);
    const steps = await t.page.$$eval('.step-head', (els) => els.map((e) => [e.getAttribute('aria-label'), e.getAttribute('aria-expanded')]));
    assert.deepEqual(steps, [['Ran a command npm test', 'false'], ['Read failed src/refund.ts, failed', 'false']]);
    await t.page.click('.step-head');
    assert.equal(await t.page.$eval('.step-head', (e) => e.getAttribute('aria-expanded')), 'true');
    // Only for those who listen: they take no room, and a copy or a search never meets them.
    assert.deepEqual(await t.page.$$eval('.msg [role="heading"], .turn > [role="heading"]', (els) => els.map((e) => [e.textContent, e.getBoundingClientRect().width <= 1]).flat()), ['', true, '', true, '', true]);
    await t.page.close();
  });

  const inside = (t, sel) => t.page.evaluate((s) => !!document.activeElement?.closest(s), sel);
  await test('screen reader: the keyboard goes into sheets and menus, and back to what opened them', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat(), worktrees: { ...base.worktrees, available: true } } });
    // A sheet, from its button.
    await t.page.focus('.history-btn');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('.sheet');
    assert.ok(await inside(t, '.sheet'));
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.querySelector('.sheet') && document.activeElement?.classList.contains('history-btn'));
    // One without a search box, from the "/" menu, whose rows are gone by the time it closes: the message box.
    await t.page.click('.slash-btn');
    await menuRow(t, 'mcp');
    await t.page.waitForSelector('.sheet');
    await t.page.waitForFunction(() => document.activeElement?.closest('.sheet'));
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.querySelector('.sheet') && document.activeElement?.getAttribute('aria-label') === 'Message');
    // Small menus: the first row, arrows, Esc.
    for (const [button, menu] of [['.new-anchor > .icon-btn', '.new-menu'], ['.rewind-btn', '.rewind-menu']]) {
      await t.page.focus(button);
      await t.page.keyboard.press('Enter');
      await t.page.waitForSelector(menu);
      const at = () => t.page.$$eval(`${menu} [role="menuitem"]:not(:disabled)`, (els) => [els.indexOf(document.activeElement), els.length]);
      assert.equal((await at())[0], 0, `${menu}: its first row`);
      await t.page.keyboard.press('End');
      const [last, count] = await at();
      assert.equal(last, count - 1);
      await t.page.keyboard.press('ArrowDown');
      assert.equal((await at())[0], 0);
      await t.page.keyboard.press('Escape');
      await t.page.waitForFunction((m, b) => !document.querySelector(m) && document.activeElement === document.querySelector(b), {}, menu, button);
    }
    assert.deepEqual(await t.posted('abort'), []);
    // The list of commands is walked while the cursor stays in the message box: it says which row.
    await t.page.focus('textarea[aria-label="Message"]');
    await t.page.keyboard.type('/');
    await t.page.waitForSelector('#oh-complete');
    await t.page.keyboard.press('ArrowDown');
    const row = await t.page.evaluate(() => document.getElementById(document.activeElement.getAttribute('aria-activedescendant'))?.getAttribute('aria-selected'));
    assert.equal(row, 'true');
    await t.page.close();
  });

  const PANELS = ['sessions', 'mcp', 'usage', 'feedback', 'bookmarks', 'notifications', 'changes', 'secrets', 'protected', 'dictation', 'git', 'agentSetup', 'promptSize', 'helpers', 'skillDraft', 'localModels'];
  await test('screen reader: everything that can be reached has a name, on every surface', async () => {
    const t = await open('dark', 400, 760);
    const check = async (where) => assert.deepEqual(await nameless(t.page), [], where);
    await t.host({ type: 'state', state: { ...base, usage: fixtures.usageSummary } });
    await sleep(300);
    await check('start screen');
    await t.host({ type: 'state', state: fixtures.stepsState() });
    await check('steps');
    await t.host({ type: 'state', state: fixtures.nestedAgentsState() });
    await check('agents');
    const md = 'See [docs](https://x.y), `code` and $a^2$:\n\n```ts\nlet a = 1;\n```\n\n```mermaid\nflowchart LR\n  A --> B\n```\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```openhub-chart\n{"type":"bar","title":"T","labels":["x"],"series":[{"name":"s","values":[1]}]}\n```\n';
    const full = {
      ...chat({ messages: [user('u1', 'Hello', { parts: [text('Hello'), { type: 'file', filename: 'a.ts', mime: 'text/plain' }].map((p, i) => ({ id: `f${i}`, ...p })) }), reply('a1', [bash('npm test'), text(md)], { completedAt: now, usage: { input: 10, output: 5, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.01 } })] }),
      usage: fixtures.usageSummary,
      worktrees: { ...base.worktrees, available: true },
      attachments: [{ id: 'f1', kind: 'file', name: 'spec.md' }],
      scheduled: [{ id: 's1', engine: 'opencode', sessionId: 'ses_1', text: 'Later', attachments: [], createdAt: now, sendAt: now + 3600_000 }],
    };
    await t.host({ type: 'state', state: full });
    await t.page.waitForSelector('.diagram-host svg', { timeout: 60_000 });
    await check('a reply with everything in it');
    await t.page.focus('.code[data-mermaid] [data-action="copy"]');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('.diagram-menu');
    await check('the menu of a diagram');
    await t.page.keyboard.press('Escape');
    for (const name of PANELS) {
      await patch(t, { panel: { name, nonce: 500 + PANELS.indexOf(name) } });
      await t.page.waitForSelector('.sheet', { timeout: 5000 }).catch(() => assert.fail(`${name} did not open`));
      await check(`sheet ${name}`);
      assert.ok(await inside(t, '.sheet'), `${name}: the keyboard is in it`);
      assert.match(await t.page.$eval('.sheet', (e) => e.getAttribute('aria-label')), /\w/);
    }
    await t.page.keyboard.press('Escape');
    await slashMenu(t);
    await check('the "/" menu');
    await t.page.keyboard.press('Escape');
    for (const row of [undefined, 'agent', 'run', 'approvals', 'later']) {
      await nextMessage(t, row);
      await check(`next message: ${row ?? 'list'}`);
      await t.page.keyboard.press('Escape');
      if (row) await t.page.keyboard.press('Escape');
    }
    await modelPopup(t, true);
    await check('the model popup');
    await t.page.keyboard.press('Escape');
    for (const b of ['.new-anchor > .icon-btn', '.rewind-btn', '.scheduled-move > .icon-btn']) {
      await t.page.$eval(b, (e) => e.click());
      await t.page.waitForSelector('.menu');
      await check(`the menu of ${b}`);
      await t.page.keyboard.press('Escape');
    }
    await patch(t, { permissions: [{ id: 'p1', sessionId: 'ses_1', kind: 'bash', title: 'Run it', detail: 'ls' }], questions: [{ id: 'q1', sessionId: 'ses_1', questions: [{ question: 'Which?', options: [{ label: 'A' }] }] }] });
    await check('an approval and a question');
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('KeyF');
    await t.page.keyboard.up('Control');
    await t.page.waitForSelector('.find-input');
    await check('find in chat');
    await t.page.close();
  });

  await test('screen reader: the check itself finds what has no name', async () => {
    const t = await open();
    await t.host({ type: 'state', state: base });
    await t.page.evaluate(() => {
      document.body.insertAdjacentHTML('beforeend', '<button id="bad"><svg width="9" height="9"></svg></button><button>×</button><div aria-hidden="true"><button>Hidden</button></div>');
    });
    const found = await nameless(t.page);
    assert.equal(found.length, 3, found.join('\n'));
    await t.page.close();
  });
}
