// Dictation: a fake OpenHub Voice add-on drives the chat through the host messages the controller
// sends (`dictation` in the view state, `voice` events). Screenshots are prefixed `d-`.
const MODELS = [
  { id: 'nemotron-en', name: 'Nemotron · English', languages: ['en'], sizeBytes: 464_000_000, installed: false, licence: { name: 'Model licence', url: 'https://example.com/licence', notice: 'The notice line the licence asks for, as the add-on reports it.' }, legacy: true },
  { id: 'nemotron-multi', name: 'Nemotron · all languages', languages: ['*'], sizeBytes: 475_000_000, installed: false, licence: { name: 'OpenMDW License Agreement 1.1', url: 'https://example.com/licence' } },
  { id: 'xasr-zh-en', name: 'X-ASR · balanced', languages: ['en', 'zh'], sizeBytes: 134_000_000, installed: false, licence: { name: 'Apache License 2.0', url: 'https://example.com/apache' } },
  { id: 'moonshine-en', name: 'Moonshine · light', languages: ['en'], sizeBytes: 30_000_000, installed: false, licence: { name: 'MIT', url: 'https://example.com/mit' } },
];
const status = (installed = [], speed) => ({ ...(speed ? { speed } : {}), version: '0.2.0', platform: 'win32', arch: 'x64', supported: true, mic: 'ok', models: MODELS.map((m) => ({ ...m, installed: installed.includes(m.id) })) });

export default async function ({ test, open, sleep, menuRow, assert, fixtures }) {
  const now = Date.now();
  const dict = (patch) => ({ ...fixtures.base.dictation, ...patch });
  const chat = {
    ...fixtures.base,
    sessionId: 'ses_d',
    sessions: [{ id: 'ses_d', engine: 'opencode', title: 'Fix compare tests', createdAt: now - 600_000, updatedAt: now - 60_000 }, ...fixtures.base.sessions],
    messages: [
      { id: 'u1', sessionId: 'ses_d', role: 'user', createdAt: now - 120_000, parts: [{ id: 'u1p', type: 'text', text: 'Why do the compare tests fail?' }] },
      { id: 'a1', sessionId: 'ses_d', role: 'assistant', createdAt: now - 110_000, completedAt: now - 100_000, parts: [{ id: 'a1p', type: 'text', text: 'The compare view now keeps both panes in step. Two UI tests still fail on the popup close button.' }] },
    ],
  };
  const ready = dict({ addon: 'present', status: status(['nemotron-en']) });
  const typed = async (t, text, caret = text.length) => {
    await t.page.waitForSelector('textarea');
    await t.page.focus('textarea');
    await t.page.$eval(
      'textarea',
      (el, [v, c]) => {
        el.value = v;
        el.dispatchEvent(new Event('input', { bubbles: true }));
        el.setSelectionRange(c, c);
      },
      [text, caret],
    );
    await sleep(50);
  };
  /** Levels the way the add-on sends them: about 30 a second, for `ms`. */
  const levels = (t, sessionId, value, ms) =>
    t.page.evaluate(
      async ([id, v, total]) => {
        const end = performance.now() + total;
        while (performance.now() < end) {
          window.__host({ type: 'voice', event: { sessionId: id, type: 'level', value: v } });
          await new Promise((r) => setTimeout(r, 33));
        }
      },
      [sessionId, value, ms],
    );
  const ribbonOk = async (t) => {
    const ds = await t.page.$$eval('.dict-ribbon path', (els) => els.map((e) => e.getAttribute('d')));
    assert.equal(ds.length, 4);
    for (const d of ds) assert.ok(d && !/NaN|Infinity/.test(d) && d.startsWith('M0 ') && d.endsWith('Z'), `ribbon path is drawable: ${d?.slice(0, 40)}`);
    return Number(await t.page.$eval('.dict-ribbon', (el) => el.dataset.amp));
  };
  const record = (t, sessionId = 'rec_1', startedAt = Date.now() - 4200) => t.host({ type: 'patch', patch: { dictation: { ...ready, recording: { sessionId, startedAt, source: 'local', model: 'nemotron-en' } } } });
  const voice = (t, event) => t.host({ type: 'voice', event });
  const dictPosts = async (t) => (await t.posted('dictation')).map((m) => m.action);

  await test('dictation: the welcome offers the add-on once, and nothing installs by itself', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...fixtures.base, dictation: dict({ welcome: true }) } });
    await t.page.waitForSelector('.dict-offer');
    assert.equal(await t.text('.dict-offer'), 'Talk instead of typingAdd dictation');
    assert.match(await t.page.$eval('.dict-offer .small-link', (b) => b.title), /Needs the free OpenHub Voice add-on\. Nothing is installed unless you choose\./);
    assert.ok(await t.page.$('.mic-btn'), 'the mic is next to Send');
    assert.equal(await t.page.$eval('.mic-btn', (b) => b.title), 'Dictate · Ctrl+Shift+Space · hold to talk');
    await t.shot('d-01-offer-line');
    await t.page.click('.dict-offer .small-link');
    await t.page.click('.dict-offer .small-close');
    assert.deepEqual(await dictPosts(t), [{ kind: 'offer', answer: 'show' }, { kind: 'offer', answer: 'never' }]);
    assert.deepEqual(await t.posted('install'), []);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const [width, height] of [[400, 760], [300, 460]]) {
    await test(`dictation: clicking the mic without the add-on shows the card, with a close button and Esc (${width}×${height})`, async () => {
      const t = await open('dark', width, height);
      await t.host({ type: 'state', state: { ...chat, dictation: dict() } });
      await t.page.click('.mic-btn');
      assert.deepEqual(await dictPosts(t), [{ kind: 'mic' }]);
      await t.host({ type: 'patch', patch: { dictation: dict({ card: 'addon' }) } });
      await t.page.waitForSelector('.dict-card');
      assert.equal(await t.text('.dict-card .small-title'), 'Dictation needs an add-on');
      assert.match(await t.text('.dict-card .small-note'), /OpenHub Voice, free\./);
      await t.shot(`d-02-offer-card-folded-${width}`);
      await t.page.click('.dict-card .small-fold');
      assert.match(await t.text('.dict-card .small-detail'), /a separate open-source extension by the same publisher and records only while you dictate\. A speech model \(475 MB, free, on this computer\)/);
      for (const sel of ['.dict-card .small-close', '.dict-card .btn.primary', '.dict-card .small-link']) {
        const r = await t.page.$eval(sel, (el) => el.getBoundingClientRect().toJSON());
        assert.ok(r.top >= 0 && r.bottom <= height, `${sel} is in view`);
      }
      await sleep(550);
      await t.shot(`d-02-offer-card-${width}`);
      await t.clearPosted();
      await t.page.click('.dict-card .btn.primary');
      await t.page.click('.dict-card .small-link');
      await t.page.click('.dict-card .small-close');
      await t.page.focus('textarea');
      await t.page.keyboard.press('Escape');
      assert.deepEqual(await dictPosts(t), [{ kind: 'offer', answer: 'install' }, { kind: 'offer', answer: 'marketplace' }, { kind: 'offer', answer: 'close' }, { kind: 'offer', answer: 'close' }]);
      assert.deepEqual(await t.posted('abort'), [], 'Esc closed the card, it did not stop anything');
      // Installing, then the model card says it is in.
      await t.host({ type: 'patch', patch: { dictation: dict({ card: 'addon', addon: 'installing' }) } });
      assert.equal(await t.text('.dict-card .small-title'), 'Installing OpenHub Voice…');
      await t.shot(`d-02b-installing-${width}`);
      await t.host({ type: 'patch', patch: { dictation: dict({ card: 'model', addon: 'present', status: status() }) } });
      assert.match(await t.text('.dict-card'), /OpenHub Voice is installed\./);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('dictation: the speech model card names the size and the licence, and Download shows progress in the box', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, dictation: dict({ addon: 'present', status: status(), card: 'model' }) } });
    await t.page.waitForSelector('.dict-card');
    assert.equal(await t.text('.dict-card .small-title'), 'Dictation needs a speech model');
    assert.match(await t.text('.dict-card .small-note'), /475 MB, runs on this computer\./);
    assert.deepEqual(await t.page.$$eval('.dict-card :is(.btn, .small-link)', (els) => els.map((e) => e.textContent)), ['Download', 'Use my own key', 'Licence']);
    await t.page.click('.dict-card .small-fold');
    assert.match(await t.text('.dict-card .small-detail'), /A one-time download\. Your voice is never sent anywhere, and no key or account is needed\. Nemotron · all languages · OpenMDW License Agreement 1\.1/);
    await sleep(550);
    await t.shot('d-03-model-card');
    await t.clearPosted();
    await t.page.$$eval('.dict-card .small-link', (els) => els.find((b) => b.textContent === 'Licence').click());
    assert.deepEqual(await t.posted('openExternal'), [{ type: 'openExternal', url: 'https://example.com/licence' }]);
    await t.page.click('.dict-card .btn.primary');
    assert.deepEqual(await dictPosts(t), [{ kind: 'model', answer: 'download' }]);
    await t.host({ type: 'patch', patch: { dictation: dict({ addon: 'present', status: status(), download: { id: 'nemotron-multi', received: 294_500_000, total: 475_000_000 } }) } });
    assert.equal(await t.page.$('.dict-card'), null);
    assert.match(await t.text('.dict-download'), /Getting the speech model\s*62% of 475 MB\s*Cancel/);
    // The aurora ribbon: alive up to 62%, a spark at its front, a thread ahead (v0.31.1).
    assert.equal(await t.page.$eval('.dict-dl-wave', (el) => el.style.width), '62%');
    assert.equal(await t.page.$eval('.dict-dl-spark', (el) => el.style.left), '62%');
    assert.equal(await t.page.$eval('.dict-dl-front', (el) => getComputedStyle(el).animationName), 'dict-dl-slide');
    assert.match(await t.page.$eval('.dict-dl-line', (el) => getComputedStyle(el).stroke), /url\(.*dict-dl-grad/);
    // Typing still works while it downloads.
    await t.page.focus('textarea');
    await t.page.keyboard.type('still typing');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'still typing');
    await sleep(550);
    await t.shot('d-04-downloading');
    await t.clearPosted();
    await t.page.click('.dict-download .link-btn');
    assert.deepEqual(await dictPosts(t), [{ kind: 'cancelDownload' }]);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('dictation: recording is one pill with the aurora ribbon and the glowing edge; words go in at the cursor', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, dictation: ready } });
    await typed(t, 'Please  in auth.ts', 7);
    await record(t);
    await t.page.waitForSelector('.dict-pill');
    assert.equal(await t.page.$('.mic-btn'), null, 'the mic became the pill');
    assert.ok(await t.page.$('.input-box.dictating .dict-edge'), 'the edge glows');
    assert.equal(await t.page.$eval('.dict-edge', (el) => getComputedStyle(el, '::before').animationDuration), '5s');
    assert.match(await t.text('.dict-time'), /^0:0[45]$/);
    assert.equal(await t.page.$eval('textarea', (el) => el.readOnly), true);
    await levels(t, 'rec_1', 0.05, 900);
    const quiet = await ribbonOk(t);
    assert.ok(quiet < 0.2, `a pause is a calm thread (${quiet})`);
    await t.shot('d-05-recording-quiet');
    await voice(t, { sessionId: 'rec_1', type: 'final', text: 'refactor' });
    await voice(t, { sessionId: 'rec_1', type: 'partial', text: 'the token check' });
    await levels(t, 'rec_1', 0.95, 1200);
    const loud = await ribbonOk(t);
    assert.ok(loud > 0.6, `the ribbon swells with the voice (${loud})`);
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'Please refactor the token check in auth.ts');
    assert.equal(await t.page.$eval('textarea', (el) => el.selectionStart), 'Please refactor'.length, 'the cursor sits after the final words');
    assert.equal(await t.text('.dict-mirror .dict-interim'), ' the token check');
    const [grey, normal] = await t.page.evaluate(() => [getComputedStyle(document.querySelector('.dict-interim')).color, getComputedStyle(document.querySelector('.dict-mirror')).color]);
    assert.notEqual(grey, normal, 'words that may still change are grey');
    await sleep(550);
    await t.shot('d-06-recording-loud');
    await voice(t, { sessionId: 'rec_1', type: 'final', text: 'refactor the token check' });
    assert.equal(await t.page.$('.dict-interim'), null);
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'Please refactor the token check in auth.ts');
    // Agent Smith listens while recording.
    await t.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.mood === 'listening', { timeout: 15000 });
    // Clicking the pill stops and keeps the text.
    await t.clearPosted();
    await t.page.click('.dict-pill');
    assert.deepEqual(await dictPosts(t), [{ kind: 'stop', cancel: false }]);
    await voice(t, { sessionId: 'rec_1', type: 'partial', text: 'please' });
    await voice(t, { sessionId: 'rec_1', type: 'stopped', reason: 'user' });
    await t.host({ type: 'patch', patch: { dictation: ready } });
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'Please refactor the token check please in auth.ts');
    assert.equal(await t.page.$eval('textarea', (el) => el.readOnly), false);
    assert.ok(await t.page.$('.mic-btn'));
    assert.equal(await t.page.$('.dict-edge'), null, 'nothing animates once it stopped');
    assert.deepEqual(await t.posted('send'), [], '“Keep the text in the box” sends nothing');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('dictation: an empty box says “Listening… speak now”; Esc puts the box back as it was', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, activity: 'busy', dictation: ready } });
    await record(t, 'rec_e');
    await t.page.waitForSelector('.dict-pill');
    assert.equal(await t.page.$eval('textarea', (el) => el.placeholder), 'Listening… speak now');
    await voice(t, { sessionId: 'rec_e', type: 'final', text: 'something I did not mean' });
    await t.clearPosted();
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), '');
    assert.deepEqual(await dictPosts(t), [{ kind: 'stop', cancel: true }]);
    assert.deepEqual(await t.posted('abort'), [], 'Esc cancelled the dictation, not the reply');
    // With a draft: the draft comes back exactly.
    await t.host({ type: 'patch', patch: { dictation: ready, activity: 'idle' } });
    await typed(t, 'my draft', 2);
    await record(t, 'rec_f');
    await voice(t, { sessionId: 'rec_f', type: 'partial', text: 'oops' });
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'my draft');
    await voice(t, { sessionId: 'rec_f', type: 'stopped', reason: 'cancel' });
    await t.host({ type: 'patch', patch: { dictation: ready } });
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'my draft');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('dictation: “Send it” sends three words or more through the normal Send path', async () => {
    const t = await open();
    const send = { ...ready, settings: { ...ready.settings, whenStopped: 'send' } };
    await t.host({ type: 'state', state: { ...chat, dictation: send } });
    await t.host({ type: 'patch', patch: { dictation: { ...send, recording: { sessionId: 'rec_s', startedAt: Date.now(), source: 'local' } } } });
    await voice(t, { sessionId: 'rec_s', type: 'final', text: 'yes' });
    await voice(t, { sessionId: 'rec_s', type: 'stopped', reason: 'user' });
    await t.host({ type: 'patch', patch: { dictation: send } });
    await sleep(100);
    assert.deepEqual(await t.posted('send'), [], 'one word stays in the box');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), 'yes');
    await t.host({ type: 'patch', patch: { dictation: { ...send, recording: { sessionId: 'rec_t', startedAt: Date.now(), source: 'local' } } } });
    await voice(t, { sessionId: 'rec_t', type: 'final', text: 'run the UI tests' });
    await voice(t, { sessionId: 'rec_t', type: 'stopped', reason: 'user' });
    await t.host({ type: 'patch', patch: { dictation: send } });
    const sent = await t.posted('send');
    assert.equal(sent.length, 1);
    assert.equal(sent[0].text, 'yes run the UI tests');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), '');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('dictation: stopped by itself and errors are one line in the box, with the fix', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, dictation: { ...ready, line: { level: 'warn', text: 'Dictation stopped after 1 minute with no words. Your text is kept.', hint: 'Click the mic to go on.' } } } });
    await typed(t, 'Refactor the auth middleware to use the new token validation helper,');
    await t.page.waitForSelector('.dict-line.warn');
    assert.match(await t.text('.dict-line'), /Dictation stopped after 1 minute with no words\. Your text is kept\. Click the mic to go on\./);
    await sleep(550);
    await t.shot('d-07-stopped-line');
    await t.host({ type: 'patch', patch: { dictation: { ...ready, line: { level: 'error', text: 'VS Code is not allowed to use the microphone.', fix: { kind: 'micSettings', label: 'Open the system’s microphone settings' } } } } });
    await t.page.waitForSelector('.dict-line.error');
    assert.ok(await t.page.$('.mic-btn.bad'), 'the mic turns red');
    await t.shot('d-08-mic-denied');
    await t.clearPosted();
    await t.page.click('.dict-fix');
    await t.page.click('.dict-line-x');
    assert.deepEqual(await dictPosts(t), [{ kind: 'fix' }, { kind: 'dismissLine' }]);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const [theme, width] of [['dark', 400], ['light', 400], ['dark', 300]]) {
    await test(`dictation: ready when you are, the model loads while you point and while you talk (${theme}, ${width})`, async () => {
      const t = await open(theme, width, 460);
      await t.host({ type: 'state', state: { ...chat, dictation: ready } });
      const at = await t.page.$eval('.mic-btn', (el) => {
        const r = el.getBoundingClientRect();
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
      });
      // Passing over it does nothing; resting on it loads the model, once, and records nothing.
      await t.clearPosted();
      await t.page.mouse.move(at.x, at.y);
      await sleep(60);
      await t.page.mouse.move(5, 5);
      await sleep(400);
      assert.deepEqual(await dictPosts(t), []);
      await t.page.mouse.move(at.x, at.y);
      await sleep(450);
      assert.deepEqual(await dictPosts(t), [{ kind: 'warm' }]);
      await t.host({ type: 'patch', patch: { dictation: { ...ready, warming: true } } });
      assert.equal(await t.text('.mic-tip'), 'Getting ready');
      const tip = await t.page.$eval('.mic-tip', (el) => el.getBoundingClientRect().toJSON());
      assert.ok(tip.left >= 0 && tip.right <= width, 'the words are in view');
      const after = await t.page.$eval('.mic-btn', (el) => el.getBoundingClientRect().x + el.getBoundingClientRect().width / 2);
      assert.equal(after, at.x, 'the mic did not move under the pointer');
      await t.shot(`d-12-getting-ready-${theme}-${width}`);
      // Clicked: it records at once, in an empty box and beside a draft.
      const rec = { sessionId: 'rec_l', startedAt: Date.now(), source: 'local', model: 'nemotron-multi', loading: true };
      await t.host({ type: 'patch', patch: { dictation: { ...ready, recording: rec } } });
      assert.equal(await t.page.$eval('textarea', (el) => el.placeholder), 'Getting ready, already recording');
      await t.shot(`d-13-already-recording-${theme}-${width}`);
      await t.host({ type: 'patch', patch: { dictation: { ...ready, recording: { ...rec, loading: undefined } } } });
      assert.equal(await t.page.$eval('textarea', (el) => el.placeholder), 'Listening… speak now');
      assert.equal(await t.page.$('.dict-sr'), null);
      await t.host({ type: 'patch', patch: { dictation: ready } });
      await typed(t, 'my draft');
      await t.host({ type: 'patch', patch: { dictation: { ...ready, recording: { ...rec, sessionId: 'rec_m' } } } });
      assert.equal(await t.text('.dict-loading'), 'Getting ready, already recording');
      await t.shot(`d-14-already-recording-draft-${theme}-${width}`);
      await t.host({ type: 'patch', patch: { dictation: { ...ready, recording: { ...rec, sessionId: 'rec_m', finishing: true } } } });
      assert.equal(await t.text('.dict-loading'), 'Turning what you said into text');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('dictation: the shortcut, a tap and a hold, and from VS Code’s keybinding once', async () => {
    const t = await open();
    await t.host({ type: 'state', state: { ...chat, dictation: ready } });
    await t.page.focus('textarea');
    const chord = async (holdMs, recordingOnDown) => {
      // The page's clock stands still from the key going down until it comes up `holdMs` later: a busy machine must not make a tap a hold.
      await t.page.evaluate(() => {
        window.__now ??= Date.now;
        const at = window.__now();
        Date.now = () => at;
      });
      await t.page.keyboard.down('Control');
      await t.page.keyboard.down('Shift');
      await t.page.keyboard.down('Space');
      if (recordingOnDown) await record(t, 'rec_k');
      await sleep(holdMs);
      await t.page.evaluate((ms) => {
        const at = Date.now() + ms;
        Date.now = () => at;
      }, holdMs);
      await t.page.keyboard.up('Space');
      await t.page.keyboard.up('Shift');
      await t.page.keyboard.up('Control');
    };
    await chord(60, true);
    assert.deepEqual(await dictPosts(t), [{ kind: 'mic' }], 'a tap starts and keeps recording');
    await t.clearPosted();
    await chord(60, false);
    assert.deepEqual(await dictPosts(t), [{ kind: 'stop', cancel: false }], 'the next tap stops');
    await t.host({ type: 'patch', patch: { dictation: ready } });
    await t.clearPosted();
    await chord(500, true);
    assert.deepEqual(await dictPosts(t), [{ kind: 'mic' }, { kind: 'stop', cancel: false }], 'holding is push-to-talk');
    assert.equal(await t.page.$eval('textarea', (el) => el.value), '', 'the space did not go into the box');
    // VS Code's keybinding for the same key press is not counted twice; on its own it toggles.
    await t.host({ type: 'patch', patch: { dictation: ready } });
    await t.clearPosted();
    await chord(40, false);
    await t.host({ type: 'dictateKey' });
    assert.deepEqual(await dictPosts(t), [{ kind: 'mic' }], 'the key and its keybinding count once');
    await t.page.evaluate(() => (Date.now = window.__now));
    await sleep(450);
    await t.clearPosted();
    await t.host({ type: 'dictateKey' });
    assert.deepEqual(await dictPosts(t), [{ kind: 'mic' }], 'the keybinding alone toggles');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const source of ['local', 'byok']) {
    await test(`dictation: the settings sheet from the "/" menu (${source === 'local' ? 'on this computer' : 'your own key'})`, async () => {
      const t = await open('dark', 400, 900);
      const measured = [{ model: 'nemotron-multi', workPerSecond: 0.43, threads: 2, level: 'balanced', at: '2026-12-19T17:00:00Z' }, { model: 'nemotron-multi', workPerSecond: 0.62, threads: 1, level: 'eco', movedTo: 'xasr-zh-en', at: '2026-12-19T16:00:00Z' }];
      const d = { ...ready, status: status(['nemotron-en', 'nemotron-multi', 'moonshine-en'], measured), settings: { ...ready.settings, source }, key: source === 'byok' ? { saved: true, shared: true } : ready.key, download: source === 'local' ? undefined : undefined, test: source === 'byok' ? { running: false, ok: true, mic: 'ok', peak: 0.62 } : undefined };
      await t.host({ type: 'state', state: { ...chat, dictation: d } });
      await menuRow(t, 'dictation');
      await t.page.waitForSelector('.dict-sheet');
      await sleep(400);
      assert.deepEqual(await dictPosts(t), [{ kind: 'refresh' }]);
      assert.match(await t.text('.dict-addon-row'), /OpenHub Voice\s*Installed · 0\.2\.0/);
      if (source === 'local') {
        assert.deepEqual(await t.page.$$eval('.dict-model', (els) => els.map((e) => e.querySelector('.dict-choice-name').textContent + ' | ' + e.querySelector('.dict-model-state').textContent)), ['Nemotron · all languages | Ready · 475 MBRemove', 'X-ASR · balanced | Download 134 MB', 'Moonshine · light | Ready · 30 MBRemove']);
        assert.equal(await t.page.$eval('[data-model="nemotron-multi"] .dict-model-pick', (el) => el.getAttribute('aria-checked')), 'true');
        assert.match(await t.text('.dict-legacy'), /^Nemotron · English, the older model, is still on this computer and is no longer used\. Remove it \(464 MB\)$/);
        assert.deepEqual(await t.page.$$eval('[data-level]', (els) => els.map((e) => `${e.dataset.level}:${e.getAttribute('aria-checked')}`)), ['eco:false', 'balanced:true', 'performance:false']);
        assert.equal(await t.text('.dict-speed'), 'On this computer: Nemotron · all languages keeps up (0.43 s of work for each second of speech). Measure again');
        assert.doesNotMatch(await t.text('.dict-sheet'), /Switch to the light model by itself/);
        await sleep(550);
        await t.page.$eval('[aria-label="Model"]', (el) => el.scrollIntoView({ block: 'start' }));
        await sleep(100);
    await t.shot('d-09-settings-local');
        await t.page.$eval('[aria-label="Processor use"]', (el) => el.scrollIntoView({ block: 'start' }));
        await sleep(100);
    await t.shot('d-09b-settings-processor-use');
        await t.clearPosted();
        await t.page.click('[data-model="xasr-zh-en"] .dict-dl');
        await t.page.click('.dict-legacy .link-btn');
        await t.page.click('[data-model="moonshine-en"] .dict-model-pick');
        await t.page.click('[data-level="eco"]');
        await t.page.click('.dict-speed .link-btn');
        await t.page.click('.dict-group:first-of-type .dict-choice:nth-of-type(2)');
        assert.deepEqual(await dictPosts(t), [{ kind: 'download', id: 'xasr-zh-en' }, { kind: 'removeModel', id: 'nemotron-en' }, { kind: 'set', settings: { model: 'moonshine-en' } }, { kind: 'set', settings: { level: 'eco' } }, { kind: 'measureAgain' }, { kind: 'set', settings: { source: 'byok' } }]);
        // Eco on this computer: the measurement that moved it.
        await t.host({ type: 'patch', patch: { dictation: { ...d, settings: { ...d.settings, level: 'eco' } } } });
        await sleep(100);
        assert.equal(await t.text('.dict-speed'), 'On this computer: X-ASR · balanced, because Nemotron needed 0.62 s of work for each second of speech. Measure again');
        // Only the older model on this computer: it is in use.
        await t.host({ type: 'patch', patch: { dictation: { ...d, status: status(['nemotron-en']) } } });
        await sleep(100);
        assert.match(await t.text('.dict-legacy'), /is in use until you download Nemotron · all languages\./);
        // An add-on before 0.2.0 does not know X-ASR.
        await t.host({ type: 'patch', patch: { dictation: { ...d, status: { ...status(['nemotron-multi']), version: '0.1.1', models: MODELS.filter((m) => m.id !== 'xasr-zh-en').map((m) => ({ ...m, installed: m.id === 'nemotron-multi' })) } } } });
        await sleep(100);
        assert.equal(await t.text('[data-model="xasr-zh-en"] .dict-model-state'), 'Needs OpenHub Voice 0.2.0');
      } else {
        assert.match(await t.text('.dict-sheet'), /Your voice is sent to this service and billed to your key\. Text arrives after each pause, not word by word\./);
        assert.match(await t.text('.dict-key'), /Uses the OpenAI key saved in OpenHub/);
        assert.equal(await t.page.$eval('.dict-field input', (el) => el.placeholder), 'gpt-4o-mini-transcribe');
        assert.match(await t.text('.dict-test'), /Heard you/);
        await sleep(550);
    await t.shot('d-10-settings-byok');
        await t.clearPosted();
        await t.page.click('.dict-test .btn');
        await t.page.select('.dict-field select', 'groq');
        assert.deepEqual(await dictPosts(t), [{ kind: 'test' }, { kind: 'set', settings: { byok: { provider: 'groq' } } }]);
      }
      await t.page.click('.sheet-head .icon-btn[aria-label="Close"]');
      assert.equal(await t.page.$('.dict-sheet'), null);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('dictation: a narrow panel, the light theme and reduce motion', async () => {
    const narrow = await open('dark', 300, 620);
    await narrow.host({ type: 'state', state: { ...chat, dictation: ready } });
    await typed(narrow, 'Refactor the auth ');
    await record(narrow, 'rec_n');
    await voice(narrow, { sessionId: 'rec_n', type: 'partial', text: 'middleware to use' });
    await levels(narrow, 'rec_n', 0.7, 700);
    await ribbonOk(narrow);
    const pill = await narrow.page.$eval('.dict-pill', (el) => el.getBoundingClientRect().toJSON());
    assert.ok(pill.right <= 300 && pill.left >= 0, 'the pill fits a narrow panel');
    await narrow.shot('d-11-narrow-recording');
    assert.deepEqual(narrow.consoleErrors, []);
    await narrow.page.close();

    const light = await open('light');
    await light.host({ type: 'state', state: { ...chat, dictation: ready } });
    await typed(light, 'Refactor the auth ');
    await record(light, 'rec_l');
    await voice(light, { sessionId: 'rec_l', type: 'partial', text: 'middleware to use' });
    await levels(light, 'rec_l', 0.7, 700);
    // The time stays readable on the light pill.
    const [ink, bg] = await light.page.evaluate(() => [getComputedStyle(document.querySelector('.dict-time')).color, getComputedStyle(document.querySelector('.dict-pill')).backgroundColor]);
    const lum = (c) => {
      // `color-mix()` computes to `color(srgb r g b)` with 0..1 channels; `rgb()` has 0..255.
      const unit = c.startsWith('color(') ? 1 : 255;
      const [r, g, b] = c.match(/[\d.]+/g).map(Number).map((v) => v / unit).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const contrast = (Math.max(lum(ink), lum(bg)) + 0.05) / (Math.min(lum(ink), lum(bg)) + 0.05);
    assert.ok(contrast >= 4.5, `time on the pill has contrast ${contrast.toFixed(1)}:1`);
    await light.shot('d-12-light-recording');
    await light.host({ type: 'patch', patch: { dictation: { ...ready, card: 'model', status: status() } } });
    await light.shot('d-12b-light-model-card');
    assert.deepEqual(light.consoleErrors, []);
    await light.page.close();

    const still = await open();
    await still.page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await still.host({ type: 'state', state: { ...chat, dictation: ready } });
    await record(still, 'rec_r');
    await still.page.waitForSelector('.dict-pill');
    const before = await still.page.$eval('.dict-ribbon path:last-child', (el) => el.getAttribute('d'));
    await levels(still, 'rec_r', 0.95, 600);
    assert.equal(await still.page.$eval('.dict-ribbon path:last-child', (el) => el.getAttribute('d')), before, 'the ribbon holds still');
    assert.equal(await ribbonOk(still), 0.45);
    assert.equal(await still.page.$eval('.dict-edge', (el) => getComputedStyle(el, '::before').animationName), 'none');
    assert.equal(await still.page.$eval('.dict-dot', (el) => getComputedStyle(el).animationName), 'none');
    await still.shot('d-13-reduced-motion');
    assert.deepEqual(still.consoleErrors, []);
    await still.page.close();
  });
}
