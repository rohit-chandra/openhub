/**
 * Rules about commands ("Use pnpm, never npm"): which command a rule forbids, and whether a command
 * an agent runs is that one. First OpenHub only says so; the user can have such commands stopped.
 * Pure; no `vscode`, no Node.
 */
import { baseCommand, commandSegments, commandWords, withoutWrappers } from './commandGuard';

export interface RunRule {
  /** The first words of the command: "npm", "git push". */
  never: string;
  /** Such a command does not run. Without it, the user is told afterwards. */
  stop?: boolean;
  /** How often the user had it fixed. */
  right?: number;
  /** How often it was met: ran while it warns, or stopped. */
  met?: number;
  /** Commands the user said are fine, by their first words, or whole (`=npm`). */
  fine?: string[];
  /** Whether to stop such commands was asked. */
  asked?: boolean;
}

/** After this many the user is asked whether such commands should be stopped. */
export const RIGHT_TIMES = 3;
/** The start of what an agent is told, by which the chat knows such a step. */
export const STOPPED_RULE = "The user's rule stopped this command";

/** Programs a sentence can forbid by name without a model saying so. */
const KNOWN = new Set('npm npx yarn pnpm bun bunx deno node pip pip3 pipx poetry uv conda python python2 python3 jest vitest mocha make cmake docker docker-compose podman kubectl terraform gradle mvn cargo go brew apt apt-get tsc eslint prettier webpack curl wget sudo rm'.split(' '));
/** Programs that are ordinary words too: only after "use" or "run", or in quotes. */
const WORDS = new Set(['make', 'go', 'node', 'rm', 'cargo', 'poetry', 'curl', 'docker', 'python']);
const FORBIDS = /\b(?:never|not|don['’]?t|do not|no|avoid|stop|instead of|rather than)\s+(?:ever\s+)?((?:use|run|using|running|call|calling)\s+)?([`"']?)(git push|git commit|git rebase|[a-z][\w.-]*)/gi;

const COMMAND = /^[a-z][\w.-]*(?: [\w.:/=-]+){0,2}$/i;

/** The command a rule forbids. `said`: what a model answered; it counts only when the rule itself names that program. */
export function commandOfRule(text: string, said?: string): string | undefined {
  const s = (said ?? '').replace(/[`"']/g, '').replace(/\s+/g, ' ').trim();
  const names = (word: string) => new RegExp(`(?:^|[^\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text);
  if (s && COMMAND.test(s) && names(s.split(' ')[0])) return s.toLowerCase();
  for (const m of text.matchAll(FORBIDS)) {
    const c = m[3].toLowerCase().replace(/[.-]+$/, '');
    // "Do not make it blue" is not about make.
    if (WORDS.has(c) && !m[1] && !m[2]) continue;
    if (c.startsWith('git ') || KNOWN.has(c)) return c;
  }
  return undefined;
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'fish', 'cmd', 'powershell', 'pwsh']);

/** Every command in a line as its words, also those a shell is started for. */
function commandsIn(line: string, depth = 0): string[][] {
  return commandSegments(line).flatMap((seg) => {
    const w = withoutWrappers(commandWords(seg));
    if (!w.length) return [];
    // `npm.cmd install` on Windows is npm too.
    const name = baseCommand(w[0]).replace(/\.(?:cmd|bat|ps1)$/, '');
    if (SHELLS.has(name) && depth < 2) {
      const at = w.findIndex((x, i) => i > 0 && /^(?:-\w*c|\/c|-command)$/i.test(x));
      // Codex names a command as `bash -lc npm test`: what follows is the command, with its quotes gone.
      if (at > 0) return commandsIn(w.slice(at + 1).join(' '), depth + 1);
    }
    return [[name, ...w.slice(1)]];
  });
}

const begins = (w: readonly string[], start: string): boolean => {
  const s = start.split(' ');
  return s.length <= w.length && s.every((x, i) => (i ? w[i] === x : baseCommand(w[0]) === x));
};

/** Without what is only written somewhere: a patch, and the text of a here-document unless a shell reads it. */
export function withoutText(line: string): string {
  if (/^\s*apply_patch\b/.test(line)) return '';
  const out: string[] = [];
  let end: { word: string; tabs: boolean; runs: boolean } | undefined;
  for (const l of line.split('\n')) {
    if (end) {
      if ((end.tabs ? l.replace(/^\t+/, '') : l).trimEnd() === end.word) end = undefined;
      else if (end.runs) out.push(l);
      continue;
    }
    const m = /(?<!<)<<(-?)\s*(["']?)([\w.-]+)\2(?!<)/.exec(l);
    if (m) end = { word: m[3], tabs: !!m[1], runs: /(?:^|[\s;|&/])(?:ba|z|da|fi)?sh\b[^|;&]*$/.test(l.slice(0, m.index)) };
    out.push(l.replace(/(?<!<)<<-?\s*(["']?)[\w.-]+\1(?!<)/, ''));
  }
  return out.join('\n');
}

/** The forbidden command in a line, or undefined when there is none, or only ones the user said are fine. */
export function breaks(rule: RunRule, line: string): string | undefined {
  // The rest of a multi-line string can be long: a rule is about what is started.
  for (const w of commandsIn(withoutText(line.slice(0, 20_000)))) {
    if (!begins(w, rule.never)) continue;
    const whole = w.join(' ');
    if ((rule.fine ?? []).some((f) => (f.startsWith('=') ? whole === f.slice(1) : begins(w, f)))) continue;
    return whole;
  }
  return undefined;
}

/** "It was fine": the narrowest start that still lets this command through and keeps the rule. */
export function fineFor(rule: RunRule, command: string): string {
  const w = commandWords(command);
  const n = rule.never.split(' ').length;
  return w.length > n && !w[n].startsWith('-') ? w.slice(0, n + 1).join(' ') : `=${w.join(' ')}`;
}

export const stoppedText = (rule: string, command: string): string => `${STOPPED_RULE}: "${rule}". \`${command.slice(0, 200)}\` was not run. Do it in the way the rule says. If only this command works, ask the user; they can allow it once.`;
