import { useEffect, useRef, useState } from 'preact/hooks';
import { drawable } from '../../../src/shared/design';
import { advance, arrived, createPacer, ended } from '../../../src/shared/streamPacing';
import { still } from '../reveal';
import { inside } from './inside';
import type { FromDesign, ToDesign } from './inside';

/**
 * One design in a sealed frame. What holds it is the same as for a live visual (`visual/frame.ts`):
 * a sandbox without the chat's origin, the inherited policy without any connection, and a policy
 * of its own that allows one script, OpenHub's, by its hash. The design itself has no scripts.
 */
let page: Promise<string> | undefined;
function framePage(): Promise<string> {
  return (page ??= (async () => {
    const code = `(${inside.toString()})();`.replace(/<\/(script)/gi, '<\\/$1').replace(/<!--/g, '<\\!--');
    const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code)));
    const hash = btoa(String.fromCharCode(...digest));
    const nonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce ?? '';
    const policy = `default-src 'none'; script-src 'sha256-${hash}'; style-src 'unsafe-inline'; img-src data:; frame-src 'none'; form-action 'none'; base-uri 'none'`;
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${policy}"><title>Design</title><style>*{box-sizing:border-box}html,body{margin:0}body{height:var(--h);display:flow-root}html{overflow:hidden;color-scheme:light;background:#fff}body{font-family:system-ui,-apple-system,"Segoe UI",sans-serif;color:#1c1c1c;overflow-wrap:anywhere;-webkit-user-select:none;user-select:none}</style><script nonce="${nonce.replace(/[^\w+/=-]/g, '')}">${code}</script></head><body></body></html>`;
  })());
}

/** The least time between two steps of the drawing, ms: a little under two 60 Hz frames. */
const STEP_MS = 30;
/** Drawing takes at most this share of the time; a large design is drawn in fewer, larger steps. */
const SHARE = 0.25;

export interface FrameProps {
  html: string;
  drawing: boolean;
  width: number;
  height: number;
  title: string;
  /** Parts light up under the pointer and can be clicked. */
  pick?: boolean;
  onEvent?: (e: FromDesign) => void;
  /** The height of what is drawn, each time it was drawn. */
  onTall?: (height: number) => void;
}

export function DesignFrame({ html, drawing, width, height, title, pick = false, onEvent, onTall }: FrameProps) {
  const el = useRef<HTMLIFrameElement>(null);
  /** How tall what is drawn is: a design may need more room than its model said. */
  const [tall, setTall] = useState(0);
  const [src, setSrc] = useState<string>();
  const now = useRef({ html, drawing, height, onEvent, onTall });
  now.current = { html, drawing, height, onEvent, onTall };
  const run = useRef<{ port?: MessagePort; kick(): void } | undefined>(undefined);

  useEffect(() => {
    let gone = false;
    void framePage().then((p) => !gone && setSrc(p));
    return () => {
      gone = true;
    };
  }, []);

  useEffect(() => {
    const frame = el.current;
    if (!src || !frame) return;
    let raf = 0;
    let pacer = createPacer();
    let got = '';
    let at = 0;
    let sent = -1;
    let sentMore: boolean | undefined;
    let over = false;
    let waiting = false;
    let cost = 0;
    let n = 0;
    const channel = new MessageChannel();
    const port = channel.port1;

    const step = (t: number): void => {
      raf = 0;
      const { html: all, drawing: more } = now.current;
      if (!all.startsWith(got)) {
        // Written again from the start: drawn over the old picture, which stays until it is replaced.
        pacer = createPacer();
        over = sent > 0;
        sent = -1;
        got = '';
      }
      // A design that is complete when it is first seen is shown as it is, not played back.
      if (got === '' && !more && !over && !pacer.arrivedAt) pacer.shown = all.length;
      if (all.length > got.length) arrived(pacer, t, all.length - got.length);
      got = all;
      if (!more) ended(pacer, t);
      const dt = at ? t - at : 16;
      const due = (!at || dt >= Math.max(STEP_MS, cost / SHARE)) && !waiting;
      if (due || !more) {
        const shown = still() ? ((pacer.shown = all.length), all.length) : advance(pacer, t, Math.min(dt, 200), all.length);
        at = t;
        const done = !more && shown >= all.length;
        const cut = done ? all.length : drawable(all, shown);
        if (!waiting && (cut > sent || sentMore !== !done)) {
          sent = cut;
          sentMore = !done;
          waiting = true;
          port.postMessage({ t: 'draw', html: all.slice(0, cut), more: !done, over, n: ++n, h: now.current.height } satisfies ToDesign);
        }
      }
      if (pacer.shown < all.length || sent < drawable(all, all.length) || sentMore !== more) raf = requestAnimationFrame(step);
      else at = 0;
    };
    const kick = () => {
      // No animation frames in a hidden tab: draw what there is.
      if (document.hidden) return void setTimeout(() => step(performance.now()), 0);
      raf ||= requestAnimationFrame(step);
    };
    port.onmessage = (e: MessageEvent) => {
      const m = e.data as FromDesign;
      if (m?.t === 'drawn') {
        waiting = false;
        const h = Math.min(2400, Math.max(0, Math.ceil(m.h) || 0));
        setTall(h);
        now.current.onTall?.(h);
        cost = cost ? cost * 0.7 + m.ms * 0.3 : m.ms;
        if (sent < now.current.html.length || sentMore !== now.current.drawing) kick();
      } else if (m && typeof m === 'object') now.current.onEvent?.(m);
    };
    const load = () => {
      frame.contentWindow?.postMessage('openhub', '*', [channel.port2]);
      run.current = { port, kick };
      port.postMessage({ t: 'set', calm: still(), pick } satisfies ToDesign);
      kick();
    };
    frame.addEventListener('load', load, { once: true });
    frame.srcdoc = src;
    return () => {
      frame.removeEventListener('load', load);
      if (raf) cancelAnimationFrame(raf);
      port.close();
      run.current = undefined;
    };
  }, [src]);

  useEffect(() => run.current?.kick(), [html, drawing]);
  useEffect(() => {
    run.current?.port?.postMessage({ t: 'set', calm: still(), pick } satisfies ToDesign);
  }, [pick]);

  return <iframe ref={el} class="design-frame" title={title} sandbox="allow-scripts" tabIndex={-1} style={{ width: `${width}px`, height: `${Math.max(height, tall)}px` }} />;
}
