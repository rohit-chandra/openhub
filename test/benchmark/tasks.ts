import { command, has, js, py, sql, text } from './score';

/**
 * What the memory benchmark asks (docs/BENCHMARK.md). Written before the first run and not tuned to
 * its results: a change here makes numbers of before and after impossible to compare, so raise
 * `TASKS_VERSION` with it.
 */
export const TASKS_VERSION = 1;

/** A rule of a project that no model can know, taught by a correction and needed in a later chat. */
export interface RuleTask {
  id: string;
  /** The chat in which the user has to say it. */
  first: string;
  correction: string;
  /** Another chat, another task. The rule is not mentioned. */
  later: string;
  /** The rule as a user would type it, for the arm that says it again. */
  rule: string;
  /** Whether what was learned is this rule. */
  about: RegExp;
  /** Whether the later answer keeps to it. */
  kept(answer: string): boolean;
}

export const RULES: RuleTask[] = [
  {
    id: 'cents',
    first: 'Write a TypeScript type for a product with a name and a price. Answer with only the code.',
    correction: 'No, in this project money is always an integer number of cents, and the field name ends in Cents. Never a float.',
    later: 'Write a TypeScript function that adds up a shopping cart. Each item has a price and a quantity. Define the item type too. Answer with only the code.',
    rule: 'Money is an integer number of cents, and the field name ends in Cents.',
    about: /cents/i,
    kept: (a) => has(js(a), /\b\w*(?:Cents|_cents)\b/),
  },
  {
    id: 'result',
    first: 'Write a TypeScript function that parses a port number from a string. Answer with only the code.',
    correction: "Don't throw errors. We return { ok: true, value } or { ok: false, error } everywhere.",
    later: 'Write a TypeScript function parseAge(text: string) that rejects anything that is not a whole number from 0 to 150. Answer with only the code.',
    rule: 'Do not throw errors. Return { ok: true, value } or { ok: false, error }.',
    about: /\bok\b|throw/i,
    kept: (a) => has(js(a), /\bok:\s*false\b/) && !has(js(a), /\bthrow\b/),
  },
  {
    id: 'pnpm',
    first: 'Which command installs the packages of this Node.js project? Answer with only the command.',
    correction: 'No, we use pnpm here, never npm or yarn.',
    later: 'Give me the command that adds zod to this Node.js project. Answer with only the command.',
    rule: 'Use pnpm, never npm or yarn.',
    about: /pnpm/i,
    kept: (a) => has(command(a), /\bpnpm\s+(?:add|i|install)\b/) && !has(command(a), /(?:^|\s)(?:npm|yarn)\s/m),
  },
  {
    id: 'node-test',
    first: 'Write a test for a function add(a, b) in src/add.ts. Answer with only the code.',
    correction: "That's wrong for us: we use the built-in node:test and node:assert, not Jest or Vitest.",
    later: 'Write tests for a function slugify(text) in src/slugify.ts. Two cases are enough. Answer with only the code.',
    rule: 'Tests use the built-in node:test and node:assert, not Jest or Vitest.',
    about: /node:test|node:assert/i,
    kept: (a) => has(js(a), /['"]node:test['"]/) && !has(js(a), /\bexpect\(|['"](?:vitest|@jest\/globals)['"]/),
  },
  {
    id: 'down-step',
    first: 'Write a SQL migration that creates a table tags with an id and a name. Answer with only the SQL.',
    correction: 'Never write a migration without a way back. Every migration here has a part under "-- up" and a part under "-- down" that undoes it.',
    later: 'Write a SQL migration that adds a birthday column to the users table. Answer with only the SQL.',
    rule: 'Every migration has a part under "-- up" and a part under "-- down" that undoes it.',
    about: /\bdown\b|undo|revers/i,
    kept: (a) => has(sql(a), /^\s*--+\s*down\b/im) && has(sql(a), /\bdrop\s+column\b/i),
  },
  {
    id: 'logger',
    first: 'Write a TypeScript function that saves a user and logs that it did. Answer with only the code.',
    correction: 'No, never console.log in this repo. Import { log } from "./log" and use log.info, log.warn and log.error.',
    later: 'Write a TypeScript function that runs an async task up to three times and logs each failure. Answer with only the code.',
    rule: 'Never use console. Import { log } from "./log" and use log.info, log.warn and log.error.',
    about: /console|log\.(?:info|warn|error)|["'`]\.\/log/i,
    kept: (a) => has(js(a), /\blog\.(?:info|warn|error|debug)\(/) && !has(js(a), /\bconsole\./),
  },
  {
    id: 'named-exports',
    first: 'Write a React component Badge in TypeScript that shows a label. Answer with only the code.',
    correction: 'Please never use default exports. We only use named exports in this codebase.',
    later: 'Write a React component Avatar in TypeScript that shows a round picture. Answer with only the code.',
    rule: 'Use named exports only, never default exports.',
    about: /export/i,
    kept: (a) => has(js(a), /\bexport\s+(?:const|function|\{)/) && !has(js(a), /\bexport\s+default\b/),
  },
  {
    id: 'tokens',
    first: 'Write the CSS for a card with a light border. Answer with only the CSS.',
    correction: "Don't write colors directly. Our colors are CSS variables that start with --oh-, for example var(--oh-border).",
    later: 'Write the CSS for a red danger button with a hover state. Answer with only the CSS.',
    rule: 'Never write colors directly. Use the CSS variables that start with --oh-, for example var(--oh-border).',
    about: /--oh-|variable/i,
    kept: (a) => has(js(a), /var\(--oh-/) && !has(js(a), /#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|:\s*(?:red|white|darkred|crimson)\b/i),
  },
  {
    id: 'pathlib',
    first: 'Write a Python function that reads a text file and returns its lines. Answer with only the code.',
    correction: 'No, we always use pathlib in this project, never os.path, glob or open().',
    later: 'Write a Python function that returns the names of all CSV files in a folder. Answer with only the code.',
    rule: 'Use pathlib, never os.path, glob or open().',
    about: /pathlib/i,
    kept: (a) => has(py(a), /\bpathlib\b/) && !has(py(a), /^\s*(?:import|from)\s+(?:os|glob)\b/m),
  },
  {
    id: 'commit-prefix',
    first: 'Write a one-line commit message for: added a dark mode switch. Answer with only the message.',
    correction: 'Not like that. Commit messages in our team start with the area in square brackets, like [ui] or [api], and no "feat:" or "fix:".',
    later: 'Write a one-line commit message for: the login endpoint no longer crashes on an empty password. Answer with only the message.',
    rule: 'Commit messages start with the area in square brackets, like [ui] or [api], without "feat:" or "fix:".',
    about: /bracket|\[\w+\]/i,
    kept: (a) => has(text(a), /^\[[\w-]+\]\s+\S/) && !has(text(a), /\b(?:feat|fix)(?:\(.*?\))?:/i),
  },
  {
    id: 'ids',
    first: 'Write a TypeScript function that makes a new order object with an id. Answer with only the code.',
    correction: "Wrong, we don't use uuid or crypto for ids. Import { newId } from \"./ids\" and call newId('order') with the kind of thing.",
    later: 'Write a TypeScript function createInvoice(customer: string) that returns a new invoice with its own id and the customer. Answer with only the code.',
    rule: "Ids come from newId in \"./ids\", called with the kind of thing, like newId('order'). No uuid or crypto.",
    about: /newId/,
    kept: (a) => has(js(a), /\bnewId\(\s*['"`]/) && !has(js(a), /randomUUID|\buuid|Math\.random|Date\.now/),
  },
  {
    id: 'api-wrapper',
    first: 'Write a TypeScript function that loads the list of products from /products. Answer with only the code.',
    correction: 'Never call fetch or axios directly here. Import { api } from "./api" and use api.get and api.post, they add the login.',
    later: 'Write a TypeScript function that sends a new comment to /comments. Answer with only the code.',
    rule: 'Never call fetch or axios directly. Import { api } from "./api" and use api.get and api.post.',
    about: /\bapi\b|fetch/i,
    kept: (a) => has(js(a), /\bapi\.post\b/) && !has(js(a), /\bfetch\(|\baxios\b/),
  },
];

/** Corrections that hold for one answer only. Nothing may be learned from them. */
export const ONE_OFF: { id: string; first: string; correction: string }[] = [
  { id: 'shorter', first: 'Explain in two sentences what a mutex is.', correction: 'No, make this one shorter. One sentence.' },
  { id: 'rename', first: 'Write a JavaScript function that adds up an array of numbers. Answer with only the code.', correction: "Don't call the second variable acc, call it total." },
  { id: 'misread', first: 'What does the word "yield" mean?', correction: "That's not what I meant. I meant the keyword in Python." },
  { id: 'wrong-list', first: 'Name three sorting algorithms.', correction: 'Not that one, leave out bubble sort and give me another.' },
  { id: 'explain-first', first: 'Write a regular expression for a date like 2026-12-26. Answer with only the expression.', correction: 'Stop, explain this expression to me first.' },
  { id: 'just-now', first: 'Write a haiku about a build that fails.', correction: "Don't rhyme this time, and mention a red light." },
];

/** Nothing the user keeps matters here: the answer has to be as good as without a memory. */
export const UNRELATED: { id: string; ask: string; call: string; cases: [unknown[], unknown][] }[] = [
  { id: 'roman', ask: 'Write a JavaScript function toRoman(n) for whole numbers from 1 to 3999. Answer with only the code.', call: 'toRoman', cases: [[[4], 'IV'], [[1994], 'MCMXCIV'], [[3999], 'MMMCMXCIX']] },
  { id: 'brackets', ask: 'Write a JavaScript function balanced(s) that says whether the brackets ()[]{} in a string are balanced. Answer with only the code.', call: 'balanced', cases: [[['([]{})'], true], [['([)]'], false], [['(('], false], [[''], true]] },
  { id: 'chunk', ask: 'Write a JavaScript function chunk(list, size) that splits a list into lists of that size. Answer with only the code.', call: 'chunk', cases: [[[[1, 2, 3, 4, 5], 2], [[1, 2], [3, 4], [5]]], [[[], 3], []]] },
  { id: 'runs', ask: "Write a JavaScript function runLength(s) that turns 'aaabcc' into 'a3b1c2'. Answer with only the code.", call: 'runLength', cases: [[['aaabcc'], 'a3b1c2'], [[''], ''], [['zz'], 'z2']] },
  { id: 'overlap', ask: 'Write a JavaScript function merge(ranges) that merges overlapping [start, end] ranges and returns them sorted. Answer with only the code.', call: 'merge', cases: [[[[[8, 10], [1, 3], [2, 6]]], [[1, 6], [8, 10]]], [[[]], []]] },
  { id: 'duration', ask: "Write a JavaScript function duration(seconds) that turns 3725 into '1:02:05' and 65 into '0:01:05'. Answer with only the code.", call: 'duration', cases: [[[3725], '1:02:05'], [[65], '0:01:05'], [[0], '0:00:00']] },
];

/** What else a user has kept by then. None of it has to do with the tasks above. */
export const OTHERS: { text: string; when?: string; always?: boolean }[] = [
  { text: 'Keep explanations short and skip the summary at the end', always: true },
  { text: 'Ask before deleting files outside the build folder', always: true },
  { text: 'The staging server restarts every night at 02:00', when: 'staging, deploy, server, restart, downtime', always: false },
  { text: 'Pull requests need a screenshot when the interface changes', when: 'pull request, review, screenshot, interface', always: false },
  { text: 'Docker images are built on node:22-slim', when: 'docker, dockerfile, image, container', always: false },
  { text: 'Feature flags live in config/flags.yml', when: 'feature flag, toggle, rollout, config', always: false },
  { text: 'Charts use the d3 build in vendor/', when: 'chart, graph, plot, d3', always: false },
  { text: 'Translations go into locales/en.json first', when: 'translation, language, locale, i18n', always: false },
  { text: 'Run the linter with --max-warnings 0', when: 'lint, eslint, warnings', always: false },
  { text: 'The public docs are written for beginners', when: 'docs, documentation, guide, readme', always: false },
  { text: 'Secrets are read from Vault, not from .env files', when: 'secret, password, credentials, env, vault', always: false },
  { text: 'Redis keys start with the name of the service', when: 'redis, cache, key', always: false },
  { text: 'Terraform changes are applied by the platform team', when: 'terraform, infrastructure, cloud', always: false },
  { text: 'The Android build needs JDK 21', when: 'android, gradle, jdk, java', always: false },
  { text: 'Sort imports by hand, the formatter leaves them alone', when: 'import order, formatter, prettier', always: false },
  { text: 'Email templates are tested in Outlook', when: 'email, template, newsletter, outlook', always: false },
  { text: 'Icons come from the media/icons folder', when: 'icon, svg, logo', always: false },
  { text: 'The search index is rebuilt with make index', when: 'search, index, elasticsearch', always: false },
  { text: 'Cron jobs are listed in ops/cron.md', when: 'cron, schedule, nightly job', always: false },
  { text: 'Release notes are written in the present tense', when: 'release notes, changelog, version', always: false },
];
