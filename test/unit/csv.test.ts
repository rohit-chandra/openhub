import { describe, expect, it } from 'vitest';
import { numberColumns, parseCsv, separatorOf, toHtmlTable, toTsv } from '../../src/shared/csv';
import { isDrawing, isPreviewable } from '../../src/shared/htmlPreview';

describe('reading CSV', () => {
  it('takes quotes, separators and line breaks inside cells, and any line ending', () => {
    expect(parseCsv('a,b\r\n"x, y","say ""hi"""\r\n"two\nlines",3')).toEqual([['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', '3']]);
    expect(parseCsv('a,b\r1,2\r')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b,c\n1,,\n,,3\n')).toEqual([['a', 'b', 'c'], ['1', '', ''], ['', '', '3']]);
    expect(parseCsv('size\n5" pipe\n"6"" pipe"')).toEqual([['size'], ['5" pipe'], ['6" pipe']]);
    expect(parseCsv('"a","b"\n"1","2"')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,""\n"",b')).toEqual([['a', ''], ['', 'b']]);
  });
  it('finds the separator, also with commas in numbers, and believes Excel’s sep line', () => {
    expect(separatorOf('name;price;note, long')).toBe(';');
    expect(separatorOf('"a;b;c",d')).toBe(',');
    expect(parseCsv('Name;Preis\nTee;3,50')).toEqual([['Name', 'Preis'], ['Tee', '3,50']]);
    expect(parseCsv('sep=;\r\na,b;c\n1;2')).toEqual([['a,b', 'c'], ['1', '2']]);
    expect(parseCsv('a\tb\n1\t2')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('\uFEFFa,b\n1,2')[0][0]).toBe('a');
  });
  it('leaves out empty lines, and an unclosed quote loses nothing', () => {
    expect(parseCsv('\n\na,b\n\n1,2\n,\n')).toEqual([['a', 'b'], ['1', '2']]);
    expect(parseCsv('a,b\n"open,2\n3,4')).toEqual([['a', 'b'], ['open,2\n3,4']]);
    expect(parseCsv('')).toEqual([]);
  });
  it('reads fifty thousand rows quickly', () => {
    const text = Array.from({ length: 50_000 }, (_, i) => `${i},"name ${i}",${i / 4}`).join('\n');
    const from = performance.now();
    expect(parseCsv(text)).toHaveLength(50_000);
    expect(performance.now() - from).toBeLessThan(2000);
  });
  it('knows which columns are numbers', () => {
    expect(numberColumns([['a', '1,204', '3.2%', '€ 4.50', '2026-12-26', ''], ['b', '-7', '4%', '12 €', '2026-12-27', '']], 6)).toEqual([false, true, true, true, false, false]);
  });
});

describe('cells for a spreadsheet', () => {
  it('as text: tabs between, and quotes where a cell holds one', () => {
    expect(toTsv([['a', 'b'], ['two\nlines', 'say "hi"'], ['tab\there', '3']])).toBe('a\tb\n"two\nlines"\t"say ""hi"""\n"tab\there"\t3');
    // What goes out comes back in the same.
    const rows = [['a', 'b'], ['x\ty', '"'], ['1\n2', 'z']];
    expect(parseCsv(toTsv(rows), '\t')).toEqual(rows);
  });
  it('as a table: escaped, and nothing in it runs as a formula or loses its zeros', () => {
    const html = toHtmlTable([['id', 'x'], ['00123', '=HYPERLINK("http://evil")'], ['-5', '<img src=x onerror=alert(1)>'], ['+12.5', '@SUM(A1)']]);
    expect(html.match(/mso-number-format/g)).toHaveLength(3);
    expect(html).toContain("<td style=\"mso-number-format:'\\@'\">00123</td>");
    expect(html).toContain('<td>-5</td><td>&lt;img src=x onerror=alert(1)&gt;</td>');
    expect(html).not.toContain('<img');
  });
});

describe('an SVG in a reply', () => {
  it('is known by its code, not by the word alone', () => {
    expect(isDrawing('svg', '<svg viewBox="0 0 1 1"/>')).toBe(true);
    expect(isDrawing('xml', '<?xml version="1.0"?>\n<!-- drawn -->\n<svg></svg>')).toBe(true);
    expect(isDrawing('xml', '<project/>')).toBe(false);
    expect(isDrawing('svg', '<svg/>')).toBe(true);
    expect(isDrawing('svg', '<path d="M0 0"/>')).toBe(false);
    expect(isPreviewable('html', '<p>')).toBe(true);
  });
});
