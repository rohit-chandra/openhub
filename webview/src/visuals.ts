import { mountChart } from './chart';
import { send, store } from './store';
import type { ChatMessage as ToFrame, FrameMessage } from './visual/prelude';
import type { Prepared } from './visual/frame';

/**
 * Live visuals in the conversation: finds the `openhub-visual` and `openhub-chart` blocks of a
 * finished code fence, and runs the live ones.
 *
 * What a visual may do is decided in `visual/frame.ts`; when it runs is decided here. At most two
 * run at once. One that is scrolled away, or whose chat is hidden, is paused completely: no frame,
 * no timer. Frames that have been paused longest are dropped, so a long conversation does not
 * fill the memory; coming back to one starts it afresh.
 */
const MAX_RUNNING = 2;
const MAX_FRAMES = 4;
const MIN_HEIGHT = 60;
const MAX_HEIGHT = 560;
/** A page whose height follows the frame's own (`100vh` plus a margin) would grow for ever. */
const MAX_GROWTHS = 12;

const COLORS = {
  dark: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
  light: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
};
const COLOR_NAMES = ['blue', 'orange', 'aqua', 'yellow', 'magenta', 'green', 'violet', 'red'];

const isDark = (): boolean => /vscode-(dark|high-contrast)(?!-light)/.test(document.body.className);
const calm = (): boolean => (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches) || document.body.classList.contains('vscode-reduce-motion');

const scripts = new Map<string, Promise<void>>();
/** One of the extension's own bundles, loaded the first time a block needs it. */
function loadScript(name: 'visualSrc' | 'threeSrc'): Promise<void> {
  let p = scripts.get(name);
  if (!p) {
    p = new Promise<void>((resolve, reject) => {
      const src = document.getElementById('root')?.dataset[name];
      if (!src) return reject(new Error('Part of OpenHub is missing.'));
      const script = document.createElement('script');
      script.src = src;
      script.nonce = nonce();
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Part of OpenHub could not be loaded.'));
      document.head.appendChild(script);
    });
    scripts.set(name, p);
    p.catch(() => scripts.delete(name));
  }
  return p;
}
const nonce = (): string => (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce ?? '';

/** The theme as a visual gets it: the variables it names, the ones plain markup needs, and colours for canvas code. */
function theme(source: string): { dark: boolean; calm: boolean; colors: Record<string, string>; vars: Record<string, string> } {
  const dark = isDark();
  const css = getComputedStyle(document.body);
  const value = (n: string) => css.getPropertyValue(n).trim();
  const names = new Set(['--vscode-foreground', '--vscode-descriptionForeground', '--vscode-editor-background', '--vscode-widget-border', '--vscode-focusBorder', '--vscode-font-family', '--vscode-font-size']);
  for (const m of source.matchAll(/--vscode-[\w-]+/g)) names.add(m[0]);
  const vars: Record<string, string> = {};
  for (const n of names) if (value(n)) vars[n] = value(n);
  const palette = dark ? COLORS.dark : COLORS.light;
  const colors: Record<string, string> = { text: css.color, muted: value('--vscode-descriptionForeground') || css.color, border: value('--vscode-widget-border') || '#8888', background: value('--vscode-sideBar-background') || value('--vscode-editor-background') || (dark ? '#181818' : '#ffffff') };
  COLOR_NAMES.forEach((n, i) => (colors[n] = palette[i]));
  return { dark, calm: calm(), colors, vars };
}

/* A visual that hung the chat in a way the guard does not see (one endless built-in call) must not
 * do it again each time the conversation is opened: it is noted down while it starts. */
const STARTING = 'openhub.visual.starting';
const startedHere = new Set<string>();
function fingerprint(s: string): string {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = (Math.imul(h, 33) ^ s.charCodeAt(i)) >>> 0;
  return `${h.toString(36)}-${s.length}`;
}
function starting(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(STARTING) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}
function markStarting(id: string, on: boolean): void {
  try {
    const rest = starting().filter((x) => x !== id);
    localStorage.setItem(STARTING, JSON.stringify(on ? [...rest, id].slice(-20) : rest));
  } catch {
    /* no storage: only this extra safety is gone */
  }
}

let pageVisible = true;
window.addEventListener('ochub-visible', (e) => {
  pageVisible = (e as CustomEvent<boolean>).detail;
  settle();
});
document.addEventListener('visibilitychange', () => settle());

// Closed or reloaded while one was starting: that is no hang (a chat that hangs never gets here).
window.addEventListener('pagehide', () => {
  for (const id of startedHere) markStarting(id, false);
});

const players = new Set<Player>();
/** One observer for all, so visuals that come into view together are decided on together. */
const inView = new IntersectionObserver((entries) => {
  for (const e of entries) for (const p of players) if (p.box === e.target) p.visible = e.isIntersecting;
  settle();
});
let clicks = 0;

/** Decide who runs: what the user asked for last, then what runs already, then the first ones in view. */
function settle(): void {
  const wants = [...players].filter((p) => p.wants && pageVisible && !document.hidden);
  wants.sort((a, b) => b.clicked - a.clicked || Number(b.running) - Number(a.running) || (a.block.compareDocumentPosition(b.block) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
  const chosen = new Set(wants.slice(0, MAX_RUNNING));
  for (const p of players) if (!chosen.has(p)) p.rest(wants.includes(p));
  for (const p of chosen) p.play();
  const idle = [...players].filter((p) => p.hasFrame && !p.running).sort((a, b) => a.restedAt - b.restedAt);
  let frames = [...players].filter((p) => p.hasFrame).length;
  for (const p of idle) {
    if (frames <= MAX_FRAMES || p.visible) continue;
    p.drop();
    frames--;
  }
}

const button = (label: string, title: string, onClick: () => void, cls = ''): HTMLButtonElement => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `btn small quiet ${cls}`;
  b.textContent = label;
  b.title = title;
  b.addEventListener('click', onClick);
  return b;
};
const flash = (b: HTMLButtonElement, text: string) => {
  const was = b.textContent;
  b.textContent = text;
  setTimeout(() => (b.textContent = was), 1200);
};

class Player {
  readonly box = document.createElement('div');
  private stage = document.createElement('div');
  private note = document.createElement('div');
  private toggle: HTMLButtonElement;
  private full: HTMLButtonElement;
  private frame: HTMLIFrameElement | undefined;
  private port: MessagePort | undefined;
  private prepared: Prepared | undefined;
  private readonly id: string;
  private growths = 0;
  /** Goes up with every start, so an answer meant for an earlier frame is not taken for this one's. */
  private run = 0;
  running = false;
  visible = false;
  clicked = 0;
  restedAt = 0;
  /** Paused by the user, or not started because less motion is wanted. */
  private held = false;
  /** Refused, stopped or broken: only Reset starts it again. */
  private over = false;

  constructor(
    readonly block: HTMLElement,
    private readonly source: string,
  ) {
    this.id = fingerprint(source);
    this.box.className = 'visual';
    this.box.setAttribute('role', 'group');
    this.box.setAttribute('aria-label', 'Live visual');
    this.stage.className = 'visual-stage';
    this.note.className = 'visual-note';
    this.note.setAttribute('role', 'status');
    const bar = document.createElement('div');
    bar.className = 'visual-bar';
    this.toggle = button('Run', 'Run or pause this visual', () => (this.running ? this.hold() : this.go()), 'visual-toggle');
    this.full = button('Full size', 'Fill the chat with this visual', () => this.setFull(!this.isFull), 'visual-full visual-right');
    const copy = button('Copy code', 'Copy the code of this visual', () => (send({ type: 'copy', text: this.source }), flash(copy, 'Copied')), 'visual-copy');
    const code = button('Code', 'Show or hide the code', () => {
      const on = block.classList.toggle('show-code');
      code.setAttribute('aria-expanded', String(on));
    }, 'visual-code');
    code.setAttribute('aria-expanded', 'false');
    bar.append(this.toggle, button('Reset', 'Start this visual from the beginning', () => this.reset(), 'visual-reset'), this.full, code, copy, button('Download', 'Save as an HTML file that runs in a browser', () => void this.save(), 'visual-save'));
    this.box.append(this.stage, this.note, bar);
    block.insertBefore(this.box, block.querySelector('pre'));
    block.classList.add('drawn');
    this.box.addEventListener('keydown', (e) => {
      if (e.key !== 'Escape' || !this.isFull) return;
      e.stopPropagation();
      this.setFull(false);
    });

    if (starting().includes(this.id) && !startedHere.has(this.id)) {
      this.held = true;
      this.say('This visual did not finish starting the last time, so it waits for you. Run starts it.');
    } else if (calm()) this.held = true;
    inView.observe(this.box);
    this.label();
  }

  get wants(): boolean {
    return (this.visible || this.isFull) && !this.held && !this.over;
  }
  get hasFrame(): boolean {
    return !!this.frame;
  }

  private label(): void {
    this.toggle.textContent = this.running ? 'Pause' : 'Run';
    this.toggle.disabled = this.over;
    this.box.dataset.state = this.over ? 'over' : this.running ? 'running' : 'paused';
  }

  private say(text: string, ask?: string): void {
    this.note.textContent = text;
    if (ask === undefined) return;
    // The text goes into the message box, where the user sees it before it is sent.
    this.note.append(button('Ask to fix it', 'Put a message about this problem in the message box', () => store.receive({ type: 'insertText', text: `The live visual in your last reply did not work: ${ask} Please fix it and write the whole \`openhub-visual\` block again.` }), 'visual-fix'));
  }

  private go(): void {
    this.held = false;
    this.clicked = ++clicks;
    this.visible = true;
    if (!this.over) this.note.textContent = '';
    settle();
  }
  private hold(): void {
    this.held = true;
    settle();
  }

  reset(): void {
    this.drop();
    this.over = false;
    this.note.textContent = '';
    this.go();
  }

  play(): void {
    if (this.running) return;
    this.running = true;
    if (/^Paused/.test(this.note.textContent ?? '')) this.note.textContent = '';
    if (this.frame) this.tell({ t: 'resume' });
    else void this.start();
    this.label();
  }

  /** `crowded`: it would run if two others did not. */
  rest(crowded: boolean): void {
    if (this.running) {
      this.running = false;
      this.restedAt = performance.now();
      this.tell({ t: 'pause' });
    }
    if (crowded && !this.over) this.say('Paused: two other visuals are running. Run switches to this one.');
    this.label();
  }

  private tell(m: ToFrame): void {
    this.port?.postMessage(m);
  }

  /** Take the frame away: everything in it ends at once. */
  drop(): void {
    this.run++;
    this.port?.close();
    this.port = undefined;
    this.frame?.remove();
    this.frame = undefined;
    this.running = false;
    this.growths = 0;
    markStarting(this.id, false);
  }

  private end(text: string, ask?: string): void {
    this.running = false;
    this.over = true;
    this.tell({ t: 'pause' });
    this.say(text, ask);
    this.label();
    settle();
  }

  private async build(standalone: boolean): Promise<string> {
    await loadScript('visualSrc');
    this.prepared ??= window.OhVisual!.prepare(this.source);
    if (this.prepared.three) await loadScript('threeSrc');
    return window.OhVisual!.buildFrame(this.prepared, { ...theme(this.source), nonce: standalone ? '' : nonce(), threeSource: window.OhThreeSource, standalone });
  }

  private async start(): Promise<void> {
    const run = ++this.run;
    let html: string;
    try {
      html = await this.build(false);
    } catch (err) {
      if (run !== this.run) return;
      const why = err instanceof Error ? err.message : String(err);
      const refused = window.OhVisual && err instanceof window.OhVisual.Refused;
      return this.end(refused ? `Not run. ${why}` : `This visual could not be shown. ${why}`, refused ? why : undefined);
    }
    if (run !== this.run || !this.block.isConnected) return;
    startedHere.add(this.id);
    markStarting(this.id, true);
    const frame = document.createElement('iframe');
    frame.title = 'Live visual';
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('allow', '');
    frame.referrerPolicy = 'no-referrer';
    let loads = 0;
    frame.addEventListener('load', () => {
      if (run !== this.run) return;
      if (++loads > 1) {
        this.drop();
        return this.end('Stopped: it tried to open another page.', 'it tried to leave its page, which is not allowed.');
      }
      const channel = new MessageChannel();
      this.port = channel.port1;
      this.port.onmessage = (e) => run === this.run && this.hear(e.data as FrameMessage);
      frame.contentWindow?.postMessage('openhub-visual', '*', [channel.port2]);
      // It may have been scrolled away while it loaded: it starts when it is wanted.
      if (this.running) this.tell({ t: 'resume' });
    });
    frame.srcdoc = html;
    this.frame = frame;
    this.stage.append(frame);
  }

  /** What the frame says. It is written by code we do not trust, so every field is checked. */
  private hear(m: FrameMessage): void {
    if (!m || typeof m !== 'object') return;
    const text = (v: unknown) => String(v).replace(/\s+/g, ' ').slice(0, 240);
    switch (m.t) {
      case 'ready': {
        const run = this.run;
        setTimeout(() => run === this.run && markStarting(this.id, false), 1500);
        return;
      }
      case 'height': {
        const h = Math.max(MIN_HEIGHT, Math.min(MAX_HEIGHT, Number(m.h) || 0));
        if (!this.frame || (h > this.frame.clientHeight && ++this.growths > MAX_GROWTHS)) return;
        this.stage.style.setProperty('--visual-height', `${h}px`);
        return;
      }
      case 'error':
        return this.say(`This visual has a problem: ${text(m.message)}`, `${text(m.message)}.`);
      case 'stopped':
        return m.why === 'loop' ? this.end('Stopped: it worked for over a second without a break, probably an endless loop. The chat was not affected any longer than that.', 'it ran for over a second without a break (an endless loop?) and was stopped.') : this.end('Stopped: it kept the chat busy all the time.', 'it used all of the processor for several seconds and was stopped. Make it draw less.');
      case 'blocked':
        if (this.over || this.note.textContent) return;
        return this.say(m.what === 'eval' ? 'It tried to build code from text. That is blocked here.' : 'It tried to load something from outside. Live visuals have no network, so that was blocked.');
      case 'esc':
        return this.setFull(false);
    }
  }

  private get isFull(): boolean {
    return this.box.classList.contains('full');
  }
  /** Fill the chat. The browser's top layer is used, because moving a frame in the page would start it again. */
  private setFull(on: boolean): void {
    if (on === this.isFull) return;
    if (on) {
      this.box.classList.add('full');
      this.box.popover = 'manual';
      this.box.showPopover();
    } else {
      this.box.hidePopover();
      this.box.popover = null;
      this.box.classList.remove('full');
    }
    this.full.textContent = on ? 'Close' : 'Full size';
    this.full.focus();
    settle();
  }

  private async save(): Promise<void> {
    try {
      send({ type: 'saveHtml', html: await this.build(true) });
    } catch (err) {
      this.say(`This visual cannot be saved. ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  dispose(): void {
    if (this.isFull) this.setFull(false);
    inView.unobserve(this.box);
    this.drop();
    this.box.remove();
    this.block.classList.remove('drawn');
    players.delete(this);
    settle();
  }
}

/** Draw the finished visual blocks inside `container`; one still being written (`data-open`) stays code. */
export function mountVisuals(container: HTMLElement): void {
  for (const block of container.querySelectorAll<HTMLElement>('.code[data-visual]:not([data-open])')) {
    const source = block.querySelector('code')?.textContent ?? '';
    if (block.dataset.visual === 'chart') {
      const host = document.createElement('div');
      const why = mountChart(host, source);
      if (why) {
        host.className = 'visual-note';
        host.textContent = `This chart cannot be drawn: ${why}.`;
      } else block.classList.add('drawn');
      block.insertBefore(host, block.querySelector('pre'));
    } else if (source.trim()) players.add(new Player(block, source));
  }
}

export function unmountVisuals(container: HTMLElement): void {
  for (const p of [...players]) if (container.contains(p.block)) p.dispose();
}
