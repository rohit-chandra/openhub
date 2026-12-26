#!/usr/bin/env node
// Records the GIFs of the README: the real webview bundle in headless Chrome, driven like the UI
// tests drive it (test/ui/harness.html, its fixtures, posted host messages), with sample content.
//
//   npm run build && node scripts/record-gifs.mjs     # every GIF in docs/images/readme/gifs
//   node scripts/record-gifs.mjs hero dictation       # only these
//   node scripts/record-gifs.mjs hero --out=/tmp/gif  # write elsewhere (also keeps the frames)
//
// Needs Chrome (or CHROME_BIN) and ffmpeg (or FFMPEG_BIN).
//
// Nothing is recorded in real time. The page gets a clock of its own (Date, performance.now,
// timers, animation frames, CSS animations) that moves only when this script moves it, 80 ms per
// picture, so a slow machine gives the same smooth GIF as a fast one.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { base } from '../test/ui/fixtures.mjs';

const root = path.resolve(import.meta.dirname, '..');
const args = process.argv.slice(2);
const outArg = args.find((a) => a.startsWith('--out='))?.slice(6);
const out = outArg ? path.resolve(outArg) : path.join(root, 'docs', 'images', 'readme', 'gifs');
const wanted = args.filter((a) => !a.startsWith('--'));
const ffmpeg = process.env.FFMPEG_BIN ?? 'ffmpeg';
const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME_BIN.');
if (!existsSync(path.join(root, 'dist/webview.js'))) throw new Error('No dist/webview.js. Run "npm run build" first.');
mkdirSync(out, { recursive: true });

/** One picture every 80 ms (12.5 a second, which a GIF can say exactly), made of five 16 ms steps. */
const FRAME = 80;
const STEP = 16;
/** The card is 672 px wide on a 720 px picture. The backdrop is opaque: it has to look right on a light and on a dark page. */
const WIDTH = 720;
const MARGIN = 24;
const BACKDROP = '#2b2f3d';

// ---------------------------------------------------------------------------------------
// The page

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };
const harness = readFileSync(path.join(root, 'test/ui/harness.html'), 'utf8').replace('data-mermaid-src', 'data-visual-src="/dist/visual.js" data-three-src="/dist/visualThree.js" data-mermaid-src');
// Live visuals run in a frame that inherits the chat's own content security policy: use the real one.
const cspSource = /const csp = \[([\s\S]*?)\]\.join/.exec(readFileSync(path.join(root, 'src/ui/chatView.ts'), 'utf8'))[1];
let csp = '';
const server = http.createServer((req, res) => {
  const { pathname } = new URL(req.url, 'http://x');
  if (pathname === '/') return res.writeHead(200, { 'content-type': 'text/html', 'content-security-policy': csp }).end(harness);
  const file = path.join(root, pathname);
  if (!file.startsWith(root) || !existsSync(file)) return res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const origin = `http://127.0.0.1:${server.address().port}`;
csp = [...cspSource.matchAll(/`([^`]+)`/g)].map((m) => m[1].replaceAll('${webview.cspSource}', origin).replaceAll('${nonce}', 'harness')).join('; ');

/** Runs before anything else in the page and in every frame of it: time stands still until `__step`. */
function stoppedClock(startedAt) {
  const RealDate = Date;
  const realFrame = window.requestAnimationFrame.bind(window);
  let now = 0;
  let seq = 1;
  const timers = new Map();
  let frames = new Map();
  Object.defineProperty(window.Performance.prototype, 'now', { value: () => now, configurable: true, writable: true });
  window.Date = class extends RealDate {
    constructor(...a) {
      super(...(a.length ? a : [startedAt + now]));
    }
    static now() {
      return Math.round(startedAt + now);
    }
  };
  const add = (repeat) => (fn, ms = 0, ...a) => {
    const id = seq++;
    const wait = Math.max(repeat ? 1 : 0, Number(ms) || 0);
    timers.set(id, { fn, a, due: now + wait, every: repeat ? wait : 0 });
    return id;
  };
  window.setTimeout = add(false);
  window.setInterval = add(true);
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestAnimationFrame = (fn) => (frames.set(seq, fn), seq++);
  window.cancelAnimationFrame = (id) => void frames.delete(id);
  window.requestIdleCallback = (fn) => window.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 1);
  window.cancelIdleCallback = window.clearTimeout;
  const safely = (fn, a) => {
    try {
      fn(...a);
    } catch (e) {
      console.error(e);
    }
  };
  // CSS animations and transitions are held and moved by hand.
  const held = new WeakSet();
  const hold = () => {
    for (const a of document.getAnimations())
      if (!held.has(a) && a.playState === 'running') {
        a.pause();
        a.currentTime = 0;
        held.add(a);
      }
  };
  const move = (dt) => {
    for (const a of document.getAnimations()) {
      if (!held.has(a) || a.playState !== 'paused') continue;
      const at = Number(a.currentTime ?? 0) + dt;
      if (at >= Number(a.effect.getComputedTiming().endTime)) a.finish();
      else a.currentTime = at;
    }
  };
  // Lets what was posted or promised arrive, and the browser lay out and draw.
  const settle = () => new Promise((r) => realFrame(() => realFrame(r)));
  window.__step = async (dt) => {
    const target = now + dt;
    for (let i = 0; i < 500; i++) {
      let next;
      for (const [id, t] of timers) if (t.due <= target && (!next || t.due < next[1].due)) next = [id, t];
      if (!next) break;
      const [id, t] = next;
      now = Math.max(now, t.due);
      if (t.every) t.due = now + t.every;
      else timers.delete(id);
      safely(t.fn, t.a);
      await Promise.resolve();
    }
    now = target;
    const due = frames;
    frames = new Map();
    for (const fn of due.values()) safely(fn, [now]);
    move(dt);
    await Promise.resolve();
    hold();
  };
  window.__settle = async () => (await settle(), hold(), settle());
}

const browser = await puppeteer.launch({
  executablePath: chrome,
  headless: true,
  args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist', '--disable-features=IsolateSandboxedIframes'],
});

const CURSOR = `<svg xmlns="http://www.w3.org/2000/svg" width="22" height="26" viewBox="0 0 22 26"><path d="M3 2v17.2l4.6-4.1 2.9 6.7 3.3-1.4-2.9-6.6h6.3z" fill="#fff" stroke="#111" stroke-width="1.5" stroke-linejoin="round"/></svg>`;
const ease = (x) => (x < 0.5 ? 4 * x ** 3 : 1 - (-2 * x + 2) ** 3 / 2);

/** A window of the chat with a pointer, recorded picture by picture. */
class Stage {
  /** `captions`: a strip over the chat that names the parts of the story; `caption(i)` lights one up. */
  static async open(name, state, { width = 448, height = 400, captions } = {}) {
    const s = new Stage();
    Object.assign(s, { name, width, height, count: 0, at: { x: width * 0.72, y: height * 0.55 }, dir: mkdtempSync(path.join(tmpdir(), `gif-${name}-`)) });
    s.page = await browser.newPage();
    s.scale = (WIDTH - 2 * MARGIN) / width;
    await s.page.setViewport({ width, height, deviceScaleFactor: s.scale });
    s.errors = [];
    s.page.on('pageerror', (e) => s.errors.push(String(e)));
    s.page.on('console', (m) => m.type() === 'error' && s.errors.push(m.text()));
    await s.page.evaluateOnNewDocument(stoppedClock, Date.now());
    await s.page.goto(`${origin}/?theme=dark`);
    await s.page.addStyleTag({ content: '#demo-cursor{position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;filter:drop-shadow(0 1px 2px rgba(0,0,0,.5))}#demo-ring{position:fixed;z-index:2147483646;pointer-events:none;border-radius:50%;border:2px solid #fff;opacity:0}textarea{caret-color:transparent!important}' });
    await s.page.evaluate((svg) => {
      const c = Object.assign(document.createElement('div'), { id: 'demo-cursor', innerHTML: svg });
      document.documentElement.append(c, Object.assign(document.createElement('div'), { id: 'demo-ring' }));
    }, CURSOR);
    if (captions) {
      await s.page.addStyleTag({ content: '#demo-steps{position:fixed;inset:0 0 auto 0;height:46px;z-index:5;display:flex;align-items:center;gap:6px;padding:0 10px;background:#23273a;font:600 11.5px/1.15 var(--vscode-font-family,sans-serif)}#demo-steps div{flex:1;display:flex;align-items:center;gap:6px;color:#8d93ab;transition:color .3s}#demo-steps b{flex:none;width:19px;height:19px;border-radius:50%;display:grid;place-items:center;background:#363c55;transition:background .3s,color .3s}#demo-steps .on{color:#fff}#demo-steps .on b{background:#d97757;color:#fff}#demo-steps .done b{background:#4c8f6b;color:#fff}#root{position:fixed!important;inset:46px 0 0 0!important;height:auto!important}' });
      await s.page.evaluate((names) => document.documentElement.append(Object.assign(document.createElement('div'), { id: 'demo-steps', innerHTML: names.map((n, i) => `<div><b>${i + 1}</b><span>${n}</span></div>`).join('') })), captions);
      await s.caption(0);
    }
    await s.host({ type: 'state', state });
    await s.draw();
    // Off the record: the companion's bundle loads, entry animations end.
    await s.skip(3000);
    await s.page.waitForFunction(() => document.querySelector('canvas.oki')?.dataset.renderer === 'webgl', { timeout: 20000, polling: 200 }).catch(() => undefined);
    await s.skip(2500);
    return s;
  }
  caption(at) {
    return this.page.evaluate((at) => document.querySelectorAll('#demo-steps div').forEach((d, i) => (d.className = i === at ? 'on' : i < at ? 'done' : '')), at);
  }
  host(m) {
    return this.page.evaluate((msg) => window.__host(msg), m);
  }
  patch(patch) {
    return this.host({ type: 'patch', patch });
  }
  event(event) {
    return this.host({ type: 'event', event });
  }
  /** Move every clock on by one picture. */
  async advance() {
    const frames = this.page.frames();
    for (let i = 0; i < FRAME / STEP; i++) for (const f of frames) await f.evaluate((dt) => window.__step?.(dt), STEP).catch(() => undefined);
    for (const f of frames) await f.evaluate(() => window.__settle?.()).catch(() => undefined);
  }
  async skip(ms) {
    for (let t = 0; t < ms; t += FRAME) await this.advance();
  }
  async draw() {
    const ring = this.ring === undefined ? 0 : this.ring++;
    if (this.ring > 5) this.ring = undefined;
    await this.page.evaluate(
      ({ x, y, ring }) => {
        document.getElementById('demo-cursor').style.transform = `translate(${x - 3}px,${y - 2}px)`;
        const r = 5 + ring * 4;
        Object.assign(document.getElementById('demo-ring').style, { left: `${x - r}px`, top: `${y - r}px`, width: `${2 * r}px`, height: `${2 * r}px`, boxSizing: 'border-box', opacity: ring ? String(0.9 - ring * 0.16) : '0' });
      },
      { ...this.at, ring },
    );
  }
  /** Record `n` pictures; `each(i)` runs before each of them. */
  async frames(n, each) {
    for (let i = 0; i < n; i++) {
      await each?.(i, n);
      await this.draw();
      await this.advance();
      await this.page.screenshot({ path: path.join(this.dir, `${String(this.count++).padStart(4, '0')}.png`), optimizeForSpeed: true });
    }
  }
  wait(ms) {
    return this.frames(Math.round(ms / FRAME));
  }
  /** Where the middle of an element is; `find` picks one by its text. */
  async spot(sel, find) {
    const p = await this.page.evaluate(
      (sel, find) => {
        const el = [...document.querySelectorAll(sel)].find((e) => !find || e.textContent.includes(find));
        if (!el) return undefined;
        const r = el.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
      },
      sel,
      find,
    );
    if (!p) throw new Error(`${this.name}: nothing matches ${sel} ${find ?? ''}`);
    return p;
  }
  async moveTo(to, ms = 560) {
    const from = this.at;
    await this.frames(Math.round(ms / FRAME), async (i, n) => {
      const k = ease((i + 1) / n);
      this.at = { x: from.x + (to.x - from.x) * k, y: from.y + (to.y - from.y) * k };
      await this.page.mouse.move(this.at.x, this.at.y);
    });
  }
  async click(sel, find, ms) {
    await this.moveTo(await this.spot(sel, find), ms);
    // It may have moved meanwhile (a list that opened, a hover).
    this.at = await this.spot(sel, find);
    await this.page.mouse.move(this.at.x, this.at.y);
    this.ring = 0;
    await this.page.mouse.down();
    await this.page.mouse.up();
    await this.frames(2);
  }
  /** Type into the message box, a few letters per picture. */
  async type(text, perFrame = 3) {
    await this.page.focus('.input-box textarea');
    await this.frames(Math.ceil(text.length / perFrame), (i) => this.page.keyboard.type(text.slice(i * perFrame, (i + 1) * perFrame)));
  }
  posted(type) {
    return this.page.evaluate((t) => window.__posted.filter((m) => m.type === t), type);
  }

  async finish() {
    const count = this.count;
    if (this.errors.length) console.warn(`${this.name}: ${this.errors.slice(0, 3).join(' | ')}`);
    await this.page.close();
    const w = WIDTH - 2 * MARGIN;
    const h = Math.round(this.height * this.scale);
    const mask = path.join(this.dir, 'card.png');
    await drawCard(mask, w, h);
    const gif = path.join(out, `${this.name}.gif`);
    const fps = 1000 / FRAME;
    // The last pictures fade into the first one, so the loop has no jump.
    const fade = 0.32;
    const end = (count / fps - fade).toFixed(3);
    const compose = [
      `[0:v]setpts=PTS-STARTPTS,format=rgb24[run]`,
      `[1:v]format=rgb24,trim=duration=${fade + 0.04}[first]`,
      `[run][first]xfade=transition=fade:duration=${fade}:offset=${end},pad=${WIDTH}:${h + 2 * MARGIN}:${MARGIN}:${MARGIN}:${BACKDROP}[padded]`,
      `[padded][2:v]overlay=0:0:format=rgb,fps=${fps}`,
    ].join(';');
    const input = ['-framerate', String(fps), '-i', path.join(this.dir, '%04d.png'), '-loop', '1', '-framerate', String(fps), '-t', '1', '-i', path.join(this.dir, '0000.png'), '-i', mask];
    const palette = path.join(this.dir, 'palette.png');
    run(['-y', ...input, '-filter_complex', `${compose},palettegen=max_colors=${this.colors ?? 200}:stats_mode=full`, palette]);
    run(['-y', ...input, '-i', palette, '-filter_complex', `${compose}[v];[v][3:v]paletteuse=dither=${this.dither ?? 'none'}:diff_mode=rectangle`, '-loop', '0', gif]);
    console.log(`${this.name}.gif  ${WIDTH} × ${h + 2 * MARGIN}  ${count} pictures, ${(count / fps).toFixed(1)} s  ${(statSync(gif).size / 1e6).toFixed(2)} MB`);
    if (outArg) console.log(`  frames in ${this.dir}`);
    else rmSync(this.dir, { recursive: true, force: true });
  }
}

function run(a) {
  const r = spawnSync(ffmpeg, ['-loglevel', 'error', ...a], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.error ?? r.stderr}`);
}

/** The backdrop with a rounded window in it, laid over the pictures. */
async function drawCard(file, w, h) {
  const page = await browser.newPage();
  await page.setViewport({ width: WIDTH, height: h + 2 * MARGIN, deviceScaleFactor: 1 });
  await page.setContent(`<style>body{margin:0;overflow:hidden}div{position:absolute;left:${MARGIN}px;top:${MARGIN}px;width:${w}px;height:${h}px;border-radius:20px;box-shadow:0 0 0 1px #454a5c,0 0 0 200px ${BACKDROP}}</style><div></div>`);
  await page.screenshot({ path: file, omitBackground: true });
  await page.close();
}

// ---------------------------------------------------------------------------------------
// What is shown

const now = Date.now();
const SES = 'ses_1';
const models = {
  sonnet: { providerId: 'claude-code', modelId: 'claude-sonnet-5-5', name: 'Sonnet 5.5', contextWindow: 1000000 },
  opus: { providerId: 'claude-code', modelId: 'claude-opus-5-5', name: 'Opus 5.5', contextWindow: 1000000 },
  haiku: { providerId: 'claude-code', modelId: 'claude-haiku-5-5', name: 'Haiku 5.5', contextWindow: 200000 },
  astra: { providerId: 'codex', modelId: 'gpt-6.2-astra', name: 'GPT-6.2 Astra', contextWindow: 400000 },
  sol: { providerId: 'codex', modelId: 'gpt-6.2-sol', name: 'GPT-6.2 Sol', contextWindow: 400000 },
  terra: { providerId: 'codex', modelId: 'gpt-6.1-terra', name: 'GPT-6.1 Terra', contextWindow: 400000 },
};
const id = ({ providerId, modelId }) => ({ providerId, modelId });
const claude = {
  ...base,
  engine: 'claude-code',
  engines: [
    { engine: 'opencode', state: 'ready', version: '1.19.6' },
    { engine: 'direct', state: 'ready' },
    { engine: 'claude-code', state: 'ready', version: '2.1.354' },
    { engine: 'codex', state: 'ready', version: '0.179.0' },
    { engine: 'vscode-lm', state: 'ready' },
  ],
  capabilities: { ...base.capabilities, agents: false, share: false, providerAuth: false, remoteSessions: false },
  agents: [],
  agent: undefined,
  providers: [{ id: 'claude-code', name: 'Claude Code', connected: true, signIn: 'Claude Max', models: [models.sonnet, models.opus, models.haiku] }],
  model: id(models.sonnet),
  mcp: [],
};
const codex = { engine: 'codex', providers: [{ id: 'codex', name: 'Codex', connected: true, signIn: 'ChatGPT Plus', models: [models.astra, models.sol, models.terra] }], model: id(models.astra) };
const session = (title) => ({ sessionId: SES, sessions: [{ id: SES, engine: 'claude-code', title, createdAt: now - 600_000, updatedAt: now - 60_000 }] });
const recent = [
  { id: 'r1', engine: 'claude-code', title: 'Speed up the build', createdAt: now - 7200_000, updatedAt: now - 3600_000 },
  { id: 'r2', engine: 'codex', title: 'Fix the flaky checkout test', createdAt: now - 90000_000, updatedAt: now - 86400_000 },
  { id: 'r3', engine: 'opencode', title: 'Dark mode for the settings page', createdAt: now - 180000_000, updatedAt: now - 172800_000 },
];
const user = (mid, text, ago = 0) => ({ id: mid, sessionId: SES, role: 'user', createdAt: Date.now() - ago, parts: [{ id: `${mid}p`, type: 'text', text }] });
const answer = (mid, text, ago, extra = {}) => ({ id: mid, sessionId: SES, role: 'assistant', createdAt: now - ago, completedAt: now - ago + 9000, model: id(models.sonnet), parts: [{ id: `${mid}p`, type: 'text', text }], ...extra });
const started = (mid) => ({ id: mid, sessionId: SES, role: 'assistant', createdAt: Date.now(), model: id(models.sonnet), parts: [] });

/** A reply written piece by piece, as the engine sends it. */
async function write(s, messageId, partId, text, perFrame) {
  await s.event({ type: 'part.updated', sessionId: SES, messageId, part: { id: partId, type: 'text', text: '' } });
  await s.frames(Math.ceil(text.length / perFrame), (i) => s.event({ type: 'part.delta', sessionId: SES, messageId, partId, delta: text.slice(i * perFrame, (i + 1) * perFrame) }));
}
/** Type a message and press Send; the host answers with the message and a busy session. */
async function ask(s, text, messages = [], perFrame = 3) {
  await s.click('.input-box textarea', undefined, 400);
  await s.type(text, perFrame);
  await s.click('.input-box .send', undefined, 480);
  await s.patch({ activity: 'busy', messages: [...messages, user('ask', text), started('live')] });
}
const SCENES = {
  async hero() {
    const s = await Stage.open('hero', { ...claude, sessions: recent }, { width: 520, height: 420 });
    await s.wait(300);
    await ask(s, 'Retry failed uploads, and add a test');
    await s.patch({ sessionId: SES, sessions: [...session('Retry failed uploads').sessions, ...recent] });
    const tool = (tid, name, title, input, status, extra = {}) => s.event({ type: 'part.updated', sessionId: SES, messageId: 'live', part: { id: tid, type: 'tool', tool: name, callId: `c_${tid}`, status, title, input, ...extra } });
    const step = async (tid, name, title, input, ms, output) => {
      await tool(tid, name, title, input, 'running', { startedAt: Date.now() });
      await s.wait(ms);
      await tool(tid, name, title, input, 'completed', { output, startedAt: Date.now() - ms, endedAt: Date.now() });
    };
    await s.moveTo({ x: 474, y: 210 }, 320);
    await step('h1', 'Read', 'src/upload.ts', { file_path: '/work/app/src/upload.ts' }, 560, 'export async function upload(file: File) {');
    await step('h2', 'Edit', 'src/upload.ts', { file_path: '/work/app/src/upload.ts', old_string: 'await send(file);', new_string: 'await retry(() => send(file), { times: 3 });' }, 560, 'Edited.');
    await step('h3', 'Bash', 'npm test', { command: 'npm test -- upload', description: 'Run the upload tests' }, 880, 'Tests  6 passed (6)');
    await write(s, 'live', 'ht', 'Failed uploads now **try up to three times**, waiting longer each time.\n\n- A `4xx` answer is not retried: the file would fail again.\n- Cancelling stops the next try.\n\nAll 6 upload tests pass.', 9);
    await s.wait(320);
    await s.event({ type: 'message.updated', infoOnly: true, message: { ...started('live'), completedAt: Date.now() } });
    await s.patch({ activity: 'idle', changes: { turns: [{ turnId: 'ask', files: [{ path: 'src/upload.ts', status: 'M', added: 24, removed: 3 }, { path: 'test/upload.test.ts', status: 'M', added: 31, removed: 0 }], review: {}, at: Date.now() }], session: [] } });
    await s.wait(2000);
    await s.finish();
  },

  /** One rule, from a correction to a command that no longer runs. Every state here is one the controller sends. */
  async learns() {
    const RULE = 'Use pnpm, never npm';
    const memory = (run, over = {}) => ({ id: 'pm', text: RULE, all: false, from: 'said', at: now, always: true, here: true, run: { never: 'npm', ...run }, ...over });
    const aids = (lessons) => ({ aids: { ...base.aids, lessons: { ...base.aids.lessons, ...lessons } } });
    const at = (engine) => ({ engine, sessionId: SES });
    const chip = (m) => ({ ...m, parts: [...m.parts, { id: 'chip', type: 'file', filename: '1 memory', mime: 'text/plain' }] });
    const step = async (s, tid, command, ms, over) => {
      const part = { id: tid, type: 'tool', tool: 'Bash', callId: tid, title: command, input: { command } };
      await s.event({ type: 'part.updated', sessionId: SES, messageId: 'live', part: { ...part, status: 'running', startedAt: Date.now() } });
      await s.wait(ms);
      await s.event({ type: 'part.updated', sessionId: SES, messageId: 'live', part: { ...part, status: 'completed', output: 'Done', startedAt: Date.now() - ms, endedAt: Date.now(), ...over } });
    };
    const done = async (s, text) => {
      await write(s, 'live', 'lt', text, 8);
      await s.event({ type: 'message.updated', infoOnly: true, message: { ...started('live'), completedAt: Date.now() } });
      await s.patch({ activity: 'idle' });
    };
    const before = [user('u1', 'Check the dates in the form', 90_000), answer('a1', 'Done. I added `zod` with `npm install zod`.', 80_000)];
    const s = await Stage.open('learns', { ...claude, ...session('Form checks'), messages: before }, { width: 520, height: 446, captions: ['You correct it once', 'Every agent knows it', 'It notices a slip', 'It stops the next one'] });

    await s.wait(500);
    await ask(s, 'No, we use pnpm here. Never npm.', before, 2);
    await s.wait(300);
    await done(s, 'Understood. I took the npm lockfile out and added `zod` with pnpm.');
    await s.wait(300);
    await s.patch(aids({ offer: { ...at('claude-code'), text: RULE, from: 'said', always: true, never: 'npm' } }));
    await s.wait(700);
    await s.click('[data-lesson="offer"] .btn.primary');
    if ((await s.posted('aids')).at(-1)?.action.kind !== 'lessonSave') throw new Error('nothing was saved');
    await s.patch(aids({ list: [memory()], saved: { ...at('claude-code'), id: 'pm', all: false } }));
    await s.wait(1300);

    // Another engine, another chat: it goes along by itself.
    await s.caption(1);
    await s.patch({ ...codex, sessionId: undefined, sessions: [], messages: [], ...aids({ list: [memory({}, { here: false })] }), guard: { ...base.guard, codexInfoSeen: [''] } });
    await s.wait(500);
    await ask(s, 'Add a date picker', [], 3);
    await s.patch({ sessionId: SES, sessions: [{ id: SES, engine: 'codex', title: 'Date picker', createdAt: now, updatedAt: now }], messages: [chip(user('ask', 'Add a date picker')), started('live')], ...aids({ list: [memory()] }) });
    await step(s, 'c1', 'pnpm add react-day-picker', 700);
    await done(s, 'The form has a date picker now, added with pnpm.');
    await s.wait(1100);

    // A slip, days later.
    await s.caption(2);
    await s.patch({ messages: [chip(user('ask', 'Update the packages')), started('live')], sessions: [{ id: SES, engine: 'codex', title: 'Update packages', createdAt: now, updatedAt: now }], activity: 'busy' });
    await step(s, 'c2', 'npm update', 600);
    await done(s, 'All packages are up to date.');
    await s.patch(aids({ list: [memory({ met: 3, right: 2 })], met: { ...at('codex'), id: 'pm', text: RULE, command: 'npm update', kind: 'broke', times: 1 } }));
    await s.wait(900);
    await s.click('[data-rule="broke"] .btn');
    await s.patch({ activity: 'busy', messages: [chip(user('ask', 'Update the packages')), answer('a2', 'All packages are up to date.', 5000), user('note', `[OpenHub] Broke your rule: ${RULE}\n\nSet right what it did, and keep to the rule.`), started('live')], ...aids({ list: [memory({ met: 3, right: 3 })] }) });
    await step(s, 'c3', 'pnpm update', 500);
    await done(s, 'Set right: updated again with pnpm.');
    await s.patch(aids({ list: [memory({ met: 3, right: 3 })], met: { ...at('codex'), id: 'pm', text: RULE, command: 'npm', kind: 'ask', times: 3 } }));
    await s.wait(1100);
    await s.click('[data-rule="ask"] .btn.primary');
    await s.patch(aids({ list: [memory({ met: 3, right: 3, stop: true })] }));
    await s.wait(300);

    // From now on it does not run, whichever agent tries.
    await s.caption(3);
    const { engine, providers, model } = claude;
    await s.patch({ engine, providers, model, messages: [chip(user('ask', 'Add zod to the API too')), started('live')], sessions: [{ id: SES, engine, title: 'zod in the API', createdAt: now, updatedAt: now }], activity: 'busy' });
    await step(s, 'c4', 'npm install zod', 400, { status: 'error', output: undefined, error: `The user's rule stopped this command: "${RULE}". \`npm install zod\` was not run.` });
    await s.patch(aids({ list: [memory({ met: 4, right: 3, stop: true })], met: { ...at('claude-code'), id: 'pm', text: RULE, command: 'npm install zod', kind: 'stopped', times: 1 } }));
    await s.wait(500);
    await step(s, 'c5', 'pnpm add zod', 500);
    await done(s, 'The API has `zod` now, added with pnpm.');
    await s.wait(2300);
    await s.finish();
  },

  async engines() {
    // An engine opens on its own new session, so this starts from one.
    const of = (engine) => ({ sessions: recent.filter((x) => x.engine === engine), otherSessions: recent.filter((x) => x.engine !== engine) });
    const s = await Stage.open('engines', { ...claude, ...of('claude-code') }, { height: 420 });
    await s.wait(500);
    await s.click('.model-chip');
    await s.wait(720);
    await s.click('.engine-switch');
    await s.wait(880);
    await s.click('.model-pop .engine-item', 'Codex', 480);
    await s.patch({ ...codex, ...of('codex'), guard: { ...base.guard, codexInfoSeen: [''] } });
    await s.wait(960);
    await s.click('.model-pop .model-row', 'GPT-6.2 Sol', 400);
    await s.patch({ model: id(models.sol) });
    await s.wait(400);
    await s.moveTo({ x: 330, y: 215 }, 400);
    await s.wait(2000);
    await s.finish();
  },

  async visual() {
    const s = await Stage.open('visual', { ...claude, ...session('Planetary gears'), messages: [user('u1', 'Show me how a planetary gear works in 3D', 20_000), started('live')], activity: 'busy' }, { height: 540 });
    const intro = 'The yellow gear turns the three orange ones, which roll around it inside the blue ring:\n\n';
    await write(s, 'live', 'vt', intro, 10);
    await s.event({ type: 'part.updated', sessionId: SES, messageId: 'live', part: { id: 'vt', type: 'text', text: `${intro}\`\`\`openhub-visual\n${GEARS}\n\`\`\`\n` } });
    await s.event({ type: 'message.updated', infoOnly: true, message: { ...started('live'), completedAt: Date.now() } });
    await s.patch({ activity: 'idle' });
    // The visual's bundle and three.js load off the record.
    for (let i = 0; i < 100 && !(await s.page.$('.visual iframe')); i++) await s.advance();
    await s.skip(1500);
    s.dither = 'bayer:bayer_scale=4';
    await s.wait(1100);
    const view = await s.spot('.visual iframe');
    await s.moveTo({ x: view.x + 70, y: view.y - 20 }, 480);
    s.ring = 0;
    await s.page.mouse.down();
    await s.moveTo({ x: view.x - 110, y: view.y - 38 }, 1400);
    await s.page.mouse.up();
    await s.wait(500);
    await s.click('.visual-toggle');
    await s.wait(800);
    await s.click('.visual-toggle', undefined, 160);
    await s.wait(1300);
    await s.finish();
  },

  async 'second-opinion'() {
    const tools = (o) => ({ ...base.replyTools, opinions: [{ id: 'o1', engine: 'claude-code', sessionId: SES, turnId: 'u1', status: 'ready', tokens: 12_100, ...o }] });
    const messages = [user('u1', 'Retry failed uploads, and add a test', 90_000), answer('a1', 'Failed uploads now try up to three times. All 6 upload tests pass.', 80_000)];
    const changes = { turns: [{ turnId: 'u1', files: [{ path: 'src/upload.ts', status: 'M', added: 24, removed: 3 }, { path: 'test/upload.test.ts', status: 'M', added: 31, removed: 0 }], review: {}, at: now }], session: [] };
    const s = await Stage.open('second-opinion', { ...claude, ...session('Retry failed uploads'), messages, changes, replyTools: tools({}) }, { height: 440 });
    await s.wait(600);
    await s.click('.opinion-row .btn');
    await s.patch({ replyTools: tools({ status: 'running' }) });
    await s.wait(1200);
    const findings = [
      { title: 'A cancelled upload still retries', why: 'The signal is never checked before the next try.', file: 'src/upload.ts', line: 48 },
      { title: 'The wait has no upper limit', why: 'It doubles each time.', file: 'src/upload.ts', line: 31 },
    ];
    await s.patch({ replyTools: tools({ status: 'done', findings, model: 'Claude Sonnet 5.5', used: 12_800 }) });
    await s.wait(1500);
    // Everything is ticked to begin with; the second one can wait.
    await s.page.evaluate(() => document.querySelectorAll('.opinion-list input')[1].setAttribute('data-demo', ''));
    await s.click('[data-demo]', undefined, 560);
    await s.wait(640);
    await s.click('.opinion .btn.primary');
    const pick = (await s.posted('replyTools')).at(-1);
    if (pick?.action.kind !== 'opinionFix') throw new Error('the fix was not asked for');
    const fix = 'A second review of your last changes found this. Check it against the code, and fix what is right:\n\n1. A cancelled upload still retries (src/upload.ts, line 48): The signal is never checked before the next try.';
    await s.patch({ activity: 'busy', messages: [...messages, user('u2', fix), started('live')], replyTools: tools({ status: 'done', findings, model: 'Claude Sonnet 5.5', used: 12_800, sent: 1 }) });
    await s.wait(1900);
    await s.finish();
  },

  async 'slow-replies'() {
    const prompt = {
      engine: 'claude-code',
      measurable: [],
      first: { tokens: 94_000, at: now, off: { mcp: [], skills: false } },
      parts: [
        { id: 'mcp:jira', kind: 'mcp', name: 'jira', detail: '84 tools', tokens: 48_000, off: false, timing: 'next' },
        { id: 'mcp:github', kind: 'mcp', name: 'github', detail: '61 tools', tokens: 31_000, off: false, timing: 'next' },
        { id: 'file:/work/app/AGENTS.md', kind: 'file', name: 'AGENTS.md', detail: 'this project', tokens: 9_000, path: '/work/app/AGENTS.md' },
      ],
    };
    const engine = { engine: 'opencode', providers: base.providers, model: base.model };
    const s = await Stage.open('slow-replies', { ...claude, ...engine, replyTools: { ...base.replyTools, prompt: { ...prompt, engine: 'opencode' } }, panel: { name: 'promptSize', nonce: 1 } }, { height: 500 });
    await s.wait(1000);
    await s.click('[data-part="mcp:jira"] .switch');
    await s.wait(1000);
    await s.click('[data-part="mcp:github"] .switch');
    await s.wait(1100);
    await s.click('.ps-apply');
    // The servers are off for this project now; the sheet shows what the host read again.
    await s.patch({ replyTools: { ...base.replyTools, prompt: { ...prompt, engine: 'opencode', parts: prompt.parts.map((p) => (p.kind === 'mcp' ? { ...p, off: true } : p)) } } });
    await s.wait(1700);
    await s.finish();
  },

  async fork() {
    const first = [user('u1', 'Add a dark mode switch to the settings page', 300_000), answer('a1', 'The switch is on the settings page and follows the system until you change it.', 290_000)];
    const text = 'Now store the choice in a cookie';
    const messages = [...first, user('u2', text, 100_000), answer('a2', 'The choice is in a cookie named `theme`, kept for a year.', 90_000)];
    const s = await Stage.open('fork', { ...claude, ...session('Dark mode'), messages }, { height: 580 });
    await s.wait(500);
    const bubble = await s.spot('.msg.user .bubble', text);
    await s.moveTo(bubble);
    await s.wait(300);
    // The button belongs to the message under the pointer.
    await s.page.evaluate((t) => [...document.querySelectorAll('.msg.user')].find((m) => m.textContent.includes(t)).querySelector('.rewind-btn').setAttribute('data-demo', ''), text);
    await s.click('[data-demo]', undefined, 400);
    await s.wait(1500);
    await s.click('.rewind-menu button.menu-item', 'Fork session from here');
    const fork = { id: 'ses_2', engine: 'claude-code', title: 'Dark mode (fork)', createdAt: now, updatedAt: now };
    await s.patch({ sessionId: 'ses_2', sessions: [fork, ...session('Dark mode').sessions], messages: first.map((m) => ({ ...m, sessionId: 'ses_2' })), companionCue: { kind: 'rewind', nonce: 1 }, notice: undefined });
    await s.host({ type: 'insertText', text });
    await s.wait(1000);
    await s.page.keyboard.press('End');
    await s.type(', and in the user profile', 2);
    await s.wait(1500);
    await s.finish();
  },

  async dictation() {
    const status = { version: '0.2.1', platform: 'win32', arch: 'x64', supported: true, mic: 'ok', warm: true, models: [{ id: 'nemotron-multi', name: 'Nemotron · all languages', languages: ['*'], sizeBytes: 475_000_000, installed: true, licence: { name: 'OpenMDW License Agreement 1.1', url: 'https://example.com' } }] };
    const ready = { ...base.dictation, addon: 'present', status };
    const messages = [user('u1', 'Why do the checkout tests fail?', 90_000), answer('a1', 'Two of them compare prices as text, so `9.90` and `9.9` are not equal.', 80_000)];
    const s = await Stage.open('dictation', { ...claude, ...session('Checkout tests'), messages, dictation: ready }, { width: 520, height: 380 });
    await s.wait(400);
    await s.click('.mic-btn');
    await s.patch({ dictation: { ...ready, recording: { sessionId: 'r1', startedAt: await s.page.evaluate(() => Date.now()), source: 'local', model: 'nemotron-multi' } } });
    const voice = (event) => s.host({ type: 'voice', event: { sessionId: 'r1', ...event } });
    const words = 'Compare them as numbers instead, and add a test for prices without cents'.split(' ');
    const loud = (i) => 0.5 + 0.4 * Math.sin(i * 0.9) * Math.sin(i * 0.37 + 1);
    await s.frames(6, (i) => voice({ type: 'level', value: 0.1 + i * 0.05 }));
    let said = 0;
    await s.frames(words.length * 5, async (i) => {
      await voice({ type: 'level', value: Math.max(0.12, loud(i)) });
      if (i % 5 !== 4) return;
      said++;
      // Words that may still change are grey. A final text is everything said so far.
      const sure = Math.floor(said / 5) * 5;
      if (said === sure || said === words.length) await voice({ type: 'final', text: words.slice(0, said).join(' ') });
      else await voice({ type: 'partial', text: words.slice(sure, said).join(' ') });
    });
    await s.frames(6, () => voice({ type: 'level', value: 0.05 }));
    await s.click('.dict-stop', undefined, 160);
    await voice({ type: 'stopped', reason: 'user' });
    await s.patch({ dictation: ready });
    await s.wait(1300);
    await s.finish();
  },
};

/** The sample visual: the code a model could write for the question in the scene. */
const GEARS = String.raw`<style>body{margin:0}canvas{display:block;width:100%;height:270px;cursor:grab}</style>
<canvas id="c"></canvas>
<script>
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(36, 1, 0.1, 100);
camera.up.set(0, 0, 1);
camera.position.set(0, -6.4, 8.4);
const controls = new THREE.OrbitControls(camera, canvas);
controls.enableZoom = false;
scene.add(new THREE.HemisphereLight(0xffffff, 0x445566, 2.2));
const sun = new THREE.DirectionalLight(0xffffff, 2.4);
sun.position.set(4, -3, 8);
scene.add(sun);
const MODULE = 0.15;
function outline(shape, teeth, inner) {
  const r = teeth * MODULE / 2;
  const root = r + (inner ? 1 : -1) * MODULE * 1.15;
  const tip = r + (inner ? -1 : 1) * MODULE * 0.9;
  for (let i = 0; i < teeth; i++) {
    const at = (k, d) => { const a = (i + k) / teeth * Math.PI * 2; return [Math.cos(a) * d, Math.sin(a) * d]; };
    const points = [at(-0.27, root), at(-0.13, tip), at(0.13, tip), at(0.27, root)];
    points.forEach((p, j) => (i === 0 && j === 0 ? shape.moveTo(p[0], p[1]) : shape.lineTo(p[0], p[1])));
  }
  shape.closePath();
}
function gear(teeth, color, ring) {
  const shape = new THREE.Shape();
  if (ring) shape.absarc(0, 0, ring, 0, Math.PI * 2);
  else outline(shape, teeth, false);
  const hole = new THREE.Path();
  if (ring) outline(hole, teeth, true);
  else hole.absarc(0, 0, teeth * MODULE * 0.17, 0, Math.PI * 2);
  shape.holes.push(hole);
  const g = new THREE.ExtrudeGeometry(shape, { depth: 0.5, bevelEnabled: true, bevelSize: 0.02, bevelThickness: 0.03, bevelSegments: 1, curveSegments: 40 });
  const mesh = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color, roughness: 0.45, metalness: 0.15 }));
  scene.add(mesh);
  return mesh;
}
const SUN = 12, PLANET = 12, RING = 36;
const middle = gear(SUN, 0xe8b34b);
const outer = gear(RING, 0x5b6b8c, 3.15);
outer.rotation.z = Math.PI / RING;
const planets = [0, 1, 2].map(() => gear(PLANET, 0xd97757));
function draw(ms) {
  const width = canvas.clientWidth, height = canvas.clientHeight;
  renderer.setPixelRatio(devicePixelRatio);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  controls.update();
  const arm = ms / 1000 * 0.35;
  middle.rotation.z = arm * (1 + RING / SUN);
  planets.forEach((p, i) => {
    const a = arm + i / 3 * Math.PI * 2;
    const r = (SUN + PLANET) * MODULE / 2;
    p.position.set(Math.cos(a) * r, Math.sin(a) * r, 0);
    p.rotation.z = arm * (1 - RING / PLANET) + Math.PI / PLANET;
  });
  renderer.render(scene, camera);
  requestAnimationFrame(draw);
}
requestAnimationFrame(draw);
</script>`;

for (const name of wanted) if (!SCENES[name]) throw new Error(`No GIF is called ${name}. There are: ${Object.keys(SCENES).join(', ')}`);
try {
  for (const [name, scene] of Object.entries(SCENES)) if (!wanted.length || wanted.includes(name)) await scene();
} finally {
  await browser.close();
  server.close();
}
