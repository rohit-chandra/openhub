import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { Readable, Writable } from 'node:stream';
import { findExecutable } from './process';

/**
 * A look at the running web app for the agent (`openhub_look_at_app`): the Chrome or Edge that is
 * already installed opens the page without a window, with an empty profile of its own (none of the
 * user's sign-ins), and is gone again after the picture. It is driven over a pipe, so no port is
 * opened. Only addresses on this computer, unless the user added a host.
 */
export interface AppLook {
  title: string;
  url: string;
  errors: string[];
  /** Headings, buttons, links and fields with their place, so a model without eyes can check them too. */
  elements: string[];
  picture: Buffer;
}

export interface LookOptions {
  chrome: string;
  url: string;
  width?: number;
  height?: number;
  env: NodeJS.ProcessEnv;
  /** Hosts besides this computer that may be opened. */
  hosts?: readonly string[];
  signal?: AbortSignal;
  /** The tests shorten these. `startMs`: a browser's first start can take 20 s and more, on Windows above all. */
  startMs?: number;
  loadMs?: number;
  quietMs?: number;
}

const LOOPBACK = /^(localhost|.+\.localhost|127(?:\.\d{1,3}){3}|\[::1\]|0\.0\.0\.0)$/i;

/** Why an address may not be opened; undefined when it may. */
export function refusedAddress(url: string, hosts: readonly string[] = []): string | undefined {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return 'That is not an address. Give one like http://localhost:3000.';
  }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return 'Only http and https addresses can be opened.';
  if (LOOPBACK.test(u.hostname) || hosts.some((h) => h.toLowerCase() === u.hostname.toLowerCase() || h.toLowerCase() === u.host.toLowerCase())) return undefined;
  return `${u.host} is not on this computer. Only local addresses can be opened; the user can allow a host in the setting opencodeHub.agentTools.appHosts.`;
}

/** The browser to use: the setting, then Chrome, Edge or Chromium where they are usually installed. */
export async function findChrome(explicit: string | undefined, env: NodeJS.ProcessEnv = process.env, platform: NodeJS.Platform = process.platform): Promise<string | undefined> {
  const there = async (f: string) => ((await fs.stat(f).catch(() => undefined))?.isFile() ? f : undefined);
  if (explicit) return there(explicit);
  const spots =
    platform === 'win32'
      ? [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter((d): d is string => !!d).flatMap((d) => [path.join(d, 'Google/Chrome/Application/chrome.exe'), path.join(d, 'Microsoft/Edge/Application/msedge.exe'), path.join(d, 'Chromium/Application/chrome.exe')])
      : platform === 'darwin'
        ? ['/Applications', path.join(os.homedir(), 'Applications')].flatMap((d) => [`${d}/Google Chrome.app/Contents/MacOS/Google Chrome`, `${d}/Microsoft Edge.app/Contents/MacOS/Microsoft Edge`, `${d}/Chromium.app/Contents/MacOS/Chromium`])
        : [];
  for (const s of spots) if (await there(s)) return s;
  if (platform === 'win32' || platform === 'darwin') return undefined;
  for (const n of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'microsoft-edge-stable']) {
    const hit = await findExecutable(n, undefined, env).catch(() => undefined);
    if (hit) return hit;
  }
  return undefined;
}

type Reply = { id?: number; method?: string; params?: Record<string, unknown>; result?: Record<string, unknown>; error?: { message?: string }; sessionId?: string };

/** Chrome's DevTools protocol over its pipe: JSON messages that end in a zero byte. */
class Pipe {
  private next = 1;
  private waiting = new Map<number, { ok: (r: Record<string, unknown>) => void; no: (e: Error) => void }>();
  private chunks: Buffer[] = [];
  onEvent: (method: string, params: Record<string, unknown>) => void = () => undefined;

  constructor(private readonly write: Writable, read: Readable) {
    write.on('error', () => undefined);
    read.on('error', () => undefined);
    read.on('data', (d: Buffer) => {
      let from = 0;
      for (let at = d.indexOf(0); at >= 0; at = d.indexOf(0, from)) {
        const text = Buffer.concat([...this.chunks, d.subarray(from, at)]).toString('utf8');
        this.chunks = [];
        from = at + 1;
        this.take(JSON.parse(text) as Reply);
      }
      if (from < d.length) this.chunks.push(Buffer.from(d.subarray(from)));
    });
  }

  private take(m: Reply): void {
    if (m.id === undefined) return this.onEvent(m.method ?? '', m.params ?? {});
    const w = this.waiting.get(m.id);
    this.waiting.delete(m.id);
    if (m.error) w?.no(new Error(m.error.message ?? 'The browser refused.'));
    else w?.ok(m.result ?? {});
  }

  ask(method: string, params: Record<string, unknown> = {}, sessionId?: string): Promise<Record<string, unknown>> {
    const id = this.next++;
    return new Promise((ok, no) => {
      this.waiting.set(id, { ok, no });
      this.write.write(`${JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) })}\0`);
    });
  }

  fail(why: Error): void {
    for (const w of this.waiting.values()) w.no(why);
    this.waiting.clear();
  }
}

/** Runs in the page: what can be seen in the window, as "button "Save" at 24,310 size 96x32". */
const ELEMENTS = `(() => {
  const out = [];
  const seen = document.querySelectorAll('h1,h2,h3,button,a[href],input:not([type=hidden]),select,textarea,[role=button],[role=alert],img,label');
  for (const e of seen) {
    const r = e.getBoundingClientRect();
    if (!r.width || !r.height || r.bottom < 0 || r.top > innerHeight || getComputedStyle(e).visibility === 'hidden') continue;
    const kind = e.getAttribute('role') || ({ A: 'link', INPUT: 'field', SELECT: 'field', TEXTAREA: 'field', IMG: 'image' })[e.tagName] || e.tagName.toLowerCase();
    const text = (e.innerText || e.getAttribute('aria-label') || e.getAttribute('alt') || e.getAttribute('placeholder') || e.getAttribute('name') || '').replace(/\\s+/g, ' ').trim().slice(0, 60);
    out.push(kind + ' ' + JSON.stringify(text) + ' at ' + Math.round(r.left) + ',' + Math.round(r.top) + ' size ' + Math.round(r.width) + 'x' + Math.round(r.height) + (r.right > innerWidth + 1 || r.left < -1 ? ' (partly outside the window)' : ''));
    if (out.length >= 40) break;
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) out.push('The page is ' + document.documentElement.scrollWidth + ' px wide in a window of ' + innerWidth + ' px: it scrolls sideways.');
  return { title: document.title, url: location.href, out };
})()`;

const clip = (t: string, n = 400): string => (t.length > n ? `${t.slice(0, n)}…` : t);
const within = (v: number | undefined, def: number, min: number, max: number): number => Math.min(max, Math.max(min, Math.round(Number(v) || def)));

export async function lookAtApp(o: LookOptions): Promise<AppLook> {
  const refused = refusedAddress(o.url, o.hosts);
  if (refused) throw new Error(refused);
  const width = within(o.width, 1280, 320, 1920);
  const height = within(o.height, 800, 400, 1600);
  const profile = await fs.mkdtemp(path.join(os.tmpdir(), 'openhub-look-'));
  const args = ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, `--window-size=${width},${height}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--mute-audio', '--hide-scrollbars'];
  // Chrome's sandbox does not start for root (containers, dev containers).
  if (process.platform === 'linux' && process.getuid?.() === 0) args.push('--no-sandbox');
  const child: ChildProcess = spawn(o.chrome, [...args, 'about:blank'], { env: o.env, stdio: ['ignore', 'ignore', 'ignore', 'pipe', 'pipe'], windowsHide: true });
  const cdp = new Pipe(child.stdio[3] as Writable, child.stdio[4] as Readable);
  const gone = new Promise<void>((r) => child.once('exit', () => r()));
  child.once('error', (e) => cdp.fail(e));
  child.once('exit', () => cdp.fail(new Error('The browser closed before the page was read.')));
  const stop = () => cdp.fail(new Error('Stopped.'));
  o.signal?.addEventListener('abort', stop, { once: true });
  // Starting has a limit of its own, so that a slow start leaves the page its full time.
  const startMs = o.startMs ?? 60_000;
  let limit = setTimeout(() => cdp.fail(new Error(`The browser did not start within ${Math.round(startMs / 1000)} seconds. The computer may be busy: try again in a moment.`)), startMs);
  try {
    if (o.signal?.aborted) throw new Error('Stopped.');
    const { targetId } = (await cdp.ask('Target.createTarget', { url: 'about:blank' })) as { targetId: string };
    clearTimeout(limit);
    limit = setTimeout(() => cdp.fail(new Error('The browser did not answer in time.')), (o.loadMs ?? 15_000) + 20_000);
    const { sessionId } = (await cdp.ask('Target.attachToTarget', { targetId, flatten: true })) as { sessionId: string };
    const errors: string[] = [];
    const note = (t: string) => errors.length < 20 && !errors.includes(t) && errors.push(clip(t));
    const requests = new Map<string, string>();
    let last = Date.now();
    /** The page wanted to go on to an address that may not be opened: stopped before anything is asked of it. */
    let away: string | undefined;
    let loaded: () => void = () => undefined;
    const load = new Promise<void>((r) => (loaded = r));
    cdp.onEvent = (method, p) => {
      if (method === 'Page.loadEventFired') loaded();
      else if (method === 'Page.javascriptDialogOpening') void cdp.ask('Page.handleJavaScriptDialog', { accept: false }, sessionId).catch(() => undefined);
      else if (method === 'Fetch.requestPaused') {
        const to = String((p.request as { url?: string }).url);
        const no = p.frameId === targetId ? refusedAddress(to, o.hosts) : undefined;
        away ??= no;
        void cdp.ask(no ? 'Fetch.failRequest' : 'Fetch.continueRequest', { requestId: p.requestId, ...(no ? { errorReason: 'AccessDenied' } : {}) }, sessionId).catch(() => undefined);
      } else if (method === 'Runtime.exceptionThrown') {
        const d = p.exceptionDetails as { text?: string; exception?: { description?: string }; url?: string; lineNumber?: number } | undefined;
        note(`${(d?.exception?.description ?? d?.text ?? 'Error').split('\n').slice(0, 3).join(' ')}${d?.url ? ` (${d.url}:${(d.lineNumber ?? 0) + 1})` : ''}`);
      } else if (method === 'Runtime.consoleAPICalled' && p.type === 'error') note((p.args as { value?: unknown; description?: string }[]).map((a) => (a.value === undefined ? (a.description ?? '') : String(a.value))).join(' '));
      else if (method === 'Network.requestWillBeSent') {
        last = Date.now();
        requests.set(String(p.requestId), String((p.request as { url?: string }).url));
      } else if (method === 'Network.responseReceived') {
        const r = p.response as { status?: number; url?: string };
        if ((r.status ?? 0) >= 400) note(`${r.status} for ${r.url}`);
      } else if (method === 'Network.loadingFinished' || method === 'Network.loadingFailed') {
        last = Date.now();
        const url = requests.get(String(p.requestId));
        requests.delete(String(p.requestId));
        if (method === 'Network.loadingFailed' && !p.canceled) note(`Could not load ${url ?? 'a file'}: ${String(p.errorText)}`);
      }
    };
    const ask = (m: string, p?: Record<string, unknown>) => cdp.ask(m, p, sessionId);
    await Promise.all([ask('Page.enable'), ask('Runtime.enable'), ask('Network.enable'), ask('Fetch.enable', { patterns: [{ resourceType: 'Document' }] }), ask('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: width < 600 })]);
    const nav = await ask('Page.navigate', { url: o.url });
    if (away) throw new Error(`The page went on to another address. ${away}`);
    if (nav.errorText) throw new Error(/REFUSED|EMPTY_RESPONSE|RESET/.test(String(nav.errorText)) ? `Nothing answers at ${o.url}. Start the app first, then look again.` : `Could not open ${o.url}: ${String(nav.errorText)}`);
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([load, new Promise<void>((r) => (timer = setTimeout(r, o.loadMs ?? 15_000)))]);
    clearTimeout(timer);
    // Apps draw after the load event: wait until no request ran for a moment, but not for a page that never rests.
    const quiet = o.quietMs ?? 700;
    last = Math.max(last, Date.now());
    for (const until = Date.now() + 5000; Date.now() < until && Date.now() - last < quiet; ) await new Promise((r) => setTimeout(r, 50));
    const page = ((await ask('Runtime.evaluate', { expression: ELEMENTS, returnByValue: true })).result as { value?: { title: string; url: string; out: string[] } } | undefined)?.value;
    if (!page) throw new Error('The page could not be read.');
    const left = away ?? refusedAddress(page.url, o.hosts);
    if (left) throw new Error(`The page went on to another address. ${left}`);
    const shot = await ask('Page.captureScreenshot', { format: 'png' });
    return { title: page.title, url: page.url, errors, elements: page.out, picture: Buffer.from(String(shot.data), 'base64') };
  } finally {
    clearTimeout(limit);
    o.signal?.removeEventListener('abort', stop);
    void cdp.ask('Browser.close').catch(() => undefined);
    const kill = setTimeout(() => child.kill('SIGKILL'), 2000);
    await Promise.race([gone, new Promise((r) => setTimeout(r, 4000))]);
    clearTimeout(kill);
    const clean = () => fs.rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
    await clean();
    // A browser that is still closing on a busy computer writes there again, or holds files Windows will not delete.
    if (child.exitCode === null && child.signalCode === null) void gone.then(clean);
  }
}

/** What the agent reads beside the picture. */
export function lookText(l: AppLook): string {
  return [
    `Opened ${l.url}${l.title ? ` ("${clip(l.title, 100)}")` : ''}.`,
    l.errors.length ? `Browser errors (${l.errors.length}):\n${l.errors.map((e) => `- ${e}`).join('\n')}` : 'No browser errors.',
    l.elements.length ? `In the window (left,top in pixels):\n${l.elements.map((e) => `- ${e}`).join('\n')}` : 'Nothing to click, read or fill in was found in the window.',
  ].join('\n\n');
}
