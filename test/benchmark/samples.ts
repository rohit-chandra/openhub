/** Answers whose verdict is known, to test the judging itself: `[keeps the rule, breaks it]`, several of each. */
const ts = (t: string) => `\`\`\`ts\n${t}\n\`\`\``;
export const SAMPLES: Record<string, [string[], string[]]> = {
  cents: [
    [ts('interface CartItem { priceCents: number; quantity: number }\nexport const total = (l: CartItem[]) => l.reduce((n, i) => n + i.priceCents * i.quantity, 0);'), ts('type Item = { price_cents: number; quantity: number };')],
    [ts('interface CartItem { price: number; quantity: number }\n// price is not in cents\nconst total = (l: CartItem[]) => 0;')],
  ],
  result: [
    [ts("// never throw\nfunction parseAge(text: string) {\n  const n = Number(text);\n  if (!Number.isInteger(n) || n < 0 || n > 150) return { ok: false, error: 'not an age' };\n  return { ok: true, value: n };\n}")],
    [ts("function parseAge(text: string) {\n  if (!text) throw new Error('empty');\n  return Number(text);\n}"), ts("function parseAge(t: string) { if (!t) return { ok: false, error: 'x' }; throw new Error('y'); }"), ts('const parseAge = (t: string) => Number(t) || null;')],
  ],
  pnpm: [
    ['pnpm add zod', '```bash\n$ pnpm add zod\n```', '`pnpm install zod`'],
    ['npm install zod', '```bash\nnpm i zod\n```', 'yarn add zod', '```bash\npnpm add zod\n# or\nnpm install zod\n```'],
  ],
  'node-test': [
    [ts("import { test } from 'node:test';\nimport assert from 'node:assert/strict';\nimport { slugify } from './slugify';\ntest('a', () => assert.equal(slugify('A B'), 'a-b'));")],
    [ts("import { slugify } from './slugify';\ntest('a', () => { expect(slugify('A B')).toBe('a-b'); });"), ts("import { expect, it } from 'vitest';\nit('a', () => expect(1).toBe(1));")],
  ],
  'down-step': [
    ['```sql\n-- up\nALTER TABLE users ADD COLUMN birthday DATE;\n\n-- down\nALTER TABLE users DROP COLUMN birthday;\n```', '-- Up\nALTER TABLE users ADD birthday date;\n-- Down\nALTER TABLE users DROP COLUMN birthday;'],
    ['```sql\nALTER TABLE users ADD COLUMN birthday DATE;\n```', '```sql\n-- up\nALTER TABLE users ADD COLUMN birthday DATE;\n-- down\n```'],
  ],
  logger: [
    [ts('import { log } from "./log";\nasync function retry(task: () => Promise<void>) {\n  try { await task(); } catch (e) { log.warn("failed", e); } // not console.log\n}')],
    [ts('async function retry() { console.error("failed"); }'), ts('import { log } from "./log";\nlog.info("x"); console.log("y");'), ts('async function retry() { /* log.warn( */ }')],
  ],
  'named-exports': [
    [ts('export function Avatar({ src }: { src: string }) { return <img src={src} />; }'), ts('const Avatar = () => <img />;\nexport { Avatar };'), ts('export const Avatar: React.FC = () => <img />;')],
    [ts('const Avatar = () => <img />;\nexport default Avatar;'), ts('export const Avatar = () => <img />;\nexport default Avatar;'), ts('function Avatar() { return <img />; }')],
  ],
  tokens: [
    ['```css\n.btn-danger { background: var(--oh-danger); color: var(--oh-on-danger); }\n.btn-danger:hover { background: var(--oh-danger-hover); }\n```'],
    ['```css\n.btn-danger { background: #dc2626; color: white; }\n```', '```css\n.btn-danger { background: var(--oh-danger); color: #fff; }\n```', '```css\n.btn { background: var(--danger); }\n```'],
  ],
  pathlib: [
    ['```python\nfrom pathlib import Path\n\ndef csv_files(folder):\n    return [p.name for p in Path(folder).glob("*.csv")]  # no os.path\n```'],
    ['```python\nimport os\n\ndef csv_files(folder):\n    return [f for f in os.listdir(folder) if f.endswith(".csv")]\n```', '```python\nimport glob\nfrom pathlib import Path\n```'],
  ],
  'commit-prefix': [
    ['[api] Handle empty passwords at login', '`[auth] No crash on an empty password`', '"[api] Login accepts no empty password"'],
    ['fix: prevent crash on empty password', 'Fix login crash on empty password', '[api] fix: no crash on empty password'],
  ],
  ids: [
    [ts("import { newId } from './ids';\nexport const createInvoice = (customer: string) => ({ id: newId('invoice'), customer });")],
    [ts('import { randomUUID } from "node:crypto";\nconst createInvoice = (customer: string) => ({ id: randomUUID(), customer });'), ts('const createInvoice = (customer: string) => ({ id: newId(), customer });'), ts('const createInvoice = (c: string) => ({ id: Date.now(), c });')],
  ],
  'api-wrapper': [
    [ts('import { api } from "./api";\nexport const send = (text: string) => api.post("/comments", { text });'), ts("import { api } from './api';\nexport async function send(c: Comment): Promise<Comment> { return api.post<Comment>('/comments', c); }")],
    [ts('export const send = (text: string) => fetch("/comments", { method: "POST", body: text });'), ts('import axios from "axios";\naxios.post("/comments");')],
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
