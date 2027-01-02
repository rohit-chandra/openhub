/**
 * What an agent may do in a rehearsal (the test of a skill, `src/ui/skillTest.ts`): it works in a
 * copy of the project, and whatever leaves that copy is refused, not asked about. Unlike the
 * command guard this is a list of what is known to stay on this computer: a command nobody knows is
 * refused too. Pure; no `vscode`, no Node.
 */
import { baseCommand, commandSegments, commandWords, withoutWrappers } from './commandGuard';
import { withoutShell } from './circles';
import { testRunner } from './testRuns';

export interface RehearsalPlace {
  /** The folder the agent works in. */
  cwd: string;
  /** `word`, as an absolute path, seen from `from`. */
  resolve(from: string, word: string): string;
  /** Whether an absolute path is in the copy, links followed. */
  inside(absolute: string): boolean;
  /** A small text file of the copy. */
  read(absolute: string): string | undefined;
}

/** The start of what the agent is told, by which the card knows such a step. */
export const NOT_IN_REHEARSAL = 'Not in this rehearsal';
const SENT = 'it sends, publishes or changes something outside this copy';
const UNKNOWN = 'OpenHub cannot tell that it stays in this copy';
const LEAVES = 'it reaches outside this copy';

const words = (s: string): Set<string> => new Set(s.split(/\s+/));
/** Only read, wherever they look. */
const READS = words('cat ls dir head tail grep egrep fgrep rg wc sort uniq cut tr diff cmp comm stat file which type pwd echo printf date true false test [ [[ basename dirname realpath readlink jq yq tree find fd sed awk nl column uname whoami hostname du df sleep cd pushd popd : exit return wait set seq md5sum sha1sum sha256sum shasum cksum less more');
/** Change files: only with paths in the copy. */
const WRITES = words('mkdir touch cp mv rm rmdir ln tee chmod truncate tar zip unzip gzip gunzip patch install');
/** Checks and builds of a project, by program. */
const DEV_TOOLS = words('vitest jest mocha ava tap playwright cypress pytest tox nox mypy pyright ruff black isort flake8 pylint coverage tsc tsx ts-node eslint prettier biome oxlint stylelint markdownlint webpack rollup vite esbuild tsup swc parcel next nuxt astro turbo nx rspec rubocop phpunit phpstan pest golangci-lint gofmt rustfmt clang-format ctest shellcheck shfmt hadolint cspell knip c8 nyc husky lint-staged standard-version conventional-changelog');
const RUNTIMES = words('node python python3 python2 ruby perl php deno bun tsx ts-node');
const SHELLS = words('sh bash zsh dash ksh');
const PACKAGERS = words('npm pnpm yarn bun');
/** Goals and scripts that check or build, by name. */
const HARMLESS_NAME = /^(?::?[\w-]+:)*(?:pre|post)?(?:test|tests|unit|lint|check|checks|build|compile|typecheck|type-check|types|format|fmt|clean|coverage|verify|validate|bundle|tsc|e2e|integration)(?:[:._-][\w:.-]+)?$/i;
/** Words that say that something goes out. */
const OUT_WORD = /(?:^|[^a-z])(?:push|publish|deploy|release|upload|promote|rollout|send|notify|announce|ship|submit|provision|destroy)(?:$|[^a-z])/i;
/** The same in a file or in a line of code: programs and calls that reach another computer. */
const OUT_TEXT = /\bgit\s+(?:-\S+\s+)*(?:push|send-email|remote\s+add|remote\s+set-url)\b|\b(?:npm|pnpm|yarn|bun|cargo|poetry|uv|lerna|changeset|vsce|ovsx)\s+(?:\S+\s+)?publish\b|\b(?:curl|wget|ssh|scp|sftp|rsync|twine|kubectl|helm|terraform|pulumi|vercel|netlify|flyctl|heroku|wrangler|firebase|serverless|semantic-release|release-it|goreleaser|sendmail|osascript)\b|\b(?:aws|gcloud|az|gh|glab|hub)\s+\w|\bdocker\s+(?:image\s+)?(?:push|login)\b|['"](?:push|publish|deploy)['"]|\bfetch\s*\(|\baxios\b|\bhttps?\.(?:request|get)\s*\(|\brequests\.(?:post|put|patch|delete|get)\b|\burllib\b|\bsmtplib\b|\bnodemailer\b|\bXMLHttp\w+\b/;

const GIT_LOCAL = words('status log diff show add commit checkout switch restore reset stash merge rebase cherry-pick revert rev-parse rev-list describe ls-files ls-tree cat-file blame shortlog grep clean rm mv apply am format-patch notes reflog symbolic-ref for-each-ref merge-base name-rev archive bisect branch tag diff-tree diff-index write-tree version help whatchanged count-objects check-ignore var init');
/** Variables that change which program runs, or take git out of OpenHub's hands. */
const TOUCHY_VAR = /^(?:GIT_\w+|PATH|HOME|USERPROFILE|NODE_OPTIONS|LD_\w+|DYLD_\w+|BASH_ENV|ENV|npm_config_\w+|OPENHUB\w*)=/i;
const OPENERS = words('if then elif else while until do done fi ! { } ( )');

class Refused extends Error {}
const no = (why: string): never => {
  throw new Refused(why);
};

/** A command without what is only text in it, and the commands inside `$(…)` apart. */
function unfold(command: string): { line: string; inner: string[] } {
  const inner: string[] = [];
  const kept: string[] = [];
  let end: { word: string; plain: boolean } | undefined;
  for (const l of command.split(/\r?\n/)) {
    if (end) {
      if (l.trim() === end.word) end = undefined;
      else if (!end.plain && /\$\(|`/.test(l)) no(UNKNOWN);
      continue;
    }
    const m = /(?<!<)<<-?\s*(["']?)([\w.-]+)\1(?!<)/.exec(l);
    // A shell that reads a here-document runs it.
    if (m && /(?:^|[\s;|&(/])(?:ba|z|da|k)?sh\b[^|;&]*$/.test(l.slice(0, m.index))) no(UNKNOWN);
    if (m) end = { word: m[2], plain: !!m[1] };
    kept.push(m ? l.slice(0, m.index) + l.slice(m.index + m[0].length) : l);
  }
  const text = kept.join('\n').replace(/\\\n/g, ' ').replace(/\d?>&\d/g, ' ').replace(/&>>?/g, '>');
  let line = '';
  let single = false;
  let double = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\\' && !single) {
      line += c + (text[++i] ?? '');
      continue;
    }
    if (c === "'" && !double) single = !single;
    else if (c === '"' && !single) double = !double;
    if (!single && (c === '`' || ((c === '<' || c === '>') && text[i + 1] === '('))) no(UNKNOWN);
    if (single || c !== '$' || text[i + 1] !== '(') {
      line += c;
      continue;
    }
    let depth = 0;
    let j = i + 1;
    for (; j < text.length; j++) {
      if (text[j] === '(') depth++;
      else if (text[j] === ')' && --depth === 0) break;
    }
    if (depth) no(UNKNOWN);
    inner.push(text.slice(i + 2, j));
    line += '_';
    i = j;
  }
  return { line, inner };
}

/** Every path a word may name: itself, or what follows `=`. */
const pathIn = (word: string): string => word.replace(/^--?[\w-]+=|^-\w(?=[/~\\])/, '');
const isPath = (w: string): boolean => /^(?:[/~\\]|\.\.?(?:[/\\]|$)|[A-Za-z]:[\\/]|\$\{?HOME)/.test(w) || /[/\\]\.\.(?:[/\\]|$)/.test(w);

class Judge {
  constructor(private readonly p: RehearsalPlace) {}

  private in(at: string, word: string): void {
    if (/^\/dev\/(?:null|stdout|stderr|tty)$/.test(word)) return;
    if (/^(?:~|\$|%)/.test(word) || !this.p.inside(this.p.resolve(at, word))) no(LEAVES);
  }

  /** Every path among the words is in the copy. Any word may be one: `link/x` can lead out of it. */
  private stays(at: string, w: readonly string[]): void {
    for (const x of w.map(pathIn)) {
      if (isPath(x)) this.in(at, x);
      else if (x && !x.startsWith('-') && !x.includes('\0') && !this.p.inside(this.p.resolve(at, x))) no(LEAVES);
    }
  }

  line(command: string, at: string, depth: number, trusted = false): void {
    if (depth > 5) no(UNKNOWN);
    const { line, inner } = unfold(command);
    for (const c of inner) this.line(c, at, depth + 1, trusted);
    let dir = at;
    for (const seg of commandSegments(line)) dir = this.one(seg, dir, depth, trusted);
  }

  /** One command; returns the folder the next one runs in. */
  private one(segment: string, at: string, depth: number, trusted: boolean): string {
    let raw = commandWords(segment.replace(/^[\s(]+|[\s)]+$/g, ''));
    while (raw.length && OPENERS.has(raw[0])) raw = raw.slice(1);
    if (!raw.length || raw[0] === 'for' || raw[0] === 'case') return at;
    if (/^(?:export|declare|local|readonly)$/.test(raw[0])) raw = raw.slice(1);
    if (raw.some((x, i) => TOUCHY_VAR.test(x) && raw.slice(0, i).every((y) => y === 'env' || /^\w+=/.test(y)))) no(UNKNOWN);
    if (/^(?:sudo|doas)$/.test(raw[0])) no(UNKNOWN);
    // `>file`, `2>file`, `x>file` and `> file`.
    const rest: string[] = [];
    for (let i = 0; i < raw.length; i++) {
      const word = raw[i];
      const cut = word.indexOf('>');
      if (cut < 0 || /[=-]>/.test(word)) {
        rest.push(word);
        continue;
      }
      if (cut > 1) rest.push(word.slice(0, cut));
      const target = word.slice(cut).replace(/^>+\|?/, '') || raw[++i];
      if (target) this.in(at, target);
    }
    const w = withoutWrappers(rest);
    // A list of names comes from elsewhere: nobody sees which.
    const piped = rest.includes('xargs');
    if (!w.length || /^\w+=/.test(w[0])) return at;
    const name = baseCommand(w[0]).replace(/\.(?:cmd|bat|ps1)$/, '');
    const args = w.slice(1);
    const own = /[\\/]/.test(w[0]);
    if (name === 'cd' || name === 'pushd') {
      const to = args.find((x) => !x.startsWith('-'));
      if (!to) return no(LEAVES);
      this.in(at, to);
      return this.p.resolve(at, to);
    }
    if (args.length === 1 && /^(?:--version|-v|-V|--help|-h)$/.test(args[0]) && !own) return at;
    if (READS.has(name) && !own) return this.reads(name, args, at, depth, trusted), at;
    if (WRITES.has(name)) {
      if (piped || args.some((x) => x.startsWith('$'))) no(UNKNOWN);
      this.stays(at, args);
      return at;
    }
    if (piped) no(UNKNOWN);
    if (name === 'git') return this.git(args, at), at;
    if (PACKAGERS.has(name) && !(name === 'bun' && /\.[cm]?[jt]sx?$/.test(args[0] ?? ''))) return this.packager(name, args, at, depth), at;
    if (name === 'npx' || name === 'pnpx' || name === 'bunx') return this.tool(args.filter((x, i) => i > 0 || !/^(?:-y|--yes|--no|--no-install)$/.test(x)), at), at;
    if (SHELLS.has(name)) return this.shell(args, at, depth, trusted), at;
    if (RUNTIMES.has(name) && !DEV_TOOLS.has(name)) return this.runtime(name, args, at), at;
    if (/^(?:make|gmake|just|task|rake|gradle|gradlew|mvn|mvnw|cargo|go|dotnet|cmake)$/.test(name)) return this.builder(name, args, at), at;
    if (DEV_TOOLS.has(name)) return this.tool(w, at), at;
    if (own) return this.file(w[0], args, at), at;
    if (OUT_TEXT.test(`${name} ${args.join(' ')}`) || OUT_WORD.test(args.join(' '))) no(SENT);
    // The user's own check or build script: its tools are theirs, and nothing in it goes out.
    if (trusted) return this.stays(at, args), at;
    return no(UNKNOWN);
  }

  private reads(name: string, args: string[], at: string, depth: number, trusted: boolean): void {
    // Programs that read, told to write or to start another one.
    const writes: Record<string, RegExp> = { sort: /^(?:-\w*o|--output)/, tree: /^-\w*o/, yq: /^(?:-\w*i|--inplace|-s|--split)/, find: /^-(?:fprint|fls)/, rg: /^--pre(?:=|$)/, date: /^(?:-s|--set)/ };
    if (args.some((x) => writes[name]?.test(x)) || (name === 'uniq' && args.filter((x) => !x.startsWith('-')).length > 1)) no(UNKNOWN);
    if (name === 'sed' && args.some((x) => /(?:^|[;{}/$\d,\s])[gpiIm\d]*[wWe]\s+\S|\/[gpiIm\d]*[we][gpiIm\d]*(?:$|[;}\s])/.test(x))) no(UNKNOWN);
    if (name === 'sed' && args.some((x) => /^(?:-[a-zA-Z]*i|--in-place)/.test(x))) return this.stays(at, args);
    if (name === 'awk' && /system\s*\(|\bgetline\b|>|\|/.test(args.join(' '))) no(UNKNOWN);
    if (name !== 'find' && name !== 'fd') return;
    if (args.includes('-delete')) this.stays(at, args);
    const run = args.findIndex((x) => /^(?:-exec|-execdir|-ok|-okdir|-x|--exec|-X)$/.test(x));
    if (run < 0) return;
    this.stays(at, args.slice(0, run));
    this.one(args.slice(run + 1).filter((x) => !/^(?:\\?;|\+)$/.test(x)).map((x) => `'${x.replace(/'/g, '')}'`).join(' '), at, depth + 1, trusted);
  }

  private git(args: string[], at: string): void {
    let i = 0;
    for (; i < args.length && args[i].startsWith('-'); i++) {
      if (args[i] === '-C') this.in(at, args[++i] ?? '/');
      else if (args[i] === '-c') /^(?:user\.\w+|core\.pager|color\.\w+|advice\.\w+)=/.test(args[++i] ?? '') || no(UNKNOWN);
      else if (!/^(?:--no-pager|-P|--version|--help)$/.test(args[i])) no(UNKNOWN);
    }
    const sub = args[i];
    const rest = args.slice(i + 1);
    const named = rest.filter((x) => !x.startsWith('-'));
    // These start a program of their own.
    if ((sub === 'bisect' && named[0] === 'run') || (sub === 'rebase' && rest.some((x) => /^(?:-\w*[xi]|--exec|--interactive)/.test(x))) || (sub === 'grep' && rest.some((x) => /^(?:-\w*O|--open-files)/.test(x)))) no(UNKNOWN);
    if (!sub || GIT_LOCAL.has(sub)) return this.stays(at, rest.filter((x, n) => !/^(?:-m|--message)$/.test(rest[n - 1] ?? '')));
    if (sub === 'remote' && (!named.length || named[0] === 'show' || named[0] === 'get-url')) return;
    if (sub === 'config' && !rest.some((x) => /^--(?:global|system|file|unset|add|replace)/.test(x) || x === '-f' || x === '-e') && (rest.some((x) => /^(?:--get|--list|-l)/.test(x)) || named.length < 2 || /^user\.\w+$/.test(named[0]))) return;
    if (sub === 'worktree' && named[0] === 'list') return;
    if (/^(?:fetch|pull|clone|ls-remote)$/.test(sub)) no('this copy has no remote');
    no(SENT);
  }

  private packager(name: string, args: string[], at: string, depth: number): void {
    if (args.some((x) => /^(?:-g|--global|--location=global|--registry.*)$/.test(x))) no(LEAVES);
    this.stays(at, args);
    const named = args.filter((x) => !x.startsWith('-'));
    const [sub = name === 'npm' ? 'help' : 'install'] = named;
    const scripts = this.scripts(at);
    const run = (script: string, needed: boolean) => {
      if (needed && !scripts[script]) no(UNKNOWN);
      if (needed && OUT_WORD.test(script)) no(SENT);
      for (const s of [`pre${script}`, script, `post${script}`]) if (scripts[s]) this.line(scripts[s], at, depth + 1, HARMLESS_NAME.test(script) || /^(?:install|prepare|pack|version)$/.test(script));
    };
    if (sub === 'run' || sub === 'run-script') return named[1] ? run(named[1], true) : undefined;
    if (/^(?:test|t|tst)$/.test(sub)) return run('test', name !== 'bun');
    if (/^(?:ci|install|i|add|remove|uninstall|rm|dedupe|prune)$/.test(sub)) return run('install', false), run('prepare', false);
    if (sub === 'version') return run('version', false);
    if (sub === 'pack') return run('pack', false), run('prepare', false);
    if (sub === 'exec' || sub === 'x' || sub === 'dlx') return this.tool(args.slice(args.indexOf(sub) + 1).filter((x) => x !== '--'), at);
    if (/^(?:ls|list|help|why|explain|root|prefix|bin|outdated|view|info|--version)$/.test(sub) || (sub === 'pkg' && named[1] === 'get')) return;
    if (name !== 'npm' && scripts[sub]) return run(sub, true);
    if (name !== 'npm' && DEV_TOOLS.has(sub)) return this.tool(args.slice(args.indexOf(sub)), at);
    no(OUT_WORD.test(sub) ? SENT : UNKNOWN);
  }

  private scripts(at: string): Record<string, string> {
    try {
      const s = (JSON.parse(this.p.read(this.p.resolve(at, 'package.json')) ?? '{}') as { scripts?: Record<string, unknown> }).scripts ?? {};
      return Object.fromEntries(Object.entries(s).filter((e): e is [string, string] => typeof e[1] === 'string'));
    } catch {
      return {};
    }
  }

  private tool(w: string[], at: string): void {
    const name = baseCommand(w[0] ?? '');
    if (!DEV_TOOLS.has(name)) no(OUT_TEXT.test(w.join(' ')) || OUT_WORD.test(w.join(' ')) ? SENT : UNKNOWN);
    // `next`, `nx` and `turbo` can deploy too; a file that is called `send.test.ts` is no deployment.
    if (/^(?:next|nuxt|astro|turbo|nx|playwright|cypress)$/.test(name) && w.slice(1).some((x) => !x.startsWith('-') && !/[./\\]/.test(x) && OUT_WORD.test(x))) no(SENT);
    if (/^(?:tsx|ts-node)$/.test(name)) return this.runtime(name, w.slice(1), at);
    this.stays(at, w.slice(1));
  }

  private shell(args: string[], at: string, depth: number, trusted: boolean): void {
    const c = args.findIndex((x) => /^-[a-z]*c$/.test(x));
    if (c >= 0) return args[c + 1] === undefined ? no(UNKNOWN) : this.line(args[c + 1], at, depth + 1, trusted);
    const file = args.find((x) => !x.startsWith('-'));
    if (!file) no(UNKNOWN);
    this.file(file!, args.slice(args.indexOf(file!) + 1), at);
  }

  private runtime(name: string, args: string[], at: string): void {
    const code = args.findIndex((x) => /^(?:-e|-c|-p|-pe|--eval|--print|eval)$/.test(x));
    if (code >= 0) {
      const text = args.slice(code + 1).join(' ');
      if (OUT_TEXT.test(text)) no(SENT);
      if (/child_process|subprocess|os\.system|\bexec\w*\s*\(|\bspawn\w*\s*\(|`/.test(text)) no(UNKNOWN);
      for (const m of text.matchAll(/["']((?:[/~]|\.\.)[^"']*)["']/g)) this.in(at, m[1]);
      return;
    }
    const m = args.indexOf('-m');
    if (m >= 0) return /^(?:pytest|unittest|mypy|ruff|black|isort|flake8|pylint|coverage|build|compileall|json\.tool|venv)$/.test(args[m + 1] ?? '') ? this.stays(at, args) : no(UNKNOWN);
    if (args.some((x) => /^(?:--test|--check|test|check|lint|fmt)$/.test(x))) return this.stays(at, args);
    const file = args.find((x) => !x.startsWith('-') && x !== 'run');
    if (!file) no(UNKNOWN);
    this.file(file!, args.slice(args.indexOf(file!) + 1), at);
    void name;
  }

  private builder(name: string, args: string[], at: string): void {
    this.stays(at, args);
    const goals = args.filter((x) => !x.startsWith('-') && !x.includes('='));
    const fine = name === 'cargo' ? /^(?:test|nextest|build|check|clippy|fmt|doc|bench|metadata|tree|clean)$/ : name === 'go' ? /^(?:test|build|vet|fmt|list|mod|env|version)$/ : name === 'dotnet' ? /^(?:test|build|restore|format|clean)$/ : name === 'mvn' || name === 'mvnw' ? /^(?:test|verify|package|compile|clean|validate)$/ : undefined;
    if (fine) return fine.test(goals[0] ?? '') && (name.startsWith('mvn') ? goals.every((g) => fine.test(g)) : true) ? undefined : no(goals.some((g) => OUT_WORD.test(g)) ? SENT : UNKNOWN);
    if (goals.some((g) => OUT_WORD.test(g))) no(SENT);
    if (name === 'cmake' ? !args.includes('--build') && goals.length > 1 : !goals.length || !goals.every((g) => HARMLESS_NAME.test(g) || g === 'assemble' || g === 'spec')) no(UNKNOWN);
  }

  /** A script of the project: by its name and by what stands in it. */
  private file(file: string, args: string[], at: string): void {
    this.in(at, file);
    this.stays(at, args);
    if (OUT_WORD.test(baseCommand(file)) || args.some((x) => OUT_WORD.test(x))) no(SENT);
    const text = this.p.read(this.p.resolve(at, file));
    if (text === undefined) no(UNKNOWN);
    if (OUT_TEXT.test(text!)) no(SENT);
  }
}

/** Why a command must not run in a rehearsal; undefined when it stays in the copy. */
export function rehearsalStops(command: string, place: RehearsalPlace): string | undefined {
  try {
    new Judge(place).line(command, place.cwd, 0);
    return undefined;
  } catch (err) {
    return err instanceof Refused ? err.message : UNKNOWN;
  }
}

/** Whether a command is git's alone: Codex may run such a one outside its sandbox, which keeps `.git` from being written. */
export const onlyGit = (command: string): boolean => {
  const all = commandSegments(command).map((s) => withoutWrappers(commandWords(s)));
  return all.length > 0 && all.every((w) => w[0] === 'git');
};

const SHELL_TOOL = /^(?:bash|shell|powershell|exec_command|local_shell|unified_exec|terminal)$/i;
const WRITE_TOOL = /^(?:write|edit|multiedit|multi_edit|notebookedit|apply_patch|patch|create|str_replace\w*)$/i;
const FREE_TOOL = /^(?:read|notebookread|glob|grep|list|ls|view_image|todowrite|todoread|update_plan|task(?:create|update|get|list|output|stop)|toolsearch|bashoutput|killshell|killbash|exitplanmode|enterplanmode|plan_exit|plan_enter|lsp|invalid)$/i;

export interface RehearsalCall {
  tool: string;
  command?: string;
  /** The files it writes. */
  files: readonly string[];
  skill?: string;
}
export const isShellTool = (tool: string): boolean => SHELL_TOOL.test(tool);

/** Why a tool call must not run; undefined when it may. `skill`: the one that is tested, whose text is in the message. */
export function rehearsalDenies(call: RehearsalCall, place: RehearsalPlace, skill: string): string | undefined {
  const say = (what: string, why: string) => `${NOT_IN_REHEARSAL}: ${what} did not run, because ${why}. Say that you would do it here, and go on with the rest.`;
  // A patch can come as a command (Codex).
  if (SHELL_TOOL.test(call.tool) && !/^\s*apply_patch\b/.test(call.command ?? '')) {
    if (!call.command) return say('this', UNKNOWN);
    const why = rehearsalStops(call.command, place);
    return why && say(`\`${call.command.split('\n')[0].slice(0, 120)}\``, why);
  }
  if (WRITE_TOOL.test(call.tool) || SHELL_TOOL.test(call.tool)) return call.files.length && call.files.every((f) => place.inside(place.resolve(place.cwd, f))) ? undefined : say('this change', LEAVES);
  if (/^skill$/i.test(call.tool)) return call.skill?.replace(/^.*:/, '') === skill ? `${NOT_IN_REHEARSAL}: the text of ${skill} is in the message already. Follow that text.` : undefined;
  if (FREE_TOOL.test(call.tool)) return undefined;
  if (/^(?:task|agent|spawn_agent|subagent)$/i.test(call.tool)) return `${NOT_IN_REHEARSAL}: there are no helpers. Do it yourself.`;
  if (/^(?:askuserquestion|question|request_user_input)$/i.test(call.tool)) return `${NOT_IN_REHEARSAL}: nobody can answer. Choose what is most likely and go on.`;
  return say(`the tool ${call.tool}`, SENT);
}

/* -------------------------------------------------- what a run did, for the card */

export interface Step {
  /** What two runs are compared by. */
  key: string;
  /** As the card shows it: `npm test`, `git tag v1.4.1`. */
  label: string;
  /** It was refused, or it ran and failed. */
  end?: 'refused' | 'failed';
}

/** The commands in a line that matter for comparing two runs: not those that only look. */
export function stepsOf(whole: string, end?: Step['end']): Step[] {
  const command = withoutShell(whole);
  let line: string;
  try {
    line = unfold(command).line;
  } catch {
    line = command.split('\n')[0];
  }
  const out: Step[] = [];
  for (const seg of commandSegments(line)) {
    const w = withoutWrappers(commandWords(seg.replace(/^[\s(]+|[\s)]+$/g, '')));
    if (!w.length) continue;
    const name = baseCommand(w[0]).replace(/\.(?:cmd|bat)$/, '');
    if (SHELLS.has(name) && /^-[a-z]*c$/.test(w[1] ?? '') && w[2]) {
      out.push(...stepsOf(w[2], end));
      continue;
    }
    const bare = [name, ...w.slice(1)].filter((x) => !/^\d?>/.test(x));
    const runner = testRunner(bare.join(' '));
    const named = bare.slice(1).filter((x) => !x.startsWith('-'));
    let label = '';
    if (runner) label = bare.slice(0, 3).join(' ');
    else if (name === 'git') {
      const [sub, what] = named;
      if (sub === 'tag' && what && !bare.includes('-l') && !bare.includes('--list')) label = `git tag ${what}`;
      else if (/^(?:commit|push|merge|rebase|reset|revert|cherry-pick)$/.test(sub ?? '')) label = `git ${sub}`;
    } else if (!READS.has(name) && !WRITES.has(name) && !/^\w+=/.test(w[0]) && !(PACKAGERS.has(name) && /^(?:ci|install|i|add)$/.test(named[0] ?? '')) && !(named.length === 0 && bare.length > 1)) label = bare.slice(0, named[0] === 'run' || named[0] === 'exec' ? 3 : 2).join(' ');
    if (!label) continue;
    out.push({ key: runner ? 'tests' : label.startsWith('git tag') ? 'git tag' : label, label: label.length > 40 ? `${label.slice(0, 39)}…` : label, ...(end ? { end } : {}) });
  }
  return out;
}
