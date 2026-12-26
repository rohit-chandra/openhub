import { deflateRawSync } from 'node:zlib';
import { columnNumbers } from '../shared/csv';

/**
 * A table as an Excel file (Office Open XML), with one sheet: the first row in bold and held in
 * place, numbers as numbers, everything else as text. A cell never becomes a formula, whatever it
 * starts with. Written by hand: a few small XML files in a ZIP need no library.
 */
const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
export function crc32(b: Uint8Array): number {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function zip(files: [name: string, text: string][]): Buffer {
  const parts: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, text] of files) {
    const raw = Buffer.from(text);
    const data = deflateRawSync(raw);
    const n = Buffer.from(name);
    // Version, UTF-8 names, deflate, the first day a ZIP knows, checksum, sizes, length of the name.
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0);
    head.writeUInt16LE(0x800, 2);
    head.writeUInt16LE(8, 4);
    head.writeUInt16LE(0x21, 8);
    head.writeUInt32LE(crc32(raw), 10);
    head.writeUInt32LE(data.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(n.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), head, n, data);
    const more = Buffer.alloc(14);
    more.writeUInt32LE(at, 10);
    list.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), head, more, n);
    at += 30 + n.length + data.length;
  }
  const central = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, central, end]);
}

// Characters XML does not allow, and halves of a pair, would make Excel "repair" the file.
// eslint-disable-next-line no-control-regex
const BAD = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]|[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g;
const xml = (s: string) => s.replace(BAD, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const HEAD = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n';
const MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
const REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const PACK = 'http://schemas.openxmlformats.org/package/2006';
/** The most Excel takes. */
const MAX_ROWS = 1_048_576;
const MAX_COLUMNS = 16_384;
const MAX_CELL = 32_767;

function columnName(i: number): string {
  let s = '';
  for (let n = i + 1; n > 0; n = Math.floor((n - 1) / 26)) s = String.fromCharCode(65 + ((n - 1) % 26)) + s;
  return s;
}

export function writeXlsx(table: readonly (readonly string[])[], sheet = 'Table'): Buffer {
  const rows = table.slice(0, MAX_ROWS);
  const width = Math.min(MAX_COLUMNS, rows.reduce((w, r) => Math.max(w, r.length), 0));
  const numbers = Array.from({ length: width }, (_, c) => columnNumbers(rows.slice(1).map((r) => r[c] ?? '')));
  // Style 0 is plain and 1 the bold head; the others are made as numbers need them.
  const styles: string[] = [];
  const styleOf = (code: string): number => {
    let i = styles.indexOf(code);
    if (i < 0) i = styles.push(code) - 1;
    return i + 2;
  };
  const names = Array.from({ length: width }, (_, c) => columnName(c));
  const cell = (text: string, r: number, c: number): string => {
    const at = `${names[c]}${r + 1}`;
    const n = r > 0 ? numbers[c][r - 1] : undefined;
    if (n) {
      const code = `${n.format === 'thousands' ? '#,##0' : '0'}${n.decimals ? `.${'0'.repeat(n.decimals)}` : ''}${n.format === 'percent' ? '%' : ''}`;
      return `<c r="${at}"${code === '0' ? '' : ` s="${styleOf(code)}"`}><v>${n.value}</v></c>`;
    }
    return text ? `<c r="${at}"${r === 0 ? ' s="1"' : ''} t="inlineStr"><is><t xml:space="preserve">${xml(text.slice(0, MAX_CELL))}</t></is></c>` : '';
  };
  const body = rows.map((r, i) => `<row r="${i + 1}">${r.slice(0, width).map((t, c) => cell(t, i, c)).join('')}</row>`).join('');
  const widths = names.map((_, c) => Math.min(60, Math.max(8, ...rows.slice(0, 200).map((r) => (r[c] ?? '').length + 2))));
  const formats = styles.map((code, i) => `<numFmt numFmtId="${164 + i}" formatCode="${xml(code)}"/>`).join('');
  const xf = (more: string) => `<xf xfId="0" fillId="0" borderId="0" ${more}/>`;
  return zip([
    ['[Content_Types].xml', `${HEAD}<Types xmlns="${PACK}/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`],
    ['_rels/.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${REL}/officeDocument" Target="xl/workbook.xml"/></Relationships>`],
    ['xl/workbook.xml', `${HEAD}<workbook xmlns="${MAIN}" xmlns:r="${REL}"><sheets><sheet name="${xml(sheet)}" sheetId="1" r:id="rId1"/></sheets></workbook>`],
    ['xl/_rels/workbook.xml.rels', `${HEAD}<Relationships xmlns="${PACK}/relationships"><Relationship Id="rId1" Type="${REL}/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${REL}/styles" Target="styles.xml"/></Relationships>`],
    ['xl/styles.xml', `${HEAD}<styleSheet xmlns="${MAIN}">${styles.length ? `<numFmts count="${styles.length}">${formats}</numFmts>` : ''}<fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="${styles.length + 2}">${xf('numFmtId="0" fontId="0"')}${xf('numFmtId="0" fontId="1" applyFont="1"')}${styles.map((_, i) => xf(`numFmtId="${164 + i}" fontId="0" applyNumberFormat="1"`)).join('')}</cellXfs><cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles></styleSheet>`],
    ['xl/worksheets/sheet1.xml', `${HEAD}<worksheet xmlns="${MAIN}"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>${width ? `<cols>${widths.map((w, c) => `<col min="${c + 1}" max="${c + 1}" width="${w}" customWidth="1"/>`).join('')}</cols>` : ''}<sheetData>${body}</sheetData></worksheet>`],
  ]);
}
