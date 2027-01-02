/**
 * Which of a project's checks a command line runs: tests, lint, the type check, the build. It
 * says so only where it is sure; a script of unknown content may run any of them, and is told
 * apart from commands that run none. Pure; no `vscode`, no Node.
 */
import { simpleCommands } from './background';
import type { WorkKind } from './doneChecks';
import { testRunner } from './testRuns';

export type CheckKind = Exclude<WorkKind, 'own'>;
export const CHECK_KINDS: readonly CheckKind[] = ['Test', 'Types', 'Build', 'Lint'];

export interface CheckCommand {
  /** What it runs for certain. */
  kinds: CheckKind[];
  /** What it may run besides: `npm test` may begin with the lint, `deploy.sh` may do anything. */
  maybe: CheckKind[];
}

/** Commands that run no check, whatever they are given. `git commit` and `git push` are not here: hooks run checks. */
const HARMLESS =
  /^(?:cd|ls|dir|pwd|cat|bat|head|tail|less|more|wc|nl|tree|stat|file|du|df|echo|printf|true|false|exit|set|export|unset|source|alias|sleep|wait|date|whoami|uname|hostname|env|which|where|whereis|type|command|test|\[|\[\[|grep|egrep|fgrep|rg|ag|ack|fd|find|sed|awk|cut|sort|uniq|tr|diff|cmp|comm|jq|yq|xxd|hexdump|base64|md5sum|sha\d+sum|mkdir|rmdir|rm|mv|cp|ln|touch|chmod|chown|tar|zip|unzip|gzip|gunzip|curl|wget|ping|ps|kill|pkill|killall|lsof|netstat|ss|open|code|clear|tee|xargs (?:grep|ls|cat|rm|wc)|git\s+(?:-\S+\s+(?:[^-\s]\S*\s+)?)*(?:status|diff|log|show|add|branch|checkout|switch|restore|stash|fetch|pull|blame|grep|rev-parse|ls-files|remote|config|reset|clean|tag|merge-base|describe|worktree|init|apply|mv|rm)|(?:npm|pnpm|yarn|bun)\s+(?:i|ci|install|add|remove|uninstall|ls|list|view|info|outdated|why|audit|root|config|cache|--version|-v)|pip3?\s+\S+|uv\s+(?:add|sync|lock|pip)|poetry\s+(?:add|install|lock)|cargo\s+(?:add|tree|fmt|search|update)|go\s+(?:mod|get|list|env|fmt|version)|prettier|black|gofmt|rustfmt|node\s+(?:-v|--version)|python3?\s+--version|Get-\w+|Set-Location|Select-String|Write-(?:Host|Output))(?=\s|$|[;)}])/i;
/** They name a tool that runs checks, and only ask about it. */
const ASKS = /\s(?:--help|--version|--listTests|--list|--collect-only|--co|--dry-run|--showConfig|--print-config|--init)(?=\s|=|$)/;

/** A script of the project, by name: what it does besides is not known. */
const SCRIPT = /^(?:(?:npm|pnpm|yarn|bun|deno)(?:\s+(?:--(?:prefix|cwd|dir|filter|workspace)|-[CFw])\s+\S+|\s+--?\S+)*(?:\s+(?:run|run-script|task|workspace\s+\S+))?|make|just|task|composer|rake|turbo(?:\s+run)?|nx(?:\s+run)?)\s+(\S+)/;
const SCRIPTS: [CheckKind, RegExp][] = [
  ['Test', /^(?:tests?|t)(?:[:_-]\S+)?$/],
  ['Lint', /^(?:lint|eslint)(?:[:_-]\S+)?$/],
  ['Types', /^(?:typecheck|type-check|check-types|check:types|types|tsc)(?:[:_-]\S+)?$/],
  ['Build', /^(?:build|compile)(?:[:_-]\S+)?$/],
];

/** Programs that run one check; `also` may be part of it. */
const TOOLS: { re: RegExp; kind: CheckKind; also?: CheckKind[] }[] = [
  { re: /^(?:\S*\/)?(?:vitest|jest|mocha|ava|pytest|py\.test|phpunit|rspec|ctest|tox)(?=\s|$)|^(?:\S*\/)?(?:playwright\s+test|cypress\s+run)(?=\s|$)|^(?:node|bun|deno)\s+(?:\S+\s+)*?(?:--test|test)(?=\s|$)|^python[\d.]*\s+(?:-m\s+(?:pytest|unittest)|(?:\S*\/)?manage\.py\s+test)(?=\s|$)|^(?:rails|mix|flutter)\s+test(?=\s|$)/, kind: 'Test' },
  // These compile what they test.
  { re: /^(?:go\s+test|cargo\s+(?:test|nextest)|dotnet\s+test|swift\s+test|(?:\S*\/)?(?:gradlew?|gradlew\.bat|mvnw?)\s+(?:\S+\s+)*(?:test|check|verify))(?=\s|$)/, kind: 'Test', also: ['Types', 'Build', 'Lint'] },
  { re: /^(?:\S*\/)?(?:eslint|oxlint|stylelint|flake8|pylint|ruff|rubocop|golangci-lint|ktlint|swiftlint|shellcheck|biome)(?=\s|$)/, kind: 'Lint' },
  { re: /^(?:cargo\s+clippy|go\s+vet)(?=\s|$)/, kind: 'Lint', also: ['Types', 'Build'] },
  { re: /^(?:\S*\/)?(?:tsc|vue-tsc|svelte-check)(?=\s|$)/, kind: 'Types', also: ['Build'] },
  { re: /^(?:\S*\/)?(?:mypy|pyright|basedpyright|flow)(?=\s|$)|^python[\d.]*\s+-m\s+mypy(?=\s|$)/, kind: 'Types' },
  { re: /^(?:cargo\s+check)(?=\s|$)/, kind: 'Types', also: ['Build'] },
  { re: /^(?:\S*\/)?(?:vite\s+build|next\s+build|nuxt\s+build|astro\s+build|ng\s+build|webpack|rollup|esbuild|tsup)(?=\s|$)|^(?:cargo|go|dotnet|swift|docker)\s+build(?=\s|$)|^(?:\S*\/)?(?:gradlew?|gradlew\.bat|mvnw?)\s+(?:\S+\s+)*(?:build|assemble|package|compile|install)(?=\s|$)/, kind: 'Build', also: ['Types', 'Lint', 'Test'] },
];

const rest = (kinds: readonly CheckKind[]): CheckKind[] => CHECK_KINDS.filter((k) => !kinds.includes(k));
const ANY: CheckCommand = { kinds: [], maybe: [...CHECK_KINDS] };

/** One command, without `&&` and pipes. */
function one(c: string): CheckCommand {
  if (HARMLESS.test(c) || ASKS.test(c)) return { kinds: [], maybe: [] };
  const tool = TOOLS.find((t) => t.re.test(c));
  if (tool) return { kinds: [tool.kind], maybe: tool.also ?? [] };
  const script = SCRIPT.exec(c)?.[1];
  const named = script && SCRIPTS.find(([, re]) => re.test(script));
  if (named) return { kinds: [named[0]], maybe: rest([named[0]]) };
  return testRunner(c) ? { kinds: ['Test'], maybe: rest(['Test']) } : ANY;
}

/** `/bin/bash -lc 'npm test'`, as Codex reports a command: the command itself. */
export function unwrapped(command: string): string {
  const m = /^(?:\S*[\\/])?(?:ba|z|da)?sh(?:\.exe)?\s+-l?c\s+(?:'([^']*)'|"((?:[^"\\]|\\.)*)")\s*$/.exec(command.trim());
  return m ? (m[1] ?? m[2].replace(/\\(["\\$`])/g, '$1')) : command;
}

/** What a whole command line runs. */
export function checksIn(command: string): CheckCommand {
  if (command.length > 8000) return ANY;
  // What a heredoc or a quoted program holds is no command of this line.
  const line = command.replace(/<<-?\s*(['"]?)(\w+)\1[^\n]*\n[\s\S]*?(?:\n\s*\2(?=\s|$)|$)/g, ' ');
  // `$(…)` and `bash -c "…"` run something inside.
  if (/\$\(|`|(?:^|[\s/])(?:ba|z|da)?sh\s+-l?c\b|\beval\b/.test(line)) {
    const inner = /(?:^|[\s/])(?:ba|z|da)?sh\s+-l?c\s+(['"])([\s\S]*)\1\s*$/.exec(line);
    return inner && !/\$\(|`/.test(inner[2]) ? checksIn(inner[2]) : { kinds: parts(line).kinds, maybe: [...CHECK_KINDS] };
  }
  return parts(line);
}

function parts(line: string): CheckCommand {
  const all = simpleCommands(line.replace(/\d?>&\d|&>/g, ' ')).map(one);
  const kinds = CHECK_KINDS.filter((k) => all.some((x) => x.kinds.includes(k)));
  return { kinds, maybe: rest(kinds).filter((k) => all.some((x) => x.maybe.includes(k))) };
}
