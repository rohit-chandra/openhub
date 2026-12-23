/**
 * What of a message is checked for spelling, and what a wrong word was probably meant to be. The
 * dictionary itself is in the worker (`webview/src/spell/`). A message to an agent is half code:
 * whatever looks like code, a name, a path or another language is left alone, because a red line
 * under something right is worse than none under a slip. Pure.
 */

export interface Word {
  text: string;
  start: number;
  end: number;
}

/** Longer messages are pasted, not typed. */
export const SPELL_MAX = 20_000;

/** Parts of a message that are not prose: code, quotes of output, addresses, paths, mentions, commands and options. */
const NOT_PROSE = [
  /```[\s\S]*?(?:```|$)/g,
  /`[^`\n]*(?:`|$)/gm,
  /^>.*$/gm,
  /^\s*[!/]\S*/g,
  /\b[a-z][a-z0-9+.-]*:\/\/\S+/gi,
  /\S+@\S+\.\S+/g,
  /(?:^|(?<=[\s("'[]))@\S+/g,
  /(?:^|(?<=\s))--?[a-z][\w-]*(?:=\S+)?/gi,
  // Paths, files, calls and anything else with a sign inside it: a/b, a\b, file.ts, a_b, a=b, f(), a->b, $x, #12.
  /\S*[\w)\]][/\\_=<>{}|+*%$#~^][\w([]\S*/g,
  /\S*\w\.[A-Za-z]\w*\S*/g,
  /\w+\(\)?/g,
  /[$#%&~][\w-]+/g,
];

/** The words to look up, with their places in the text. */
export function wordsToCheck(text: string): Word[] {
  if (text.length > SPELL_MAX) return [];
  let prose = text;
  for (const re of NOT_PROSE) prose = prose.replace(re, (m) => ' '.repeat(m.length));
  const out: Word[] = [];
  // Letters, with an apostrophe inside: don't, user's. Any script, so that a word of another one is seen whole and skipped.
  for (const m of prose.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’][\p{L}\p{M}]+)*/gu)) {
    const word = m[0];
    const start = m.index;
    if (word.length < 3 || word.length > 30) continue;
    if (!/^[A-Za-z'’]+$/.test(word)) continue;
    // Names of code and products: API, webView, OpenHub, iOS.
    if (/[A-Z]/.test(word.slice(1))) continue;
    // A capital inside a sentence is a name.
    if (/[A-Z]/.test(word[0]) && !/(?:^|[.!?:\n]["')\]]*\s*|^\s*[-*•]\s*|\d[.)]\s*)$/.test(prose.slice(Math.max(0, start - 6), start)) && prose.slice(0, start).trim() !== '') continue;
    out.push({ text: word, start, end: start + word.length });
  }
  return out;
}

/** British spelling as the American dictionary has it, so both are right: colour, organise, centre, travelled. */
export function americanForms(word: string): string[] {
  const w = word.toLowerCase();
  const out = new Set<string>();
  const add = (re: RegExp, to: string) => re.test(w) && out.add(w.replace(re, to));
  add(/our(?=(?:s|ed|ing|er|ers|ite|ites|able|ably|ful|less|hood|al|ally)?$)/, 'or');
  add(/is(?=(?:e|es|ed|ing|er|ers|ation|ations|able)$)/, 'iz');
  add(/ys(?=(?:e|es|ed|ing|er|ers)$)/, 'yz');
  add(/tre(?=s?$)/, 'ter');
  add(/bre(?=s?$)/, 'ber');
  add(/ogue(?=s?$)/, 'og');
  add(/ll(?=(?:ed|ing|er|ers|or|ors)$)/, 'l');
  add(/l(?=(?:ment|ments)$|fil$|fils$)/, 'll');
  add(/ence(?=s?$)/, 'ense');
  add(/ae/, 'e');
  add(/^grey/, 'gray');
  add(/ement(?=s?$)/, 'ment');
  add(/^cheque(?=s?$)/, 'check');
  add(/^programme(?=s?$)/, 'program');
  add(/wards$/, 'ward');
  add(/^whilst$/, 'while');
  add(/^learnt$/, 'learned');
  return [...out].filter((x) => x !== w);
}

/** Words of this work that a dictionary of English does not have. */
export const WORK_WORDS = new Set(
  `accessor adhoc admin admins agentic allowlist analytics anon ansible api apis app apps arg args async asyncio auth authn authz autocomplete autofill autofix autoload autosave autoscale aws backend backends backfill backlog backoff backport backtick backticks bash benchmarked bitmask blocklist bool boolean booleans boilerplate breakpoint breakpoints bugfix bugfixes builtin builtins bundler bundlers bytecode cacheable callback callbacks changelog changelogs changeset checkbox checkboxes checkout checksum checksums chmod classname cli codebase codebases codec codegen codemod codespace codex colocate colocated combobox commandline config configs configurable confluence const containerize containerized cooldown copilot cron cronjob css csv ctrl curl customizable cwd daemonize dashboard dashboards databricks datadog dataflow dataframe dataset datasets datastore datetime debounce debounced debugger decrypt dedupe deduplicate deno dependabot deprecate deprecated deserialize dev devs devops diff diffs dir dirs django docker dockerfile docs docstring docstrings dom dotenv dotfile dotfiles downsample downstream dropdown dropdowns dto elasticsearch electron emoji emojis encodings endian endpoint endpoints enum enums env envs eslint etag etl eval evals exe exec executables extensibility failover fallback fallbacks fastapi favicon ffmpeg figma filename filenames filesystem filesystems firefox firestore flaky formatter formatters frontend frontends func gemini getter getters github gitignore gitlab golang goroutine gpt gradle grafana graphql grep gui gzip hardcode hardcoded hashmap heatmap heredoc homepage hostname hostnames hotfix hotfixes hotkey hotkeys html http https hydrate hyperlink hyperparameter icon iframe iframes img impl infra init initializer inline inlined inlining instantiate int internet ints ios iterable iterables iterator iterators java javascript jenkins jest jira jpeg jpg json jsonl jupyter jwt kafka keybinding keybindings keychain keydown kubectl kubernetes kwargs lambda langchain langgraph latency lifecycle lifecycles lint linted linter linters linting linux llm llms localhost localstorage lockfile lockfiles login logins logout lookup lookups lossy macos makefile markdown matcher matchers maven memoize memoized merchantability metadata microservice microservices middleware middlewares minified minify misconfigured mkdir mocha modal modals monorepo monorepos mutex mypy mysql namespace namespaces natively nginx nodejs noop npm npx nullable num numpy oauth objs observability ok okay ollama onboard onboarding opencode openai openapi openid opus orm outfile overfit overfitting param params parallelize parsers pdf performant php pipeline pipelines placeholder placeholders playwright plugin plugins png podman polyfill polyfills popover popup popups postgres postgresql postinstall powershell pre preact prefetch prefill prepend prepended preprocess preprocessing prettier preview previews prisma prod profiler programmatic programmatically prometheus props proxied proxying psql pull py pydantic pypi pytest python pytorch qa queryable quickfix quickstart radix rebase rebased rebasing recurse redis redux refactor refactored refactoring refactorings refactors refetch regex regexes regexp reload reloads render renderer renderers renders repl repo repos repro reproducible reranker resize resized resizer resizing resolver resolvers rest retries retryable retrying reusability rollback rollbacks rollout rollouts rollup rownum rowspan rpc rss runbook runbooks runnable runtime runtimes rust sandboxed sandboxing sanitize sanitizer sanitizers scala schema schemas screenshot screenshots scrollable scrollbar scrollbars sdk sdks selectable selenium semver serde serializable serializer serializers serverless setter setters shader shaders sidebar sidebars signin signup skeleton snackbar snowflake socket sonnet sourcemap sourcemaps spinner splunk sql sqlite sqs src ssh ssl sso stacktrace startup startups stateful stateless stderr stdin stdio stdlib stdout storybook streamable stringify struct structs styleguide stylesheet stylesheets subagent subagents subclass subclasses subcommand subcommands subdirectories subdirectory subdomain subdomains subfolder subfolders submenu submodule submodules subprocess subprocesses subquery subtask subtasks subtree sudo suggester supabase superset svelte svg swagger symlink symlinks sync synced syncing syncs syntax sysadmin systemd tailwind teardown telemetry templated templating tensorflow terraform testable textarea textbox threadsafe throttled throughput timeline timelines timeout timeouts timestamp timestamps todo todos togglable tokenize tokenized tokenizer tokenizers toolbar toolbars toolchain toolchains toolkit tooltip tooltips traceback tracebacks transpile transpiled transpiler triage truthy tsconfig tsx ttl tui tuple tuples typeahead typecheck typechecking typedef typeof typescript ubuntu ui uid unassign unchecked uncomment undefined unescape unicode uninstall unit unix unmount unmounted unmute unparseable unregister unresolved unset unstage unstaged unstructured unsubscribe untracked untyped upsert upstream uptime uri uris url urls usecase usecases useful username usernames utf util utils ux uuid uuids validator validators varchar vars vercel versioned versioning viewport viewports virtualenv vite vitest vpn vscode vue walkthrough wasm webapp webapps webhook webhooks webp webpack webpage webpages website websites websocket websockets webview webviews whitelist whitelisted whitespace wifi wiki wikis wildcard wildcards winget workaround workarounds workflow workflows worktree worktrees wrappers writable wsl xcode xhr xlsx xml yaml yarn yml zod zoom zsh ansi asd asdf autocompletes automations bigquery cleanups colorblind dogfood esbuild fnm gcloud gitleaks glob globs ide ides integrations ish jsonc karpathy lefthook lexed lexer lightbulb maths mise msg namer nemotron noreply nvm oss pnpm rerun reruns rerunning screenful stylus subpath subtype subtypes tdd toolset toolsets touchscreen unarchive unmaintained untick unticked unticking untrusted vsix workspace workspaces yolo`.split(' '),
);

/** What people mean by the slips they make most, where the nearest word is another one. */
const USUAL: Record<string, string[]> = {
  teh: ['the'], hte: ['the'], thier: ['their'], wich: ['which'], whcih: ['which'], taht: ['that'], adn: ['and'], nad: ['and'], waht: ['what'], wnat: ['want'], alot: ['a lot'], infact: ['in fact'], aswell: ['as well'], atleast: ['at least'], incase: ['in case'], eachother: ['each other'], everytime: ['every time'],
  dont: ["don't"], doesnt: ["doesn't"], didnt: ["didn't"], isnt: ["isn't"], wasnt: ["wasn't"], arent: ["aren't"], werent: ["weren't"], cant: ["can't"], couldnt: ["couldn't"], shouldnt: ["shouldn't"], wouldnt: ["wouldn't"], wont: ["won't"], hasnt: ["hasn't"], havent: ["haven't"], hadnt: ["hadn't"], im: ["I'm"], ive: ["I've"], youre: ["you're"], theyre: ["they're"], thats: ["that's"], whats: ["what's"], theres: ["there's"], lets: ["let's"], heres: ["here's"],
  becuase: ['because'], becasue: ['because'], definately: ['definitely'], recieve: ['receive'], seperate: ['separate'], occured: ['occurred'], untill: ['until'], shoud: ['should'], coud: ['could'], woud: ['would'], wiht: ['with'], tje: ['the'], pls: ['please'], thx: ['thanks'],
};
/** Right as they are to the dictionary, or left alone here: chat shorthand. */
const SHORTHAND = new Set(['pls', 'plz', 'thx', 'btw', 'imo', 'imho', 'asap', 'fyi', 'afaik', 'aka', 'etc', 'eg', 'ie', 'vs', 'hey', 'hmm', 'yeah', 'yep', 'nope', 'gonna', 'wanna', 'cuz', 'lol', 'tbh', 'idk', 'wip', 'lgtm', 'nit', 'nits', 'eta', 'eod', 'tldr', 'wont', 'cant', 'lets']);

/** Whether a word is fine, given the dictionary. */
export function isRight(word: string, inDictionary: (w: string) => boolean): boolean {
  const w = word.replace(/’/g, "'");
  const low = w.toLowerCase();
  if (SHORTHAND.has(low) || WORK_WORDS.has(low)) return true;
  if (inDictionary(w) || inDictionary(low)) return true;
  // monday, english: right but for the capital, which is not worth a line.
  if (inDictionary(low[0].toUpperCase() + low.slice(1))) return true;
  if (low.endsWith("'s") && isRight(low.slice(0, -2), inDictionary)) return true;
  // The plural or a form of a word of this work: refactorers, webhooks'.
  for (const end of ['s', 'es', 'ed', 'd', 'er', 'ing']) if (low.endsWith(end) && WORK_WORDS.has(low.slice(0, -end.length))) return true;
  return americanForms(low).some(inDictionary);
}

const swapped = (a: string, b: string): boolean => {
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  return i < a.length - 1 && a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2);
};

/** At most `max` fixes, the likeliest first, written like the word (a capital stays). */
export function bestFixes(word: string, suggested: readonly string[], inDictionary: (w: string) => boolean, max = 4): string[] {
  const low = word.toLowerCase().replace(/’/g, "'");
  const score = (s: string, i: number): number => {
    const t = s.toLowerCase();
    if (swapped(low, t)) return -30 + i;
    // One letter missing, then one too many: slips of the finger, before another letter in its place.
    if (near(low, t)) return (t.length > low.length ? -20 : t.length < low.length ? -12 : -6) + i + (t[0] === low[0] ? 0 : 8);
    return i + (t[0] === low[0] ? 0 : 12) + Math.abs(t.length - low.length) * 2 + (/[^a-z']/.test(t) ? 6 : 0);
  };
  const own = [...WORK_WORDS].filter((w) => Math.abs(w.length - low.length) <= 1 && w[0] === low[0] && w.length > 4 && near(low, w));
  const list = [...(USUAL[low] ?? []), ...[...new Set([...own, ...suggested])].map((s, i) => [s, score(s, i)] as const).sort((a, b) => a[1] - b[1]).map(([s]) => s)];
  const capital = /^[A-Z]/.test(word);
  const out: string[] = [];
  for (const s of list) {
    const fix = capital ? s[0].toUpperCase() + s.slice(1) : s;
    // A suggestion with a capital for a word without one is a name: only when nothing else is left.
    if (fix.toLowerCase() === low || out.includes(fix) || (!capital && /^[A-Z]/.test(fix) && !USUAL[low] && list.some((x) => /^[a-z]/.test(x)))) continue;
    if (!/ /.test(s) && !WORK_WORDS.has(s) && !USUAL[low]?.includes(s) && !inDictionary(s)) continue;
    out.push(fix);
    if (out.length === max) break;
  }
  return out;
}

/** One edit apart: a letter more, less, changed, or two swapped. */
function near(a: string, b: string): boolean {
  if (swapped(a, b)) return true;
  const [s, l] = a.length <= b.length ? [a, b] : [b, a];
  if (l.length - s.length > 1) return false;
  let i = 0;
  while (i < s.length && s[i] === l[i]) i++;
  return s.length === l.length ? s.slice(i + 1) === l.slice(i + 1) : s.slice(i) === l.slice(i + 1);
}

/**
 * Whether the words are English enough to be judged. In another language nearly every word would
 * be wrong, so nothing is marked at all.
 */
export function looksEnglish(checked: number, wrong: number): boolean {
  return wrong === 0 || (checked < 4 ? wrong <= 1 : wrong / checked <= 0.4);
}
