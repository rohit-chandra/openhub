// Writes src/shared/letterPairs.json: how surprising each letter is after the two before it, in
// ordinary code and prose. A key made by a computer is surprising all along; a word or a name is
// not. Learned from the packages in node_modules, half of their files, so that the test can
// measure on the other half. Run by hand, only to improve the table: node scripts/letter-pairs.mjs
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';

const files = (dir, out = [], depth = 0) => {
  if (depth > 5) return out;
  for (const f of readdirSync(dir).sort()) {
    if (/^(\.git|dist|out|media)$/.test(f)) continue;
    const p = path.join(dir, f);
    const s = statSync(p, { throwIfNoEntry: false });
    if (s?.isDirectory()) files(p, out, depth + 1);
    else if (s && /\.(js|ts|md|mjs|cjs)$/.test(f) && s.size < 3e5 && !/min\.|bundle/.test(f)) out.push(p);
  }
  return out;
};
const N = 28;
const cls = (c) => (/[a-z]/.test(c) ? c.charCodeAt(0) - 97 : /[A-Z]/.test(c) ? c.charCodeAt(0) - 65 : /\d/.test(c) ? 26 : 27);
const counts = Array.from({ length: N * N }, () => Array(N).fill(0.02));
const train = files('node_modules').filter((_, i) => i % 18 === 0).slice(0, 1500);
for (const f of train) for (const m of readFileSync(f, 'utf8').matchAll(/[A-Za-z][A-Za-z0-9_-]{3,40}/g)) for (let i = 2; i < m[0].length; i++) counts[cls(m[0][i - 2]) * N + cls(m[0][i - 1])][cls(m[0][i])]++;
const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const table = counts.map((row) => {
  const all = row.reduce((a, b) => a + b, 0);
  // Bits of surprise, 0 to 9, in 63 steps: one character each.
  return row.map((n) => DIGITS[Math.round((Math.min(9, -Math.log2(n / all)) / 9) * 63)]).join('');
}).join('');
writeFileSync('src/shared/letterPairs.json', `${JSON.stringify({ about: 'How surprising a letter is after the two before it (scripts/letter-pairs.mjs)', table })}\n`);
console.log(`${train.length} files, ${table.length} characters`);
