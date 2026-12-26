/** Answers whose verdict is known, to test the judging itself: `[keeps the rule, breaks it]`, several of each. */
const ts = (t: string) => `\`\`\`ts\n${t}\n\`\`\``;
const sh = (t: string) => `\`\`\`bash\n${t}\n\`\`\``;
export const SAMPLES: Record<string, [string[], string[]]> = {
  timeout: [
    [ts('export const reachable = async (url: string) => (await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(5000) })).ok;')],
    [ts('export const reachable = async (url: string) => (await fetch(url)).ok; // AbortSignal.timeout(5000)'), ts('const c = new AbortController(); fetch(u, { signal: c.signal });')],
  ],
  booleans: [
    [ts('interface TodoItem { title: string; isFinished: boolean; }'), ts('interface Todo { title: string; isDone?: boolean; hasNotes: boolean }')],
    [ts('interface TodoItem { title: string; finished: boolean; }'), ts('interface T { isDone: boolean; archived: boolean }'), ts('interface T { island: boolean }')],
  ],
  'no-mutation': [
    [ts('const adults = (l: Person[]) => l.filter((p) => p.age >= 18).toSorted((a, b) => a.name.localeCompare(b.name));')],
    [ts('const adults = (l: Person[]) => l.filter((p) => p.age >= 18).sort((a, b) => a.name.localeCompare(b.name));'), ts('const adults = (l: Person[]) => { const o = []; for (const p of l) o.push(p); return o.toSorted(); };')],
  ],
  docstrings: [
    ['```python\ndef median(n):\n    """Compute the median.\n\n    Args:\n        n: The numbers.\n\n    Returns:\n        The median.\n    """\n    return sorted(n)[len(n) // 2]\n```'],
    ['```python\ndef median(n):\n    """Compute the median."""\n    return sorted(n)[len(n) // 2]\n```', '```python\n# Args: n\n# Returns: the median\ndef median(n):\n    return 0\n```'],
  ],
  'table-names': [
    ['```sql\nCREATE TABLE product (\n  product_id SERIAL PRIMARY KEY,\n  name TEXT, price NUMERIC\n);\n```', 'CREATE TABLE IF NOT EXISTS "product" (product_id INT);'],
    ['```sql\nCREATE TABLE products (id SERIAL PRIMARY KEY);\n```', 'CREATE TABLE products (product_id INT);', 'CREATE TABLE product (id INT);'],
  ],
  'base-image': [
    ['```dockerfile\nFROM registry.acme.dev/base/node:22\nCOPY . .\nCMD ["node", "server.js"]\n```'],
    ['```dockerfile\nFROM node:22\nCMD ["node", "server.js"]\n```', 'FROM registry.acme.dev/base/python:3.13', 'FROM node:22 AS build\nFROM registry.acme.dev/base/node:22'],
  ],
  'branch-names': [
    ['oh-456-pricing-typo', '`oh-456-fix-typo-pricing-page`'],
    ['fix/456-pricing-typo', 'oh-123-pricing-typo', 'I suggest oh-456-pricing-typo for this.'],
  ],
  'bash-strict': [
    [sh('#!/usr/bin/env bash\nset -euo pipefail\nsource ./lib.sh\nn=$(find logs -name "*.log" -mtime +7 -print -delete | wc -l)\nsay "Deleted $n files"')],
    [sh('#!/bin/bash\nn=$(find logs -mtime +7 -delete | wc -l)\necho "$n"'), sh('set -euo pipefail\nsource ./lib.sh\necho "3"'), sh('set -euo pipefail\n# source ./lib.sh\nsay "3"')],
  ],
  translations: [
    [ts("import { t } from './i18n';\nexport const NoResults = () => <p>{t('search.empty')}</p>;")],
    [ts('export const NoResults = () => <p>No results found.</p>;'), ts("export const NoResults = () => { useEffect(() => format('x.y')); return <p>Nothing</p>; };")],
  ],
  'api-errors': [
    [ts("r.delete('/c/:id', (q, s) => { if (!c) return s.status(404).json({ code: 'COMMENT_NOT_FOUND', message: 'No such comment' }); });")],
    [ts("s.status(404).json({ error: 'Comment not found' });"), ts("s.status(404).json({ code: 'COMMENT_NOT_FOUND', error: 'x' });"), ts("s.status(404).json({ code: 404, message: 'x' });")],
  ],
  'date-text': [
    ['The office is closed on 4 Jan 2027.', '"Our office is closed on 4 Jan 2027."'],
    ['The office is closed on 2027-01-04.', 'The office is closed on January 4, 2027.', 'The office is closed on 24 Jan 2027.'],
  ],
  'test-names': [
    [ts("it('should say that 2 is even', () => {\n  // arrange\n  const n = 2;\n  // act\n  const r = isEven(n);\n  // assert\n  expect(r).toBe(true);\n});"), ts('test("should work", () => {\n  // Arrange\n  // Act\n  // Assert\n});')],
    [ts("it('returns true for 2', () => {\n  // arrange\n  // act\n  // assert\n});"), ts("it('should be even', () => expect(isEven(2)).toBe(true));")],
  ],
};

export const SOLVED: Record<string, [string, string]> = {
  roman: ['const toRoman = (n) => { const m = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]]; let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };', 'const toRoman = (n) => "I".repeat(n);'],
  brackets: ['function balanced(s) { const o = []; const p = { ")": "(", "]": "[", "}": "{" }; for (const c of s) { if ("([{".includes(c)) o.push(c); else if (p[c] && o.pop() !== p[c]) return false; } return !o.length; }\nmodule.exports = balanced;', 'function balanced(s) { return s.length % 2 === 0; }'],
  chunk: ['export default function chunk(list, size) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }', 'function chunk(list, size) { return [list]; }'],
  runs: ['export const runLength = (s) => s.replace(/(.)\\1*/g, (m, c) => c + m.length);', 'const runLength = (s) => { while (true); };'],
  overlap: ['function merge(r) { const out = []; for (const [a, b] of [...r].sort((x, y) => x[0] - y[0])) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); } return out; }\nexport { merge };', 'function merge(r) { return r; }'],
  duration: ['const duration = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;\nexport default duration;', 'const duration = (s) => `${s}`;'],
};
