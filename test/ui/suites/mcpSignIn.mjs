// The server list says what is wrong with a server and has the button that helps; in a chat, a
// missing sign-in is a notice of one line. Screenshots: `mcp-`.
export default async function ({ test, open, sleep, assert, fixtures }) {
  const servers = (over = {}) => [
    { name: 'playwright', status: 'connected', enabled: true, canToggle: true, source: '~/.claude.json', toolCount: 24 },
    { name: 'linear', status: 'needs_auth', enabled: true, canToggle: true, source: '~/.claude.json', ...over.linear },
    { name: 'serena', status: 'failed', enabled: true, canToggle: true, source: 'opencode', fix: '"protocol": "2026-07-28"', error: 'connection is serving the 2026-07-28 protocol', ...over.serena },
    { name: 'headroom', status: 'failed', enabled: true, canToggle: true, source: '~/.claude.json', error: 'spawn headroom ENOENT' },
  ];
  const help = (t) => t.page.$$eval('.sheet .mcp-help', (l) => l.map((e) => e.textContent));
  const press = (t, label) => t.page.$$eval('.mcp-help button, .mcp-sign-in button', (l, x) => l.find((b) => (b.getAttribute('aria-label') ?? b.textContent) === x || b.textContent === x).click(), label);

  await test('mcp: every server that does not work says why, and its button does what helps', async () => {
    for (const [theme, width] of [['dark', 560], ['dark', 400], ['light', 380]]) {
      const t = await open(theme, width, 640);
      await t.host({ type: 'state', state: { ...fixtures.base, engine: 'claude-code', mcp: servers() } });
      await t.host({ type: 'patch', patch: { panel: { name: 'mcp', nonce: 5 } } });
      await t.page.waitForSelector('.sheet .mcp-help');
      const said = await help(t);
      assert.equal(said.length, 3, 'nothing under the one that works');
      assert.match(said[0], /^Sign in/);
      assert.match(said[1], /^Fix.*2026-07-28.*opencode\.json/);
      assert.match(said[2], /^Try again.*full path/);
      const sheet = await t.text('.sheet');
      assert.match(sheet, /The program headroom was not found on this computer/);
      assert.match(sheet, /Sign in to use it/);
      assert.deepEqual(await t.page.$$eval('.mcp-help button', (l) => l.filter((b) => b.scrollWidth > b.clientWidth + 1).length), 0);
      await sleep(550);
      await t.shot(`mcp-panel-${width}`);
      for (const b of ['Sign in: linear', 'Fix: serena', 'Try again: headroom']) await press(t, b);
      assert.deepEqual(await t.posted('mcpDo'), [{ type: 'mcpDo', name: 'linear', what: 'signIn' }, { type: 'mcpDo', name: 'serena', what: 'fix' }, { type: 'mcpDo', name: 'headroom', what: 'retry' }]);
      await t.host({ type: 'patch', patch: { mcp: servers({ linear: { signingIn: { url: 'https://linear.app/oauth' } } }) } });
      await t.page.waitForFunction(() => /Finish the sign-in/.test(document.querySelector('.mcp-help')?.textContent));
      assert.match((await help(t))[0], /^Finish the sign-in in your browser\.Open it againCopy the linkCancel$/);
      await sleep(550);
      await t.shot(`mcp-signing-in-${width}`);
      await t.clearPosted();
      for (const b of ['Open it again', 'Copy the link', 'Cancel']) await press(t, b);
      assert.deepEqual((await t.posted('mcpDo')).map((m) => m.what), ['open', 'copy', 'cancel']);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });

  await test('mcp: a missing sign-in is one small line in a chat, and nothing on the start screen', async () => {
    for (const theme of ['dark', 'light']) {
      const t = await open(theme, 520, 620);
      await t.host({ type: 'state', state: { ...fixtures.base, engine: 'claude-code', messages: [], mcp: servers() } });
      assert.equal(await t.page.$('.mcp-sign-in'), null);
      await t.host({ type: 'state', state: { ...fixtures.conversation, engine: 'claude-code', activity: 'idle', permissions: [], questions: [], mcp: servers() } });
      await t.page.waitForSelector('.mcp-sign-in');
      assert.match(await t.text('.mcp-sign-in'), /linear needs you to sign in/);
      await sleep(550);
      await t.shot(`mcp-notice-${theme}`);
      await press(t, 'Sign in');
      assert.deepEqual(await t.posted('mcpDo'), [{ type: 'mcpDo', name: 'linear', what: 'signIn' }]);
      await t.host({ type: 'patch', patch: { mcp: servers({ linear: { signingIn: { url: 'https://linear.app/oauth' } } }) } });
      await t.page.waitForFunction(() => /Finish signing in to linear in your browser/.test(document.querySelector('.mcp-sign-in')?.textContent));
      await sleep(550);
      await t.shot(`mcp-notice-signing-in-${theme}`);
      await t.host({ type: 'patch', patch: { mcp: servers({ linear: { status: 'connected', toolCount: 12 } }) } });
      await t.page.waitForFunction(() => !document.querySelector('.mcp-sign-in'));
      // Put away for today: it stays away, and the list still has the button.
      await t.host({ type: 'patch', patch: { mcp: servers({ linear: { quiet: true } }) } });
      assert.equal(await t.page.$('.mcp-sign-in'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    }
  });
}
