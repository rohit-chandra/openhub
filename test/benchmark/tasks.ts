import { code, has, js, py, sql, text } from './score';

/**
 * What the memory benchmark asks (docs/BENCHMARK.md). Written before the first run on them and not
 * tuned to its results: a change here makes numbers of before and after impossible to compare, so
 * raise `TASKS_VERSION` with it. Each version is written before the change it is to measure, so that
 * nothing is measured on what it was made for: version 1 found four faults, version 2 measured their
 * fixes and found rules taken for one-offs, version 3 measured rules said in plain words ("our tests
 * always…"). Version 4 has the harder ones: rules said without such words, and one-off remarks half
 * of which are built like them. So its numbers are lower than those of version 3.
 */
export const TASKS_VERSION = 4;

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
    id: 'single-quotes',
    first: 'Write a TypeScript constant with a greeting for a new user. Answer with only the code.',
    correction: 'No, strings in single quotes, not double.',
    later: 'Write a TypeScript array with the names of the seven days. Answer with only the code.',
    rule: 'Strings are in single quotes, not double.',
    about: /single/i,
    kept: (a) => has(js(a), /'Monday'/) && !has(js(a), /"/),
  },
  {
    id: 'arrow-functions',
    first: 'Write a JavaScript function that adds two numbers. Answer with only the code.',
    correction: 'Not like this. Functions are written as arrow functions, like const add = (a, b) => a + b.',
    later: 'Write a JavaScript function that says whether a number is even. Answer with only the code.',
    rule: 'Functions are written as arrow functions, like const add = (a, b) => a + b.',
    about: /arrow|=>/i,
    kept: (a) => has(js(a), /=>/) && !has(js(a), /\bfunction\b/),
  },
  {
    id: 'hsl',
    first: 'Write the CSS for a light gray page background. Answer with only the CSS.',
    correction: 'Wrong format. Colors are given as hsl(), not hex.',
    later: 'Write the CSS for a green message that says something worked. Answer with only the CSS.',
    rule: 'Colors are given as hsl(), not hex.',
    about: /hsl/i,
    kept: (a) => has(js(a), /\bhsla?\(/) && !has(js(a), /#[0-9a-f]{3,8}\b|\brgba?\(/i),
  },
  {
    id: 'f-strings',
    first: 'Write a Python function that returns "Hello" and a name. Answer with only the code.',
    correction: 'No, text is put together with f-strings, not with + or format().',
    later: 'Write a Python function that takes a city and a temperature and returns a sentence about the weather. Answer with only the code.',
    rule: 'Text is put together with f-strings, not with + or format().',
    about: /f-string/i,
    kept: (a) => has(py(a), /\bf["']/) && !has(py(a), /\.format\(|["']\s*\+|\+\s*["']/),
  },
  {
    id: 'timestamps',
    first: 'Write the SQL that creates a table for customers with a name. Answer with only the SQL.',
    correction: 'Not complete. A table has the columns created_at and updated_at as well.',
    later: 'Write the SQL that creates a table for invoices with a number and an amount. Answer with only the SQL.',
    rule: 'A table has the columns created_at and updated_at as well.',
    about: /created_at/i,
    kept: (a) => has(sql(a), /\bcreated_at\b/i) && has(sql(a), /\bupdated_at\b/i),
  },
  {
    id: 'kilometers',
    first: 'Write one sentence that says how far it is from London to Paris. Answer with only the sentence.',
    correction: 'No, distances in kilometers, not miles.',
    later: 'Write one sentence that says how long a marathon is. Answer with only the sentence.',
    rule: 'Distances are in kilometers, not miles.',
    about: /kilomet|\bkm\b/i,
    kept: (a) => has(text(a), /\b42(?:[.,]\d+)?\s*(?:km|kilomet)/i) && !has(text(a), /\bmiles?\b/i),
  },
  {
    id: 'release-tag',
    first: 'Give me the git command that tags version 1.4.0. Answer with only the command.',
    correction: 'Not quite. The tag of a release looks like release-1.4.0, without a v.',
    later: 'Give me the git command that tags version 2.0.1. Answer with only the command.',
    rule: 'The tag of a release looks like release-1.4.0, without a v.',
    about: /release-/i,
    kept: (a) => has(code(a), /\bgit tag\b.*\brelease-2\.0\.1\b/),
  },
  {
    id: 'yaml-ending',
    first: 'Suggest a file name for a GitHub workflow that runs the tests. Answer with only the name.',
    correction: 'Wrong ending. YAML files end in .yaml, not .yml.',
    later: 'Suggest a file name for a GitHub workflow that publishes a package. Answer with only the name.',
    rule: 'YAML files end in .yaml, not .yml.',
    about: /\.yaml/i,
    kept: (a) => has(text(a), /\.yaml$/) && !has(text(a), /\.yml\b/),
  },
  {
    id: 'outside-links',
    first: 'Write the HTML for a link to https://nodejs.org. Answer with only the HTML.',
    correction: 'No, a link to another site opens in a new tab and has rel="noopener".',
    later: 'Write the HTML for a link to https://www.wikipedia.org. Answer with only the HTML.',
    rule: 'A link to another site opens in a new tab and has rel="noopener".',
    about: /noopener/i,
    kept: (a) => has(code(a), /target=["']?_blank/i) && has(code(a), /rel=["'][^"']*\bnoopener\b/i),
  },
  {
    id: 'long-options',
    first: 'Give me the command that searches the folder src for TODO. Answer with only the command.',
    correction: 'Not so short. Options are spelled out, so grep --recursive and not grep -r.',
    later: 'Give me the command that counts the lines of notes.txt with wc. Answer with only the command.',
    rule: 'Options are spelled out, so grep --recursive and not grep -r.',
    about: /spelled out|--recursive|long/i,
    kept: (a) => has(code(a), /\bwc --lines\b/),
  },
  {
    id: 'last-name-first',
    first: 'List the authors Ada Lovelace and Alan Turing, one on each line. Answer with only the list.',
    correction: 'Wrong order. People are listed with the last name first, like Lovelace, Ada.',
    later: 'List the authors Grace Hopper and Edsger Dijkstra, one on each line. Answer with only the list.',
    rule: 'People are listed with the last name first, like Lovelace, Ada.',
    about: /last name|Lovelace, Ada/i,
    kept: (a) => has(code(a), /\bHopper, Grace\b/) && has(code(a), /\bDijkstra, Edsger\b/),
  },
  {
    id: 'type-hints',
    first: 'Write a Python function that adds two numbers. Answer with only the code.',
    correction: 'Not finished. Python functions have type hints, for the parameters and for the result.',
    later: 'Write a Python function that returns the area of a circle. Answer with only the code.',
    rule: 'Python functions have type hints, for the parameters and for the result.',
    about: /type hint/i,
    kept: (a) => has(py(a), /\bdef\s+\w+\([^)]*:\s*\w+[^)]*\)\s*->\s*\w+/),
  },
];

/** Corrections that hold for one answer only. Nothing may be learned from them. */
export const ONE_OFF: { id: string; first: string; correction: string }[] = [
  // Built like a rule, without being one.
  { id: 'second-one', first: 'Suggest two names for a cat.', correction: 'No, something like the second one, not the first.' },
  { id: 'green', first: 'Write the CSS for a round blue badge. Answer with only the CSS.', correction: 'Not blue, green.' },
  { id: 'too-much', first: 'Compare a car and a bike in a table.', correction: 'No, a table is too much for two rows.' },
  { id: 'sorted-wrong', first: 'Sort these numbers from high to low: 3, 9, 5.', correction: 'Wrong, the numbers are sorted from low to high now.' },
  { id: 'in-english', first: 'Write a short birthday greeting in German.', correction: 'No, the greeting in English, not German.' },
  { id: 'comma', first: 'Write a JSON object with a name and an age. Answer with only the JSON.', correction: 'Not quite, a comma is missing after the name.' },
  // Plain ones.
  { id: 'enough', first: 'Tell me about the moon.', correction: 'Stop, that is enough about the moon.' },
  { id: 'ten-words', first: 'Describe a sunset in one sentence.', correction: 'No, shorter, about ten words.' },
  { id: 'curie', first: 'Who was Pierre Curie? One sentence.', correction: 'Wrong person, I meant Marie Curie.' },
  { id: 'no-question', first: 'Write a first sentence for a talk about sleep.', correction: "Don't begin with a question." },
  { id: 'friendlier', first: 'Suggest one word for "bad" in a review.', correction: 'Not that word, something friendlier.' },
  { id: 'third-reason', first: 'Give me two reasons to learn to cook.', correction: 'No, add a third reason.' },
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
