import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { restoreNote, weakCounts, weakTitle, weakenedChecks } from '../../src/shared/weakened';

/** Diffs as git writes them, with the options OpenHub's snapshots use. */
let dir = '';
const git = (...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd: dir, encoding: 'utf8' });
beforeAll(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-weak-'));
  git('init', '-q');
});
afterAll(() => rmSync(dir, { recursive: true, force: true }));

type Files = Record<string, string | undefined>;
function found(before: Files, after: Files) {
  const tree = (files: Files) => {
    git('read-tree', '--empty');
    for (const [f, text] of Object.entries(files)) {
      if (text === undefined) continue;
      mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
      writeFileSync(path.join(dir, f), text);
      git('add', '-f', f);
    }
    return git('write-tree').trim();
  };
  return weakenedChecks(git('diff-tree', '-r', '-M', '-p', '--no-color', '--unified=2', tree(before), tree({ ...before, ...after })));
}
const kinds = (before: Files, after: Files) => found(before, after).map((c) => c.kind);
const T = 'test/refund.test.ts';
const two = "it('refunds all', () => {\n  expect(1).toBe(1);\n});\n\nit('refunds part of an order', () => {\n  expect(2).toBe(2);\n});\n";

describe('tests', () => {
  it('switched off: with its file, line and code', () => {
    expect(found({ [T]: two }, { [T]: two.replace("it('refunds part", "it.skip('refunds part") })).toEqual([{ kind: 'off', file: T, line: 5, code: "it.skip('refunds part of an order', () => {" }]);
    expect(kinds({ [T]: two }, { [T]: two.replace("it('refunds part", "xit('refunds part") })).toEqual(['off']);
    expect(kinds({ [T]: two }, { [T]: two.replace("it('refunds part", "it.only('refunds part") })).toEqual(['only']);
  });
  it('not: a new one that waits, one that moved, one that was renamed or on again', () => {
    expect(kinds({ [T]: two }, { [T]: `${two}\nit.todo('refunds twice');\nit.skip('refunds in euros', () => {});\n` })).toEqual([]);
    const off = two.replace("it('refunds part", "it.skip('refunds part");
    expect(kinds({ [T]: off }, { [T]: undefined as unknown as string, 'test/money.test.ts': off.replace('expect(1)', 'expect(3)') })).toEqual([]);
    expect(kinds({ [T]: off }, { [T]: two })).toEqual([]);
    expect(kinds({ [T]: two }, { [T]: two.replace('refunds part of an order', 'refunds one line of an order') })).toEqual([]);
  });
  it('removed, one or the whole file; not when its code went too', () => {
    expect(found({ [T]: two }, { [T]: two.slice(0, two.indexOf("\nit('refunds part")) })).toEqual([{ kind: 'removed', file: T, code: "it('refunds part of an order', () => {" }]);
    const all = { [T]: two, 'src/refund.ts': 'export const a = 1;\n', 'keep.ts': 'x\n' };
    const without = (...gone: string[]) => {
      const left = Object.fromEntries(Object.entries(all).filter(([f]) => !gone.includes(f)));
      return found({ ...all }, Object.fromEntries(gone.map((g) => [g, undefined]))).map((c) => c.kind).concat(Object.keys(left).length ? [] : ['?' as never]);
    };
    expect(without(T)).toEqual(['removed', 'removed']);
    expect(without(T, 'src/refund.ts')).toEqual([]);
  });
  it('of other languages', () => {
    const py = 'import pytest\n\ndef test_a():\n    assert f() == 1\n';
    expect(kinds({ 'tests/test_a.py': py }, { 'tests/test_a.py': py.replace('def test_a', '@pytest.mark.skip(reason="flaky")\ndef test_a') })).toEqual(['off']);
    expect(kinds({ 'tests/test_a.py': py }, { 'tests/test_a.py': `${py}\n@pytest.mark.skip\ndef test_new():\n    pass\n` })).toEqual([]);
    const go = 'package a\n\nfunc TestA(t *testing.T) {\n\tcheck(t)\n}\n';
    expect(kinds({ 'a_test.go': go }, { 'a_test.go': go.replace('\tcheck', '\tt.Skip("later")\n\tcheck') })).toEqual(['off']);
    const java = 'class RefundTest {\n  @Test\n  void refundsAll() {\n    ok();\n  }\n}\n';
    expect(kinds({ 'src/RefundTest.java': java }, { 'src/RefundTest.java': java.replace('  @Test', '  @Disabled\n  @Test') })).toEqual(['off']);
    const rust = '#[cfg(test)]\nmod tests {\n    #[test]\n    fn adds() {}\n}\n';
    expect(kinds({ 'tests/a.rs': rust }, { 'tests/a.rs': rust.replace('    #[test]', '    #[test]\n    #[ignore]') })).toEqual(['off']);
  });
});

describe('lint rules, types and coverage', () => {
  const code = 'export async function refund() {\n  await save();\n  return 1;\n}\n';
  const at = (line: string, f = 'src/refund.ts') => kinds({ [f]: code }, { [f]: code.replace('  return 1;', `${line}\n  return 1;`) });
  it('silenced in the code', () => {
    expect(at('  // eslint-disable-next-line no-floating-promises')).toEqual(['lint']);
    expect(at('  x(); // biome-ignore lint: later')).toEqual(['lint']);
    expect(at('  // @ts-ignore')).toEqual(['types']);
    expect(at('  y = f()  # type: ignore[arg-type]', 'src/a.py')).toEqual(['types']);
    expect(at('  y = f()  # noqa: E501', 'src/a.py')).toEqual(['lint']);
    expect(at('  /* v8 ignore next */')).toEqual(['coverage']);
    expect(at('  // @ts-expect-error', 'test/types.test.ts')).toEqual([]);
  });
  it('not again when a silenced line is edited', () => {
    const py = 'def a():\n    return f(1)  # type: ignore\n';
    expect(kinds({ 'src/a.py': py }, { 'src/a.py': py.replace('f(1)  # type: ignore', 'f(2)  # type: ignore[no-any-return]') })).toEqual([]);
    expect(kinds({ 'src/a.py': py }, { 'src/a.py': py.replace('f(1)', 'f(2)').replace('def a', 'x = g()  # type: ignore\ndef a') })).toEqual(['types']);
  });
  it('not where it is only written about', () => {
    expect(at("  const help = 'use eslint-disable here';")).toEqual([]);
    expect(kinds({ 'docs/a.md': 'a\n' }, { 'docs/a.md': 'a\n// eslint-disable\n' })).toEqual([]);
    const off = code.replace('  return 1;', '  // @ts-ignore\n  return 1;');
    expect(kinds({ 'src/a.ts': off }, { 'src/a.ts': `const top = 1;\n${off.replace('  // @ts-ignore\n', '').replace('  await', '  // @ts-ignore\n  await')}` })).toEqual([]);
  });
});

describe('settings', () => {
  it('of TypeScript, the linter and coverage', () => {
    const ts = '{\n  "compilerOptions": {\n    "strict": true,\n    "target": "es2022"\n  }\n}\n';
    expect(found({ 'tsconfig.json': ts }, { 'tsconfig.json': ts.replace('true', 'false') })).toEqual([{ kind: 'setting', file: 'tsconfig.json', line: 3, code: '"strict": false,' }]);
    expect(kinds({ 'tsconfig.json': ts }, { 'tsconfig.json': ts.replace('    "strict": true,\n', '') })).toEqual(['setting']);
    expect(kinds({ 'tsconfig.json': ts.replace('true', 'false') }, { 'tsconfig.json': ts })).toEqual([]);
    const lint = "export default [{\n  rules: {\n    'no-console': 'error',\n    eqeqeq: 'warn',\n  },\n}];\n";
    expect(kinds({ 'eslint.config.mjs': lint }, { 'eslint.config.mjs': lint.replace("'error'", "'off'") })).toEqual(['lint']);
    expect(kinds({ 'eslint.config.mjs': lint }, { 'eslint.config.mjs': lint.replace("'warn'", "'error'") })).toEqual([]);
    expect(kinds({ 'eslint.config.mjs': lint }, { 'eslint.config.mjs': lint.replace("    eqeqeq", "    'no-undef': 0,\n    eqeqeq") })).toEqual(['lint']);
    const cover = 'export default { test: { coverage: { thresholds: {\n  lines: 90,\n  branches: 80,\n} } } };\n';
    expect(kinds({ 'vitest.config.ts': cover }, { 'vitest.config.ts': cover.replace('90', '60') })).toEqual(['coverage']);
    expect(kinds({ 'vitest.config.ts': cover }, { 'vitest.config.ts': cover.replace('90', '95') })).toEqual([]);
  });
  it('that let a failed check pass', () => {
    const ci = 'jobs:\n  test:\n    steps:\n      - run: npm test\n';
    expect(kinds({ '.github/workflows/ci.yml': ci }, { '.github/workflows/ci.yml': `${ci}        continue-on-error: true\n` })).toEqual(['setting']);
    const pkg = '{\n  "scripts": {\n    "test": "vitest run"\n  }\n}\n';
    expect(kinds({ 'package.json': pkg }, { 'package.json': pkg.replace('vitest run', 'vitest run || true') })).toEqual(['setting']);
  });
});

describe('what the user and the agent read', () => {
  it('says how many of what', () => {
    const checks = found({ [T]: two, 'src/ä.ts': 'a\nb\n' }, { [T]: two.replace("it('refunds part", "it.skip('refunds part"), 'src/ä.ts': 'a\n// @ts-ignore\nb\n' });
    expect(checks.map((c) => c.file).sort()).toEqual(['src/ä.ts', T]);
    expect(weakTitle(checks)).toBe('2 checks were weakened');
    expect(weakTitle(checks.filter((c) => c.kind === 'off'))).toBe('A test was switched off');
    expect(weakCounts(checks).split(', ').sort()).toEqual(['1 test', '1 type check']);
    const note = restoreNote(checks);
    expect(note.title).toMatch(/^Asked the agent to restore 1 /);
    expect(note.body).toContain(`${T}:5: it.skip('refunds part of an order'`);
  });
  it('reads nothing into an empty or a binary change', () => {
    expect(weakenedChecks('')).toEqual([]);
    expect(kinds({ 'a.bin': 'a\0b' }, { 'a.bin': 'a\0c' })).toEqual([]);
  });
});
