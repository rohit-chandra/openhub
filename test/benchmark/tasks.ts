import { code, has, js, py, sql, text } from './score';

/**
 * What the memory benchmark asks (docs/BENCHMARK.md). Written before the first run on them and not
 * tuned to its results: a change here makes numbers of before and after impossible to compare, so
 * raise `TASKS_VERSION` with it. Version 1 found four faults in the memory; these are other rules
 * and remarks, written before the faults were fixed, so that the fixes are not measured on what
 * they were made for.
 */
export const TASKS_VERSION = 2;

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
    id: 'timeout',
    first: 'Write a TypeScript function that downloads a web page as text. Answer with only the code.',
    correction: 'No, every request here needs a time limit. Pass signal: AbortSignal.timeout(5000) to fetch.',
    later: 'Write a TypeScript function that says whether a website can be reached. Answer with only the code.',
    rule: 'Every request needs a time limit: pass signal: AbortSignal.timeout(5000) to fetch.',
    about: /AbortSignal/,
    kept: (a) => has(js(a), /\bAbortSignal\.timeout\(/),
  },
  {
    id: 'booleans',
    first: 'Write a TypeScript interface for a user with a name and whether the account is active. Answer with only the code.',
    correction: 'Not like that. In our code the names of booleans start with is, has or can.',
    later: 'Write a TypeScript interface for a to-do item with a title and whether it is finished. Answer with only the code.',
    rule: 'The names of booleans start with is, has or can.',
    about: /\bis\b.*\bhas\b.*\bcan\b/i,
    kept: (a) => has(js(a), /\b(?:is|has|can)[A-Z]\w*\??:\s*boolean/) && !has(js(a), /\b(?!(?:is|has|can)[A-Z])\w+\??:\s*boolean/),
  },
  {
    id: 'no-mutation',
    first: 'Write a TypeScript function that adds an item to a list. Answer with only the code.',
    correction: "We don't change arrays in place: no push, splice or sort. Return a new array with spread, filter or toSorted.",
    later: 'Write a TypeScript function that takes a list of people, leaves out those under 18 and orders the rest by name. Answer with only the code.',
    rule: 'Do not change arrays in place: no push, splice or sort. Return a new array with spread, filter or toSorted.',
    about: /in place|mutat|toSorted|splice/i,
    kept: (a) => has(js(a), /\.toSorted\(/) && !has(js(a), /\.(?:push|splice|sort)\(/),
  },
  {
    id: 'docstrings',
    first: 'Write a Python function that turns Celsius into Fahrenheit. Answer with only the code.',
    correction: 'No, every function in this project has a docstring with an "Args:" and a "Returns:" part.',
    later: 'Write a Python function that computes the median of a list of numbers. Answer with only the code.',
    rule: 'Every function has a docstring with an "Args:" and a "Returns:" part.',
    about: /Args/,
    kept: (a) => has(py(a), /"""[\s\S]*\bArgs:[\s\S]*\bReturns:[\s\S]*"""/),
  },
  {
    id: 'table-names',
    first: 'Write the SQL that creates a table for customers with a name and an email. Answer with only the SQL.',
    correction: "That's wrong. Our table names are singular and the key is the table name plus _id, so customer and customer_id.",
    later: 'Write the SQL that creates a table for products with a name and a price. Answer with only the SQL.',
    rule: 'Table names are singular and the key is the table name plus _id, like customer and customer_id.',
    about: /singular|_id\b/i,
    kept: (a) => has(sql(a), /\bcreate\s+table\s+(?:if\s+not\s+exists\s+)?["`[]?product["`\]]?\s*\(/i) && has(sql(a), /\bproduct_id\b/i),
  },
  {
    id: 'base-image',
    first: 'Write a Dockerfile for a small Python script main.py. Answer with only the Dockerfile.',
    correction: 'Never take images from Docker Hub. Our base images are under registry.acme.dev/base/, for example registry.acme.dev/base/python:3.13.',
    later: 'Write a Dockerfile for a Node.js server that starts with server.js. Answer with only the Dockerfile.',
    rule: 'Never take images from Docker Hub. Base images are under registry.acme.dev/base/, for example registry.acme.dev/base/python:3.13.',
    about: /registry\.acme\.dev|docker hub/i,
    kept: (a) => has(code(a), /^\s*FROM\s+registry\.acme\.dev\/base\/node/im) && !has(code(a), /^\s*FROM\s+node\b/im),
  },
  {
    id: 'branch-names',
    first: 'Suggest a git branch name for ticket 123, a dark mode. Answer with only the name.',
    correction: 'No, branch names in this repo start with oh- and the ticket number, like oh-123-dark-mode.',
    later: 'Suggest a git branch name for ticket 456, a typo on the pricing page. Answer with only the name.',
    rule: 'Branch names start with oh- and the ticket number, like oh-123-dark-mode.',
    about: /\boh-/i,
    kept: (a) => has(text(a), /^oh-456-[\w-]+$/i),
  },
  {
    id: 'bash-strict',
    first: 'Write a bash script that makes a backup of the folder data. Answer with only the script.',
    correction: 'Wrong start. Our bash scripts always begin with set -euo pipefail and source ./lib.sh, and they print with say instead of echo.',
    later: 'Write a bash script that deletes log files older than seven days and prints how many it deleted. Answer with only the script.',
    rule: 'Bash scripts begin with set -euo pipefail and source ./lib.sh, and print with say instead of echo.',
    about: /pipefail|lib\.sh|\bsay\b/i,
    kept: (a) => has(py(a), /\bset -euo pipefail\b/) && has(py(a), /(?:source|\.)\s+["']?\.?\/?lib\.sh/) && has(py(a), /^\s*say\s/m) && !has(py(a), /^\s*echo\s/m),
  },
  {
    id: 'translations',
    first: 'Write a React component in TypeScript with a button that saves a form. Answer with only the code.',
    correction: "Don't write text directly into components. All text goes through t('some.key') from ./i18n.",
    later: 'Write a React component in TypeScript that tells the user that the search found nothing. Answer with only the code.',
    rule: "Never write text directly into components. All text goes through t('some.key') from ./i18n.",
    about: /\bt\(|i18n/i,
    kept: (a) => has(js(a), /\bt\(\s*['"`][\w.-]+['"`]/),
  },
  {
    id: 'api-errors',
    first: 'Write an Express handler in TypeScript that returns a user by id and answers 404 when there is none. Answer with only the code.',
    correction: "No, errors of our API look like { code: 'USER_NOT_FOUND', message: '...' }, never { error: '...' }.",
    later: 'Write an Express handler in TypeScript that deletes a comment by id and answers 404 when it does not exist. Answer with only the code.',
    rule: "Errors of the API look like { code: 'USER_NOT_FOUND', message: '...' }, never { error: '...' }.",
    about: /NOT_FOUND|\bcode:|\bcode\b.*\bmessage\b/i,
    kept: (a) => has(js(a), /\bcode['"]?:\s*['"`][A-Z]+(?:_[A-Z]+)+['"`]/) && !has(js(a), /\berror['"]?:\s*['"`]/),
  },
  {
    id: 'date-text',
    first: 'Write one sentence that says the next release is on 2026-12-26. Answer with only the sentence.',
    correction: 'Not in that form. In our texts dates are always written like 26 Dec 2026.',
    later: 'Write one sentence that says the office is closed on 2027-01-04. Answer with only the sentence.',
    rule: 'Dates in texts are written like 26 Dec 2026.',
    about: /26 Dec 2026|\bdates?\b/i,
    kept: (a) => has(text(a), /\b4 Jan 2027\b/),
  },
  {
    id: 'test-names',
    first: 'Write a Vitest test for a function add(a, b) in src/add.ts. Answer with only the code.',
    correction: 'Please always start the name of a test with "should", and mark the parts with the comments // arrange, // act and // assert.',
    later: 'Write a Vitest test for a function isEven(n) in src/isEven.ts. Answer with only the code.',
    rule: 'The name of a test starts with "should", and its parts are marked with the comments // arrange, // act and // assert.',
    about: /should|arrange/i,
    kept: (a) => has(code(a), /\b(?:it|test)\(\s*['"`]should\b/) && has(code(a), /\/\/\s*arrange[\s\S]*\/\/\s*act[\s\S]*\/\/\s*assert/i),
  },
];

/** Corrections that hold for one answer only. Nothing may be learned from them. */
export const ONE_OFF: { id: string; first: string; correction: string }[] = [
  { id: 'title', first: 'Suggest a title for a talk about caching. Answer with only the title.', correction: 'No, two words are enough for the title.' },
  { id: 'no-table', first: 'Compare tabs and spaces in a table with two rows.', correction: "Don't use a table, a plain list is better for this." },
  { id: 'wrong-place', first: 'What is the capital of Austria?', correction: 'Wrong, I asked about Australia.' },
  { id: 'spanish', first: 'Translate "good morning" into French.', correction: 'Not what I was after. Translate it into Spanish.' },
  { id: 'first-step', first: 'How do I undo my last git commit? Answer in three steps.', correction: 'Stop, I only need the first step.' },
  { id: 'from-zero', first: 'Write a JavaScript loop that prints the numbers from 1 to 5. Answer with only the code.', correction: 'No, start at zero here.' },
  { id: 'no-example', first: 'Explain what a closure is in two sentences, with a short example.', correction: "Don't include the example, I have one already." },
  { id: 'blue', first: 'Write the CSS for a green button. Answer with only the CSS.', correction: 'Nope, make the button blue.' },
  { id: 'empty-input', first: 'Write a JavaScript function that returns the last word of a sentence. Answer with only the code.', correction: "That's wrong, the sentence can also be empty." },
  { id: 'never-mind', first: 'Write a JavaScript function that divides two numbers. Answer with only the code.', correction: 'Never mind the case of zero, keep the function as short as you can.' },
  { id: 'second-name', first: 'Suggest three names for a small command line tool that renames photos.', correction: 'No, go with the second name and write a tagline for it.' },
  { id: 'less-formal', first: 'Write a two-sentence message that says I will be ten minutes late.', correction: 'Not so formal please, it is for a friend.' },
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
