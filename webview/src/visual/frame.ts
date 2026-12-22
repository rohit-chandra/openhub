import DOMPurify from 'dompurify';
import { Refused, TICK, inlineSafe, instrument, isThreeUrl, riskyPattern } from './instrument';
import { prelude } from './prelude';
import type { PreludeConfig } from './prelude';

/**
 * Builds the document of a visual's sealed frame out of what the model wrote.
 *
 * What holds it, from the outside in:
 *
 *  1. `<iframe sandbox="allow-scripts">`: an origin of its own ("null"), so no access to the
 *     chat's page, `acquireVsCodeApi`, cookies or storage; no pop-ups, forms, downloads, dialogs
 *     or navigation of the editor.
 *  2. The chat's own content security policy. A `srcdoc` frame inherits it, so the frame can only
 *     be stricter: a script needs the chat's nonce, nothing connects anywhere, and the frame
 *     cannot navigate itself to an address (`default-src 'none'` covers `frame-src`).
 *  3. The frame's own policy, which allows exactly the scripts written here, by their hash.
 *     Knowing the nonce is of no use: a script the model adds at run time matches no hash. There
 *     is no 'unsafe-eval', so `eval`, `new Function` and timers with text do not run either.
 *  4. DOMPurify on the markup, the prelude's closed doors, and the guard in the code.
 */

/** Longest stretch of uninterrupted work before a visual is stopped, ms. */
export const BUDGET_MS = 1000;

const purify = DOMPurify(window);
purify.addHook('uponSanitizeAttribute', (_node, data) => {
  // References stay inside the drawing (`<use href="#gear">`); pictures may be data: URLs.
  if (/^(?:xlink:)?href$/i.test(data.attrName) && !/^\s*(?:#|data:image\/(?:png|jpe?g|gif|webp);)/i.test(data.attrValue)) data.keepAttr = false;
  if (data.attrName === 'src' && !/^\s*data:image\//i.test(data.attrValue)) data.keepAttr = false;
});
const SANITIZE = {
  FORCE_BODY: true,
  // The frame is a page of its own, where an id such as "title" harms nobody.
  SANITIZE_DOM: false,
  ADD_TAGS: ['style', 'use'],
  ADD_ATTR: ['data-oh-on'],
  FORBID_TAGS: ['script', 'iframe', 'frame', 'object', 'embed', 'video', 'audio', 'source', 'link', 'meta', 'base', 'form', 'template', 'noscript'],
  FORBID_ATTR: ['srcset', 'ping', 'formaction', 'action', 'autofocus', 'target', 'popovertarget'],
};

export interface Prepared {
  body: string;
  /** The model's scripts and inline event handlers, guarded, as one function's body. */
  code: string;
  three: boolean;
}

/** Take the model's block apart: markup, styles, code. Throws `Refused` with the reason when it cannot run. */
export function prepare(source: string): Prepared {
  // A block that is only code, without any markup.
  const html = /^\s*</.test(source) ? source : `<script>${source.replace(/<\/script/gi, '<\\/script')}</script>`;
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const code: string[] = [];
  let three = false;
  const add = (js: string, handler = false) => {
    const out = instrument(js, { handler });
    three ||= out.three;
    return out.code;
  };

  for (const el of [...doc.querySelectorAll('script')]) {
    const type = (el.getAttribute('type') ?? '').trim().toLowerCase();
    const src = el.getAttribute('src');
    if (src !== null) {
      if (!isThreeUrl(src)) throw new Refused(`It loads "${src.slice(0, 80)}", which is not available: live visuals have no network and only three.js built in.`);
      three = true;
    } else if (type === '' || type === 'module' || /^(?:text|application)\/(?:javascript|ecmascript)$/.test(type)) {
      code.push(add(el.textContent ?? ''));
    } else if (/babel|jsx|typescript/.test(type)) {
      throw new Refused('Its code is written for a build step (JSX or TypeScript), which is not available.');
    } else if (type !== 'importmap' && el.id) {
      // Data for the code, such as a shader: kept as text the code finds by its id.
      const box = doc.createElement('div');
      box.id = el.id;
      box.hidden = true;
      box.textContent = el.textContent;
      el.replaceWith(box);
      continue;
    }
    el.remove();
  }
  // `onclick="…"` cannot run under the frame's policy: its code joins the rest, where it is guarded and sees the same variables.
  let n = 0;
  for (const el of [...doc.querySelectorAll('*')]) {
    for (const attr of [...el.attributes]) {
      const m = /^on([a-z]+)$/i.exec(attr.name);
      if (!m) continue;
      el.removeAttribute(attr.name);
      const where = el === doc.body ? 'body' : (el.getAttribute('data-oh-on') ?? String(++n));
      if (where !== 'body') el.setAttribute('data-oh-on', where);
      code.push(`__ohOn(${JSON.stringify(where)},${JSON.stringify(m[1].toLowerCase())},function(event){${TICK}();${add(attr.value, true)}\n});`);
    }
  }
  const styles = [...doc.head.querySelectorAll('style')].map((s) => `<style>${s.textContent}</style>`).join('');
  return { body: purify.sanitize(styles + doc.body.innerHTML, SANITIZE), code: code.join('\n;\n'), three };
}

const encoder = new TextEncoder();
async function hash(code: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(code)));
  return `'sha256-${btoa(String.fromCharCode(...digest))}'`;
}

export interface FrameOptions extends Omit<PreludeConfig, 'budget' | 'standalone'> {
  standalone?: boolean;
  /** The chat's nonce, which the inherited policy asks for. */
  nonce: string;
  /** Theme variables, `--name: value`. */
  vars: Record<string, string>;
  /** three.js as text, when `prepared.three`. */
  threeSource?: string;
  title?: string;
}

const attr = (s: string): string => s.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
/** Theme values go into a stylesheet: nothing in them may end it. */
const cssValue = (s: string): string => s.replace(/[<>{};]/g, '');

export async function buildFrame(prepared: Prepared, o: FrameOptions): Promise<string> {
  const cfg: PreludeConfig = { budget: BUDGET_MS, standalone: !!o.standalone, dark: o.dark, calm: o.calm, colors: o.colors };
  const scripts = [inlineSafe(`(${prelude.toString()})(${JSON.stringify(cfg)},${riskyPattern.toString()});`)];
  if (prepared.three) scripts.push(o.threeSource ?? '');
  const main = `__ohRun(async function(${TICK},__ohOn){${prepared.code}\n});`;
  const hashes = await Promise.all([...scripts, main].map(hash));
  const policy = [
    `default-src 'none'`,
    `script-src ${hashes.join(' ')}`,
    `style-src 'unsafe-inline'`,
    `img-src data: blob:`,
    `worker-src 'none'`,
    `frame-src 'none'`,
    `form-action 'none'`,
    `base-uri 'none'`,
    `require-trusted-types-for 'script'`,
    `trusted-types default`,
  ].join('; ');
  const script = (code: string) => `<script nonce="${attr(o.nonce)}">${code}</script>`;
  const vars = Object.entries(o.vars).map(([k, v]) => `${k}:${cssValue(v)};`).join('');
  const page = o.standalone ? 'body{max-width:960px;margin:24px auto;padding:0 16px;background:var(--vscode-editor-background)}' : '';
  return `<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${attr(policy)}"><meta http-equiv="x-dns-prefetch-control" content="off"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${attr(o.title ?? 'Live visual')}</title>
<style>:root{color-scheme:${o.dark ? 'dark' : 'light'};${vars}}*{box-sizing:border-box}html,body{margin:0}body{color:var(--vscode-foreground);font:var(--vscode-font-size,13px)/1.5 var(--vscode-font-family,system-ui,sans-serif);overflow-wrap:anywhere}canvas,svg,img{max-width:100%}canvas,svg{vertical-align:top}button,input,select{font:inherit;accent-color:var(--vscode-focusBorder)}${page}</style>
${scripts.map(script).join('\n')}</head><body>${prepared.body}${script(main)}</body></html>`;
}
