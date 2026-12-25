/**
 * The second look at what the user sends (`CheckOptions.deep`): the places where commands and files
 * keep a password that has no shape of its own (`mysql -p…`, `.pgpass`, a table with a password
 * column), the same text with what hides a secret undone (a line break, invisible letters, two
 * strings joined), and values written in base64, hex or as escapes.
 *
 * Only for messages, attached files and pictures, where a person can say "not a secret". What an
 * agent reads is checked without it (`secretOutput.ts`): a wrong mask would damage its work.
 */
import { surprise } from './secretCheck';
import { isPlaceholder } from './secretScan';

/** A text with something undone; `map[i]` is the place of its letter `i` in the original. */
export interface View {
  text: string;
  map: number[];
  /** Only finds that run over an undone place count. */
  joined: boolean;
}

/** Longer texts (a log, a whole file) are only checked the first way. */
export const MAX_DEEP = 300_000;

const INVISIBLE = /[\u200b-\u200f\u2060\ufeff\u00ad]/;

/** Without invisible letters, and with full-width letters as plain ones. */
function plain(t: string): View | undefined {
  // eslint-disable-next-line no-control-regex
  if (!/[^\x00-\xff]|\u00ad/.test(t)) return undefined;
  let text = '';
  const map: number[] = [];
  let changed = false;
  for (let i = 0; i < t.length; i++) {
    const c = t.charCodeAt(i);
    if (INVISIBLE.test(t[i])) {
      changed = true;
      continue;
    }
    if (c >= 0xff01 && c <= 0xff5e) {
      text += String.fromCharCode(c - 0xfee0);
      changed = true;
    } else text += t[i];
    map.push(i);
  }
  map.push(t.length);
  return changed ? { text, map, joined: false } : undefined;
}

/** Without the breaks that `re` finds between two pieces that look like one value. */
function cut(t: string, re: RegExp, ok: (before: string, after: string) => boolean): View | undefined {
  let text = '';
  const map: number[] = [];
  let at = 0;
  let changed = false;
  const upTo = (end: number) => {
    for (let i = at; i < end; i++) {
      text += t[i];
      map.push(i);
    }
  };
  for (const x of t.matchAll(re)) {
    const before = /[A-Za-z0-9_\-+/=]*$/.exec(t.slice(Math.max(0, x.index - 300), x.index))![0];
    const after = /^[A-Za-z0-9_\-+/=]*/.exec(t.slice(x.index + x[0].length, x.index + x[0].length + 300))![0];
    if (!ok(before, after)) continue;
    upTo(x.index);
    at = x.index + x[0].length;
    changed = true;
  }
  if (!changed) return undefined;
  upTo(t.length);
  map.push(t.length);
  return { text, map, joined: true };
}

const random = (s: string) => s.length >= 8 && /\d/.test(s) && /[A-Za-z]/.test(s) && surprise(s) >= 4.2;

export function views(t: string): View[] {
  return [
    plain(t),
    // A key that a terminal or a mail program broke over two lines.
    cut(t, /\r?\n[ \t]{0,20}|[ \t]{0,4}\\\r?\n[ \t]{0,20}/g, (a, b) => a.length >= 12 && b.length >= 6 && random(a) && random(b)),
    // "abc" + "def"
    cut(t, /["'`]\s{0,10}(?:\+|\.\.?|&)?\s{0,40}["'`]/g, (a, b) => a.length >= 4 && b.length >= 4 && (random(a) || random(b))),
  ].filter((v): v is View => !!v);
}

const printable = (s: string) => s.length >= 6 && /^[\t\n\r\x20-\x7e]+$/.test(s);
const fromBase64 = (s: string): string => {
  try {
    return atob(s.replace(/-/g, '+').replace(/_/g, '/').replace(/=+$/, ''));
  } catch {
    return '';
  }
};
const fromHex = (s: string) => s.replace(/../g, (h) => String.fromCharCode(parseInt(h, 16)));

export interface Decoded {
  start: number;
  end: number;
  /** What it says. */
  text: string;
}

/** Pieces that say something else: base64, hex, `\u0061`, `%2B`. */
export function* decoded(t: string): Generator<Decoded> {
  for (const x of t.matchAll(/(?<![A-Za-z0-9+/_-])[A-Za-z0-9+/_-]{16,4000}={0,2}/g)) {
    const s = x[0];
    const text = !/^[0-9a-f]+$/i.test(s) ? fromBase64(s) : s.length % 2 === 0 ? fromHex(s) : '';
    if (printable(text)) yield { start: x.index, end: x.index + s.length, text };
  }
  for (const x of t.matchAll(/(?:\\u00[0-9a-f]{2}|\\x[0-9a-f]{2}){8,}/gi)) yield { start: x.index, end: x.index + x[0].length, text: x[0].replace(/\\(?:u00|x)([0-9a-f]{2})/gi, (_, h: string) => String.fromCharCode(parseInt(h, 16))) };
}

export interface Read {
  start: number;
  value: string;
  /** As in `SecretMatch.kind`. */
  kind: string;
}

const LABELS = 'pass(?:word|wd|phrase|code|wort)?|passwort|kennwort|contrase[nñ]a|mot de passe|senha|parola|has[lł]o|wachtwoord|l[oö]senord|пароль|密码|密碼|パスワード|비밀번호|पासवर्ड|كلمة (?:السر|المرور)|pwd|secret|token|api[ _-]?key|auth[_ -]?token|access[ _-]?key|client[ _-]?secret|credentials?|pin';
const COLUMN = new RegExp(`(?:${LABELS})$`, 'iu');
const REFERENCE = /^(?:\$|<|\{|%|\*+$|process\.|os\.|env\b|null|none|true|false|string|undefined|required|optional|changeme)/i;
const strong = (v: string) => v.length >= 4 && !isPlaceholder(v) && !REFERENCE.test(v) && (/\d/.test(v) || /[^A-Za-z0-9\s._-]/.test(v)) && /[A-Za-z]/.test(v) && !/[(){}<>[\]]|=>/.test(v);
const kindOf = (label: string) => (/api|access|key/i.test(label) ? 'API key' : /token/i.test(label) ? 'token' : /secret/i.test(label) ? 'secret' : 'password');

type Reader = { re: RegExp; kind?: string; ok?: (v: string, before: string) => boolean };
const READERS: Reader[] = [
  { re: /\b(?:curl|wget|http)\b[^\n]{0,400}?\s(?:-u|--user|--basic)[ =]["']?[^\s:"']{1,80}:([^\s"']{4,200})/dg },
  { re: /\b(?:mysql|mysqldump|mariadb|mysqladmin)\b[^\n]{0,400}?\s-p([^\s"']{4,100})/dg },
  { re: /\b(?:sshpass|docker login|podman login|helm registry login|az login|sqlcmd|redis-cli|smbclient|ldapsearch|mongo(?:sh)?)\b[^\n]{0,400}?\s(?:-p|-P|-a|-w|--password|--pass)[ =]?["']?([^\s"']{4,100})/dg },
  { re: /\s--?(password|passwd|pass|token|secret|api-?key|access-?token|auth-?token)[ =]["']?([^\s"'-][^\s"']{3,200})/dg, ok: (v) => !/^[a-z]+:\/\//.test(v) },
  // `PGPASSWORD=x`, `dbPassword: "x"`, `_authToken=x`
  { re: /(?<![A-Za-z0-9_.-])[A-Za-z0-9_.-]{0,60}?(PASS(?:WORD|WD|PHRASE)?|PWD|SECRET|TOKEN|API_?KEY|(?<=[a-z])(?:Password|Passwd|Passphrase|Secret|Token|ApiKey|AccessKey))["']?\s{0,4}[:=]\s{0,4}["']?([^\s"'`,;]{6,200})/dg, ok: (v) => /\d/.test(v) && surprise(v) >= 3.3 && !/^[A-Za-z_$][\w$]*(?:\.[\w$]+)+/.test(v) && !/^[a-z]+\d?$/.test(v) && !/^[\w.-]+@[\d.^~]+/.test(v) && !/[?$]|\)$/.test(v) },
  { re: new RegExp(`<[\\w.-]{0,40}?(${LABELS})>([^<\\n]{4,200})<\\/`, 'dgiu') },
  { re: new RegExp(`(${LABELS})["']?\\s{0,4}(?:[:=]|\\bis\\b)\\s{0,4}"([^"\\n]{6,100})"`, 'dgiu'), ok: (v) => /\s/.test(v) && !/[.:]\s|,/.test(v) },
  { re: new RegExp(`(${LABELS}):\\s{0,4}[>|][-+]?[ \\t]{0,4}\\n\\s{1,20}(\\S{4,200})`, 'dgiu') },
  // `.pgpass`: host:port:database:user:password
  { re: /^[\w.*-]{1,100}:(?:\d{1,5}|\*):[^:\n]{1,100}:[^:\n]{1,100}:([^\s:]{4,100})$/dgm },
  { re: new RegExp(`(?<![\\p{L}\\d])(${LABELS})\\s{0,4}(?:[:=：]|(?<![\\p{L}])(?:is|es|ist|est|é|è|to)(?![\\p{L}])|\\sहै\\s)\\s{0,4}["'\`]?([^\\s"'\`,;)]{6,200})`, 'dgiu'), ok: (_, before) => /[^\x20-\x7f\s]|passwort|kennwort|senha|parola|wachtwoord|mot de/i.test(before) },
  // `define('DB_PASSWORD', 'x')`, `<add key="SmtpPassword" value="x">`, `"db_password" { default = "x"`
  { re: new RegExp(`["'][\\w.-]{0,40}?(${LABELS})["'](?:\\s{0,4},\\s{0,4}|\\s{1,4}value\\s{0,2}=\\s{0,2}|\\s{0,4}\\{[^}\\n]{0,80}\\n?[^}\\n]{0,80}\\bdefault\\s{0,4}=\\s{0,4})["']([^"'\\n]{6,200})["']`, 'dgiu') },
  { re: /\b(?:IDENTIFIED BY|PASSWORD)\s{1,4}'([^'\n]{4,200})'/dgi },
  { re: /\bConvertTo-SecureString\s{1,4}(?:-String\s{1,4})?["']([^"'\n]{4,200})["']/dgi },
  { re: /\bNetworkCredential\(\s{0,4}"[^"\n]{0,80}",\s{0,4}"([^"\n]{4,200})"/dg },
  { re: /\bnet use\b[^\n]{0,200}?\/user:\S{1,100}\s{1,4}([^\s/"']{4,100})/dgi },
  { re: /\bhtpasswd\s{1,4}-\w{0,6}b\w{0,6}\s{1,4}\S{1,200}\s{1,4}\S{1,100}\s{1,4}([^\s"']{4,100})/dg },
  { re: /\b(?:un)?zip\b[^\n]{0,200}?\s-P\s{0,4}["']?([^\s"']{4,100})/dg },
  { re: /\bWIFI:(?:[^;\n]{0,80};){1,3}?P:([^;\n]{4,100});/dg },
  // Named, with Markdown around it, a typing mistake, or a short name: "**Password:** x", "pasword is x", "pw x"
  { re: /(?<![A-Za-z])(?:pass?w?or?d|pasword|passwrod|psswd|pw|password)(?![A-Za-z0-9_])\*{0,2}\s{0,3}(?:(?::|=|is|are)\s{0,3})?\*{0,2}\s{0,3}[`"']?([^\s"'`,;)]{6,100})/dgi, ok: (v) => /\d/.test(v) && /[^A-Za-z0-9]|[a-z][A-Z]|[A-Z].*\d/.test(v) && !/^[\w.-]+\.\w{1,5}$|^\w+[-_.]\w+$/.test(v) && !/^https?:/.test(v) },
  // "Harbor@6227 is the password", "still uses Harbor@6227 as the root password"
  { re: /(?<!\S)["'`]?([^\s"'`,;()]{8,64})["'`]?\s(?:is|as|was)\s(?:the|our|my)\s(?:[\w-]{1,20}\s){0,2}(?:password|passcode|passphrase|secret|token)\b/dgi, ok: (v) => /\d/.test(v) && /[A-Z]|[^\w.-]/.test(v) && !/^[\w.-]+\.\w{1,5}$|[/\\]/.test(v) },
  // "sign in as admin / Zebra#2291"
  { re: /\b(?:log ?in|sign ?in|user(?:name)?|creds?|credentials?|account)\b\s{0,4}(?:is|as|with|:)?\s{0,4}[\w.@-]{3,40}\s{0,4}[/|:]\s{0,4}([^\s/|`'"]{8,64})(?=\s|$)/dgi, ok: (v) => /\d/.test(v) && /[a-z]/.test(v) && /[A-Z]|[^A-Za-z0-9.]/.test(v) && !/[,:;]$/.test(v) && !/^\w+:\/\//.test(v) && !/\.\w{1,4}$/.test(v) },
];

/** Values that a command or a file keeps where a password goes. */
export function* reads(t: string): Generator<Read> {
  for (const r of READERS)
    for (const x of t.matchAll(r.re)) {
      const label = x.length > 2 ? x[1] : undefined;
      const value = x[x.length - 1];
      const at = (x as RegExpMatchArray & { indices: [number, number][] }).indices[x.length - 1][0];
      if (value && strong(value) && (!r.ok || r.ok(value, x[0].slice(0, at - x.index)))) yield { start: at, value, kind: r.kind ?? (label ? kindOf(label) : 'password') };
    }
  // A recovery phrase: twelve words and more after its name.
  for (const x of t.matchAll(/\b(?:seed|mnemonic|recovery|wallet)\b[^\n:=]{0,30}[:=]\s{0,4}((?:[a-z]{3,8}[ \t\n]{1,3}){11,23}[a-z]{3,8})\b/dgi)) yield { start: (x as RegExpMatchArray & { indices: [number, number][] }).indices[1][0], value: x[1], kind: 'recovery phrase' };
  yield* columns(t);
  if (/kind:\s*Secret\b/.test(t))
    for (const x of t.matchAll(/^[ \t]{1,40}[\w.-]{1,100}:[ \t]{0,10}([A-Za-z0-9+/]{8,4000}={0,2})[ \t]*$/dgm)) if (printable(fromBase64(x[1]))) yield { start: (x as RegExpMatchArray & { indices: [number, number][] }).indices[1][0], value: x[1], kind: 'secret' };
}

/** Tables (Markdown, CSV) with a column called password. */
function* columns(t: string): Generator<Read> {
  const lines = t.split('\n');
  const starts: number[] = [];
  for (let i = 0, at = 0; i < lines.length; at += lines[i++].length + 1) starts.push(at);
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].length > 600) continue;
    for (const sep of ['|', ',', '\t', ';']) {
      if (!lines[i].includes(sep)) continue;
      const head = lines[i].split(sep);
      if (head.some((c) => c.trim().length > 40 || !/^\s*[\p{L}\p{N}_ .\-"']*\s*$/u.test(c))) continue;
      const cols = head.flatMap((c, k) => (COLUMN.test(c.trim().replace(/^["']|["']$/g, '')) ? [k] : []));
      if (!cols.length) continue;
      if (sep === '|' ? !/^[\s|:-]+$/.test(lines[i + 1] ?? '') : head.some((c) => !c.trim()) || (i > 0 && lines[i - 1].includes(sep))) continue;
      for (let j = i + 1; j < lines.length && j < i + 200; j++) {
        const cells = lines[j].split(sep);
        if (cells.length !== head.length) break;
        let at = starts[j];
        cells.forEach((c, k) => {
          const v = c.trim().replace(/^["'`]|["'`]$/g, '');
          if (cols.includes(k) && strong(v) && /\d/.test(v) && !/\s/.test(v)) found.push({ start: at + c.indexOf(v), value: v, kind: kindOf(head[k]) });
          at += c.length + 1;
        });
        yield* found.splice(0);
      }
    }
  }
}
const found: Read[] = [];
