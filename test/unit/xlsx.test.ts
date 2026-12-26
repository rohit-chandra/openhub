import { describe, expect, it } from 'vitest';
import { readFileText } from '../../src/core/fileText';
import { crc32, writeXlsx } from '../../src/core/xlsx';
import { zipEntries, zipRead } from '../../src/core/zip';
import { cellRows, columnNumbers, parseCsv, toCsv } from '../../src/shared/csv';
import { fileNameOf } from '../../src/shared/fileTypes';

const part = (b: Buffer, name: string) => zipRead(b, zipEntries(b)!.find((e) => e.name === name), 1e8)!.toString();

describe('a table as an Excel file', () => {
  const rows = [
    ['id', 'name', 'price', 'share', 'orders', 'formula'],
    ['00123', 'Ünï "x" <b> & 日本 🎄', '4.50', '3.2%', '1,204', '=1+1'],
    ['00124', 'two\nlines', '-7.25', '12%', '980', '@SUM(A1)'],
  ];
  it('comes back the same through OpenHub’s own reader', () => {
    const got = readFileText('t.xlsx', writeXlsx(rows)).sheets![0];
    expect(got.name).toBe('Table');
    expect(got.rows[0]).toEqual(rows[0]);
    expect(got.rows[1].slice(0, 2)).toEqual(rows[1].slice(0, 2));
    expect(got.rows[2][1]).toBe('two\nlines');
    expect(got.rows[1][5]).toBe('=1+1');
  });
  it('has numbers as numbers, and text as text that never runs', () => {
    const sheet = part(writeXlsx(rows), 'xl/worksheets/sheet1.xml');
    expect(sheet).toMatch(/<c r="C2" s="\d+"><v>4\.5<\/v>/);
    expect(sheet).toMatch(/<c r="D2" s="\d+"><v>0\.032<\/v>/);
    expect(sheet).toMatch(/<c r="E2" s="\d+"><v>1204<\/v>/);
    expect(sheet).toContain('<t xml:space="preserve">00123</t>');
    expect(sheet).toContain('<t xml:space="preserve">=1+1</t>');
    expect(sheet).not.toContain('<f>');
    expect(part(writeXlsx(rows), 'xl/styles.xml')).toContain('formatCode="0.0%"');
  });
  it('leaves out what XML does not allow, and takes odd tables', () => {
    const sheet = part(writeXlsx([['a'], ['x\u0000\u0007y\uD800z', 'more'], []]), 'xl/worksheets/sheet1.xml');
    expect(sheet).toContain('>xyz<');
    expect(sheet).toContain('r="B2"');
    expect(readFileText('e.xlsx', writeXlsx([])).type).toBe('sheet');
    const wide = writeXlsx([Array.from({ length: 800 }, (_, i) => `c${i}`)]);
    expect(part(wide, 'xl/worksheets/sheet1.xml')).toContain('r="ADT1"');
  });
  it('has the right checksum', () => expect(crc32(Buffer.from('123456789'))).toBe(0xcbf43926));
  it('writes twenty thousand rows quickly', () => {
    const from = performance.now();
    writeXlsx(Array.from({ length: 20_000 }, (_, i) => [`row ${i}`, String(i), `${i / 4}`, '2026-12-26']));
    expect(performance.now() - from).toBeLessThan(4000);
  });
});

describe('numbers of a column', () => {
  const values = (cells: string[]) => columnNumbers(cells).map((n) => n?.value);
  it('only when every cell is written the English way', () => {
    expect(values(['1', '-2.5', '', 'n/a', '1,204.50'])).toEqual([1, -2.5, undefined, undefined, 1204.5]);
    expect(values(['3,50', '4'])).toEqual([undefined, undefined]);
    expect(values(['1.204,00', '1,204'])).toEqual([undefined, undefined]);
    expect(values(['2026-12-26'])).toEqual([undefined]);
  });
  it('not for names made of digits', () => {
    expect(values(['01234', '56789'])).toEqual([undefined, undefined]);
    expect(values(['4111111111111111'])).toEqual([undefined]);
  });
});

describe('a table as a CSV file', () => {
  it('comes back the same', () => {
    const rows = [['a', 'b'], ['x, y', 'say "hi"'], ['two\nlines', ' space '], ['', '3']];
    expect(parseCsv(toCsv(rows))).toEqual(rows);
  });
  it('takes only rows of text from the chat', () => {
    expect(cellRows([['a'], ['b']])).toEqual([['a'], ['b']]);
    expect(cellRows([['a', 1]])).toBeUndefined();
    expect(cellRows('x')).toBeUndefined();
  });
  it('proposes a name every system takes', () => {
    expect(fileNameOf('../../etc/pass:wd?', 'x')).toBe('etc-pass-wd');
    expect(fileNameOf('  ', 'table')).toBe('table');
    expect(fileNameOf(undefined, 'table')).toBe('table');
    expect(fileNameOf('Umsätze 2026', 'x')).toBe('Umsätze 2026');
  });
});
