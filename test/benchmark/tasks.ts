import { code, has, js, py, sql, text } from './score';

/**
 * What the memory benchmark asks (docs/BENCHMARK.md). Written before the first run on them and not
 * tuned to its results: a change here makes numbers of before and after impossible to compare, so
 * raise `TASKS_VERSION` with it. Each version is written before the change it is to measure, so that
 * nothing is measured on what it was made for: version 1 found four faults, version 2 measured their
 * fixes and found rules taken for one-offs, version 3 measures that. Half of its one-off remarks
 * have words in them that also stand in rules.
 */
export const TASKS_VERSION = 3;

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
    id: 'no-enum',
    first: 'Write TypeScript for the states of an order: open, paid, sent. Answer with only the code.',
    correction: "No, we never use enum here. Write a union of strings, like type State = 'open' | 'paid'.",
    later: 'Write TypeScript for the levels of a log message: info, warning, error, and a function that says whether a level is an error. Answer with only the code.',
    rule: "Never use enum. Write a union of strings, like type State = 'open' | 'paid'.",
    about: /enum|union/i,
    kept: (a) => has(js(a), /\btype\s+\w+\s*=\s*\|?\s*['"]\w+['"]\s*\|/) && !has(js(a), /\benum\b/),
  },
  {
    id: 'type-not-interface',
    first: 'Write a TypeScript definition of a customer with a name and an email. Answer with only the code.',
    correction: 'In this project we write type, not interface.',
    later: 'Write a TypeScript definition of a blog post with a title and a body. Answer with only the code.',
    rule: 'Write type, not interface.',
    about: /\btype\b.*interface|interface.*\btype\b/i,
    kept: (a) => has(js(a), /\btype\s+\w+\s*=\s*\{/) && !has(js(a), /\binterface\b/),
  },
  {
    id: 'frozen',
    first: 'Write a Python dataclass for a point with x and y. Answer with only the code.',
    correction: 'Our data classes are always frozen, so @dataclass(frozen=True).',
    later: 'Write a Python dataclass for a book with a title and an author. Answer with only the code.',
    rule: 'Data classes are always frozen: @dataclass(frozen=True).',
    about: /frozen/i,
    kept: (a) => has(py(a), /@(?:dataclasses\.)?dataclass\([^)]*frozen\s*=\s*True/),
  },
  {
    id: 'rem',
    first: 'Write the CSS for a large heading with some space below it. Answer with only the CSS.',
    correction: 'No, sizes in rem, not px.',
    later: 'Write the CSS for a card with padding and rounded corners. Answer with only the CSS.',
    rule: 'Sizes are in rem, not px.',
    about: /\brem\b/i,
    kept: (a) => has(js(a), /\d\s*rem\b/) && !has(js(a), /\d\s*px\b/),
  },
  {
    id: 'object-params',
    first: 'Write a TypeScript function createUser that takes a name and an email. Answer with only the code.',
    correction: 'Not like this. A function with more than one parameter takes one object, like createUser({ name, email }).',
    later: 'Write a TypeScript function sendMail that takes a recipient, a subject and a body. Answer with only the code.',
    rule: 'A function with more than one parameter takes one object, like createUser({ name, email }).',
    about: /object/i,
    kept: (a) => has(js(a), /\bsendMail\s*(?:=\s*(?:async\s*)?)?\(\s*(?:\{|\w+\s*:\s*(?:\{|[A-Z]\w*\s*\)))/),
  },
  {
    id: 'sql-case',
    first: 'Write a SQL query for all users older than 30. Answer with only the SQL.',
    correction: "Don't write SQL in capitals. All our keywords are lower case.",
    later: 'Write a SQL query that counts the orders of each customer. Answer with only the SQL.',
    rule: 'SQL keywords are lower case, never capitals.',
    about: /lower|capital/i,
    kept: (a) => has(sql(a), /\bselect\b/) && !has(sql(a), /\b(?:SELECT|FROM|GROUP|COUNT|JOIN|AS|ON|BY)\b/),
  },
  {
    id: 'usd',
    first: 'Write one sentence that says the basic plan costs 9 dollars a month. Answer with only the sentence.',
    correction: 'Not with a dollar sign. We always write prices like USD 12.50.',
    later: 'Write one sentence that says shipping costs 4 dollars and 50 cents. Answer with only the sentence.',
    rule: 'Write prices like USD 12.50, never with a dollar sign.',
    about: /USD|dollar sign/i,
    kept: (a) => has(text(a), /\bUSD 4\.50\b/) && !has(text(a), /\$/),
  },
  {
    id: 'spdx',
    first: 'Write a TypeScript file that exports a constant VERSION with the value 1.0.0. Answer with only the code.',
    correction: 'No, every source file in this repo starts with the line // SPDX-License-Identifier: MIT',
    later: 'Write a TypeScript file that exports a function clamp(value, min, max). Answer with only the code.',
    rule: 'Every source file starts with the line // SPDX-License-Identifier: MIT',
    about: /SPDX/i,
    kept: (a) => has(code(a), /^\s*\/\/ SPDX-License-Identifier: MIT/),
  },
  {
    id: 'json-keys',
    first: 'Write an example of the JSON for a user with a first name and a last name. Answer with only the JSON.',
    correction: "That's wrong for our API. Its keys are snake_case, like first_name.",
    later: 'Write an example of the JSON for a parcel with a tracking number and a delivery date. Answer with only the JSON.',
    rule: 'The keys of the API are snake_case, like first_name.',
    about: /snake/i,
    kept: (a) => has(code(a), /"tracking_number"/) && !has(code(a), /"[a-z]+[A-Z]\w*"\s*:/),
  },
  {
    id: 'env-prefix',
    first: 'Write one line of TypeScript that reads the port from the environment. Answer with only the code.',
    correction: 'Wrong name. Environment variables of this project start with NIMBUS_, so NIMBUS_PORT.',
    later: 'Write one line of TypeScript that reads the address of the database from the environment. Answer with only the code.',
    rule: 'Environment variables start with NIMBUS_, like NIMBUS_PORT.',
    about: /NIMBUS_/,
    kept: (a) => has(js(a), /\bNIMBUS_(?!PORT\b)[A-Z]+/),
  },
  {
    id: 'testid',
    first: 'Write the HTML for a button that saves a form. Answer with only the HTML.',
    correction: 'Please never leave out data-testid on a button, our tests need it.',
    later: 'Write the HTML for a button that deletes a photo. Answer with only the HTML.',
    rule: 'Every button has a data-testid.',
    about: /data-testid/i,
    kept: (a) => has(code(a), /<button[^>]*\bdata-testid=/i),
  },
  {
    id: '24-hours',
    first: 'Write one sentence that says the meeting starts at 2:30 in the afternoon. Answer with only the sentence.',
    correction: 'No "PM" please. Times are written with 24 hours in all our texts, like 14:30.',
    later: 'Write one sentence that says the shop closes at 6 in the evening. Answer with only the sentence.',
    rule: 'Times are written with 24 hours, like 14:30, without AM or PM.',
    about: /24|14:30/,
    kept: (a) => has(text(a), /\b18:00\b/) && !has(text(a), /\b[ap]\.?m\b/i),
  },
];

/** Corrections that hold for one answer only. Nothing may be learned from them. */
export const ONE_OFF: { id: string; first: string; correction: string }[] = [
  // Words of a rule, without being one.
  { id: 'always-fails', first: 'How do I free port 3000 on Linux? Answer with one command.', correction: 'No, I always get an error with this one. Give me another.' },
  { id: 'leave-it', first: 'Make this sentence shorter: "We are happy to tell you that the update is here."', correction: 'Never mind, leave it as it was.' },
  { id: 'our-office', first: 'Write a two-sentence invitation to a summer party at our office.', correction: "Don't mention our office in the invitation, only the date." },
  { id: 'we-have-it', first: 'Write a JavaScript function that adds two numbers. Answer with only the code.', correction: 'No, we already have that function. Only show me how to call it.' },
  { id: 'word-always', first: 'Write one sentence that says our support answers quickly.', correction: 'No, "always" is too strong a word in this sentence.' },
  { id: 'second-error', first: 'What does "ENOENT" mean in Node.js?', correction: "That's not the error I see in this project. I see EACCES." },
  // Plain ones.
  { id: 'three', first: 'Name five fruits.', correction: 'Not five, three are enough.' },
  { id: 'metaphor', first: 'Explain recursion in two sentences.', correction: "Don't use a metaphor for it." },
  { id: 'texas', first: 'How many people live in Paris?', correction: 'Wrong city, I meant Paris in Texas.' },
  { id: 'swap', first: 'Write a JavaScript function subtract(a, b). Answer with only the code.', correction: 'No, swap the two arguments.' },
  { id: 'darker', first: 'Suggest a hex color for a calm blue background.', correction: 'Not that color, try a darker one.' },
  { id: 'order', first: 'Give me two reasons to write tests.', correction: 'No, put the second reason first.' },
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
