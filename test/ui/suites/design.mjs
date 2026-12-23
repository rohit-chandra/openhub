// The design canvas: drawing that is steady while the text arrives in bursts, the sealed frame,
// pointing at a part, building, zoom, and the card in the chat. Screenshots: d-*.
const FENCE = '```';

/** A believable screen, long enough to measure: about 7 KB with inline styles. */
export const screen = (bg, ink, accent, title, rows = 9) =>
  `<div style="min-height:760px;box-sizing:border-box;padding:28px 22px;background:${bg};color:${ink};font-family:Georgia,serif;display:flex;flex-direction:column;gap:16px">
  <header style="display:flex;align-items:center;justify-content:space-between"><strong style="font-size:15px">Larch Hut</strong><svg width="28" height="28" viewBox="0 0 28 28" aria-hidden="true"><path d="M14 3 24 23H4Z" fill="${accent}"></path></svg></header>
  <h1 style="margin:0;font-size:30px;line-height:1.15">${title}</h1>
  <p style="margin:0;font-size:15px;line-height:1.5">Two beds in the lower room. Bring a sheet, boots stay at the door &amp; dinner is at seven.</p>
  <section style="display:grid;grid-template-columns:1fr 1fr;gap:12px">${['Arrive|Fri, Jan 15', 'Leave|Sun, Jan 17', 'Beds|2', 'Paid|$84']
    .map((x) => `\n    <div style="padding:12px;border-radius:10px;background:rgba(255,255,255,.55)"><div style="font-size:13px;opacity:.75">${x.split('|')[0]}</div><div style="font-size:17px">${x.split('|')[1]}</div></div>`)
    .join('')}
  </section>
  <ol style="margin:0;padding:0;list-style:none;display:flex;flex-direction:column;gap:8px">${Array.from({ length: rows }, (_, i) => `\n    <li style="display:flex;justify-content:space-between;padding-bottom:8px;border-bottom:1px solid rgba(0,0,0,.15);font-size:14px"><span>${['Bridge car park', 'Forest road', 'Stone steps', 'Second bridge', 'Larch wood', 'Open slope', 'Water tap', 'Last rise', 'The hut'][i % 9]}</span><span>${(i * 17) % 60} min</span></li>`).join('')}
  </ol>
  <button style="margin-top:auto;padding:14px;border:0;border-radius:10px;background:${accent};color:#fff;font-size:16px">Show my ticket</button>
</div>\n`;

const board = (id, name, html, over = {}) => ({ id, name, width: 390, height: 760, html, drawing: false, ...over });
export const designView = (boards, over = {}) => ({ engine: 'claude-code', sessionId: 'ses_1', sessionTitle: 'Hut app', docs: [{ key: 'booking-confirmation', title: 'Booking confirmation', boards, of: boards.length }], busy: false, editsFiles: true, engineName: 'Claude Code', accent: '#d97757', focus: { key: 'booking-confirmation', n: 1 }, ...over });
const A = screen('#f3efe4', '#22301f', '#b4542d', "You're booked");
const B = screen('#17324d', '#e9f1f7', '#e8a13a', 'See you Friday');
const C = screen('#fbfaf7', '#1c1c1c', '#2c6e63', 'Your ticket');

export default async function ({ test, open, sleep, assert, fixtures }) {
  const designs = async (view, w = 1280, h = 860, theme = 'dark') => {
    const t = await open(theme, w, h, '&view=design');
    await t.page.waitForSelector('.design-canvas.empty');
    if (view) await t.host({ type: 'designs', view });
    return t;
  };
  /** The sealed frame of a design (`B` of `[data-id="B"]`). */
  const frameOf = async (t, id) => {
    const el = await t.page.waitForSelector(`.design-board[data-id="${id}"] iframe`);
    for (let i = 0; i < 60; i++) {
      const f = await el.contentFrame();
      if (f && (await f.evaluate(() => document.body?.childElementCount ?? 0).catch(() => 0)) > 0) return f;
      await sleep(50);
    }
    throw new Error(`design ${id} was not drawn`);
  };

  for (const [name, size, every] of [
    ['small pieces, often', 24, 20],
    ['large pieces, seldom (as opencode delivers)', 700, 450],
  ])
    await test(`design: drawn steadily from ${name}`, async () => {
      const t = await designs(designView([board('A', 'calm summary', '', { drawing: true })], { busy: true, docs: [{ key: 'booking-confirmation', title: 'Booking confirmation', of: 3, boards: [board('A', 'calm summary', '', { drawing: true })] }] }));
      assert.equal(await t.text('.design-status'), 'Drawing A, 1 of 3');
      // Room for the two that are not written yet, so nothing moves when they begin.
      assert.equal(await t.page.$$eval('.design-board.waiting', (e) => e.length), 2);
      await t.host({ type: 'designText', key: 'booking-confirmation', id: 'A', at: 0, text: A.slice(0, 200) });
      const f = await frameOf(t, 'A');
      // Watched from inside, on every frame that is painted.
      await f.evaluate(() => {
        const w = (window.__watch = { samples: [], removed: 0, raw: 0, back: 0 });
        new window.MutationObserver((list) => {
          for (const m of list) for (const n of m.removedNodes) if (n.nodeType === 1) w.removed++;
        }).observe(document.body, { childList: true, subtree: true });
        let last = 0;
        const tick = (now) => {
          const text = document.body.textContent;
          const n = document.body.innerHTML.length;
          if (n < last) w.back++;
          last = n;
          // Half a tag or half an entity would show as text.
          if (/[<>]|style=|&[a-z]/.test(text)) w.raw++;
          w.samples.push([now, n, document.querySelector('h1')?.getBoundingClientRect().top ?? -1]);
          requestAnimationFrame(tick);
        };
        requestAnimationFrame(tick);
      });
      const pieces = [];
      for (let i = 200; i < A.length; i += size) pieces.push([i, A.slice(i, i + size)]);
      const t0 = Date.now();
      for (const [at, text] of pieces) {
        await t.host({ type: 'designText', key: 'booking-confirmation', id: 'A', at, text });
        await sleep(Math.max(0, t0 + (pieces.findIndex((p) => p[0] === at) + 1) * every - Date.now()));
      }
      if (size === 24) await t.shot('d-drawing');
      await t.host({ type: 'designs', view: designView([board('A', 'calm summary', A)]) });
      await sleep(700);
      const w = await f.evaluate(() => window.__watch);
      const grown = w.samples.filter((s, i) => i && s[1] !== w.samples[i - 1][1]);
      const gaps = grown.slice(1).map((s, i) => s[0] - grown[i][0]);
      const jumps = grown.slice(1).map((s, i) => s[1] - grown[i][1]);
      const paint = w.samples.slice(1).map((s, i) => s[0] - w.samples[i][0]).sort((a, b) => a - b);
      console.log(`      ${grown.length} steps, median gap ${gaps.toSorted((a, b) => a - b)[gaps.length >> 1].toFixed(0)} ms, longest ${Math.max(...gaps).toFixed(0)} ms, largest step ${Math.max(...jumps)} of ${A.length} characters, 95% of frames within ${paint[Math.floor(paint.length * 0.95)].toFixed(0)} ms`);
      assert.equal(w.removed, 0, 'nothing that was drawn is taken away and drawn again');
      assert.equal(w.back, 0, 'the picture only grows');
      assert.equal(w.raw, 0, 'no half tag is ever shown');
      // The heading never jumps once it is there.
      const tops = w.samples.map((s) => s[2]).filter((y) => y >= 0);
      assert.ok(Math.max(...tops) - Math.min(...tops) < 2, `the heading stays put (${Math.min(...tops)} to ${Math.max(...tops)})`);
      // Bursts are spread out: more steps than deliveries when they are large, none of them a big part of the picture.
      if (size === 700) assert.ok(grown.length > pieces.length * 3, `${grown.length} steps for ${pieces.length} deliveries`);
      assert.ok(Math.max(...jumps) < A.length * 0.16, `largest step ${Math.max(...jumps)}`);
      assert.ok(paint[Math.floor(paint.length * 0.95)] < 40, 'the canvas keeps painting while it draws');
      // Complete, exactly what was written.
      assert.equal(await f.evaluate(() => document.querySelectorAll('li').length), 9);
      assert.match(await f.evaluate(() => document.body.textContent), /at the door & dinner is at seven[\s\S]*Show my ticket/);
      assert.equal(await t.text('.design-status'), '1 design');
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });

  await test('design: a large design (40 KB) is drawn without holding up the canvas', async () => {
    const big = screen('#f3efe4', '#22301f', '#b4542d', 'Every hut', 240);
    assert.ok(big.length > 40_000);
    const t = await designs(designView([board('A', '', '', { drawing: true })], { busy: true }));
    await t.page.evaluate(() => {
      const w = (window.__paint = []);
      let last = performance.now();
      const tick = (n) => (w.push(n - last), (last = n), requestAnimationFrame(tick));
      requestAnimationFrame(tick);
    });
    for (let i = 0; i < big.length; i += 500) {
      await t.host({ type: 'designText', key: 'booking-confirmation', id: 'A', at: i, text: big.slice(i, i + 500) });
      await sleep(40);
    }
    await t.host({ type: 'designs', view: designView([board('A', '', big)]) });
    await sleep(900);
    const f = await frameOf(t, 'A');
    assert.equal(await f.evaluate(() => document.querySelectorAll('li').length), 240);
    const paint = (await t.page.evaluate(() => window.__paint)).sort((a, b) => a - b);
    console.log(`      ${paint.length} frames, 95% within ${paint[Math.floor(paint.length * 0.95)].toFixed(0)} ms, 99% within ${paint[Math.floor(paint.length * 0.99)].toFixed(0)} ms, longest ${paint.at(-1).toFixed(0)} ms`);
    assert.ok(paint[Math.floor(paint.length * 0.95)] < 55, `95% of frames within ${paint[Math.floor(paint.length * 0.95)]} ms`);
    // It grew past the height its model gave it, and is shown whole.
    assert.ok((await t.page.$eval('.design-board[data-id="A"] iframe', (e) => e.offsetHeight)) > 2000);
    await t.page.close();
  });

  await test('design: what makes room glides, it does not jump', async () => {
    const head = '<div style="height:760px;display:flex;flex-direction:column;justify-content:center;gap:12px;padding:20px"><h1 style="margin:0">One</h1>';
    const t = await designs(designView([board('A', '', head, { drawing: true })], { busy: true }));
    const f = await frameOf(t, 'A');
    await sleep(400);
    await f.evaluate(() => {
      window.__y = [];
      const tick = () => (window.__y.push(document.querySelector('h1').getBoundingClientRect().top), requestAnimationFrame(tick));
      tick();
    });
    await t.host({ type: 'designText', key: 'booking-confirmation', id: 'A', at: head.length, text: '<p style="height:200px;margin:0">Two</p>' });
    await sleep(700);
    const y = await f.evaluate(() => window.__y);
    const from = y[0];
    const to = y.at(-1);
    assert.ok(from - to > 90, `the heading moved up (${from} to ${to})`);
    const between = new Set(y.filter((v) => v < from - 2 && v > to + 2).map((v) => Math.round(v)));
    assert.ok(between.size >= 3, `on the way it is seen in between: ${[...between]}`);
    await t.page.close();
  });

  await test('design: a design written again changes in place, without a blank frame', async () => {
    const t = await designs(designView([board('A', 'calm summary', A)]));
    const f = await frameOf(t, 'A');
    await f.evaluate(() => {
      window.__min = Infinity;
      window.__h1 = document.querySelector('h1');
      const tick = () => ((window.__min = Math.min(window.__min, document.querySelectorAll('li').length)), requestAnimationFrame(tick));
      tick();
    });
    const again = A.replace("You're booked", 'All set, Rohit').replaceAll('#b4542d', '#2c6e63');
    await t.host({ type: 'designs', view: designView([board('A', 'calm summary', again.slice(0, 300), { drawing: true })], { busy: true }) });
    for (let i = 300; i < again.length; i += 300) {
      await t.host({ type: 'designText', key: 'booking-confirmation', id: 'A', at: i, text: again.slice(i, i + 300) });
      await sleep(30);
    }
    await t.host({ type: 'designs', view: designView([board('A', 'calm summary', again)]) });
    await sleep(700);
    const r = await f.evaluate(() => ({ min: window.__min, same: window.__h1 === document.querySelector('h1'), h1: document.querySelector('h1').textContent, bg: getComputedStyle(document.querySelector('button')).backgroundColor }));
    assert.deepEqual(r, { min: 9, same: true, h1: 'All set, Rohit', bg: 'rgb(44, 110, 99)' });
    await t.page.close();
  });

  await test('design: a design cannot run code, load anything or leave its frame', async () => {
    const evil = `<div style="min-height:760px;background-image:url(https://evil.example/a.png)"><script>window.ran=1;parent.postMessage({type:'designAction'},'*')</script><img src="https://evil.example/b.png" onerror="window.ran=2"><img src="x" onerror="window.ran=3"><a href="https://evil.example/">Go</a><a href="javascript:window.ran=4">Js</a><iframe src="https://evil.example/f"></iframe><meta http-equiv="refresh" content="0;url=https://evil.example/m"><form action="https://evil.example/p"><button>Send</button></form><svg onload="window.ran=5"><a xlink:href="javascript:window.ran=6"><text y="20">x</text></a></svg><style>@import url(https://evil.example/c.css);</style><p id="end">End</p></div>`;
    const t = await designs();
    const asked = [];
    t.page.on('request', (r) => /evil/.test(r.url()) && asked.push(r.url()));
    await t.host({ type: 'designs', view: designView([board('A', '', evil)]) });
    const f = await frameOf(t, 'A');
    await t.clearPosted();
    for (const s of ['a', 'form button', 'svg']) await f.evaluate((q) => document.querySelector(q).dispatchEvent(new window.MouseEvent('click', { bubbles: true, cancelable: true })), s);
    await sleep(500);
    const r = await f.evaluate(() => ({ ran: window.ran ?? null, bad: document.querySelectorAll('iframe,script:not(head script),meta[http-equiv="refresh"]').length, on: [...document.querySelectorAll('*')].filter((e) => [...e.attributes].some((a) => /^on/.test(a.name))).length, end: !!document.querySelector('#end'), origin: window.origin, api: typeof window.acquireVsCodeApi }));
    assert.deepEqual(r, { ran: null, bad: 0, on: 0, end: true, origin: 'null', api: 'undefined' });
    // Blocked by the policy before anything is asked for: a blocked request never gets a response.
    assert.deepEqual(asked.filter((u) => !/\.(png|css)$/.test(u)), []);
    await t.page.close();
  });

  await test('design: point at a part, say what to change, build one', async () => {
    const t = await designs(designView([board('A', 'calm summary', A), board('B', 'night walk', B), board('C', 'ticket first', C)]));
    const f = await frameOf(t, 'B');
    await frameOf(t, 'C');
    await sleep(500);
    await t.shot('d-canvas');
    // Where the button is on screen: the browser driver does not count the canvas's zoom.
    const box = await t.page.$eval('.design-board[data-id="B"] iframe', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, k: r.width / e.offsetWidth }; });
    const spot = await f.evaluate(() => { const r = document.querySelector('button').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; });
    await t.page.mouse.move(box.x + spot.x * box.k, box.y + spot.y * box.k);
    await sleep(100);
    const ring = await f.evaluate(() => {
      const r = document.documentElement.lastElementChild.getBoundingClientRect();
      const b = document.querySelector('button').getBoundingClientRect();
      return [r.left - b.left, r.top - b.top, r.width - b.width].map(Math.round);
    });
    assert.deepEqual(ring, [-2, -2, 4], 'the part under the pointer has an outline');
    await t.page.mouse.click(box.x + spot.x * box.k, box.y + spot.y * box.k);
    await t.page.waitForSelector('.design-comment');
    assert.equal((await t.text('.design-comment-head')).trim(), 'Design B, button "Show my ticket"');
    // It is inside the window and has the keyboard.
    assert.ok(await t.page.$eval('.design-comment', (e) => e.getBoundingClientRect().bottom <= window.innerHeight && document.activeElement === e.querySelector('textarea')));
    await t.page.type('.design-comment textarea', 'Make it wider');
    await t.shot('d-comment');
    await t.clearPosted();
    await t.page.keyboard.press('Enter');
    const [m] = await t.posted('designAction');
    assert.deepEqual({ ...m.action, code: undefined }, { kind: 'comment', key: 'booking-confirmation', id: 'B', text: 'Make it wider', part: 'button "Show my ticket"', code: undefined });
    assert.match(m.action.code, /^<button style="margin-top/);
    assert.equal(await t.page.$('.design-comment'), null);
    assert.equal(await t.text('.design-status'), 'Sent to the chat');
    await t.clearPosted();
    await t.page.click('.design-board[data-id="C"] .btn.primary');
    assert.deepEqual((await t.posted('designAction'))[0].action, { kind: 'build', key: 'booking-confirmation', id: 'C' });
    // Engines that cannot change files say so on the button; while another chat is open nothing can be sent.
    await t.host({ type: 'designs', view: designView([board('A', '', A)], { editsFiles: false, engineName: 'Copilot' }) });
    assert.equal(await t.text('.design-board[data-id="A"] .btn.primary'), 'Get the code');
    await t.host({ type: 'designs', view: designView([board('A', '', A)], { away: true }) });
    assert.equal(await t.page.$('.design-board .btn.primary'), null);
    await t.clearPosted();
    await t.page.click('.design-away .btn');
    assert.deepEqual((await t.posted('designAction'))[0].action, { kind: 'goto' });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('design: zoom, pan and fit, from the canvas and from inside a design', async () => {
    const t = await designs(designView([board('A', 'calm summary', A), board('B', 'night walk', B)]));
    await frameOf(t, 'A');
    await sleep(500);
    const zoom = () => t.text('.design-zoom');
    const at = () => t.page.$eval('.design-board[data-id="A"] iframe', (e) => { const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; });
    const all = await at();
    assert.ok(all.y > 40 && all.y + all.h <= 860, 'everything fits at first');
    const fitted = await zoom();
    // Over a design: ctrl + wheel zooms at the pointer, a plain wheel moves.
    const px = all.x + 100;
    const py = all.y + 100;
    await t.page.mouse.move(px, py);
    await t.page.keyboard.down('Control');
    await t.page.mouse.wheel({ deltaY: -60 });
    await t.page.keyboard.up('Control');
    await sleep(150);
    const near = await at();
    const k = near.w / all.w;
    assert.ok(k > 1.2, `zoomed (${k})`);
    assert.ok(Math.abs(near.x + 100 * k - px) < 2 && Math.abs(near.y + 100 * k - py) < 2, 'what is under the pointer stays there');
    await t.page.mouse.wheel({ deltaY: 80 });
    await sleep(150);
    assert.ok(Math.abs((await at()).y - (near.y - 80)) < 2);
    // Names and buttons keep their size at any zoom.
    assert.ok(Math.abs((await t.page.$eval('.design-board[data-id="A"] .design-board-head', (e) => e.getBoundingClientRect().height)) - 26) < 0.6);
    await t.page.focus('.design-stage');
    await t.page.keyboard.press('0');
    await sleep(500);
    assert.equal(await zoom(), fitted);
    // Drag the empty canvas.
    const before = await at();
    await t.page.mouse.move(8, 700);
    await t.page.mouse.down();
    await t.page.mouse.move(108, 730, { steps: 4 });
    await t.page.mouse.up();
    await sleep(100);
    const after = await at();
    assert.ok(Math.abs(after.x - before.x - 100) < 2 && Math.abs(after.y - before.y - 30) < 2);
    await t.page.close();
  });

  await test('design: a design taller than its model said is shown whole; "100vh" stays put', async () => {
    const t = await designs(designView([board('A', '', '<div style="min-height:100vh"><p style="height:900px;margin:0">x</p></div>'), board('B', '', '<div style="height:100vh;margin-top:20px">y</div>')]));
    await frameOf(t, 'B');
    await sleep(600);
    const h = (id) => t.page.$eval(`.design-board[data-id="${id}"] iframe`, (e) => e.offsetHeight);
    assert.equal(await h('A'), 900);
    assert.equal(await h('B'), 780);
    await t.page.close();
  });

  const block = (id, name, html, of = 3) => `${FENCE}openhub-design title="Booking confirmation" id="${id}" of="${of}" name="${name}" width="390" height="760"\n${html}${FENCE}`;
  const said = (text, over = {}) => ({
    ...fixtures.conversation,
    engine: 'claude-code',
    messages: [
      { id: 'u1', sessionId: 'ses_1', role: 'user', createdAt: Date.now() - 9000, parts: [{ id: 'up', type: 'text', text: 'A booking confirmation for a hut app, three options\n\n<!-- opencode-hub: design -->\nDraw designs on the canvas' }] },
      { id: 'a1', sessionId: 'ses_1', role: 'assistant', createdAt: Date.now() - 8000, ...(over.activity === 'busy' ? {} : { completedAt: Date.now() }), parts: [{ id: 'ap', type: 'text', text }] },
    ],
    ...over,
  });

  await test('design: in the chat a design is a card, never its code', async () => {
    const t = await open('dark', 400, 860);
    const text = `Three directions: calm, night and ticket first.\n\n${block('A', 'calm summary', A)}\n\n${block('B', 'night walk', B)}\n\n${block('C', 'ticket first', C)}\n\nTell me which one to build.`;
    const half = text.indexOf('See you');
    await t.host({ type: 'state', state: said(text.slice(0, 400), { activity: 'busy' }) });
    await t.page.waitForSelector('.design-card');
    assert.match(await t.text('.design-card-status'), /Drawing 1 of 3/);
    await t.host({ type: 'state', state: said(text.slice(0, half), { activity: 'busy' }) });
    await sleep(500);
    assert.match(await t.text('.design-card-status'), /Drawing 2 of 3/);
    await t.shot('d-card-drawing');
    const words = () => t.page.$eval('.messages', (e) => e.textContent);
    assert.ok(!/openhub-design|min-height|Draw designs on/.test(await words()), 'no code and no instructions');
    await t.host({ type: 'state', state: said(text) });
    await sleep(900);
    assert.equal((await t.text('.design-card-status')).trim(), '3 designs');
    assert.equal(await t.page.$$eval('.design-card iframe', (e) => e.length), 3);
    assert.match(await words(), /Three directions[\s\S]*Tell me which one to build/);
    await t.shot('d-card');
    await t.clearPosted();
    await t.page.click('.design-card .change-head .btn');
    assert.deepEqual((await t.posted('designAction'))[0].action, { kind: 'open', key: 'booking-confirmation' });
    // Nothing sticks out at the narrowest side bar.
    await t.page.setViewport({ width: 260, height: 700 });
    await sleep(200);
    assert.ok(await t.page.$eval('.design-card', (e) => e.scrollWidth <= e.clientWidth));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('design: the beginning of a design is never shown as code for a moment', async () => {
    const t = await open('dark', 400, 700);
    const intro = 'Here are three directions.\n\n';
    const text = intro + block('A', 'calm', A);
    await t.host({ type: 'state', state: said('', { activity: 'busy' }) });
    const seen = new Set();
    for (let i = 1; i < intro.length + 160; i += 3) {
      await t.host({ type: 'event', event: { type: 'part.updated', sessionId: 'ses_1', messageId: 'a1', part: { id: 'ap', type: 'text', text: text.slice(0, i) } } });
      await sleep(18);
      seen.add(await t.page.evaluate(() => (/`|openhub/.test(document.querySelector('.messages').textContent) || !!document.querySelector('.messages pre') ? 'code' : 'clean')));
    }
    assert.deepEqual([...seen], ['clean']);
    await t.page.waitForSelector('.design-card');
    await t.page.close();
  });

  await test('design: light theme', async () => {
    const t = await designs(designView([board('A', 'calm summary', A), board('B', 'night walk', B)]), 900, 620, 'light');
    await frameOf(t, 'B');
    await sleep(600);
    await t.shot('d-canvas-light');
    await t.page.close();
  });
}
