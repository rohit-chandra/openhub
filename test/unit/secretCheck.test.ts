import { execFileSync } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import RandExp from 'randexp';
import { describe, expect, it } from 'vitest';
import { checkText, hashValues, surprise } from '../../src/shared/secretCheck';
import { sha256 } from '../../src/shared/sha256';
import table from '../../src/shared/secretFormats.json';

/*
 * How well keys of any format are found, and how often ordinary text is taken for one. Every key
 * here is made at random when the test runs (always the same ones, from a seed). The limits are
 * the measured result with a little room: a change that finds less, or stops at more, fails.
 */
let seed = 20261222;
const rnd = () => ((seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0), seed / 2 ** 32);
const pick = <T>(a: ArrayLike<T>) => a[Math.floor(rnd() * a.length)];
const gen = (cs: string, n: number) => Array.from({ length: n }, () => pick(cs)).join('');
const L = 'abcdefghijklmnopqrstuvwxyz';
const U = L.toUpperCase();
const D = '0123456789';
const H = `${D}abcdef`;
const ALL = L + U + D;

const WAYS: Record<string, (k: string) => string> = {
  'nothing but the key': (k) => k,
  'in a sentence': (k) => `can you call the weather service with ${k} and show me the forecast`,
  '"it is"': (k) => `here is my api key for the service, it is ${k}`,
  'api_key: ': (k) => `api_key: ${k}`,
  'NAME_KEY=': (k) => `WEATHER_KEY=${k}`,
  'after the word key': (k) => `use this key ${k} to test the endpoint`,
  'in curl': (k) => `curl -H "X-Custom: ${k}" https://api.example.org/v1/items`,
};
const found = (t: string, k: string) => {
  const i = t.indexOf(k);
  return checkText(t).some((m) => m.start <= i + 2 && m.end >= i + k.length - 2);
};
/** Per cent of keys found, over every way to write them; and for each way. */
function rate(shapes: Record<string, () => string>, n = 40) {
  const misses: Record<string, number> = {};
  let all = 0;
  let hit = 0;
  for (const [shape, make] of Object.entries(shapes))
    for (const [way, write] of Object.entries(WAYS))
      for (let i = 0; i < n; i++) {
        const k = make();
        all++;
        if (found(write(k), k)) hit++;
        else misses[`${shape}, ${way}`] = (misses[`${shape}, ${way}`] ?? 0) + 1;
      }
  return { percent: (hit / all) * 100, misses: Object.entries(misses).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, v]) => `${k}: ${v}/${n}`).join('; ') };
}

describe('keys of any format', () => {
  it('the shapes the check was tuned on', () => {
    const r = rate({
      'hex 32': () => gen(H, 32), 'hex 40': () => gen(H, 40), 'hex 64': () => gen(H, 64), UUID: () => [8, 4, 4, 4, 12].map((n) => gen(H, n)).join('-'),
      'letters and digits 16': () => gen(ALL, 16), 'letters and digits 24': () => gen(ALL, 24), 'letters and digits 32': () => gen(ALL, 32), 'letters and digits 64': () => gen(ALL, 64),
      'lower case 20': () => gen(L + D, 20), 'lower case 32': () => gen(L + D, 32), 'upper case 20': () => gen(U + D, 20),
      'base64 44': () => randomBytes(32).toString('base64'), 'base64url 43': () => randomBytes(32).toString('base64url'), 'base64 200': () => randomBytes(150).toString('base64'),
      'a prefix nobody knows': () => `${gen(L, 3)}${pick(['_', '-', '.'])}${pick(['', 'live_', 'v1.', 'prod-'])}${gen(ALL, 28)}`, 'two parts': () => `${gen(ALL, 18)}.${gen(ALL, 22)}`, 'short, 12': () => gen(ALL, 12),
    });
    expect(r.percent, r.misses).toBeGreaterThan(95.5);
  });

  it('shapes it was never tuned on', () => {
    const b58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
    const r = rate({
      'hex 48': () => gen(H, 48), 'base58 51': () => gen(b58, 51), 'base32 26': () => gen('0123456789ABCDEFGHJKMNPQRSTVWXYZ', 26), 'lower case 26': () => gen(L + D, 26), 'letters only 36': () => gen(L + U, 36),
      'groups of 5': () => Array.from({ length: 5 }, () => gen(U + D, 5)).join('-'), 'with a colon': () => `${gen(D, 9)}:${gen(ALL, 35)}`, 'three parts': () => [gen(ALL, 20), gen(ALL, 12), gen(ALL, 30)].join('_'),
      'word prefix': () => `acme_${pick(['test', 'live', 'sandbox'])}_${gen(ALL, 22)}`, 'letters and digits 20': () => gen(ALL, 20), 'long, 300': () => gen(ALL, 300),
    });
    expect(r.percent, r.misses).toBeGreaterThan(96);
  });

  it('passwords and short codes that the text names', () => {
    const pw = ['hunter2', 'Summer2024!', 'P@ssw0rd99', 'Tr0ub4dor&3', 'rohit@1234', 'qwerty12', 'Blue$ky77', 'letmein1', gen(L + D, 7), `${gen(U, 1)}${gen(L, 5)}${gen(D, 3)}!`];
    const missed = pw.flatMap((p) => [`the password is ${p}`, `password: ${p}`, `login with admin and pass ${p}`, `db pwd = ${p}`, `DB_PASSWORD=${p}`].filter((t) => !found(t, p)));
    expect(missed.length / (pw.length * 5), missed.join(' | ')).toBeLessThan(0.1);
    expect(checkText('the pin is 482913')[0]?.value).toBe('482913');
  });

  it('the formats of Betterleaks, in the middle of a sentence', () => {
    const missed: string[] = [];
    let n = 0;
    for (const [kind, words, source, flags] of table.formats as [string, string[], string, string, number][]) {
      const make = new RandExp(source.replace(/\(\?<?![^)]*\)/g, '').replace(/\(\?<\w+>/g, '('), flags);
      make.max = 24;
      make.randInt = (a: number, b: number) => a + Math.floor(rnd() * (b - a + 1));
      const keys = Array.from({ length: 5 }, () => make.gen().replace(/[^\x20-\x7e]/g, ' ').trim()).filter((k) => words.some((w) => k.toLowerCase().includes(w)));
      if (!keys.length) continue;
      n++;
      if (keys.filter((k) => checkText(`please try ${k} now`).length > 0).length < keys.length * 0.6) missed.push(kind);
    }
    expect(n).toBeGreaterThan(200);
    expect(missed.length / n, missed.join(', ')).toBeLessThan(0.05);
  });

  it('after a backslash that is not a path', () => {
    const k = gen(ALL, 28);
    expect(checkText(`the answer was {"text":"one\\\\n${k}"}`)).toHaveLength(1);
  });

  it('says how sure it is, and which part of the text it means', () => {
    const k = gen(L + D, 24);
    const [m] = checkText(`can you call the weather service with ${k}, and show me the forecast`);
    expect(m).toMatchObject({ value: k, uncertain: true, saveable: true });
    const sure = `ghp_${gen(ALL, 36)}`;
    expect(checkText(`use ${sure}`)[0]).toMatchObject({ value: sure, kind: 'GitHub personal access token' });
    expect(checkText(`use ${sure}`)[0].uncertain).toBeUndefined();
    const u = gen(ALL, 24);
    expect(checkText(`open https://api.example.org/v1/items?limit=3&api_key=${u}&x=1`).map((x) => x.value)).toEqual([u]);
  });

  it('values it has only hashes of: found in any place, and those the user allowed left alone', () => {
    const plain = 'correct horse 9'; // nothing about it looks like a key
    const known = hashValues('salt', [plain, 'plumtree-lane']);
    expect(checkText(`connect with ${plain} please`, { known })[0]).toMatchObject({ value: plain, start: 13 });
    expect(checkText('url=plumtree-lane;', { known }).map((m) => m.value)).toEqual(['plumtree-lane']);
    expect(checkText('xplumtree-lanes', { known })).toEqual([]);
    expect(JSON.stringify(known)).not.toContain('plum');
    const k = gen(ALL, 30);
    expect(checkText(`look at ${k} now`)).toHaveLength(1);
    expect(checkText(`look at ${k} now`, { allowed: hashValues('other', [k]) })).toEqual([]);
    expect(checkText(`look at ${k} now`, { ignore: [k] })).toEqual([]);
  });

  it('sha256 is the real one', () => {
    for (const t of ['', 'abc', 'ü€😀', 'x'.repeat(55), 'x'.repeat(56), 'x'.repeat(64), 'y'.repeat(1000)]) expect(sha256(t)).toBe(createHash('sha256').update(t).digest('hex'));
  });
});

describe('ordinary text is left alone', () => {
  it('takes no product with its version for a key, alone or in a sentence', () => {
    expect(checkText('Tokens: llama3.3:70b', {})).toEqual([]);
    for (const name of ['Galaxy-S24-Ultra', 'iPhone-15-Pro-Max', 'Claude-Opus-5.6', 'GPT-5.5-Pro']) for (const text of [name, `My phone is a ${name}.`, `model: ${name}`]) expect(checkText(text, {}), text).toEqual([]);
  });

  it('what people write to an agent', () => {
    const fine = [
      'fix the login flow, the password field is empty after a refresh', 'the token is expired after 15 minutes, make it 30', 'add an api key setting to the options page', 'the secret is to keep it simple', 'rename getUserAuthenticationToken to getToken',
      'revert commit 3f2a9c81d4e5b6a7980112233445566778899aab please', 'see https://github.com/rohit-chandra/openhub/pull/33/files#diff-9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08R12', 'open src/engines/opencode/subagents.ts:142 and test/ui/suites/backgroundTasks.mjs',
      'session id: 6fa459ea-ee8a-3ca4-894e-db77e160355e', 'the build failed at 2026-12-22T18:37:12.123Z with exit code 137', 'use primary key id and foreign key user_id', 'key: value pairs in yaml, key = name', 'press the key Ctrl+Shift+P', 'the pass rate is 98%',
      'npm install @anthropic-ai/claude-agent-sdk@0.2.14 --save-dev', 'model claude-sonnet-5-20251101 or gpt-5.6-codex-max-2026-04-01', 'const token = await getToken(user.id)', 'password: string; confirmPassword?: string', 'tokens: usage.input_tokens + usage.output_tokens2',
      'sha256:9f86d081884c7d659a2feaa0c55ad015a3bf4f1b2b0b822cd15d6c15b0f00a08', 'integrity sha512-z4PhNX7vuL3xVChQ1m2AB9Yg5AULVxXcg/SpIdNs6c5H0NE8XYXysP+DGNKHfuwvY7kxvUdBeoGlODJ6+SfaPg==', 'the api returns 200 but the page shows ERR_CONNECTION_REFUSED', 'use pat as the variable name', 'the keys are sorted by last_modified_at_2',
      'run node C:/Users/RUNNER~1/AppData/Local/Temp/ochub-test-Qx7Zp2/scripts-kV93bT/serve.js 54321', '{"command":"node D:/a/_temp/x9Kq2Lm8Rt4Vw7Zb/wait.js 7 3"}', 'open C:\\Users\\me\\AppData\\Local\\Temp\\x9Kq2Lm8Rt4Vw7Zb\\out.log', '{"path":"C:\\\\Users\\\\me\\\\x9Kq2Lm8Rt4Vw7ZbQ\\\\out.log"}', 'see \\\\server\\share\\x9Kq2Lm8Rt4Vw7ZbQ and /private/var/folders/x9/Kq2Lm8Rt4Vw7ZbQ1pY3/T/out',
      'can you ask codex, claude code and opencode2 the same question?', 'com.example.app.MainActivity$OnClickListener', 'aria-labelledby="radix-tabs-trigger-overview"', 'the password is wrong when I sign in with two factors', 'my credentials are in the vault, use the saved one', 'v0.40.0-beta.12+build.20261222',
    ];
    expect(fine.flatMap((t) => checkText(t).map((m) => `${m.value} ← ${t}`))).toEqual([]);
  });

  /** Files of the packages the letter table did not learn from. */
  const files = (dir: string, re: RegExp, out: string[] = [], depth = 0): string[] => {
    if (depth > 5) return out;
    for (const f of readdirSync(dir).sort()) {
      if (/^(\.git|dist|out|media)$/.test(f)) continue;
      const p = path.join(dir, f);
      const s = statSync(p, { throwIfNoEntry: false });
      if (s?.isDirectory()) files(p, re, out, depth + 1);
      else if (s && re.test(f) && s.size < 3e5 && !/min\.|bundle/.test(f)) out.push(p);
    }
    return out;
  };
  /** Different values taken for a key, per million characters. */
  const perMillion = (texts: string[]) => {
    const values = new Set<string>();
    let chars = 0;
    for (const t of texts) {
      chars += t.length;
      for (const m of checkText(t)) values.add(m.value);
    }
    return { rate: values.size / (chars / 1e6), chars, some: [...values].slice(0, 60).map((v) => v.slice(0, 50)).join('\n') };
  };

  it('code and documents of other people: at most a few in a million characters', () => {
    // Every sixth file, picked by its name: picked by its place in the list, an update of one package changed the whole sample.
    // A program compiled into a string (WebAssembly in a .js file) is neither code nor a document.
    const picked = (f: string) => parseInt(createHash('sha1').update(f.split(path.sep).join('/')).digest('hex').slice(0, 6), 16) % 6 === 0;
    const texts = files('node_modules', /\.(js|ts|md|mjs|cjs)$/).filter(picked).map((f) => readFileSync(f, 'utf8')).filter((t) => !/[A-Za-z0-9+/:]{2000}/.test(t));
    const r = perMillion(texts);
    // How much there is depends on the packages: enough to mean something, not an exact amount.
    expect(r.chars).toBeGreaterThan(4e6);
    expect(r.rate, r.some).toBeLessThan(16);
  }, 60_000);

  it('this project, and its history', () => {
    const own = files('.', /\.(ts|tsx|md|css|yml|mjs)$/).filter((p) => !/node_modules|secret|test-results|upstream|^test/i.test(p));
    const r = perMillion(own.map((f) => readFileSync(f, 'utf8')));
    expect(r.rate, r.some).toBeLessThan(5);
    // A shallow clone (CI) has little history; what there is must be quiet.
    const log = perMillion([execFileSync('git', ['log', '--stat', '-n', '200'], { encoding: 'utf8', maxBuffer: 1e8 })]);
    expect(log.some).toBe('');
  }, 60_000);

  it('is quick on a megabyte, also on text made to be slow', () => {
    const big = files('src', /\.ts$/).map((f) => readFileSync(f, 'utf8')).join('\n').slice(0, 1e6);
    const time = (t: string) => {
      const from = performance.now();
      checkText(t, { known: hashValues('s', Array.from({ length: 60 }, () => gen(ALL, 8 + Math.floor(rnd() * 40)))) });
      return performance.now() - from;
    };
    time(big.slice(0, 1e5));
    const limit = process.env.CI ? 6000 : 3000;
    expect(time(big)).toBeLessThan(limit);
    const every = (table.formats as unknown as [string, string[]][]).flatMap((f) => f[1]).join(' ');
    for (const nasty of ['a'.repeat(3e5), 'key '.repeat(7e4), 'a_b-'.repeat(7e4), 'password is '.repeat(2e4), '='.repeat(3e5), `${every} ${'a1B2'.repeat(6e4)}`, `${every} `.repeat(20), 'https://a.b/'.repeat(2e4), 'eyJhbGciOi.'.repeat(2e4), 'x:'.repeat(1e5)]) expect(time(nasty), nasty.slice(0, 30)).toBeLessThan(limit);
  }, 120_000);

  it('letters of words surprise less than letters of keys', () => {
    for (const w of ['authentication', 'getUserToken', 'maxRetries', 'subagents', 'webviewPanel']) expect(surprise(w), w).toBeLessThan(4);
    for (let i = 0; i < 50; i++) expect(surprise(gen(ALL, 32))).toBeGreaterThan(4.2);
  });

  it('a file name with "key" in it does not make the next words of a JSON text a secret', () => {
    for (const word of ['key', 'token', 'secret', 'password']) {
      const json = (content: string) => JSON.stringify({ file_path: `/home/me/.claude/plans/a-${word}-b.md`, content });
      expect(checkText(json('# Plan: cents\n\n1. Add toCents()\n')), word).toEqual([]);
      const value = ['Zebra', '2291', 'x'].join('');
      expect(checkText(json(`# Login\npassword: ${value}\nport: 1\n`)).map((m) => m.value), word).toEqual([value]);
    }
  });
});
