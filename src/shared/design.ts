/**
 * The design canvas: `/design a settings screen, three options` makes the model write each design
 * as a fenced `openhub-design` block, and OpenHub draws it on a canvas while it is being written.
 *
 * A design travels in the reply's own text. That is the one thing every engine hands over as it
 * is written: a tool's input can arrive only when it is complete, and two engines cannot write
 * files. The conversation is also where the designs are kept, so they are back after a reload.
 *
 * No `vscode`, no Node.
 */
import { DESIGN_MARKER, PREVIEW_MARKER, addedInstructionsAt } from './htmlPreview';
import type { ChatMessage, EngineId, Part } from './types';

export const DESIGN_LANG = 'openhub-design';

/** One design as a block says it. */
export interface DesignBlock {
  title?: string;
  id?: string;
  name?: string;
  /** How many designs the model said it will draw in all. */
  of?: number;
  width: number;
  height: number;
  html: string;
  /** Still being written: its fence is not closed yet. */
  open: boolean;
}

/** One frame on the canvas. */
export interface DesignBoard {
  id: string;
  name: string;
  width: number;
  height: number;
  html: string;
  /** The model is writing it right now. */
  drawing: boolean;
  /** Its reply ended before it was complete. */
  cut?: boolean;
}

/** The designs of one request (and of the changes to them), under one title. */
export interface DesignDoc {
  key: string;
  title: string;
  boards: DesignBoard[];
  /** How many the model said it will draw; frames that are not written yet are shown empty. */
  of: number;
}

/** What the canvas shows. */
export interface DesignView {
  engine: EngineId;
  sessionId: string;
  sessionTitle: string;
  docs: DesignDoc[];
  /** A reply is being written. */
  busy: boolean;
  /** Whether the engine can change the project's files, or only answer with code. */
  editsFiles: boolean;
  engineName: string;
  /** The colour of the model's maker, as in the chat; none when the user turned those off. */
  accent?: string;
  /** Another conversation is open in the chat now. */
  away?: boolean;
  /** The design to bring into view; a new number each time it is asked for. */
  focus?: { key: string; n: number };
}

export type DesignAction =
  | { kind: 'open'; key?: string }
  /** `part`: what was clicked, in words ("button \"Show my ticket\""); `code`: how its markup starts. Without them the whole design is meant. */
  | { kind: 'comment'; key: string; id: string; text: string; part?: string; code?: string }
  | { kind: 'build'; key: string; id: string }
  | { kind: 'copy'; key: string; id: string }
  | { kind: 'stop' }
  /** Back to the conversation the designs belong to. */
  | { kind: 'goto' };

export const MAX_BOARDS = 12;
/** A longer design is cut here: nobody writes one by hand, and the canvas draws it many times a second. */
export const MAX_HTML = 300_000;
const WIDTH = { min: 160, max: 1920, usual: 390 };
const HEIGHT = { min: 80, max: 2400, usual: 760 };

const clamp = (v: string | undefined, r: { min: number; max: number; usual: number }): number => {
  const n = Math.round(Number.parseFloat(v ?? ''));
  return Number.isFinite(n) && n > 0 ? Math.min(r.max, Math.max(r.min, n)) : r.usual;
};
const words = (v: string | undefined, max: number): string | undefined => {
  const t = v?.replace(/\s+/g, ' ').trim();
  return t ? t.slice(0, max) : undefined;
};

/** `title="Sign in" id=A of=3`: the words after the language of a fence. Quotes may be missing or curly. */
function attributes(info: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of info.matchAll(/([a-z]+)\s*=\s*(?:"([^"]*)"|“([^”]*)”|'([^']*)'|([^\s"']+))/gi)) out[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? m[5];
  return out;
}

const FENCE = /^ {0,3}(`{3,}|~{3,})[ \t]*openhub-design(?![\w-])([^\n]*)(\n|$)/gm;

export interface DesignText {
  /** The reply's words before its first design, without a fence line that is only half there. */
  before: string;
  blocks: DesignBlock[];
  /** What it wrote after or between them. */
  after: string;
}

/**
 * A reply's text taken apart: words and designs. Works on a text that is still growing; the last
 * block is `open` until its closing fence is there. `live`: more may come, so a line that could
 * become the start of a design is held back rather than shown as code for a moment.
 */
export function splitDesigns(text: string, live = false): DesignText {
  if (!text.includes(DESIGN_LANG)) return { before: live ? withoutHalfFence(text) : text, blocks: [], after: '' };
  const blocks: DesignBlock[] = [];
  const rest: string[] = [];
  let at = 0;
  let before: string | undefined;
  FENCE.lastIndex = 0;
  for (let m = FENCE.exec(text); m; m = FENCE.exec(text)) {
    const words_ = text.slice(at, m.index);
    if (before === undefined) before = words_;
    else rest.push(words_);
    // The line with its title and size is not finished: there is nothing to draw yet.
    if (!m[3]) return { before, blocks, after: rest.join('').trim() };
    const from = m.index + m[0].length;
    const close = new RegExp(`^ {0,3}\\${m[1][0]}{${m[1].length},}[ \\t]*$`, 'gm');
    close.lastIndex = from;
    const end = close.exec(text);
    const a = attributes(m[2]);
    const of = Math.round(Number(a.of));
    blocks.push({
      title: words(a.title, 80),
      id: a.id?.replace(/[^\w-]/g, '').slice(0, 12) || undefined,
      name: words(a.name, 60),
      ...(of > 0 ? { of: Math.min(MAX_BOARDS, of) } : {}),
      width: clamp(a.width, WIDTH),
      height: clamp(a.height, HEIGHT),
      html: text.slice(from, end ? end.index : undefined).slice(0, MAX_HTML),
      open: !end,
    });
    at = end ? end.index + end[0].length : text.length;
    FENCE.lastIndex = at;
  }
  if (before === undefined) return { before: live ? withoutHalfFence(text) : text, blocks: [], after: '' };
  rest.push(text.slice(at));
  const after = rest.join('');
  return { before, blocks, after: (live ? withoutHalfFence(after) : after).trim() };
}

/** Without a last line that is the beginning of a design's fence (`` ```openhub-de ``). */
function withoutHalfFence(text: string): string {
  const line = text.lastIndexOf('\n') + 1;
  const m = /^ {0,3}(?:`{1,}|~{1,})[ \t]*([\w-]*)$/.exec(text.slice(line));
  return m && DESIGN_LANG.startsWith(m[1]) ? text.slice(0, line) : text;
}

export function slug(title: string): string {
  return (
    title
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 48)
      .replace(/-+$/, '') || 'design'
  );
}

/** Parts are never changed in place, so what one says is read once. */
const read = new WeakMap<Part, DesignBlock[]>();
function blocksOf(part: Part): DesignBlock[] {
  if (part.type !== 'text' || !part.text.includes(DESIGN_LANG)) return [];
  let b = read.get(part);
  if (!b) read.set(part, (b = splitDesigns(part.text).blocks));
  return b;
}

const LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

/**
 * Every design of a conversation, oldest request first. A later block with the same title and id
 * takes the place of the earlier one: that is how a change to a design arrives.
 */
export function collectDesigns(messages: readonly ChatMessage[], busy: boolean): DesignDoc[] {
  const docs = new Map<string, DesignDoc>();
  let latest: DesignDoc | undefined;
  for (let i = 0; i < messages.length; i++) {
    const m = messages[i];
    if (m.role !== 'assistant') continue;
    // Only the last reply can still be written.
    const live = busy && i === messages.length - 1 && !m.completedAt;
    for (const p of m.parts) {
      for (const b of blocksOf(p)) {
        const title: string = b.title ?? latest?.title ?? 'Design';
        const key = slug(title);
        let doc = docs.get(key);
        if (!doc) docs.set(key, (doc = { key, title, boards: [], of: 0 }));
        const id: string = b.id ?? LETTERS[doc.boards.length] ?? String(doc.boards.length + 1);
        const board: DesignBoard = { id, name: b.name ?? '', width: b.width, height: b.height, html: b.html, drawing: b.open && live, ...(b.open && !live ? { cut: true } : {}) };
        const old = doc.boards.findIndex((x) => x.id === id);
        if (old >= 0) doc.boards[old] = { ...board, name: b.name ?? doc.boards[old].name };
        else if (doc.boards.length < MAX_BOARDS) doc.boards.push(board);
        // Frames are promised only while the reply that promised them is being written.
        doc.of = Math.max(doc.boards.length, live ? Math.max(b.of ?? 0, doc.of) : 0);
        latest = doc;
      }
    }
  }
  // The one that was drawn or changed last goes last.
  if (latest) {
    docs.delete(latest.key);
    docs.set(latest.key, latest);
  }
  return [...docs.values()];
}

/** The frame being drawn, if one is. */
export function drawingNow(docs: readonly DesignDoc[]): { doc: DesignDoc; board: DesignBoard; index: number } | undefined {
  for (const doc of docs) {
    const index = doc.boards.findIndex((b) => b.drawing);
    if (index >= 0) return { doc, board: doc.boards[index], index };
  }
  return undefined;
}

/**
 * How much of a design's markup can be drawn when `n` characters are to be shown: never half a tag
 * or half an entity (they would flash as text), and a stylesheet or a comment only as a whole.
 */
export function drawable(html: string, n: number): number {
  if (n >= html.length) n = html.length;
  let cut = n;
  const head = html.slice(0, cut);
  for (const [open, close] of [
    ['<style', '</style'],
    ['<script', '</script'],
    ['<!--', '-->'],
  ] as const) {
    const lower = head.toLowerCase();
    const from = lower.lastIndexOf(open);
    if (from < 0 || from >= cut) continue;
    const end = lower.indexOf(close, from + open.length);
    if (end === -1 || lower.indexOf('>', end) === -1) cut = from;
  }
  const lt = html.lastIndexOf('<', cut - 1);
  if (lt >= 0 && lt < cut) {
    const gt = html.indexOf('>', lt);
    if (gt === -1 || gt >= cut) cut = lt;
  }
  const amp = /&[#\w]{0,10}$/.exec(html.slice(Math.max(0, cut - 12), cut));
  if (amp) cut -= amp[0].length;
  // Not between the halves of a character outside the basic plane.
  if (cut > 0 && cut < html.length && (html.charCodeAt(cut - 1) & 0xfc00) === 0xd800) cut--;
  return cut;
}

/* ------------------------------------------------------------ what the tab is sent */

export type DesignUpdate = { type: 'designs'; view: DesignView } | { type: 'designText'; key: string; id: string; at: number; text: string };

/**
 * What to tell the canvas: usually a few more characters of the design being drawn, else the whole
 * view. `undefined`: nothing changed.
 */
export function designUpdate(before: DesignView | undefined, now: DesignView): DesignUpdate | undefined {
  if (!before) return { type: 'designs', view: now };
  if (before === now) return undefined;
  const d = drawingNow(now.docs);
  const was = d && before.docs.find((x) => x.key === d.doc.key)?.boards.find((b) => b.id === d.board.id);
  if (d && was?.drawing && d.board.html.length > was.html.length && d.board.html.startsWith(was.html)) {
    const same = JSON.stringify(outline(before)) === JSON.stringify(outline(now));
    if (same) return { type: 'designText', key: d.doc.key, id: d.board.id, at: was.html.length, text: d.board.html.slice(was.html.length) };
  }
  return JSON.stringify(before) === JSON.stringify(now) ? undefined : { type: 'designs', view: now };
}
/** Everything but the markup of what is being drawn. */
const outline = (v: DesignView) => ({ ...v, docs: v.docs.map((d) => ({ ...d, boards: d.boards.map((b) => (b.drawing ? { ...b, html: '' } : b)) })) });

/** The view after an update; the same object when the update does not fit it (the next whole view repairs that). */
export function applyDesignUpdate(view: DesignView | undefined, u: DesignUpdate): DesignView | undefined {
  if (u.type === 'designs') return u.view;
  if (!view) return view;
  return {
    ...view,
    docs: view.docs.map((d) => (d.key !== u.key ? d : { ...d, boards: d.boards.map((b) => (b.id !== u.id || b.html.length !== u.at ? b : { ...b, html: b.html + u.text })) })),
  };
}

/* ------------------------------------------------------------ what the model is told */

const HOW = [
  `Draw designs on OpenHub's design canvas. For each design write one fenced code block of the language ${DESIGN_LANG}. OpenHub draws it on the canvas while you write it; the user does not see the code.`,
  `The opening line of a block carries its details after the language, all on that line: title="Booking confirmation" id="A" of="3" name="calm summary" width="390" height="760". The title is the same for all designs of one request; ids go A, B, C; "of" is how many you will draw in all; the name says in two to four words what is different about this one; width and height are the screen in pixels (phone 390 by 760, tablet 820 by 1100, desktop 1280 by 800).`,
  'Inside: a self-contained HTML fragment with one root element that fills the frame. Style it with style attributes; use a <style> element only for what they cannot do (hover, media queries), and put it first. No scripts, no links to anything outside: no web fonts, no remote pictures. Draw pictures and icons as inline SVG.',
  'The user watches it grow, so write from top to bottom in the order it is seen, and give a box its size and colours when you open it.',
  'Use real words and believable content, text of at least 13 px with enough contrast, and spacing that is even. Follow the look the user names, or the look of the project when it is about this project: read its styles first if you can.',
];
const NEW = 'Unless the user asks for another number, draw three designs that differ in idea and layout, not only in colour. First say in one or two sentences what the directions are, then write the blocks one after another, then stop. Do not write files for this.';

/** The message sent for `/design <request>`. */
export function designPrompt(request: string): string {
  return `${request.trim()}\n\n${DESIGN_MARKER}\n${[...HOW, NEW].join('\n')}`;
}

/** "Mock up", "wireframe", "show me three designs of …": a request to look at something, not to change code. */
const ASKS = [
  /\b(?:mocks?[- ]?ups?|wireframes?)\b/,
  /\b(?:show|draw|make|create|give|do|see)\b(?:\W+[\w'-]+){0,4}?\W+mocks\b/,
  /\bmock\s+(?:up|something|a|an|the)\b/,
  /\b(?:show|draw|make|create|give|sketch|come up with|suggest|propose)\b(?:\W+[\w'-]+){0,5}?\W+(?:designs?|design (?:options|ideas|directions|variants)|layouts?)\b(?!\s+(?:pattern|system|doc|document|review|decision|token))/,
  /^(?:please\s+|can you\s+|could you\s+)?design\s+(?:me\s+|us\s+)?(?:a|an|the|some|two|three|four|\d)\b(?:\W+[\w'-]+){0,6}?\W+(?:screen|page|layout|ui|interface|dashboard|form|poster|flyer|card|banner|app|website|landing|menu|modal|dialog|header|sidebar|widget)s?\b/,
];
/** Mocks of tests, and work on code that only has "design" in its name. */
const NOT = /\b(?:unit tests?|test doubles?|jest|vitest|pytest|sinon|mock(?:ed|ing|s)?\s+(?:the\s+)?(?:api|server|service|data|function|module|class|response|request|object|database|client|llm)|mock[- ]?(?:up )?(?:data|server|api)|mocks?\s+(?:for|of)\s+(?:[\w'-]+\s+){0,3}(?:api|server|service|data|function|module|class|response|request|database|client|tests?)|system design|design patterns?|api design|database|schema|refactor|bug|architecture|implement(?:ed|ing)?|code it|build it)\b/;

export function wantsDesign(message: string): boolean {
  const text = message.replace(/```[\s\S]*?(?:```|$)/g, ' ').replace(/`[^`]*`/g, ' ').slice(0, 4000).toLowerCase().trim();
  return !!text && !NOT.test(text) && ASKS.some((p) => p.test(text));
}

/** The message as it is sent: with the instructions when it asks for designs to look at, else untouched. */
export function withDesignInstructions(message: string): string {
  if (addedInstructionsAt(message) !== -1 || !wantsDesign(message)) return message;
  return `${message}\n\n${DESIGN_MARKER}\n${[...HOW, NEW].join('\n')}`;
}

/** A comment on a design, as a message: what the user sees, then what only the model needs. */
export function designChangePrompt(doc: Pick<DesignDoc, 'title'>, board: Pick<DesignBoard, 'id' | 'name' | 'width' | 'height'>, text: string, part?: string, code?: string): string {
  const what = part ? `Design ${board.id}, ${part}:` : `Design ${board.id}:`;
  // Double quotes end a value; the title's key ignores punctuation, so the design is still found.
  const plain = (s: string) => s.replace(/"/g, "'");
  const attrs = `title="${plain(doc.title)}" id="${board.id}" of="1" name="${plain(board.name)}" width="${board.width}" height="${board.height}"`;
  return `${what}\n${text.trim()}\n\n${DESIGN_MARKER}\n${[
    `This is about design ${board.id} of "${doc.title}" on the design canvas.${code ? ` The part the user clicked begins with: ${code}` : ''}`,
    `Change what is asked and nothing else. Write the whole design again as one ${DESIGN_LANG} block with this on its opening line: ${attrs}. It takes the place of the one on the canvas. Say in one sentence what you changed. Do not write the other designs again and do not write files.`,
    HOW[2],
  ].join('\n')}`;
}

/** "Build this" on a design. `file`: where the design was saved for an agent that works on files. */
export function designBuildPrompt(doc: Pick<DesignDoc, 'title'>, board: Pick<DesignBoard, 'id' | 'name'>, file: string | undefined): string {
  const lines = file
    ? [
        `The user chose design ${board.id}${board.name ? ` ("${board.name}")` : ''} of "${doc.title}". It is saved in ${file}: read it first.`,
        "Build it in this project as real code. Look at how the project makes its screens and use its framework, components, styles and conventions; do not paste the design's markup as it is. Keep the design's layout, words and colours. Make it work with the keyboard and at other widths.",
        `Do not write an ${DESIGN_LANG} block. When you are done, say which files you changed and how to see the result.`,
      ]
    : [
        `The user chose design ${board.id}${board.name ? ` ("${board.name}")` : ''} of "${doc.title}", which you wrote above. You cannot change files here, so answer with the finished code, complete and ready to copy, with the file name over each part.`,
        "Use the framework the user's project uses if you know it, else ask in one sentence or use plain HTML and CSS. Keep the design's layout, words and colours. Make it work with the keyboard and at other widths.",
        `Do not write an ${DESIGN_LANG} block.`,
      ];
  return `Build design ${board.id} of "${doc.title}"\n\n${DESIGN_MARKER}\n${lines.join('\n')}`;
}

/**
 * A message on its way back into the message box (it was refused, or is to be changed): as the
 * user would type it, without the instructions that were added, so that sending it adds them again.
 */
export function backToBox(text: string): string {
  const at = addedInstructionsAt(text);
  if (at === -1) return text;
  const typed = text.slice(0, at).trimEnd();
  if (text.startsWith(PREVIEW_MARKER, at)) return `/preview ${typed}`;
  // A change to a design, or "Build design A": the conversation already tells the model how, and its words say which design.
  if (text.startsWith(DESIGN_MARKER, at) && !/^(?:Design \w+(?:, [^\n]*)?:\n|Build design )/.test(typed)) return `/design ${typed}`;
  return typed;
}

/** A design as a page of its own, for the file "Build this" saves and for Copy HTML. */
export function designPage(doc: Pick<DesignDoc, 'title'>, board: DesignBoard): string {
  const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return `<!doctype html>\n<html lang="en">\n<head>\n<meta charset="utf-8">\n<meta name="viewport" content="width=device-width, initial-scale=1">\n<title>${esc(doc.title)}: ${esc(board.id)}${board.name ? `, ${esc(board.name)}` : ''}</title>\n<style>*{box-sizing:border-box}body{margin:0;font-family:system-ui,sans-serif}</style>\n</head>\n<body>\n${board.html.trim()}\n</body>\n</html>\n`;
}
