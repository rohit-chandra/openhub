/**
 * The first script in a visual's frame. It runs before anything the model wrote and
 *
 *  - keeps the time: the guard calls that `instrument.ts` put into every loop and function end up
 *    in `tick`, which stops the visual when one stretch of work takes longer than `budget`;
 *  - owns the clock: animation frames and timers go through it, so the visual can be paused
 *    completely, runs at about 30 frames a second, and is stopped when it keeps the thread busy;
 *  - closes the ways out that a content security policy does not cover (WebRTC, DNS lookups by
 *    `<link>`), and those that would start work the guard cannot see (workers, sound, BigInt);
 *  - tells the chat, over a private channel, about its height, errors and anything blocked.
 *
 * It is turned into text (`prelude.toString()`) and put into the frame, so it must not refer to
 * anything outside itself. Everything it needs is taken before the model's code can change it, and
 * no array method or iterator is trusted afterwards.
 */
export interface PreludeConfig {
  /** Longest uninterrupted stretch of work, ms. */
  budget: number;
  /** Saved as a file: nobody sends a start signal. */
  standalone: boolean;
  dark: boolean;
  calm: boolean;
  colors: Record<string, string>;
}

/** What the frame tells the chat. All of it is untrusted. */
export type FrameMessage =
  | { t: 'ready' }
  | { t: 'height'; h: number }
  | { t: 'error'; message: string }
  | { t: 'stopped'; why: 'loop' | 'busy' }
  | { t: 'blocked'; what: string }
  | { t: 'esc' };
/** What the chat tells the frame. */
export type ChatMessage = { t: 'pause' } | { t: 'resume' };

export function prelude(cfg: PreludeConfig, risky: (source: string) => boolean): void {
  'use strict';
  /* eslint-disable @typescript-eslint/no-explicit-any */
  const W = window as any;
  const D = document;
  const now = performance.now.bind(performance);
  const nativeFrame = W.requestAnimationFrame.bind(W);
  const nativeTimeout = W.setTimeout.bind(W);
  const nativeClear = W.clearTimeout.bind(W);
  const defineProperty = Object.defineProperty;
  const freeze = Object.freeze;
  const apply = Reflect.apply;
  const text = String;
  const NativeObserver = W.ResizeObserver;
  const NativeEvent = Event;
  const chat = window.parent;
  const dispatch = W.dispatchEvent.bind(W);
  const dispatchDoc = D.dispatchEvent.bind(D);

  /* ---------------------------------------------------- talking to the chat */
  // What happens before the channel is there (a script that does not parse) is told once it is.
  let early: FrameMessage[] = [];
  let send: (m: FrameMessage) => void = (m) => {
    if (early.length < 20) early[early.length] = m;
  };

  /* ------------------------------------------------------------- the guard */
  const HALT = freeze({ name: 'Stopped', message: 'This visual was stopped.' });
  let stopped = false;
  // `open`: a stretch of work is being timed. A message posted to ourselves arrives only when the
  // task and all its microtasks are over, so an endless chain of promises counts as one stretch too.
  let open = false;
  let since = 0;
  let last = 0;
  let calls = 0;
  let stride = 1;
  const own = new MessageChannel();
  let owed: 'loop' | undefined;
  own.port1.onmessage = () => {
    open = false;
    // Said only now: in the depth of a recursion there may be no stack left to say it with.
    if (owed) send({ t: 'stopped', why: owed });
    owed = undefined;
  };
  const ping = own.port2.postMessage.bind(own.port2);

  const tick = () => {
    if (stopped) throw HALT;
    // The clock is not read on every turn of a tight loop, but at once after a slow one.
    if (open && ++calls < stride) return;
    calls = 0;
    const n = now();
    if (!open) {
      since = last = n;
      stride = 1;
      ping(0);
      open = true;
      return;
    }
    stride = n - last < 1 ? (stride < 64 ? stride * 2 : 64) : n - last > 6 ? 1 : stride;
    last = n;
    if (n - since > cfg.budget) {
      stopped = true;
      owed = 'loop';
      throw HALT;
    }
  };

  let errors = 0;
  const fail = (e: any) => {
    if (e === HALT || stopped) return;
    errors++;
    if (errors > 1) return;
    let m = 'something went wrong';
    try {
      m = text((e && e.message) || e);
    } catch {
      /* an error that cannot even be read */
    }
    send({ t: 'error', message: m });
  };

  /* ------------------------------------------- the clock, frames and timers */
  let paused = true;
  let off = 0;
  let pausedAt = now();
  const time = () => (paused ? pausedAt : now()) - off;

  // Work done in the current window of two seconds; three busy windows in a row end the visual.
  let windowStart = now();
  let busy = 0;
  let busyWindows = 0;
  const run = (fn: any, args: any[]) => {
    if (stopped) return;
    open = false;
    const t = now();
    try {
      apply(fn, W, args);
    } catch (e) {
      fail(e);
    }
    const end = now();
    busy += end - t;
    if (end - windowStart > 2000) {
      busyWindows = busy / (end - windowStart) > 0.75 ? busyWindows + 1 : 0;
      if (busyWindows >= 3) {
        stopped = true;
        send({ t: 'stopped', why: 'busy' });
      }
      windowStart = end;
      busy = 0;
    }
  };

  let seq = 1;
  let frames: { id: number; fn: any }[] = [];
  let framePending = false;
  let lastFrame = -1000;
  const pump = () => {
    if (framePending || paused || stopped || frames.length === 0) return;
    framePending = true;
    nativeFrame(onFrame);
  };
  const onFrame = (ts: number) => {
    framePending = false;
    if (paused || stopped) return;
    // About 30 a second, whatever the screen does.
    if (ts - lastFrame < 30) return pump();
    lastFrame = ts;
    const due = frames;
    frames = [];
    const t = time();
    for (let i = 0; i < due.length; i++) if (due[i].fn) run(due[i].fn, [t]);
    pump();
  };
  W.requestAnimationFrame = (fn: any) => {
    if (typeof fn !== 'function') throw new TypeError('requestAnimationFrame needs a function');
    const id = seq++;
    frames[frames.length] = { id, fn };
    pump();
    return id;
  };
  W.cancelAnimationFrame = (id: number) => {
    for (let i = 0; i < frames.length; i++) if (frames[i].id === id) frames[i].fn = undefined;
  };

  interface Timer {
    fn: any;
    args: any[];
    due: number;
    every: number;
    handle: any;
  }
  const timers: Record<string, Timer> = Object.create(null);
  const arm = (id: string) => {
    const t = timers[id];
    if (!t || paused || stopped) return;
    const wait = t.due - time();
    t.handle = nativeTimeout(
      () => {
        if (timers[id] !== t || paused || stopped) return;
        if (t.every) t.due = time() + t.every;
        else delete timers[id];
        run(t.fn, t.args);
        if (t.every && timers[id] === t) arm(id);
      },
      wait > 0 ? wait : 0,
    );
  };
  const timer = (repeat: boolean) =>
    function (fn: any, ms: any, ...args: any[]) {
      if (typeof fn !== 'function') throw new TypeError('A timer needs a function here, not text');
      const id = seq++;
      const wait = Math.max(repeat ? 33 : 10, Number(ms) || 0);
      timers[id] = { fn, args, due: time() + wait, every: repeat ? wait : 0, handle: 0 };
      arm(text(id));
      return id;
    };
  const clear = (id: any) => {
    const key = text(id);
    if (timers[key]) nativeClear(timers[key].handle);
    delete timers[key];
  };
  W.setTimeout = timer(false);
  W.setInterval = timer(true);
  W.clearTimeout = W.clearInterval = clear;
  W.requestIdleCallback = (fn: any) => W.setTimeout(() => fn({ didTimeout: false, timeRemaining: () => 10 }), 10);
  W.cancelIdleCallback = clear;
  defineProperty(Performance.prototype, 'now', { value: time, configurable: false, writable: false });

  // CSS and SVG animations stand still with the rest.
  const getAnimations = D.getAnimations.bind(D);
  const queryAll = D.querySelectorAll.bind(D);
  let held: Animation[] = [];
  const pause = () => {
    if (paused) return;
    pausedAt = now();
    paused = true;
    for (const id in timers) nativeClear(timers[id].handle);
    held = [];
    const all = getAnimations();
    for (let i = 0; i < all.length; i++)
      if (all[i].playState === 'running') {
        all[i].pause();
        held[held.length] = all[i];
      }
    const svgs = queryAll('svg');
    for (let i = 0; i < svgs.length; i++) (svgs[i] as SVGSVGElement).pauseAnimations?.();
  };
  const resume = () => {
    if (!paused || stopped) return;
    off += now() - pausedAt;
    paused = false;
    windowStart = now();
    busy = 0;
    for (const id in timers) arm(id);
    for (let i = 0; i < held.length; i++) held[i].play();
    const svgs = queryAll('svg');
    for (let i = 0; i < svgs.length; i++) (svgs[i] as SVGSVGElement).unpauseAnimations?.();
    pump();
  };

  /* ---------------------------------------------------------- closed doors */
  const gone = (name: string, value?: unknown) => {
    try {
      defineProperty(W, name, { value, configurable: false, writable: false });
    } catch {
      /* cannot be replaced; the policy still holds */
    }
  };
  const sealed = () => {
    send({ t: 'blocked', what: 'connect-src' });
    throw new Error('This visual is sealed: it cannot use the network');
  };
  const NET = ['fetch', 'XMLHttpRequest', 'WebSocket', 'EventSource', 'WebTransport', 'WebSocketStream'];
  for (let i = 0; i < NET.length; i++)
    gone(NET[i], function () {
      sealed();
    });
  const NONE = ['RTCPeerConnection', 'webkitRTCPeerConnection', 'RTCDataChannel', 'RTCIceTransport', 'Worker', 'SharedWorker', 'MessageChannel', 'BroadcastChannel', 'AudioContext', 'webkitAudioContext', 'OfflineAudioContext', 'webkitOfflineAudioContext', 'Audio', 'scheduler', 'BigInt', 'BigInt64Array', 'BigUint64Array', 'SharedArrayBuffer', 'WebAssembly', 'XSLTProcessor', 'Notification', 'PaymentRequest', 'navigation', 'fetchLater', 'documentPictureInPicture', 'showOpenFilePicker', 'showSaveFilePicker', 'showDirectoryPicker'];
  for (let i = 0; i < NONE.length; i++) gone(NONE[i]);
  gone('parent', W);
  gone('opener', null);
  gone('postMessage', () => undefined);
  gone('open', () => null);

  const BAD = /^(?:[\w-]+:)?(?:iframe|frame|frameset|object|embed|link|meta|base|script|portal|fencedframe|webview|audio|video|applet)$/i;
  const guardCreate = (name: 'createElement' | 'createElementNS', at: number) => {
    const native = Document.prototype[name] as any;
    defineProperty(Document.prototype, name, {
      value: function (this: Document, ...args: any[]) {
        const tag = text(args[at]);
        if (BAD.test(tag)) throw new Error(`<${tag}> is not available in a live visual`);
        args[at] = tag;
        return apply(native, this, args);
      },
      configurable: false,
      writable: false,
    });
  };
  guardCreate('createElement', 0);
  guardCreate('createElementNS', 1);
  // Markup set from code passes here (`require-trusted-types-for 'script'` in the policy).
  const badTag = /<(?=\/?(?:[\w-]+:)?(?:iframe|frame|frameset|object|embed|link|meta|base|script|portal|fencedframe|webview|audio|video|applet)\b)/gi;
  const replace = String.prototype.replace;
  try {
    W.trustedTypes?.createPolicy('default', { createHTML: (s: string) => apply(replace, text(s), [badTag, '&lt;']) });
  } catch {
    /* then no markup can be set from code at all */
  }
  const insert = Element.prototype.insertAdjacentHTML;
  const write = (...s: any[]) => {
    let all = '';
    for (let i = 0; i < s.length; i++) all += text(s[i]);
    apply(insert, D.body, ['beforeend', all]);
  };
  defineProperty(Document.prototype, 'write', { value: write, configurable: false, writable: false });
  defineProperty(Document.prototype, 'writeln', { value: write, configurable: false, writable: false });

  let started = false;
  // Patterns made at run time are held to the same rule as those in the code.
  const NativeRegExp = RegExp;
  const checked = (p: any) => {
    // three.js makes a few of its own while it loads, before `start`.
    if (started && typeof p === 'string' && risky(p)) throw new Error('A text pattern in this visual could hang the chat');
  };
  const SafeRegExp = new Proxy(NativeRegExp, {
    apply: (f, self, args) => (checked(args[0]), apply(f, self, args)),
    construct: (f, args) => (checked(args[0]), Reflect.construct(f, args)),
  });
  defineProperty(NativeRegExp.prototype, 'constructor', { value: SafeRegExp, configurable: false, writable: false });
  defineProperty(NativeRegExp.prototype, 'compile', { value: undefined, configurable: false, writable: false });
  gone('RegExp', SafeRegExp);
  const searchers = ['match', 'matchAll', 'search'] as const;
  for (let i = 0; i < searchers.length; i++) {
    const native = (String.prototype as any)[searchers[i]];
    (String.prototype as any)[searchers[i]] = function (p: any) {
      checked(p);
      return apply(native, this, [p]);
    };
  }
  const growers = ['repeat', 'padStart', 'padEnd'] as const;
  for (let i = 0; i < growers.length; i++) {
    const native = (String.prototype as any)[growers[i]];
    (String.prototype as any)[growers[i]] = function (n: any, ...rest: any[]) {
      if (Number(n) * (growers[i] === 'repeat' ? text(this).length : 1) > 2e7) throw new RangeError('That text is too long for a live visual');
      return apply(native, this, [n, ...rest]);
    };
  }
  // A shader that never ends hangs the graphics card for the whole editor.
  const contexts = [W.WebGLRenderingContext, W.WebGL2RenderingContext];
  const whileLoop = /\b(?:while|do)\b/;
  const endlessFor = /\bfor\s*\([^;)]*;\s*;|\bfor\s*\([^)]*?\d{5,}/;
  const comments = /\/\*[\s\S]*?\*\/|\/\/[^\n]*/g;
  const test = NativeRegExp.prototype.test;
  for (let i = 0; i < contexts.length; i++) {
    const proto = contexts[i]?.prototype;
    if (!proto) continue;
    const native = proto.shaderSource;
    defineProperty(proto, 'shaderSource', {
      value: function (shader: any, source: any) {
        const s = apply(replace, text(source), [comments, ' ']) as string;
        if (apply(test, whileLoop, [s]) || apply(test, endlessFor, [s])) throw new Error('A shader in this visual has a loop that could hang the graphics card');
        return apply(native, this, [shader, text(source)]);
      },
      configurable: false,
      writable: false,
    });
  }

  W.openhub = freeze({ colors: freeze(cfg.colors), dark: cfg.dark, reducedMotion: cfg.calm });

  /* --------------------------------------------------------------- reports */
  let blockedOnce = false;
  D.addEventListener('securitypolicyviolation', (e) => {
    if (blockedOnce) return;
    blockedOnce = true;
    send({ t: 'blocked', what: text(e.blockedURI === 'eval' ? 'eval' : e.effectiveDirective) });
  });
  W.addEventListener('error', (e: ErrorEvent) => {
    if (e.error === HALT) e.preventDefault();
    else fail(e.error ?? { message: apply(replace, text(e.message), [/^Uncaught /, '']) });
  });
  W.addEventListener('unhandledrejection', (e: PromiseRejectionEvent) => {
    if (e.reason !== HALT) fail(e.reason);
    e.preventDefault();
  });
  W.addEventListener(
    'keydown',
    (e: KeyboardEvent) => {
      if (e.key === 'Escape' && e.isTrusted) send({ t: 'esc' });
    },
    true,
  );
  let told = 0;
  const measure = () => {
    const root = D.documentElement;
    const bottom = D.body.getBoundingClientRect().bottom + W.scrollY;
    const h = Math.ceil(root.scrollHeight > root.clientHeight + 1 ? root.scrollHeight : bottom);
    if (h !== told) send({ t: 'height', h: (told = h) });
  };

  /* ----------------------------------------------------------------- start */
  let main: ((t: () => void, on: any) => Promise<void>) | undefined;
  defineProperty(W, '__ohRun', {
    value: (fn: any) => {
      main ??= fn;
    },
    configurable: true,
  });
  const on = (where: string, type: string, fn: any) => {
    if (where === 'body') {
      if (type === 'load') W.setTimeout(fn, 0);
      else D.body.addEventListener(type, fn);
      return;
    }
    const found = queryAll(`[data-oh-on="${where}"]`);
    for (let i = 0; i < found.length; i++) found[i].addEventListener(type, fn);
  };
  const start = () => {
    if (started) return;
    started = true;
    delete W.__ohRun;
    resume();
    const observer = new NativeObserver(measure);
    observer.observe(D.body);
    observer.observe(D.documentElement);
    const code = main;
    if (code)
      run(() => {
        // An async function, so `await` works at its top level; a rejection is an error like any other.
        code(tick, on).then(undefined, fail);
        // The page has loaded long ago; code that waits for that still gets its signal.
        dispatchDoc(new NativeEvent('DOMContentLoaded'));
        dispatch(new NativeEvent('load'));
      }, []);
    measure();
    send({ t: 'ready' });
  };

  if (cfg.standalone) {
    W.addEventListener('load', () => nativeTimeout(start, 0), { once: true });
    return;
  }
  // The chat hands over one end of a private channel, once. Nothing else is listened to.
  const receive = (e: MessageEvent) => {
    const port = e.ports[0];
    if (!e.isTrusted || e.source !== chat || !port || e.data !== 'openhub-visual') return;
    e.stopImmediatePropagation();
    W.removeEventListener('message', receive, true);
    const post = port.postMessage.bind(port);
    send = (m) => post(m);
    for (let i = 0; i < early.length; i++) post(early[i]);
    early = [];
    port.onmessage = (m) => {
      if (m.data.t === 'pause') pause();
      else if (m.data.t === 'resume') started ? resume() : start();
    };
  };
  W.addEventListener('message', receive, true);
}
