#!/usr/bin/env node
// Renders docs/diagrams/hero.html, the README's first picture, to docs/images/readme/hero.png.
// Its windows are screenshots of the UI tests, so make fresh ones first:
//
//   npm run build && npm run test:ui && npm run hero
//   npm run hero -- --out=/tmp        # write elsewhere, to look first
//
// Needs Chrome (or CHROME_BIN).
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';

const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'].find((p) => p && existsSync(p));
if (!chrome) throw new Error('Chrome not found. Set CHROME_BIN.');

const root = path.resolve(import.meta.dirname, '..');
const elsewhere = process.argv.find((a) => a.startsWith('--out='))?.slice(6);
const out = path.join(elsewhere ?? path.join(root, 'docs', 'images', 'readme'), 'hero.png');
const browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--allow-file-access-from-files'] });
try {
  const page = await browser.newPage();
  const missing = [];
  page.on('requestfailed', (r) => missing.push(r.url()));
  await page.setViewport({ width: 2400, height: 1240, deviceScaleFactor: 1 });
  await page.goto(pathToFileURL(path.join(root, 'docs', 'diagrams', 'hero.html')).href, { waitUntil: 'load' });
  if (missing.length) throw new Error(`${missing.join(', ')} is missing: run npm run build && npm run test:ui first`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: out, omitBackground: true });
  console.log(`${out} written`);
} finally {
  await browser.close();
}
