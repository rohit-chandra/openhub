import * as path from 'node:path';
import { pdfContext, PDF_MAX_PAGES } from '../shared/context';
import { MAX_FILE_TEXT, extensionOf, fileSize, fileTypeOf } from '../shared/fileTypes';
import type { FileType, SheetTable } from '../shared/fileTypes';
import { PdfError, extractPdfText } from './pdfText';
import { sniffImage } from './toolImages';
import { isZip, zipEntries, zipRead } from './zip';
import type { ZipEntry } from './zip';

/**
 * The text of a file of (almost) any type, so that every engine can work with it: also those that
 * only take text (Direct BYOK, Copilot) and those whose file tool refuses anything that is not
 * (opencode). Word, Excel, PowerPoint, OpenDocument, RTF, PDF, the list of a ZIP, and text in any
 * common encoding. No dependency, no network, nothing in a file is run: XML is read as text, and
 * entities other than the plain ones are left alone.
 */
export interface FileText {
  type: FileType;
  /** What the model gets; undefined when nothing in the file can be read. */
  text?: string;
  /** `text` is Markdown. */
  markdown?: boolean;
  sheets?: SheetTable[];
  pages?: number;
  /** What the user should know: cut short, no text in it, a password. */
  note?: string;
}

/** The most one part of a document may unpack to. */
const MAX_PART = 96 * 1024 * 1024;
const MAX_ROWS = 20_000;
const MAX_COLUMNS = 200;

export function readFileText(name: string, buf: Buffer): FileText {
  const byName = fileTypeOf(name);
  const image = sniffImage(buf);
  if (image) return { type: 'image' };
  if (buf.subarray(0, 5).toString('latin1') === '%PDF-') return pdf(path.basename(name), buf);
  if (isZip(buf)) return zipped(buf) ?? { type: byName === 'text' ? 'binary' : byName };
  if (buf.subarray(0, 5).toString('latin1') === '{\\rtf') return cut({ type: 'word', text: rtf(buf.toString('latin1')) });
  // The container of the Office formats before 2007, and of a new one with a password.
  if (buf.length > 8 && buf.readUInt32BE(0) === 0xd0cf11e0) {
    const old = /^(doc|xls|ppt)$/.test(extensionOf(name));
    return { type: byName === 'text' ? 'binary' : byName, note: old ? `This is the old .${extensionOf(name)} format. Save it as .${extensionOf(name)}x to have it read.` : 'It is protected with a password.' };
  }
  const text = decodeText(buf);
  if (text !== undefined) return cut({ type: 'text', text });
  return { type: byName === 'text' ? 'binary' : byName };
}

function cut(r: FileText): FileText {
  if (r.text === undefined || r.text.length <= MAX_FILE_TEXT) return r;
  const more = r.text.length - MAX_FILE_TEXT;
  return { ...r, text: `${r.text.slice(0, MAX_FILE_TEXT)}\n… (cut here: ${more.toLocaleString('en-US')} more characters)`, note: r.note ?? 'Long: the first part goes into the message.' };
}

/** Text in UTF-8, UTF-16 or Windows-1252; undefined for anything else. */
export function decodeText(buf: Buffer): string | undefined {
  if (buf.length === 0) return '';
  if (buf[0] === 0xff && buf[1] === 0xfe) return new TextDecoder('utf-16le').decode(buf);
  if (buf[0] === 0xfe && buf[1] === 0xff) return new TextDecoder('utf-16be').decode(buf);
  const head = buf.subarray(0, 8192);
  const zeros = head.reduce((n, c) => n + (c === 0 ? 1 : 0), 0);
  if (zeros > 0) {
    // UTF-16 without its mark: mostly Latin text has a zero in every other byte, always on the same side.
    if (head.length >= 8 && zeros > head.length * 0.3) {
      let even = 0;
      for (let i = 0; i < head.length; i += 2) if (head[i] === 0) even++;
      const side = even > zeros * 0.95 ? 'utf-16be' : even < zeros * 0.05 ? 'utf-16le' : undefined;
      if (side) return new TextDecoder(side).decode(buf);
    }
    return undefined;
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    // Not UTF-8: an older Windows or Mac file, unless it is full of control characters.
    const control = head.reduce((n, c) => n + (c < 32 && c !== 9 && c !== 10 && c !== 12 && c !== 13 && c !== 27 ? 1 : 0), 0);
    return control > head.length * 0.02 ? undefined : new TextDecoder('windows-1252').decode(buf);
  }
}

function pdf(name: string, buf: Buffer): FileText {
  try {
    const { pages, totalPages } = extractPdfText(buf, PDF_MAX_PAGES);
    if (!totalPages) return { type: 'pdf', note: 'No pages could be read. The file may be damaged.' };
    const note = pages.every((p) => !p.trim()) ? 'It has no text: its pages are probably scanned. Claude Code and Anthropic models can still read the file itself.' : totalPages > pages.length ? `It has ${totalPages} pages: the text of the first ${pages.length} is attached.` : undefined;
    return { type: 'pdf', text: pdfContext(name, pages, totalPages), pages: totalPages, note };
  } catch (err) {
    return { type: 'pdf', note: err instanceof PdfError ? err.message : 'It could not be read. The file may be damaged.' };
  }
}

/* ------------------------------------------------------------------- XML */

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const unescapeXml = (s: string): string =>
  s.replace(/&(?:#(\d{1,7})|#x([0-9a-f]{1,6})|(\w+));/gi, (all, dec?: string, hex?: string, word?: string) => {
    if (word) return ENTITY[word] ?? all;
    const code = dec ? Number(dec) : parseInt(hex!, 16);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });

type Token = { open: string; attrs: string; self: boolean } | { close: string } | { text: string };

/** Tags and text in order. Comments, declarations and CDATA marks are skipped. */
function* xml(source: string): Generator<Token> {
  const re = /<!--[\s\S]*?-->|<!\[CDATA\[([\s\S]*?)\]\]>|<[!?][^>]*>|<(\/?)([\w:.-]+)((?:[^>"']|"[^"]*"|'[^']*')*?)(\/?)>|([^<]+)/g;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[6] !== undefined) yield { text: unescapeXml(m[6]) };
    else if (m[1] !== undefined) yield { text: m[1] };
    else if (m[3]) yield m[2] ? { close: m[3] } : { open: m[3], attrs: m[4], self: m[5] === '/' };
  }
}
const attr = (attrs: string, name: string): string | undefined => {
  const m = new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? unescapeXml(m[1] ?? m[2]) : undefined;
};

/* ---------------------------------------------------------------- ZIP kinds */

function zipped(buf: Buffer): FileText | undefined {
  const entries = zipEntries(buf);
  if (!entries) return undefined;
  const byName = new Map(entries.map((e) => [e.name, e]));
  const part = (name: string) => zipRead(buf, byName.get(name), MAX_PART)?.toString('utf8');
  if (byName.has('word/document.xml')) return cut(word(part));
  if (byName.has('xl/workbook.xml')) return sheet(part);
  if (byName.has('ppt/presentation.xml')) return cut(slides(part, entries));
  const mime = part('mimetype')?.trim();
  if (mime?.startsWith('application/vnd.oasis.opendocument.')) return openDocument(mime, part);
  return archive(entries);
}

type Part = (name: string) => string | undefined;

/** Paragraphs, headings, lists and tables of a Word document, as Markdown. What was deleted under "Track changes" is left out. */
function word(part: Part): FileText {
  const doc = part('word/document.xml');
  if (doc === undefined) return { type: 'word', note: 'It could not be read. The file may be damaged.' };
  const { headings: level, lists } = wordStyles(part('word/styles.xml'));
  const out: string[] = [];
  const tables: { rows: string[][]; cell: string[] }[] = [];
  let text = '';
  let heading = 0;
  let list = false;
  let inText = false;
  let skip = 0;
  for (const t of xml(doc)) {
    if ('text' in t) {
      if (inText && !skip) text += t.text;
    } else if ('open' in t) {
      // A text box is in the file twice: once for Word, once (`Fallback`) for older programs.
      if (t.open === 'mc:Fallback' && !t.self) skip++;
      else if (skip) continue;
      else if (t.open === 'w:t') inText = !t.self;
      else if (t.open === 'w:tab') text += '\t';
      else if (t.open === 'w:br' || t.open === 'w:cr') text += '\n';
      else if (t.open === 'w:noBreakHyphen') text += '-';
      else if (t.open === 'w:pStyle') {
        const style = attr(t.attrs, 'w:val') ?? '';
        heading = level.get(style) ?? heading;
        list ||= lists.has(style);
      }
      else if (t.open === 'w:outlineLvl') heading = Math.min(6, Number(attr(t.attrs, 'w:val') ?? 9) + 1) % 10 || heading;
      else if (t.open === 'w:numPr') list = true;
      else if (t.open === 'w:tbl') tables.push({ rows: [], cell: [] });
      else if (t.open === 'w:tr') tables.at(-1)?.rows.push([]);
      else if (t.open === 'w:tc' && tables.length) tables.at(-1)!.cell = [];
    } else if (t.close === 'mc:Fallback') skip = Math.max(0, skip - 1);
    else if (skip) continue;
    else if (t.close === 'w:t') inText = false;
    else if (t.close === 'w:p') {
      const line = text.trim();
      const table = tables.at(-1);
      if (line && table) table.cell.push(line);
      else if (line) out.push(heading && heading <= 6 ? `${'#'.repeat(heading)} ${line}` : list ? `- ${line}` : line);
      text = '';
      heading = 0;
      list = false;
    } else if (t.close === 'w:tc') tables.at(-1)?.rows.at(-1)?.push(tables.at(-1)!.cell.join(' '));
    else if (t.close === 'w:tbl') {
      const done = tables.pop();
      if (done?.rows.length) tables.length ? tables.at(-1)!.cell.push(done.rows.map((r) => r.join(', ')).join('; ')) : out.push(markdownTable(done.rows));
    }
  }
  return finish('word', joinBlocks(out));
}

/** Heading levels and list styles by style id. Names differ by language ("berschrift1"), the outline level does not. */
function wordStyles(styles: string | undefined): { headings: Map<string, number>; lists: Set<string> } {
  const out = new Map<string, number>();
  const lists = new Set<string>();
  let id = '';
  for (const t of xml(styles ?? '')) {
    if (!('open' in t)) continue;
    if (t.open === 'w:style') id = attr(t.attrs, 'w:styleId') ?? '';
    else if (t.open === 'w:name' && id) {
      const name = (attr(t.attrs, 'w:val') ?? '').toLowerCase();
      const n = /^heading (\d)$/.exec(name);
      if (n) out.set(id, Number(n[1]));
      else if (name === 'title') out.set(id, 1);
    } else if (t.open === 'w:outlineLvl' && id && !out.has(id)) {
      const n = Number(attr(t.attrs, 'w:val'));
      if (n >= 0 && n <= 5) out.set(id, n + 1);
    } else if (t.open === 'w:numPr' && id) lists.add(id);
  }
  return { headings: out, lists };
}

/** Every slide's text, in the order they are shown. */
function slides(part: Part, entries: ZipEntry[]): FileText {
  const target = new Map<string, string>();
  for (const t of xml(part('ppt/_rels/presentation.xml.rels') ?? '')) if ('open' in t && t.open === 'Relationship') target.set(attr(t.attrs, 'Id') ?? '', attr(t.attrs, 'Target') ?? '');
  let order: string[] = [];
  for (const t of xml(part('ppt/presentation.xml') ?? '')) if ('open' in t && t.open === 'p:sldId') order.push(target.get(attr(t.attrs, 'r:id') ?? '') ?? '');
  order = order.filter(Boolean).map((f) => (f.startsWith('/') ? f.slice(1) : `ppt/${f}`));
  if (!order.length) order = entries.map((e) => e.name).filter((n) => /^ppt\/slides\/slide\d+\.xml$/.test(n)).sort((a, b) => Number(/\d+/.exec(a)![0]) - Number(/\d+/.exec(b)![0]));
  const out = order.map((name, i) => {
    const lines: string[] = [];
    let text = '';
    let inText = false;
    for (const t of xml(part(name) ?? '')) {
      if ('text' in t) text += inText ? t.text : '';
      else if ('open' in t) {
        if (t.open === 'a:t') inText = !t.self;
        else if (t.open === 'a:br') text += '\n';
      } else if (t.close === 'a:t') inText = false;
      else if (t.close === 'a:p') {
        if (text.trim()) lines.push(text.trim());
        text = '';
      }
    }
    return [`## Slide ${i + 1}`, ...lines].join('\n\n');
  });
  return { ...finish('slides', out.join('\n\n')), pages: order.length };
}

/* ---------------------------------------------------------------- tables */

function sheet(part: Part): FileText {
  const strings: string[] = [];
  let run = '';
  let inText = false;
  let phonetic = false;
  for (const t of xml(part('xl/sharedStrings.xml') ?? '')) {
    if ('text' in t) run += inText && !phonetic ? t.text : '';
    else if ('open' in t) {
      if (t.open === 't') inText = !t.self;
      else if (t.open === 'rPh') phonetic = !t.self;
      else if (t.open === 'si' && t.self) strings.push('');
    } else if (t.close === 't') inText = false;
    else if (t.close === 'rPh') phonetic = false;
    else if (t.close === 'si') {
      strings.push(run);
      run = '';
    }
  }
  const dates = dateStyles(part('xl/styles.xml'));
  const target = new Map<string, string>();
  for (const t of xml(part('xl/_rels/workbook.xml.rels') ?? '')) if ('open' in t && t.open === 'Relationship') target.set(attr(t.attrs, 'Id') ?? '', attr(t.attrs, 'Target') ?? '');
  const sheets: SheetTable[] = [];
  let from1904 = false;
  for (const t of xml(part('xl/workbook.xml') ?? '')) {
    if (!('open' in t)) continue;
    if (t.open === 'workbookPr') from1904 = /^(1|true)$/.test(attr(t.attrs, 'date1904') ?? '');
    if (t.open !== 'sheet') continue;
    const file = target.get(attr(t.attrs, 'r:id') ?? '') ?? '';
    const source = part(file.startsWith('/') ? file.slice(1) : `xl/${file}`);
    if (source !== undefined && file.includes('worksheet')) sheets.push(table(attr(t.attrs, 'name') ?? `Sheet ${sheets.length + 1}`, cells(source, strings, dates, from1904)));
  }
  return asSheets(sheets);
}

/** The cell styles (by index) that show a number as a date or time. */
function dateStyles(styles: string | undefined): Set<number> {
  const custom = new Map<number, string>();
  const out = new Set<number>();
  let inXfs = false;
  let i = 0;
  for (const t of xml(styles ?? '')) {
    if ('close' in t && t.close === 'cellXfs') inXfs = false;
    if (!('open' in t)) continue;
    if (t.open === 'numFmt') custom.set(Number(attr(t.attrs, 'numFmtId')), attr(t.attrs, 'formatCode') ?? '');
    else if (t.open === 'cellXfs') inXfs = !t.self;
    else if (t.open === 'xf' && inXfs) {
      const id = Number(attr(t.attrs, 'numFmtId') ?? 0);
      const code = custom.get(id)?.replace(/"[^"]*"|\\.|\[[^\]]*\]/g, '');
      if ((id >= 14 && id <= 22) || (id >= 45 && id <= 47) || (code !== undefined && /[ymdhs]/i.test(code) && !/general/i.test(code))) out.add(i);
      i++;
    }
  }
  return out;
}

function excelDate(serial: number, from1904: boolean): string {
  const ms = Math.round((serial + (from1904 ? 1462 : 0) - 25569) * 86_400) * 1000;
  if (!Number.isFinite(ms) || Math.abs(ms) > 8e15) return String(serial);
  const iso = new Date(ms).toISOString();
  return serial < 1 ? iso.slice(11, 19) : iso.endsWith('T00:00:00.000Z') ? iso.slice(0, 10) : iso.slice(0, 19).replace('T', ' ');
}

const columnOf = (ref: string): number => [...(/^[A-Z]+/.exec(ref)?.[0] ?? '')].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;

function* cells(source: string, strings: string[], dates: Set<number>, from1904: boolean): Generator<string[]> {
  let row: string[] = [];
  let at = -1;
  let next = 1;
  let type = '';
  let style = 0;
  let value = '';
  let formula = '';
  let read: 'value' | 'formula' | undefined;
  for (const t of xml(source)) {
    if ('text' in t) {
      if (read === 'value') value += t.text;
      else if (read === 'formula') formula += t.text;
    } else if ('open' in t) {
      if (t.open === 'row') {
        const n = Number(attr(t.attrs, 'r') ?? next);
        // Empty rows between two filled ones, but not a million of them.
        for (; next < n && n - next < 50; next++) yield [];
        next = n + 1;
        row = [];
        at = -1;
        if (t.self) yield [];
      } else if (t.open === 'c') {
        const ref = attr(t.attrs, 'r');
        at = ref ? columnOf(ref) : at + 1;
        type = attr(t.attrs, 't') ?? 'n';
        style = Number(attr(t.attrs, 's') ?? 0);
        value = '';
        formula = '';
      } else if (t.open === 'v' || t.open === 't') read = t.self ? undefined : 'value';
      else if (t.open === 'f') read = t.self ? undefined : 'formula';
    } else if (t.close === 'v' || t.close === 't' || t.close === 'f') read = undefined;
    else if (t.close === 'c' && at >= 0 && at < MAX_COLUMNS) {
      while (row.length < at) row.push('');
      // A formula that no program has worked out yet has no value: the formula says more than nothing.
      row[at] = !value && formula ? `=${formula}` : type === 's' ? (strings[Number(value)] ?? '') : type === 'b' ? (value === '1' ? 'TRUE' : 'FALSE') : type === 'n' && value && dates.has(style) ? excelDate(Number(value), from1904) : type === 'n' ? plainNumber(value) : value;
    } else if (t.close === 'row') yield row;
  }
}

/** 214.20000000000002 is what the file holds; 214.2 is what Excel shows. */
const plainNumber = (v: string): string => (/^-?\d+\.\d{12,}$/.test(v) ? String(Number(Number(v).toPrecision(14))) : v);

function table(name: string, rows: Iterable<string[]>): SheetTable {
  const kept: string[][] = [];
  let total = 0;
  for (const r of rows) {
    total++;
    if (kept.length < MAX_ROWS) kept.push(r);
  }
  for (; kept.length && kept.at(-1)!.every((c) => !c); total--) kept.pop();
  return { name, rows: kept, ...(total > kept.length ? { total } : {}) };
}

const csvCell = (c: string): string => (/[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c);

/** Each sheet as CSV under its name. */
function asSheets(sheets: SheetTable[]): FileText {
  const filled = sheets.filter((s) => s.rows.length);
  if (!filled.length) return { type: 'sheet', sheets, note: 'Its sheets are empty.' };
  let text = '';
  for (const s of filled) {
    text += `${text ? '\n\n' : ''}Sheet "${s.name}"${s.total ? ` (the first ${s.rows.length} of ${s.total} rows)` : ''}:\n${s.rows.map((r) => r.map(csvCell).join(',')).join('\n')}`;
    if (text.length > MAX_FILE_TEXT) break;
  }
  return { ...cut({ type: 'sheet', text }), sheets };
}

/* ------------------------------------------------------------ OpenDocument */

function openDocument(mime: string, part: Part): FileText {
  const type: FileType = mime.includes('spreadsheet') ? 'sheet' : mime.includes('presentation') ? 'slides' : 'word';
  const source = part('content.xml');
  if (source === undefined) return { type, note: 'It could not be read. It may be protected with a password.' };
  const out: string[] = [];
  const sheets: SheetTable[] = [];
  let rows: string[][] | undefined;
  let name = '';
  let row: string[] = [];
  let cell = '';
  let repeatRow = 1;
  let repeatCell = 1;
  let text = '';
  let heading = 0;
  let list = 0;
  let depth = 0;
  let quiet = 0;
  let slide = 0;
  for (const t of xml(source)) {
    if ('text' in t) text += depth && !quiet ? t.text : '';
    else if ('open' in t) {
      const n = t.open;
      if (n === 'text:tracked-changes' || n === 'office:annotation') quiet += t.self ? 0 : 1;
      else if (n === 'text:p' || n === 'text:h') {
        if (!t.self) depth++;
        if (n === 'text:h') heading = Math.min(6, Number(attr(t.attrs, 'text:outline-level') ?? 1));
      } else if (n === 'text:s') text += ' '.repeat(Math.min(100, Number(attr(t.attrs, 'text:c') ?? 1)));
      else if (n === 'text:tab') text += '\t';
      else if (n === 'text:line-break') text += '\n';
      else if (n === 'text:list') list += t.self ? 0 : 1;
      else if (n === 'draw:page') out.push(`## Slide ${++slide}`);
      else if (n === 'table:table') {
        rows = [];
        name = attr(t.attrs, 'table:name') ?? '';
      } else if (n === 'table:table-row') {
        row = [];
        repeatRow = Number(attr(t.attrs, 'table:number-rows-repeated') ?? 1);
      } else if (n === 'table:table-cell' || n === 'table:covered-table-cell') {
        cell = '';
        repeatCell = Number(attr(t.attrs, 'table:number-columns-repeated') ?? 1);
        if (t.self) for (let i = 0; i < repeatCell && row.length < MAX_COLUMNS; i++) row.push('');
      }
    } else {
      const n = t.close;
      if (n === 'text:tracked-changes' || n === 'office:annotation') quiet = Math.max(0, quiet - 1);
      else if (n === 'text:p' || n === 'text:h') {
        depth = Math.max(0, depth - 1);
        const line = text.trim();
        if (line && !quiet) {
          if (rows) cell += `${cell ? ' ' : ''}${line}`;
          else out.push(n === 'text:h' ? `${'#'.repeat(heading)} ${line}` : list ? `- ${line}` : line);
        }
        text = '';
      } else if (n === 'text:list') list = Math.max(0, list - 1);
      else if (n === 'table:table-cell' || n === 'table:covered-table-cell') for (let i = 0; i < repeatCell && row.length < MAX_COLUMNS; i++) row.push(cell);
      else if (n === 'table:table-row' && rows) {
        while (row.length && !row.at(-1)) row.pop();
        for (let i = 0; i < (row.length ? repeatRow : Math.min(repeatRow, 50)) && rows.length < MAX_ROWS; i++) rows.push(row);
      } else if (n === 'table:table' && rows) {
        const done = table(name || `Sheet ${sheets.length + 1}`, rows);
        if (type === 'sheet') sheets.push(done);
        else if (done.rows.length) out.push(markdownTable(done.rows));
        rows = undefined;
      }
    }
  }
  return type === 'sheet' ? asSheets(sheets) : cut({ ...finish(type, joinBlocks(out)), ...(slide ? { pages: slide } : {}) });
}

/* --------------------------------------------------------------- the rest */

function archive(entries: ZipEntry[]): FileText {
  const files = entries.filter((e) => !e.name.endsWith('/'));
  const lines = files.slice(0, 2000).map((e) => `${e.name} (${fileSize(e.size)})`);
  if (files.length > lines.length) lines.push(`… and ${files.length - lines.length} more`);
  return cut({ type: 'archive', text: `An archive with ${files.length} ${files.length === 1 ? 'file' : 'files'}. This is its list, not what the files hold:\n${lines.join('\n')}`, note: files.some((e) => e.encrypted) ? 'It is protected with a password.' : undefined });
}

const RTF_SKIP = /^(fonttbl|colortbl|stylesheet|info|pict|object|header|footer|headerf|footerf|headerl|headerr|footerl|footerr|themedata|datastore|listtable|listoverridetable|generator|xmlnstbl|latentstyles|filetbl|revtbl|rsidtbl)$/;

/** The words of an RTF document. */
function rtf(source: string): string {
  let out = '';
  const stack: { skip: boolean; uc: number }[] = [];
  let skip = false;
  let uc = 1;
  let eat = 0;
  const re = /\\([a-z]+)(-?\d+)? ?|\\'([0-9a-f]{2})|\\([^a-z'])|([{}])|[\r\n]+|([^\\{}\r\n]+)/gi;
  for (let m = re.exec(source); m; m = re.exec(source)) {
    if (m[5] === '{') stack.push({ skip, uc });
    else if (m[5] === '}') ({ skip, uc } = stack.pop() ?? { skip: false, uc: 1 });
    else if (m[4] === '*') skip = true;
    else if (m[1]) {
      const w = m[1];
      if (RTF_SKIP.test(w)) skip = true;
      else if (w === 'uc') uc = Number(m[2] ?? 1);
      else if (skip) continue;
      else if (w === 'par' || w === 'line' || w === 'row' || w === 'sect') out += '\n';
      else if (w === 'tab' || w === 'cell') out += '\t';
      else if (w === 'u') {
        out += String.fromCharCode((Number(m[2]) + 65536) % 65536);
        eat = uc;
      } else if (w === 'emdash') out += '—';
      else if (w === 'endash') out += '–';
      else if (w === 'bullet') out += '•';
      else if (/^[lr]quote$/.test(w)) out += "'";
      else if (/^[lr]dblquote$/.test(w)) out += '"';
    } else if (skip) continue;
    else if (m[3]) eat > 0 ? eat-- : (out += new TextDecoder('windows-1252').decode(Uint8Array.of(parseInt(m[3], 16))));
    else if (m[4]) out += m[4] === '~' ? ' ' : m[4] === '_' ? '-' : /[\\{}]/.test(m[4]) ? m[4] : '';
    else if (m[6]) {
      const text = m[6].slice(Math.min(eat, m[6].length));
      eat = Math.max(0, eat - m[6].length);
      out += text;
    }
  }
  return out.replace(/\n{3,}/g, '\n\n').trim();
}

const mdCell = (c: string): string => c.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ');
function markdownTable(rows: string[][]): string {
  const width = Math.max(...rows.map((r) => r.length));
  const line = (r: string[]) => `| ${Array.from({ length: width }, (_, i) => mdCell(r[i] ?? '')).join(' | ')} |`;
  return [line(rows[0]), `|${' --- |'.repeat(width)}`, ...rows.slice(1).map(line)].join('\n');
}
/** Blank lines between blocks, none between the points of a list. */
const joinBlocks = (blocks: string[]): string => blocks.reduce((all, b, i) => (i ? `${all}${b.startsWith('- ') && blocks[i - 1].startsWith('- ') ? '\n' : '\n\n'}${b}` : b), '');
const finish = (type: FileType, text: string): FileText => (text ? { type, text, markdown: true } : { type, note: 'There is no text in it.' });
