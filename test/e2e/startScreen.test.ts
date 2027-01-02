import { existsSync, readFileSync } from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import puppeteer from 'puppeteer-core';
import type { Browser, Page } from 'puppeteer-core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import type { HostToWebview, WebviewToHost } from '../../src/shared/protocol';
import { ENGINE_WEATHER_KEYS } from '../../src/shared/startScene';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock, Rig } from '../helpers/backgroundRigs';
import { MemoryStore } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * The living start screen with each engine's real CLI: the built webview in a real browser, joined
 * to the real controller. A message typed on the start screen is answered by the CLI, the scene is
 * gone from the chat, and a new session has it again.
 */
const root = path.resolve(import.meta.dirname, '../..');
const chrome = [process.env.CHROME_BIN, '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find((p) => p && existsSync(p));
const built = ['webview.js', 'webview.css', 'avatar.js', 'start.js'].every((f) => existsSync(path.join(root, 'dist', f)));
const possible = !!chrome && built;
if (!possible && process.env.OCHUB_REQUIRE_CHROME) throw new Error(`The start screen test needs Chrome and a built dist/ (Chrome: ${chrome ?? 'none'}, dist: ${built}).`);

/** A day with rain by the page's clock (src/shared/startScene.ts). */
const RAINY = new Date('2026-12-29T14:00:00').getTime();
const TYPES: Record<string, string> = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' };

describe.skipIf(!possible)('the living start screen', () => {
  let browser: Browser;
  let server: http.Server;
  let origin: string;
  beforeAll(async () => {
    server = http.createServer((req, res) => {
      const url = new URL(req.url!, 'http://x');
      const file = url.pathname === '/' ? path.join(root, 'test/ui/harness.html') : path.join(root, url.pathname);
      if (!file.startsWith(root) || !existsSync(file)) return void res.writeHead(404).end();
      res.writeHead(200, { 'content-type': TYPES[path.extname(file)] ?? 'application/octet-stream' }).end(readFileSync(file));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    origin = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
    browser = await puppeteer.launch({ executablePath: chrome, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
  });
  afterAll(async () => {
    await browser?.close();
    server?.close();
  });

  for (const e of EVERY_ENGINE) {
    describe.skipIf(!e.bin)(e.name, () => {
      let mock: Mock;
      let rig: Omit<Rig, 'shell'>;
      let chat: ChatController;
      let page: Page;
      const errors: string[] = [];
      beforeAll(async () => {
        mock = createMockLlm() as Mock;
        rig = await e.make(mock, await mock.listen());
        rig.ctx.settings.defaultEngine = e.id;
        // The scene of the day first; the user picks one of his own below.
        rig.ctx.settings['chat.weatherRandom'] = true;
        const host = new FakeHost(rig.ctx);
        host.gitName = 'Grace Hopper';
        chat = new ChatController(new Map<EngineId, Engine>([[e.id, rig.engine]]), new UsageLedger(new MemoryStore()), host);
        page = await browser.newPage();
        await page.setViewport({ width: 700, height: 600 });
        page.on('pageerror', (x) => errors.push(String(x)));
        await page.exposeFunction('toController', (m: WebviewToHost) => void chat.handleMessage(m));
        await page.evaluateOnNewDocument((ms) => {
          Date.now = () => ms + performance.now();
        }, RAINY);
        // What the webview posts goes to the controller, and what the controller posts comes back.
        await page.evaluateOnNewDocument(() => {
          const w = window as unknown as { acquireVsCodeApi: () => { postMessage(m: unknown): void }; toController(m: unknown): void };
          let made: () => { postMessage(m: unknown): void };
          Object.defineProperty(w, 'acquireVsCodeApi', { configurable: true, get: () => () => ({ ...made(), postMessage: (m: unknown) => w.toController(m) }), set: (v) => (made = v) });
        });
        const post = host.post.bind(host);
        let line = Promise.resolve();
        host.post = (m: HostToWebview) => {
          post(m);
          const copy = JSON.stringify(m);
          line = line.then(() => page.evaluate((s) => window.postMessage(JSON.parse(s), '*'), copy)).then(() => undefined, () => undefined);
        };
        await page.goto(`${origin}/?theme=dark`);
        await chat.activate();
        await chat.handleMessage({ type: 'setModel', model: rig.model });
        await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
      });
      afterAll(async () => {
        await page?.close();
        chat?.dispose();
        await rig?.close();
        await mock?.close();
      });

      const scene = () => page.evaluate(() => ({ h1: document.querySelector('h1')?.textContent, layers: document.querySelectorAll('.sky, .drift, .weather, .says').length }));
      const send = async (text: string) => {
        await page.waitForSelector('.input-box textarea:not([disabled])');
        await page.type('.input-box textarea', text);
        await page.keyboard.press('Enter');
      };

      it('asks once what to call the user, with the name found on this computer filled in', async () => {
        await page.waitForSelector('#call-you', { timeout: 30_000 });
        await page.waitForFunction(() => (document.querySelector('#call-you') as HTMLInputElement | null)?.value === 'Grace', { timeout: 10_000 });
        await page.click('#call-you', { count: 3 });
        await page.keyboard.type('Captain Zed');
        await page.keyboard.press('Enter');
        await page.waitForFunction(() => !document.querySelector('.call-you'), { timeout: 5000 });
        expect(chat.viewState.yourName).toEqual({ name: 'Captain Zed', ask: false });
      });

      it('is there, goes with the first message, and comes back with a new session', async () => {
        await page.waitForSelector('.sky.rain .weather', { timeout: 30_000 });
        expect((await scene()).h1).toBe('Rainy day');
        const before = mock.log.length;
        await send('Say hello from the start screen');
        await page.waitForFunction(() => [...document.querySelectorAll('.msg')].length >= 2 && !document.querySelector('.stop-btn'), { timeout: 60_000 });
        await expect.poll(() => chat.viewState.messages.some((m) => m.role === 'assistant' && !!m.completedAt), { timeout: 60_000 }).toBe(true);
        expect(mock.log.length).toBeGreaterThan(before);
        // Nothing the scene or his remarks say goes to the model.
        const sent = mock.log.map((l) => JSON.stringify(l.body)).join('\n');
        expect(sent).toContain('Say hello from the start screen');
        expect(sent).not.toMatch(/Captain Zed|Hopper|Rainy day|umbrella|refactor\.|livingStart/);
        await expect.poll(scene, { timeout: 5000 }).toEqual({ h1: undefined, layers: 0 });
        await chat.handleMessage({ type: 'newSession' });
        await page.waitForSelector('.sky.rain .weather', { timeout: 20_000 });
        expect((await scene()).h1).toBe('Rainy day');
        expect(errors).toEqual([]);
      });

      /** A row of the "/" menu, which writes the setting; VS Code then tells the controller. */
      const press = async (row: string, key?: string, value?: unknown) => {
        await page.waitForSelector(`.cmd-menu [data-row="${row}"]`);
        await page.$eval(`.cmd-menu [data-row="${row}"]`, (el) => (el as HTMLElement).click());
        if (!key) return;
        await expect.poll(() => rig.ctx.settings[key], { timeout: 5000 }).toBe(value);
        chat.onConfigChanged(false);
      };

      it('shows the weather picked for this engine, and leaves the others theirs', async () => {
        const key = `chat.engineWeather.${ENGINE_WEATHER_KEYS[e.id]}`;
        await page.click('.slash-btn');
        await press('personalize');
        await press('weather');
        await press('weather-random', 'chat.weatherRandom', false);
        await page.waitForSelector('.sky.snow', { timeout: 20_000 });
        await press(`weather-${e.id}`);
        await press(`pick-${e.id}-windy`, key, 'windy');
        await page.waitForSelector('.sky.wind .weather', { timeout: 20_000 });
        expect((await scene()).h1).toBe('Good afternoon, Captain Zed');
        await page.waitForFunction(() => document.querySelector<HTMLCanvasElement>('canvas.oki')?.dataset.wind === 'blows', { timeout: 20_000 });
        expect(chat.viewState.weather).toEqual({ all: 'snow', engines: { [e.id]: 'windy' }, random: false });
        // For all of them: this one keeps its own.
        await press('weather-all');
        await press('pick-all-rain', 'chat.weather', 'rain');
        await expect.poll(() => chat.viewState.weather.all).toBe('rain');
        expect(await page.$('.sky.wind')).toBeTruthy();
        await press(`weather-${e.id}`);
        await press(`pick-${e.id}-same`, key, 'same');
        await page.waitForSelector('.sky.rain .weather', { timeout: 20_000 });
        expect(errors).toEqual([]);
        await page.keyboard.press('Escape');
      });

      it('goes for good with its switch, through the "/" menu', async () => {
        await page.click('.slash-btn');
        await press('personalize');
        await page.waitForSelector('.cmd-menu [data-row="living-start"]');
        await page.$eval('.cmd-menu [data-row="living-start"]', (el) => (el as HTMLElement).click());
        await expect.poll(() => rig.ctx.settings['chat.livingStart'], { timeout: 5000 }).toBe(false);
        chat.onConfigChanged(false);
        await expect.poll(scene, { timeout: 5000 }).toEqual({ h1: 'OpenHub', layers: 0 });
      });

      // The engine has no part in it: one is enough.
      it.runIf(e.id === 'direct')('wishes a happy new year with fireworks once, by its title until January 8, and never again', async () => {
        Object.assign(rig.ctx.settings, { 'chat.livingStart': true, 'chat.weatherRandom': false, 'chat.weather': 'rain' });
        chat.onConfigChanged(false);
        await chat.handleMessage({ type: 'yourName', name: 'Captain Zed' });
        const visit = async (day: number, hour = 20) => {
          await page.evaluateOnNewDocument((ms) => {
            const from = performance.now();
            Date.now = () => ms + performance.now() - from;
          }, new Date(2027, 0, day, hour).getTime());
          await page.reload();
          await page.waitForSelector('.sky', { timeout: 30_000 });
        };
        await visit(2);
        await page.waitForSelector('.fireworks', { timeout: 20_000 });
        expect((await scene()).h1).toBe('Happy New Year, Captain Zed!');
        await expect.poll(() => chat.viewState.newFeatures.includes('newYear2027')).toBe(false);
        // The window is opened again: the title stays, the fireworks do not come back.
        await page.reload();
        await page.waitForSelector('.sky', { timeout: 30_000 });
        await new Promise((r) => setTimeout(r, 3000));
        expect(await page.$('.fireworks')).toBeNull();
        expect((await scene()).h1).toBe('Happy New Year, Captain Zed!');
        await visit(8, 23);
        expect((await scene()).h1).toBe('Happy New Year, Captain Zed!');
        await visit(9, 0);
        expect((await scene()).h1).toBe('Hello, Captain Zed');
        expect(errors).toEqual([]);
      });
    });
  }
});
