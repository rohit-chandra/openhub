/**
 * Writes the pictures of Agent Smith's animations for the guide and the feature gallery:
 * `avatar-acts.png` (every act at its key moment) and `avatar-helpers.png` (a paper plane to a helper).
 * Run `npm run build` first; needs Chrome (CHROME_BIN).
 */
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const out = path.join(root, 'docs', 'images', 'features');
/** The part of its length at which an act shows best; most of them halfway. */
const KEY = { bar: 0.3, plane: 0.4, planeBack: 0.3, planeAll: 0.42, offline: 0.12, sprout: 0.75, relay: 0.42, highFive: 0.42, letterIn: 0.62, compact: 0.5, bug: 0.66, fire: 0.42, rocket: 0.46, install: 0.6, memory: 0.4, refuse: 0.5, queued: 0.13, balloon: 0.4, sneeze: 0.55, popWave: 0.55, climb: 0.3, spring: 0.55, parcel: 0.62, lift: 0.6, buildUp: 0.3, sproutIn: 0.55, switchOn: 0.22 };
const NAMES = { plane: 'paper plane', planeBack: 'plane comes back', planeAll: 'a plane for each', highFive: 'high five', letterOut: 'letter leaves', letterIn: 'letter arrives', scrTerminal: 'terminal', scrDiff: 'changes', scrRead: 'reading', scrWeb: 'web', scrReply: 'reply', bigKeys: 'big keyboard', compact: 'pressed flat', offline: 'no signal', usageOut: 'alarm clock', refuse: 'arms crossed', duck: 'rubber duck', bonk: 'head on desk', slowSpin: 'slow turns', bug: 'bug caught', fire: 'fire out', merge: 'ends knotted', queued: 'note', install: 'boxes', memory: 'card box', gum: 'bubble gum', turnRound: 'looks round', popWave: 'pops up', climb: 'climbs in', spring: 'springs out', buildUp: 'built', sproutIn: 'grows', switchOn: 'switched on', bar: 'juice bar' };

const server = http.createServer((req, res) => {
  const file = path.join(root, path.normalize(new URL(req.url, 'http://x').pathname));
  if (!file.startsWith(root) || !fs.existsSync(file)) return void res.writeHead(404).end();
  res.writeHead(200, { 'content-type': file.endsWith('.js') ? 'text/javascript' : 'text/html' });
  res.end(fs.readFileSync(file));
});
await new Promise((done) => server.listen(0, '127.0.0.1', done));
const browser = await puppeteer.launch({ executablePath: process.env.CHROME_BIN || '/usr/bin/google-chrome', args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
await page.setViewport({ width: 640, height: 150, deviceScaleFactor: 2 });
await page.goto(`http://127.0.0.1:${server.address().port}/test/ui/acts.html`);
await page.waitForFunction(() => window.OkiAvatar?.acts);
const crew = [0, 1, 2].map((i) => ({ id: `a${i}`, look: i, state: 'running' }));
/** An act at one moment, as a data URL of the part of the stage round him. */
const shoot = async (act, at, clip) => {
  await page.evaluate((o) => window.__fresh(o), { mood: act.mood, work: act.work, crew: act.crew === 'with' ? crew : undefined });
  await page.evaluate(() => window.__settle());
  await page.evaluate((id, ms) => {
    for (let i = 0; i < 70; i++) window.__advance(1000 / 60);
    window.__h.play(id, { who: 'a2', looks: [0, 1, 2] });
    for (let i = 0; i < (ms * 60) / 1000; i++) window.__advance(1000 / 60);
  }, act.id, at);
  await page.evaluate(() => window.__settle());
  await page.evaluate(() => window.__advance(1000 / 60));
  return `data:image/png;base64,${await page.screenshot({ encoding: 'base64', clip })}`;
};
const acts = await page.evaluate(() => window.OkiAvatar.acts.map((a) => ({ id: a.id, secs: a.secs, mood: a.mood, work: a.work, crew: a.crew })));
const cells = [];
for (const act of acts) cells.push({ label: NAMES[act.id] ?? act.id, wide: !!act.crew, src: await shoot(act, act.secs * 1000 * (KEY[act.id] ?? 0.5), act.crew ? { x: 130, y: 0, width: 320, height: 150 } : { x: 240, y: 0, width: 250, height: 150 }) });
const plane = await shoot(acts.find((a) => a.id === 'plane'), 2550, { x: 110, y: 0, width: 350, height: 150 });

const sheet = async (html, width, file) => {
  await page.setViewport({ width, height: 60, deviceScaleFactor: 1.5 });
  await page.setContent(`<style>body{margin:0;padding:14px;box-sizing:border-box;background:#181818;color:#cfcfcf;font:12px -apple-system,"Segoe UI",system-ui,"DejaVu Sans",sans-serif}.g{display:grid;grid-template-columns:repeat(8,1fr);gap:8px 4px}figure{margin:0;text-align:center;min-width:0}.w{grid-column:span 2}img{height:88px;max-width:100%;object-fit:contain;display:block;margin:auto}</style>${html}`);
  await (await page.$('body')).screenshot({ path: path.join(out, file) });
};
await sheet(`<div class="g">${[...cells.filter((c) => c.wide), ...cells.filter((c) => !c.wide)].map((c) => `<figure class="${c.wide ? 'w' : ''}"><img src="${c.src}"><figcaption>${c.label}</figcaption></figure>`).join('')}</div>`, 1180, 'avatar-acts.png');
await sheet(`<img style="height:auto;width:100%" src="${plane}">`, 460, 'avatar-helpers.png');
const outfits = [];
for (const name of ['wizard', 'chef', 'builder', 'pirate', 'astronaut', 'cowboy', 'royal', 'graduate']) {
  await page.setViewport({ width: 640, height: 150, deviceScaleFactor: 2 });
  if (!outfits.length) await page.goto(`http://127.0.0.1:${server.address().port}/test/ui/acts.html`);
  await page.waitForFunction(() => window.OkiAvatar?.acts);
  await page.evaluate(() => window.__fresh());
  await page.evaluate(() => window.__settle());
  await page.evaluate((n) => {
    window.__h.setOutfit(n);
    for (let i = 0; i < 90; i++) window.__advance(1000 / 60);
  }, name);
  outfits.push(`data:image/png;base64,${await page.screenshot({ encoding: 'base64', clip: { x: 295, y: 0, width: 130, height: 150 } })}`);
}
await sheet(`<div class="g" style="grid-template-columns:repeat(4,1fr)">${outfits.map((src) => `<img style="height:140px" src="${src}">`).join('')}</div>`, 640, 'avatar-outfits.png');
await browser.close();
server.close();
