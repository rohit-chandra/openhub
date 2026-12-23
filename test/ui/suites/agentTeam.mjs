// The agents of a turn, in the conversation and in their editor tab. Screenshots: a-*.
const now = Date.now();
const sub = (id, description, over = {}, part = {}) => ({
  id,
  type: 'tool',
  tool: 'Agent',
  callId: `c_${id}`,
  status: over.status === 'completed' ? 'completed' : 'running',
  startedAt: now - 100_000,
  ...(over.status === 'completed' ? { endedAt: now - 28_000 } : {}),
  ...part,
  sub: { status: 'running', type: 'general-purpose', description, prompt: `${description}.\n\nReport each problem with file and line.`, model: 'claude-sonnet-5-6', tokens: 41_200, toolCount: 9, tools: [{ tool: 'Read', title: 'src/payments/refund.ts', status: 'completed' }], ...over },
});
const team = (done = false) => {
  const d = done ? { status: 'completed', result: 'Nothing found.' } : {};
  return [
    sub('g1', 'Check the refund rules', d),
    sub('g2', 'Test the payments', d),
    sub('g3', 'Look for security problems', d),
    sub('g4', 'Read the payment docs', { status: 'completed', result: 'Two promises are not kept.' }),
    sub('g5', 'Test card payments', d, { parentCallId: 'c_g2' }),
    sub('g6', 'Test PayPal payments', { status: 'completed', result: 'A failed payment shows no message.' }, { parentCallId: 'c_g2' }),
    // A step one of them took: it belongs to the agent, not to the reply.
    { id: 's1', type: 'tool', tool: 'Bash', callId: 'c_s1', parentCallId: 'c_g5', status: done ? 'completed' : 'running', title: 'npm test -- card', input: { command: 'npm test -- card' } },
  ];
};

export default async function ({ test, open, sleep, assert, fixtures }) {
  const chat = (parts, over = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    sessionId: 'ses_a',
    model: { providerId: 'claude-code', modelId: 'claude-opus-5-6' },
    sessions: [{ id: 'ses_a', engine: 'claude-code', title: 'Payment flow review', createdAt: now - 200_000, updatedAt: now }],
    activity: 'busy',
    messages: [
      { id: 'u1', sessionId: 'ses_a', role: 'user', createdAt: now - 130_000, parts: [{ id: 'u1p', type: 'text', text: 'Review the payment flow before we release it' }] },
      { id: 'r1', sessionId: 'ses_a', role: 'assistant', createdAt: now - 125_000, model: { providerId: 'claude-code', modelId: 'claude-opus-5-6' }, parts: [{ id: 't0', type: 'text', text: 'I will split this between a team of agents.' }, ...parts] },
    ],
    ...over,
  });
  const names = (t, root = '.team-card') => t.page.$$eval(`${root} button.agent-node .agent-name-text`, (els) => els.map((e) => e.textContent));

  await test('agents: a turn with several shows them as a flow in the reply, and a click tells everything about one', async () => {
    const t = await open('dark', 400, 860);
    // One agent is a line, as before.
    await t.host({ type: 'state', state: chat(team().slice(0, 1)) });
    await t.page.waitForSelector('.agent-step');
    assert.equal(await t.page.$('.team-card'), null);
    // A second one starts: now it is a team, and the first keeps its name.
    await t.host({ type: 'state', state: chat(team().slice(0, 2)) });
    await t.page.waitForSelector('.team-card.open');
    assert.deepEqual(await names(t), ['Ledger', 'Litmus']);
    await t.host({ type: 'state', state: chat(team()) });
    await t.page.waitForFunction(() => document.querySelectorAll('.team-card button.agent-node').length === 6);
    assert.deepEqual(await names(t), ['Ledger', 'Litmus', 'Cipher', 'Footnote', 'Swipe', 'Gauntlet']);
    assert.match(await t.text('.team-card .change-toggle'), /6 agents are working on this2 finished/);
    // Neither the calls that started them nor their own steps are listed a second time.
    assert.equal((await t.page.$$('.messages .step')).length, 0);
    // Who started whom: the two payment testers stand under the tester.
    const at = await t.page.$$eval('.team-card button.agent-node', (els) => Object.fromEntries(els.map((e) => [e.dataset.agent, e.getBoundingClientRect().toJSON()])));
    assert.ok(at.g5.top >= at.g2.bottom && at.g6.top >= at.g2.bottom && Math.abs((at.g5.x + at.g6.x) / 2 - at.g2.x) < 1);
    assert.ok(Object.values(at).every((r) => r.left >= 10 && r.right <= 390), 'four side by side fit in a side bar');
    await sleep(200);
    await t.shot('a-team');
    // Click: its instructions, what it did, on the map.
    await t.page.click('.team-card [data-agent="g1"]');
    await t.page.waitForSelector('.sheet .agent-detail');
    assert.equal(await t.text('.agent-detail h3'), 'Ledger');
    assert.match(await t.text('.agent-prompt pre'), /^Check the refund rules\.\n\nReport each problem/);
    assert.equal(await t.text('.agent-origin'), 'Spawned by the main agent');
    await sleep(300);
    await t.shot('a-detail');
    await t.page.click('.agent-show');
    await t.page.waitForFunction(() => !document.querySelector('.sheet') && document.activeElement?.dataset.agent === 'g1');
    // One finishes: only its mark and its line change.
    await t.page.evaluate(() => (window.__node = document.querySelector('[data-agent="g3"]')));
    const g3 = team()[2];
    await t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_a', messageId: 'r1', part: { ...g3, status: 'completed', endedAt: now, sub: { ...g3.sub, status: 'completed', result: 'ok' } } } });
    await t.page.waitForSelector('[data-agent="g3"] .agent-mark.completed');
    assert.ok(await t.page.evaluate(() => window.__node === document.querySelector('[data-agent="g3"]')));
    assert.equal(await t.page.$eval('.agent-line[data-to="g3"]', (e) => e.getAttribute('class')), 'agent-line completed');
    await t.clearPosted();
    await t.page.click('.team-card .change-head .btn');
    assert.deepEqual(await t.posted('agentsLarge'), [{ type: 'agentsLarge', id: 'g1' }]);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agents: finished, the team folds to a line with its faces, and stays clickable in later turns', async () => {
    const t = await open('dark', 400, 760);
    const done = chat([...team(true), { id: 'end', type: 'text', text: 'The review is finished.' }], { activity: 'idle' });
    done.messages[1].completedAt = now;
    await t.host({ type: 'state', state: done });
    await t.page.waitForSelector('.team-card:not(.open)');
    assert.equal(await t.text('.team-card .change-title'), '6 agents worked on this');
    assert.equal(await t.text('.team-side'), '1m 12s');
    assert.equal(await t.page.$$eval('.team-faces img', (e) => e.length), 5);
    assert.ok((await t.page.$eval('.team-card', (e) => e.offsetHeight)) < 44);
    await t.shot('a-team-done');
    // The line of the finished turn still lists every step when it is opened.
    await t.page.click('.work-line .step-head');
    await t.page.waitForSelector('.work-body .agent-step');
    assert.equal((await t.page.$$('.work-body .agent-step')).length, 6);
    await t.page.click('.work-line .step-head');
    // A new turn: the earlier agents are still one click away.
    await t.host({ type: 'state', state: { ...done, messages: [...done.messages, { id: 'u2', sessionId: 'ses_a', role: 'user', createdAt: now, parts: [{ id: 'u2p', type: 'text', text: 'Thanks' }] }] } });
    await t.page.click('.team-card .change-toggle');
    await t.page.waitForSelector('.team-card [data-agent="g6"]');
    await t.page.click('.team-card [data-agent="g6"]');
    await t.page.waitForSelector('.sheet .agent-detail');
    assert.match(await t.text('.agent-detail'), /Test PayPal payments[\s\S]*Report[\s\S]*A failed payment shows no message/);
    assert.equal(await t.text('.agent-origin'), 'Spawned by Litmus');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agents: twelve of them, in the narrowest side bar and in light', async () => {
    const t = await open('light', 260, 800);
    await t.host({ type: 'state', state: chat(Array.from({ length: 12 }, (_, i) => sub(`n${i}`, `Check module number ${i + 1} of the application for problems`))) });
    await t.page.waitForFunction(() => document.querySelectorAll('.team-card button.agent-node').length === 12);
    assert.equal(new Set(await names(t)).size, 12);
    // One row at any width: what does not fit is scrolled to, from the middle where the main agent is.
    const see = () => t.page.$eval('.team-card .agent-scroll', (e) => { return { rows: new Set([...e.querySelectorAll('button.agent-node')].map((n) => n.offsetTop)).size, scrolls: e.scrollWidth > e.clientWidth * 3, root: Math.round(e.querySelector('.agent-root').getBoundingClientRect().x + e.querySelector('.agent-root').offsetWidth / 2 - e.getBoundingClientRect().x - e.clientWidth / 2), left: e.scrollLeft, page: document.documentElement.scrollWidth <= window.innerWidth, more: e.parentElement.className }; });
    const first = await see();
    assert.deepEqual([first.rows, first.scrolls, first.page], [1, true, true]);
    assert.ok(Math.abs(first.root) <= 1 && /more-left more-right/.test(first.more), JSON.stringify(first));
    assert.ok((await t.page.$eval('.team-card', (e) => e.offsetHeight)) < 340);
    await t.shot('a-team-narrow-light');
    // Dragged: it moves, and the agent under the pointer is not clicked.
    const box = await t.page.$eval('.team-card button.agent-node:not([style*="left: -"])', () => { const n = [...document.querySelectorAll('.team-card button.agent-node')].map((e) => e.getBoundingClientRect()).find((r) => r.left > 60 && r.right < 220); return { x: n.x + 20, y: n.y + 40 }; });
    await t.page.mouse.move(box.x, box.y);
    await t.page.mouse.down();
    await t.page.mouse.move(box.x - 70, box.y, { steps: 5 });
    await t.page.mouse.up();
    await sleep(100);
    assert.equal((await see()).left, first.left + 70);
    assert.equal(await t.page.$('.sheet'), null);
    // The chat is made wider and narrower: the same row, and where the user scrolled to stays.
    for (const width of [500, 300, 760, 260]) {
      await t.page.setViewport({ width, height: 800 });
      await sleep(120);
      const now2 = await see();
      assert.deepEqual([now2.rows, now2.page], [1, true], `at ${width}`);
    }
    // A plain click still opens one.
    await t.page.click('.team-card [data-agent="n6"]');
    await t.page.waitForSelector('.sheet .agent-detail');
    await t.page.close();
  });

  await test('agents: "Open large" is an editor tab with the picked agent beside the flow', async () => {
    const t = await open('dark', 1100, 700, '&view=agents');
    await t.page.waitForSelector('.agents-large.empty');
    // The host hands over agents as `agentTurn` makes them; here they come from the chat's own bundle through a second page.
    const agent = (id, name, look, label, over = {}) => ({ id, messageId: 'r1', callId: `c_${id}`, name, look, label, state: 'running', startedAt: now - 90_000, tokens: 23_900, toolCount: 5, tools: [{ tool: 'Glob', title: 'test/payments/**', status: 'completed' }], prompt: `${label}, and report what fails.`, children: 0, ...over });
    const view = { title: 'Payment flow review', n: 1, picked: 'g2', busy: true, model: 'claude-opus-5-6', accent: '#d97757', agents: [agent('g1', 'Ledger', 0, 'Check the refund rules'), agent('g2', 'Litmus', 1, 'Test the payments', { children: 2 }), agent('g3', 'Cipher', 2, 'Look for security problems'), agent('g4', 'Footnote', 3, 'Read the payment docs', { state: 'completed', endedAt: now - 20_000 }), agent('g5', 'Swipe', 4, 'Test card payments', { parentId: 'g2' }), agent('g6', 'Relay', 5, 'Test PayPal payments', { parentId: 'g2', state: 'completed', endedAt: now - 40_000, result: 'A failed payment shows no message.' })] };
    await t.host({ type: 'agentsTab', view });
    await t.page.waitForSelector('.agent-detail');
    assert.equal(await t.text('.agent-detail h3'), 'Litmus');
    await sleep(200);
    await t.shot('a-large');
    await t.page.click('[data-agent="g6"]');
    await t.page.waitForFunction(() => document.querySelector('.agent-detail h3').textContent === 'Relay');
    assert.match(await t.text('.agent-detail'), /A failed payment shows no message/);
    // News of the agents keeps the pick; opening it again on another one moves it.
    await t.host({ type: 'agentsTab', view: { ...view, agents: view.agents.map((a) => ({ ...a, toolCount: 6 })) } });
    await sleep(100);
    assert.equal(await t.text('.agent-detail h3'), 'Relay');
    await t.clearPosted();
    await t.page.click('.agent-open');
    await t.page.click('.agent-show');
    assert.deepEqual(await t.posted('agentInChat'), [{ type: 'agentInChat', id: 'g6', what: 'transcript' }, { type: 'agentInChat', id: 'g6', what: 'chat' }]);
    await t.host({ type: 'agentsTab', view: { ...view, n: 2, picked: 'g1' } });
    await t.page.waitForFunction(() => document.querySelector('.agent-detail h3').textContent === 'Ledger');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agents: the chat follows the editor tab to a transcript', async () => {
    const t = await open('dark', 400, 760);
    await t.host({ type: 'state', state: chat(team()) });
    await t.page.waitForSelector('.team-card');
    await t.host({ type: 'openAgent', id: 'g4', what: 'transcript' });
    await t.page.waitForSelector('.agent-read');
    assert.equal(await t.text('.sheet-head h2'), 'Footnote: Read the payment docs');
    await t.host({ type: 'openAgent', id: 'g2', what: 'chat' });
    await t.page.waitForFunction(() => !document.querySelector('.sheet') && document.activeElement?.dataset.agent === 'g2');
    await t.page.close();
  });
}
