import { readFileSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, utimes, writeFile } from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { deflateRawSync } from 'node:zlib';
import { afterAll, describe, expect, it } from 'vitest';
import { attachmentOf, previewOf } from '../../src/core/attachFile';
import { AttachedFiles, fullPath, safeFileName } from '../../src/core/attachedFiles';
import { decodeText, readFileText } from '../../src/core/fileText';
import { droppedName } from '../../src/core/dropPaths';
import { zipEntries, zipRead } from '../../src/core/zip';
import { MAX_FILE_TEXT, fileSize } from '../../src/shared/fileTypes';

const fixture = (name: string) => path.join(__dirname, '../fixtures/attach', name);
const read = (name: string) => readFileText(name, readFileSync(fixture(name)));

/** A ZIP as every program writes it: local headers, then the list at the end. */
function zip(files: Record<string, string | Buffer>): Buffer {
  const local: Buffer[] = [];
  const list: Buffer[] = [];
  let at = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = Buffer.from(content);
    const packed = deflateRawSync(data);
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0);
    head.writeUInt16LE(8, 8);
    head.writeUInt16LE(Buffer.byteLength(name), 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(0x800, 8);
    entry.writeUInt16LE(8, 10);
    entry.writeUInt32LE(packed.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(Buffer.byteLength(name), 28);
    entry.writeUInt32LE(at, 42);
    local.push(head, Buffer.from(name), packed);
    list.push(entry, Buffer.from(name));
    at += 30 + Buffer.byteLength(name) + packed.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(Object.keys(files).length, 10);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...local, ...list, end]);
}

const WORDS = `Refund rules

# Limits & approval

Refunds over 40 “euros” need a second person — café. MARK_WORD

- first point
- second point

| Plan | Price\\|month |
| --- | --- |
| Pro | 12 € |`;

describe('the text of a document', () => {
  it('Word: headings, lists and tables, from two programs, and the same from OpenDocument', () => {
    for (const name of ['spec.docx', 'spec-libreoffice.docx']) expect(read(name), name).toEqual({ type: 'word', markdown: true, text: `# ${WORDS}` });
    expect(read('spec.odt')).toEqual({ type: 'word', markdown: true, text: WORDS });
  });

  it('Word: deleted text, field codes and the second copy of a text box are left out', () => {
    const doc = `<?xml version="1.0"?><w:document><w:body>
      <w:p><w:r><w:t xml:space="preserve">Pay </w:t></w:r><w:del><w:r><w:delText>30</w:delText></w:r></w:del><w:ins><w:r><w:t>40</w:t></w:r></w:ins><w:r><w:instrText>PAGE</w:instrText></w:r><w:r><w:t> &lt;now&gt; &#8364;</w:t></w:r></w:p>
      <w:p><mc:AlternateContent><mc:Choice><w:t>box</w:t></mc:Choice><mc:Fallback><w:t>box</w:t></mc:Fallback></mc:AlternateContent></w:p>
      <w:p><w:pPr><w:pStyle w:val="berschrift2"/></w:pPr><w:r><w:t>Grenzen</w:t></w:r></w:p></w:body></w:document>`;
    const styles = '<w:styles><w:style w:type="paragraph" w:styleId="berschrift2"><w:name w:val="Überschrift 2"/><w:pPr><w:outlineLvl w:val="1"/></w:pPr></w:style></w:styles>';
    expect(readFileText('a.docx', zip({ 'word/document.xml': doc, 'word/styles.xml': styles })).text).toBe('Pay 40 <now> €\n\nbox\n\n## Grenzen');
  });

  it('Excel: every sheet as CSV, dates as dates, a formula without a value as the formula', () => {
    const r = read('prices.xlsx');
    expect(r.text).toBe('Sheet "Prices":\nItem,Gross,Since,In stock\n"Desk, oak",214.2,2026-03-04,TRUE\nMARK_EXCEL,=SUM(B2:B2),2026-03-04 13:30:00,FALSE\n\nSheet "日本":\n値,1.5');
    expect(r.sheets?.map((s) => [s.name, s.rows.length])).toEqual([['Prices', 3], ['日本', 1], ['Empty', 0]]);
    // LibreOffice worked the formula out.
    for (const name of ['prices-libreoffice.xlsx', 'prices.ods']) expect(read(name).text, name).toBe(r.text!.replace('=SUM(B2:B2)', '214.2'));
  });

  it('PowerPoint: the slides in the order they are shown', () => {
    expect(read('talk.pptx').text).toBe('## Slide 1\n\nNumbers\n\nthree\n\n## Slide 2\n\nPlan\n\nMARK_SLIDES\n\nsecond line');
    expect(read('talk.odp').text?.replace(/^- /gm, '').replace(/\n+/g, '\n')).toBe(read('talk.pptx').text!.replace(/\n+/g, '\n'));
  });

  it('RTF, and an old .doc that says what to do', () => {
    expect(read('spec.rtf').text).toContain('Refunds over 40 “euros” need a second person — café. MARK_WORD');
    expect(read('spec.rtf').text).not.toMatch(/Times|fonttbl|\\/);
    expect(read('spec.doc')).toEqual({ type: 'word', note: 'This is the old .doc format. Save it as .docx to have it read.' });
  });

  it('a ZIP is its list; a password is said', () => {
    expect(read('logs.zip')).toEqual({ type: 'archive', text: 'An archive with 1 file. This is its list, not what the files hold:\napp.log (15 bytes)' });
    expect(read('locked.zip').note).toBe('It is protected with a password.');
    expect(readFileText('x.xlsx', Buffer.concat([Buffer.from('d0cf11e0a1b11ae1', 'hex'), Buffer.alloc(600)]))).toEqual({ type: 'sheet', note: 'It is protected with a password.' });
  });

  it('text in UTF-8, UTF-16 with and without its mark, and Windows-1252; nothing for a program', () => {
    const words = 'naïve café\r\nzwei';
    expect(decodeText(Buffer.from(words))).toBe(words);
    expect(decodeText(Buffer.from(`\ufeff${words}`, 'utf16le'))).toBe(words);
    expect(decodeText(Buffer.from(words, 'utf16le'))).toBe(words);
    expect(decodeText(Buffer.from(`\ufeff${words}`, 'utf16le').swap16())).toBe(words);
    expect(decodeText(Buffer.from(words, 'latin1'))).toBe(words);
    expect(decodeText(readFileSync(process.execPath).subarray(0, 100_000))).toBeUndefined();
    expect(readFileText('logo.svg', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>')).type).toBe('text');
  });

  it('a damaged or hostile file is an answer, not a crash', () => {
    for (const name of ['spec.docx', 'prices.xlsx', 'talk.pptx', 'spec.odt', 'prices.ods', 'logs.zip', 'spec.rtf']) {
      const bytes = readFileSync(fixture(name));
      for (const cut of [1, 30, 100, bytes.length >> 1, bytes.length - 5]) expect(() => readFileText(name, bytes.subarray(0, cut)), `${name} cut at ${cut}`).not.toThrow();
      const broken = Buffer.from(bytes);
      for (let i = 50; i < broken.length; i += 97) broken[i] ^= 0xff;
      expect(() => readFileText(name, broken), name).not.toThrow();
    }
    // 200 MB of zeros in a small file: refused, not unpacked.
    const bomb = zip({ 'word/document.xml': Buffer.alloc(200 * 1024 * 1024) });
    expect(bomb.length).toBeLessThan(300_000);
    expect(zipRead(bomb, zipEntries(bomb)![0], 96 * 1024 * 1024)).toBeUndefined();
    expect(readFileText('a.docx', bomb).note).toContain('could not be read');
    // An entity that names itself again and again is left as it is.
    expect(readFileText('a.docx', zip({ 'word/document.xml': '<!DOCTYPE x [<!ENTITY a "&a;&a;">]><w:p><w:t>&a;</w:t></w:p>' })).text).toContain('&a;');
    // A sheet that says its only row is the millionth one.
    const far = zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="S" r:id="r1"/></sheets></workbook>', 'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="r1" Target="worksheets/s.xml"/></Relationships>', 'xl/worksheets/s.xml': '<sheetData><row r="1048576"><c r="XFD1048576"><v>1</v></c><c r="A1048576"><v>7</v></c></row></sheetData>' });
    expect(readFileText('far.xlsx', far).text!.length).toBeLessThan(200);
  });

  it('a very long one is cut, and says so', () => {
    const r = readFileText('big.csv', Buffer.from('é,1\n'.repeat(MAX_FILE_TEXT)));
    expect(r.text!.length).toBeLessThan(MAX_FILE_TEXT + 100);
    expect(r.text).toMatch(/cut here: 600,000 more characters\)$/);
  });
});

describe('a file as an attachment, and its preview', () => {
  const dirs: string[] = [];
  const temp = async () => (dirs.push(await mkdtemp(path.join(os.tmpdir(), 'oh-files-'))), dirs.at(-1)!);
  afterAll(() => Promise.all(dirs.map((d) => rm(d, { recursive: true, force: true }))));

  it('plain text goes by its path, a picture with its bytes, a document with its text, a program by its name', async () => {
    const dir = await temp();
    const put = async (name: string, data: string | Buffer) => (await writeFile(path.join(dir, name), data), path.join(dir, name));
    const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
    expect(await attachmentOf(await put('a.ts', 'let é = 1'), 'a.ts')).toEqual({ kind: 'file', name: 'a.ts', mime: 'text/plain', path: path.join(dir, 'a.ts'), size: 10 });
    expect((await attachmentOf(path.join(dir, 'a.ts'), 'a.ts', { kept: true })).text).toBe('let é = 1');
    // What the bytes are counts, not what the name says.
    expect(await attachmentOf(await put('photo.txt', png), 'photo.txt')).toMatchObject({ kind: 'image', mime: 'image/png' });
    expect(await attachmentOf(await put('old.csv', Buffer.from('caf\xe9;1', 'latin1')), 'old.csv')).toMatchObject({ kind: 'file', fileType: 'text', text: 'café;1' });
    expect(await attachmentOf(fixture('spec.docx'), 'spec.docx')).toMatchObject({ kind: 'file', fileType: 'word', text: expect.stringContaining('MARK_WORD') });
    const video = await attachmentOf(await put('demo.mp4', Buffer.concat([Buffer.from('0000001866747970', 'hex'), Buffer.alloc(5000)])), 'demo.mp4');
    expect(video).toMatchObject({ kind: 'file', fileType: 'media' });
    expect(video.text).toBeUndefined();
    expect(await previewOf(video.path!, 'demo.mp4', 'Sonnet 5.5')).toEqual({ name: 'demo.mp4', size: 5008, type: 'media', note: "Sonnet 5.5 can't watch a video. It gets the name and place only." });
    expect((await previewOf(path.join(dir, 'photo.txt'), 'photo.txt', 'M')).image).toMatch(/^data:image\/png;base64,iVBOR/);
    expect((await previewOf(fixture('prices.xlsx'), 'prices.xlsx', 'M')).sheets?.map((s) => s.rows[0])).toEqual([['Item', 'Gross', 'Since', 'In stock'], ['値', '1.5']]);
    expect(await previewOf(path.join(dir, 'gone.txt'), 'gone.txt', 'M')).toEqual({ name: 'gone.txt', type: 'text', note: 'This file is not there any more.' });
    expect((await previewOf(dir, 'folder/', 'M')).text).toContain('demo.mp4');
  });

  it('copies: a name every system can store, the same file once, old ones removed', async () => {
    expect(['C:\\Users\\me\\a.txt', '../../etc/passwd', 'con.txt', 'a:b?.md', 'dots...', '', `${'x'.repeat(300)}.docx`].map(safeFileName)).toEqual(['a.txt', 'passwd', '_con.txt', 'a_b_.md', 'dots', 'file', `${'x'.repeat(115)}.docx`]);
    // macOS writes é as two characters.
    expect(safeFileName('cafe\u0301.md')).toBe('café.md');
    const dir = await temp();
    const files = new AttachedFiles(dir);
    // On Windows the runner's temp folder is C:\\Users\\RUNNER~1\\…: the copy has the full name.
    expect(await files.keep('x.txt', Buffer.from('x'))).not.toContain('~');
    await rm(fullPath(path.dirname(await files.keep('x.txt', Buffer.from('x')))), { recursive: true });
    const a = await files.keep('спец 1#2.docx', Buffer.from('one'));
    expect(path.basename(a)).toBe('спец 1#2.docx');
    expect(await files.keep('спец 1#2.docx', Buffer.from('one'))).toBe(a);
    const b = await files.keep('спец 1#2.docx', Buffer.from('two'));
    expect(b).not.toBe(a);
    expect([files.has(a), files.has(dir), files.has(path.join(dir, '..', 'x'))]).toEqual([true, false, false]);
    await utimes(a, new Date(0), new Date(0));
    await files.prune();
    expect(await readdir(dir)).toEqual([path.basename(path.dirname(b))]);
    expect(await readFile(b, 'utf8')).toBe('two');
  });

  it('names and sizes', () => {
    expect([1, 900, 36_399, 18 * 1024 * 1024, 1024 * 1024 - 1].map(fileSize)).toEqual(['1 byte', '900 bytes', '36 KB', '18 MB', '1 MB']);
    // `#` and `%` belong to the name of a plain path, and end or encode one in a URI.
    expect(['/home/me/c#/50%25 off.md', 'C:\\w\\a#b.ts', 'file:///w/a%23b.ts#L3', 'vscode-remote://wsl%2Bubuntu/w/x.md'].map(droppedName)).toEqual(['50%25 off.md', 'a#b.ts', 'a#b.ts', 'x.md']);
  });
});
