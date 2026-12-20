import { maskValue, scanSecrets } from '../shared/secretScan';
import type { ScanOptions } from '../shared/secretScan';

/**
 * The secret check before an agent pushes (`opencodeHub.git.secretCheckBeforePush`): the pure parts.
 * OpenHub's `pre-push` hook (`src/core/gitHooks.ts`) runs `dist/prePush.js` (`src/core/prePush.ts`),
 * which works out the commits the push would send, reads the lines each one adds and looks for
 * secrets in them with the patterns of the message check (`src/shared/secretScan.ts`). Nothing here
 * starts a process or reads a file, so it is tested without git.
 */

/** One line git writes to a pre-push hook: `<local ref> <local sha> <remote ref> <remote sha>`. */
export interface PushRef {
  localRef: string;
  localSha: string;
  remoteRef: string;
  remoteSha: string;
}

const isZero = (sha: string) => /^0+$/.test(sha);

/** The lines of a pre-push hook's stdin. Lines that are not four words are left out. */
export function parsePushInput(stdin: string): PushRef[] {
  const out: PushRef[] = [];
  for (const line of stdin.split('\n')) {
    const w = line.trim().split(/\s+/);
    if (w.length !== 4 || !/^[0-9a-f]{40,64}$/i.test(w[1]) || !/^[0-9a-f]{40,64}$/i.test(w[3])) continue;
    out.push({ localRef: w[0], localSha: w[1], remoteRef: w[2], remoteSha: w[3] });
  }
  return out;
}

/** Whether git's first argument to the hook is a remote's name (`origin`) and not an address pushed to directly. */
export function isRemoteName(remote: string | undefined): remote is string {
  return !!remote && !/[/\\:@*?[\]\s]/.test(remote) && !remote.startsWith('-');
}

/** `git rev-list` arguments for the commits of `sha` that no branch OpenHub knows of on the remote has. */
export function newBranchArgs(sha: string, remote: string | undefined): string[] {
  return [sha, '--not', isRemoteName(remote) ? `--remotes=${remote}` : '--remotes'];
}

/**
 * `git rev-list` arguments for the commits one pushed ref would send; undefined when it sends none
 * (a delete). A new branch (the remote has no commit for it): what is not on any branch of that
 * remote yet. Otherwise: what the remote's commit does not reach.
 */
export function outgoingArgs(ref: PushRef, remote: string | undefined): string[] | undefined {
  if (isZero(ref.localSha)) return undefined;
  if (isZero(ref.remoteSha)) return newBranchArgs(ref.localSha, remote);
  return [`${ref.remoteSha}..${ref.localSha}`];
}

/** The lines one file gains in a commit, with their line numbers in the new file. */
export interface AddedFile {
  file: string;
  lines: { n: number; text: string }[];
}

/** A file name as a patch header writes it: C-style quotes and escapes undone as far as a report needs. */
function patchPath(raw: string): string {
  let p = raw.replace(/\t.*$/, '');
  if (p.startsWith('"') && p.endsWith('"')) p = p.slice(1, -1).replace(/\\(["\\])/g, '$1');
  return p.replace(/^b\//, '');
}

/**
 * The added lines of a patch (`git diff-tree -p -U0`). Hunk headers say how many lines follow, so
 * an added line that itself starts with `++ b/` or `@@` is never read as a header.
 */
export function addedLines(patch: string): AddedFile[] {
  const out: AddedFile[] = [];
  let cur: AddedFile | undefined;
  let minus = 0;
  let plus = 0;
  let n = 0;
  for (const raw of patch.split('\n')) {
    const line = raw.endsWith('\r') ? raw.slice(0, -1) : raw;
    if (minus > 0 || plus > 0) {
      if (line.startsWith('\\')) continue; // "\ No newline at end of file"
      if (line.startsWith('-') && minus > 0) {
        minus--;
        continue;
      }
      if (line.startsWith('+') && plus > 0) {
        plus--;
        cur?.lines.push({ n: n++, text: line.slice(1) });
        continue;
      }
      minus = plus = 0; // not what the header promised: read on as headers
    }
    if (line.startsWith('+++ ')) {
      const file = line.slice(4);
      cur = file === '/dev/null' ? undefined : { file: patchPath(file), lines: [] };
      if (cur) out.push(cur);
      continue;
    }
    if (line.startsWith('diff --git ')) {
      cur = undefined;
      continue;
    }
    const h = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (h) {
      minus = h[1] === undefined ? 1 : Number(h[1]);
      n = Number(h[2]);
      plus = h[3] === undefined ? 1 : Number(h[3]);
    }
  }
  return out.filter((f) => f.lines.length);
}

/** The comment that says a line's value is not a secret, as gitleaks and Betterleaks read it. */
export function hasAllowComment(line: string): boolean {
  return /\b(?:gitleaks|betterleaks):allow\b/i.test(line);
}

/** Files OpenHub's own patterns do not read: lock files, generated bundles and maps (checksums and long random-looking text, no credentials). */
const SKIPPED_FILE = /(?:^|\/)(?:package-lock\.json|npm-shrinkwrap\.json|yarn\.lock|pnpm-lock\.yaml|bun\.lockb?|Cargo\.lock|Gemfile\.lock|poetry\.lock|uv\.lock|composer\.lock|go\.sum|Pipfile\.lock)$|\.(?:min\.(?:js|css)|map|snap|svg|lock)$|(?:^|\/)(?:node_modules|vendor)\//i;
/** Source code, where a value without quotes after `token =` is an expression, not a secret written out. */
const CODE_FILE = /\.(?:[cm]?[jt]sx?|py|rb|go|rs|java|kt|kts|cs|c|cc|cpp|h|hpp|m|mm|swift|php|scala|dart|lua|vue|svelte|ex|exs|clj|hs|pl|r)$/i;
/** Longer lines are generated or minified; only their start is read. */
const MAX_LINE = 4000;

export interface Finding {
  commit: string;
  file: string;
  line: number;
  /** What kind of secret ("GitHub personal access token"). */
  kind: string;
  /** At most the first four characters, then dots. Never the value. */
  masked: string;
}

/** A labelled value (`token = …`) that is code, not a secret written out: a call, a property, a variable. */
function looksLikeCode(value: string, quoted: boolean, file: string): boolean {
  if (/[()<>]|::|->|=>|\$\{|\{\{/.test(value)) return true;
  if (quoted) return false;
  if (/^[A-Za-z_$][\w$]*(?:\??\.[A-Za-z_$][\w$]*)+$/.test(value)) return true; // config.auth.token
  return CODE_FILE.test(file);
}

/**
 * The secrets in the lines a commit adds. A line with `gitleaks:allow` or `betterleaks:allow` in it
 * is skipped, as those scanners skip it. Values found only by their label are reported when they
 * are written out as a value (in quotes, or in a file that is not source code), so `token =
 * readToken(user)` in a program is not one.
 */
export function scanAdded(commit: string, files: readonly AddedFile[], options: ScanOptions = {}): Finding[] {
  const out: Finding[] = [];
  for (const f of files) {
    if (SKIPPED_FILE.test(f.file)) continue;
    const starts: number[] = [];
    let text = '';
    for (const l of f.lines) {
      starts.push(text.length);
      text += (l.text.length > MAX_LINE ? l.text.slice(0, MAX_LINE) : l.text) + '\n';
    }
    for (const m of scanSecrets(text, options)) {
      let i = starts.length - 1;
      while (i > 0 && starts[i] > m.start) i--;
      const line = f.lines[i];
      if (hasAllowComment(line.text)) continue;
      if (m.labelled && looksLikeCode(m.value, /["'`]/.test(text[m.start - 1] ?? ''), f.file)) continue;
      out.push({ commit, file: f.file, line: line.n, kind: m.kind, masked: maskValue(m.value) });
    }
  }
  return out;
}

/** What was left out of a scan, for the message. */
export interface ScanLimits {
  /** Commits of the push that were listed (the newest, up to the limit), and how many of them were read. */
  commits: number;
  scanned: number;
  /** The push has more commits than were listed. */
  more?: boolean;
  /** Why some of the listed ones were not read, in words. */
  why?: string;
}

export const PUSH_CHECK_SETTING = 'opencodeHub.git.secretCheckBeforePush';

/** One line when part of the push was not read. Nothing is blocked for what was not read. */
export function partialLine(limits: ScanLimits): string | undefined {
  if (limits.scanned < limits.commits) return `OpenHub: the secret check read ${limits.scanned} of the ${limits.more ? 'newest ' : ''}${limits.commits} commits in this push${limits.why ? ` (${limits.why})` : ''}; the others were not checked.`;
  if (limits.more) return `OpenHub: the secret check read the newest ${limits.scanned} commits of this push; the older ones were not checked.`;
  return undefined;
}

/** What to do next, the same whichever scanner found the secret. */
export function nextSteps(scanner?: string): string[] {
  // Each scanner's own comment; OpenHub's patterns take both.
  const allow = scanner === 'betterleaks' ? 'betterleaks:allow' : 'gitleaks:allow';
  return [
    'Nothing was pushed. What to do:',
    '  - A real secret: take it out of the file, rewrite the commit that added it (git commit --amend for the last commit, git rebase -i for an older one) and push again.',
    '    If it was ever pushed or shared anywhere, treat it as leaked and replace it with a new one.',
    `  - Not a secret: put a comment with ${allow} on that line (for example  # ${allow}), rewrite the commit the same way and push again.`,
    `  - Do not get around the check (for example with --no-verify). Only the user can turn it off: the setting ${PUSH_CHECK_SETTING}, or "Check for secrets before an agent pushes" under Commits and pull requests in OpenHub.`,
  ];
}

/** The message on stderr when OpenHub's own patterns stop a push. */
export function blockMessage(findings: readonly Finding[], limits?: ScanLimits): string {
  const n = findings.length;
  const lines = [`OpenHub stopped this push: its secret check found ${n === 1 ? 'what looks like a secret' : `${n} values that look like secrets`} in the commits being pushed.`, ''];
  const shown = findings.slice(0, 20);
  for (const f of shown) lines.push(`  commit ${f.commit.slice(0, 10)}  ${f.file}:${f.line}  ${f.kind}  ${f.masked}`);
  if (n > shown.length) lines.push(`  … and ${n - shown.length} more`);
  lines.push('', ...nextSteps());
  const partial = limits && partialLine(limits);
  if (partial) lines.push('', partial);
  return lines.join('\n') + '\n';
}

/** The message when gitleaks or Betterleaks stopped it: what the scanner printed (with its values redacted), then the same next steps. */
export function scannerBlockMessage(scanner: string, output: string, limits?: ScanLimits): string {
  const lines = [`OpenHub stopped this push: ${scanner} found what looks like a secret in the commits being pushed.`, '', output.trim().slice(0, 8000), '', ...nextSteps(scanner)];
  const partial = limits && partialLine(limits);
  if (partial) lines.push('', partial);
  return lines.join('\n') + '\n';
}

/** What `Safety` writes for the hook to read when a push happens (so a changed setting needs no restart). */
export interface PushCheckState {
  check: boolean;
  /** `opencodeHub.secrets.extraPatterns` and `.ignore`: the user's own patterns and the values they said are not secrets. */
  extraPatterns?: string[];
  ignore?: string[];
}

/** The state file's text. `"check":true` comes first and is written exactly so: the hook greps for it before it starts Node. */
export function pushCheckStateText(state: PushCheckState): string {
  return JSON.stringify({ check: state.check === true, extraPatterns: state.extraPatterns ?? [], ignore: state.ignore ?? [] }) + '\n';
}

export function parsePushCheckState(text: string): PushCheckState {
  try {
    const o = JSON.parse(text) as Record<string, unknown>;
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    return { check: o.check === true, extraPatterns: list(o.extraPatterns), ignore: list(o.ignore) };
  } catch {
    return { check: false };
  }
}
