/**
 * The check of what an agent reads: files, command output, answers of MCP tools. Nobody is there to
 * answer a question, and a wrong mask damages the code an agent works on, so only sure finds count
 * (`checkOutput`). A find becomes a placeholder that is made from the value itself (`placeholderFor`):
 * the same value has the same name in a message, a file and a command's output, whichever process
 * masks it, and a file that is written again can get the value back (`restorePlaceholders`).
 *
 * Pure, like `secretCheck.ts`: the extension host, the output filter (`src/filter/`) and the webview use it.
 */
import { checkText, surprise } from './secretCheck';
import type { CheckOptions } from './secretCheck';
import { isPlaceholder, labelKind, replaceMatches } from './secretScan';
import type { SecretMatch } from './secretScan';
import { sha256 } from './sha256';

/** `[SECRET password-7f3a: kept by OpenHub]`. */
export const PLACEHOLDER = /\[SECRET ([a-z0-9]+(?:-[a-z0-9]+)*-[0-9a-f]{4}): kept by OpenHub\]/g;
/** A command that was not run because it holds a placeholder. The chat reads this from the step's result. */
export const STOPPED_COMMAND = 'OpenHub stopped this command: it holds a placeholder for a secret, not the secret itself';
/** The user chose Stop while the check could not run. */
export const STOPPED_UNCHECKED = 'OpenHub did not run this: its output cannot be checked for secrets, and the user chose to stop';

/** The short word of a placeholder's name. */
function word(m: Pick<SecretMatch, 'kind' | 'name'>): string {
  const k = m.kind.toLowerCase();
  if (/private key/.test(k)) return 'private-key';
  if (/connection string/.test(k)) return 'database-password';
  if (/password|passphrase|passcode|\bpin\b/.test(k)) return 'password';
  if (/token|\bpat\b/.test(k)) return 'token';
  if (/key/.test(k)) return 'key';
  return 'secret';
}

/** The placeholder of a value. `key`: random, made for this computer; without it the four digits say nothing about the value. */
export function placeholderFor(m: Pick<SecretMatch, 'kind' | 'name' | 'value'>, key: string): string {
  return `[SECRET ${word(m)}-${sha256(`${key}\n${m.value}`).slice(0, 4)}: kept by OpenHub]`;
}

/** The names of the placeholders in a text, each once, in order. */
export function placeholdersIn(text: string): string[] {
  return text.includes('kept by OpenHub]') ? [...new Set([...text.matchAll(PLACEHOLDER)].map((m) => m[1]))] : [];
}

/* ------------------------------------------------------------- config files */

const SECRET_NAME = /(?:pass(?:word|wd|phrase|code)|passwort|kennwort|pwd|secret|token|api[_-]?key|access[_-]?key|private[_-]?key|client[_-]?secret|auth[_-]?key|credentials?)$/i;
/** `password: x`, `DB_PASSWORD=x`, `"apiKey": "x",`, `<password>x</password>`, `password = "x"`; a line of `grep -n` has the file and the number before it. */
const CONFIG_LINE = /^(?:[\w./\\:-]{1,200}?[:-]\d{1,6}[:-])?[ \t]*(?:\d{1,6}[\t→|:][ \t]*)?(?:[-+][ \t]+)?(?:export[ \t]+|set[ \t]+)?(["']?)([A-Za-z_][\w.-]{0,80})\1[ \t]*[:=][ \t]*(?:"([^"\n]{1,300})"|'([^'\n]{1,300})'|([^\s"'#,;][^\n]{0,300}?))[ \t]*,?(?:[ \t]+#.*)?[ \t]*\r?$/gm;
const XML_LINE = /<([A-Za-z][\w.-]{0,60})>([^<\n]{4,300})<\/\1>/g;
/** Names whose value is about a secret, not one: `password_file`, `token_type`, `secretName`. */
const ABOUT = /(?:file|path|name|type|url|uri|field|length|size|policy|expir\w*|ttl|count|limit|max|min|header|prefix|id|ref|enabled|required|provider|hash|alg\w*|tokens)$/i;
const NOT_A_VALUE = /^(?:\$|<|\{|\[|%|\||>|&|!|@|\*+$|process\.|os\.|env\b|getenv|config\.|secrets?\.|vault:|ref:|null$|none$|nil$|true$|false$|yes$|no$|on$|off$|undefined$|string$|str$|number$|int$|bool(?:ean)?$|any$|object$|required$|optional$|text$|password$|secret$|token$|changeme|read$|write$|admin$|inherit$|bearer$|basic$|oauth2?$)/i;
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|cs|cpp|cc|c|h|hpp|php|swift|scala|vue|svelte|md|mdx|rst|adoc|html?|css|scss|less|sql|graphql|proto|lock|snap)$/i;
const CONFIG_FILE = /(?:^|[\\/])(?:\.env(?:\.[\w-]+)?|\.npmrc|\.netrc|\.pgpass|\.pypirc|\.my\.cnf|credentials|config)$|\.(?:ya?ml|json[c5]?|toml|ini|cfg|conf|config|properties|env|tfvars|xml|plist|cnf)$/i;

function configValue(v: string, sureFile: boolean): boolean {
  const value = v.trim();
  if (value.length < 4 || NOT_A_VALUE.test(value) || isPlaceholder(value)) return false;
  // A call, a type, an expression, a sentence: code or prose, not a value.
  if (/[(){}<>`]|=>|\$\{|&&|\|\|/.test(value) || /^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(value)) return false;
  if (/^[~^=v]*\d+(?:\.\d+)+(?:-[\w.]+)?$/.test(value)) return false; // a version
  if (/^(?:https?:|\.{0,2}\/|~\/|[A-Za-z]:\\)/.test(value) || (/\s/.test(value) && !/\d/.test(value))) return false;
  if (sureFile) return true;
  // Not known to be a config file: the value itself must look like one.
  return value.length >= 6 && /\d/.test(value) && /[A-Za-z]/.test(value) && !/^[a-z]+\d?$/i.test(value) && !/^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)+$/.test(value) && !/^[\d.]+[a-z]*$/i.test(value) && !/^\d{4}-\d\d/.test(value) && !/\s/.test(value) && (surprise(value) >= 2.6 || /[^A-Za-z0-9._-]/.test(value));
}

function* configSecrets(text: string, file: string | undefined): Generator<{ start: number; end: number; value: string; label: string }> {
  if (file && CODE_FILE.test(file)) return;
  const sure = !!file && CONFIG_FILE.test(file);
  for (const m of text.matchAll(CONFIG_LINE)) {
    if (!SECRET_NAME.test(m[2]) || ABOUT.test(m[2])) continue;
    const value = (m[3] ?? m[4] ?? m[5]).trim();
    if (!configValue(value, sure)) continue;
    const from = m[0].indexOf(m[2]) + m[2].length;
    const start = m.index + m[0].indexOf(value, from);
    yield { start, end: start + value.length, value, label: m[2] };
  }
  if (sure || !file)
    for (const m of text.matchAll(XML_LINE)) {
      if (!SECRET_NAME.test(m[1]) || !configValue(m[2], sure)) continue;
      const start = m.index + m[1].length + 2;
      yield { start, end: start + m[2].length, value: m[2], label: m[1] };
    }
}

/* -------------------------------------------------------- values seen before */

/** Ordinary words that are also passwords: they count only where a label says so. */
const COMMON = /^(?:admin|postgres|password\d*|root|changeme|secret|test\w*|guest|letmein|welcome\d*|localhost|default|mysql|docker|user\d*|dev|demo|hello|qwerty\w*|example\w*|[a-z]{1,11}|\d{1,7})$/i;
/** Whether a value may be looked for everywhere once it was seen as a secret in one place. */
export const worthRemembering = (value: string): boolean => value.length >= 8 && value.length <= 4000 && !COMMON.test(value) && !isPlaceholder(value);

const b64 = (s: string) => {
  const bytes = new TextEncoder().encode(s);
  let raw = '';
  for (const b of bytes) raw += String.fromCharCode(b);
  return btoa(raw);
};
const hex = (s: string) => [...new TextEncoder().encode(s)].map((b) => b.toString(16).padStart(2, '0')).join('');

/** How a value may look when a tool prints it another way. */
export function spellings(value: string): string[] {
  const out = [value];
  const url = encodeURIComponent(value);
  if (url !== value) out.push(url);
  const json = JSON.stringify(value).slice(1, -1);
  if (json !== value) out.push(json);
  if (value.length >= 8) out.push(b64(value).replace(/=+$/, ''), hex(value));
  return out;
}

/** An example in a manual (`ghp_xxxx…`, `user:password@`), or only the address of a site. */
const madeUp = (v: string) => /(.)\1{5,}/.test(v) || /^(?:https?:\/\/)?(?:[\w-]+\.)+[a-z]{2,}$/i.test(v) || /^(?:pass(?:word|wd)?|secret|pwd|pass123|p[a@]ss\w{0,4})$/i.test(v);

/* --------------------------------------------------------------- the check */

export interface OutputOptions extends CheckOptions {
  /** The key placeholders are made with. */
  key: string;
  /** Where the text is from, when a file was read: code is not searched for `name: value` lines. */
  file?: string;
  /** Values seen as secrets before, with what they are. */
  seen?: ReadonlyMap<string, Pick<SecretMatch, 'kind' | 'name'>>;
}

/** The secrets in what a tool gives back that are sure enough to be masked without asking. */
export function checkOutput(text: string, given: OutputOptions): SecretMatch[] {
  const options = { ...given, deep: false };
  if (!text || text.length < 6) return [];
  const out: SecretMatch[] = [];
  const add = (m: SecretMatch) => {
    if (!out.some((f) => m.start < f.end && m.end > f.start) && !/^\[SECRET /.test(m.value)) out.push(m);
  };
  for (const [value, m] of options.seen ?? []) {
    for (const s of spellings(value)) for (let at = text.indexOf(s); at >= 0; at = text.indexOf(s, at + s.length)) add({ ...m, start: at, end: at + s.length, value, saveable: false });
  }
  for (const m of checkText(text, options)) if (!m.uncertain && !m.labelled && !madeUp(m.value)) add(m);
  for (const c of configSecrets(text, options.file)) {
    const k = labelKind(c.label.replace(/([a-z])([A-Z])/g, '$1 $2'));
    if (options.allowed?.hashes.length && !checkText(`${c.label}: ${c.value}`, options).length && checkText(`${c.label}: ${c.value}`, { ...options, allowed: undefined }).length) continue;
    add({ kind: k.kind, name: k.short, start: c.start, end: c.end, value: c.value, saveable: false });
  }
  return out.sort((a, b) => a.start - b.start);
}

/** `text` with every sure secret replaced by its placeholder. */
export function maskOutput(text: string, options: OutputOptions): { text: string; matches: SecretMatch[] } {
  const matches = checkOutput(text, options);
  return { text: matches.length ? replaceMatches(text, matches, (m) => placeholderFor(m, options.key)) : text, matches };
}

/**
 * The placeholders in a text turned back into the values that `current` (the file as it is on disk)
 * holds. `missing`: placeholders whose value is not in that file; the text must then not be written.
 */
export function restorePlaceholders(text: string, current: string, options: OutputOptions): { text: string; restored: number; missing: string[] } {
  if (!placeholdersIn(text).length) return { text, restored: 0, missing: [] };
  const values = new Map<string, string>();
  for (const m of checkOutput(current, options)) values.set(placeholderFor(m, options.key), current.slice(m.start, m.end));
  const missing = new Set<string>();
  let restored = 0;
  const back = text.replace(PLACEHOLDER, (p, name: string) => {
    const v = values.get(p);
    if (v === undefined) return missing.add(name), p;
    restored++;
    return v;
  });
  return { text: back, restored, missing: [...missing] };
}
