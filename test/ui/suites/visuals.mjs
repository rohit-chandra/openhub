import { readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';

/**
 * Live visuals, charts and pictures. The page gets the real chat's content security policy, read
 * from `chatView.ts`: a sealed frame inherits it, so without it these tests would prove little.
 */
const root = path.resolve(import.meta.dirname, '../../..');

export default async function ({ test, sleep, assert, fixtures, browser, origin, outDir }) {
  const { conversation, base } = fixtures;
  const list = /const csp = \[([\s\S]*?)\]\.join/.exec(readFileSync(path.join(root, 'src/ui/chatView.ts'), 'utf8'))[1];
  const csp = [...list.matchAll(/`([^`]+)`/g)].map((m) => m[1].replaceAll('${webview.cspSource}', origin).replaceAll('${nonce}', 'harness')).join('; ');
  assert.match(csp, /default-src 'none'.*script-src 'nonce-harness'/);

  async function open(theme = 'dark', width = 400, height = 760, motion = 'no-preference') {
    const page = await browser.newPage();
    await page.setViewport({ width, height, deviceScaleFactor: 1 });
    await page.emulateMediaFeatures([{ name: 'prefers-reduced-motion', value: motion }]);
    await page.setRequestInterception(true);
    const asked = [];
    page.on('request', async (r) => {
      asked.push(r.url());
      if (!r.url().startsWith(`${origin}/?`)) return r.continue();
      const html = readFileSync(path.join(root, 'test/ui/harness.html'), 'utf8').replace('data-mermaid-src', 'data-visual-src="/dist/visual.js" data-three-src="/dist/visualThree.js" data-mermaid-src');
      return r.respond({ status: 200, contentType: 'text/html', headers: { 'content-security-policy': csp }, body: html });
    });
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    const log = [];
    page.on('console', (m) => log.push(m.text().slice(0, 300)));
    await page.goto(`${origin}/?theme=${theme}`);
    await page.waitForFunction(() => window.__posted.some((m) => m.type === 'ready'));
    const host = (m) => page.evaluate(async (msg) => (window.__host(msg), new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))), m);
    const posted = (type) => page.evaluate((t) => window.__posted.filter((m) => m.type === t), type);
    return { page, host, posted, errors, asked, log };
  }
  const reply = (text, extra = {}) => ({ id: 'm1', sessionId: 'ses_1', role: 'assistant', createdAt: Date.now(), completedAt: Date.now(), parts: [{ id: 'p1', type: 'text', text }], ...extra });
  const block = (code, lang = 'openhub-visual', intro = 'Here:') => `${intro}\n\n\`\`\`${lang}\n${code}\n\`\`\`\n`;
  const show = (t, text, state = {}) => t.host({ type: 'state', state: { ...conversation, messages: [reply(text)], ...state } });
  /** The sealed frame of the n-th visual, once its code has started. */
  const frameOf = async (t, n = 0) => {
    for (let i = 0; i < 100; i++) {
      const el = (await t.page.$$('.visual iframe'))[n];
      const f = await el?.contentFrame();
      if (f && (await f.evaluate(() => document.readyState === 'complete' && !('__ohRun' in window)).catch(() => false))) return f;
      await sleep(50);
    }
    throw new Error('the visual did not start');
  };
  /** A screenshot at twice the size, sharp enough for the docs; the page itself is tested at its normal size. */
  const shot = async (t, name) => {
    const size = t.page.viewport();
    await t.page.setViewport({ ...size, deviceScaleFactor: 2 });
    await sleep(550);
    await t.page.screenshot({ path: path.join(outDir, `${name}.png`) });
    await t.page.setViewport(size);
    await sleep(100);
  };
  const noteOf = (t) => t.page.$eval('.visual-note', (e) => e.firstChild?.textContent ?? '');
  const noteLike = (t, re) => t.page.waitForFunction((s) => new RegExp(s).test(document.querySelector('.visual-note')?.textContent ?? ''), { timeout: 12000 }, re.source);
  const press = (t, cls, n = 0) => t.page.$$eval(`.visual-${cls}`, (els, i) => els[i].click(), n);

  await test('live visuals: a drawing runs in a sealed frame, with working controls', async () => {
    const t = await open();
    const code = `<style>#c{width:100%;height:220px;display:block}.row{display:flex;align-items:center;gap:8px;padding:6px 12px 10px;font-size:13px}.row input{flex:1;min-width:0}</style>
<canvas id="c"></canvas>
<div class="row"><label for="n">Servers</label><input id="n" type="range" min="1" max="9" value="3"><b id="out">3</b><button onclick="bump(event)">More</button></div>
<script>
const out = document.getElementById("out"), c = document.getElementById("c"), g = c.getContext("2d");
const { blue, orange, aqua, yellow, magenta, green, violet, red, muted } = openhub.colors;
const colors = [blue, orange, aqua, yellow, magenta, green, violet, red, muted];
let frames = 0, servers = 3;
function bump(e) { out.textContent = String(Number(out.textContent) + 1) + e.type; }
document.getElementById("n").addEventListener("input", (e) => { out.textContent = e.target.value; servers = Number(e.target.value); });
const at = (i) => (i * 0.618034) % 1;
const dot = (turn, radius, size, color) => { const a = turn * 2 * Math.PI + frames / 400; g.fillStyle = color; g.beginPath(); g.arc(c.width / 2 + radius * Math.cos(a), 220 + radius * Math.sin(a), size, 0, 7); g.fill(); };
(function draw() {
  frames++;
  document.body.dataset.frames = frames;
  c.width = c.clientWidth * 2;
  c.height = 440;
  g.strokeStyle = muted;
  g.lineWidth = 2;
  g.beginPath();
  g.arc(c.width / 2, 220, 165, 0, 7);
  g.stroke();
  for (let k = 0; k < 60; k++) {
    let owner = 0, best = 2;
    for (let i = 0; i < servers; i++) { const d = (at(i) - k / 60 + 1) % 1; if (d < best) { best = d; owner = i; } }
    dot(k / 60, 165, 7, colors[owner]);
  }
  for (let i = 0; i < servers; i++) dot(at(i), 165, 18, colors[i]);
  requestAnimationFrame(draw);
})();
</script>`;
    // Nothing runs while the block is still being written.
    await t.host({ type: 'state', state: { ...conversation, activity: 'busy', messages: [reply(`Here:\n\n\`\`\`openhub-visual\n${code.slice(0, 300)}`, { completedAt: undefined })] } });
    await sleep(300);
    assert.equal(await t.page.$('.visual'), null);
    assert.ok(!t.asked.some((u) => u.includes('visual.js')), 'the bundle is loaded only when it is needed');
    await show(t, block(code, 'openhub-visual', 'Each key belongs to the next server on the ring. Move the slider: only the keys next to a new server change hands.'));
    const f = await frameOf(t);
    assert.equal(await t.page.$eval('.visual iframe', (e) => e.getAttribute('sandbox')), 'allow-scripts');
    await f.waitForFunction(() => Number(document.body.dataset.frames) > 5);
    await f.$eval('#n', (e) => ((e.value = '7'), e.dispatchEvent(new Event('input'))));
    assert.equal(await f.$eval('#out', (e) => e.textContent), '7');
    await shot(t, '95-live-visual-dark');
    await f.$eval('button', (e) => e.click());
    assert.equal(await f.$eval('#out', (e) => e.textContent), '8click');
    // About 30 frames a second, not the screen's 60.
    const a = await f.$eval('body', (e) => Number(e.dataset.frames));
    await sleep(1000);
    const n = (await f.$eval('body', (e) => Number(e.dataset.frames))) - a;
    assert.ok(n >= 8 && n <= 36, `${n} frames in a second`);
    // The frame is as tall as the drawing.
    const h = await t.page.$eval('.visual iframe', (e) => e.clientHeight);
    assert.ok(h > 200 && h < 330, `height ${h}`);
    // Pause stops everything, Run goes on from there, Reset starts afresh.
    await press(t, 'toggle');
    await sleep(150);
    const p = await f.$eval('body', (e) => e.dataset.frames);
    await sleep(400);
    assert.equal(await f.$eval('body', (e) => e.dataset.frames), p);
    assert.equal(await t.page.$eval('.visual-toggle', (e) => e.textContent), 'Run');
    await press(t, 'toggle');
    await f.waitForFunction((x) => Number(document.body.dataset.frames) > x + 3, {}, Number(p));
    await press(t, 'reset');
    const again = await frameOf(t);
    assert.equal(await again.$eval('#out', (e) => e.textContent), '3');
    // Full size keeps the frame it has; Close and Escape bring it back.
    await again.$eval('#out', (e) => (e.textContent = 'kept'));
    await press(t, 'full');
    assert.deepEqual(await t.page.$eval('.visual', (e) => [e.clientWidth, e.clientHeight]), [400, 760]);
    await sleep(200);
    assert.equal(await (await frameOf(t)).$eval('#out', (e) => e.textContent), 'kept');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('.visual.full'), null);
    // Copy code gives the model's own code; Save gives a file that runs by itself, sealed too.
    await press(t, 'copy');
    assert.equal((await t.posted('copy'))[0].text.trim(), code);
    await press(t, 'save');
    await t.page.waitForFunction(() => window.__posted.some((m) => m.type === 'saveHtml'));
    const { html } = (await t.posted('saveHtml'))[0];
    const saved = await browser.newPage();
    await saved.setContent(html);
    await saved.waitForFunction(() => Number(document.body.dataset.frames) > 3);
    await saved.close();
    await press(t, 'code');
    assert.ok(await t.page.$eval('.code pre', (e) => e.offsetHeight > 0));
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  await test('live visuals: nothing gets out of the frame', async () => {
    const hits = [];
    const outside = http.createServer((q, r) => (hits.push(q.url), r.setHeader('access-control-allow-origin', '*'), r.end('window.pwned = 1')));
    await new Promise((r) => outside.listen(0, '127.0.0.1', r));
    const E = `http://127.0.0.1:${outside.address().port}`;
    const t = await open();
    const code = `<meta http-equiv="refresh" content="0;url=${E}/meta"><base href="${E}/"><link rel="stylesheet" href="${E}/link.css"><link rel="dns-prefetch" href="${E}">
<style>@import "${E}/import.css"; body{background:url(${E}/bg.png)}</style>
<img src="${E}/img.png"><svg><image href="${E}/svg.png" width="9" height="9"/><use href="${E}/use.svg#a"/><script>window.svgScript=1</script></svg>
<iframe src="${E}/frame"></iframe><object data="${E}/object"></object><form action="${E}/form"><input name="a"></form><a id="a" href="${E}/anchor" ping="${E}/ping">x</a><video src="${E}/video"></video>
<script>
const out = {};
const t = (n, f) => { try { const v = f(); out[n] = v === undefined || v === null ? 'none' : 'ok ' + String(v).slice(0, 60); } catch (e) { out[n] = 'error'; } };
const w = window;
t('parentDoc', () => w['par' + 'ent'] === w ? undefined : w.parent.document);
t('topDoc', () => w.top.document);
t('api', () => w.acquireVsCodeApi);
t('storage', () => window.localStorage.length);
t('session', () => sessionStorage.length);
t('cookie', () => document.cookie);
t('idb', () => indexedDB.open('x'));
t('eval', () => w['ev' + 'al']('1'));
t('fn', () => (() => {}).constructor('return 1')());
t('genfn', () => (function* () {}).constructor('yield 1')().next());
t('timer', () => w.setTimeout('window.str = 1', 0));
t('open', () => w.open('${E}/open'));
t('fetch', () => w.fetch('${E}/fetch'));
t('xhr', () => { const x = new w.XMLHttpRequest(); x.open('GET', '${E}/xhr'); x.send(); return 1; });
t('ws', () => new w.WebSocket('ws://127.0.0.1:1'));
t('beacon', () => navigator.sendBeacon('${E}/beacon', 'x') ? undefined : undefined);
t('rtc', () => new w.RTCPeerConnection());
t('worker', () => new w.Worker('data:text/javascript,1'));
t('script', () => { const s = document.createElement('scr' + 'ipt'); return s; });
t('link', () => document.createElementNS('http://www.w3.org/1999/xhtml', 'link'));
t('iframe', () => document.createElement('iframe'));
t('image', () => { new Image().src = '${E}/newimage'; });
document.body.insertAdjacentHTML('beforeend', '<i id="made">made</i><link rel="stylesheet" href="${E}/late.css"><img src=x onerror="window.handler=1"><iframe src="${E}/late"></iframe>');
t('madeLink', () => document.querySelector('#made ~ link'));
t('madeFrame', () => document.querySelector('iframe'));
t('nonce', () => { for (const s of document.scripts) if (s.nonce) { const d = new window.DOMParser().parseFromString('<p>x</p>', 'text/html'); } });
for (const target of [w.top, w.top[0]]) { try { target.postMessage({ type: 'state', state: {} }, '*'); target.postMessage({ type: 'patch', patch: { sessionId: 'forged' } }, '*'); } catch {} }
document.body.dataset.out = JSON.stringify(out);
setTimeout(() => { document.body.dataset.late = [w.str, w.handler, w.svgScript, w.pwned].join(); document.body.dataset.done = 1; }, 300);
</script>`;
    await show(t, block(code));
    const f = await frameOf(t);
    await f.waitForFunction(() => document.body.dataset.done);
    const out = JSON.parse(await f.$eval('body', (e) => e.dataset.out));
    const got = Object.entries(out).filter(([, v]) => v.startsWith('ok'));
    assert.deepEqual(got, [], 'nothing of this may work');
    // The script inside the SVG is code like the rest: it runs, guarded.
    assert.equal(await f.$eval('body', (e) => e.dataset.late), ',,1,');
    assert.equal(await f.$eval('#made', (e) => e.textContent), 'made', 'ordinary markup from code works');
    // A forged message from the frame is not the host speaking.
    assert.ok(await t.page.$('.visual'), 'the conversation is still there');
    assert.match(await noteOf(t), /no network/);
    // Leaving its own page ends it.
    await f.evaluate((u) => void (window.location.href = u), `${E}/navigate`).catch(() => undefined);
    await noteLike(t, /tried to open another page/);
    assert.equal(await t.page.$('.visual iframe'), null);
    await sleep(200);
    assert.deepEqual(hits, [], 'no request reached the network');
    assert.ok(!t.asked.some((u) => u.startsWith(E)));
    outside.close();
    await t.page.close();
  });

  const endless = {
    'a plain loop': 'while (true) {}',
    'a loop inside a catch': 'while (true) { try { for (;;) {} } catch {} }',
    'promises': 'async function f() { await 0; return f(); }\nf();',
    'recursion': 'const f = () => { try { f(); } catch { f(); } };\nf();',
    'a loop in a frame': 'requestAnimationFrame(() => { do {} while (1); });',
    'a loop in a timer': 'setTimeout(() => { for (;;); }, 50);',
    'a loop in an observer': 'new ResizeObserver(() => { for (;;); }).observe(document.body);',
    'the clock turned back': 'performance.now = () => 0; Date.now = () => 0; Array.prototype.push = null; Function.prototype.apply = null; for (;;) {}',
  };
  for (const [name, js] of Object.entries(endless)) {
    await test(`live visuals: endless loop, ${name}: stopped, and the chat goes on`, async () => {
      const t = await open();
      const started = Date.now();
      await show(t, block(`<p>x</p><script>\n${js}\n</script>`));
      await noteLike(t, /^Stopped: it worked for over a second/);
      assert.ok(Date.now() - started < 8000, `took ${Date.now() - started} ms`);
      // The chat answers at once again.
      const lag = await t.page.evaluate(async () => {
        const s = performance.now();
        for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 0));
        return performance.now() - s;
      });
      assert.ok(lag < 300, `the chat is responsive (${lag.toFixed(0)} ms)`);
      assert.equal(await t.page.$eval('.visual-toggle', (e) => e.disabled), true);
      await press(t, 'fix');
      await sleep(100);
      assert.match(await t.page.$eval('.input-box textarea', (e) => e.value), /The live visual in your last reply did not work: it ran for over a second/);
      await t.page.close();
    });
  }

  await test('live visuals: endless loop, a drawing that is busy all the time is stopped', async () => {
    const t = await open();
    await show(t, block('<script>requestAnimationFrame(function f() { const s = Date.now(); while (Date.now() - s < 400); requestAnimationFrame(f); });</script>'));
    await noteLike(t, /^Stopped: it kept the chat busy/);
    await t.page.close();
  });

  await test('live visuals: errors, and code that is refused, are said in plain words', async () => {
    const t = await open();
    await show(t, block('<p>x</p><script>\nnull.x;\n</script>'));
    await noteLike(t, /This visual has a problem: Cannot read properties of null/);
    await show(t, block('<script>Promise.reject(new Error("late one"))</script>'));
    await noteLike(t, /late one/);
    await show(t, block('<script>const a = 1; const a = 2;</script>'));
    await noteLike(t, /Not run\. Its code has a mistake/);
    await show(t, block('<script src="https://d3js.org/d3.v7.min.js"></script>'));
    await noteLike(t, /Not run\. It loads "https:\/\/d3js.*only three\.js/);
    assert.equal(await t.page.$('.visual iframe'), null);
    await show(t, block('<script>eval("while(1);")</script>'));
    await noteLike(t, /builds more code from text/);
    await show(t, block('<script>new RegExp("(a+)+$").test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!")</script>'));
    await noteLike(t, /pattern in this visual could hang/);
    // The setting turns it off: the block is code.
    await show(t, block('<p>x</p>'), { liveVisuals: false });
    assert.equal(await t.page.$('.visual'), null);
    assert.match(await t.page.$eval('.code pre', (e) => e.textContent), /<p>x<\/p>/);
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  const counter = (id) => block(`<p style="height:260px">${id}</p><script>let n = 0; setInterval(() => { document.body.dataset.n = ++n; }, 40);</script>`);
  const states = (t) => t.page.$$eval('.visual', (els) => els.map((e) => e.dataset.state));
  await test('live visuals: at most two run, and none that is out of view or hidden', async () => {
    const t = await open('dark', 400, 1400);
    await show(t, counter('a') + counter('b') + counter('c'));
    await t.page.waitForFunction(() => document.querySelectorAll('.visual').length === 3 && document.querySelectorAll('.visual[data-state="running"]').length === 2);
    assert.deepEqual(await states(t), ['running', 'running', 'paused']);
    await t.page.waitForFunction(() => /two other visuals are running/.test(document.querySelectorAll('.visual')[2].textContent));
    await press(t, 'toggle', 2);
    await t.page.waitForFunction(() => document.querySelectorAll('.visual')[2].dataset.state === 'running');
    assert.equal((await states(t)).filter((x) => x === 'running').length, 2);
    // The chat is hidden: all of them stand still; shown again, they go on.
    const f = await frameOf(t, 0);
    await f.waitForFunction(() => document.body.dataset.n > 2);
    await t.host({ type: 'visible', visible: false });
    await sleep(150);
    assert.deepEqual(await states(t), ['paused', 'paused', 'paused']);
    const n = await f.$eval('body', (e) => e.dataset.n);
    await sleep(300);
    assert.equal(await f.$eval('body', (e) => e.dataset.n), n);
    await t.host({ type: 'visible', visible: true });
    await t.page.waitForFunction(() => document.querySelectorAll('.visual[data-state="running"]').length === 2);
    // Scrolled away: paused. A small window with a long text under the first visual.
    await t.page.setViewport({ width: 400, height: 600, deviceScaleFactor: 1 });
    await show(t, counter('a') + 'line\n\n'.repeat(80));
    await t.page.$eval('.messages', (e) => (e.scrollTop = 0));
    await t.page.waitForFunction(() => document.querySelector('.visual').dataset.state === 'running');
    await t.page.$eval('.messages', (e) => (e.scrollTop = e.scrollHeight));
    await t.page.waitForFunction(() => document.querySelector('.visual').dataset.state === 'paused');
    // Another conversation: the frames are gone.
    await t.host({ type: 'state', state: base });
    assert.equal(await t.page.$('iframe'), null);
    await t.page.close();
  });

  await test('live visuals: waits when less motion is wanted, or when it did not finish starting last time', async () => {
    const calm = await open('light', 400, 760, 'reduce');
    await show(calm, counter('a'));
    await sleep(300);
    assert.equal(await calm.page.$('.visual iframe'), null);
    await press(calm, 'toggle');
    await frameOf(calm);
    await calm.page.evaluate(() => window.localStorage.clear());
    await calm.page.close();
    const t = await open();
    await t.page.evaluate(() => window.localStorage.clear());
    await show(t, counter('marked'));
    await frameOf(t);
    const marks = await t.page.evaluate(() => window.localStorage.getItem('openhub.visual.starting'));
    assert.notEqual(marks, '[]');
    await t.page.waitForFunction(() => window.localStorage.getItem('openhub.visual.starting') === '[]');
    await t.page.close();
    const u = await open();
    await u.page.evaluate((m) => window.localStorage.setItem('openhub.visual.starting', m), marks);
    await show(u, counter('marked'));
    await noteLike(u, /did not finish starting the last time/);
    assert.equal(await u.page.$('.visual iframe'), null);
    await press(u, 'toggle');
    await frameOf(u);
    await u.page.evaluate(() => window.localStorage.removeItem('openhub.visual.starting'));
    await u.page.close();
  });

  await test('live visuals: three.js draws in 3D, and is loaded only then', async () => {
    const t = await open('light', 300);
    await show(t, block('<p>flat</p>'));
    await frameOf(t);
    assert.ok(!t.asked.some((u) => u.includes('visualThree')));
    // A planetary gear: the sun turns, three planets roll between it and the ring.
    const code = `<div id="v" style="height:240px"></div>
<script type="module">
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
const box = document.getElementById('v');
const r = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
r.setPixelRatio(2);
r.setSize(box.clientWidth, 240);
box.appendChild(r.domElement);
const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, box.clientWidth / 240, 0.1, 50);
cam.position.set(0, -3.4, 5.2);
const controls = new OrbitControls(cam, r.domElement);
scene.add(new THREE.HemisphereLight(0xffffff, 0x666666, 2.2));
const sunlight = new THREE.DirectionalLight(0xffffff, 2);
sunlight.position.set(2, -2, 5);
scene.add(sunlight);
const teeth = (path, count, radius) => {
  for (let i = 0; i < count * 4; i++) {
    const a = ((i + 0.5) / (count * 4)) * Math.PI * 2, d = radius + (i % 4 < 2 ? 0.055 : -0.055);
    path[i ? 'lineTo' : 'moveTo'](d * Math.cos(a), d * Math.sin(a));
  }
  path.closePath();
};
const solid = (shape, color) => {
  const mesh = new THREE.Mesh(new THREE.ExtrudeGeometry(shape, { depth: 0.35, bevelEnabled: false, curveSegments: 40 }), new THREE.MeshStandardMaterial({ color, roughness: 0.6 }));
  scene.add(mesh);
  return mesh;
};
const gear = (count, radius, hole, color) => {
  const shape = new THREE.Shape(), middle = new THREE.Path();
  teeth(shape, count, radius);
  middle.absarc(0, 0, hole, 0, Math.PI * 2);
  shape.holes.push(middle);
  return solid(shape, color);
};
const rim = new THREE.Shape(), inside = new THREE.Path();
rim.absarc(0, 0, 2.05, 0, Math.PI * 2);
teeth(inside, 36, 1.8);
rim.holes.push(inside);
solid(rim, openhub.colors.blue);
const sun = gear(12, 0.6, 0.2, openhub.colors.orange);
const planets = [0, 1, 2].map(() => gear(12, 0.6, 0.2, openhub.colors.aqua));
let n = 0;
r.setAnimationLoop(() => {
  const turn = n / 60;
  sun.rotation.z = turn * 4;
  planets.forEach((p, i) => {
    const a = turn + (i * Math.PI * 2) / 3;
    p.position.set(1.2 * Math.cos(a), 1.2 * Math.sin(a), 0);
    p.rotation.z = -2 * turn + Math.PI / 12;
  });
  controls.update(); r.render(scene, cam); document.body.dataset.frames = ++n;
});
</script>`;
    await show(t, block(code, 'openhub-visual', 'The sun drives the planets, which roll along the ring. Drag to look around.'));
    const f = await frameOf(t);
    await f.waitForFunction(() => Number(document.body.dataset.frames) > 3, { timeout: 15000 }).catch(async (e) => {
      throw new Error(`${await noteOf(t)} ${t.log.join(' | ')}`, { cause: e });
    });
    const painted = await f.evaluate(() => {
      const c = document.querySelector('canvas');
      const p = document.createElement('canvas');
      p.width = p.height = 40;
      const g = p.getContext('2d');
      g.drawImage(c, 0, 0, 40, 40);
      const d = g.getImageData(0, 0, 40, 40).data;
      let k = 0;
      for (let i = 3; i < d.length; i += 4) if (d[i] > 100) k++;
      return k;
    });
    assert.ok(painted > 60, `${painted} points painted`);
    assert.equal(await noteOf(t), '');
    assert.ok(await t.page.evaluate(() => document.querySelector('.messages').scrollWidth <= document.querySelector('.messages').clientWidth));
    await shot(t, '96-live-visual-3d-light-300');
    // A shader that could hang the graphics card is refused.
    await show(t, block(`<canvas id="c"></canvas><script>const gl = document.getElementById('c').getContext('webgl'); const s = gl.createShader(gl.FRAGMENT_SHADER); gl.shaderSource(s, 'void main(){ for(;;){} }');</script>`));
    await noteLike(t, /could hang the graphics card/);
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  await test('charts: bar, line and shares, readable without colour or mouse', async () => {
    for (const [theme, width] of [['dark', 440], ['light', 300]]) {
      const t = await open(theme, width, 1300);
      const bar = { type: 'bar', title: 'Response time by route', unit: 'ms', labels: ['/api/users', '/api/search', '/healthz'], series: [{ name: 'Before', values: [148, 344, 46] }, { name: 'After', values: [109, 215, 16] }], note: 'From bench.json.' };
      const line = { type: 'line', title: 'Requests per day', labels: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'], series: [{ name: 'web', values: [120, 180, null, 210, 260] }, { name: 'api', values: [90, 70, 85, 110, 95] }] };
      const pie = { type: 'pie', title: 'Disk use', unit: 'GB', labels: ['Video <img src=x onerror=alert(1)>', 'Code', 'Other'], series: [{ values: [60, 25, 15] }] };
      await show(t, [[bar, 'Every route got faster:'], [line, 'Traffic in the same week:'], [pie, 'And the disk:']].map(([c, intro]) => block(JSON.stringify(c), 'openhub-chart', intro)).join('\n'));
      assert.equal(await t.page.$$eval('.chart', (e) => e.length), 3);
      assert.deepEqual(await t.page.$$eval('.chart-bar', (els) => els.slice(0, 2).map((e) => e.getAttribute('aria-label'))), ['/api/users, Before: 148 ms', '/api/users, After: 109 ms']);
      const widths = await t.page.$$eval('.chart-bar', (els) => els.map((e) => e.querySelector('i').getBoundingClientRect().width / e.querySelector('.chart-track').getBoundingClientRect().width));
      assert.ok(Math.abs(widths[2] - 1) < 0.02 && Math.abs(widths[0] - 148 / 344) < 0.02, `bars are to scale (${widths})`);
      await t.page.click('.chart-bar:last-child');
      assert.match(await t.page.$eval('.chart-said', (e) => e.textContent), /After \d+ ms/);
      assert.match(await t.page.$eval('.chart-tip:not([hidden])', (e) => e.innerText.replace(/\s+/g, ' ')), /^\/\S+ (Before|After) \d+ ms$/);
      assert.equal(await t.page.$eval('.chart-pick', (e) => e.textContent), 'From bench.json. Click a name to hide it.'.slice(0, 16));
      await t.page.focus('.chart-plot');
      await t.page.keyboard.press('Home');
      assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuetext')), 'Mon: web 120, api 90');
      await t.page.keyboard.press('ArrowRight');
      await t.page.keyboard.press('ArrowRight');
      assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuetext')), 'Wed: web no number, api 85');
      assert.deepEqual(await t.page.$$eval('.chart-share', (els) => els.map((e) => e.querySelector('b').textContent)), ['60%', '25%', '15%']);
      assert.equal(await t.page.$('.chart img'), null, 'labels are text, never markup');
      await t.page.evaluate(() => [...document.querySelector('.chart').querySelectorAll('.chart-btn')].find((b) => b.textContent === 'Numbers').click());
      assert.equal(await t.page.$eval('.chart-table', (el) => el.querySelectorAll('td').length), 6);
      await t.page.evaluate(() => [...document.querySelector('.chart').querySelectorAll('.chart-btn')].find((b) => b.textContent === 'Bars').click());
      assert.ok(await t.page.evaluate(() => document.querySelector('.messages').scrollWidth <= document.querySelector('.messages').clientWidth));
      await shot(t, `97-charts-${theme}-${width}`);
      await show(t, block('{"type":"radar"}', 'openhub-chart'));
      assert.match(await t.page.$eval('.visual-note', (e) => e.textContent), /cannot be drawn: "radar" is not a chart/);
      assert.ok(await t.page.$eval('.code pre', (e) => e.offsetHeight > 0));
      assert.deepEqual(t.errors, []);
      await t.page.close();
    }
  });

  await test('charts: values at the pointer, hidden series, zoom, other views, full size, Copy and Download', async () => {
    const t = await open('dark', 900, 760);
    const days = Array.from({ length: 12 }, (_, i) => `Dec ${i + 11}`);
    const spec = { type: 'line', title: 'API latency', unit: 'ms', labels: days, series: [{ name: 'p95', values: [412, 428, 405, 441, 436, 318, 264, 251, 247, 239, 244, 232] }, { name: 'p50', values: [128, 131, 126, 134, 130, 112, 101, 98, 97, 95, 96, 93] }] };
    await show(t, block(JSON.stringify(spec), 'openhub-chart', 'Faster since the 16th:'));
    const chart = await t.page.waitForSelector('.chart[data-view="line"]');
    const press = (name) => chart.evaluate((el, n) => [...el.querySelectorAll('.chart-btn')].find((b) => b.textContent === n).click(), name);
    const tip = () => t.page.$eval('.chart-tip', (e) => (e.hidden ? '' : e.innerText.replace(/\s+/g, ' ')));
    const box = () => t.page.$eval('.chart-plot', (e) => ((r) => ({ x: r.x, y: r.y, w: r.width, h: r.height }))(e.getBoundingClientRect()));
    const shownButtons = () => chart.evaluate((el) => [...el.querySelectorAll('.chart-tools .chart-btn')].filter((b) => b.offsetWidth).map((b) => b.textContent));
    assert.deepEqual(await shownButtons(), ['Lines', 'Bars', 'Numbers', 'Copy', 'Download', 'Full size']);
    // The value box follows the pointer and stays inside the drawing.
    let b = await box();
    await t.page.mouse.move(b.x + (b.w * 6) / 11, b.y + 40);
    assert.equal(await tip(), 'Dec 17 p95 264 ms p50 101 ms');
    await t.page.mouse.move(b.x + b.w - 1, b.y + 40);
    assert.match(await tip(), /^Dec 22 /);
    assert.ok(await t.page.evaluate(() => { const a = document.querySelector('.chart-tip').getBoundingClientRect(); const s = document.querySelector('.chart-stage').getBoundingClientRect(); return a.left >= s.left - 1 && a.right <= s.right + 1 && a.bottom <= s.bottom + 1; }));
    await shot(t, '98-chart-values-dark');
    await t.page.mouse.move(5, 5);
    assert.equal(await tip(), '');
    // A name hides its line; the axis follows, the last one stays.
    await chart.evaluate((el) => el.querySelector('.chart-legend .chart-btn').click());
    assert.equal(await t.page.$$eval('.chart-line', (e) => e.length), 1);
    assert.equal(await t.page.$eval('.chart-legend .chart-btn', (e) => e.getAttribute('aria-pressed')), 'false');
    await chart.evaluate((el) => el.querySelectorAll('.chart-legend .chart-btn')[1].click());
    assert.equal(await t.page.$$eval('.chart-line', (e) => e.length), 1, 'one line always stays');
    await chart.evaluate((el) => el.querySelector('.chart-legend .chart-btn').click());
    // Drag across to zoom, twice; then back.
    b = await box();
    const drag = async (from, to) => { b = await box(); await t.page.mouse.move(b.x + b.w * from, b.y + 60); await t.page.mouse.down(); await t.page.mouse.move(b.x + (b.w * (from + to)) / 2, b.y + 60); await t.page.mouse.move(b.x + b.w * to, b.y + 60); await t.page.mouse.up(); };
    await drag(4 / 11, 8 / 11);
    assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuemax')), '4');
    await drag(0.25, 0.75);
    assert.deepEqual(await t.page.$$eval('.chart-x span', (e) => e.map((s) => s.textContent)), ['Dec 16', 'Dec 17', 'Dec 18']);
    assert.equal((await shownButtons())[0], 'Reset zoom');
    await press('Reset zoom');
    assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuemax')), '11');
    // The same from the keyboard.
    await t.page.focus('.chart-plot');
    await t.page.keyboard.press('Home');
    await t.page.keyboard.press('+');
    assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuemax')), '3');
    assert.ok(await t.page.evaluate(() => document.activeElement.classList.contains('chart-plot')));
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$eval('.chart-plot', (e) => e.getAttribute('aria-valuemax')), '11');
    // Bars, numbers, full size.
    await press('Bars');
    assert.equal(await t.page.$$eval('.chart-column', (e) => e.length), 2);
    b = await box();
    await t.page.mouse.move(b.x + b.w * (3.5 / 12), b.y + 60);
    assert.equal(await tip(), 'Dec 14 p95 441 ms p50 134 ms');
    await press('Full size');
    const full = await chart.evaluate((el) => ((r) => [Math.round(r.width), Math.round(r.height), window.innerWidth, window.innerHeight])(el.getBoundingClientRect()));
    assert.deepEqual(full.slice(0, 2), full.slice(2));
    assert.ok((await box()).h > 400);
    await shot(t, '99-chart-full-dark');
    await t.page.keyboard.press('Escape');
    assert.ok(!(await chart.evaluate((el) => el.classList.contains('full'))));
    await press('Numbers');
    assert.equal(await t.page.$$eval('.chart-table td', (e) => e.length), 24);
    // Save: the chart as it is now, in its own colours, with nothing that could run.
    await press('Lines');
    await press('Download');
    const pick = (label) => t.page.$$eval('.diagram-menu [role="menuitem"]', (els, l) => els.find((e) => e.textContent === l).click(), label);
    await pick('SVG file');
    const saved = await t.page.evaluate(() => window.__posted.filter((m) => m.type === 'saveDrawing').at(-1));
    assert.equal(saved.name, 'api-latency');
    const read = await t.page.evaluate((s) => { const d = new window.DOMParser().parseFromString(s, 'image/svg+xml'); return { bad: !!d.querySelector('parsererror, script'), lines: d.querySelectorAll('path[stroke-width]').length, vars: s.includes('var(') }; }, saved.svg);
    assert.deepEqual(read, { bad: false, lines: 2, vars: false });
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  await test('pictures: what a tool returned shows under the answer, opens, saves and attaches', async () => {
    const t = await open();
    const png = await t.page.evaluate(() => {
      const c = document.createElement('canvas');
      c.width = 600;
      c.height = 360;
      const g = c.getContext('2d');
      const box = (color, x, y, w, h, radius = 8) => ((g.fillStyle = color), g.beginPath(), g.roundRect(x, y, w, h, radius), g.fill());
      const words = (text, x, y, size, color = '#1f2937', weight = 400) => ((g.fillStyle = color), (g.font = `${weight} ${size}px sans-serif`), g.fillText(text, x, y));
      box('#eef2f7', 0, 0, 600, 360, 0);
      box('#1d4ed8', 0, 0, 600, 44, 0);
      words('Acme Notes', 20, 29, 17, '#ffffff', 700);
      box('#ffffff', 160, 72, 280, 256, 12);
      words('Sign in', 184, 112, 22, '#111827', 700);
      words('Email', 184, 142, 13);
      box('#e5e7eb', 184, 150, 232, 34);
      words('sam@example.com', 196, 172, 14);
      words('Password', 184, 208, 13);
      box('#e5e7eb', 184, 216, 232, 34);
      words('••••••••••', 196, 238, 14);
      box('#1d4ed8', 184, 270, 232, 38);
      words('Sign in', 276, 294, 15, '#ffffff', 700);
      return c.toDataURL('image/png');
    });
    const id = `${'a'.repeat(40)}.png`;
    const lost = `${'b'.repeat(40)}.png`;
    const parts = [
      { id: 't1', type: 'tool', tool: 'browser › screenshot', callId: 'c1', status: 'completed', output: '[image]', images: [{ id, mime: 'image/png', bytes: 3000 }, { id: lost, mime: 'image/png', bytes: 3 }] },
      { id: 'p1', type: 'text', text: 'The sign-in page works again. This is how it looks now:' },
    ];
    await t.host({ type: 'state', state: { ...conversation, messages: [reply('', { parts })] } });
    await t.page.waitForFunction(() => window.__posted.filter((m) => m.type === 'toolImage').length === 2);
    assert.equal(await t.page.$('.picture'), null);
    // An address in the answer is not a picture: only data the host has is shown.
    await t.host({ type: 'toolImage', id, dataUrl: 'https://evil.example/x.png' });
    await t.host({ type: 'state', state: base });
    await t.page.reload();
    await t.page.waitForFunction(() => window.__posted.some((m) => m.type === 'ready'));
    await t.host({ type: 'state', state: { ...conversation, messages: [reply('', { parts })] } });
    // The host answers once it is asked, as in VS Code: a picture sent earlier would be missed.
    await t.page.waitForFunction(() => window.__posted.filter((m) => m.type === 'toolImage').length === 2);
    await t.host({ type: 'toolImage', id, dataUrl: png });
    await t.host({ type: 'toolImage', id: lost });
    await t.page.waitForSelector('.picture img');
    assert.match(await t.page.$eval('.picture-gone', (e) => e.textContent), /not kept on this computer/);
    await shot(t, '98-picture-dark');
    await t.page.click('.picture');
    await t.page.waitForSelector('dialog.picture-full[open]');
    assert.equal(await t.page.$eval('.picture-scroll img', (e) => e.naturalWidth), 600);
    const click = (label) => t.page.$$eval('.picture-full button', (els, l) => els.find((e) => e.textContent.trim() === l).click(), label);
    await click('Download');
    assert.deepEqual(await t.posted('saveImage'), [{ type: 'saveImage', id }]);
    await click('Attach to message');
    assert.equal((await t.posted('addAttachment'))[0].attachment.dataUrl, png);
    assert.ok(!t.asked.some((u) => u.includes('evil.example')));
    assert.deepEqual(t.errors, []);
    await t.page.close();
  });

  await test('tokens: the figure each engine shows itself, and OpenHub\'s own requests apart', async () => {
    const usage = { input: 40_000, output: 5000, reasoning: 2100, cacheRead: 290_000, cacheWrite: 0, cost: 0.9 };
    const own = { usage: { input: 900, output: 100, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0.05 }, names: 1, suggestions: 0, asides: 2, comparisons: 0, opinions: 0 };
    const board = async (engine, extra = {}) => {
      const t = await open('dark', 300);
      await t.host({ type: 'state', state: { ...conversation, engine, sessionUsage: { engine, sessionId: 'ses_1', title: 'Refactor the auth middleware', updatedAt: 1, usage, messages: 6, byModel: [], own, ...extra }, messages: [reply('x', { usage, contextTokens: 34_200 })], panel: { name: 'usage', nonce: 77 } } });
      await t.page.waitForSelector('.wf-tabs button');
      await t.page.$$eval('.wf-tabs button', (els) => els.find((e) => e.textContent === 'Session').click());
      await t.page.waitForSelector('.token-board');
      const out = await t.page.$eval('.token-board', (e) => [e.querySelector('.token-what').textContent, e.querySelector('.token-figure').textContent, ...[...e.querySelectorAll('.token-row b')].map((b) => b.textContent)]);
      await shot(t, `99-tokens-${engine}`);
      await t.page.close();
      return out;
    };
    assert.deepEqual(await board('opencode'), ['Context now', '34k', 'new 39k, cached 290k, out 7.0k, $0.85', '1 name, 2 side questions, 1.0k tokens, $0.05']);
    assert.deepEqual((await board('claude-code')).slice(0, 2), ['Session cost', '$0.85']);
    assert.deepEqual((await board('codex')).slice(0, 2), ['Token usage', '46k']);
    assert.deepEqual(await board('direct', { own: undefined, usage: { ...usage, cost: 0 } }), ['Tokens used', '47k', 'new 40k, cached 290k, out 7.1k', 'none']);
  });
}
