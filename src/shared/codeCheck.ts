/**
 * Rules about code ("No any in TypeScript"): which words in a new line break a rule, and which new
 * lines of a reply do. A check is a short list of words and files the user can read and change; it
 * is no pattern of a model's, which could hang the chat. It prefers silence to a wrong warning:
 * comments, text in quotes, tests, generated files, moved lines and lines that were like that
 * before do not count. Pure; no `vscode`, no Node.
 */
import { TEST_FILE, readDiff } from './weakened';

export interface CodeRule {
  /** `code`: new lines are read. `review`: the automatic review is told the rule. `off`: neither; it was looked at, or the user said so. */
  by: 'code' | 'review' | 'off';
  words: string[];
  /** `*.ts`, `src/api/**`; empty: every file with code. */
  files: string[];
  /** Tried on the project's last commits: how many there were, and in how many it would have warned. */
  tried?: { of: number; hits: number };
  /** How often the user had it fixed. */
  right?: number;
  /** The user wants what breaks it set right without being asked, once per reply. */
  auto?: boolean;
  /** Whether to do that was asked. */
  asked?: boolean;
  /** In how many replies it was broken. */
  met?: number;
  /** Lines the user said are fine, as `lineId`. */
  fine?: string[];
  /** The user chose this: it is not chosen again. */
  own?: boolean;
}

export interface CodeHit {
  file: string;
  line: number;
  text: string;
}

export const MAX_WORDS = 6;
export const MAX_FILES = 6;
const WORD_CHARS = 60;
const FILE_CHARS = 80;
/** A check that would have warned in more of the last commits than this stays advice. */
export const TOO_MANY = 2;
export const TRY_COMMITS = 20;

/* ------------------------------------------------------- what a rule forbids */

const KINDS: [RegExp, string[]][] = [
  [/\btypescript\b|\.tsx?\b/i, ['*.ts', '*.tsx', '*.mts', '*.cts']],
  [/\bjavascript\b|\.jsx?\b/i, ['*.js', '*.jsx', '*.mjs', '*.cjs']],
  [/\bpython\b|\.py\b/i, ['*.py']],
  [/\b(?:css|scss|stylesheets?|styles)\b/i, ['*.css', '*.scss', '*.less']],
  [/\bsql\b/i, ['*.sql']],
];
const JS = ['*.ts', '*.tsx', '*.mts', '*.cts', '*.js', '*.jsx', '*.mjs', '*.cjs', '*.vue', '*.svelte'];
const CSS = ['*.css', '*.scss', '*.less'];
/** What is forbidden often and is written in more than one way, or is an everyday word too. */
const COMMON: { said: RegExp; words: string[]; files: string[] }[] = [
  { said: /^[`"']?any[`"']?(?=$|\s+(?:in|types?|casts?|as)\b|[.,;:!])/i, words: [': any', 'as any', '<any>', '<any,', ', any>'], files: ['*.ts', '*.tsx', '*.mts', '*.cts'] },
  { said: /^[`"']?console\.logs?\b/i, words: ['console.log('], files: JS },
  { said: /^[`"']?default exports?\b|^export default\b/i, words: ['export default'], files: JS },
  { said: /^[`"']?var[`"']?(?=$|\s+(?:in|for)\b|[.,;:!])/i, words: ['var '], files: JS },
  { said: /^[`"']?(?:px|pixels?)\b/i, words: ['px'], files: CSS },
  { said: /^[`"']?!important\b/i, words: ['!important'], files: CSS },
  { said: /^[`"']?eval\b/i, words: ['eval('], files: [] },
  { said: /^[`"']?debugger\b/i, words: ['debugger'], files: JS },
  { said: /^[`"']?enums?\b/i, words: ['enum '], files: ['*.ts', '*.tsx', '*.mts', '*.cts'] },
  { said: /^[`"']?(?:print statements?|print\(\))/i, words: ['print('], files: ['*.py'] },
];
const NOT = /\b(?:never|not|don['’]?t|do not|no|avoid|without|instead of|rather than)\s+(?:ever\s+)?(?:(?:use|using|write|add|import|importing|call|calling|have|put)\s+)?(?:any\s+(?=\w+\.|console))?/gi;

/** What the rule says after each "never", "not", "no", up to the end of that part of the sentence. */
export function forbidden(text: string): string[] {
  const out: string[] = [];
  for (const m of text.matchAll(NOT)) {
    const rest = text.slice(m.index + m[0].length);
    const end = /[,;]|[.!?](?:\s|$)|\s+(?:but|because|so|use|we)\s/i.exec(rest);
    const part = (end ? rest.slice(0, end.index) : rest).trim();
    if (part) out.push(part);
  }
  return out;
}

const filesFor = (text: string): string[] => KINDS.flatMap(([re, files]) => (re.test(text) ? files : []));

/** The check for what is forbidden often, or in backticks. Undefined: only a model can tell. */
export function plainCheck(text: string): CodeRule | undefined {
  const files = filesFor(text);
  for (const part of forbidden(text)) {
    const known = COMMON.find((c) => c.said.test(part));
    if (known) return { by: 'code', words: known.words, files: files.length ? files : known.files };
    const quoted = /^`([^`\n]{2,60})`/.exec(part)?.[1];
    if (quoted && okWord(quoted)) return { by: 'code', words: [quoted], files };
  }
  return undefined;
}

/** A word that says something: not only marks, and not a single letter. */
const okWord = (w: string): boolean => w.length <= WORD_CHARS && /[\p{L}\p{N}_]{2}|^![a-z]/iu.test(w) && !/[\n\r]/.test(w);
const okFile = (f: string): boolean => f.length <= FILE_CHARS && /^[\w@.*/{},-]+$/.test(f) && (f.match(/\*+/g)?.length ?? 0) <= 3;

/** What the user typed in the list, or a model named: `: any, as any`. A comma inside a word is written `\,`. */
export const splitWords = (t: string): string[] => cleanWords(t.split(/(?<!\\),/).map((w) => w.replace(/\\,/g, ',')));
export const joinWords = (words: readonly string[]): string => words.map((w) => w.trim().replace(/,/g, '\\,')).join(', ');
export function cleanWords(raw: readonly unknown[]): string[] {
  const list = raw.flatMap((w) => (typeof w === 'string' ? [w.replace(/\s+/g, ' ').replace(/^\s+/, '')] : [])).map((w) => (/^\w+ $/.test(w) ? w : w.trim())).filter(okWord);
  return [...new Set(list)].slice(0, MAX_WORDS);
}
export function cleanFiles(raw: readonly unknown[]): string[] {
  return [...new Set(raw.flatMap((f) => (typeof f === 'string' ? [f.trim().replace(/\\/g, '/').replace(/^\.?\//, '')] : [])).filter((f) => f && okFile(f)))].slice(0, MAX_FILES);
}

/** From storage, or from another computer. */
export function readCodeRule(raw: unknown): CodeRule | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Partial<CodeRule>;
  if (r.by !== 'code' && r.by !== 'review' && r.by !== 'off') return undefined;
  const words = cleanWords(Array.isArray(r.words) ? r.words : []);
  if (r.by === 'code' && !words.length) return undefined;
  const n = (v: unknown) => (typeof v === 'number' && v > 0 ? Math.floor(v) : 0);
  const fine = Array.isArray(r.fine) ? r.fine.filter((x): x is string => typeof x === 'string' && /^[a-z0-9]{1,16}$/.test(x)).slice(-40) : [];
  const t = r.tried;
  return {
    by: r.by,
    words,
    files: cleanFiles(Array.isArray(r.files) ? r.files : []),
    ...(t && n(t.of) ? { tried: { of: n(t.of), hits: n(t.hits) } } : {}),
    ...(n(r.right) ? { right: n(r.right) } : {}),
    ...(n(r.met) ? { met: n(r.met) } : {}),
    ...(fine.length ? { fine } : {}),
    ...(r.auto === true ? { auto: true } : {}),
    ...(r.asked === true ? { asked: true } : {}),
    ...(r.own === true ? { own: true } : {}),
  };
}

/* ----------------------------------------------------------- asking a model */

export const CHECK_SYSTEM = 'You say how a rule for a coding agent can be checked in the code it writes. Answer with the JSON you are asked for and nothing else.';

export function checkRequest(rules: readonly string[]): string {
  return [
    'A user keeps the rules below for coding agents. Say for each whether it can be checked in the lines of code an agent adds.',
    'Answer with only a JSON object {"rules": […]}. The list has one object for each rule, in the same order, with these fields:',
    [
      '"about": "code" when the rule is about how code is written, "other" when it is about anything else, such as answers, commands, tests to run or commit messages.',
      '"words": up to 4 pieces of code, exactly as they are typed in a line that BREAKS the rule: a name, a call, an operator. Only pieces the rule itself forbids by name, and never what it asks for instead. [] when no such piece of code shows that the rule is broken.',
      '"files": the files it is about, as endings such as "*.ts", or [] for all.',
    ].join('\n'),
    `<rules>\n${rules.map((r, i) => `${i + 1}. ${r}`).join('\n')}\n</rules>`,
  ].join('\n\n');
}

const idents = (t: string): string[] => t.toLowerCase().match(/[\p{L}_$][\p{L}\p{N}_$-]+/gu) ?? [];

/** A model's answer, held against the rules: a word counts only when the rule forbids it by name. */
export function parseChecks(answer: string, rules: readonly string[]): CodeRule[] {
  const m = /\{[\s\S]*\}/.exec(answer);
  let list: unknown;
  try {
    list = m ? (JSON.parse(m[0]) as { rules?: unknown }).rules : undefined;
  } catch {
    return [];
  }
  if (!Array.isArray(list) || list.length !== rules.length) return [];
  return list.map((raw, i) => {
    const o = (raw && typeof raw === 'object' ? raw : {}) as { about?: unknown; words?: unknown; files?: unknown };
    if (o.about !== 'code') return { by: 'off', words: [], files: [] };
    const named = new Set(forbidden(rules[i]).flatMap(idents));
    const words = cleanWords(Array.isArray(o.words) ? o.words : []).filter((w) => idents(w).some((x) => named.has(x) || named.has(`${x}s`)));
    const files = cleanFiles(Array.isArray(o.files) ? o.files : []);
    return words.length ? { by: 'code', words, files } : { by: 'review', words: [], files: [] };
  });
}

/* ------------------------------------------------------------ reading lines */

const CODE_FILE = /\.(?:[cm]?[jt]sx?|vue|svelte|astro|py|rb|php|java|kts?|scala|groovy|cs|fs|vb|go|rs|c|h|cc|cpp|cxx|hpp|m|mm|swift|dart|lua|r|jl|ex|exs|erl|hs|clj|sh|bash|zsh|ps1|sql|css|s[ac]ss|less|html?|graphql|proto|tf)$/i;
/** Type tests, which hold what must not compile. */
const TYPE_TEST = /[._-](?:test|spec)-d\.\w+$/;
/** The tool that reads such a file asks for a default export. */
const CONFIG = /\.config\.\w+$/i;
const GENERATED = /(?:^|\/)(?:node_modules|dist|build|out|vendor|target|coverage|__snapshots__|__generated__|generated|\.next)\/|\.min\.\w+$|\.(?:lock|snap|map)$|(?:^|\/)package-lock\.json$|\.(?:generated|g|pb)\.\w+$/i;

function glob(pattern: string): RegExp {
  const one = pattern.replace(/[.+^$()|[\]\\]/g, '\\$&').replace(/\{([^{}]*)\}/g, (_, x: string) => `(?:${x.split(',').join('|')})`).replace(/[{}]/g, '');
  const re = one.replace(/\*\*\/|\*+/g, (s) => (s === '**/' ? '(?:.*/)?' : s.length > 1 ? '.*' : '[^/]*'));
  return new RegExp(`${pattern.includes('/') ? '^' : '(?:^|/)'}${re}$`, 'i');
}

const HASH = /\.(?:py|rb|sh|bash|zsh|ps1|r|jl|ex|exs|tf|ya?ml|toml)$/i;
const DASHES = /\.(?:sql|lua|hs)$/i;
const TAGS = /\.(?:html?|vue|svelte|astro)$/i;
/** A module's name stands in quotes, and is what "not moment" means. */
const IMPORTS = /^\s*(?:import\b|export\b.*\bfrom\b|from\b|.*\brequire\s*\(|.*\bimport\s*\(|@import\b|#include\b|use\b)/;

/** A line without its comments and the text in its quotes. `open`: it begins inside a block comment. */
export function bareLine(text: string, file: string, open = false): { code: string; open: boolean } {
  const keep = IMPORTS.test(text);
  let code = '';
  let i = 0;
  let inside = open;
  while (i < text.length) {
    if (inside) {
      const end = text.indexOf('*/', i);
      if (end < 0) return { code, open: true };
      i = end + 2;
      inside = false;
      continue;
    }
    const two = text.slice(i, i + 2);
    const c = text[i];
    if (two === '/*') {
      inside = true;
      i += 2;
    } else if (two === '//' && !HASH.test(file) && !/\.css$/i.test(file) && text[i - 1] !== ':') break;
    else if ((c === '#' && HASH.test(file) && !/[\w$'"{]/.test(text[i - 1] ?? '')) || (two === '--' && DASHES.test(file)) || (TAGS.test(file) && text.startsWith('<!--', i))) break;
    else if (c === '"' || c === "'" || c === '`') {
      // An apostrophe in a word, or a quote that does not end on this line, opens nothing.
      let end = i + 1;
      while (end < text.length && text[end] !== c) end += text[end] === '\\' ? 2 : 1;
      if (end >= text.length || (c === "'" && /\w/.test(text[i - 1] ?? '') && /\w/.test(text[i + 1] ?? ''))) {
        code += c;
        i++;
        continue;
      }
      const body = text.slice(i + 1, end);
      // What a template computes is code.
      code += keep ? c + body + c : c + (c === '`' ? [...body.matchAll(/\$\{([^}]*)\}/g)].map((m) => `\${${m[1]}}`).join(' ') : '') + c;
      i = end + 1;
    } else {
      code += c;
      i++;
    }
  }
  return { code, open: inside };
}

function matcher(word: string): RegExp {
  const w = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/ +/g, (s, at: number, all: string) => (/\w/.test(all[at - 1] ?? '') && (/\w/.test(all[at + s.length] ?? '') || at + s.length === all.length) ? '\\s+' : '\\s*'));
  // `px` is found in `4px`, and not in `apx` or `pxs`; `enum` not in `schema.enum`.
  return new RegExp(`${/^[\p{L}_$]/u.test(word) ? '(?<![\\p{L}_$.-])' : ''}${w}${/[\p{L}\p{N}_$]$/u.test(word) ? '(?![\\p{L}\\p{N}_$-])' : ''}`, 'u');
}

const norm = (t: string): string => t.replace(/\s+/g, ' ').trim();
const clip = (t: string): string => (norm(t).length > 160 ? `${norm(t).slice(0, 159)}…` : t.trim());

/** A line the user said is fine, without keeping the line itself. */
export function lineId(text: string): string {
  let h = 5381;
  let g = 52711;
  for (const c of norm(text)) {
    h = ((h * 33) ^ c.codePointAt(0)!) >>> 0;
    g = ((g * 31) ^ c.codePointAt(0)!) >>> 0;
  }
  return `${h.toString(36)}${g.toString(36)}`;
}

export interface CodeCheck {
  id: string;
  /** The rule's own words: one about tests is held in tests too. */
  text: string;
  code: CodeRule;
}

/** The new lines of a diff that break each rule, by the rule's id. */
export function brokenIn(diff: string, rules: readonly CodeCheck[]): Map<string, CodeHit[]> {
  const out = new Map<string, CodeHit[]>();
  const active = rules.filter((r) => r.code.by === 'code' && r.code.words.length).map((r) => ({ id: r.id, tests: /\b(?:tests?|specs?)\b/i.test(r.text), files: r.code.files.map(glob), words: r.code.words.map(matcher), exports: r.code.words.includes('export default'), fine: new Set(r.code.fine ?? []) }));
  if (!active.length) return out;
  const files = readDiff(diff);
  /** Lines that left some place: the same line elsewhere only moved. */
  const left = new Map<string, number>();
  for (const f of files) for (const l of f.hunks.flat()) if (l.sign === '-' && l.text.trim()) left.set(norm(l.text), (left.get(norm(l.text)) ?? 0) + 1);
  for (const f of files) {
    if (f.status === 'D' || GENERATED.test(f.path)) continue;
    const test = TEST_FILE.test(f.path) || TYPE_TEST.test(f.path);
    const mine = active.filter((r) => (r.files.length ? r.files.some((g) => g.test(f.path)) : CODE_FILE.test(f.path)) && (!test || r.tests) && !(r.exports && CONFIG.test(f.path)));
    if (!mine.length) continue;
    for (const hunk of f.hunks) {
      let open = false;
      let wasOpen = false;
      /** Lines of this place that broke it before, by rule: an edited one is not new. */
      const had = new Map(mine.map((r) => [r.id, 0]));
      const seen = hunk.map((l) => {
        // The middle of a block comment, whose start is above what the diff shows.
        const middle = /^\s*\*(?:\s|\/|$)/.test(l.text) && !/\.(?:s?css|less)$/i.test(f.path);
        const b = bareLine(l.text, f.path, l.sign === '-' ? wasOpen : open);
        if (l.sign !== '+') wasOpen = b.open;
        if (l.sign !== '-') open = b.open;
        return { l, code: middle ? '' : b.code };
      });
      for (const { l, code } of seen) if (l.sign === '-') for (const r of mine) if (r.words.some((w) => w.test(code))) had.set(r.id, had.get(r.id)! + 1);
      for (const { l, code } of seen) {
        if (l.sign !== '+' || !code.trim()) continue;
        const moved = left.get(norm(l.text)) ?? 0;
        for (const r of mine) {
          if (!r.words.some((w) => w.test(code))) continue;
          if (had.get(r.id)!) had.set(r.id, had.get(r.id)! - 1);
          else if (!moved && !r.fine.has(lineId(l.text))) (out.get(r.id) ?? out.set(r.id, []).get(r.id)!).push({ file: f.path, line: l.n, text: clip(l.text) });
        }
        if (moved) left.set(norm(l.text), moved - 1);
      }
    }
  }
  return out;
}

/** `git log -p` with a mark before each commit: in how many of them a rule would have warned. */
export const COMMIT_MARK = '\u0001commit';
export function tryOn(log: string, rule: CodeCheck): { of: number; hits: number } {
  const commits = log.split(COMMIT_MARK).slice(1);
  return { of: commits.length, hits: commits.filter((c) => brokenIn(c, [rule]).size > 0).length };
}

export const triedText = (t: { of: number; hits: number }): string => `Tried on your last ${t.of === 1 ? 'commit' : `${t.of} commits`}: it would have warned in ${t.hits === 0 ? 'none' : t.hits}`;
