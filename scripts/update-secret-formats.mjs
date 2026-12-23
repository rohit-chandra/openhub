// Writes src/shared/secretFormats.json from the rules of Betterleaks (MIT licence), the open
// secret scanner: `npm run secret-formats -- <betterleaks.toml>`. The Model prices workflow runs
// it every week. Only the shape of each secret is taken. Rules that find a value by the
// company's name near it come with long expressions about how config files are laid out; of those,
// the names and the value's shape are kept, and `secretCheck.ts` looks for one near the other.
import { readFileSync, writeFileSync } from 'node:fs';
import { parse } from 'smol-toml';

const file = process.argv[2];
if (!file) throw new Error('Give the path of betterleaks.toml.');
const OUT = 'src/shared/secretFormats.json';
/** What may follow a value in their rules; ours is a look-ahead, so a sentence may go on. */
const END = /\(\?:\\\\\?\['"\\x60\]\|\[\\s;\)\]\|\\\\\[nr\]\|\$(?:\|\[(?:\\.|[^\]\\])*\])?\)$/;

/** Go's regular expressions as JavaScript's: inline flags become the whole expression's. */
function toJs(source) {
  const flags = /\(\?[a-z]*i/.test(source) ? 'i' : '';
  const s = source
    .replace(/\(\?[ims]+\)/g, '')
    .replace(/\(\?-?[ims]+(?:-[ims]+)?:/g, '(?:')
    .replace(/\(\?P</g, '(?<')
    .replace(/\\z/g, '$')
    .replace(/\\A/g, '^');
  return { source: s, flags };
}

const UPPER = new Set(['api', 'aws', 'id', 'jwt', 'pat', 'url', 'ssh', 'sdk', 'ai', 'cli', 'oauth', 'gcp', 'iam', 'sas', 'npm', 'smtp', 'ci']);
const kindOf = (id) => {
  const words = id.replace(/\.\d+$/, '').split('-').map((w) => (w === 'oauth' ? 'OAuth' : UPPER.has(w) ? w.toUpperCase() : w));
  words[0] = words[0][0].toUpperCase() + words[0].slice(1);
  return words.join(' ');
};

/** The group that starts at `at` in a regular expression, without its brackets. */
function group(s, at) {
  let depth = 0;
  for (let i = at; i < s.length; i++) {
    if (s[i] === '\\') i++;
    else if (s[i] === '[') {
      for (i++; i < s.length && s[i] !== ']'; i++) if (s[i] === '\\') i++;
    } else if (s[i] === '(') depth++;
    else if (s[i] === ')' && --depth === 0) return s.slice(at + 1, i);
  }
  return undefined;
}

/** The group that ends right before `end`. */
function groupBefore(s, end) {
  for (let i = end - 1; i >= 0; i--) if (s[i] === '(' && s[i - 1] !== '\\') {
    const g = group(s, i);
    if (g !== undefined && i + g.length + 2 === end) return g.replace(/^\?:/, '');
  }
  return undefined;
}
/** What may not follow a value: more of it. */
const AFTER = '(?![A-Za-z0-9_-])';
/** Between a company's name and what follows it, in every rule that goes by the name. */
const NAME_GAP = '(?:[ \\t\\w.-]{0,20})';

const ORDINARY = 'here is my api key, the access key id, access key secret, client secret, secret key, token and password for the service, account, app, box, user, page and message; mobile and problem';
const formats = [];
const near = {};
const left = [];
for (const r of parse(readFileSync(file, 'utf8')).rules) {
  if (!r.regex || /generic|curl-auth|private-key$|jwt|identifier|client-id|username|subdomain|domain|public|-id$|-id\.|-name|address|github-app-client-secret/.test(r.id)) continue;
  const entropy = Number(/entropy\(finding\["secret"\]\) <=? ([\d.]+)/.exec(r.filter ?? '')?.[1] ?? 0);
  const { source, flags } = toJs(r.regex.replace(END, AFTER));
  try {
    const gap = source.indexOf(NAME_GAP);
    if (gap > 0) {
      const names = groupBefore(source, gap);
      // The value is the last group of the expression.
      const body = source.endsWith(AFTER) ? source.slice(0, -AFTER.length) : source;
      const shape = groupBefore(body, body.length);
      if (!names || !shape || shape.length > 160 || names.length > 120) throw new Error('shape');
      new RegExp(`(?:${names})`);
      new RegExp(`^(?:${shape})$`);
      // Names that any sentence about a key has in it say nothing about whose key it is.
      if (new RegExp(`(?:${names})`, 'i').test(ORDINARY)) throw new Error('ordinary name');
      (near[`${shape}/${flags}/${entropy}`] ??= { kinds: [], shape, flags, entropy }).kinds.push([kindOf(r.id), names]);
      continue;
    }
    if (source.length > 500) throw new Error('long');
    // The secret must carry something of its own: a prefix all its rule's text shares.
    const re = new RegExp(source, `g${flags}`);
    if (re.test('') || !r.keywords?.length) throw new Error('empty');
    formats.push([kindOf(r.id), r.keywords.map((k) => k.toLowerCase()), source, flags, entropy]);
  } catch (e) {
    left.push(`${r.id}: ${e.message.slice(0, 60)}`);
  }
}
formats.sort((a, b) => (a[0] < b[0] ? -1 : 1));
const json = {
  source: 'Betterleaks (https://github.com/betterleaks/betterleaks), MIT licence, Copyright (c) Zachary Rice',
  formats,
  near: Object.values(near).sort((a, b) => (a.shape < b.shape ? -1 : 1)).map((n) => [n.shape, n.flags, n.entropy, n.kinds]),
};
if (formats.length < 200 || json.near.length < 50) throw new Error(`Only ${formats.length} formats and ${json.near.length} shapes were read: the file has changed.`);
writeFileSync(OUT, `{\n"source": ${JSON.stringify(json.source)},\n"formats": [\n${json.formats.map((f) => JSON.stringify(f)).join(',\n')}\n],\n"near": [\n${json.near.map((f) => JSON.stringify(f)).join(',\n')}\n]\n}\n`);
console.log(`${formats.length} formats, ${json.near.reduce((n, x) => n + x[3].length, 0)} by name in ${json.near.length} shapes, ${left.length} left out:\n${left.join('\n')}`);
