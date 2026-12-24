// The small card that says what is missing before the first message: install, sign in, a provider, for
// every engine, on the start screen and in a chat. `UI_ONLY="setup card"` runs them. Screenshots: `su-`.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const { base, conversation } = fixtures;
  const NPM = { 'claude-code': 'npm install -g @anthropic-ai/claude-code', codex: 'npm install -g @openai/codex', opencode: 'npm install -g @opencode/cli' };
  const LOGIN = { 'claude-code': 'claude auth login --claudeai', codex: 'codex login', opencode: 'opencode auth login' };
  const NAME = { 'claude-code': 'Claude Code', codex: 'Codex', opencode: 'opencode' };
  const on = (engine, status, more = {}) => ({ ...base, engine, engines: base.engines.map((e) => (e.engine === engine ? { engine, state: 'ready', ...status } : e)), auth: undefined, ...more });
  const auth = (engine, a) => ({ auth: { engine, mode: 'subscription', signedIn: false, ...a }, setup: { loginCommand: LOGIN[engine] } });
  const down = (more) => ({ state: 'unavailable', detail: 'It did not start.', ...more });
  const buttons = (t) => t.page.$$eval('.setup-card :is(.btn, .small-link)', (b) => b.map((x) => x.textContent));
  const press = (t, label) => t.page.$$eval('.setup-card :is(.btn, .small-link)', (b, l) => b.find((x) => x.textContent === l).click(), label);
  /** The card is low, shows its whole command, and nothing of the page (Agent Smith too) lies over its buttons. */
  const good = async (t, width, what) => {
    const r = await t.page.evaluate(() => {
      const card = document.querySelector('.setup-card');
      const code = card.querySelector('code');
      const covered = [...card.querySelectorAll('button')].filter((b) => {
        const q = b.getBoundingClientRect();
        return [[q.left + 3, q.top + 3], [q.right - 3, q.bottom - 3], [(q.left + q.right) / 2, (q.top + q.bottom) / 2]].some(([x, y]) => !b.contains(document.elementFromPoint(x, y)));
      });
      return { h: card.offsetHeight, cut: !!code && (code.scrollWidth > code.clientWidth + 1 || code.scrollHeight > code.clientHeight + 1), covered: covered.map((b) => b.textContent || b.title), wide: document.documentElement.scrollWidth > window.innerWidth };
    });
    assert.ok(r.h <= (width >= 400 ? 108 : 136), `${what}: ${r.h} px high at ${width}`);
    assert.deepEqual({ cut: r.cut, covered: r.covered, wide: r.wide }, { cut: false, covered: [], wide: false }, `${what} at ${width}`);
  };

  for (const engine of ['claude-code', 'codex', 'opencode'])
    await test(`setup card: ${NAME[engine]} is not installed: its exact command, Install and Copy`, async () => {
      for (const [theme, width] of [['dark', 400], ['light', 270], ['dark', 760]]) {
        const t = await open(theme, width, 640);
        await t.host({ type: 'state', state: on(engine, down({ missing: 'cli' })) });
        await t.page.waitForSelector('[data-setup="install"]');
        assert.equal(await t.text('.setup-card .small-title'), `${NAME[engine]} is not installed`);
        assert.equal(await t.text('.setup-card code'), NPM[engine]);
        assert.deepEqual(await buttons(t), ['Install', 'Check again', 'Other engines']);
        assert.ok(await t.page.$('.recent'), 'the sessions stay under it');
        await sleep(300);
        await good(t, width, 'install');
        await t.shot(`su-install-${engine}-${width}`);
        await t.clearPosted();
        await t.page.click('.setup-card .small-copy');
        await press(t, 'Install');
        await press(t, 'Check again');
        assert.deepEqual(await t.posted('copy'), [{ type: 'copy', text: NPM[engine] }]);
        assert.equal((await t.posted('installEngine')).length, 1);
        assert.equal((await t.posted('restartEngine')).length, 1);
        // The terminal runs it: one line, and it goes by itself once the engine is there.
        await t.host({ type: 'patch', patch: { setup: { installing: engine } } });
        assert.match(await t.text('[data-setup="installing"]'), new RegExp(`Installing ${NAME[engine]} in the terminal…`));
        assert.ok((await t.page.$eval('.setup-card', (e) => e.offsetHeight)) <= (width >= 400 ? 62 : 80));
        await t.host({ type: 'patch', patch: { setup: {}, engines: on(engine, {}).engines } });
        assert.equal(await t.page.$('.setup-card'), null);
        assert.deepEqual(t.consoleErrors, []);
        await t.page.close();
      }
    });

  for (const engine of ['claude-code', 'codex'])
    await test(`setup card: sign in to ${NAME[engine]} with the exact command, at the start and in a chat`, async () => {
      for (const [theme, width, start] of [['dark', 400, true], ['light', 400, false], ['dark', 270, false], ['light', 760, false]]) {
        const t = await open(theme, width, 700);
        const chat = start ? {} : { sessionId: conversation.sessionId, messages: conversation.messages };
        await t.host({ type: 'state', state: on(engine, {}, { ...chat, ...auth(engine) }) });
        await t.page.waitForSelector('[data-setup="signIn"]');
        assert.equal(await t.text('.setup-card .small-title'), `Sign in to ${NAME[engine]}`);
        assert.equal(await t.text('.setup-card code'), LOGIN[engine]);
        assert.deepEqual(await buttons(t), ['Sign in', ...(engine === 'codex' ? ['Device code'] : []), 'Use an API key']);
        await sleep(1200);
        await good(t, width, 'sign in');
        if (!start) {
          const [card, box, smith] = await t.page.evaluate(() => ['.app > .setup-card', '.composer', '.roamer'].map((q) => document.querySelector(q)?.getBoundingClientRect().toJSON()));
          assert.ok(card.bottom <= box.top + 1, 'over the message box');
          if (smith) assert.ok(smith.bottom <= card.top + 12, `Agent Smith stands on the card (${smith.bottom}, ${card.top})`);
        }
        await t.shot(`su-signin-${engine}-${start ? 'start' : 'chat'}-${width}`);
        await t.clearPosted();
        await press(t, 'Sign in');
        assert.deepEqual(await t.posted('signIn'), [{ type: 'signIn' }]);
        await t.host({ type: 'patch', patch: auth(engine, { pending: true }) });
        assert.match(await t.text('[data-setup="pending"]'), /Finish in your browser.*Open again/);
        await t.host({ type: 'patch', patch: auth(engine, { signedIn: true, billing: 'subscription' }) });
        assert.equal(await t.page.$('.setup-card'), null, 'gone once signed in');
        assert.deepEqual(t.consoleErrors, []);
        await t.page.close();
      }
    });

  await test('setup card: opencode without a model, and one line while it has only the free ones', async () => {
    const t = await open('dark', 400, 640);
    const ready = { modelList: { state: 'ready' }, setup: { loginCommand: LOGIN.opencode } };
    await t.host({ type: 'state', state: on('opencode', {}, { ...ready, providers: [] }) });
    await t.page.waitForSelector('[data-setup="opencode"]');
    assert.equal(await t.text('.setup-card code'), LOGIN.opencode);
    await good(t, 400, 'opencode');
    await t.shot('su-opencode');
    await t.clearPosted();
    await press(t, 'Choose provider');
    assert.equal((await t.posted('manageProviders')).length, 1);
    const free = { ...base.providers[0], id: 'opencode', name: 'opencode', signIn: 'Free models, no sign-in' };
    await t.host({ type: 'patch', patch: { providers: [free] } });
    await t.page.waitForSelector('[data-setup="free"]');
    assert.equal(await t.page.$('.setup-card'), null, 'no box: it works as it is');
    assert.ok((await t.page.$eval('[data-setup="free"]', (e) => e.offsetHeight)) <= 30);
    await t.shot('su-opencode-free');
    await t.page.click('[data-setup="free"] .small-close');
    assert.equal(await t.page.$('[data-setup="free"]'), null);
    // Closed is closed, for the next start too.
    await t.host({ type: 'patch', patch: { providers: [] } });
    await t.host({ type: 'patch', patch: { providers: [free] } });
    assert.equal(await t.page.$('[data-setup="free"]'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('setup card: a long error of an engine keeps the card small, and all of it is behind the arrow', async () => {
    const detail = `Codex exited (code 1): Error loading config.toml: ${'invalid value in the section of a provider, '.repeat(12)}line 41.`;
    const t = await open('dark', 400, 640);
    await t.host({ type: 'state', state: on('codex', down({ detail })) });
    await t.page.waitForSelector('[data-setup="failed"]');
    await good(t, 400, 'long error');
    assert.match(await t.text('.setup-card .small-note'), /^Codex exited \(code 1\): Error loading config\.toml.*…$/);
    await t.page.click('.setup-card .small-fold');
    assert.equal(await t.text('.setup-card .small-detail'), detail);
    await t.shot('su-failed-long');
    await t.page.close();
  });

  await test('setup card: Copilot, Direct, a wrong path, an engine that fails, a key that is missing', async () => {
    for (const [name, state, title, main, posts] of [
      ['copilot', on('vscode-lm', down()), 'Sign in to GitHub Copilot', 'Sign in', { type: 'hostPage', page: 'copilot' }],
      ['provider', on('direct', down()), 'Add a model provider', 'Add provider', { type: 'manageProviders' }],
      ['path', on('codex', down({ missing: 'path' })), 'Codex is not where the setting says', 'Open setting', { type: 'guard', guard: { action: 'openSettings', query: 'opencodeHub.codex.path' } }],
      ['failed', on('codex', down({ detail: 'Codex exited (code 1): invalid transport in mcp_servers.x' })), 'Codex is not available', 'Try again', { type: 'restartEngine' }],
      ['key', on('claude-code', {}, auth('claude-code', { mode: 'apiKey' })), 'Add an API key for Claude Code', 'Add API key', { type: 'useApiKey' }],
      ['billing', on('codex', {}, auth('codex', { signedIn: true, billing: 'apiKey' })), 'Codex is using an API key', 'Sign in', { type: 'signIn' }],
    ])
      for (const [theme, width] of [['dark', 400], ['light', 270]]) {
        const t = await open(theme, width, 640);
        await t.host({ type: 'state', state });
        await t.page.waitForSelector(`[data-setup="${name}"]`);
        assert.equal(await t.text('.setup-card .small-title'), title);
        await sleep(300);
        await good(t, width, name);
        await t.shot(`su-${name}-${width}`);
        await t.clearPosted();
        await press(t, main);
        assert.deepEqual(await t.posted(posts.type), [posts]);
        assert.deepEqual(t.consoleErrors, []);
        await t.page.close();
      }
  });
}
