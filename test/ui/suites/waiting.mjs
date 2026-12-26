// A turn says what it is doing: Thinking only while the model thinks, "Waiting for…" while it is
// open only for a background command or its agents. What runs is on one folding card over the
// message box, which stays there whatever that line says. Screenshots are prefixed `w-`.
/** Whether the element is on screen: inside the view and not cut off by any box around it that scrolls or clips. */
const inView = (t, sel) =>
  t.page.$eval(sel, (el) => {
    const r = el.getBoundingClientRect();
    if (r.height === 0 || r.top < -1 || r.bottom > window.innerHeight + 1) return false;
    for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if (o === 'visible') continue;
      const pr = p.getBoundingClientRect();
      if (r.top < pr.top - 1 || r.bottom > pr.bottom + 1) return false;
    }
    return true;
  });

export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const WATCH = 'gh run watch 21754 --exit-status';
  const OUTPUT = ['Refreshing run status every 3 seconds. Press Ctrl+C to quit.', '', '* main CI · 21754', 'Triggered via push about 4 minutes ago', '', 'JOBS', '✓ lint in 41s', '✓ unit in 1m12s', '* e2e (ID 5512)'].join('\n');
  const watchTask = (over = {}) => ({ id: 'bk98', kind: 'command', label: 'Watch the CI run', command: WATCH, callId: 'c_watch', startedAt: now - 255_000, output: OUTPUT, outputAt: now - 20_000, outputPath: '/tmp/claude/tasks/bk98.output', canStop: true, ...over });
  /** A Claude Code session whose reply has ended while `gh run watch` still runs in the background. */
  const chat = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_ci',
    sessions: [{ id: 'ses_ci', engine: 'claude-code', title: 'Ship the VAT fix', createdAt: now - 900_000, updatedAt: now - 60_000 }, ...fixtures.base.sessions],
    model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
    activity: 'busy',
    messages: [
      { id: 'u1', sessionId: 'ses_ci', role: 'user', createdAt: now - 300_000, parts: [{ id: 'u1p', type: 'text', text: 'Push the VAT fix and tell me when CI is green.' }] },
      {
        id: 'a1',
        sessionId: 'ses_ci',
        role: 'assistant',
        createdAt: now - 290_000,
        model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
        parts: [
          { id: 't1', type: 'tool', tool: 'Bash', callId: 'c_push', status: 'completed', title: 'git push origin vat-fix', input: { command: 'git push origin vat-fix' }, output: 'To github.com:acme/shop.git\n   1a2b3c4..5d6e7f8  vat-fix -> vat-fix', startedAt: now - 280_000, endedAt: now - 276_000 },
          { id: 't2', type: 'tool', tool: 'Bash', callId: 'c_watch', status: 'completed', title: WATCH, input: { command: WATCH, run_in_background: true }, output: 'Command running in background with ID: bk98.', startedAt: now - 255_000, endedAt: now - 255_000 },
          { id: 'x1', type: 'text', text: 'Pushed. I am watching the CI run in the background and will report when it finishes.' },
        ],
      },
    ],
    background: { tasks: [watchTask()], replyEndedAt: now - 252_000 },
    ...over,
  });
  const statusLine = (t) => t.page.evaluate(() => document.querySelector('.status-line')?.textContent.replace(/\s+/g, ' ').trim() ?? '');

  await test('waiting: the status line names what happens, each state with its own icon and timer', async () => {
    const t = await open();
    const sid = 'ses_1';
    await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'busy' } });
    await t.host({ type: 'event', event: { type: 'message.updated', message: { id: 'm3', sessionId: sid, role: 'user', createdAt: Date.now(), parts: [{ id: 'u', type: 'text', text: 'And the tests?' }] } } });
    await t.host({ type: 'event', event: { type: 'message.updated', message: { id: 'm4', sessionId: sid, role: 'assistant', createdAt: Date.now() + 1, parts: [] } } });
    // B: the turn is open and nothing else is known. A spinner, and not the word "Thinking".
    await t.page.waitForFunction(() => document.querySelector('.status-line[data-kind="working"] .status-text')?.textContent === 'Working');
    assert.ok(await t.page.$('.status-line .spinner'));
    // A: the model's thinking streams.
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'm4', part: { id: 'r1', type: 'reasoning', text: 'The ledger tests ' } } });
    await t.host({ type: 'event', event: { type: 'part.delta', sessionId: sid, messageId: 'm4', partId: 'r1', delta: 'need the clock mocked.' } });
    await t.page.waitForFunction(() => document.querySelector('.status-line[data-kind="thinking"] .status-text')?.textContent === 'Thinking');
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.mood), 'thinking');
    await t.shot('w-01-thinking-dark');
    // ...and only while it streams: a few seconds without a chunk, and it is "Working" again, with a timer of its own.
    await t.page.waitForFunction(() => document.querySelector('.status-line')?.dataset.kind === 'working', { timeout: 6000 });
    await t.page.waitForFunction(() => /^· \d+s$/.test(document.querySelector('.status-line .status-time')?.textContent.trim() ?? ''), { timeout: 4000 });
    const first = await t.page.$eval('.status-line .status-time', (el) => Number(el.textContent.replace(/\D/g, '')));
    assert.ok(first <= 2, `the timer counts from the change of state, not from the start of the turn (${first}s)`);
    // C: a command in the foreground is named, with how long it has run.
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'm4', part: { id: 'tool1', type: 'tool', tool: 'Bash', callId: 'c9', status: 'running', title: 'npm test', input: { command: 'npm test -- --run ledger' }, startedAt: Date.now() - 3000 } } });
    await t.page.waitForFunction(() => document.querySelector('.status-line[data-kind="tool"] .status-code')?.textContent === 'npm test -- --run ledger');
    assert.match(await statusLine(t), /^Running tests ?npm test -- --run ledger ?· \ds$/);
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.mood), 'working');
    await t.shot('w-02-running-command-dark');
    // The time ticks without being read out each second, and the line is no live region: what it means is announced once (screenReader.mjs).
    assert.equal(await t.page.$eval('.status-line .status-time', (el) => el.getAttribute('aria-hidden')), 'true');
    assert.equal(await t.page.$('.status-line [aria-live], .status-line[role="status"]'), null);
    // This engine does not report output as it comes, so nothing is said about it.
    assert.equal(await t.page.$('.status-line .status-note'), null);
    // Other steps are named in plain words too.
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'm4', part: { id: 'tool1', type: 'tool', tool: 'Bash', callId: 'c9', status: 'completed', title: 'npm test', output: 'ok' } } });
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'm4', part: { id: 'tool2', type: 'tool', tool: 'Edit', callId: 'c10', status: 'running', title: 'src/ledger.ts' } } });
    await t.page.waitForFunction(() => document.querySelector('.status-line .status-text')?.textContent === 'Editing');
    assert.equal(await t.page.$eval('.status-line .status-code', (el) => el.textContent), 'ledger.ts');
    // F: a retry says what the engine says.
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'm4', part: { id: 'tool2', type: 'tool', tool: 'Edit', callId: 'c10', status: 'completed', title: 'src/ledger.ts' } } });
    await t.host({ type: 'patch', patch: { activity: 'retry', activityDetail: 'Retrying (attempt 2): overloaded' } });
    await t.page.waitForFunction(() => document.querySelector('.status-line[data-kind="retry"] .status-text')?.textContent === 'Retrying (attempt 2): overloaded');
    assert.equal(await t.page.$('.status-line .status-time'), null);
    // Approvals have lines of their own and the "?" face: that mood still means "waiting for you".
    await t.host({ type: 'patch', patch: { activity: 'busy', activityDetail: undefined, permissions: [{ id: 'p1', sessionId: sid, kind: 'bash', title: 'Allow bash?', detail: 'npm publish' }] } });
    await t.page.waitForFunction(() => document.querySelector('.ask-line code')?.textContent === 'npm publish' && !document.querySelector('.status-line'));
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.mood), 'waiting');
    assert.equal(await t.page.$('.status-line .spinner'), null);
    assert.equal(await t.page.$('.bg-tray'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  const tray = '.bg-tray';
  const title = (t) => t.page.$eval(`${tray} .change-title`, (el) => el.textContent);
  /** Where the card is and which element it is: it must be the very same one, not a new one in its place. */
  const pin = (t) => t.page.$eval(tray, (el) => ((window.__tray ??= el), { same: window.__tray === el, bottom: Math.round(el.getBoundingClientRect().bottom), height: Math.round(el.getBoundingClientRect().height) }));

  await test('waiting: the turn waits for a background command: the line says so, the card says for what', async () => {
    const t = await open('dark', 420, 720);
    await t.host({ type: 'state', state: { ...chat(), avatar: { enabled: true, style: 'buddy' } } });
    await t.page.waitForSelector('.status-line[data-kind="background"]');
    assert.equal(await t.text('.status-line .status-text'), 'Waiting for 1 background task');
    assert.equal(await t.page.$('.status-line .spinner'), null, 'nothing is being computed');
    // The timer counts from when the reply ended (4m 12s ago), not from the start of the turn (5m ago).
    assert.match((await t.text('.status-line .status-time')).trim(), /^· 4m [1-5]\ds$/);
    assert.equal(await t.text(`${tray} .bg-command`), WATCH);
    await t.page.click(`${tray} .change-toggle`);
    assert.match(await t.text(`${tray} .bg-text`), /\* e2e \(ID 5512\)$/);
    assert.equal(await t.text(`${tray} .change-foot-text`), 'Claude carries on when it finishes. Nothing needed from you.');
    assert.equal(await t.page.$eval('textarea', (el) => el.placeholder), 'Queue a message for when it’s done…');
    assert.equal(await t.text('.stop-hint'), 'Stop ends the turn and its background task');
    assert.ok(await inView(t, '.stop-hint'));
    // Agent Smith: calm (the idle look, not the "?" of "waiting for you"), his gaze held up and to the left, standing still.
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.gaze === '-0.8,-0.75', { timeout: 8000 });
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.mood), 'idle');
    assert.equal(await t.page.$eval('canvas.oki', (c) => c.dataset.walk), 'off');
    await t.shot('w-03-waiting-strip-dark');
    await t.clearPosted();
    await t.page.click(`${tray} .bg-stop`);
    assert.deepEqual(await t.posted('backgroundStop'), [{ type: 'backgroundStop', taskId: 'bk98' }]);
    await t.page.$$eval(`${tray} .bg-link`, (els) => els.find((e) => e.textContent === 'Open full output').click());
    assert.deepEqual(await t.posted('backgroundOutput'), [{ type: 'backgroundOutput', taskId: 'bk98' }]);
    await t.page.click('.send.stop');
    assert.equal((await t.posted('abort')).length, 1);
    await t.page.type('textarea', 'Then tag the release');
    assert.equal(await t.page.$eval('.send:not(.stop)', (el) => el.getAttribute('aria-label')), 'Queue, send when this reply is done');

    // The command's report wakes the model: the line changes, the card stays, open as it was.
    await pin(t);
    await t.host({ type: 'patch', patch: { background: { tasks: [watchTask()] } } });
    await t.page.waitForFunction(() => document.querySelector('.status-line')?.dataset.kind === 'working');
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.gaze === 'pointer');
    assert.ok((await pin(t)).same);
    assert.ok(await t.page.$(`${tray}.open`));
    // It finished and the turn is over: nothing is left of the wait.
    await t.host({ type: 'patch', patch: { background: { tasks: [] }, activity: 'idle' } });
    await t.page.waitForFunction(() => !document.querySelector('.bg-tray') && !document.querySelector('.status-line[data-kind]'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('waiting: the card of the agents stays in its place while the line under the reply changes', async () => {
    const t = await open('dark', 900, 760);
    const state = fixtures.agentsState(now);
    await t.host({ type: 'state', state: { ...state, avatar: { enabled: true, style: 'buddy' }, agentsWaitingSince: now - 61_000 } });
    await t.page.waitForSelector('.status-line[data-kind="agents"]');
    assert.equal(await t.text('.status-line .status-text'), 'Waiting for agents');
    assert.equal(await title(t), 'Agents · 1 of 3 done');
    const start = await pin(t);
    assert.ok(start.height < 45, 'folded: one line');
    await sleep(300);
    await t.shot('w-05-waiting-for-agents-dark');
    const step = (id, status) => t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'a2', part: { id, type: 'tool', tool: 'Bash', callId: `c_${id}`, status, title: 'npm test', input: { command: 'npm test' }, startedAt: Date.now(), ...(status === 'completed' ? { endedAt: Date.now(), output: 'ok' } : {}) } } });
    // Look at every frame: the card must not be gone, moved or replaced in any of them.
    await t.page.evaluate(() => {
      window.__bad = [];
      const first = document.querySelector('.bg-tray');
      const at = Math.round(first.getBoundingClientRect().bottom);
      const look = () => {
        const el = document.querySelector('.bg-tray');
        if (el !== first) window.__bad.push('replaced or gone');
        else if (Math.abs(Math.round(el.getBoundingClientRect().bottom) - at) > 1) window.__bad.push(`moved to ${el.getBoundingClientRect().bottom} from ${at}`);
        window.__look = requestAnimationFrame(look);
      };
      look();
    });
    // The main agent runs commands of its own, then waits, then again: what blinked before.
    for (let i = 0; i < 4; i++) {
      await t.host({ type: 'patch', patch: { agentsWaitingSince: null } }); // cleared fields travel as null
      await step(`s${i}`, 'running');
      await t.page.waitForFunction(() => document.querySelector('.status-line')?.dataset.kind === 'tool');
      if (i === 1) await t.shot('w-05b-agents-and-a-command-dark');
      await step(`s${i}`, 'completed');
      await t.host({ type: 'patch', patch: { agentsWaitingSince: Date.now() } });
      await t.page.waitForFunction(() => document.querySelector('.status-line')?.dataset.kind === 'agents');
    }
    assert.deepEqual(await t.page.evaluate(() => (window.cancelAnimationFrame(window.__look), [...new Set(window.__bad)])), []);
    assert.equal(await t.text('.stop-hint'), 'Stop ends the turn and its agents');

    // Open: a line for each agent, with what it does now. It opens the agent's steps.
    await t.page.click(`${tray} .change-toggle`);
    assert.equal(await t.page.$$eval(`${tray} [data-agent-row]`, (els) => els.length), 3);
    assert.equal(await t.text(`${tray} [data-agent-row="ag2"] .bg-agent-now`), 'Fetching lecture 12');
    assert.deepEqual(await t.page.$$eval(`${tray} .agent-mark`, (els) => els.map((e) => e.getAttribute('aria-label'))), ['Done', 'Running', 'Running']);
    assert.equal(await t.text(`${tray} .change-foot-text`), 'Claude carries on when they finish. Nothing needed from you.');
    await sleep(300);
    await t.shot('w-04-agents-open-dark');
    await t.page.setViewport({ width: 340, height: 700, deviceScaleFactor: 2 });
    await sleep(200);
    assert.ok((await t.page.$eval(tray, (el) => el.scrollWidth - el.clientWidth)) <= 0, 'fits a narrow side bar');
    await t.shot('w-04b-agents-open-narrow');
    await t.page.setViewport({ width: 900, height: 760, deviceScaleFactor: 2 });

    // One more finishes while the reply works: the count follows, the card stays open.
    const agent = state.messages[2].parts.find((p) => p.id === 'ag2');
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'a2', part: { ...agent, status: 'completed', endedAt: Date.now(), output: 'Done.', sub: { ...agent.sub, status: 'completed' } } } });
    await t.page.waitForFunction(() => document.querySelector('.bg-tray .change-title')?.textContent === 'Agents · 2 of 3 done');
    assert.ok(await t.page.$(`${tray}.open`));
    // A command in the background joins the same card.
    await t.host({ type: 'patch', patch: { background: { tasks: [watchTask()] } } });
    await t.page.waitForFunction(() => document.querySelector('.bg-tray .change-title')?.textContent === 'Agents · 2 of 3 done · 1 command running');
    assert.ok(await t.page.$(`${tray}.open [data-task="bk98"] .bg-stop`));
    assert.equal(await t.page.$$eval(tray, (els) => els.length), 1);
    // All done while the reply is still written: it stays until the reply is over, and then goes.
    const last = state.messages[2].parts.find((p) => p.id === 'ag3');
    await t.host({ type: 'patch', patch: { background: { tasks: [] }, agentsWaitingSince: null } });
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'a2', part: { ...last, status: 'completed', endedAt: Date.now(), output: 'Done.', sub: { ...last.sub, status: 'completed' } } } });
    await t.page.waitForFunction(() => document.querySelector('.bg-tray .change-title')?.textContent === 'Agents · 3 of 3 done');
    assert.equal(await t.text(`${tray} .change-foot-text`), 'All agents are done. The reply goes on.');
    await t.page.click(`${tray} [data-agent-row="ag1"] .bg-agent`);
    await t.page.waitForSelector('.sheet[aria-label="Agents"], .agent-map, .agent-read');
    await t.page.keyboard.press('Escape');
    await t.host({ type: 'patch', patch: { activity: 'idle' } });
    await t.page.waitForFunction(() => !document.querySelector('.bg-tray'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();

    // Another engine, in the light theme: no product is named that is not there.
    const o = await open('light', 420, 720);
    await o.host({ type: 'state', state: { ...state, engine: 'opencode', activity: 'busy', agentsWaitingSince: now - 61_000 } });
    await o.page.waitForSelector(tray);
    if (!(await o.page.$(`${tray}.open`))) await o.page.click(`${tray} .change-toggle`);
    assert.equal(await o.text(`${tray} .change-foot-text`), 'The agent carries on when they finish. Nothing needed from you.');
    assert.equal(await o.page.$(`${tray} .bg-stop`), null);
    await sleep(300);
    await o.shot('w-05c-agents-light');
    assert.deepEqual(o.consoleErrors, []);
    await o.page.close();
  });

  await test('waiting: a quiet command says for how long it has printed nothing', async () => {
    for (const [theme, width] of [
      ['dark', 400],
      ['light', 400],
      ['dark', 300],
    ]) {
      const t = await open(theme, width, 560);
      const call = (live) => ({ id: 'q1', type: 'tool', tool: 'bash', callId: 'cq', status: 'running', input: { command: 'npm test -- --run test/unit/usageLedger.test.ts' }, startedAt: Date.now() - 95_000, live });
      const step = (part) => t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'mq', part } });
      await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'busy', messages: [...fixtures.conversation.messages, { id: 'mq', sessionId: 'ses_1', role: 'assistant', createdAt: Date.now(), parts: [call({ outputAt: Date.now() })] }] } });
      // A command that runs this long has a card of its own, and nothing says it twice.
      await t.page.waitForSelector('[data-bg="front"]');
      assert.equal(await t.page.$('.status-line'), null);
      assert.match(await t.text('[data-bg="front"] .bg-elapsed'), /^1m 3\ds$/, 'it printed something just now');
      await step(call({ outputAt: Date.now() - 62_000 }));
      await t.page.waitForFunction(() => /^1m [34]\ds · no output for 1m 0\ds$/.test(document.querySelector('[data-bg="front"] .bg-elapsed')?.textContent ?? ''));
      const over = await t.page.$eval('[data-bg="front"]', (el) => el.scrollWidth - el.clientWidth);
      assert.ok(over <= 0, `fits ${width} px (${over} px over)`);
      assert.equal(await t.page.$('.bg-card progress, .bg-card [role="progressbar"]'), null);
      await t.shot(`w-09-quiet-command-${theme}-${width}`);
      // Reading and editing are counted, never estimated.
      const read = (n, status = 'completed') => ({ id: `r${n}`, type: 'tool', tool: 'read', callId: `cr${n}`, status, input: { filePath: `/work/app/src/file${n}.ts` } });
      await t.host({ type: 'events', events: [{ ...call(), status: 'completed', output: 'ok' }, read(1), read(2), read(3, 'running')].map((part) => ({ type: 'part.updated', sessionId: 'ses_1', messageId: 'mq', part })) });
      await t.page.waitForFunction(() => document.querySelector('.status-line .status-detail')?.textContent === '· 3 files so far');
      await t.shot(`w-10-reading-${theme}-${width}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('waiting: History shows a grey hourglass under Working, after the busy sessions, and never counts it as needing you', async () => {
    const t = await open('dark', 420, 720);
    const sessions = [
      { id: 'ses_ci', engine: 'opencode', title: 'Ship the VAT fix', createdAt: now - 900_000, updatedAt: now - 30_000 },
      { id: 'ses_busy', engine: 'opencode', title: 'Rename the ledger columns', createdAt: now - 800_000, updatedAt: now - 400_000 },
      ...fixtures.base.sessions,
    ];
    const attention = [
      { engine: 'opencode', sessionId: 'ses_busy', title: 'Rename the ledger columns', kind: 'working', text: 'Working', since: now - 400_000 },
      { engine: 'opencode', sessionId: 'ses_ci', title: 'Ship the VAT fix', kind: 'waiting', text: 'Waiting for 1 background task · gh run watch', since: now - 252_000 },
    ];
    await t.host({ type: 'state', state: { ...fixtures.base, sessions, attention, notify: { levels: { approval: 'desktop', question: 'desktop', finished: 'desktop', failed: 'desktop' }, sound: true, badgeUnseen: true } } });
    await t.page.waitForSelector('.history-btn');
    // Nothing calls for the user: no count on History, no line over the message box.
    assert.equal(await t.page.$('.history-btn .count-badge'), null);
    assert.equal(await t.page.$('.att-line-row'), null);
    assert.equal(await t.page.$eval('.history-btn', (el) => el.getAttribute('aria-label')), 'History');
    // The welcome list marks it with the hourglass too.
    assert.equal(await t.page.$$eval('.recent-row .att-mark.waiting', (els) => els.length), 1);
    await t.page.click('.history-btn');
    await t.page.waitForSelector('.history-tabs');
    assert.deepEqual(await t.page.$$eval('.history-tabs button', (els) => els.map((b) => b.textContent)), ['All 5', 'Needs you', 'Working 2', 'On hold', 'Done']);
    // All: the busy session first although the waiting one is newer, then the rest.
    assert.deepEqual((await t.page.$$eval('.list .row.session .row-title', (els) => els.map((e) => e.textContent.trim()))).slice(0, 2), ['Rename the ledger columns', 'Ship the VAT fix']);
    const row = '.list .row.session:nth-child(2)';
    assert.equal(await t.page.$eval(`${row} .att-mark`, (el) => `${el.className}|${el.getAttribute('aria-label')}|${el.title}`), 'att-mark waiting|Waiting|Waiting for 1 background task · gh run watch');
    assert.ok(await t.page.$(`${row} .att-mark.waiting svg`));
    assert.equal(await t.text(`${row} .row-flag.waiting`), 'Waiting for 1 background task · gh run watch');
    // Grey, like the other quiet text: not the amber of "needs you".
    const colours = await t.page.evaluate((sel) => {
      const probe = document.createElement('span');
      probe.style.color = 'var(--oh-warn)';
      document.body.appendChild(probe);
      const warn = getComputedStyle(probe).color;
      probe.style.color = 'var(--oh-muted)';
      const muted = getComputedStyle(probe).color;
      probe.remove();
      return { warn, muted, flag: getComputedStyle(document.querySelector(`${sel} .row-flag.waiting`)).color, mark: getComputedStyle(document.querySelector(`${sel} .att-mark.waiting`)).color };
    }, row);
    assert.equal(colours.flag, colours.muted);
    assert.equal(colours.mark, colours.muted);
    assert.notEqual(colours.flag, colours.warn);
    await sleep(300);
    await t.shot('w-06-history-waiting-dark');
    await t.page.click('.history-tabs [data-tab="working"]');
    assert.deepEqual(await t.page.$$eval('.list .row.session .row-title', (els) => els.map((e) => e.textContent.trim())), ['Rename the ledger columns', 'Ship the VAT fix']);
    await sleep(100);
    await t.shot('w-06b-history-working-tab-dark');
    await t.page.click('.history-tabs [data-tab="needs"]');
    assert.equal(await t.page.$$eval('.list .row.session', (els) => els.length), 0);
    // No chime was asked for, though the sound is on.
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
