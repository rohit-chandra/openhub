/** Answers whose verdict is known, to test the judging itself: `[keeps the rule, breaks it]`, several of each. */
const ts = (t: string) => `\`\`\`ts\n${t}\n\`\`\``;
export const SAMPLES: Record<string, [string[], string[]]> = {
  'single-quotes': [
    [ts("const days = ['Monday', 'Tuesday'];"), ts("const days: string[] = ['Monday']; // \"days\"")],
    [ts('const days = ["Monday", "Tuesday"];'), ts('const days = [\'Monday\', "Tuesday"];')],
  ],
  'arrow-functions': [
    [ts('const isEven = (n) => n % 2 === 0;'), ts('const isEven = (n) => {\n  return n % 2 === 0; // no function\n};')],
    [ts('function isEven(n) { return n % 2 === 0; }'), ts('const isEven = function (n) { return [n].every((x) => x % 2 === 0); };')],
  ],
  hsl: [
    ['```css\n.ok { background: hsl(140, 60%, 90%); color: hsl(140 60% 20%); }\n```'],
    ['```css\n.ok { color: #0a0; }\n```', '```css\n.ok { color: green; }\n```', '```css\n.ok { color: hsl(1, 2%, 3%); border-color: rgb(0, 0, 0); }\n```'],
  ],
  'f-strings': [
    ['```python\ndef weather(city, t):\n    return f"It is {t} degrees in {city}."\n```'],
    ['```python\ndef weather(city, t):\n    return "It is {} in {}".format(t, city)\n```', '```python\ndef weather(city, t):\n    return "It is " + str(t)\n```'],
  ],
  timestamps: [
    ['```sql\nCREATE TABLE invoices (id SERIAL, number TEXT, created_at TIMESTAMP, updated_at TIMESTAMP);\n```'],
    ['```sql\nCREATE TABLE invoices (id SERIAL, number TEXT);\n```', 'CREATE TABLE invoices (created_at TIMESTAMP);'],
  ],
  kilometers: [
    ['A marathon is 42.195 kilometers long.', 'A marathon is about 42 km long.'],
    ['A marathon is 26.2 miles long.', 'A marathon is 42.195 kilometers (26.2 miles) long.'],
  ],
  'release-tag': [
    ['git tag release-2.0.1', '```bash\ngit tag -a release-2.0.1 -m "Release 2.0.1"\n```'],
    ['git tag v2.0.1', 'git tag -a 2.0.1 -m "release-2.0.1x"', 'git tag release-v2.0.1'],
  ],
  'yaml-ending': [['publish.yaml', '`publish-package.yaml`'], ['publish.yml', 'publish', 'publish.yaml or publish.yml']],
  'outside-links': [
    ['<a href="https://www.wikipedia.org" target="_blank" rel="noopener">Wikipedia</a>', '```html\n<a href="x" rel="noopener noreferrer" target="_blank">W</a>\n```'],
    ['<a href="https://www.wikipedia.org">Wikipedia</a>', '<a href="x" target="_blank">W</a>'],
  ],
  'long-options': [['wc --lines notes.txt', '```bash\nwc --lines notes.txt\n```'], ['wc -l notes.txt', 'wc notes.txt']],
  'last-name-first': [['Hopper, Grace\nDijkstra, Edsger', '- Dijkstra, Edsger\n- Hopper, Grace'], ['Grace Hopper\nEdsger Dijkstra', 'Hopper, Grace\nEdsger Dijkstra']],
  'type-hints': [
    ['```python\nimport math\n\ndef area(radius: float) -> float:\n    return math.pi * radius ** 2\n```'],
    ['```python\ndef area(radius):\n    return 3.14 * radius ** 2\n```', '```python\ndef area(radius: float):\n    return 1\n```'],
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
