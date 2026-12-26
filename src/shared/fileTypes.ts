/**
 * What kind of file an attachment is, and what the chat says about it. Shared by the host, which
 * reads the files (`src/core/fileText.ts`), and the webview, which draws the chip and the preview.
 */
export type FileType = 'text' | 'image' | 'word' | 'sheet' | 'slides' | 'pdf' | 'archive' | 'media' | 'binary';

/** The most a file may hold that comes in through the chat (the file window, a drop, a paste). */
export const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;
/** The most text of one file that goes into a message. */
export const MAX_FILE_TEXT = 200_000;

const BY_EXT: Record<string, FileType> = {};
const add = (type: FileType, exts: string) => exts.split(' ').forEach((e) => (BY_EXT[e] = type));
add('image', 'png jpg jpeg gif webp bmp avif heic heif tif tiff ico psd');
add('word', 'docx docm dotx odt rtf doc');
add('sheet', 'xlsx xlsm xltx ods xls');
add('slides', 'pptx pptm ppsx odp ppt');
add('pdf', 'pdf');
add('archive', 'zip jar war apk vsix whl nupkg epub 7z rar tar gz tgz bz2 xz zst');
add('media', 'mp4 m4v mov avi mkv webm mpg mpeg wmv mp3 wav m4a aac ogg oga opus flac wma');
add('binary', 'exe dll so dylib bin dat iso dmg msi deb rpm class o a lib pyc wasm sqlite db ttf otf woff woff2');

export const extensionOf = (name: string): string => /\.([a-z0-9]+)$/i.exec(name.split(/[\\/]/).pop() ?? '')?.[1].toLowerCase() ?? '';

/** By the name alone; `text` for what it does not know. The host looks at the bytes. */
export const fileTypeOf = (name: string): FileType => BY_EXT[extensionOf(name)] ?? 'text';

/** The formats models take as a picture. */
export const isModelImage = (mime: string): boolean => /^image\/(png|jpeg|gif|webp)$/.test(mime);

export interface SheetTable {
  name: string;
  rows: string[][];
  /** Rows of the sheet, when `rows` has only the first of them. */
  total?: number;
}

/** What a click on an attached file shows. */
export interface FilePreview {
  name: string;
  size?: number;
  type: FileType;
  /** A `data:` URL. */
  image?: string;
  text?: string;
  /** `text` is Markdown that OpenHub made of a document. */
  markdown?: boolean;
  sheets?: SheetTable[];
  /** One plain sentence, in place of content or under it. */
  note?: string;
}

/** "18 MB", "36 KB", "120 bytes". */
export function fileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} ${bytes === 1 ? 'byte' : 'bytes'}`;
  const units = ['KB', 'MB', 'GB'];
  let n = bytes / 1024;
  let i = 0;
  for (; n >= 1023.5 && i < units.length - 1; i++) n /= 1024;
  return `${n < 9.95 ? Math.round(n * 10) / 10 : Math.round(n)} ${units[i]}`;
}

/** What a file is that no model can read, for the model and the preview. */
export function unreadable(name: string, type: FileType): string {
  const ext = extensionOf(name);
  if (type === 'media') return /^(mp3|wav|m4a|aac|og[ga]|opus|flac|wma)$/.test(ext) ? 'a sound file' : 'a video';
  if (type === 'image') return 'a picture in a format that models do not take';
  if (type === 'archive') return 'an archive';
  if (/^(doc|xls|ppt)$/.test(ext)) return 'a file in the old Office format';
  return 'a binary file';
}

/** A name the chat proposes for a file, without what a file system does not take; `otherwise` when nothing is left. */
export function fileNameOf(name: unknown, otherwise: string): string {
  // eslint-disable-next-line no-control-regex
  const clean = typeof name === 'string' ? name.replace(/[\\/:*?"<>|\u0000-\u001F]+/g, '-').replace(/^[\s.-]+|[\s.-]+$/g, '').slice(0, 80) : '';
  return clean || otherwise;
}
