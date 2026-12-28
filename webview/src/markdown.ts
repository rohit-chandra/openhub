import DOMPurify from 'dompurify';
import hljs from 'highlight.js/lib/core';
import bash from 'highlight.js/lib/languages/bash';
import cpp from 'highlight.js/lib/languages/cpp';
import csharp from 'highlight.js/lib/languages/csharp';
import css from 'highlight.js/lib/languages/css';
import diff from 'highlight.js/lib/languages/diff';
import go from 'highlight.js/lib/languages/go';
import java from 'highlight.js/lib/languages/java';
import javascript from 'highlight.js/lib/languages/javascript';
import json from 'highlight.js/lib/languages/json';
import markdownLang from 'highlight.js/lib/languages/markdown';
import python from 'highlight.js/lib/languages/python';
import rust from 'highlight.js/lib/languages/rust';
import sql from 'highlight.js/lib/languages/sql';
import typescript from 'highlight.js/lib/languages/typescript';
import xml from 'highlight.js/lib/languages/xml';
import yaml from 'highlight.js/lib/languages/yaml';
import { Marked, Renderer } from 'marked';
import { settledLength } from './blocks';
import { mathBlockExtension, mathInlineExtension } from './mathMarkdown';
import { CHART_LANG, LIVE_LANG, isChartLang, isLiveLang } from '../../src/shared/visuals';
import { rowsNote } from '../../src/shared/csv';
import { isPlainLang, readTextTable } from '../../src/shared/textTable';
import { PREVIEW_LANG, isDrawing, isPreviewLang, isPreviewable } from '../../src/shared/htmlPreview';

const LANGS = { bash, cpp, csharp, css, diff, go, java, javascript, json, markdown: markdownLang, python, rust, sql, typescript, xml, yaml };
for (const [name, lang] of Object.entries(LANGS)) hljs.registerLanguage(name, lang);
hljs.registerAliases(['sh', 'shell', 'zsh', 'console'], { languageName: 'bash' });
hljs.registerAliases(['js', 'jsx', 'mjs', 'cjs'], { languageName: 'javascript' });
hljs.registerAliases(['ts', 'tsx'], { languageName: 'typescript' });
hljs.registerAliases(['py'], { languageName: 'python' });
hljs.registerAliases(['html', 'svg', 'vue', PREVIEW_LANG, LIVE_LANG], { languageName: 'xml' });
hljs.registerAliases(['yml'], { languageName: 'yaml' });
hljs.registerAliases(['c', 'h', 'hpp', 'cc'], { languageName: 'cpp' });
hljs.registerAliases(['cs'], { languageName: 'csharp' });
hljs.registerAliases(['rs'], { languageName: 'rust' });
hljs.registerAliases(['md'], { languageName: 'markdown' });
hljs.registerAliases(['patch'], { languageName: 'diff' });
hljs.registerAliases(['jsonc', 'json5', CHART_LANG], { languageName: 'json' });

const escapeHtml = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function highlight(code: string, lang: string | undefined): string {
  const name = (lang ?? '').trim().split(/\s+/)[0].toLowerCase();
  if (name && hljs.getLanguage(name)) {
    try {
      return hljs.highlight(code, { language: name, ignoreIllegals: true }).value;
    } catch {
      /* fall through to plain text */
    }
  }
  return escapeHtml(code);
}

/** Set while the last block of a streaming reply is a code fence that has not been closed yet. */
let openFence = false;
/** Whether `html-preview` blocks are drawn (the `opencodeHub.chat.htmlPreview` setting). */
let previews = true;

export function setPreviews(on: boolean): void {
  if (previews === on) return;
  previews = on;
  cache.clear();
}

/** Whether `openhub-visual` blocks run (the `opencodeHub.chat.liveVisuals` setting). Charts are drawn either way: no model code runs for them. */
let live = true;

export function setLiveVisuals(on: boolean): void {
  if (live === on) return;
  live = on;
  cache.clear();
}

/** Beside every drawing (see `pictureMenu.ts`). */
const DOWNLOAD_BUTTON = '<button type="button" data-action="download" aria-haspopup="menu" aria-expanded="false" title="Save as a picture or an SVG file">Download</button>';
/** In the head of every table (see `table.ts`). */
const TABLE_BUTTONS = '<button type="button" data-action="copy-table" title="Copy as cells, for Excel, Google Sheets or a document">Copy table</button><button type="button" data-action="download-table" aria-haspopup="menu" aria-expanded="false" title="Save as a CSV or an Excel file">Download</button>';

/** The head of a table, which folds it: how much there is, and its columns while it is folded. */
export const tableToggle = (count: string, names: string): string => `<button type="button" class="table-toggle" data-action="fold-table" aria-expanded="true"><span class="table-count">${count}</span><span class="table-names">${escapeHtml(names)}</span></button>`;

const marked = new Marked({
  gfm: true,
  breaks: false,
  renderer: {
    // Each message is a heading of its own for screen readers (level 2, see `MessageHeading`): the headings in it are below that.
    heading({ tokens, depth }) {
      return `<h${depth} aria-level="${Math.min(depth + 2, 6)}">${this.parser.parseInline(tokens)}</h${depth}>\n`;
    },
    // Code reads left to right, also inside a Hebrew or Arabic sentence. An element with a `dir` of its
    // own is also skipped when the browser works out the direction of the text around it.
    codespan({ text }) {
      return `<code dir="ltr">${escapeHtml(text)}</code>`;
    },
    // Scrolls in a box of its own (see `table.css`), and can be copied into a spreadsheet (`table.ts`).
    table(token) {
      const names = token.header.map((c) => c.text).join(', ');
      return `<div class="md-table table-card"><div class="table-head">${tableToggle(rowsNote(token.rows.length, token.rows.length), names)}<span class="code-actions">${TABLE_BUTTONS}</span></div><div class="table-scroll">${Renderer.prototype.table.call(this, token)}</div></div>`;
    },
    // A name or a number stays on one line; a sentence wraps.
    tablecell(token) {
      const cell = Renderer.prototype.tablecell.call(this, token);
      return token.text.length <= 16 ? cell.replace(/^<t[dh]/, '$& class="short"') : cell;
    },
    code({ text, lang }) {
      const name = (lang ?? '').trim().split(/\s+/)[0];
      // `auto`: drawn in place of the code once the block is complete. `manual`: a Preview button.
      // A `mermaid` block is drawn as a diagram, whatever the HTML preview setting says.
      const diagram = name.toLowerCase() === 'mermaid';
      // Drawn once the block is complete, by `visuals.ts`: a sealed frame, or a chart from its numbers.
      const visual = isChartLang(name) ? 'chart' : live && isLiveLang(name) ? 'live' : '';
      // A table and a drawing are shown as such: their code is one click away.
      // So is one the model lined up with spaces or drew with lines, once all of it is there.
      const table = !previews ? '' : /^(csv|tsv)$/i.test(name) ? name.toLowerCase() : !openFence && isPlainLang(name) && readTextTable(text) ? 'text' : '';
      const drawing = previews && isDrawing(name, text);
      const preview = diagram || table || drawing ? 'auto' : !previews ? '' : isPreviewLang(name) ? 'auto' : isPreviewable(name, text) ? 'manual' : '';
      const attrs = `${visual ? ` data-visual="${visual}"` : ''}${diagram ? ' data-mermaid="1"' : ''}${table ? ` data-table="${table}"` : ''}${drawing ? ' data-drawing="1"' : ''}${preview ? ` data-preview="${preview}"` : ''}${openFence ? ' data-open="1"' : ''}`;
      const label = visual === 'live' ? 'live visual' : visual ? visual : diagram ? 'diagram' : table ? table : drawing ? 'svg' : preview === 'auto' ? 'preview' : name || 'text';
      const toggle = diagram
        ? '<button type="button" data-action="preview" title="Switch between the diagram and its code">Code</button><button type="button" data-action="expand" title="Show the diagram at its full size, or fit it to the chat again">Expand</button>' + DOWNLOAD_BUTTON
        : table || drawing
          ? `<button type="button" data-action="preview" title="Switch between the ${table ? 'table' : 'picture'} and its code">Code</button><button type="button" data-action="expand" title="Show more of it, or fit it to the chat again">Expand</button>${table ? TABLE_BUTTONS : DOWNLOAD_BUTTON}`
        : preview
          ? `<button type="button" data-action="preview" title="Switch between the rendered preview and its source">${preview === 'auto' ? 'Source' : 'Preview'}</button>${preview === 'auto' ? '<button type="button" data-action="expand" title="Show the whole preview, or fit it to the chat again">Expand</button><button type="button" data-action="save-html" title="Save as a self-contained HTML file">Download</button>' : ''}`
          : '';
      // The toolbar buttons are wired up by event delegation in MessageList (data-action).
      return `<div class="code" dir="ltr"${attrs}><div class="code-bar"><span class="code-lang">${escapeHtml(label)}</span><span class="code-actions">${toggle}<button type="button" data-action="insert" title="Insert at cursor">Insert</button><button type="button" data-action="copy" title="${diagram ? 'Copy this diagram' : drawing ? 'Copy this picture' : 'Copy code'}">${visual === 'chart' ? 'Copy code' : 'Copy'}</button></span></div><pre><code class="hljs">${highlight(text, name)}</code></pre></div>`;
    },
  },
});

// LaTeX math: drawn by KaTeX once its bundle is loaded (see `math.ts`); until then, and when it
// cannot be drawn, the source shows. Only clear math counts: see `mathInline`.
marked.use({ extensions: [mathBlockExtension(), mathInlineExtension()] });

// Links never navigate the webview: clicks are intercepted and routed through the host.
DOMPurify.addHook('afterSanitizeAttributes', (node) => {
  if (node.tagName === 'A') {
    node.setAttribute('data-href', node.getAttribute('href') ?? '');
    node.removeAttribute('href');
    node.setAttribute('role', 'link');
    node.setAttribute('tabindex', '0');
  }
  // Remote images are blocked by the CSP anyway; drop them so no broken placeholders show.
  if (node.tagName === 'IMG') {
    const src = node.getAttribute('src') ?? '';
    if (!src.startsWith('data:image/')) node.remove();
  }
});

const SANITIZE = {
  ADD_ATTR: ['data-action', 'data-href', 'data-preview', 'data-open', 'data-mermaid', 'data-table', 'data-drawing', 'data-visual', 'data-tex', 'data-math'],
  FORBID_TAGS: ['style', 'form', 'input', 'iframe', 'object', 'embed', 'video', 'audio', 'link', 'meta', 'base'],
  FORBID_ATTR: ['style', 'onerror', 'onclick'],
};

const cache = new Map<string, string>();
const remember = (key: string, html: string): string => {
  if (cache.size > 1500) cache.clear();
  if (key.length < 20_000) cache.set(key, html);
  return html;
};

export interface MarkdownBlock {
  /** Source text of this top-level block; identical text means identical HTML. */
  raw: string;
  html: string;
  /** Code being written: what comes after the coloured lines in `html`, as plain text (see `openCode`). */
  tail?: string;
}

/**
 * Render model output (untrusted) to sanitized HTML, one entry per top-level block
 * (paragraph, list, code fence, table…).
 *
 * Splitting matters while a reply streams in: only the last block changes, so only its
 * DOM is replaced. Everything above it keeps its nodes, its scroll position and its text
 * selection, and a long answer costs the same per chunk as a short one.
 */
export function renderBlocks(text: string): MarkdownBlock[] {
  let tokens: Tokens;
  const closed = closeOpenFence(text);
  try {
    tokens = marked.lexer(closed);
  } catch {
    return [{ raw: text, html: `<p>${escapeHtml(text)}</p>` }];
  }
  return renderTokens(tokens, 0, closed !== text, true);
}

type Tokens = ReturnType<typeof marked.lexer>;

/**
 * The blocks of `tokens[from…]`. `open`: a fence had to be closed for the lexer, so the last
 * code block is still being written. `keep`: remember the HTML of each block for next time.
 */
function renderTokens(tokens: Tokens, from: number, open: boolean, keep: boolean, until = tokens.length, code?: OpenCode): MarkdownBlock[] {
  let lastCode = -1;
  if (open) for (let i = tokens.length - 1; i >= 0 && lastCode < 0; i--) if (tokens[i].type === 'code') lastCode = i;
  // Reference-style link definitions live on the token list, so they are part of the cache key.
  const refs = Object.keys(tokens.links).length ? JSON.stringify(tokens.links) : '';
  const blocks: MarkdownBlock[] = [];
  for (let index = from; index < until; index++) {
    const token = tokens[index];
    if (token.type === 'space') continue;
    const isOpen = index === lastCode;
    if (isOpen && code && token.type === 'code') {
      blocks.push(openCode(token as Tokens[number] & { text: string }, code));
      continue;
    }
    const key = (isOpen ? '\u0000open' : '') + refs + token.raw;
    let html = keep ? cache.get(key) : undefined;
    if (html === undefined) {
      try {
        const one = Object.assign([token], { links: tokens.links });
        openFence = isOpen;
        html = DOMPurify.sanitize(marked.parser(one), SANITIZE);
      } catch {
        html = `<p>${escapeHtml(token.raw)}</p>`;
      } finally {
        openFence = false;
      }
      if (keep) remember(key, html);
    }
    if (html) blocks.push({ raw: token.raw, html });
  }
  return blocks;
}

/** The coloured lines of the code block being written, kept from one frame to the next. */
interface OpenCode {
  lang?: string;
  head: string;
  html: string;
}
/** A block of up to this many lines is coloured again with every finished line; a longer one once per this share of its lines. */
const COLOUR_SHARE = 40;

/**
 * A code block that is still being written. Colouring, sanitizing and replacing the whole block
 * for every few characters gets slower with its length, so only finished lines are coloured,
 * and what follows them is a plain `tail` the view adds as text. In a long block the colour
 * comes a few lines at a time. Once the fence closes the block is rendered whole, as ever.
 */
function openCode(token: Tokens[number] & { text: string }, kept: OpenCode): MarkdownBlock {
  const { text } = token;
  const lang = (token as { lang?: string }).lang;
  const end = text.lastIndexOf('\n') + 1;
  let recolour = !kept.html || kept.lang !== lang || !text.startsWith(kept.head);
  if (!recolour && end > kept.head.length) {
    const fresh = countLines(text, kept.head.length, end);
    recolour = fresh * COLOUR_SHARE >= countLines(text, 0, end);
  }
  if (recolour) {
    kept.lang = lang;
    kept.head = text.slice(0, end);
    try {
      openFence = true;
      kept.html = DOMPurify.sanitize(marked.parser([{ ...token, text: kept.head }] as unknown as Tokens), SANITIZE);
    } finally {
      openFence = false;
    }
  }
  return { raw: token.raw, html: kept.html, tail: text.slice(kept.head.length) };
}

function countLines(text: string, from: number, to: number): number {
  let n = 0;
  for (let i = text.indexOf('\n', from); i !== -1 && i < to; i = text.indexOf('\n', i + 1)) n++;
  return n;
}

/**
 * `renderBlocks` for a text that grows at its end, one call per frame while a reply streams.
 *
 * It keeps the blocks that can no longer change (see `settledLength`) and lexes only the
 * text after them, so a frame costs the same at the end of a long reply as at its start.
 * The block being written is rendered afresh each time and not put in the cache: its
 * intermediate forms are never asked for again.
 */
export function streamRenderer(): (text: string) => MarkdownBlock[] {
  let settledText = '';
  let settled: MarkdownBlock[] = [];
  // Reference-style links can change blocks far above their definition: no shortcut then.
  let whole = false;
  const code: OpenCode = { head: '', html: '' };
  return (text) => {
    if (whole) return renderBlocks(text);
    if (!text.startsWith(settledText)) {
      settledText = '';
      settled = [];
    }
    const tail = settledText ? text.slice(settledText.length) : text;
    const closed = closeOpenFence(tail);
    let tokens: Tokens;
    try {
      tokens = marked.lexer(closed);
    } catch {
      return renderBlocks(text);
    }
    if (Object.keys(tokens.links).length) {
      whole = true;
      return renderBlocks(text);
    }
    const open = closed !== tail;
    // The fence added for the lexer belongs to the last block, which is never settled.
    const offset = settledLength(tokens, closed.length);
    let count = 0;
    for (let length = 0; length < offset; count++) length += tokens[count].raw.length;
    if (count > 0) {
      settled = settled.concat(renderTokens(tokens, 0, open, true, count));
      settledText += tail.slice(0, offset);
    }
    return settled.concat(renderTokens(tokens, count, open, false, tokens.length, code));
  };
}

/** Render a whole document at once. */
export function renderMarkdown(text: string): string {
  return renderBlocks(text)
    .map((b) => b.html)
    .join('');
}

/** While a reply is streaming, a code fence may still be open; close it so the layout does not jump. */
function closeOpenFence(text: string): string {
  const fences = text.match(/^(```|~~~)/gm);
  return fences && fences.length % 2 === 1 ? `${text}\n${fences[fences.length - 1]}` : text;
}

