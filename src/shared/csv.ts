/** CSV and TSV as rows and cells, for the table a reply or a file is shown as. */

/** What a table draws at most; more would make the chat slow. */
export const TABLE_ROWS = 1000;
export const TABLE_COLUMNS = 100;
/** Text read for a table: enough for its first rows, whatever the file holds. */
export const TABLE_TEXT = 5_000_000;

export const isTableName = (name: string): boolean => /\.(csv|tsv)$/i.test(name);
export const isDrawingName = (name: string): boolean => /\.svg$/i.test(name);

const SEPARATORS = [',', ';', '\t', '|'];

/** The separator used most often in the first line, outside of quotes. */
export function separatorOf(text: string): string {
  const counts = new Map(SEPARATORS.map((s) => [s, 0]));
  let quoted = false;
  for (const c of text) {
    if (c === '"') quoted = !quoted;
    else if (c === '\n' && !quoted) break;
    else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0][0];
}

/** Rows of a CSV text (RFC 4180, any line ending, a byte order mark, Excel's "sep=;"). Empty lines are left out. */
export function parseCsv(source: string, separator?: string): string[][] {
  let text = source.replace(/^\uFEFF/, '');
  const named = /^sep=(.)\r?\n/i.exec(text);
  if (named) text = text.slice(named[0].length);
  const sep = named?.[1] ?? separator ?? separatorOf(text);
  const rows: string[][] = [];
  let row: string[] = [];
  let from = 0;
  let cell = '';
  let quoted = false;
  /** A cell starts here: only there does a quote open one. */
  let start = true;
  const endCell = (at: number) => {
    row.push(cell + text.slice(from, at));
    cell = '';
    from = at + 1;
    start = true;
  };
  const endRow = () => {
    if (row.some((c) => c.trim())) rows.push(row);
    row = [];
  };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') continue;
      cell += text.slice(from, i);
      if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
      from = i + 1;
    } else if (c === '"' && start) {
      quoted = true;
      from = i + 1;
      start = false;
    } else if (c === sep) endCell(i);
    else if (c === '\n' || c === '\r') {
      endCell(i);
      endRow();
      if (c === '\r' && text[i + 1] === '\n') from = ++i + 1;
    } else start = false;
  }
  if (from < text.length || cell || row.length) endCell(text.length);
  endRow();
  return rows;
}

const NUMBER = /^[-+−]?(?:[€$£¥]\s?)?\d[\d.,' ]*(?:\s?(?:%|[€$£¥]))?$/;

/** Which columns hold only numbers: those are aligned to the end. `rows` without the head. */
export function numberColumns(rows: readonly (readonly string[])[], width: number): boolean[] {
  return Array.from({ length: width }, (_, i) => {
    const filled = rows.map((r) => (r[i] ?? '').trim()).filter(Boolean);
    return filled.length > 0 && filled.every((c) => NUMBER.test(c));
  });
}

/** Cells as text that a spreadsheet pastes into cells of its own: tabs between, one line a row. */
export const toTsv = (rows: readonly (readonly string[])[]): string => rows.map((r) => r.map((c) => (/[\t\n\r"]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c)).join('\t')).join('\n');

const escaped = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\r\n|\r|\n/g, '<br>');
/** Excel would run a cell that starts like a formula, and take the zeros off "00123": both are said to be text. */
const asText = (c: string) => /^\s*[=@]/.test(c) || /^[+-](?![\d.,])/.test(c) || /^0\d/.test(c);

/** The same as a table for the clipboard, for programs that take one (Excel, Word, Google Docs, mail). */
export function toHtmlTable(rows: readonly (readonly string[])[]): string {
  const line = (r: readonly string[], tag: string) => `<tr>${r.map((c) => `<${tag}${asText(c) ? ` style="mso-number-format:'\\@'"` : ''}>${escaped(c)}</${tag}>`).join('')}</tr>`;
  const [head, ...body] = rows;
  return `<table><thead>${head ? line(head, 'th') : ''}</thead><tbody>${body.map((r) => line(r, 'td')).join('')}</tbody></table>`;
}

/** Rows as a CSV file (RFC 4180). */
export const toCsv = (rows: readonly (readonly string[])[]): string => rows.map((r) => r.map((c) => (/[",\n\r]/.test(c) || c !== c.trim() ? `"${c.replace(/"/g, '""')}"` : c)).join(',')).join('\r\n') + '\r\n';

/** Rows as the chat sent them, or nothing when they are something else. */
export function cellRows(v: unknown): string[][] | undefined {
  if (!Array.isArray(v) || v.length > 200_000) return undefined;
  return v.every((r) => Array.isArray(r) && r.every((c) => typeof c === 'string')) ? (v as string[][]) : undefined;
}

/** A cell as a number and how a spreadsheet shows it. */
export interface CellNumber {
  value: number;
  format: 'plain' | 'thousands' | 'percent';
  decimals: number;
}

const PLAIN = /^[-−]?(?:0|[1-9]\d*)(?:\.\d+)?$/;
const THOUSANDS = /^[-−]?[1-9]\d{0,2}(?:,\d{3})+(?:\.\d+)?$/;

/**
 * The numbers of a column, by row; a cell that is none stays text. Only when every cell with a digit
 * is written the English way: in "3,50" or beside "1.204,00" a guess would change what it says. A
 * number with zeros in front or more than fifteen digits is a name (a postcode, a card), not a sum.
 */
export function columnNumbers(cells: readonly string[]): (CellNumber | undefined)[] {
  const out = cells.map((raw): CellNumber | undefined => {
    const c = raw.trim();
    const percent = /\s?%$/.test(c);
    const n = percent ? c.replace(/\s?%$/, '') : c;
    if (!PLAIN.test(n) && !THOUSANDS.test(n)) return undefined;
    if (n.replace(/\D/g, '').length > 15) return undefined;
    const value = Number(n.replace(/,/g, '').replace('−', '-'));
    return { value: percent ? Number((value / 100).toPrecision(15)) : value, format: percent ? 'percent' : THOUSANDS.test(n) ? 'thousands' : 'plain', decimals: n.split('.')[1]?.length ?? 0 };
  });
  return cells.some((c, i) => /\d/.test(c) && !out[i]) ? cells.map(() => undefined) : out;
}

export const rowsWord = (n: number) => `${n.toLocaleString('en-US')} ${n === 1 ? 'row' : 'rows'}`;
/** "6 rows", or "First 1,000 of 1,204 rows". */
export const rowsNote = (shown: number, total: number): string => (total > shown ? `First ${shown.toLocaleString('en-US')} of ${rowsWord(total)}` : rowsWord(total));
