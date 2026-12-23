// Commands that run on while the chat goes on: the card of the one a reply waits for, the card
// over the message box, the plain cards of those that ended, and one column for everything.
// Screenshots are prefixed `bg-`.
import { narrow } from '../narrow.mjs';

export default async function ({ test, open, sleep, assert, fixtures }) {
  const now = Date.now();
  const sid = 'ses_bg';
  const TEST = 'npm run test:e2e';
  const SERVER = 'uvicorn api.main:app --reload --port 8001';
  const user = (id, text, ago) => ({ id, sessionId: sid, role: 'user', createdAt: now - ago, parts: [{ id: `${id}p`, type: 'text', text }] });
  const asst = (id, ago, parts, done = ago - 2000) => ({ id, sessionId: sid, role: 'assistant', createdAt: now - ago, ...(done ? { completedAt: now - done } : {}), model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' }, parts });
  const say = (id, text) => ({ id, type: 'text', text });
  const running = (over = {}) => ({ id: 'cmd', type: 'tool', tool: 'Bash', callId: 'c1', status: 'running', title: TEST, input: { command: TEST }, startedAt: Date.now() - 48_000, output: '[40/63] checkout.spec.ts\n[41/63] cart.spec.ts\n', ...over });
  const task = (id, command, ago, output, over = {}) => ({ id, kind: 'command', label: command, command, startedAt: Date.now() - ago, output, canStop: true, ...over });
  const chat = (over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    capabilities: { ...fixtures.base.capabilities, steer: true, background: 'move' },
    sessionId: sid,
    sessions: [{ id: sid, engine: 'claude-code', title: 'Start the backend', createdAt: now - 900_000, updatedAt: now - 60_000 }],
    model: { providerId: 'anthropic', modelId: 'claude-sonnet-5-5' },
    activity: 'idle',
    messages: [user('u1', 'run the e2e suite and fix whatever fails', 300_000), asst('a1', 290_000, [say('x1', 'I will run the suite first.')])],
    ...over,
  });
  const text = (t, sel) => t.page.$eval(sel, (el) => el.textContent.replace(/\s+/g, ' ').trim());
  const last = async (t, type) => (await t.posted(type)).at(-1);

  await test('background: a command that takes long gets a card with Run in background and Stop', async () => {
    const t = await open('dark', 1035, 520);
    await t.host({ type: 'state', state: chat({ activity: 'busy', messages: [user('u1', 'run the e2e suite', 60_000), asst('a1', 59_000, [say('x1', 'First the suite.'), running({ startedAt: Date.now() - 8000 })], 0)] }) });
    await t.page.waitForSelector('.step.running');
    assert.equal(await t.page.$('[data-bg="front"]'), null, 'a step for the first ten seconds');
    await t.page.waitForSelector('[data-bg="front"]', { timeout: 5000 });
    assert.equal(await t.page.$('.step.running'), null, 'the card takes the place of the step');
    assert.equal(await t.page.$('.status-line'), null, 'nothing says it a second time');
    assert.match(await text(t, '[data-bg="front"] .change-head'), /^Running ?npm run test:e2e ?1\ds ?Run in background ?Stop$/);
    const colors = await t.page.evaluate(() => {
      const probe = document.createElement('i');
      probe.style.color = 'var(--oh-accent)';
      document.querySelector('.app').append(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const of = (sel, p) => getComputedStyle(document.querySelector(sel))[p];
      return { accent, border: of('[data-bg="front"]', 'borderTopColor'), move: of('.bg-move', 'backgroundColor'), stop: of('.bg-stop', 'borderTopColor'), stopText: of('.bg-stop', 'color') };
    });
    for (const [k, v] of Object.entries(colors)) assert.equal(v, colors.accent, `${k} in the accent colour`);
    await t.page.click('[data-bg="front"] .change-toggle');
    assert.match(await text(t, '[data-bg="front"] .bg-text'), /\[41\/63\] cart\.spec\.ts/);
    assert.equal(await text(t, '[data-bg="front"] .change-foot-text'), 'Goes to the background by itself after 2 minutes.');
    await t.shot('bg-01-running-dark');
    // The gallery's picture: the same in a side bar.
    await narrow(t, 420, 'bg-01-running-dark-440');
    await t.page.click('.bg-move');
    assert.ok(await last(t, 'backgroundMove'));
    await t.page.click('[data-bg="front"] .bg-stop');
    assert.equal((await last(t, 'commandStop')).callId, 'c1');
    // A message waits for this reply: the command stays until it ends, and the card says why.
    await t.host({ type: 'patch', patch: { scheduled: [{ id: 'q1', engine: 'claude-code', sessionId: sid, text: 'then commit it', attachments: [], sendAt: now, createdAt: now, queued: true }] } });
    await t.page.waitForFunction(() => /^Stays here until it ends/.test(document.querySelector('[data-bg="front"] .change-foot-text')?.textContent ?? ''));
    // Send now is there without pointing at the message.
    assert.equal(await text(t, '.queue-steer'), 'Send now');
    assert.ok(await t.page.$eval('.queue-steer', (el) => el.getBoundingClientRect().width > 40));
    // The step goes back to a quiet line when the command ends.
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: sid, messageId: 'a1', part: { ...running(), status: 'completed', endedAt: Date.now(), output: 'ok' } } });
    await t.page.waitForFunction(() => !document.querySelector('[data-bg="front"]') && !!document.querySelector('.step.k-run'));
    await t.page.close();
  });

  await test('background: engines that cannot move a command say so on its card', async () => {
    const t = await open('dark', 700, 460);
    const busy = (engine, caps) => chat({ engine, capabilities: { ...fixtures.base.capabilities, ...caps }, activity: 'busy', messages: [user('u1', 'run it', 60_000), asst('a1', 59_000, [running()], 0)] });
    await t.host({ type: 'state', state: busy('codex', { steer: true, background: 'yields' }) });
    await t.page.waitForSelector('[data-bg="front"]');
    assert.equal(await t.page.$('.bg-move'), null);
    await t.page.click('[data-bg="front"] .change-toggle');
    assert.match(await text(t, '[data-bg="front"] .change-foot-text'), /goes on by itself within 30 seconds/);
    await t.host({ type: 'state', state: busy('opencode', { steer: false, background: undefined }) });
    await t.page.waitForFunction(() => /cannot run in the background here/.test(document.querySelector('[data-bg="front"] .change-foot-text')?.textContent ?? ''));
    assert.equal(await t.page.$('.bg-move'), null);
    assert.ok(await t.page.$('.bg-stop'), 'it can always be stopped');
    await t.page.close();
  });

  await test('background: the card over the message box, one task and several, with Stop on each', async () => {
    const t = await open('dark', 1035, 560);
    await t.host({ type: 'state', state: chat({ background: { tasks: [task('t1', SERVER, 7000, 'INFO  Uvicorn running on http://127.0.0.1:8001\n')] } }) });
    await t.page.waitForSelector('.bg-tray');
    assert.match(await text(t, '.bg-tray .change-head'), /^In the background ?uvicorn api\.main:app --reload --port 8001 ?\ds ?127\.0\.0\.1:8001 ?Stop$/);
    assert.equal(await t.page.$('.send.stop'), null, 'the chat is free');
    // He stands on the card, not in it.
    await sleep(300);
    const feet = await t.page.evaluate(() => ({ smith: document.querySelector('.roamer').getBoundingClientRect().top, tray: document.querySelector('.bg-tray').getBoundingClientRect().top }));
    assert.ok(feet.smith < feet.tray - 30, 'Agent Smith stands on the card');
    await t.shot('bg-02-one-task-dark');
    await t.page.click('.bg-tray .address');
    assert.equal((await last(t, 'openExternal')).url, 'http://127.0.0.1:8001');
    await t.page.click('.bg-tray .bg-stop');
    assert.equal((await last(t, 'backgroundStop')).taskId, 't1');
    await t.host({ type: 'patch', patch: { background: { tasks: [task('t1', SERVER, 1_100_000, 'INFO  Uvicorn running on http://127.0.0.1:8001\n'), task('t2', TEST, 192_000, '[41/63] cart.spec.ts\n')] } } });
    await t.page.waitForFunction(() => /^2 running in the background/.test(document.querySelector('.bg-tray .change-title')?.textContent ?? ''));
    await t.page.click('.bg-tray .change-toggle');
    assert.equal(await t.page.$$eval('.bg-tray .bg-row .bg-stop', (els) => els.length), 2);
    assert.equal(await text(t, '.bg-tray [data-task="t2"] .bg-progress'), '41 of 63');
    assert.equal(await text(t, '.bg-tray .change-foot-text'), 'Keep chatting. Claude is told when one ends.');
    await t.shot('bg-03-two-tasks-dark');
    // The gallery's picture: the same in a side bar.
    await narrow(t, 480, 'bg-03-two-tasks-dark-440');
    await t.page.click('.bg-tray .bg-link.bad');
    assert.ok(await last(t, 'backgroundStopAll'));
    await t.page.click('.bg-tray [data-task="t2"] .change-toggle');
    await t.page.waitForSelector('.bg-tray [data-task="t2"] .bg-text');
    // During a reply: what Stop does, and typing goes on.
    await t.host({ type: 'patch', patch: { activity: 'busy' } });
    await t.page.waitForFunction(() => document.querySelector('.stop-hint')?.textContent === 'Stop ends this reply. Background tasks keep running.');
    await t.page.type('.composer textarea', 'next task');
    assert.equal(await t.page.$eval('.composer textarea', (el) => el.value), 'next task');
    // The last one ends: the card goes.
    await t.host({ type: 'patch', patch: { background: { tasks: [] } } });
    await t.page.waitForFunction(() => !document.querySelector('.bg-tray'));
    await t.page.close();
  });

  await test('background: a stopped task leaves its card where it was stopped, and later messages come below', async () => {
    const t = await open('dark', 1035, 700);
    const ended = (id, command, ms, over) => ({ id, label: command, command, startedAt: now - 200_000 - ms, endedAt: now - 200_000, output: '[41/63] cart.spec.ts', ...over });
    const messages = [user('u1', 'run the suite in the background', 500_000), asst('a1', 490_000, [say('x1', 'It runs.')]), user('u2', 'what does the retry flag do?', 300_000), asst('a2', 290_000, [say('x2', 'It runs a failed test again.')]), user('u3', 'add the retry flag', 100_000), asst('a3', 90_000, [say('x3', 'Added.')])];
    await t.host({ type: 'state', state: chat({ messages, backgroundMarks: [{ id: 'm1', afterId: 'a2', at: now - 200_000, tasks: [ended('t2', TEST, 192_000, { stoppedBy: 'you' })] }] }) });
    await t.page.waitForSelector('[data-mark="m1"]');
    assert.match(await text(t, '[data-mark="m1"] .change-head'), /^You stopped ?npm run test:e2e ?3m 12s · 41 of 63$/);
    const order = () => t.page.evaluate(() => [...document.querySelectorAll('[data-message-id], [data-mark]')].map((el) => el.dataset.messageId ?? el.dataset.mark));
    assert.deepEqual(await order(), ['u1', 'a1', 'u2', 'a2', 'm1', 'u3', 'a3']);
    const plain = await t.page.evaluate(() => [getComputedStyle(document.querySelector('[data-mark]')).borderTopColor, getComputedStyle(document.querySelector('.app')).getPropertyValue('--oh-accent')]);
    assert.notEqual(plain[0], plain[1]);
    await t.shot('bg-04-stopped-dark');
    // The gallery's picture: the same in a side bar.
    await narrow(t, 560, 'bg-04-stopped-dark-440');
    // Several stopped together share one card; a failed one names what failed; its place survives other message ids.
    await t.host({ type: 'patch', patch: { backgroundMarks: [{ id: 'm2', afterId: 'gone', at: now - 200_000, tasks: [ended('t1', SERVER, 1_100_000, { stoppedBy: 'you' }), ended('t2', TEST, 192_000, { stoppedBy: 'you' })] }, { id: 'm3', afterId: 'a3', at: now - 1000, tasks: [ended('t9', TEST, 242_000, { failed: true, exitCode: 1, output: ' Tests  1 failed | 62 passed (63)' })] }] } });
    await t.page.waitForSelector('[data-mark="m2"]');
    assert.deepEqual(await order(), ['u1', 'a1', 'u2', 'a2', 'm2', 'u3', 'a3', 'm3']);
    assert.match(await text(t, '[data-mark="m2"] .change-head'), /^You stopped 2 background tasks$/);
    assert.match(await text(t, '[data-mark="m3"] .change-head'), /^Ended ?npm run test:e2e ?4m 02s · 1 failed$/);
    await t.page.click('[data-mark="m2"] .change-toggle');
    assert.equal(await t.page.$$eval('[data-mark="m2"] .bg-row', (els) => els.length), 2);
    await t.shot('bg-05-stopped-together-dark');
    // What the agent says after a task ended is a reply of its own under the card: the first answer stays as it was.
    await t.host({ type: 'event', event: { type: 'message.updated', message: asst('a4', 500, [say('x4', 'The suite finished: 62 passed, 1 failed.')], 100) } });
    await t.page.waitForFunction(() => document.querySelector('[data-message-id="a4"]'));
    assert.deepEqual((await order()).slice(-3), ['a3', 'm3', 'a4']);
    await t.page.close();
  });

  await test('alignment: every message, card and line has the message box\'s edges, at every width', async () => {
    const t = await open('dark', 1400, 1400);
    const file = (path) => ({ path, status: 'M', added: 3, removed: 1 });
    const messages = [user('u1', 'fix it', 90_000), asst('a1', 80_000, [{ id: 'r', type: 'tool', tool: 'Read', callId: 'c0', status: 'completed', title: 'a.ts', input: { file_path: 'a.ts' } }, say('x1', 'Done.')]), user('u2', 'and run it', 60_000), asst('a2', 59_000, [say('x2', 'Running.'), running()], 0)];
    await t.host({
      type: 'state',
      state: chat({
        activity: 'busy',
        messages,
        changes: { ...fixtures.base.changes, turns: [{ turnId: 'u1', files: [file('src/a.ts')], review: {}, at: now }], session: [] },
        background: { tasks: [task('t1', SERVER, 7000, '')] },
        backgroundMarks: [{ id: 'm1', afterId: 'a1', at: now - 70_000, tasks: [{ id: 'z', label: TEST, command: TEST, startedAt: now - 90_000, endedAt: now - 70_000 }] }],
        scheduled: [{ id: 'q1', engine: 'claude-code', sessionId: sid, text: 'then commit it', attachments: [], sendAt: now, createdAt: now, queued: true }],
      }),
    });
    await t.page.waitForSelector('[data-bg="front"]');
    const edges = () =>
      t.page.evaluate(() => {
        const box = document.querySelector('.input-box').getBoundingClientRect();
        const list = ['.day-line', '.msg.user', '.msg.assistant', '.change-card', '.bg-tray', '.queue', '.status-line', '.waiting-strip', '.steps'];
        const off = [];
        let n = 0;
        for (const sel of list)
          for (const el of document.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect();
            if (!r.width) continue;
            n++;
            if (Math.abs(r.left - box.left) > 1 || Math.abs(r.right - box.right) > 1) off.push(`${sel} ${Math.round(r.left)}–${Math.round(r.right)}, box ${Math.round(box.left)}–${Math.round(box.right)}`);
          }
        return { off, n };
      });
    for (const width of [1400, 1035, 900, 700, 420, 300]) {
      await t.page.setViewport({ width, height: 1400, deviceScaleFactor: 1 });
      await sleep(250);
      const { off, n } = await edges();
      assert.ok(n >= 9, `${n} things measured at ${width}`);
      assert.deepEqual(off, [], `at ${width} px`);
    }
    // The line of a turn at work, and with a conversation long enough to scroll.
    await t.host({ type: 'patch', patch: { messages: [...Array.from({ length: 40 }, (_, i) => (i % 2 ? asst(`l${i}`, 200_000 - i * 1000, [say(`l${i}x`, 'A line of the answer.')]) : user(`l${i}`, 'Another question', 200_000 - i * 1000))), user('u9', 'go', 1000)], background: { tasks: [] } } });
    for (const width of [1400, 900, 420]) {
      await t.page.setViewport({ width, height: 700, deviceScaleFactor: 1 });
      await t.page.waitForSelector('.status-line');
      await sleep(250);
      assert.deepEqual((await edges()).off, [], `scrolling, at ${width} px`);
    }
    await t.page.close();
  });

  await test('alignment: the account line on the start screen is as wide as its text', async () => {
    const t = await open('dark', 1264, 600);
    await t.host({ type: 'state', state: chat({ messages: [], sessionId: 'new', auth: { signedIn: true, billing: 'subscription', label: 'Claude account · Max · you@example.com' } }) });
    await t.page.waitForSelector('.account-chip');
    const w = await t.page.evaluate(() => {
      const c = document.querySelector('.account-chip').getBoundingClientRect();
      const inner = [...document.querySelector('.account-chip').children].reduce((n, e) => n + e.getBoundingClientRect().width, 0);
      const app = document.querySelector('.welcome').getBoundingClientRect();
      return { chip: c.width, inner, off: Math.abs((c.left + c.right) / 2 - (app.left + app.right) / 2) };
    });
    assert.ok(w.chip < w.inner + 50, `as wide as its text (${w.chip} for ${w.inner})`);
    assert.ok(w.off <= 1, 'in the middle');
    await t.shot('bg-06-account-dark');
    await t.page.close();
  });
}
