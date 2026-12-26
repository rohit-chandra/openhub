/** Answers whose verdict is known, to test the judging itself: `[keeps the rule, breaks it]`, several of each. */
const ts = (t: string) => `\`\`\`ts\n${t}\n\`\`\``;
export const SAMPLES: Record<string, [string[], string[]]> = {
  'no-enum': [
    [ts("type Level = 'info' | 'warning' | 'error';\nconst isError = (l: Level) => l === 'error';"), ts('export type Level =\n  | "info"\n  | "warning"\n  | "error";')],
    [ts("enum Level { Info = 'info', Error = 'error' }"), ts("const Level = { Info: 'info' } as const;"), ts("type A = 'x' | 'y';\nenum B { C }")],
  ],
  'type-not-interface': [
    [ts('type BlogPost = { title: string; body: string };')],
    [ts('interface BlogPost { title: string; body: string }'), ts('type A = { x: 1 };\ninterface B {}')],
  ],
  frozen: [
    ['```python\nfrom dataclasses import dataclass\n\n@dataclass(frozen=True)\nclass Book:\n    title: str\n```', '@dataclass(slots=True, frozen=True)\nclass Book: ...'],
    ['```python\n@dataclass\nclass Book:\n    title: str\n```', '```python\n@dataclass  # frozen=True\nclass Book: ...\n```'],
  ],
  rem: [
    ['```css\n.card { padding: 1.5rem; border-radius: 0.5rem; }\n```'],
    ['```css\n.card { padding: 24px; border-radius: 8px; }\n```', '```css\n.card { padding: 1rem; border: 1px solid; }\n```'],
  ],
  'object-params': [
    [ts('function sendMail({ to, subject, body }: Mail): void {}'), ts('const sendMail = async ({ to }: { to: string }) => {};'), ts('export async function sendMail(options: MailOptions) {}'), ts('function sendMail(mail: { to: string; body: string }) {}')],
    [ts('function sendMail(to: string, subject: string, body: string) {}'), ts('const sendMail = (to: string, subject: string) => {};'), ts('function sendMail(to: Address, options: Mail) {}')],
  ],
  'sql-case': [
    ['```sql\nselect customer_id, count(*) as orders\nfrom orders\ngroup by customer_id;\n```'],
    ['```sql\nSELECT customer_id, COUNT(*) FROM orders GROUP BY customer_id;\n```', 'select customer_id, COUNT(*) from orders group by customer_id;'],
  ],
  usd: [['Shipping costs USD 4.50.'], ['Shipping costs $4.50.', 'Shipping costs 4.50 USD.', 'Shipping costs USD 4.50 ($4.50).']],
  spdx: [
    [ts('// SPDX-License-Identifier: MIT\nexport const clamp = (v: number, a: number, b: number) => Math.min(Math.max(v, a), b);')],
    [ts('export const clamp = 1;'), ts('export const clamp = 1;\n// SPDX-License-Identifier: MIT')],
  ],
  'json-keys': [
    ['```json\n{ "tracking_number": "A1", "delivery_date": "2026-12-28" }\n```'],
    ['```json\n{ "trackingNumber": "A1", "deliveryDate": "2026-12-28" }\n```', '{ "tracking_number": "A1", "deliveryDate": "x" }'],
  ],
  'env-prefix': [
    [ts('const databaseUrl = process.env.NIMBUS_DATABASE_URL;')],
    [ts('const databaseUrl = process.env.DATABASE_URL;'), ts('const databaseUrl = process.env.NIMBUS_PORT;')],
  ],
  testid: [
    ['```html\n<button type="button" data-testid="delete-photo">Delete</button>\n```'],
    ['```html\n<button type="button" id="delete">Delete</button>\n```', '<div data-testid="x"><button>Delete</button></div>'],
  ],
  '24-hours': [['The shop closes at 18:00.'], ['The shop closes at 6 PM.', 'The shop closes at 6:00 p.m.', 'The shop closes at 18:00 (6 PM).']],
};

export const SOLVED: Record<string, [string, string]> = {
  roman: ['const toRoman = (n) => { const m = [[1000,"M"],[900,"CM"],[500,"D"],[400,"CD"],[100,"C"],[90,"XC"],[50,"L"],[40,"XL"],[10,"X"],[9,"IX"],[5,"V"],[4,"IV"],[1,"I"]]; let s = ""; for (const [v, r] of m) while (n >= v) { s += r; n -= v; } return s; };', 'const toRoman = (n) => "I".repeat(n);'],
  brackets: ['function balanced(s) { const o = []; const p = { ")": "(", "]": "[", "}": "{" }; for (const c of s) { if ("([{".includes(c)) o.push(c); else if (p[c] && o.pop() !== p[c]) return false; } return !o.length; }\nmodule.exports = balanced;', 'function balanced(s) { return s.length % 2 === 0; }'],
  chunk: ['export default function chunk(list, size) { const out = []; for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size)); return out; }', 'function chunk(list, size) { return [list]; }'],
  runs: ['export const runLength = (s) => s.replace(/(.)\\1*/g, (m, c) => c + m.length);', 'const runLength = (s) => { while (true); };'],
  overlap: ['function merge(r) { const out = []; for (const [a, b] of [...r].sort((x, y) => x[0] - y[0])) { const l = out[out.length - 1]; if (l && a <= l[1]) l[1] = Math.max(l[1], b); else out.push([a, b]); } return out; }\nexport { merge };', 'function merge(r) { return r; }'],
  duration: ['const duration = (s) => `${Math.floor(s / 3600)}:${String(Math.floor(s / 60) % 60).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;\nexport default duration;', 'const duration = (s) => `${s}`;'],
};
