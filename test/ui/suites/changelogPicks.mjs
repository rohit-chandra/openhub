// Prompt caching that is off, a sign-in that ends soon, read-only MCP tools, local models,
// right-to-left text, Codex's extra steps and large pictures. Screenshots: cp-*.
const now = Date.now();
const GB = 1e9;
const GIB = 1024 ** 3;
const efforts = ['low', 'medium', 'high', 'xhigh', 'max'].map((id) => ({ id }));
const usage = { input: 900, output: 120, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.004 };
const ref = (modelId, providerId = 'claude-code') => ({ providerId, modelId });
const user = (text) => ({ id: 'u1', sessionId: 's1', role: 'user', createdAt: now - 60_000, parts: [{ id: 'up', type: 'text', text }] });
const reply = (parts, model, extra = {}) => ({ id: 'a1', sessionId: 's1', role: 'assistant', createdAt: now - 59_000, completedAt: now - 40_000, model, usage, parts, ...extra });
const step = (id, tool, title, extra = {}) => ({ id, type: 'tool', tool, callId: id, status: 'completed', title, input: {}, output: 'ok', startedAt: now - 50_000, endedAt: now - 49_000, ...extra });
const CHAT = [user('Why is every request so slow after the auth change?'), reply([step('t1', 'Read', 'src/middleware/auth.ts'), step('t2', 'Edit', 'src/middleware/auth.ts'), { id: 'x', type: 'text', text: '`verify()` ran on every request. I cached the decoded claims on `req.auth` and skipped the health check. `/api/users` went from 41 ms to 12 ms.' }], ref('claude-opus-5-6'))];

export default async function ({ test, open, sleep, assert, fixtures, menuRow, modelPopup }) {
  const claude = (extra = {}) => ({
    ...fixtures.base,
    engine: 'claude-code',
    engines: fixtures.base.engines.map((e) => (e.engine === 'claude-code' ? { ...e, version: '2.1.354' } : e)),
    capabilities: { ...fixtures.base.capabilities, agents: false },
    agents: [],
    agent: undefined,
    sessionId: 's1',
    sessions: [{ id: 's1', engine: 'claude-code', title: 'Speed up the auth middleware', createdAt: now - 9e5, updatedAt: now }],
    model: ref('claude-opus-5-6'),
    providers: [{ id: 'claude-code', name: 'Claude Code', connected: true, models: [['claude-opus-5-6', 'Opus 5.6'], ['claude-sonnet-5-6', 'Sonnet 5.6'], ['claude-fable-5-2', 'Fable 5.2'], ['claude-haiku-5-5', 'Haiku 5.5'], ['claude-opus-5-5', 'Opus 5.5']].map(([id, name]) => ({ ...ref(id), name, contextWindow: 1_000_000, efforts, defaultEffort: 'medium' })) }],
    mcp: [],
    messages: CHAT,
    ...extra,
  });
  const direct = (extra = {}) => ({
    ...claude(),
    engine: 'direct',
    sessions: [{ id: 's1', engine: 'direct', title: 'Triage open issues', createdAt: now - 9e5, updatedAt: now }],
    model: ref('qwen/qwen3-coder', 'openrouter'),
    providers: [{ id: 'openrouter', name: 'OpenRouter', connected: true, models: [{ ...ref('qwen/qwen3-coder', 'openrouter'), name: 'Qwen3 Coder', contextWindow: 262_144 }] }],
    messages: [user('Which open issues mention dictation?'), reply([{ id: 'x', type: 'text', text: 'I will look through the open issues first.' }], ref('qwen/qwen3-coder', 'openrouter'))],
    ...extra,
  });
  const show = async (state, theme = 'dark', width = 400, height = 720) => {
    const t = await open(theme, width, height);
    await t.host({ type: 'state', state });
    await sleep(500);
    return t;
  };
  const noOverflow = async (t, selector) => assert.ok(await t.page.$eval(selector, (el) => el.scrollWidth <= el.clientWidth + 1), `${selector} is not wider than its box`);
  const close = async (t) => {
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  };

  await test('picks: the prompt caching card says what turned it off, and its buttons answer', async () => {
    const cacheOff = { engine: 'claude-code', names: ['DISABLE_PROMPT_CACHING_OPUS'], where: 'where Claude Code starts', keepOn: 'claude-code', model: 'Opus 5.6', plan: false, price: { input: 4, cacheRead: 0.2 } };
    for (const theme of ['light', 'dark']) {
      const t = await show(claude({ advice: { cacheOff, signInSnoozedUntil: undefined } }), theme);
      assert.match(await t.text('.cache-off'), /Prompt caching is off.*Turn on/);
      await t.shot(`cp-caching-off-folded-${theme}`);
      await t.page.click('.cache-off .small-fold');
      const text = await t.text('.cache-off .small-detail');
      assert.match(text, /DISABLE_PROMPT_CACHING_OPUS is set where Claude Code starts\./);
      assert.match(text, /\$4\.00 per million tokens instead of \$0\.20/);
      await t.shot(`cp-caching-off-${theme}`);
      if (theme === 'dark') {
        await t.clearPosted();
        for (const sel of ['.cache-off .btn.primary', '.cache-off .small-link', '.cache-off .small-close']) await t.page.click(sel);
        assert.deepEqual((await t.posted('advice')).map((m) => m.action), ['cacheOn', 'cacheKeep', 'cacheDismiss']);
        // It belongs to its engine: gone in another one.
        await t.host({ type: 'patch', patch: { engine: 'codex' } });
        assert.equal(await t.page.$('.cache-off'), null);
      }
      await close(t);
    }
  });

  await test('picks: with caching on there is no card, on the welcome screen or in a chat', async () => {
    for (const messages of [[], CHAT]) {
      const t = await show(claude({ messages, sessionId: messages.length ? 's1' : undefined }));
      assert.equal(await t.page.$('.cache-off'), null);
      await close(t);
    }
  });

  await test('picks: opencode with a weaker cache can be turned on, a provider that drops it cannot', async () => {
    const at = { model: 'GPT-6.3 Astra', plan: false, price: { input: 8, cacheRead: 0.4 } };
    const t = await show(claude({ engine: 'opencode', advice: { cacheOff: { ...at, engine: 'opencode', names: ['setCacheKey: false'], where: "for openai in opencode's config", keepOn: 'opencode/openai', partly: true } } }));
    assert.match(await t.text('.cache-off'), /Prompt caching is limited.*Turn on/);
    await t.page.click('.cache-off .small-fold');
    assert.match(await t.text('.cache-off .small-detail'), /setCacheKey: false is set for openai in opencode's config.*less often.*opencode in OpenHub only/s);
    await noOverflow(t, '.cache-off');
    await t.shot('cp-caching-limited');
    await t.host({ type: 'patch', patch: { engine: 'codex', advice: { cacheOff: { ...at, engine: 'codex', names: [], where: 'codex', seen: 3 } } } });
    await sleep(200);
    assert.match(await t.text('.cache-off'), /Prompt caching looks off/);
    await t.page.click('.cache-off .small-fold');
    assert.match(await t.text('.cache-off .small-detail'), /last 3 replies from GPT-6\.3 Astra read nothing from the cache.*\$8\.00 per million tokens instead of \$0\.40.*no switch on this computer/s);
    assert.equal(await t.page.$('.cache-off .btn.primary'), null);
    await noOverflow(t, '.cache-off');
    await t.shot('cp-caching-looks-off');
    await close(t);
  });

  await test('picks: a sign-in that ends soon is said once a day, in the last three days', async () => {
    const auth = (days) => ({ engine: 'claude-code', mode: 'subscription', signedIn: true, billing: 'subscription', label: 'Claude account', expiresAt: Date.now() + days * 86_400_000 });
    const t = await show(claude({ auth: auth(2) }));
    assert.match(await t.text('.ends-soon'), /Claude sign-in expires in 2 days/);
    await t.shot('cp-sign-in-expiry');
    await t.clearPosted();
    await t.page.click('.ends-soon .btn.primary');
    await t.page.click('.ends-soon .small-close');
    assert.equal((await t.posted('signIn')).length, 1);
    assert.deepEqual((await t.posted('advice')).map((m) => m.action), ['signInLater']);
    await t.host({ type: 'patch', patch: { advice: { cacheOff: undefined, signInSnoozedUntil: Date.now() + 80_000_000 } } });
    assert.equal(await t.page.$('.ends-soon'), null);
    await t.host({ type: 'patch', patch: { advice: { cacheOff: undefined, signInSnoozedUntil: undefined }, auth: auth(9) } });
    assert.equal(await t.page.$('.ends-soon'), null);
    await close(t);
  });

  await test('picks: a read-only MCP tool offers to stop asking for the ones that only read', async () => {
    const request = { id: 'p1', sessionId: 's1', kind: 'mcp', title: 'Allow github › search_issues?', detail: JSON.stringify({ query: 'is:open dictation', per_page: 30 }, null, 2), mcp: { server: 'github', tool: 'search_issues' }, readOnlyServer: 'github' };
    const t = await show(direct({ activity: 'busy', permissions: [request] }));
    await sleep(1000);
    assert.equal(await t.text('.ask-what'), 'Use Github: search issues · only reads');
    await t.page.click('.ask-details');
    await t.shot('cp-mcp-read-only-card');
    await t.clearPosted();
    await t.page.evaluate(() => [...document.querySelectorAll('.ask-sent button')].find((b) => /Always allow reading/.test(b.textContent)).click());
    assert.deepEqual((await t.posted('mcpReadOnly')).map(({ name, on }) => [name, on]), [['github', true]]);
    await close(t);
  });

  await test('picks: MCP servers have a switch for their read-only tools', async () => {
    const mcp = [
      { name: 'github', status: 'connected', enabled: true, canToggle: true, toolCount: 26, readOnlyTools: 17, readOnlyFree: true },
      { name: 'postgres', status: 'connected', enabled: true, canToggle: true, toolCount: 5, readOnlyTools: 3, readOnlyFree: false },
      { name: 'slack', status: 'connected', enabled: true, canToggle: true, toolCount: 9, readOnlyTools: 0, readOnlyFree: false },
      { name: 'linear', status: 'disabled', enabled: false, canToggle: true },
    ];
    const t = await show(direct({ mcp }));
    await t.host({ type: 'patch', patch: { panel: { name: 'mcp', nonce: 1 } } });
    await sleep(300);
    assert.equal((await t.page.$$('.mcp-free')).length, 2);
    await noOverflow(t, '.sheet-body');
    await t.shot('cp-mcp-read-only');
    await t.clearPosted();
    await t.page.click('[aria-label="Run read-only tools of postgres without asking"]');
    assert.deepEqual((await t.posted('mcpReadOnly')).map(({ name, on }) => [name, on]), [['postgres', true]]);
    await close(t);
  });

  const local = (extra = {}) => ({
    state: 'ready',
    machine: { memoryBytes: 32 * GIB, gpu: { name: 'RTX 4070', memoryBytes: 12 * GIB } },
    runtimes: [{ id: 'ollama', state: 'running' }, { id: 'lmstudio', state: 'stopped' }],
    models: [
      { runtime: 'ollama', id: 'qwen3-coder:30b', sizeBytes: 19 * GB, maxContext: 262_144, tools: true, loaded: true, loadedContext: 32_768, bytesPerToken: 98_304 },
      { runtime: 'ollama', id: 'qwen3:8b', sizeBytes: 5.2 * GB, maxContext: 40_960, tools: true, loaded: false, bytesPerToken: 147_456 },
      { runtime: 'ollama', id: 'llama3.3:70b', sizeBytes: 43 * GB, maxContext: 131_072, tools: true, loaded: false, bytesPerToken: 327_680 },
    ],
    busy: undefined,
    error: undefined,
    remote: undefined,
    ...extra,
  });
  await test('picks: local models say what fits, and load with the chosen context', async () => {
    const t = await show(direct({ localModels: local() }));
    await menuRow(t, 'localModels');
    assert.deepEqual((await t.posted('localModels')).map((m) => m.action), [{ kind: 'open' }]);
    await t.host({ type: 'patch', patch: { panel: { name: 'localModels', nonce: 2 } } });
    await sleep(300);
    assert.deepEqual(await t.page.$$eval('.local-fit', (els) => els.map((e) => e.textContent)), ['Fits, slower', 'Fits', 'Too big']);
    await noOverflow(t, '.sheet-body');
    await t.page.click('.local-runtime .btn');
    assert.match(await t.text('.local-how'), /lms server start/);
    await t.page.click('.local-runtime .btn');
    await t.shot('cp-local-models');
    await t.page.click('.sheet-body .row .row-main');
    await sleep(200);
    assert.match(await t.text('.effort-now'), /32K tokens/);
    assert.match(await t.text('.local-kv'), /19 GB.*3\.2 GB/);
    await t.shot('cp-local-model');
    await noOverflow(t, '.sheet-body');
    await t.clearPosted();
    await t.page.focus('.local-context .effort-range');
    await t.page.keyboard.press('ArrowRight');
    await t.page.click('.sheet-actions .btn.primary');
    assert.deepEqual((await t.posted('localModels')).map((m) => m.action), [{ kind: 'use', runtime: 'ollama', id: 'qwen3-coder:30b', context: 65_536 }]);
    await t.host({ type: 'patch', patch: { localModels: local({ busy: 'ollama/qwen3-coder:30b' }) } });
    assert.ok(await t.page.$eval('.sheet-actions .btn.primary', (b) => b.disabled));
    await t.host({ type: 'patch', patch: { localModels: local({ error: 'Ollama could not load qwen3-coder:30b: model requires more system memory.' }) } });
    assert.match(await t.text('.local-note.bad'), /more system memory/);
    await close(t);
  });

  await test('picks: local models with nothing installed, in WSL, in a narrow view', async () => {
    const t = await show(direct({ localModels: local({ models: [], machine: { memoryBytes: 16 * GIB }, runtimes: [{ id: 'ollama', state: 'missing' }, { id: 'lmstudio', state: 'running', problem: 'It wants an API key. Add it under Providers' }], remote: 'wsl' }), panel: { name: 'localModels', nonce: 1 } }), 'light', 300);
    assert.match(await t.text('.sheet-body'), /Not found on this computer.*Get it.*It wants an API key.*OpenHub runs in WSL/s);
    await noOverflow(t, '.sheet-body');
    await t.shot('cp-local-none');
    await close(t);
  });

  await test('picks: Hebrew reads right to left, code inside it left to right', async () => {
    const text = 'הפונקציה `verify()` רצה בכל בקשה. שני שינויים פותרים את זה:\n\n1. לשמור את התוצאה ב-`req.auth`\n2. לדלג על בדיקת התקינות\n\n```ts\nif (req.path === \'/healthz\') return next();\n```\n\nThis paragraph is English.';
    const t = await show(claude({ sessions: [{ id: 's1', engine: 'claude-code', title: 'שיפור הביצועים', createdAt: now, updatedAt: now }], messages: [user('למה כל בקשה איטית מאז השינוי באימות?'), reply([step('t1', 'Read', 'src/middleware/auth.ts'), { id: 'x', type: 'text', text }], ref('claude-opus-5-6'))] }));
    const dirs = await t.page.evaluate(() => {
      const dir = (el) => getComputedStyle(el).direction;
      return { bubble: dir(document.querySelector('.bubble')), blocks: [...document.querySelectorAll('.md > .mdb')].map((b) => dir(b.firstElementChild)), code: dir(document.querySelector('.md p code')), step: dir(document.querySelector('.step-head')) };
    });
    assert.deepEqual(dirs, { bubble: 'rtl', blocks: ['rtl', 'rtl', 'ltr', 'ltr'], code: 'ltr', step: 'ltr' });
    await t.shot('cp-rtl');
    await close(t);
  });

  await test('picks: Codex shows the picture it looked at, a hook and what an MCP server is doing', async () => {
    const parts = [step('c1', 'view_image', '/work/app/design.png', { input: { path: '/work/app/design.png' }, output: '' }), step('c2', 'shell', 'npm run build', { input: { command: 'npm run build' } }), step('c3', 'hook', 'Your hook added instructions'), step('c4', 'figma › get_file', 'Reading frame 12 of 40', { status: 'running', output: undefined, endedAt: undefined })];
    const t = await show(claude({ engine: 'codex', model: ref('gpt-6.3-astra', 'codex'), providers: [{ id: 'codex', name: 'Codex', connected: true, models: [{ ...ref('gpt-6.3-astra', 'codex'), name: 'GPT-6.3 Astra' }] }], sessions: [{ id: 's1', engine: 'codex', title: 'Match the settings page to the design', createdAt: now, updatedAt: now }], guard: { ...fixtures.base.guard, codexInfoSeen: true }, activity: 'busy', messages: [user('Match the settings page to design.png'), reply(parts, ref('gpt-6.3-astra', 'codex'), { completedAt: undefined, usage: undefined })] }));
    const steps = await t.page.$$eval('.step-head', (els) => els.map((e) => e.textContent));
    assert.match(steps[0], /Looked at an image.*design\.png/);
    assert.match(steps.join('\n'), /Hook.*Your hook added instructions/);
    assert.match(steps.join('\n'), /figma › get_file.*Reading frame 12 of 40/);
    await t.shot('cp-codex-steps');
    await close(t);
  });

  await test('picks: the model list with Claude 5.6', async () => {
    const t = await show(claude());
    await modelPopup(t);
    assert.match(await t.text('.model-pop'), /Opus 5\.6.*Sonnet 5\.6.*Default \(Medium\)/s);
    await t.shot('cp-claude-56');
    await close(t);
  });

  await test('picks: a pasted picture is made smaller, and a file that stays too large is said', async () => {
    const t = await show(claude());
    await t.clearPosted();
    await t.page.evaluate(async () => {
      const canvas = Object.assign(document.createElement('canvas'), { width: 3000, height: 1500 });
      canvas.getContext('2d').fillRect(0, 0, 3000, 1500);
      const blob = await new Promise((r) => canvas.toBlob(r, 'image/png'));
      const paste = (file) => {
        const dt = new DataTransfer();
        dt.items.add(file);
        document.querySelector('textarea').dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }));
      };
      paste(new File([blob], 'screen.png', { type: 'image/png' }));
      paste(new File([new Uint8Array(51 * 1024 * 1024)], 'dump.txt', { type: 'text/plain' }));
    });
    await sleep(800);
    const got = await t.page.evaluate(async () => {
      const [{ files }] = window.__posted.filter((m) => m.type === 'addFiles');
      const bitmap = await window.createImageBitmap(new window.Blob([files[0].data]));
      return [files[0].name, bitmap.width, bitmap.height];
    });
    assert.deepEqual(got, ['screen.png', 2000, 1000]);
    assert.deepEqual((await t.posted('attachProblem')).map((m) => m.text), ['dump.txt is larger than 50 MB and was not attached. Put it in the project and mention it with @ instead.']);
    await close(t);
  });
}
