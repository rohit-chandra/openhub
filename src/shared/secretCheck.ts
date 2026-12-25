/**
 * The check of everything that goes to a model: `scanSecrets` (the formats and labels OpenHub
 * knows by itself), and on top of it what finds a key of any format:
 *
 * 1. values this computer already holds as secrets (`.env` files, the environment), by hash;
 * 2. the formats of Betterleaks (`secretFormats.json`, refreshed every week);
 * 3. what the text itself calls a key or password, whatever its shape or length;
 * 4. what looks made by a computer: letters that rarely follow each other (`letterPairs.json`);
 * 5. a message that is nothing but a code.
 *
 * 3 to 5 may be wrong, so their finds are `uncertain`: the card then offers "Not a secret". Pure,
 * like `secretScan.ts`: the webview runs it before a message leaves the message box, and the
 * gate (`src/ui/secrets.ts`) runs it again right before a text leaves for a model.
 */
import { MAX_DEEP, decoded, reads, views } from './secretReaders';
import pairs from './letterPairs.json';
import table from './secretFormats.json';
import { entropy, isIgnored, isPlaceholder, labelKind, maskText, nearestHost, replaceMatches, scanSecrets, suggestName } from './secretScan';
import type { ScanOptions, SecretMatch } from './secretScan';
import { sha256 } from './sha256';

/** Values known only by their salted hashes. `len`: the lengths there are, so that few texts need hashing. */
export interface HashedValues {
  salt: string;
  hashes: readonly string[];
  len?: readonly number[];
  /** Twenty bits per value, made from its length, first and last letter only: nearly every text is ruled out without hashing. */
  tags?: readonly number[];
}

export interface CheckOptions extends ScanOptions {
  /** Secrets in `.env` files and the environment. */
  known?: HashedValues;
  /** Values the user said are not secrets, on the card. */
  allowed?: HashedValues;
  /** Look also in the ways of `secretReaders.ts`: for what the user sends, who can say that it is no secret. */
  deep?: boolean;
}

export const hashValue = (salt: string, value: string): string => sha256(`${salt}\n${value}`).slice(0, 24);
const saltBits = (salt: string) => parseInt(sha256(salt).slice(0, 7), 16);
const tagOf = (bitsOfSalt: number, len: number, first: number, last: number) => Math.imul(bitsOfSalt ^ Math.imul(len, 0x9e3779b1) ^ Math.imul(first, 0x85ebca6b) ^ Math.imul(last, 0xc2b2ae35), 0x27d4eb2f) >>> 12;
export const hashValues = (salt: string, values: readonly string[]): HashedValues => ({
  salt,
  hashes: values.map((v) => hashValue(salt, v)),
  len: [...new Set(values.map((v) => v.length))].sort((a, b) => a - b),
  tags: [...new Set(values.map((v) => tagOf(saltBits(salt), v.length, v.charCodeAt(0), v.charCodeAt(v.length - 1))))].sort((a, b) => a - b),
});

const setOf = new WeakMap<readonly string[], Set<string>>();
/** Whether `value` is one of those hashed. */
export const isHashed = (h: HashedValues | undefined, value: string): boolean => holds(h, value);

function holds(h: HashedValues | undefined, value: string): boolean {
  if (!h?.hashes.length || (h.len && !h.len.includes(value.length))) return false;
  let set = setOf.get(h.hashes);
  if (!set) setOf.set(h.hashes, (set = new Set(h.hashes)));
  return set.has(hashValue(h.salt, value));
}

/* ---------------------------------------------------------- how random it looks */

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const N = 28;
let bits: Float32Array | undefined;
/** a–z (either case), a digit, anything else. */
const letter = (c: number): number => (c >= 97 && c <= 122 ? c - 97 : c >= 65 && c <= 90 ? c - 65 : c >= 48 && c <= 57 ? 26 : 27);

/** A product with its version: `Galaxy-S24-Ultra`, `iPhone-15-Pro-Max`, `Claude-Opus-5.6`. */
const PRODUCT = /^(?=.*[A-Z][a-z]{2})(?:i?[A-Z][a-z]+|[A-Z]{2,4})(?:[-_](?:[A-Z][a-z]+|[A-Z]{1,3}|[A-Za-z]{0,2}\d{1,4}(?:\.\d{1,2}){0,2}[a-z]?)){1,5}$/;

/** A local model and its size: `llama3.3:70b`, below a heading that says "tokens". */
const MODEL_TAG = /^[a-z][a-z0-9._/-]*:(?:e?\d{1,3}(?:\.\d)?[bm]|latest)$/i;

/** Bits of surprise per letter, given the two before it: about 2.5 for words and names in code, 5 and more for random text. */
export function surprise(s: string): number {
  if (s.length < 4) return 0;
  bits ??= Float32Array.from(pairs.table, (c) => (DIGITS.indexOf(c) / 63) * 9);
  let sum = 0;
  let a = letter(s.charCodeAt(0));
  let b = letter(s.charCodeAt(1));
  for (let i = 2; i < s.length; i++) {
    const c = letter(s.charCodeAt(i));
    sum += bits[(a * N + b) * N + c];
    a = b;
    b = c;
  }
  return sum / (s.length - 2);
}

/* ------------------------------------------------------------ the five checks */

/** An address, a path or a package name. */
const PATHLIKE = /^(?:[a-z][a-z0-9+.-]*:\/\/|\.{0,2}\/|~\/|[A-Za-z]:[\\/]|@[\w-]+\/)/i;
/** What stands before a piece of a Windows path (`C:\\Users\\me\\`, also with the backslashes doubled, as in JSON). */
const IN_WINDOWS_PATH = /(?:[A-Za-z]:|\\\\[\w.-]+|%\w+%|\$env:\w+|\.{1,2}|~)\\{1,2}(?:[^\\\s"'`]+\\{1,2})*[^\\\s"'`]*$/;
/** Code, not a value: a call, a type, a variable. */
const CODE = /[(){}<>]|=>|\$\{|^\$|process\.|\.env|\[["']/;
/** A path, not a key in base64 that happens to begin with a slash. */
const isPath = (v: string) => PATHLIKE.test(v) && !(/^\/[A-Za-z0-9+/]{38,}={0,2}$/.test(v) && surprise(v) >= 4.6 && !/\/[a-z]{3,}(?:\/|$)/.test(v));
/** `this.getToken(`, `config.tokens[`, `auth?.status`: code after a label, not a value. */
const EXPRESSION = /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)*(?:[([<]|$)/;
/** Words near a value that say it is a secret. */
const NEAR_WORDS = /(?<![A-Za-z])(?:api|key|keys|token|tokens|secret|secrets|password|passwd|pwd|pass|passcode|pat|credential|credentials|creds|auth|authorization|login|bearer|pin)(?![a-z])/i;
/** Words right before a value that say what it is, and that it is no secret. */
const HARMLESS = /\b(?:commit|sha\d*|hash|checksum|digest|integrity|etag|revision|rev|build|request|trace|span|run|session|thread|message|uuid|guid|md5|version|image|branch)\b[\s:=#-]*(?:id)?[\s:=#("'`-]*$/i;
/** "my api key … is X", "password: X", "DB_PWD=X", "login with admin and pass X". */
const NAMED = /(?<![A-Za-z])((?:api[ _-]?keys?|keys?|tokens?|secrets?|pass(?:word|wd|phrase|code)?|pwd|pat|credentials?|creds|pin))(?![A-Za-z])(?:[^\n]{0,40}?(?:\s(?:is|are|as|=|:)\s+|["']?\s?[:=]\s*)|\s+(?=\S*\d))["'`]?([^\s"'`,;)}\]]{4,1000})/gi;
/** In an address, a value ends at the next `&`. */
const IN_ADDRESS = /[?&][\w.-]*=$/;
const TOKEN = /[A-Za-z0-9_\-+/=.~:!@#$%^&*]{12,2000}/g;
const UUID = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const looksHex = (v: string) => /^[0-9a-f]+$/i.test(v) && /\d/.test(v) && /[a-f]/i.test(v);

/** Whether a value that the text calls a key or password is one, and not a word of the sentence. */
function isNamedSecret(value: string, label: string): boolean {
  const v = value;
  if (v.length < 4 || isPlaceholder(v) || isPath(v) || CODE.test(v)) return false;
  if (/^(?:https?|localhost|\d+(?:\.\d+)+|v\d[\w.-]*|\d{4}-\d\d(?:-\d\d)?)/i.test(v)) return false;
  // A PIN or a passcode is only digits; a "key" that is only digits is a number.
  if (/^\d+$/.test(v)) return v.length <= 12 && /pin|pass|code|pwd/i.test(label);
  // A package and its version, a name a compiler made.
  if (/@\d+\.\d|^[\w.]*[A-Za-z]\$\d$/.test(v)) return false;
  const x = surprise(v);
  const digit = /\d/.test(v);
  const alpha = /[A-Za-z]/.test(v);
  const sign = /[^A-Za-z0-9._/-]/.test(v);
  const mixed = /[a-z]/.test(v) && /[A-Z]/.test(v.slice(1));
  // Under a name in code (`tokens: usage.input2`), a value is a word or an expression unless it is odd.
  const passwordLike = /pass|pwd|pin|cred/i.test(label);
  if (sign) return (digit && alpha) || (mixed && passwordLike);
  if (digit && alpha) return passwordLike ? v.length >= 6 && !/^[a-z]+[._-][a-z._-]*\d?$/i.test(v) : x >= 3.7 && v.length >= 8 && !/^[a-z]+\d$/i.test(v);
  return mixed && x >= 4.5 && v.length >= 12 && !/[._-]/.test(v);
}

/** What is said of a value before it on its own line. */
const lineBefore = (text: string, at: number) => text.slice(Math.max(0, at - 80, text.lastIndexOf('\n', at - 1) + 1), at);

type Found = { start: number; end: number; value: string; kind: string; short: string; saveable: boolean; why?: string; uncertain?: boolean };

/** One expression per format, made when a text has the format's own word in it. */
const made = new Map<string, RegExp>();
function regex(source: string, flags: string): RegExp {
  let re = made.get(source);
  if (!re) made.set(source, (re = new RegExp(source, `g${flags}`)));
  re.lastIndex = 0;
  return re;
}

/** The whole of a value of which a format matched a part: `from` to `to`, and what runs on after it (and before it, when the format has no beginning of its own). */
function whole(text: string, from: number, to: number, back: boolean): { start: number; end: number; value: string } {
  const more = /[A-Za-z0-9+/_-]/;
  let end = to;
  while (end < text.length && end - to < 2000 && more.test(text[end])) end++;
  while (text[end] === '=' && end - to < 2003) end++;
  let start = from;
  while (back && start > 0 && from - start < 2000 && more.test(text[start - 1])) start--;
  return { start, end, value: text.slice(start, end) };
}

type Format = [kind: string, words: string[], source: string, flags: string, entropy: number];
type Near = [shape: string, flags: string, entropy: number, kinds: [kind: string, names: string][]];
const formats = table.formats as unknown as Format[];
/** The shapes that go by a company's name, listed per name. */
let byName: { kind: string; name: RegExp; shape: RegExp; entropy: number }[] | undefined;

function* knownFormats(text: string, lower: string): Generator<Found> {
  for (const [kind, words, source, flags, least] of formats) {
    if (!words.some((w) => lower.includes(w))) continue;
    for (const m of text.matchAll(regex(source, flags))) {
      const value = m.slice(1).find(Boolean) ?? m[0];
      if (value.length < 8 || entropy(value) < least || isPlaceholder(value)) continue;
      const start = m.index + m[0].lastIndexOf(value);
      yield { ...whole(text, start, start + value.length, false), kind, short: shortOf(kind), saveable: true };
    }
  }
  byName ??= (table.near as unknown as Near[]).flatMap(([shape, , least, kinds]) => kinds.map(([kind, names]) => ({ kind, name: new RegExp(`(?<![A-Za-z])(?:${names})`, 'gi'), shape: new RegExp(`(?<![A-Za-z0-9_-])(?:${shape})(?![A-Za-z0-9_-])`, 'gi'), entropy: least })));
  for (const n of byName) {
    n.name.lastIndex = 0;
    for (const m of text.matchAll(n.name)) {
      const from = m.index + m[0].length;
      const stop = text.indexOf('\n', from);
      const part = text.slice(from, Math.min(from + 1100, stop < 0 ? text.length : stop));
      for (const s of part.matchAll(n.shape)) {
        const value = s[0];
        if (s.index > 60 || value.length < 16 || !/\d/.test(value) || entropy(value) < n.entropy || surprise(value) < 3.8 || isPlaceholder(value)) continue;
        if (HARMLESS.test(part.slice(0, s.index)) || PATHLIKE.test(/\S*$/.exec(part.slice(0, s.index))?.[0] ?? '')) continue;
        yield { ...whole(text, from + s.index, from + s.index + value.length, true), kind: n.kind, short: shortOf(n.kind), saveable: true, uncertain: true };
      }
    }
  }
}

const shortOf = (kind: string) => (/password/i.test(kind) ? 'password' : /key/i.test(kind) ? 'key' : /token/i.test(kind) ? 'token' : 'secret');

function* namedValues(text: string): Generator<Found> {
  for (const m of text.matchAll(NAMED)) {
    const at = m.index + m[0].length - m[2].length;
    // In JSON, `\n` is the end of a line, and so of the value.
    if (/"/.test(m[0].slice(0, -m[2].length))) {
      const line = m[2].search(/(?<!\\)\\[nrt]/);
      if (line >= 0) {
        m[0] = m[0].slice(0, m[0].length - m[2].length + line);
        m[2] = m[2].slice(0, line);
      }
    }
    const value = (IN_ADDRESS.test(text.slice(Math.max(0, at - 40), at)) ? m[2].split(/[&#]/)[0] : m[2]).replace(/^pass|pwd/i.test(m[1]) && /\d!$/.test(m[2]) ? /[.?]+$/ : /[.!?]+$/, '');
    if (!isNamedSecret(value, m[1])) continue;
    // "pass arg1 to the function": there it is a verb.
    if (/^pass$/i.test(m[1].trim()) && /^pass\s+\S+$/i.test(m[0].slice(m[0].length - m[2].length - 5).trim()) && !/\b(?:log ?in|sign ?in|user(?:name)?|admin|root)\b/i.test(lineBefore(text, m.index + m[0].length - m[2].length))) continue;
    const start = m.index + m[0].length - m[2].length;
    const k = labelKind(`${/(?:[A-Za-z0-9]{1,20}[ _-]){0,2}$/.exec(text.slice(Math.max(0, m.index - 42), m.index))?.[0] ?? ''}${m[1]}`);
    yield { start, end: start + value.length, value, kind: k.kind, short: k.short, saveable: !k.notSaveable, why: k.notSaveable, uncertain: true };
  }
}

function* randomValues(text: string): Generator<Found> {
  const all = text.trim();
  const found = (start: number, value: string): Found => ({ start, end: start + value.length, value, kind: 'key or password', short: 'key', saveable: true, uncertain: true });
  for (const m of text.matchAll(TOKEN)) {
    let value = m[0];
    let start = m.index;
    const lead = isPath(value) || !PATHLIKE.test(value) ? (/^[-+/=.:!@#$%^&*~]+/.exec(value)?.[0].length ?? 0) : 0;
    value = value.slice(lead);
    start += lead;
    if (isPath(m[0])) {
      // In an address, only what it calls a key itself.
      const q = /[?&](?:key|token|sig|signature|secret|access_token|api_?key|auth|password)=([^&#\s]{8,})/i.exec(value);
      if (!q) continue;
      start += q.index + q[0].length - q[1].length;
      value = q[1];
    }
    value = value.replace(/[-+/.:!@#$%^&*~]+$/, '');
    // `name=value`: the value.
    const eq = value.search(/=(?=[^=])/);
    if (eq > 0) {
      start += eq + 1;
      value = value.slice(eq + 1);
    }
    if (value.length < 12 || isPlaceholder(value)) continue;
    const before = lineBefore(text, start);
    if (text[m.index - 1] === '\\' && IN_WINDOWS_PATH.test(text.slice(Math.max(0, m.index - 400), m.index))) continue;
    const near = NEAR_WORDS.test(before) || /\s(?:-H|--header|-u|--user)\s+\S*[^"']*$/.test(before);
    const alone = all.length < value.length + 4;
    if (!near && PRODUCT.test(value)) continue;
    if (UUID.test(value) || (looksHex(value) && value.length >= 16)) {
      if (HARMLESS.test(before) || /sha\d+[-:]$/i.test(before)) continue;
      // A list of checksums: `<hash>  file`.
      const listed = /^\s+\S/.test(text.slice(start + value.length, start + value.length + 3)) && !before.trim();
      if (near || alone || (looksHex(value) && [32, 48, 64, 96, 128].includes(value.length) && !listed)) yield found(start, value);
      continue;
    }
    if (/sha\d{3}-$/.test(before) || /^sha\d{3}-/.test(value) || /base64,$/.test(before)) continue;
    if (!near && /%[0-9A-F]{2}[^%]*%[0-9A-F]{2}/i.test(m[0])) continue; // part of an address
    if (/^[\d.,:TZ+-]+$/.test(value) || /^v?\d+\.\d+/.test(value)) continue;
    // File names, dotted names and dates: the oddest piece decides.
    const pieces = value.split(/[/.:@#=&]+/).filter((p) => p.length >= (near || alone ? 10 : 12));
    if (!pieces.length) continue;
    const p = pieces.map((s) => ({ s, x: surprise(s) })).sort((a, b) => b.x - a.x)[0];
    const digits = /\d/.test(p.s);
    const flips = (p.s.match(/[a-z][A-Z]|[A-Z][a-z]|[A-Za-z]\d|\d[A-Za-z]/g)?.length ?? 0) / p.s.length;
    const words = p.s.split(/[_-]+|(?<=[a-z])(?=[A-Z])/).filter((w) => /^[A-Za-z]{4,}$/.test(w) && surprise(w) < 3.6).join('').length / p.s.length;
    const short = p.s.length < 16 && !near && !alone;
    const need = near || alone ? 4.2 : p.s.length >= 24 ? 4.4 : short ? 5 : 4.7;
    if (words >= 0.45 || p.x < need) continue;
    // Twelve to fifteen letters in a sentence: only what mixes all three kinds.
    if (short && !(flips > 0.4 && /[a-z]/.test(p.s) && /[A-Z]/.test(p.s) && digits)) continue;
    // A key has digits among its letters; one without any is long, and its capitals fall anywhere.
    if (digits ? flips > 0.12 : p.x >= 5 && p.s.length >= 20 && flips > 0.25 && !/_/.test(p.s)) yield found(start, value);
  }
}

function* knownValues(text: string, known: HashedValues | undefined): Generator<Found> {
  if (!known?.hashes.length) return;
  const n = text.length;
  const starts: number[] = [];
  // Where a value may begin or end: not between two letters or digits.
  const edge = new Uint8Array(n + 1);
  let before = false;
  for (let i = 0; i <= n; i++) {
    const c = i < n ? text.charCodeAt(i) : 0;
    const word = (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
    if (!before || !word) {
      edge[i] = 1;
      if (i < n && c > 32) starts.push(i);
    }
    before = word;
  }
  const salt = saltBits(known.salt);
  const tags = new Set(known.tags);
  for (const len of known.len ?? []) {
    for (const start of starts) {
      const end = start + len;
      if (end > n || !edge[end] || !tags.has(tagOf(salt, len, text.charCodeAt(start), text.charCodeAt(end - 1)))) continue;
      const value = text.slice(start, end);
      if (value.includes('\n') || !holds(known, value)) continue;
      yield { start, end, value, kind: 'secret from your .env file or environment', short: 'key', saveable: true };
    }
  }
}

/** Every secret in a text that goes to a model, in order, without overlaps. */
export function checkText(text: string, options: CheckOptions = {}): SecretMatch[] {
  if (!text || text.trim().length < 4) return [];
  const out: SecretMatch[] = [];
  const allowed = (v: string) => MODEL_TAG.test(v) || holds(options.allowed, v) || isIgnored(v, options.ignore);
  const taken = (s: number, e: number) => out.some((f) => s < f.end && e > f.start);
  const add = (f: Found) => {
    if (taken(f.start, f.end) || allowed(f.value)) return;
    const site = nearestHost(text, f.start, f.end);
    out.push({ kind: f.kind, start: f.start, end: f.end, value: f.value, site, saveable: f.saveable, why: f.why, name: suggestName(site, f.short), ...(f.uncertain ? { uncertain: true } : {}) });
  };
  for (const f of knownValues(text, options.known)) add(f);
  for (const m of scanSecrets(text, options)) if (!taken(m.start, m.end) && !allowed(m.value) && !(m.labelled && EXPRESSION.test(m.value) && surprise(m.value) < 4.3)) out.push(m);
  for (const f of knownFormats(text, text.toLowerCase())) add(f);
  for (const f of namedValues(text)) add(f);
  for (const f of randomValues(text)) add(f);
  if (options.deep && text.length <= MAX_DEEP) {
    for (const r of reads(text)) add({ start: r.start, end: r.start + r.value.length, value: r.value, kind: r.kind, short: shortOf(r.kind), saveable: /password|token|key/i.test(r.kind) });
    const again = { ...options, deep: false };
    for (const v of views(text))
      for (const m of checkText(v.text, again)) {
        const start = v.map[m.start];
        const end = v.map[m.end - 1] + 1;
        // What is found in the text as it is has been found already.
        if (end - start === m.end - m.start) continue;
        // A half of it may have been found already: the whole takes its place.
        for (let i = out.length - 1; i >= 0; i--) if (out[i].start >= start && out[i].end <= end) out.splice(i, 1);
        add({ start, end, value: text.slice(start, end), kind: m.kind, short: shortOf(m.kind), saveable: false, ...(m.uncertain ? { uncertain: true } : {}) });
      }
    for (const d of decoded(text)) {
      const hit = checkText(d.text, again).find((m) => !m.uncertain || m.value.length >= 20)?.kind ?? [...reads(d.text)][0]?.kind;
      if (hit) add({ start: d.start, end: d.end, value: text.slice(d.start, d.end), kind: hit, short: shortOf(hit), saveable: false });
    }
  }
  return out.sort((a, b) => a.start - b.start);
}

/** `text` with every secret masked (`[SECRET: kind removed]`, or `replacement`). */
export function maskChecked(text: string, options: CheckOptions = {}, replacement?: (m: SecretMatch) => string): { text: string; matches: SecretMatch[] } {
  const matches = checkText(text, options);
  return { text: matches.length ? replaceMatches(text, matches, replacement ?? maskText) : text, matches };
}

/** Where in an outbound message a secret was found: the text, or an attachment by id. */
export interface OutboundMatch extends SecretMatch {
  where: 'text' | string;
  /** The attachment's chip name, when it is in one. */
  whereLabel?: string;
}

/** Everything that goes to the model with a message: its text and each attachment's text. */
export function scanOutbound(input: { text: string; attachments?: readonly { id: string; name: string; label?: string; text?: string }[] }, options: CheckOptions = {}): OutboundMatch[] {
  const out: OutboundMatch[] = checkText(input.text, options).map((m) => ({ ...m, where: 'text' }));
  for (const a of input.attachments ?? []) if (a.text) for (const m of checkText(a.text, options)) out.push({ ...m, where: a.id, whereLabel: a.label ?? a.name });
  return out;
}
