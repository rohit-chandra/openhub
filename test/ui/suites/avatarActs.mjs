// Agent Smith's moves with things of their own, his helpers and the ways he turns up: every one is
// played frame by frame on the real avatar, and the moments that call for them in the real chat.
export default async function ({ test, open, sleep, assert, fixtures, browser, origin }) {
  const RUNNING = [0, 1, 2].map((i) => ({ id: `a${i}`, look: i * 2, state: 'running' }));
  const stage = async (query = '') => {
    const page = await browser.newPage();
    await page.setViewport({ width: 640, height: 150, deviceScaleFactor: 1 });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => m.type() === 'error' && !m.text().startsWith('THREE.WebGLRenderer') && errors.push(m.text()));
    await page.goto(`${origin}/test/ui/acts.html${query}`);
    await page.waitForFunction(() => window.OkiAvatar?.acts);
    return { page, errors };
  };

  await test('acts: each one plays smoothly to its end, gives back what it made, and the canvas is his own size again', async () => {
    const { page, errors } = await stage('?size=32');
    const acts = await page.evaluate(() => window.OkiAvatar.acts.map((a) => ({ id: a.id, secs: a.secs, mood: a.mood, work: a.work, crew: a.crew })));
    assert.equal(acts.length, 59);
    for (const a of acts) {
      const r = await page.evaluate(
        async (act, crew) => {
          window.__fresh({ mood: act.mood, work: act.work, crew: act.crew === 'with' ? crew : undefined });
          await window.__settle();
          for (let i = 0; i < 35; i++) window.__advance(1000 / 30);
          await window.__settle();
          const h = window.__h, before = h.stats().geometries, playing = () => window.__c.dataset.move === act.id;
          h.play(act.id, { who: 'a2', looks: [0, 2, 4] });
          window.__advance(1000 / 60);
          const began = playing();
          let calls = 0, triangles = 0, last, speeds = {}, jolts = 0;
          for (let i = 0; i < act.secs * 30 + 20; i++) {
            window.__advance(1000 / 30);
            const s = h.stats(), now = h.probe();
            calls = Math.max(calls, s.calls);
            triangles = Math.max(triangles, s.triangles);
            // How much the speed of a shape changes from one frame to the next, in body widths per frame.
            if (last)
              for (const id in now) {
                if (!last[id]) continue;
                const v = [0, 1, 2].map((k) => now[id][k] - last[id][k]), w = speeds[id];
                if (w && Math.hypot(v[0] - w[0], v[1] - w[1], v[2] - w[2]) > 0.6) jolts++;
                speeds[id] = v;
              }
            last = now;
          }
          h.setCrew([]);
          for (let i = 0; i < 45; i++) window.__advance(1000 / 30);
          return { began, ended: !window.__c.dataset.move, reach: window.__c.dataset.reach, calls, triangles, jolts, left: h.stats().geometries - before };
        },
        a,
        RUNNING,
      );
      assert.ok(r.began && r.ended && r.reach === '1', `${a.id}: ${JSON.stringify(r)}`);
      assert.equal(r.jolts, 0, `${a.id} jumps: ${JSON.stringify(r)}`);
      // One shape stays: the one all particles share.
      assert.ok(r.left <= 1, `${a.id} left shapes behind: ${JSON.stringify(r)}`);
      assert.ok(r.calls <= 80 && r.triangles <= 25_000, `${a.id} is heavy: ${JSON.stringify(r)}`);
    }
    assert.deepEqual(errors, []);
    await page.close();
  });

  await test('acts: they play in the 2D fallback too, with and without the winter outfit', async () => {
    for (const query of ['?renderer=2d&size=32', '?light&size=32']) {
      const { page, errors } = await stage(query);
      const bad = await page.evaluate(async (crew) => {
        const out = [];
        for (const act of window.OkiAvatar.acts) {
          window.__fresh({ winter: true, crew });
          await window.__settle();
          window.__h.play(act.id);
          for (let i = 0; i < act.secs * 5 + 8; i++) window.__advance(200);
          if (window.__c.dataset.move) out.push(act.id);
        }
        return out;
      }, RUNNING);
      assert.deepEqual([bad, errors], [[], []], query);
      await page.close();
    }
  });

  await test('helpers: one for each agent at work, on the side with room, and none too many', async () => {
    const { page, errors } = await stage();
    const reach = async (o, crew, ms = 1200) =>
      page.evaluate(
        async (opts, agents, t) => {
          if (opts) window.__fresh(opts);
          await window.__settle();
          window.__h.setCrew(agents);
          for (let i = 0; i < t / 16; i++) window.__advance(16);
          await window.__settle();
          return { crew: window.__c.dataset.crew, reach: Number(window.__c.dataset.reach), left: parseFloat(window.__c.style.left) };
        },
        o,
        crew,
        ms,
      );
    const wide = await reach({}, RUNNING);
    assert.equal(wide.crew, '3');
    assert.ok(wide.reach > 2 && wide.left < 200, JSON.stringify(wide));
    // At the left end of the box they stand on his right, and only as many as fit.
    const right = await reach({ room: [0.5, 1.2] }, RUNNING);
    assert.ok(right.left > 230 && right.reach < 2 && right.reach > 1.6, JSON.stringify(right));
    // No room at all: he works alone.
    assert.ok((await reach({ room: [0.5, 0.5] }, RUNNING)).reach <= 1.6);
    // Done, failed, stopped: each leaves in its own way, and the canvas shrinks back.
    await reach({}, RUNNING);
    const gone = await reach(undefined, RUNNING.map((a, i) => ({ ...a, state: ['done', 'failed', 'stopped'][i] })), 4500);
    assert.deepEqual([gone.crew, gone.reach], ['0', 1]);
    // The same list again brings nobody back.
    assert.equal((await reach(undefined, RUNNING.map((a) => ({ ...a, state: 'done' })), 500)).reach, 1);
    assert.deepEqual(errors, []);
    await page.close();
  });

  const sid = 'ses_acts';
  const ask = { id: 'u-acts', sessionId: sid, role: 'user', createdAt: Date.now() - 2000, parts: [{ id: 'up', type: 'text', text: 'go' }] };
  const reply = (parts, extra = {}) => ({ id: 'a-acts', sessionId: sid, role: 'assistant', createdAt: Date.now() - 1000, parts, ...extra });
  const agent = (n, status) => ({ id: `ag${n}`, type: 'tool', tool: 'Task', callId: `c${n}`, status: status === 'running' ? 'running' : 'completed', input: { description: `Job ${n}` }, sub: { status, type: 'general-purpose', description: `Job ${n}`, sessionId: `thread-${n}`, prompt: 'x' } });
  const say = { id: 'm', type: 'tool', tool: 'SendMessage', callId: 'm', status: 'completed', input: { to: 'thread-3' } };
  const chat = async (query, patch) => {
    const t = await open('dark', 400, 760, query);
    await t.page.evaluate(() => (Math.random = () => 0.5));
    await t.host({ type: 'state', state: { ...fixtures.base, sessionId: sid, activity: 'busy', messages: [ask, reply([])], ...patch } });
    await t.page.waitForFunction(() => Number(document.querySelector('canvas.oki')?.dataset.frames) > 3, { timeout: 20_000 });
    return t;
  };
  const moves = (t, name, timeout = 8000) => t.page.waitForFunction((n) => document.querySelector('canvas.oki')?.dataset.move === n, { timeout }, name);

  await test('helpers in the chat: three agents stand beside him on the message box, and a message to one flies as a paper plane', async () => {
    const t = await chat();
    const three = [1, 2, 3].map((n) => agent(n, 'running'));
    await t.host({ type: 'patch', patch: { messages: [ask, reply(three)] } });
    await t.page.waitForFunction(() => document.querySelector('canvas.oki').dataset.crew === '3' && Number(document.querySelector('.roamer').dataset.reach) > 2);
    await sleep(1200);
    // He stays where he is while the canvas grows to his left, and nothing leaves the chat.
    const at = await t.page.evaluate(() => {
      const c = document.querySelector('canvas.oki').getBoundingClientRect(), r = document.querySelector('.roamer').getBoundingClientRect(), hit = document.querySelector('.roamer-hit').getBoundingClientRect();
      return { left: c.left, right: c.right, r: r.left, w: r.width, hit: hit.width, view: window.innerWidth, scroll: document.documentElement.scrollWidth };
    });
    assert.ok(at.left >= 0 && at.left < at.r - 50 && at.right <= at.view && at.w === 60 && at.hit <= 60 && at.scroll <= at.view, JSON.stringify(at));
    await t.shot('18f-helpers');
    await t.host({ type: 'patch', patch: { messages: [ask, reply([...three, say])] } });
    await moves(t, 'plane');
    await sleep(2300);
    await t.shot('18g-paper-plane');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('helpers in a narrow chat: they never stand on the line that says what is running', async () => {
    const t = await open('dark', 300, 700);
    await t.host({ type: 'state', state: { ...fixtures.base, sessionId: sid, activity: 'busy', messages: [ask, reply([1, 2, 3, 4].map((n) => agent(n, 'running')))] } });
    await t.page.waitForFunction(() => Number(document.querySelector('.roamer')?.dataset.reach) > 1, { timeout: 20_000 });
    await sleep(1500);
    await t.shot('18h-helpers-narrow');
    const at = await t.page.evaluate(() => {
      const c = document.querySelector('canvas.oki').getBoundingClientRect(), last = document.querySelector('.status-line').lastElementChild.getBoundingClientRect();
      return { canvas: c.left, text: last.right, crew: document.querySelector('canvas.oki').dataset.crew };
    });
    assert.ok(at.canvas >= at.text - 4, JSON.stringify(at));
    await t.page.close();
  });

  await test('acts in the chat: tests that pass again, a release, a sign for an approval; none with moves off', async () => {
    const run = (id, output, status = 'completed') => ({ id, type: 'tool', tool: 'bash', callId: id, status, input: { command: 'npx vitest run' }, output });
    for (const [name, before, after] of [
      ['bug', { messages: [ask, reply([run('t1', ' Tests  2 failed | 1 passed (3)'), run('t2', '', 'running')])] }, { messages: [ask, reply([run('t1', ' Tests  2 failed | 1 passed (3)'), run('t2', ' Tests  3 passed (3)')])] }],
      ['rocket', {}, { messages: [ask, reply([{ ...run('r', ''), input: { command: 'gh pr merge 7 --squash' } }])] }],
      ['sign', {}, { permissions: [{ id: 'p', sessionId: sid, tool: 'bash', title: 'npm run build', kind: 'command' }] }],
    ]) {
      const t = await chat('', before);
      await t.host({ type: 'patch', patch: after });
      await moves(t, name);
      assert.deepEqual(t.consoleErrors, [], name);
      await t.page.close();
    }
    const t = await chat('', { avatar: { enabled: true, style: 'buddy', moves: 'off' } });
    await t.host({ type: 'patch', patch: { messages: [ask, reply([agent(1, 'running'), { ...run('r', ''), input: { command: 'npm publish' } }])] } });
    await sleep(900);
    assert.deepEqual(await t.page.$eval('canvas.oki', (c) => [c.dataset.move ?? '', c.dataset.crew ?? '0']), ['', '0']);
    await t.page.close();
  });

  await test('acts in the chat: a long command brings out the small screen', async () => {
    const t = await chat('', { messages: [ask, reply([{ id: 'l', type: 'tool', tool: 'bash', callId: 'l', status: 'running', input: { command: 'sleep 60' }, startedAt: Date.now() }])] });
    await moves(t, 'scrTerminal', 15_000);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('acts in the chat: he turns up in one of his ways, and passes the time in a quiet chat until someone writes', async () => {
    const t = await chat('&arrive=climb&idle=300', { activity: 'idle', messages: [ask, reply([{ id: 'x', type: 'text', text: 'Done.' }])], windowFocused: true });
    await moves(t, 'climb');
    assert.equal(await t.page.evaluate(() => window.__saved()?.arrival), 'climb');
    const idles = ['butterfly', 'book', 'music', 'sprout', 'ball', 'gum', 'sit', 'leaf', 'peek', 'sweep', 'yawn', 'stretch', 'sneeze', 'balance', 'scratch', 'turnRound'];
    await t.page.waitForFunction((l) => l.includes(document.querySelector('canvas.oki')?.dataset.move), { timeout: 45_000 }, idles);
    await t.page.type('.input-box textarea', 'hello');
    await t.page.waitForFunction(() => !document.querySelector('canvas.oki')?.dataset.move, { timeout: 3000 });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('acts: nothing plays with reduced motion', async () => {
    const page = await browser.newPage();
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: 'reduce' }]);
    await page.goto(`${origin}/test/ui/acts.html`);
    const seen = await page.evaluate((crew) => {
      window.__fresh({ crew });
      window.__h.play('climb');
      window.__advance(120);
      return [window.__c.dataset.move ?? '', window.__c.dataset.crew ?? '0', window.__c.dataset.reach];
    }, RUNNING);
    assert.deepEqual(seen, ['', '0', '1']);
    await page.close();
  });
}
