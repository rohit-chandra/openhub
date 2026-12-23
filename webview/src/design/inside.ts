/**
 * The script inside a design's sealed frame. It draws the markup it is sent, and while a design is
 * being written it changes only what is different from the picture on screen: what is drawn stays
 * where it is, new parts fade in, and parts that make room glide instead of jumping.
 *
 * This function is written into the frame as text (`frame.ts`): it must not use anything from
 * outside its own body.
 */
export type ToDesign =
  /** `more`: the design is still being written. `over`: it is being written again, over the old one. */
  { t: 'draw'; html: string; more: boolean; over: boolean; n: number; h: number } | { t: 'set'; calm: boolean; pick: boolean };
export type FromDesign =
  | /** `h`: how tall the content is. */
  { t: 'drawn'; n: number; ms: number; h: number }
  | { t: 'wheel'; dx: number; dy: number; zoom: boolean; x: number; y: number }
  | { t: 'pick'; part: string; code: string; x: number; y: number }
  | { t: 'key'; key: string };

export function inside(): void {
  let port: MessagePort | undefined;
  let calm = false;
  let pick = false;
  let height = 0;
  const root = document.documentElement;
  const BAD = 'script,iframe,frame,frameset,object,embed,link,meta,base,noscript,template,portal,audio,video,source,track';
  const say = (m: unknown) => port?.postMessage(m);

  /** Nothing in a design runs or loads: the frame's policy sees to it, and what could is taken out as well. */
  function clean(doc: Document): void {
    for (const el of Array.from(doc.querySelectorAll(BAD))) el.remove();
    for (const el of Array.from(doc.querySelectorAll('*'))) {
      for (const a of Array.from(el.attributes)) {
        const n = a.name.toLowerCase();
        if (n.startsWith('on') || n === 'autofocus' || n === 'srcset' || n === 'ping' || n === 'formaction' || n === 'action' || n === 'target') el.removeAttribute(a.name);
        else if ((n === 'href' || n === 'xlink:href') && !/^\s*(#|data:image\/)/i.test(a.value)) el.setAttribute(a.name, '#');
        else if (n === 'style' && a.value.includes('vh')) el.setAttribute('style', fixed(a.value));
        else if (n === 'src' && !/^\s*data:image\//i.test(a.value)) el.removeAttribute(a.name);
      }
    }
  }

  /** The frame grows with its content, so "the height of the window" is the height the design was given. */
  const fixed = (css: string) => css.replace(/([\d.]+)[dsl]?vh\b/g, (_, n: string) => `${(Number(n) * height) / 100}px`);
  function parse(html: string): HTMLElement {
    const doc = new DOMParser().parseFromString(/<body[\s>]/i.test(html) ? html : `<body>${html}`, 'text/html');
    clean(doc);
    // A whole page: its stylesheets come along.
    for (const s of Array.from(doc.querySelectorAll('style'))) if (s.textContent?.includes('vh')) s.textContent = fixed(s.textContent);
    const styles = Array.from(doc.head.querySelectorAll('style'));
    for (const s of styles.reverse()) doc.body.insertBefore(s, doc.body.firstChild);
    return doc.body;
  }

  const added: Element[] = [];
  function take(node: Node): Node {
    const copy = document.importNode(node, true);
    if (copy instanceof Element) added.push(copy);
    return copy;
  }
  function attributes(live: Element, next: Element): void {
    for (const a of Array.from(live.attributes)) if (!next.hasAttribute(a.name)) live.removeAttribute(a.name);
    for (const a of Array.from(next.attributes)) if (live.getAttribute(a.name) !== a.value) live.setAttribute(a.name, a.value);
  }
  /** Make `live` look like `next`. `keep`: what comes after stays (the old design, until the new one gets there). */
  function morph(live: Node, next: Node, keep: boolean): void {
    let a = live.firstChild;
    let b = next.firstChild;
    while (b) {
      const last = !b.nextSibling;
      if (!a) live.appendChild(take(b));
      else {
        const after: ChildNode | null = a.nextSibling;
        if (a.nodeType === b.nodeType && a.nodeName === b.nodeName) {
          if (a instanceof Element) {
            attributes(a, b as Element);
            morph(a, b, keep && last);
          } else if (a.nodeValue !== b.nodeValue && !(keep && last && (a.nodeValue ?? '').startsWith((b.nodeValue ?? '').trimEnd()))) a.nodeValue = b.nodeValue;
        } else live.replaceChild(take(b), a);
        a = after;
      }
      b = b.nextSibling;
    }
    if (!keep)
      while (a) {
        const after: ChildNode | null = a.nextSibling;
        live.removeChild(a);
        a = after;
      }
  }

  const gliding = new Map<Element, Animation>();
  /** Where things are on screen now, in the middle of a glide too. */
  function places(): Map<Element, DOMRect> {
    const out = new Map<Element, DOMRect>();
    const walk = (el: Element, depth: number) => {
      for (const c of Array.from(el.children)) {
        if (out.size >= 160) return;
        if (c.nodeName === 'STYLE') continue;
        out.set(c, c.getBoundingClientRect());
        if (depth < 7 && !(c instanceof SVGElement)) walk(c, depth + 1);
      }
    };
    walk(document.body, 0);
    return out;
  }
  function glide(before: Map<Element, DOMRect>): void {
    const moved = new Map<Element, { x: number; y: number }>();
    for (const [el, was] of before) if (el.isConnected) {
      gliding.get(el)?.cancel();
      gliding.delete(el);
      moved.set(el, { x: was.left, y: was.top });
    }
    const start: [Element, number, number][] = [];
    for (const [el, was] of moved) {
      const now = el.getBoundingClientRect();
      const d = { x: was.x - now.left, y: was.y - now.top };
      moved.set(el, d);
      // What its parent already carries along is not moved twice.
      const p = el.parentElement ? moved.get(el.parentElement) : undefined;
      const x = d.x - (p?.x ?? 0);
      const y = d.y - (p?.y ?? 0);
      if (Math.abs(x) + Math.abs(y) > 0.5 && Math.abs(x) + Math.abs(y) < 900 && getComputedStyle(el).display !== 'inline') start.push([el, x, y]);
    }
    for (const [el, x, y] of start) {
      // `translate` is a property of its own: a `transform` of the design's stays as it is.
      const a = el.animate([{ translate: `${x}px ${y}px` }, { translate: '0px 0px' }], { duration: 200, easing: 'cubic-bezier(.2,.7,.3,1)' });
      gliding.set(el, a);
      a.onfinish = () => gliding.get(el) === a && gliding.delete(el);
    }
  }

  function draw(html: string, more: boolean, over: boolean): void {
    const next = parse(html);
    const before = calm ? undefined : places();
    added.length = 0;
    attributes(document.body, next);
    morph(document.body, next, more && over);
    if (calm) return;
    if (before?.size) glide(before);
    for (const el of added) if (el.nodeName !== 'STYLE' && el.isConnected) el.animate([{ opacity: 0 }, {}], { duration: 220, easing: 'ease-out' });
  }

  /* ------------------------------------------------ pointing at a part */

  const ring = document.createElement('div');
  ring.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border:2px solid #4a90ff;border-radius:4px;box-sizing:border-box;display:none';
  let over: Element | undefined;
  const NAMES: Record<string, string> = { a: 'link', button: 'button', img: 'picture', svg: 'picture', input: 'field', textarea: 'field', select: 'field', label: 'label', p: 'text', span: 'text', b: 'text', strong: 'text', em: 'text', small: 'text', li: 'list item', ul: 'list', ol: 'list', table: 'table', nav: 'navigation', header: 'header', footer: 'footer', form: 'form' };
  function partOf(e: Event): Element | undefined {
    let el = e.target instanceof Element ? e.target : undefined;
    const svg = el?.closest('svg');
    if (svg) el = svg;
    return !el || el === document.body || el === root ? undefined : el;
  }
  function nameOf(el: Element): string {
    const tag = el.nodeName.toLowerCase();
    const text = (el.getAttribute('aria-label') || el.getAttribute('alt') || el.getAttribute('placeholder') || el.textContent || '').replace(/\s+/g, ' ').trim();
    const what = /^h[1-6]$/.test(tag) ? 'heading' : (NAMES[tag] ?? (el.children.length ? 'part' : 'text'));
    return text ? `${what} "${text.length > 40 ? `${text.slice(0, 40).trimEnd()}…` : text}"` : what;
  }
  function point(el: Element | undefined): void {
    over = el;
    if (!el) {
      ring.style.display = 'none';
      return;
    }
    const r = el.getBoundingClientRect();
    ring.style.display = 'block';
    ring.style.left = `${r.left - 2}px`;
    ring.style.top = `${r.top - 2}px`;
    ring.style.width = `${r.width + 4}px`;
    ring.style.height = `${r.height + 4}px`;
  }
  // After the body, which the parser has not made yet: the drawing never touches it there.
  addEventListener('DOMContentLoaded', () => root.appendChild(ring));
  document.addEventListener('mousemove', (e) => pick && partOf(e) !== over && point(partOf(e)));
  root.addEventListener('mouseleave', () => point(undefined));
  document.addEventListener(
    'click',
    (e) => {
      e.preventDefault();
      const el = partOf(e);
      if (!pick || !el) return;
      const r = el.getBoundingClientRect();
      say({ t: 'pick', part: nameOf(el), code: (el.cloneNode(false) as Element).outerHTML.slice(0, 300), x: r.left, y: r.bottom });
    },
    true,
  );
  for (const t of ['submit', 'dragstart', 'auxclick', 'contextmenu']) document.addEventListener(t, (e) => e.preventDefault(), true);
  // A design has nothing to type into, and focus in the frame would swallow the canvas's keys.
  document.addEventListener('mousedown', (e) => e.preventDefault(), true);
  document.addEventListener('keydown', (e) => say({ t: 'key', key: e.key }));
  window.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      say({ t: 'wheel', dx: e.deltaX * unit, dy: e.deltaY * unit, zoom: e.ctrlKey || e.metaKey, x: e.clientX, y: e.clientY });
    },
    { passive: false },
  );

  window.addEventListener('message', function hello(e) {
    if (e.source !== window.parent || !e.ports[0]) return;
    window.removeEventListener('message', hello);
    port = e.ports[0];
    port.onmessage = (ev: MessageEvent) => {
      const m = ev.data as ToDesign;
      if (m.t === 'set') {
        calm = m.calm;
        pick = m.pick;
        root.style.cursor = pick ? 'pointer' : 'default';
        if (!pick) point(undefined);
        return;
      }
      const t0 = performance.now();
      let tall = 0;
      try {
        if (height !== m.h) root.style.setProperty('--h', `${(height = m.h)}px`);
        draw(m.html, m.more, m.over);
        // Counted with the layout it causes.
        tall = Math.max(document.body.scrollHeight, document.body.offsetHeight);
      } catch {
        /* the next piece draws it again */
      }
      say({ t: 'drawn', n: m.n, ms: performance.now() - t0, h: tall });
    };
  });
}
