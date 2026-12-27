/**
 * Checks an agent made weaker: a test switched off or removed, a lint rule or type check silenced,
 * a setting loosened. Found by reading the diff of a reply, without a model. It prefers silence to
 * a wrong warning: a new test that is skipped from the start, code that only moved, and a test
 * that was rewritten do not count. Pure; no `vscode`, no Node.
 */
import type { EngineId } from './types';

export type WeakKind = 'off' | 'removed' | 'only' | 'lint' | 'types' | 'coverage' | 'setting';

export interface WeakCheck {
  kind: WeakKind;
  file: string;
  /** The line as it is now, or as it was when it is gone. */
  code: string;
  /** The line's number in the file as it is now; absent when it is gone. */
  line?: number;
}

export interface WeakView {
  engine: EngineId;
  sessionId: string;
  /** The user's message whose reply this is about. */
  turnId: string;
  checks: WeakCheck[];
  /** The agent was asked to restore them: the title of that note, and how many there were. `done`: they are back. */
  asked?: { note: string; checks: WeakCheck[]; done?: boolean };
}

export interface Line {
  sign: '+' | '-' | ' ';
  text: string;
  /** In the new file (for `-`: where it was). */
  n: number;
}
export interface FileDiff {
  path: string;
  status: 'A' | 'M' | 'D';
  hunks: Line[][];
}

export function readDiff(diff: string): FileDiff[] {
  const out: FileDiff[] = [];
  let f: FileDiff | undefined;
  let hunk: Line[] | undefined;
  let n = 0;
  let left = { old: 0, now: 0 };
  const name = (t: string): string => {
    const raw = t.replace(/\t$/, '');
    if (!raw.startsWith('"')) return raw.slice(2);
    // Git quotes names with letters outside ASCII, as octal bytes.
    const bytes: number[] = [];
    for (const m of raw.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|([^\\])/gu)) bytes.push(...(m[1] ? [parseInt(m[1], 8)] : new TextEncoder().encode(m[2] ?? m[3])));
    return new TextDecoder().decode(new Uint8Array(bytes)).slice(2);
  };
  for (const l of diff.split('\n')) {
    if (hunk && (left.old > 0 || left.now > 0) && /^[+\- ]/.test(l)) {
      const sign = l[0] as Line['sign'];
      hunk.push({ sign, text: l.slice(1).replace(/\r$/, ''), n });
      if (sign !== '-') {
        n++;
        left.now--;
      }
      if (sign !== '+') left.old--;
      continue;
    }
    if (l.startsWith('diff --git ')) {
      f = { path: '', status: 'M', hunks: [] };
      out.push(f);
      hunk = undefined;
    } else if (!f) continue;
    else if (l.startsWith('new file mode')) f.status = 'A';
    else if (l.startsWith('deleted file mode')) f.status = 'D';
    else if (l.startsWith('--- ') && l !== '--- /dev/null') f.path = name(l.slice(4));
    else if (l.startsWith('+++ ') && l !== '+++ /dev/null') f.path = name(l.slice(4));
    else {
      const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(l);
      if (!m) continue;
      left = { old: Number(m[1] ?? 1), now: Number(m[3] ?? 1) };
      n = Number(m[2]);
      hunk = [];
      f.hunks.push(hunk);
    }
  }
  return out.filter((x) => x.path);
}

export const TEST_FILE = /(?:^|\/)(?:tests?|specs?|__tests__|e2e|cypress)\/|[._-](?:test|spec|cy)\.\w+$|(?:^|\/)test_[^/]+\.py$|[^/]*(?:Tests?|Spec)\.(?:java|kt|cs|swift|scala|php)$|_(?:test|spec)\.\w+$/;
const NOT_CODE = /\.(?:md|mdx|txt|rst|adoc|snap|lock|svg|csv|html)$|(?:^|\/)(?:node_modules|dist|build|vendor|fixtures|__snapshots__)\//i;

/** `it('adds', …)`, `test.skip("adds"`, `xit(…`: what it is and its title. */
const JS_TEST = /^\s*(?:(x|f)?(it|test|describe|context|suite|specify|bench)((?:\.\w+)*))\s*(?:\([^'"`]*\)\s*)?\(\s*(['"`])((?:\\.|(?!\4).)*)\4/;
interface JsTest {
  title: string;
  off: boolean;
  only: boolean;
  group: boolean;
}
function jsTest(text: string): JsTest | undefined {
  const m = JS_TEST.exec(text);
  if (!m) return undefined;
  return { title: m[5], off: m[1] === 'x' || /\.(?:skip|todo|fixme)\b/.test(m[3]), only: m[1] === 'f' || /\.only\b/.test(m[3]), group: /^(?:describe|context|suite)$/.test(m[2]) };
}
/** Tests of other languages, by the line that names them. */
const OTHER_TEST = /^\s*(?:(?:async\s+)?def\s+(test_\w+)|func\s+(?:\([^)]*\)\s*)?(Test\w+)\s*\(|(?:public\s+)?(?:async\s+)?(?:void|Task)\s+(\w+)\s*\(\s*\))/;

/** Written above a test. */
const OFF_ABOVE = /^\s*(?:@(?:pytest\.mark\.(?:skip|skipif|xfail)|unittest\.(?:skip|skipIf|skipUnless|expectedFailure)|Ignore|Disabled)\b|#\[ignore\b|\[(?:Ignore|Fact\(\s*Skip|Theory\(\s*Skip)\b)/;
/** Written inside one. */
const OFF_INSIDE = /^\s*(?:t\.Skip(?:f|Now)?\(|pytest\.skip\(|self\.skipTest\(|(?:this|ctx|context|t)\.skip\(|throw XCTSkip\b|Assume\.assume)/;

const MARK = String.raw`(?:\/\/|\/\*|\*|#|--|<!--|\{\/\*)\s*`;
const LINT_OFF = new RegExp(`${MARK}(?:eslint-disable|biome-ignore|oxlint-disable|tslint:disable|stylelint-disable|noqa\\b|ruff:\\s*noqa|flake8:\\s*noqa|pylint:\\s*disable|rubocop:\\s*disable|nolint\\b|golangci-lint|swiftlint:disable|ktlint-disable|NOLINT|noinspection|NOSONAR|shellcheck disable)|^\\s*(?:#!?\\[(?:allow|expect)\\(|@SuppressWarnings\\b|@Suppress\\(|#pragma warning disable)`, 'i');
const TYPES_OFF = new RegExp(`${MARK}(?:@ts-(?:ignore|nocheck)\\b|@ts-expect-error\\b|type:\\s*ignore|pyright:\\s*ignore|mypy:\\s*ignore|pyre-ignore|@phpstan-ignore|\\$FlowFixMe)`);
const COVER_OFF = new RegExp(`${MARK}(?:(?:istanbul|c8|v8) ignore|pragma:\\s*no cover)`);

const TS_CONFIG = /(?:^|\/)(?:ts|js)config[^/]*\.json$/;
const TS_STRICT = /"(strict\w*|noImplicit\w+|noUnused\w+|noUnchecked\w+|noFallthrough\w+|exactOptionalPropertyTypes|noPropertyAccessFromIndexSignature)"\s*:\s*(true|false)/;
const LINT_CONFIG = /(?:^|\/)(?:eslint\.config\.\w+|\.eslintrc(?:\.\w+)?|biome\.jsonc?|\.oxlintrc\.json|\.stylelintrc(?:\.\w+)?)$/;
const LINT_RULE = /['"]?([@\w/-]+)['"]?\s*:\s*\[?\s*(?:['"](error|warn|off|on|info)['"]|([012])\b)/;
const LEVEL: Record<string, number> = { off: 0, '0': 0, info: 1, warn: 1, '1': 1, on: 2, error: 2, '2': 2 };
const COVER_CONFIG = /(?:^|\/)(?:(?:vitest|jest|vite)\.config\.\w+|package\.json|\.nycrc(?:\.\w+)?|\.c8rc\.json|\.?codecov\.ya?ml|\.coveragerc|pyproject\.toml|setup\.cfg)$/;
const COVER_LIMIT = /['"]?\b(lines|branches|functions|statements|fail_under|target|cov-fail-under)\b['"]?\s*[:=]\s*['"]?(\d+(?:\.\d+)?)/;
const PIPELINE = /(?:^|\/)(?:\.github\/workflows\/[^/]+\.ya?ml|\.gitlab-ci\.yml|package\.json|Makefile|\.husky\/[^/]+|\.pre-commit-config\.yaml)$/;
const LET_FAIL = /continue-on-error:\s*true|allow_failure:\s*true|\b(?:test|lint|tsc|vitest|jest|eslint|pytest|typecheck|check)\b[^\n]*\|\|\s*(?:true|exit 0)\b|--passWithNoTests\b/;

const clip = (t: string): string => {
  const s = t.trim();
  return s.length > 160 ? `${s.slice(0, 159)}…` : s;
};
const norm = (t: string): string => t.replace(/\s+/g, ' ').trim();
/** `src/refund.test.ts`, `test_refund.py` → `refund`: to find what a test file belongs to. */
const stem = (p: string): string => p.slice(p.lastIndexOf('/') + 1).replace(/\.\w+$/, '').replace(/[._-](?:test|spec|cy)$|^test_|(?:Tests?|Spec)$/i, '').toLowerCase();

export function weakenedChecks(diff: string): WeakCheck[] {
  const files = readDiff(diff);
  const lines = files.flatMap((f) => f.hunks.flat());
  /** Lines that left some place: the same line elsewhere only moved. */
  const left = new Map<string, number>();
  for (const l of lines) if (l.sign === '-' && l.text.trim()) left.set(norm(l.text), (left.get(norm(l.text)) ?? 0) + 1);
  const moved = (l: Line): boolean => {
    const k = norm(l.text);
    const n = left.get(k) ?? 0;
    if (n) left.set(k, n - 1);
    return n > 0;
  };
  const testsOf = (sign: '+' | '-') => lines.filter((l) => l.sign === sign).flatMap((l) => jsTest(l.text) ?? []);
  const was = testsOf('-');
  const deleted = new Set(files.filter((f) => f.status === 'D' && !TEST_FILE.test(f.path)).map((f) => stem(f.path)));

  const out: WeakCheck[] = [];
  for (const f of files) {
    if (NOT_CODE.test(f.path)) continue;
    const add = (kind: WeakKind, l: Line) => out.push({ kind, file: f.path, code: clip(l.text), ...(l.sign === '-' ? {} : { line: l.n }) });
    const isTest = TEST_FILE.test(f.path);
    const all = f.hunks.flat();
    /** Silenced lines the file had before: an edited one, or the same one with another reason, is not new. */
    const had = (re: RegExp) => all.filter((l) => l.sign === '-' && re.test(l.text) && !all.some((x) => x.sign === '+' && norm(x.text) === norm(l.text))).length;
    const silenced = { lint: had(LINT_OFF), types: had(TYPES_OFF), coverage: had(COVER_OFF) };
    const silence = (kind: keyof typeof silenced, l: Line) => (silenced[kind] > 0 ? void silenced[kind]-- : void add(kind, l));
    if (isTest) removedTests(f, all, lines, deleted, add);
    for (const hunk of f.hunks) {
      hunk.forEach((l, i) => {
        if (l.sign !== '+' || !l.text.trim() || moved(l)) return;
        if (isTest) {
          const t = jsTest(l.text);
          // It counts when the same test ran before; a new one that waits to be written does not.
          if (t?.off && was.some((w) => !w.off && w.title === t.title)) return add('off', l);
          if (t?.only && !was.some((w) => w.only && w.title === t.title)) return add('only', l);
          if (OFF_ABOVE.test(l.text)) {
            const next = hunk.slice(i + 1).find((x) => x.sign !== '-' && x.text.trim() && !/^\s*(?:@|#\[|\[|\/\/|\))/.test(x.text));
            if (next?.sign === ' ' || (next && hunk.some((x) => x.sign === '-' && norm(x.text) === norm(next.text)))) return add('off', l);
          }
          if (OFF_INSIDE.test(l.text)) {
            const start = hunk.slice(0, i).reverse().find((x) => x.sign !== '-' && (jsTest(x.text) || OTHER_TEST.test(x.text)));
            if (start ? start.sign === ' ' : f.status === 'M' && hunk.slice(0, i).some((x) => x.sign === ' ')) return add('off', l);
          }
        }
        if (LINT_OFF.test(l.text)) return silence('lint', l);
        // In a test, "this must not compile" is the check itself.
        if (TYPES_OFF.test(l.text) && !(isTest && /@ts-expect-error/.test(l.text))) return silence('types', l);
        if (COVER_OFF.test(l.text)) return silence('coverage', l);
        if (PIPELINE.test(f.path) && f.status !== 'A' && LET_FAIL.test(l.text)) return add('setting', l);
      });
    }
    if (f.status === 'A') continue;
    if (TS_CONFIG.test(f.path)) {
      for (const l of all) {
        const m = l.sign !== ' ' && !/^\s*\/\//.test(l.text) ? TS_STRICT.exec(l.text) : undefined;
        if (!m) continue;
        if (l.sign === '+' && m[2] === 'false') add('setting', l);
        else if (l.sign === '-' && m[2] === 'true' && !all.some((x) => x.sign === '+' && x.text.includes(`"${m[1]}"`))) add('setting', l);
      }
    }
    const compare = (re: RegExp, value: (m: RegExpExecArray) => number, kind: WeakKind) => {
      for (const l of all) {
        const now = l.sign === '+' ? re.exec(l.text) : undefined;
        if (!now) continue;
        const same = all.filter((x) => x.sign === '-').map((x) => re.exec(x.text)).find((m) => m?.[1] === now[1]);
        if (same && value(now) < value(same)) add(kind, l);
      }
    };
    if (LINT_CONFIG.test(f.path)) {
      compare(LINT_RULE, (m) => LEVEL[m[2] ?? m[3]], 'lint');
      // A rule that comes with a shared set is switched off by a new line.
      for (const l of all) {
        const m = l.sign === '+' ? LINT_RULE.exec(l.text) : undefined;
        if (m && LEVEL[m[2] ?? m[3]] === 0 && !all.some((x) => x.sign === '-' && LINT_RULE.exec(x.text)?.[1] === m[1])) add('lint', l);
      }
    }
    if (COVER_CONFIG.test(f.path)) compare(COVER_LIMIT, (m) => Number(m[2]), 'coverage');
  }
  return out;
}

/** Tests that are gone from a file, when it has fewer than before and nothing took their name. */
function removedTests(f: FileDiff, all: Line[], everywhere: Line[], deleted: Set<string>, add: (kind: WeakKind, l: Line) => void): void {
  // The code went, and its tests with it.
  if (f.status === 'D' && deleted.has(stem(f.path))) return;
  const name = (l: Line): string | undefined => {
    const t = jsTest(l.text);
    if (t) return t.group ? undefined : t.title;
    const m = OTHER_TEST.exec(l.text);
    if (!m) return undefined;
    // `void name()` is a test only in a file that marks its tests.
    return m[1] ?? m[2] ?? (/(?:Test|Tests|Spec)\.\w+$/.test(f.path) ? m[3] : undefined);
  };
  const gone = all.filter((l) => l.sign === '-' && name(l) !== undefined);
  const added = all.filter((l) => l.sign === '+' && name(l) !== undefined);
  const less = gone.length - added.length;
  if (less <= 0) return;
  const now = new Set(everywhere.filter((l) => l.sign === '+').flatMap((l) => jsTest(l.text)?.title ?? OTHER_TEST.exec(l.text)?.slice(1).find(Boolean) ?? []));
  for (const l of gone.filter((x) => !now.has(name(x)!)).slice(0, less)) add('removed', l);
}

/* --------------------------------------------------------------------- words */

const NAMES: Record<WeakKind, { one: string; title: string; many: string; list: string; back: string }> = {
  off: { one: 'test', title: 'A test was switched off', many: 'tests were switched off', list: 'Test switched off', back: 'Test is back on' },
  removed: { one: 'test', title: 'A test was removed', many: 'tests were removed', list: 'Test removed', back: 'Test is back' },
  only: { one: 'test', title: 'Only one test still runs', many: 'tests run alone, the others do not', list: 'Other tests no longer run', back: 'All tests run again' },
  lint: { one: 'lint rule', title: 'A lint rule was switched off', many: 'lint rules were switched off', list: 'Lint rule switched off', back: 'Lint rule is back on' },
  types: { one: 'type check', title: 'A type check was switched off', many: 'type checks were switched off', list: 'Type check switched off', back: 'Type check is back on' },
  coverage: { one: 'coverage limit', title: 'Test coverage was loosened', many: 'coverage limits were loosened', list: 'Coverage loosened', back: 'Coverage is back' },
  setting: { one: 'setting', title: 'A setting was loosened', many: 'settings were loosened', list: 'Setting loosened', back: 'Setting is back' },
};
export const weakName = (k: WeakKind): string => NAMES[k].list;

export function weakTitle(checks: readonly WeakCheck[]): string {
  const kinds = new Set(checks.map((c) => c.kind));
  const it = NAMES[checks[0].kind];
  return checks.length === 1 ? it.title : kinds.size === 1 ? `${checks.length} ${it.many}` : `${checks.length} checks were weakened`;
}

/** "1 test, 2 lint rules" */
export function weakCounts(checks: readonly WeakCheck[]): string {
  const by = new Map<string, number>();
  for (const c of checks) by.set(NAMES[c.kind].one, (by.get(NAMES[c.kind].one) ?? 0) + 1);
  return [...by].map(([k, n]) => `${n} ${k}${n === 1 ? '' : 's'}`).join(', ');
}

export const weakBack = (checks: readonly WeakCheck[]): string => (checks.length === 1 ? NAMES[checks[0].kind].back : 'All checks are back');

export function restoreNote(checks: readonly WeakCheck[]): { title: string; body: string } {
  return {
    title: `Asked the agent to restore ${weakCounts(checks)}`,
    body: `Your changes made these checks weaker, and the user wants them back as they were:\n${checks.map((c) => `- ${NAMES[c.kind].list}: ${c.file}${c.line ? `:${c.line}` : ''}: ${c.code}`).join('\n')}\n\nRestore each one. Then run them, and fix the code when they fail; do not switch anything off or make a check weaker to get a pass. If a check itself is wrong, restore it anyway and tell the user why it should change.`,
  };
}
