import { describe, expect, it } from 'vitest';
import { COMMIT_MARK, bareLine, brokenIn, checkRequest, cleanFiles, forbidden, joinWords, lineId, parseChecks, plainCheck, readCodeRule, splitWords, tryOn } from '../../src/shared/codeCheck';
import type { CodeRule } from '../../src/shared/codeCheck';

const code = (words: string[], files: string[] = [], over: Partial<CodeRule> = {}): CodeRule => ({ by: 'code', words, files, ...over });
const ANY = { id: 'any', text: 'No any in TypeScript', code: plainCheck('No any in TypeScript')! };
/** A diff of one file; lines begin with their sign. */
const diff = (file: string, ...lines: string[]) => {
  const old = lines.filter((l) => l[0] !== '+').length;
  const now = lines.filter((l) => l[0] !== '-').length;
  return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,${old} +1,${now} @@\n${lines.join('\n')}\n`;
};
const lines = (d: string, ...rules: Parameters<typeof brokenIn>[1]) => [...brokenIn(d, rules)].flatMap(([id, h]) => h.map((x) => `${id} ${x.file}:${x.line}`));

describe('which words a rule forbids', () => {
  it('knows the common ones without a model', () => {
    expect(plainCheck('No any in TypeScript')).toMatchObject({ by: 'code', files: expect.arrayContaining(['*.ts', '*.tsx']) });
    expect(plainCheck("Don't use console.log")?.words).toEqual(['console.log(']);
    expect(plainCheck('Sizes in rem, not px')).toMatchObject({ words: ['px'], files: ['*.css', '*.scss', '*.less'] });
    expect(plainCheck('Named exports, no default exports')?.words).toEqual(['export default']);
    expect(plainCheck('Use the logger instead of `print_debug`')?.words).toEqual(['print_debug']);
  });
  it('takes no everyday sentence for a check', () => {
    for (const t of ['Never use any library without asking', 'Explain every public function', 'Prefer small functions', 'Do not make it longer', 'No comments that repeat the code', 'Use pnpm', 'Never push on Fridays']) expect(plainCheck(t), t).toBeUndefined();
  });
  it('reads only what comes after the no', () => {
    expect(forbidden('Use date-fns, not moment. Never lodash')).toEqual(['moment', 'lodash']);
  });
  it('takes a model’s words only when the rule forbids them by name', () => {
    const rules = ['Use date-fns for dates, not moment', 'Explain every public function', 'Answer in English'];
    const answer = JSON.stringify({ rules: [{ about: 'code', words: ['moment', 'date-fns', '.*'], files: ['*.ts', '../../x y'] }, { about: 'code', words: ['function'], files: [] }, { about: 'other', words: ['English'], files: [] }] });
    expect(parseChecks(answer, rules)).toEqual([code(['moment'], ['*.ts']), { by: 'review', words: [], files: [] }, { by: 'off', words: [], files: [] }]);
    expect(parseChecks('{"rules": []}', rules)).toEqual([]);
    expect(parseChecks('no idea', rules)).toEqual([]);
    expect(checkRequest(rules)).toContain('2. Explain every public function');
  });
  it('keeps what the user typed, and drops what is no check from storage', () => {
    expect(splitWords(': any, as any,, x')).toEqual([': any', 'as any']);
    expect(splitWords(joinWords(['<any,', 'as any']))).toEqual(['<any,', 'as any']);
    expect(cleanFiles(['./src/api/**', '*.{ts,tsx}', '', 'a b', '*'.repeat(9) + '.*.*.*.*'])).toEqual(['src/api/**', '*.{ts,tsx}']);
    expect(readCodeRule({ by: 'code', words: [] })).toBeUndefined();
    expect(readCodeRule({ by: 'code', words: ['px'], files: ['*.css'], tried: { of: 20, hits: 0 }, met: 2, fine: ['abc', '<b>'] })).toEqual(code(['px'], ['*.css'], { tried: { of: 20, hits: 0 }, met: 2, fine: ['abc'] }));
  });
});

describe('new lines against a rule', () => {
  it('finds each new line that breaks it, with its place', () => {
    expect(lines(diff('src/cart.ts', ' const a = 1;', '+function total(items: any) {', '+  return (items as any[]).length;', '+const m: Map<string, any> = x;', '+const company = many;'), ANY)).toEqual(['any src/cart.ts:2', 'any src/cart.ts:3', 'any src/cart.ts:4']);
  });
  it('is quiet about comments, quotes, tests, other files, generated files and what goes', () => {
    const l = '+const x: any = 1;';
    for (const d of [
      diff('a.ts', '+// takes: any value', "+const t = 'x: any';", '+const u = `is: any ${n}`;', '+/* x: any', '+ y: any', '+*/ const z = 1;', '+ * @param x: any'),
      diff('src/cart.test.ts', l),
      diff('tests/cart.ts', l),
      diff('a.md', l),
      diff('dist/a.ts', l),
      diff('src/__generated__/a.ts', l),
      diff('a.ts', '-const x: any = 1;'),
    ])
      expect(lines(d, ANY), d).toEqual([]);
    expect(lines(diff('a.ts', '+const u = `n ${x as any}`;'), ANY), 'what a template computes is code').toEqual(['any a.ts:1']);
  });
  it('is quiet about a line that moved, or that was so before', () => {
    expect(lines(diff('a.ts', '-const x: any = 1;') + diff('b.ts', '+  const x: any = 1;'), ANY)).toEqual([]);
    expect(lines(diff('a.ts', '-const x: any = 1;', '+const x: any = 2;'), ANY)).toEqual([]);
    expect(lines(diff('a.ts', '-const x: any = 1;', '+const x: any = 2;', '+const y: any = 2;'), ANY)).toEqual(['any a.ts:2']);
  });
  it('sees an import, whose module stands in quotes', () => {
    const rule = { id: 'm', text: 'Not moment', code: code(['moment']) };
    expect(lines(diff('a.ts', "+import moment from 'moment';", "+const m = require('moment');", "+const text = 'a moment';", '+const moments = 1;'), rule)).toEqual(['m a.ts:1', 'm a.ts:2']);
  });
  it('reads a unit after its number, and a colour is no comment', () => {
    const rule = { id: 'px', text: 'rem, not px', code: plainCheck('Sizes in rem, not px')! };
    expect(lines(diff('a.scss', '+a { margin: 4px; }', '+a { color: #abcdef; margin: 1rem }', '+/* 4px */', '+// 4px'), rule)).toEqual(['px a.scss:1']);
    expect(bareLine('x = 1  # y: any', 'a.py').code).toBe('x = 1  ');
    expect(bareLine("don't stop: any", 'a.ts').code).toContain(': any');
    expect(bareLine('see https://a.b/c now', 'a.ts').code).toContain('now');
  });
  it('follows folders, and a rule about tests holds in tests', () => {
    const api = { id: 'a', text: 'No fetch in the API', code: code(['fetch('], ['src/api/**']) };
    expect(lines(diff('src/api/v1/x.ts', '+fetch(u)') + diff('src/web/x.ts', '+fetch(u)'), api)).toEqual(['a src/api/v1/x.ts:1']);
    const mocks = { id: 'j', text: 'Tests never use `jest.mock`', code: code(['jest.mock']) };
    expect(lines(diff('a.test.ts', '+jest.mock("x")'), mocks)).toEqual(['j a.test.ts:1']);
  });
  it('knows a property from a keyword, a type test, and a file that has to export by default', () => {
    const rule = (text: string) => ({ id: 'r', text, code: plainCheck(text)! });
    expect(lines(diff('a.ts', '+if (schema.enum && x) y();', '+enum Color { Red }'), rule('No enums'))).toEqual(['r a.ts:2']);
    expect(lines(diff('a.test-d.ts', '+const x: any = 1;'), ANY)).toEqual([]);
    expect(lines(diff('vite.config.ts', '+export default {};') + diff('a.ts', '+export default {};'), rule('No default exports'))).toEqual(['r a.ts:1']);
  });
  it('lets a line through that the user said is fine, wherever it is indented', () => {
    const fine = { ...ANY, code: { ...ANY.code, fine: [lineId('const x: any = 1;')] } };
    expect(lines(diff('a.ts', '+    const x: any = 1;', '+const y: any = 1;'), fine)).toEqual(['any a.ts:2']);
    expect(lineId('const token = "abc"')).not.toContain('abc');
  });
  it('counts the commits it would have warned in', () => {
    const log = [diff('a.ts', '+let a: any;'), diff('a.ts', '+let b = 1;'), diff('b.ts', '+let c: any;', '+let d: any;')].map((d) => `${COMMIT_MARK}\n\n${d}`).join('');
    expect(tryOn(log, ANY)).toEqual({ of: 3, hits: 2 });
    expect(tryOn('', ANY)).toEqual({ of: 0, hits: 0 });
  });
  it('is fast, whatever the line and the words are', () => {
    const nasty = { id: 'n', text: 'x', code: code(['a a a a a a a a', '((((((((aa'], ['**/*a*.ts']) };
    const d = diff(`${'a/'.repeat(60)}a.ts`, ...Array.from({ length: 300 }, () => `+${'a '.repeat(3000)}'`));
    const t = Date.now();
    brokenIn(d, [nasty, ANY]);
    expect(Date.now() - t).toBeLessThan(3000);
  });
});
