/**
 * Tables a model wrote as plain text: a code block without a language whose columns are lined up
 * with spaces, or drawn with `|`, `+---+` or `│`. That is also what psql, Spark, kubectl and pandas
 * print. The chat shows them like every other table (`webview/src/table.ts`).
 *
 * Most code blocks without a language are no table (logs, file trees, commands, sketches), and one
 * drawn wrongly is worse than text. So: in doubt `undefined`, and nothing written is ever left out.
 */
import { TABLE_ROWS } from './csv';

/** What a block may be called to be looked at. A block of a real language is never taken for a table. */
export const isPlainLang = (lang: string | undefined): boolean => /^(?:text|txt|plain|plaintext|output|table|ascii)?$/i.test((lang ?? '').trim().split(/\s+/)[0]);

/** Longer than this is output to scroll through, not a table to look at. */
const MOST_TEXT = 200_000;

export function readTextTable(source: string): string[][] | undefined {
  if (source.length > MOST_TEXT) return undefined;
  const lines = source.replace(/\r\n?/g, '\n').split('\n').map((l) => l.trimEnd());
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  return read(lines) ?? withoutFooter(lines);
}

function read(lines: string[]): string[][] | undefined {
  if (lines.length < 3 || lines.length > TABLE_ROWS || lines.includes('')) return undefined;
  return drawn(lines) ?? tabbed(lines) ?? aligned(lines, true) ?? aligned(lines, false) ?? spaced(lines);
}

/** "(3 rows)" of psql and "3 rows in set" of MySQL say what the head of the table says: only then they may go. */
function withoutFooter(lines: string[]): string[][] | undefined {
  const n = /^\(?(\d+) rows?(?: in set.*)?\)?$/.exec(lines[lines.length - 1] ?? '')?.[1];
  if (n === undefined) return undefined;
  const rest = lines.slice(0, -1);
  while (rest.length && !rest[rest.length - 1]) rest.pop();
  const rows = read(rest);
  return rows?.length === Number(n) + 1 ? rows : undefined;
}

/* ------------------------------------------------------- drawn with lines */

const DASHES = /[-=─━═]{3}|^[-=─━═+|│┃║┼╪╬╋]+$/;
/** A line that only separates: `+---+---+`, `|---|:--:|`, `├───┼───┤`, `---+---`, `----  ----`, `═════`. */
const isRule = (line: string): boolean => /^[-=+|: \u2500-\u257f]+$/.test(line) && DASHES.test(line.trim());
const BAR = /(?<!\\)[|│┃║]/;
const JOINT = /[+|\u2502\u2503\u250c-\u254b\u2551-\u2570\u2574-\u257f]/;

/** The cells between the bars of a line; the bars at its ends are the frame. */
function split(line: string, at: RegExp): string[] {
  const cells = line.trim().split(at);
  if (cells.length > 1 && !cells[0]) cells.shift();
  if (cells.length > 1 && !cells[cells.length - 1]) cells.pop();
  return cells.map((c) => c.trim());
}

function drawn(lines: string[]): string[][] | undefined {
  if (!lines.every((l) => BAR.test(l) || isRule(l))) return undefined;
  // What stands between two rules.
  const groups: string[][][] = [[]];
  let width = 0;
  let rule: string | undefined;
  for (const line of lines) {
    if (isRule(line)) {
      // `+---+   +---+` are two boxes of a sketch.
      if (/\s/.test(line.trim()) && !line.includes('|') && !/-\s*\+\s*-/.test(line)) return undefined;
      if (groups[groups.length - 1].length) {
        rule ??= line;
        groups.push([]);
      }
      continue;
    }
    const cells = split(line, BAR).map((c) => c.replace(/\\\|/g, '|'));
    width ||= cells.length;
    if (cells.length !== width) return undefined;
    groups[groups.length - 1].push(cells);
  }
  if (!groups[groups.length - 1].length) groups.pop();
  if (width < 2) return undefined;
  if (groups.length < 2) return checked(groups[0] ?? [], false);
  // A rule without joints only underlines; one with joints has as many parts as there are columns.
  const parts = split(rule!, JOINT).length;
  if (parts > 1 && parts !== width) return undefined;
  const [head, ...body] = groups;
  // With a line under every row, a row may take several lines: the first cell is empty in all but one.
  const rows = body.flatMap((g) => (body.length > 1 && g.slice(1).every((r) => !r[0]) ? [joined(g)] : g));
  return checked([joined(head), ...rows], true);
}

const joined = (lines: string[][]): string[] => lines[0].map((_, i) => lines.map((l) => l[i]).filter(Boolean).join('\n'));

/* ------------------------------------------------- lined up, without lines */

function tabbed(lines: string[]): string[][] | undefined {
  const rows = lines.map((l) => l.split('\t').map((c) => c.trim()));
  return rows[0].length > 1 && rows.every((r) => r.length === rows[0].length) ? checked(rows, false) : undefined;
}

const NO_WIDTH = /\p{M}|\u200b|\u200c|\u200d/u;
const TWO_WIDE = /\p{Emoji_Presentation}|[\u1100-\u115f\u2e80-\ua4cf\uac00-\ud7a3\uf900-\ufaff\ufe30-\ufe6f\uff00-\uff60\uffe0-\uffe6]/u;

/** A line as what stands in each column of the screen. `wide`: an emoji or a CJK letter takes two. */
function columnsOf(line: string, wide: boolean): string[] {
  const out: string[] = [];
  for (const c of line) {
    if (out.length && NO_WIDTH.test(c)) {
      // Behind the letter it belongs to, not on the empty half of a wide one.
      const at = out[out.length - 1] ? out.length - 1 : out.length - 2;
      out[at] += c;
    } else {
      out.push(c);
      if (wide && TWO_WIDE.test(c)) out.push('');
    }
  }
  return out;
}

/** Not a line of a file tree or a sketch, and no tab, whose width nobody knows. */
const plain = (line: string): boolean => isRule(line) || !/[\t|\u2500-\u257f]/.test(line);

/** Columns with a gap that runs through every line. */
function aligned(all: string[], wide: boolean): string[][] | undefined {
  if (isRule(all[0]) || !all.every(plain)) return undefined;
  const under = isRule(all[1]) ? all[1] : undefined;
  const lines = all.filter((l) => !isRule(l)).map((l) => columnsOf(l, wide));
  if (lines.length < 2) return undefined;
  const size = Math.max(...lines.map((l) => l.length));
  const isBlank = (l: string[], i: number) => l[i] === undefined || l[i] === ' ';
  const blank = Array.from({ length: size }, (_, i) => lines.every((l) => isBlank(l, i)));
  const [head] = lines;
  const parts = under?.trim().split(/\s+/).length ?? 1;
  const cuts: { from: number; to: number; sure: boolean }[] = [];
  const first = blank.indexOf(false);
  for (let i = first; i < size; i++) {
    if (!blank[i]) continue;
    let end = i;
    while (blank[end]) end++;
    // One space through all lines is a gap when the names stand further apart there.
    const sure = end - i > 1 || (isBlank(head, i - 1) && !head.slice(i).every((c) => c === ' ')) || (isBlank(head, end) && head.slice(end).some((c) => c !== ' '));
    // A space that only one row has words around is part of what it says.
    if (sure || lines.filter((l) => !isBlank(l, i - 1) && !isBlank(l, end)).length > 1) cuts.push({ from: i, to: end, sure });
    i = end;
  }
  // "x y z" over "1 2 3": one column or three? A rule in pieces says it.
  if (cuts.some((c) => !c.sure) && !(parts > 1 && cuts.length === parts - 1)) return undefined;
  const starts = [first, ...cuts.map((c) => c.to)];
  const ends = [...cuts.map((c) => c.from), size];
  const cell = (l: string[], i: number) => l.slice(starts[i], ends[i]).join('');
  // Steps to the right in the first column say what belongs to what: a table would lose them.
  const firsts = lines.slice(1).map((l) => cell(l, 0)).filter((c) => c.trim());
  if (firsts.some((c) => c.startsWith(' ')) && new Set(firsts.map((c) => c.trimEnd().length)).size > 1) return undefined;
  const rows = lines.map((l) => starts.map((_, i) => cell(l, i).trim()));
  // A wide gap inside a cell is a column that was not found: another line reaches into it.
  if (rows[0].some((c) => c.includes('  ')) || rows.some((r) => r.some((c) => c.includes('   ')))) return undefined;
  // One name over a line is a title.
  if (rows[0].filter(Boolean).length < 2) return undefined;
  return checked(rows, under !== undefined);
}

/** A long cell pushed the rest of its row aside: still a table when every row has the same cells. */
function spaced(all: string[]): string[][] | undefined {
  if (isRule(all[0]) || !all.every((l) => plain(l) && !l.startsWith(' '))) return undefined;
  const rows = all.filter((l) => !isRule(l)).map((l) => l.split(/ {2,}/));
  return rows[0].length > 2 && rows.every((r) => r.length === rows[0].length) ? checked(rows, isRule(all[1])) : undefined;
}

/* --------------------------------------------------------- is it a table? */

/** A figure with its unit ("55", "-10", "3.2%", "120 ms", "$4.50", "2026-12-26"), or a stand-in for one. */
const FIGURE = /^(?:[-+−~≈<>≤≥]?\s?[€$£¥]?\d[\d.,:'/−-]*\s?[%€$£¥\p{L}]{0,3}|[-–—]|n\/a)$/iu;
const YEAR = /^(?:19|20)\d\d$/;
/** What is no name of a column: code, a prompt, a list, a path, "Name:" in front of a value. */
const NO_NAME = /[;{}=<>\\]|\/\/|->|=>|→|:$|^(?:[-*•/@.>+"'[(]|\$\s|\d)|^#./;
/** Words that name columns, for a table without a figure in it. */
const NAMES =
  /(?:^|[\s_/])(?:id|name|type|kind|status|state|result|value|default|description|desc|note|notes|comment|reason|file|path|source|target|column|field|key|table|schema|method|route|endpoint|command|option|flag|setting|parameter|param|category|group|role|owner|user|date|time|version|model|engine|provider|feature|step|stage|phase|action|event|page|before|after|old|new|current|expected|actual|example|meaning|purpose|impact|severity|priority|risk|fix|change|where|what|when|why|who|how)s?$/i;

/** The rows, when the first one names the columns; `ruled`: there is a line under it. */
function checked(rows: string[][], ruled: boolean): string[][] | undefined {
  const [head, ...body] = rows;
  const width = head?.length ?? 0;
  if (width < 2 || body.length < (ruled ? 1 : 2)) return undefined;
  const column = (i: number) => body.map((r) => r[i]).filter(Boolean);
  // Without a name: the numbers in front of the rows (pandas), and remarks behind some of them.
  if (head.some((c, i) => !c && i > 0 && i < width - 1)) return undefined;
  const names = head.filter(Boolean);
  if (names.length < 2 && !ruled) return undefined;
  if (ruled) return names.length ? rows : undefined;

  if (new Set(names.map((n) => n.toLowerCase())).size < names.length) return undefined;
  const named = head.every((c, i) => !c || (c.length <= 40 && (YEAR.test(c) ? !column(i).some((v) => YEAR.test(v)) : /[\p{L}#%]/u.test(c) && !NO_NAME.test(c) && !column(i).includes(c))));
  if (!named || YEAR.test(names[0])) return undefined;

  const figures = head.some((c, i) => i > 0 && c && column(i).length > 1 && column(i).every((v) => FIGURE.test(v)) && column(i).some((v) => /\d/.test(v)));
  const words = names.filter((c) => NAMES.test(c)).length;
  if (figures) return rows;
  if (width === 2) return words === 2 ? rows : undefined;
  const capitals = names.every((c) => c === c.toUpperCase()) && body.some((r) => r.some((c) => c !== c.toUpperCase()));
  return capitals || words > 1 ? rows : undefined;
}
