#!/usr/bin/env node
// Draws the README's own pictures from docs/diagrams/*.html to docs/images/readme:
//
//   hero.png   five Agent Smiths, one in each engine's colour, on one message box
//   loop.png   how OpenHub learns, as the ring of its logo
//   smith.png  Agent Smith's outfits
//   speed.png  what got faster, before and after
//
//   npm run build && npm run panels           # all of them
//   npm run panels -- hero --out=/tmp         # one, somewhere else, to look first
//
// Nothing in them is drawn by hand that the app draws itself: <img data-smith> is the real 3D companion
// (accent, mood, work, outfit, play + at in ms), <img data-composer> the real message box. Needs Chrome (or CHROME_BIN).
import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import { base } from '../test/ui/fixtures.mjs';

const PANELS = { hero: 1180, loop: 1060, smith: 560, speed: 940 };
const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME_BIN.');
const root = path.resolve(import.meta.dirname, '..');
if (!existsSync(path.join(root, 'dist', 'avatar.js'))) throw new Error('No dist/avatar.js. Run "npm run build" first.');
const args = process.argv.slice(2);
const out = args.find((a) => a.startsWith('--out='))?.slice(6) ?? path.join(root, 'docs', 'images', 'readme');
const wanted = args.filter((a) => !a.startsWith('--'));

const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
const server = http.createServer((req, res) => {
  const file = path.join(root, path.normalize(decodeURIComponent(new URL(req.url, 'http://x').pathname)));
  if (!file.startsWith(root) || !existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': types[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await puppeteer.launch({ executablePath: chrome, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const picture = async (page, o) => `data:image/png;base64,${await page.screenshot({ encoding: 'base64', omitBackground: true, ...o })}`;

/** Agent Smith as he is in the chat, 640 px high on nothing. */
async function smiths(all) {
  const page = await browser.newPage();
  await page.setViewport({ width: 640, height: 400, deviceScaleFactor: 1.6 });
  await page.goto(`${origin}/test/ui/acts.html?size=400`);
  await page.waitForFunction(() => window.OkiAvatar?.acts);
  await page.addStyleTag({ content: 'html,body{background:transparent!important}.box{height:400px!important}' });
  const shots = [];
  for (const o of all) {
    await page.evaluate((o) => window.__fresh({ accent: o.accent, mood: o.mood, work: o.work }), o);
    await page.evaluate(() => window.__settle());
    await page.evaluate((o) => {
      const run = (ms) => { for (let t = 0; t < ms; t += 1000 / 60) window.__advance(1000 / 60); };
      if (o.outfit) window.__h.setOutfit(o.outfit);
      run(1500);
      if (!o.play) return;
      window.__h.play(o.play);
      run(Number(o.at ?? 0));
    }, o);
    await page.evaluate(() => window.__settle());
    await page.evaluate(() => window.__advance(1000 / 60));
    shots.push(await picture(page, { clip: { x: 120, y: 0, width: 480, height: 400 } }));
  }
  await page.close();
  return shots;
}

/** The message box of the chat, with these words in it. */
async function composer({ width, text }) {
  const page = await browser.newPage();
  await page.setViewport({ width: Number(width), height: 420, deviceScaleFactor: 2.6 });
  await page.goto(`${origin}/test/ui/harness.html?theme=dark`);
  await page.evaluate((state) => window.__host({ type: 'state', state }), { ...base, messages: [], newFeatures: [], mcpServers: [], mcp: [], avatar: { ...base.avatar, enabled: false } });
  await page.waitForSelector('.input-box textarea');
  await page.focus('.input-box textarea');
  await page.keyboard.type(text);
  await page.addStyleTag({ content: 'textarea{caret-color:transparent}' });
  await new Promise((r) => setTimeout(r, 700));
  const shot = `data:image/png;base64,${await (await page.$('.input-box')).screenshot({ encoding: 'base64' })}`;
  await page.close();
  return shot;
}

try {
  for (const name of wanted.length ? wanted : Object.keys(PANELS)) {
    const page = await browser.newPage();
    await page.setViewport({ width: 2400, height: PANELS[name], deviceScaleFactor: 1 });
    const missing = [];
    page.on('requestfailed', (r) => missing.push(r.url()));
    await page.goto(`${origin}/docs/diagrams/${name}.html`, { waitUntil: 'load' });
    if (missing.length) throw new Error(`${missing.join(', ')} is missing`);
    const ask = (sel) => page.$$eval(sel, (l) => l.map((e) => ({ ...e.dataset })));
    const put = (sel, shots) => page.$$eval(sel, (l, shots) => Promise.all(l.map((e, i) => ((e.src = shots[i]), e.decode()))), shots);
    await put('img[data-smith]', await smiths(await ask('img[data-smith]')));
    await put('img[data-composer]', await Promise.all((await ask('img[data-composer]')).map(composer)));
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: path.join(out, `${name}.png`), omitBackground: true });
    console.log(`${path.join(out, `${name}.png`)} written`);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
