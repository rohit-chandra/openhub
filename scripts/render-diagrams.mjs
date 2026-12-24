#!/usr/bin/env node
// Renders the drawings of the docs (docs/diagrams/*.html) with headless Chrome: a still one to PNG,
// one that moves (it sets `window.diagram`) to GIF, and hero.html, the README's first picture, to
// docs/images/readme/hero.png. The Marketplace page renders neither Mermaid nor SVG.
//
//   npm run diagrams                      # the diagrams
//   npm run diagrams -- architecture      # only this one
//   npm run build && npm run test:ui && npm run diagrams -- hero    # needs fresh screenshots
//   npm run diagrams -- hero --out=/tmp   # write elsewhere, to look first
//
// Needs Chrome (or CHROME_BIN), and ffmpeg (or FFMPEG_BIN) for a GIF.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME_BIN.');

/** One picture every 80 ms: 12.5 a second, which a GIF can say exactly. */
const FRAME = 80;
/** Three quarters of the drawing: sharp at the width GitHub shows, and small enough to load at once. */
const GIF_SCALE = 0.75;

const root = path.resolve(import.meta.dirname, '..');
const source = path.join(root, 'docs', 'diagrams');
const args = process.argv.slice(2);
const wanted = args.filter((a) => !a.startsWith('--'));
const elsewhere = args.find((a) => a.startsWith('--out='))?.slice(6);
const names = readdirSync(source).filter((f) => f.endsWith('.html')).map((f) => f.slice(0, -5));
for (const w of wanted) if (!names.includes(w)) throw new Error(`docs/diagrams/${w}.html does not exist`);
// The banner needs screenshots that only the UI tests make: only when it is asked for.
const todo = names.filter((n) => (wanted.length ? wanted.includes(n) : n !== 'hero'));

const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--allow-file-access-from-files'] });
try {
  for (const name of todo) {
    const page = await browser.newPage();
    const missing = [];
    page.on('requestfailed', (r) => missing.push(r.url()));
    // A short viewport, so the full-page screenshot is exactly as tall as the drawing.
    await page.setViewport({ width: 1600, height: 200, deviceScaleFactor: name === 'hero' ? 1 : 2 });
    await page.goto(pathToFileURL(path.join(source, `${name}.html`)).href, { waitUntil: 'load' });
    if (missing.length) throw new Error(`${name}: ${missing.join(', ')} is missing: run npm run build && npm run test:ui first`);
    await page.evaluate(() => document.fonts.ready);
    const dir = elsewhere ?? path.join(root, 'docs', 'images', ...(name === 'hero' ? ['readme'] : []));
    const { width, height, length } = await page.evaluate(() => ({ width: document.body.offsetWidth, height: document.documentElement.scrollHeight, length: window.diagram?.length }));
    const out = path.join(dir, `${name}.${length ? 'gif' : 'png'}`);
    mkdirSync(dir, { recursive: true });
    if (length) {
      await page.setViewport({ width, height, deviceScaleFactor: GIF_SCALE });
      const frames = mkdtempSync(path.join(tmpdir(), 'openhub-diagram-'));
      try {
        for (let i = 0; i * FRAME < length; i++) {
          await page.evaluate((ms) => window.diagram.seek(ms), i * FRAME);
          await page.screenshot({ path: path.join(frames, `${String(i).padStart(4, '0')}.png`) });
        }
        // One palette for all, and only what changed in each picture: most of the drawing stands still.
        const r = spawnSync(process.env.FFMPEG_BIN ?? 'ffmpeg', ['-y', '-loglevel', 'error', '-framerate', String(1000 / FRAME), '-i', path.join(frames, '%04d.png'), '-filter_complex', 'split[a][b];[a]palettegen=max_colors=256:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle', '-loop', '0', out], { encoding: 'utf8' });
        if (r.status !== 0) throw new Error(`ffmpeg failed: ${r.error ?? r.stderr}`);
      } finally {
        rmSync(frames, { recursive: true, force: true });
      }
    } else {
      await page.setViewport({ width, height, deviceScaleFactor: name === 'hero' ? 1 : 2 });
      await page.screenshot({ path: out, fullPage: true, omitBackground: name === 'hero' });
    }
    await page.close();
    console.log(`${path.relative(root, out)} written (${width} × ${height}, ${Math.round(statSync(out).size / 1024)} KB)`);
  }
} finally {
  await browser.close();
}
