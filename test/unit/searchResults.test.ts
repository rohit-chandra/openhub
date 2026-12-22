import { describe, expect, it } from 'vitest';
import { fileRead, isFileSearch, pageFetched, resultsLine, searchPattern, searchResults } from '../../src/shared/searchResults';
import { fileTarget } from '../../src/shared/sessionStates';
import { stepPhrase, stepTarget } from '../../src/shared/steps';

const done = (tool: string, input: unknown, output: string) => ({ tool, input, output, status: 'completed' as const });
const search = (tool: string, input: unknown, output: string) => searchResults(done(tool, input, output));
const places = (r: ReturnType<typeof searchResults>) => r?.hits.map((h) => `${h.path}${h.line ? `:${h.line}` : ''}`);

// The outputs below marked "real" were recorded from the CLIs: OpenCode 1.19.6 and Claude Code 2.1.354.
describe('search results of OpenCode', () => {
  const grep = "Found 4 matches\n/tmp/proj/src/sub/b c.ts:\n  Line 2: export function verify(a: string) {\n\n  Line 5: const z = verify('b');\n\n\n/tmp/proj/src/a.ts:\n  Line 2: export function verify(a: string) {\n\n  Line 5: const z = verify('b');\n";

  it('reads grep (real)', () => {
    const r = search('grep', { pattern: 'verify\\(' }, grep)!;
    expect(places(r)).toEqual(['/tmp/proj/src/sub/b c.ts:2', '/tmp/proj/src/sub/b c.ts:5', '/tmp/proj/src/a.ts:2', '/tmp/proj/src/a.ts:5']);
    expect(r.hits[1].text).toBe("const z = verify('b');");
    expect(resultsLine(r)).toBe('4 matches in 2 files');
  });

  it('reads glob, and a search that found nothing (real)', () => {
    expect(places(search('glob', { pattern: '**/*.ts' }, '/tmp/proj/src/sub/b c.ts\n/tmp/proj/src/a.ts'))).toEqual(['/tmp/proj/src/sub/b c.ts', '/tmp/proj/src/a.ts']);
    expect(resultsLine(search('grep', { pattern: 'x' }, 'No files found')!)).toBe('Nothing found');
    expect(resultsLine(search('glob', { pattern: 'x' }, 'No files found')!)).toBe('Nothing found');
  });

  it('says when the list was cut short', () => {
    const cut = 'Found 100 matches (more matches available)\n/p/a.ts:\n  Line 1: x\n\n(Results truncated. Consider using a more specific path or pattern.)';
    expect(resultsLine(search('grep', { pattern: 'x' }, cut)!)).toBe('100 matches in 1 file, there may be more');
    expect(resultsLine(search('glob', { pattern: '*' }, '/p/a.ts\n/p/b.ts\n\n(Results are truncated: showing first 100 results. Consider using a more specific path or pattern.)')!)).toBe('2 files, there may be more');
  });

  it('reads Windows paths', () => {
    const r = search('grep', { pattern: 'x' }, 'Found 1 matches\r\nC:\\work\\app\\src\\a b.ts:\r\n  Line 12: const x = 1;\r\n');
    expect(places(r)).toEqual(['C:\\work\\app\\src\\a b.ts:12']);
  });
});

describe('search results of Claude Code', () => {
  it('reads the list of files (real)', () => {
    const r = search('Grep', { pattern: 'verify\\(' }, 'Found 2 files\nsrc/sub/b c.ts\nsrc/a.ts')!;
    expect(places(r)).toEqual(['src/sub/b c.ts', 'src/a.ts']);
    expect(resultsLine(r)).toBe('2 files');
    expect(resultsLine(search('Grep', { pattern: 'x', head_limit: 1 }, 'Found 1 file limit: 1\nsrc/a.ts')!)).toBe('1 file, there may be more');
    expect(places(search('Grep', { pattern: 'x', offset: 1 }, 'Found 1 file offset: 1\nsrc/a.ts'))).toEqual(['src/a.ts']);
  });

  it('reads the matching lines, with context around them (real)', () => {
    const content = "src/a.ts:2:export function verify(a: string) {\nsrc/a.ts:5:const z = verify('b');\nsrc/sub/b c.ts:2:export function verify(a: string) {";
    expect(places(search('Grep', { pattern: 'v', output_mode: 'content' }, content))).toEqual(['src/a.ts:2', 'src/a.ts:5', 'src/sub/b c.ts:2']);
    const around = "src/a.ts-1-import x from 'y';\nsrc/a.ts:2:export function verify(a: string) {\nsrc/a.ts-3-  return a;\n--\nsrc/sub/b c.ts:5:const z = verify('b');";
    expect(places(search('Grep', { pattern: 'v', output_mode: 'content', '-C': 1 }, around))).toEqual(['src/a.ts:2', 'src/sub/b c.ts:5']);
    expect(resultsLine(search('Grep', { pattern: 'v', output_mode: 'content', head_limit: 1 }, "src/a.ts:1:import x from 'y';\n\n[Showing results with pagination = limit: 1]")!)).toBe('1 match in 1 file, there may be more');
    expect(places(search('Grep', { pattern: 'root', output_mode: 'content' }, '/etc/passwd:1:root:x:0:0:root:/root:/bin/bash'))).toEqual(['/etc/passwd:1']);
  });

  it('reads one searched file, whose lines come without its name (real)', () => {
    const input = { pattern: 'v', output_mode: 'content', path: '/tmp/proj/src/a.ts', '-C': 1 };
    expect(places(search('Grep', input, "1-import x from 'y';\n2:export function verify(a: string) {\n3-  return a;\n5:const z = verify('b');"))).toEqual(['/tmp/proj/src/a.ts:2', '/tmp/proj/src/a.ts:5']);
    // Without the file in the input nobody can tell which one it was.
    expect(search('Grep', { pattern: 'v', output_mode: 'content' }, '2:export function verify(a: string) {')).toBeUndefined();
  });

  it('reads the counts (real)', () => {
    const r = search('Grep', { pattern: 'v', output_mode: 'count' }, 'src/a.ts:2\nsrc/sub/b c.ts:3\n\nFound 5 total occurrences across 2 files.')!;
    expect(r.hits).toEqual([{ path: 'src/a.ts', count: 2 }, { path: 'src/sub/b c.ts', count: 3 }]);
    expect(resultsLine(r)).toBe('5 matches in 2 files');
    expect(resultsLine(search('Grep', { pattern: 'v', output_mode: 'count', head_limit: 1 }, 'src/a.ts:2\n\nFound 4 total occurrences across 2 files. with pagination = limit: 1')!)).toBe('4 matches in 2 files, there may be more');
  });

  it('reads Windows paths', () => {
    expect(places(search('Grep', { pattern: 'v', output_mode: 'content' }, 'C:\\a\\b.ts:12:const v = 1;\nsrc\\c.ts:3:v'))).toEqual(['C:\\a\\b.ts:12', 'src\\c.ts:3']);
    expect(places(search('Glob', { pattern: '*.ts' }, 'C:\\a\\b.ts\nC:\\My Files\\c.ts'))).toEqual(['C:\\a\\b.ts', 'C:\\My Files\\c.ts']);
  });
});

describe('what is not certainly a search result stays as it is', () => {
  it('lines without numbers, even when their text has some (real)', () => {
    const input = { pattern: 'v', output_mode: 'content', '-n': false };
    expect(search('Grep', input, 'src/a.ts:export function verify(a: string) {')).toBeUndefined();
    expect(search('Grep', input, 'src/a.ts:12:30 is the time')).toBeUndefined();
  });

  it('a message, a stray line, an unknown tool, a clipped output', () => {
    expect(search('Grep', { pattern: 'v' }, 'Error: the pattern is too long')).toBeUndefined();
    expect(search('grep', { pattern: 'v' }, 'src/a.ts:12:v\nand one more thing')).toBeUndefined();
    expect(search('grep', { pattern: 'v' }, '12:30:45 the log says v')).toBeUndefined();
    expect(search('Glob', { pattern: 'v' }, 'I looked everywhere and found it')).toBeUndefined();
    expect(search('Glob', { pattern: 'v' }, 'https://example.com/a.ts')).toBeUndefined();
    expect(search('ToolSearch', { query: 'v' }, 'src/a.ts')).toBeUndefined();
    expect(search('WebSearch', { query: 'v' }, 'src/a.ts:1:v')).toBeUndefined();
    expect(search('Glob', { pattern: 'v' }, 'src/a.ts\n… (1,234 more characters were not kept)')).toBeUndefined();
    expect(searchResults({ tool: 'Grep', input: {}, output: 'src/a.ts:1:v', status: 'running' })).toBeUndefined();
    expect(searchResults({ tool: 'Grep', input: {}, output: 'src/a.ts:1:v', status: 'error', error: 'failed' })).toBeUndefined();
  });
});

describe('searches through MCP servers', () => {
  it('are recognised by the name of the tool, and read as strictly', () => {
    expect(['mcp__fs__search_files', 'fs › grep', 'mcp__rg__search_code', 'mcp__docs__search', 'mcp__jira__find'].map(isFileSearch)).toEqual([true, true, true, false, true]);
    expect(places(search('mcp__fs__search_files', { pattern: '*.ts' }, '/work/app/src/a.ts\n/work/app/src/b.ts'))).toEqual(['/work/app/src/a.ts', '/work/app/src/b.ts']);
    expect(search('mcp__jira__find', { query: 'open bugs' }, 'BILL-12 CSV export rounds per line')).toBeUndefined();
  });
});

describe('the step line and the links', () => {
  it('names the pattern as it was typed', () => {
    expect(searchPattern({ pattern: 'verify\\(' })).toBe('verify\\(');
    // OpenCode's glob has an empty title.
    expect(stepTarget({ title: '', input: { pattern: '**/*.ts' } }, 'search').text).toBe('**/*.ts');
    expect(stepPhrase('search', 'grep', 'done', true)).toBe('Searched for');
    expect(stepPhrase('search', 'grep', 'done')).toBe('Searched');
  });

  it('opens at the line, on Windows too', () => {
    expect(fileTarget('C:\\a\\b.ts#L12')).toEqual({ path: 'C:\\a\\b.ts', line: 12 });
  });
});

describe('file reads and pages', () => {
  it('say which lines were read (real)', () => {
    const oc = '<path>/tmp/proj/src/a.ts</path>\n<type>file</type>\n<content>\n2: export function verify(a: string) {\n3:   return a;\n\n(Showing lines 2-3 of 5. Use offset=4 to continue.)\n</content>';
    expect(fileRead(done('read', { filePath: '/tmp/proj/src/a.ts', offset: 2, limit: 2 }, oc))).toEqual({ path: '/tmp/proj/src/a.ts', from: 2, to: 3 });
    expect(fileRead(done('Read', { file_path: '/tmp/proj/src/a.ts' }, '2\texport function verify(a: string) {\n3\t  return a;'))).toEqual({ path: '/tmp/proj/src/a.ts', from: 2, to: 3 });
    expect(fileRead(done('Read', { file_path: 'a.ts' }, '     9→x\n    10→y\n\n<system-reminder>\nnote\n</system-reminder>'))).toEqual({ path: 'a.ts', from: 9, to: 10 });
  });

  it('link the file alone when the output has no line numbers, and leave a folder as it is', () => {
    expect(fileRead(done('Read', { file_path: '/p/pic.png' }, '[image]'))).toEqual({ path: '/p/pic.png' });
    expect(fileRead(done('read', { filePath: '/p' }, '<path>/p</path>\n<type>directory</type>\n<entries>\na.ts\n</entries>'))).toBeUndefined();
    expect(fileRead(done('list', { path: '/p' }, 'a.ts'))).toBeUndefined();
  });

  it('link the page of a fetch, never a search or a saved-secret request', () => {
    expect(pageFetched(done('WebFetch', { url: 'https://example.com/a?b=1' }, 'text'))).toBe('https://example.com/a?b=1');
    expect(pageFetched(done('webfetch', { url: 'javascript:alert(1)' }, 'text'))).toBeUndefined();
    expect(pageFetched(done('websearch', { query: 'x' }, 'text'))).toBeUndefined();
    expect(pageFetched(done('mcp__openhub__openhub_request', { url: 'https://api.example.com', secret: 'T' }, 'text'))).toBeUndefined();
  });
});
