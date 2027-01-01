// The calmer screen: one options button in the message box, the welcome screen's next step,
// links in an opened search, the quiet summary, and the "/" menu's most used rows.
export default async function ({ test, open, nextMessage, nextMessageValue, slashMenu, menuRow, assert, fixtures }) {
  const { base, conversation, agentsState } = fixtures;
  const click = (t, sel) => t.page.$eval(sel, (el) => el.click());
  const focused = (t) => t.page.evaluate(() => document.activeElement?.dataset.row ?? document.activeElement?.tagName);

  const model = conversation.providers[0].models[0];
  const longModel = { ...model, name: 'Claude Sonnet 5.5 (1M context, preview of the winter release)', efforts: ['low', 'medium', 'high', 'xhigh'].map((id) => ({ id })), defaultEffort: 'medium' };
  const providers = [{ ...conversation.providers[0], models: [longModel] }];
  const agents = [{ name: 'build' }, { name: 'a-documentation-writer-with-a-long-name' }];
  const run = { depth: 'quick', time: '10m', tests: 'changed', keep: true };
  const reply = { id: 'm9', sessionId: 'ses_1', role: 'assistant', createdAt: Date.now() - 500, completedAt: Date.now() - 400, model: conversation.model, usage: { input: 900_000, output: 500, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 1 }, parts: [{ id: 'm9p', type: 'text', text: 'Done.' }] };
  /** Everything the row can hold at once: a long model and agent, options set, Auto, sub-agents, a full context. */
  const full = () => {
    const a = agentsState();
    return { ...conversation, providers, effort: 'xhigh', agents, agent: agents[1].name, approvals: 'auto', replyTools: { ...base.replyTools, run }, messages: [...a.messages.slice(0, 2), reply, a.messages[2]], activity: 'busy' };
  };

  /** What sticks out of the message box, is squashed, or lies over its neighbour. */
  const faults = (t) =>
    t.page.evaluate(() => {
      const row = document.querySelector('.input-row');
      const box = document.querySelector('.input-box').getBoundingClientRect();
      const out = [];
      let last = -Infinity;
      for (const el of row.children) {
        const r = el.getBoundingClientRect();
        if (getComputedStyle(el).display === 'none' || r.width === 0) continue;
        const name = el.className;
        if (r.right > box.right - 5 || r.left < box.left) out.push(`${name}: ${r.left} to ${r.right}, the box ${box.left} to ${box.right}`);
        if (r.left < last - 0.6) out.push(`${name} lies over the one before it`);
        if (el.matches('button, .menu-anchor, .mic-anchor') && r.width < 20) out.push(`${name} is ${r.width} px wide`);
        last = r.right;
      }
      const auto = document.querySelector('.options-auto');
      if (auto) {
        const a = auto.getBoundingClientRect();
        const b = document.querySelector('.options-btn').getBoundingClientRect();
        if (a.width < 30 || a.right > b.right + 0.5) out.push(`Auto is cut: ${a.left} to ${a.right}, its button ${b.left} to ${b.right}`);
      }
      return out;
    });

  await test('calm: nothing sticks out of the message box from 270 to 700 px, idle, busy, with text and while dictating', async () => {
    const recording = { id: 'r1', startedAt: Date.now() - 4000, handsFree: true };
    const compare = { runs: [], next: { engine: 'opencode', name: 'GPT-6.3 Astra with a long name', model: { providerId: 'openai', modelId: 'gpt-6.3-astra' } } };
    const states = {
      plain: { ...conversation },
      idle: { ...full(), activity: 'idle' },
      busy: full(),
      'codex, no agents': { ...full(), engine: 'codex', agents: [], agent: undefined },
      compare: { ...full(), compare },
      dictating: { ...full(), activity: 'idle', dictation: { ...base.dictation, addon: 'present', recording } },
      'dictating while busy, comparing': { ...full(), compare, dictation: { ...base.dictation, addon: 'present', recording } },
    };
    const found = [];
    for (const [name, state] of Object.entries(states)) {
      const t = await open('dark', 400, 620);
      await t.host({ type: 'state', state });
      await t.page.waitForSelector('.options-btn');
      for (const text of name.startsWith('dictating') ? [false] : [false, true]) {
        if (text) await t.page.type('textarea', 'a message');
        for (let width = 270; width <= 700; width += width < 480 ? 10 : 44) {
          await t.page.setViewport({ width, height: 620, deviceScaleFactor: 1 });
          await t.page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
          for (const f of await faults(t)) found.push(`${name}${text ? ' with text' : ''}, ${width} px: ${f}`);
          if (state.approvals === 'auto' && !(await t.page.$('.options-auto'))) found.push(`${name}, ${width} px: Auto is not said`);
          if (width === 300 || width === 400) await t.shot(`calm-row-${name.replace(/\W+/g, '-')}${text ? '-text' : ''}-${width}`);
        }
      }
      await t.page.close();
    }
    assert.equal(found.length, 0, `${found.length} faults: ${found.slice(0, 12).join(' | ')}`);
  });

  await test('calm: the options button opens one list, each row its own choices, and the keyboard finds its way back', async () => {
    const t = await open('dark', 358, 620);
    await t.host({ type: 'state', state: base });
    await t.page.waitForSelector('.options-btn');
    // Everything on its usual setting: the icon alone.
    assert.equal(await t.text('.options-btn'), '');
    assert.match(await t.page.$eval('.options-btn', (el) => el.getAttribute('aria-label')), /^For the next message: agent build; how far to go: Normal; approvals: Ask first$/);
    await t.page.focus('.options-btn');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('.next-menu');
    assert.deepEqual(await t.page.$$eval('.next-menu .cmd-row', (els) => els.map((e) => [...e.children].map((c) => c.textContent.trim()).join(' | '))), ['Agent | build', 'How far to go | Normal', 'Approvals | Ask first', 'Send later | Type a message first']);
    assert.equal(await focused(t), 'agent');
    await t.shot('calm-options');
    // Down to Approvals and in; Esc steps back to the row, the left arrow too, then Esc closes.
    await t.page.keyboard.press('ArrowDown');
    await t.page.keyboard.press('ArrowDown');
    await t.page.keyboard.press('Enter');
    assert.equal(await focused(t), 'approvals:ask');
    await t.page.keyboard.press('Escape');
    assert.equal(await focused(t), 'approvals');
    await t.page.keyboard.press('ArrowRight');
    assert.equal(await focused(t), 'approvals:ask');
    await t.page.keyboard.press('ArrowLeft');
    assert.equal(await focused(t), 'approvals');
    // Send later says why it cannot be opened yet.
    await t.page.keyboard.press('ArrowDown');
    assert.equal(await focused(t), 'later');
    await t.page.keyboard.press('Enter');
    assert.equal(await t.page.$('.next-menu .cmd-sub'), null);
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('.next-menu'), null);
    assert.equal(await focused(t), 'TEXTAREA');
    // How far to go: the arrows choose, and the words come to the button.
    await nextMessage(t, 'run');
    await t.page.keyboard.press('ArrowRight');
    assert.equal(await t.page.evaluate(() => document.activeElement.dataset.run), 'polished');
    assert.ok(await t.page.$('.next-menu .run-choices'), 'the arrow chose, it did not go back');
    await t.page.click('.next-menu [data-row="back"]');
    assert.equal(await focused(t), 'run');
    assert.equal(await t.text('.options-btn .pill-text'), 'Polished');
    // Choosing an agent closes the list; a click outside does too.
    await t.page.click('.next-menu [data-row="agent"]');
    await t.page.click('.next-menu [data-row="agent:plan"]');
    assert.deepEqual(await t.posted('setAgent'), [{ type: 'setAgent', agent: 'plan' }]);
    assert.equal(await t.page.$('.next-menu'), null);
    await nextMessage(t);
    await t.page.mouse.click(180, 90);
    await t.page.waitForFunction(() => !document.querySelector('.next-menu'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('calm: Send later, Codex and an untrusted folder in the options list', async () => {
    const t = await open('dark', 300, 620);
    await t.host({ type: 'state', state: { ...base, engine: 'codex', agents: [], agent: undefined, approvals: 'auto' } });
    await t.page.waitForSelector('.options-btn');
    assert.equal(await t.text('.options-btn'), 'Auto');
    await nextMessage(t, 'approvals');
    assert.match(await t.text('.next-menu .menu-note'), /Inside its sandbox Codex runs other commands without asking/);
    await t.shot('calm-codex-300');
    await t.page.keyboard.press('Escape');
    await t.page.keyboard.press('Escape');
    await t.page.type('textarea', 'later please');
    assert.equal(await nextMessageValue(t, 'later'), 'Off');
    await nextMessage(t, 'later');
    // A date of your own: the arrows stay with the field, Esc still goes back.
    await t.page.$$eval('.when-rows .menu-item', (els) => els.at(-1).click());
    await t.page.waitForSelector('.when-custom input');
    await t.page.keyboard.press('ArrowUp');
    assert.equal(await t.page.evaluate(() => document.activeElement.type), 'datetime-local');
    await t.page.keyboard.press('Escape');
    assert.equal(await focused(t), 'later');
    await t.page.click('.next-menu [data-row="later"]');
    await t.page.click('.when-rows .menu-item');
    assert.equal((await t.posted('schedule'))[0].text, 'later please');
    assert.equal(await t.page.$('.next-menu'), null);
    await t.host({ type: 'patch', patch: { trusted: false } });
    await nextMessage(t);
    assert.equal(await t.text('.next-menu [data-row="later"] .cmd-hint'), 'Trust this folder first');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('calm: the welcome screen offers the last session and the changes that wait for a review', async () => {
    for (const [theme, width] of [['dark', 358], ['light', 300]]) {
      const t = await open(theme, width, 620);
      await t.host({ type: 'state', state: { ...base, workspaceChanges: { files: 4, added: 1286, removed: 12 } } });
      await t.page.waitForSelector('.recent-changes');
      const lists = () => t.page.$$eval('.recent h2', (els) => els.map((h) => [h.textContent, ...[...h.nextElementSibling.querySelectorAll('.recent-title')].map((e) => e.textContent)]));
      assert.deepEqual(await lists(), [['Continue', 'Refactor the auth middleware', 'Review 4 changed files'], ['Recent sessions', 'Why is the CI job flaky?', 'Write tests for the usage ledger']]);
      assert.equal(await t.text('.recent-changes .recent-time'), '+1,286 −12');
      await t.shot(`calm-welcome-${theme}-${width}`);
      // The message is put in the box, once; nothing is sent.
      await click(t, '.recent-changes');
      await click(t, '.recent-changes');
      await t.page.waitForFunction(() => document.querySelector('textarea').value);
      const text = await t.page.$eval('textarea', (el) => el.value);
      assert.equal(text.match(/Review the uncommitted changes/g).length, 1);
      assert.equal(await focused(t), 'TEXTAREA');
      assert.deepEqual(await t.posted('send'), []);
      // One session, one new file without a count.
      await t.host({ type: 'patch', patch: { sessions: base.sessions.slice(0, 1), workspaceChanges: { files: 1 } } });
      assert.deepEqual(await lists(), [['Continue', base.sessions[0].title, 'Review 1 changed file']]);
      assert.equal(await t.page.$('.recent-changes .recent-time'), null);
      // Nothing uncommitted (cleared fields come as null), and no session at all: as before.
      await t.host({ type: 'patch', patch: { workspaceChanges: null } });
      assert.equal(await t.page.$('.recent-changes'), null);
      await t.host({ type: 'patch', patch: { sessions: [], workspaceChanges: { files: 3 } } });
      assert.equal(await t.page.$('.recent'), null);
      assert.ok(await t.page.$('.welcome-line'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  const user = { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: Date.now() - 60_000, parts: [{ id: 'u1p', type: 'text', text: 'Where is it?' }] };
  const step = (id, tool, input, output, more = {}) => ({ id, type: 'tool', tool, callId: `c_${id}`, status: 'completed', title: '', input, output, ...more });
  const chat = (parts, more = {}, state = {}) => ({ ...conversation, ...state, messages: [user, { id: 'r1', sessionId: 'ses_1', role: 'assistant', createdAt: Date.now() - 50_000, completedAt: Date.now() - 40_000, model: conversation.model, parts, ...more }] });
  const text = { id: 'answer', type: 'text', text: 'There it is.' };

  await test('calm: an opened search links to file and line, with the raw output one click away', async () => {
    const many = `Found 14 matches\n/work/app/src/a.ts:\n${Array.from({ length: 13 }, (_, i) => `  Line ${i + 3}: needle ${i}\n`).join('\n')}\n\n/elsewhere/deep/b c.ts:\n  Line 7: needle last\n`;
    const t = await open('dark', 358, 700);
    const state = { folder: '/work/app' };
    await t.host({ type: 'state', state: chat([step('g', 'grep', { pattern: 'needle\\d' }, many), text], {}, state) });
    await t.page.waitForSelector('[data-part="g"]');
    assert.deepEqual([await t.text('[data-part="g"] .step-label'), await t.text('[data-part="g"] .step-title')], ['Searched for', 'needle\\d']);
    await click(t, '[data-part="g"] .step-head');
    assert.equal(await t.page.$$eval('.found-list li', (els) => els.length), 10);
    assert.equal(await t.text('.found-list li'), 'src/a.ts line 3');
    assert.equal(await t.text('.found-foot span'), '14 matches in 2 files');
    await click(t, '.found-more');
    assert.deepEqual(await t.page.$$eval('.found-list li', (els) => [els.length, els.at(-1).textContent]), [14, 'deep/b c.ts line 7']);
    assert.equal(await t.page.$('.found-more'), null);
    await t.clearPosted();
    await t.page.click('.found-list li:last-child .found-link');
    await t.page.keyboard.down('Control');
    await t.page.click('.found-list li:first-child .found-link');
    await t.page.keyboard.up('Control');
    assert.deepEqual(await t.posted('openFile'), [{ type: 'openFile', path: '/elsewhere/deep/b c.ts#L7' }, { type: 'openFile', path: '/work/app/src/a.ts#L3', to: 'side' }]);
    assert.equal(await t.page.$('[data-part="g"] .tool-io'), null);
    await click(t, '.found-raw');
    assert.deepEqual(await t.page.$$eval('[data-part="g"] .fold-label', (els) => els.map((e) => e.textContent)), ['Input', 'Output']);
    assert.equal(await t.page.$eval('.found-raw', (el) => el.getAttribute('aria-expanded')), 'true');
    await click(t, '.found-raw');
    assert.equal(await t.page.$('[data-part="g"] .tool-io'), null);

    // Look-alike of a real search, for the feature gallery.
    const some = 'Found 5 matches\n/work/app/src/api/upload.ts:\n  Line 18: export async function retry(\n\n  Line 64: await retry(send, 3);\n\n/work/app/src/api/client.ts:\n  Line 9: retry(\n\n/work/app/src/jobs/sync.ts:\n  Line 41: retry(\n\n/work/app/test/upload.test.ts:\n  Line 27: retry(\n';
    await t.host({ type: 'state', state: chat([step('k', 'grep', { pattern: 'retry\\(' }, some), { ...text, text: 'Uploads, the client and the sync job retry; one test covers it.' }], { id: 'r3' }, state) });
    await t.page.waitForSelector('[data-part="k"]');
    await click(t, '[data-part="k"] .step-head');
    await t.page.mouse.move(5, 5);
    await t.shot('calm-search');
    await t.host({ type: 'state', state: chat([step('g', 'grep', { pattern: 'needle\\d' }, many), text], {}, state) });
    await t.page.waitForSelector('[data-part="g"]');
    if (!(await t.page.$('[data-part="g"].open'))) await click(t, '[data-part="g"] .step-head');

    // Find in the conversation still reaches the text behind the links.
    await click(t, '[data-part="g"] .step-head');
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('KeyF');
    await t.page.keyboard.up('Control');
    await t.page.waitForSelector('.find-input');
    await t.page.type('.find-input', 'needle 2');
    await t.page.waitForSelector('.find-open');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('[data-part="g"] .tool-io');
    await t.page.waitForFunction(() => /^1 of 1$/.test(document.querySelector('.find-count').textContent));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('calm: reads and pages are links, a worktree session opens its own files, and an unknown output stays as it was', async () => {
    const t = await open('light', 300, 700);
    const read = step('r', 'Read', { file_path: 'src/a.ts' }, '12\tconst a = 1;\n13\tconst b = 2;');
    const page = step('w', 'WebFetch', { url: 'https://example.com/docs/a-long-address-that-has-to-wrap-somewhere' }, 'Some words.');
    const odd = step('o', 'Grep', { pattern: 'x' }, 'The search did something else.');
    await t.host({ type: 'state', state: chat([read, page, odd], {}, { worktrees: { available: true, list: [{ engine: 'opencode', sessionId: 'ses_1', path: '/work/app-wt/', branch: 'openhub/x' }] } }) });
    await t.page.waitForSelector('[data-part="r"]');
    for (const id of ['r', 'w', 'o']) await click(t, `[data-part="${id}"] .step-head`);
    assert.equal(await t.text('[data-part="r"] .found-one'), 'src/a.ts lines 12 to 13');
    await t.clearPosted();
    await click(t, '[data-part="r"] .found-link');
    assert.deepEqual(await t.posted('openFile'), [{ type: 'openFile', path: '/work/app-wt/src/a.ts#L12' }]);
    await click(t, '[data-part="w"] .found-link');
    assert.deepEqual(await t.posted('openExternal'), [{ type: 'openExternal', url: page.input.url }]);
    assert.equal(await t.page.$('[data-part="o"] .found'), null);
    assert.deepEqual(await t.page.$$eval('[data-part="o"] .fold-label', (els) => els.map((e) => e.textContent)), ['Input', 'Output']);
    assert.equal(await t.page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
    await t.shot('calm-reads-light-300');
    await t.page.close();
  });

  await test('calm: the summary is red only when the reply itself was cut off', async () => {
    const failed = step('f', 'bash', { command: 'npm run bench' }, undefined, { status: 'error', error: 'exit 1' });
    const work = [step('a', 'bash', { command: 'ls' }, 'x'), step('b', 'Grep', { pattern: 'x' }, 'src/a.ts:1:x'), failed];
    const t = await open('dark', 358, 700);
    const color = (sel) => t.page.$eval(sel, (el) => getComputedStyle(el).color);
    await t.host({ type: 'state', state: chat([...work, text]) });
    await t.page.waitForSelector('.work-line');
    assert.match(await t.text('.work-line .step-title'), /1 failed/);
    assert.equal(await t.page.$('.work-line.failed'), null);
    await click(t, '.work-line .step-head');
    await t.page.waitForSelector('[data-part="f"]');
    const [summary, fine, bad] = [await color('.work-line > .step-icon'), await color('.work-line .step:not(.failed) .step-icon'), await color('[data-part="f"] .step-icon')];
    assert.equal(summary, fine);
    assert.notEqual(bad, fine);
    assert.equal(await color('[data-part="f"] .step-label'), bad);
    // Cut off by a limit: red, and only the lines that failed are.
    await t.host({ type: 'state', state: chat([...work, text, { id: 'n', type: 'notice', level: 'warn', text: 'Stopped after 50 tool rounds.' }], { id: 'r2' }) });
    await t.page.waitForSelector('.work-line.failed');
    assert.equal(await color('.work-line > .step-icon'), bad);
    if (!(await t.page.$('.work-line.open'))) await click(t, '.work-line .step-head');
    assert.equal(await color('.work-line .group-steps .step-icon, .work-line .work-body .step:not(.failed) > .step-icon'), fine);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('calm: the "/" menu starts with the rows used most, and does not move while it is open', async () => {
    const t = await open('dark', 358, 700);
    await t.host({ type: 'state', state: { ...conversation, menuUse: { mcp: 5, usage: 9, awake: 6 } } });
    await slashMenu(t);
    const sections = () => t.page.$$eval('.cmd-section', (els) => els.map((e) => [e.querySelector('h3').textContent, ...[...e.querySelectorAll('[data-row]')].map((r) => r.dataset.row)]));
    const first = await sections();
    assert.deepEqual(first[0], ['You use these most', 'usage', 'awake', 'mcp']);
    assert.equal(first.at(-1)[0], 'Companion');
    const ids = first.flatMap((x) => x.slice(1));
    assert.equal(new Set(ids).size, ids.length, 'no row is there twice');
    assert.ok(await t.page.$('.cmd-menu [data-row="mcp"] .alert-mark'), 'the alert moved up with its row');
    await t.shot('calm-menu');
    // New counts from the host while it is open change nothing; the next time they do.
    await t.host({ type: 'patch', patch: { menuUse: { doctor: 50 } } });
    assert.deepEqual(await sections(), first);
    // The filter works on the groups as they are.
    await t.page.type('.cmd-filter', 'usage');
    assert.deepEqual((await sections()).filter((x) => x[0] !== 'Slash commands'), [['View', 'usage', 'fileLinks'].slice(0, 2)]);
    await t.clearPosted();
    await t.page.keyboard.press('Enter');
    assert.deepEqual(await t.posted('menuUsed'), [{ type: 'menuUsed', id: 'usage' }]);
    await menuRow(t, 'doctor');
    await slashMenu(t);
    assert.deepEqual((await sections())[0], ['You use these most', 'doctor', 'history', 'changes']);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });
}
