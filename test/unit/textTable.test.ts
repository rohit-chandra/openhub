import { describe, expect, it } from 'vitest';
import { isPlainLang, readTextTable } from '../../src/shared/textTable';

/** As a user got it from Opus: "-10" stands one to the left, and one row has a remark behind it. */
const BASKET = `change  productName                        price  category
ADD     $20 Kaffa® Welcome Gift            0      HARDWARE
ADD     Starter Kit with Two Filters       0      HARDWARE  (tier: Standard Shipping)
ADD     250 Pods                           55     HARDWARE
ADD     Compact Milk Frother               0      HARDWARE
ADD     Monthly & Paperless discount      -10     HARDWARE
ADD     2-Year Price Guarantee discount   -25     HARDWARE
ADD     1 Travel Mug refill for 1 month    0      HARDWARE
ADD     Decaf Sampler                      0      COFFEE`;

describe('a table written as text', () => {
  it('lined up with spaces, with a remark behind one row', () => {
    const rows = readTextTable(BASKET)!;
    expect(rows).toHaveLength(9);
    expect(rows[0]).toEqual(['change', 'productName', 'price', 'category', '']);
    expect(rows[2]).toEqual(['ADD', 'Starter Kit with Two Filters', '0', 'HARDWARE', '(tier: Standard Shipping)']);
    expect(rows[5]).toEqual(['ADD', 'Monthly & Paperless discount', '-10', 'HARDWARE', '']);
  });

  it('as Spark, psql, MySQL and DuckDB draw it', () => {
    const want = [['id', 'name'], ['1', 'ann'], ['2', 'bob lee']];
    expect(readTextTable('+---+-------+\n| id|   name|\n+---+-------+\n|  1|    ann|\n|  2|bob lee|\n+---+-------+\n')).toEqual(want);
    expect(readTextTable(' id |  name   \n----+---------\n  1 | ann\n  2 | bob lee\n(2 rows)\n')).toEqual(want);
    expect(readTextTable('+----+---------+\n| id | name    |\n+----+---------+\n|  1 | ann     |\n|  2 | bob lee |\n+----+---------+\n2 rows in set (0.00 sec)')).toEqual(want);
    expect(readTextTable('┌────┬─────────┐\n│ id │ name    │\n├────┼─────────┤\n│ 1  │ ann     │\n│ 2  │ bob lee │\n└────┴─────────┘')).toEqual(want);
    expect(readTextTable('| id | name |\n|---:|------|\n| 1 | ann |\n| 2 | bob lee |')).toEqual(want);
    expect(readTextTable('id | name\n1 | ann\n2 | bob lee')).toEqual(want);
    expect(readTextTable('id\tname\n1\tann\n2\tbob lee')).toEqual(want);
  });

  it('as kubectl, PowerShell and pandas print it, empty cells too', () => {
    expect(readTextTable('NAME      COMPLETIONS   DURATION   AGE\nhello-1   0/1                      0s\nhello-2   1/1           5s         5s')![1]).toEqual(['hello-1', '0/1', '', '0s']);
    expect(readTextTable('Status   Name               DisplayName\n------   ----               -----------\nRunning  Spooler            Print Spooler\nStopped  WSearch            Windows Search')![2]).toEqual(['Stopped', 'WSearch', 'Windows Search']);
    expect(readTextTable('     item  value  count\n0   jeans   20.0      1\n1  hammer   42.2      2')).toEqual([['', 'item', 'value', 'count'], ['0', 'jeans', '20.0', '1'], ['1', 'hammer', '42.2', '2']]);
  });

  it('with a row over several lines, with emoji, and with a cell that is too long for its column', () => {
    expect(readTextTable('+------+--------+\n| step | note   |\n+------+--------+\n| 1    | reads  |\n|      | a file |\n+------+--------+\n| 2    | writes |\n+------+--------+')).toEqual([['step', 'note'], ['1', 'reads\na file'], ['2', 'writes']]);
    expect(readTextTable('Check   State  Time\nlint    ✅     12 s\nunit    ❌     48 s')![2]).toEqual(['unit', '❌', '48 s']);
    // The same, lined up by what an emoji takes on the screen.
    expect(readTextTable('Check   State  Time\nlint    ✅     12 s\nunit    ok     48 s')![1]).toEqual(['lint', '✅', '12 s']);
    expect(readTextTable('File      Before  After\na.ts      45%     88%\nsrc/very/long/name.ts  32%  82%')![2]).toEqual(['src/very/long/name.ts', '32%', '82%']);
  });

  it('loses nothing: every sign of the text is in a cell', () => {
    const bare = (s: string) => s.replace(/\s/g, '');
    expect(bare(readTextTable(BASKET)!.flat().join(''))).toBe(bare(BASKET));
    // A number of rows that is not the one shown is news, so it stays text.
    expect(readTextTable(' id |  name\n----+------\n  1 | ann\n(250 rows)')).toBeUndefined();
    expect(readTextTable('+---+\n| id|\n+---+\n|  1|\n+---+\nonly showing top 1 row')).toBeUndefined();
  });
});

describe('what stays text', () => {
  const texts: Record<string, string> = {
    'a file tree': 'src/\n├── ui/          the chat\n├── core/        engines\n└── shared/      types',
    'a tree with spaces': 'File        Size\nsrc          10\n  a.ts        5\n  b.ts        5',
    'a log': '12:00:01  INFO   server started\n12:00:02  WARN   slow query\n12:00:09  INFO   done',
    'commands with remarks': 'npm ci          # install\nnpm test        # unit tests\nnpm run build   # bundles',
    'code with remarks': 'const a = 1;    // one\nconst bcd = 2;  // two\nconst e = 3;    // three',
    settings: 'Host      build\nUser      ann\nPort      22',
    'names and values': 'Name:     OpenHub\nVersion:  0.59\nEngines:  5',
    results: 'Test Files  3 passed (3)\n     Tests  20 passed (20)\n  Duration  1.20s',
    routes: 'GET     /users      200\nPOST    /users      201\nDELETE  /users/:id  204',
    people: 'alice  admin  london\nbob    user   paris\ncarol  user   berlin',
    'columns nobody can tell apart': 'name  x y z\nfoo   1 2 3\nbar   4 5 6',
    'boxes of a sketch': '+-----+     +-----+\n| app | --> | api |\n+-----+     +-----+\n| web | --> | db  |\n+-----+     +-----+',
    'a sketch': 'Internet\n   |\nRouter      firewall, DHCP\n   |\nSwitch      wired clients',
    'a title over a report': 'Coverage Report\n──────────────\nFile        Before  After\na.ts        45%     88%',
    'a diffstat': ' src/a.ts  | 12 ++++----\n src/bc.ts |  3 +++\n 2 files changed',
    prose: 'The first line.  It goes on.\nThe second one.  So does it.\nAnd the third.   Done.',
    help: 'Usage: tool [options]\n  --fix       repair\n  --watch     run again',
    'two tables': 'name   count\na      1\nb      2\n\nname   count\nc      3',
    'one line': 'name   count',
    nothing: '',
  };
  for (const [what, text] of Object.entries(texts)) it(what, () => expect(readTextTable(text)).toBeUndefined());

  it('a block of a language', () => {
    for (const lang of ['', 'text', 'TXT', 'plaintext', 'output', undefined]) expect(isPlainLang(lang)).toBe(true);
    for (const lang of ['bash', 'console', 'python', 'markdown', 'yaml', 'diff', 'http']) expect(isPlainLang(lang)).toBe(false);
  });

  it('a very long output, without a wait', () => {
    const from = performance.now();
    expect(readTextTable(Array.from({ length: 20_000 }, (_, i) => `name-${i}   ${i}   ${i * 2}`).join('\n'))).toBeUndefined();
    const wide = `name   count   total\n${Array.from({ length: 900 }, (_, i) => `${'x '.repeat(80)}${i}   ${i}   ${i}`).join('\n')}`;
    readTextTable(wide);
    // Expressions that try again and again would take minutes here.
    for (const c of ['-', '|', '+', ' ', '| ', '- ', '│']) readTextTable(`a | b\n${c.repeat(60_000)}x\n${c.repeat(60_000)}`);
    expect(performance.now() - from).toBeLessThan(3000);
  });
});
