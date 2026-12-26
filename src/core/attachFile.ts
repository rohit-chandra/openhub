import { promises as fs } from 'node:fs';
import { pdfLabel } from '../shared/context';
import { TABLE_COLUMNS, TABLE_ROWS, TABLE_TEXT, isDrawingName, isTableName, parseCsv } from '../shared/csv';
import { MAX_UPLOAD_BYTES, extensionOf, fileSize, fileTypeOf, unreadable } from '../shared/fileTypes';
import type { FilePreview, FileType } from '../shared/fileTypes';
import type { Attachment } from '../shared/types';
import { MAX_IMAGE_BYTES } from './attachments';
import { readFileText } from './fileText';
import type { FileText } from './fileText';
import { sniffImage } from './toolImages';

/** Rows of a sheet and characters of a text that the preview shows. */
const PREVIEW_ROWS = 200;
const PREVIEW_COLUMNS = 40;
const PREVIEW_TEXT = 100_000;
const PREVIEW_IMAGE = 25 * 1024 * 1024;

const read = async (file: string, bytes: number): Promise<Buffer> => {
  const h = await fs.open(file, 'r');
  try {
    const buf = Buffer.alloc(bytes);
    let at = 0;
    while (at < bytes) {
      const { bytesRead } = await h.read(buf, at, bytes - at, at);
      if (!bytesRead) break;
      at += bytesRead;
    }
    return buf.subarray(0, at);
  } finally {
    await h.close();
  }
};

/** What is in a file: its picture type, or its text. A file over the limit is known by its name alone. */
async function look(file: string, size: number): Promise<FileText & { image?: string; bytes?: Buffer; plain?: boolean }> {
  const byName = fileTypeOf(file);
  if (size > MAX_UPLOAD_BYTES) return { type: byName, note: `It is larger than ${fileSize(MAX_UPLOAD_BYTES)}.` };
  // A film or a program has nothing to read: its start says enough.
  const bytes = await read(file, byName === 'media' ? Math.min(size, 8192) : size);
  const image = sniffImage(bytes);
  if (image) return { type: 'image', image, bytes };
  if (byName === 'media') return { type: 'media' };
  const found = readFileText(file, bytes);
  // UTF-8 text needs no help: every engine reads it from its place.
  return { ...found, bytes, plain: found.type === 'text' && !bytes.includes(0) && Buffer.from(bytes.toString('utf8'), 'utf8').equals(bytes) };
}

/**
 * A file on this machine as an attachment that every engine can use. Plain text goes by its path,
 * a picture with its bytes, and anything else with the text OpenHub took out of it. A file
 * nothing can be read from (a video, a program) is attached by its name and place alone.
 *
 * `kept`: this is the chat's own copy (see `AttachedFiles`). Its text goes along, because an agent
 * would have to ask before reading outside the project.
 */
export async function attachmentOf(file: string, name: string, options: { kept?: boolean } = {}): Promise<Omit<Attachment, 'id'>> {
  const { size } = await fs.stat(file);
  const at = { name, path: file, size };
  const f = await look(file, size);
  if (f.image) {
    if (size > MAX_IMAGE_BYTES) return { ...at, kind: 'file', mime: 'application/octet-stream', fileType: 'image' };
    return { ...at, kind: 'image', mime: f.image, dataUrl: `data:${f.image};base64,${f.bytes!.toString('base64')}` };
  }
  if (f.plain && !options.kept) return { ...at, kind: 'file', mime: 'text/plain' };
  if (f.plain) return { ...at, kind: 'file', mime: 'text/plain', fileType: 'text', text: f.text };
  const pdf = f.type === 'pdf' ? { mime: 'application/pdf', context: 'pdf' as const, ...(f.pages ? { label: pdfLabel(name, f.pages) } : {}) } : { mime: 'application/octet-stream' };
  return { ...at, kind: 'file', ...pdf, fileType: f.type, ...(f.text !== undefined ? { text: f.text } : {}) };
}

/** What a click on an attached file shows. `reader`: the model's name, for a file it cannot read. */
export async function previewOf(file: string, name: string, reader: string): Promise<FilePreview> {
  const st = await fs.stat(file).catch(() => undefined);
  if (!st) return { name, type: fileTypeOf(name), note: 'This file is not there any more.' };
  if (st.isDirectory()) {
    const names = (await fs.readdir(file, { withFileTypes: true })).map((e) => (e.isDirectory() ? `${e.name}/` : e.name)).sort();
    return { name, type: 'archive', text: names.slice(0, 1000).join('\n'), ...(names.length ? {} : { note: 'This folder is empty.' }) };
  }
  const base = { name, size: st.size };
  const f = await look(file, st.size);
  const drawable = f.image ?? (/^(bmp|avif|ico)$/.test(extensionOf(name)) ? `image/${extensionOf(name).replace('ico', 'x-icon')}` : undefined);
  if (drawable && f.bytes && st.size <= PREVIEW_IMAGE) return { ...base, type: 'image', image: `data:${drawable};base64,${f.bytes.toString('base64')}` };
  if (f.sheets?.some((s) => s.rows.length)) {
    const sheets = f.sheets.filter((s) => s.rows.length).map((s) => ({ name: s.name, rows: s.rows.slice(0, PREVIEW_ROWS).map((r) => r.slice(0, PREVIEW_COLUMNS)), ...(s.rows.length > PREVIEW_ROWS ? { total: s.total ?? s.rows.length } : {}) }));
    return { ...base, type: 'sheet', sheets, ...(f.note ? { note: f.note } : {}) };
  }
  return { ...base, ...textPreview(f, name, reader), ...(f.text === undefined ? {} : drawn(name, f.text)) };
}

/** Every row of a table in a file, or in a text of that name: what "Download" saves. */
export async function tableOf(file: string | undefined, name: string, text: string | undefined, sheet: number): Promise<string[][] | undefined> {
  const st = file ? await fs.stat(file).catch(() => undefined) : undefined;
  const f = file && st?.isFile() ? await look(file, st.size) : undefined;
  if (f?.sheets) return f.sheets.filter((s) => s.rows.length)[sheet]?.rows;
  const from = f?.text ?? text;
  return from !== undefined && isTableName(name) ? parseCsv(from, extensionOf(name) === 'tsv' ? '\t' : undefined) : undefined;
}

/** A CSV as the table it is, an SVG as the picture. An `<img>` runs no scripts and loads nothing. */
function drawn(name: string, text: string): Partial<FilePreview> {
  if (isDrawingName(name) && text.length <= TABLE_TEXT && /<svg[\s>]/i.test(text)) return { type: 'image', image: `data:image/svg+xml;base64,${Buffer.from(text).toString('base64')}`, text: undefined };
  if (!isTableName(name)) return {};
  const rows = parseCsv(text.slice(0, TABLE_TEXT), extensionOf(name) === 'tsv' ? '\t' : undefined);
  if (rows.length < 2) return {};
  const shown = rows.slice(0, TABLE_ROWS + 1).map((r) => r.slice(0, TABLE_COLUMNS));
  // Of a very large file only the start was read: how many rows it has is then not known.
  const cut = text.length > TABLE_TEXT;
  return { type: 'sheet', text: undefined, sheets: [{ name, rows: shown, ...(!cut && rows.length > shown.length ? { total: rows.length } : {}) }], ...(cut ? { note: `The first ${(shown.length - 1).toLocaleString('en-US')} rows of a very large file.` } : {}) };
}

function textPreview(f: FileText, name: string, reader: string): Omit<FilePreview, 'name' | 'size'> {
  if (f.text === undefined) return { type: f.type, note: [f.note, cannot(name, f.type, reader)].filter(Boolean).join(' ') };
  const text = f.text.length > PREVIEW_TEXT ? `${f.text.slice(0, PREVIEW_TEXT)}\n…` : f.text;
  return { type: f.type, text, ...(f.markdown ? { markdown: true } : {}), ...(f.note ? { note: f.note } : text ? {} : { note: 'This file is empty.' }) };
}

function cannot(name: string, type: FileType, reader: string): string {
  const what = unreadable(name, type);
  const verb = what === 'a video' ? 'watch' : what === 'a sound file' ? 'listen to' : 'read';
  return `${reader} can't ${verb} ${type === 'text' ? 'it' : type === 'pdf' || type === 'word' || type === 'sheet' || type === 'slides' ? 'it like this' : what}. It gets the name and place only.`;
}

/** The preview of an attachment that has no file on this machine: its own text or picture. */
export function previewOfContent(a: Pick<Attachment, 'name' | 'mime' | 'dataUrl' | 'text' | 'size'>): FilePreview {
  const special = a.text && !a.dataUrl ? drawn(a.name, a.text) : {};
  if (special.type) return { name: a.name, size: a.size, type: special.type, ...special };
  if (a.dataUrl && a.mime.startsWith('image/')) return { name: a.name, size: a.size, type: 'image', image: a.dataUrl };
  return { name: a.name, size: a.size, type: 'text', text: (a.text ?? '').slice(0, PREVIEW_TEXT), ...(a.text ? {} : { note: 'There is nothing to show for it.' }) };
}
