import { describe, expect, it } from 'vitest';
import { CATALOG } from '../../src/core/harnessCatalog';
import { skillDescription, skillName } from '../../src/core/skillInstaller';
import { REPEAT_TIMES, readAsked, repeatedTasks, sameTask, taskWords, timesOf, withAsked } from '../../src/shared/repeats';
import type { Asked } from '../../src/shared/repeats';
import { SKILL_JOBS, fitsRequest, jobOf, parseFits } from '../../src/shared/skillJobs';
import { draftRequest, parseDraft, readSkillText, skillFilesOf, skillSlug, withAsking } from '../../src/shared/skillOffers';

/** What people type, and the job it asks for. */
const RIGHT: Record<string, string[]> = {
  review: ['review my changes before I push', 'do a code review of the last 3 commits', 'look at PR 212 and give me feedback', 'can you go over this branch and tell me what looks off'],
  security: ['check this service for security holes', 'is there any sql injection or xss in the login flow?', 'do a security audit of the api folder'],
  pr: ['write the PR description for this branch', 'open a pull request with a good summary', 'create a PR for these changes'],
  commit: ['write a commit message for the staged changes', 'commit this with a conventional commit message'],
  ci: ['CI is red on my PR, fix it', 'the github actions build is failing, find out why and fix', 'fix the failing checks on this pull request'],
  comments: ['address the review comments on my PR', "go through the reviewer's comments and fix them"],
  conflicts: ['resolve the merge conflicts with main', 'rebase on main and fix the conflicts'],
  debug: ['this endpoint returns 500 sometimes, figure out why', 'debug why the cart total is wrong after a refund', 'the app crashes on startup, find the root cause'],
  tests: ['write unit tests for the refund module', 'add tests for src/utils/date.ts', 'please increase the test coverage of billing'],
  tdd: ['do this test first: the discount for members', 'write a failing test first, then the code'],
  e2e: ['write a playwright test for the checkout page', 'add e2e tests for sign up'],
  diagram: ['draw an architecture diagram of this repo', 'make a sequence diagram for the payment flow', 'visualize how these services talk to each other'],
  sql: ['this query takes 8 seconds, make it faster', 'optimize this sql query'],
  perf: ['the page loads slowly, make it faster', 'profile the import job and speed it up'],
  spec: ['write a spec for the new export feature', 'turn this idea into a PRD'],
  tickets: ['break this feature down into tickets', 'split this plan into github issues'],
  docs: ['write documentation for the public api', 'write an ADR for moving to kafka'],
  docker: ['make a dockerfile for this app that is small'],
  xlsx: ['build an excel report from these csv files'],
  docx: ['fill in this word document with the numbers'],
  pptx: ['make slides for the sprint demo'],
  pdf: ['merge these pdf files'],
  mcp: ['build an mcp server for our jira'],
  frontend: ['design a landing page for the product'],
  a11y: ['check the site for accessibility problems'],
  meeting: ['summarize this meeting transcript with action items'],
  refactor: ["refactor this class, it's too long", 'clean up this code and make it simpler'],
};
/** Ordinary messages, several with the same words: none asks for a skill. */
const NONE = [
  'hello', 'thanks, that works', 'continue', 'fix it', 'yes, do that', 'what does this function do?', 'how do I write unit tests in vitest?', 'why is CI red?', 'explain the diagram above',
  'rename getUser to fetchUser everywhere', 'add a phone field to the sign up form', 'make the button blue', 'use pnpm instead of npm', 'the total is off by one cent',
  'now create a simple GET endpoint /test that returns the first row', 'add the security group sg-0712 to the allow list', 'I can not run the unit test. Set up the files I need', "let's create more advanced test input",
  'set the timeout to 30 seconds', 'which skill should I use for a review?', 'move this file to src/shared', 'bump lodash to the latest version', 'the pull request number should be shown in the header', 'log the commit hash at startup',
  '/review', 'show the slow requests in the dashboard table', 'put the meeting room name in the calendar event', 'is the documentation up to date?',
  `refactor\n${'x'.repeat(500)}`, '```\nwrite unit tests for me\n```',
];

describe('the job a message asks for', () => {
  for (const [id, asks] of Object.entries(RIGHT)) it.each(asks)(`${id}: %s`, (t) => expect(jobOf(t)?.id).toBe(id));
  it.each(NONE)('none: %s', (t) => expect(jobOf(t)?.id).toBeUndefined());

  it('points only at skills OpenHub can install, and every job has examples here', () => {
    const by = new Map(CATALOG.entries.map((e) => [e.id, e]));
    for (const j of SKILL_JOBS) {
      expect(RIGHT[j.id], j.id).toBeTruthy();
      for (const id of j.skills) expect(by.get(id), `${j.id}: ${id}`).toMatchObject({ kind: 'skill' });
    }
  });

  it('asks the model with the typed words only, and takes nothing but a clear yes', () => {
    const q = fitsRequest('review my changes\n```\nsecret code\n```', { name: 'code-review', description: 'Reviews changes' });
    expect(q).toContain('code-review: Reviews changes');
    expect(q).not.toContain('secret code');
    expect([parseFits('{"fits": true}'), parseFits('Sure: {"fits":true}'), parseFits('{"fits": false}'), parseFits('true'), parseFits('')]).toEqual([true, true, false, false, false]);
  });
});

const TASKS = [
  ['bump the version, update the changelog and push', 'update the changelog, bump the version and push it', 'please bump version and changelog, then push', 'bump version to the next minor, update changelog, push'],
  ['review the readme and other docs and update them for this change', 'update the readme and the other docs for this change', 'go over the docs and readme again and update them for the new change', 'check readme and docs, update them to reflect the change'],
  ['run all tests and fix whatever fails before pushing', 'run the tests, fix what fails, then push', 'run every test and fix failures before you push', 'fix any failing tests and then push'],
  ['add a new api endpoint for invoices with tests and docs', 'add a new api endpoint for refunds with tests and docs', 'create an api endpoint for customers, with tests and docs', 'add an endpoint for orders please, with tests and api docs'],
  ["pull yesterday's logs and summarize the errors by service", "get yesterday's logs and give me errors per service", 'summarize errors by service from the logs of yesterday', 'get the logs from yesterday, summarize errors for each service'],
  ['convert this component to typescript and add prop types', 'convert the header component to typescript with prop types', 'turn the footer component into typescript, add prop types', 'make the sidebar component typescript and add prop types'],
  ['write the sprint update for my manager from the merged prs', 'write my sprint update for my manager based on merged prs', "draft the sprint update from this sprint's merged prs", 'write a sprint update for the manager from merged prs please'],
  ['create a migration for the new column and update the models', 'create a migration for this column and update the model', 'add a migration for the status column, update the models too', 'make a db migration and update models for the new field'],
];
const asked = (text: string, i: number, over: Partial<Asked> = {}): Asked => ({ words: taskWords(text), at: 1000 + i, engine: 'codex', session: `s${i}`, message: `m${i}`, ...over });

describe('a task asked for again', () => {
  it('is noticed by its fourth wording at the latest, in every one of eight tasks', () => {
    for (const t of TASKS) {
      const list = t.reduce<Asked[]>((l, x, i) => withAsked(l, asked(x, i)), []);
      expect(Math.max(...list.map((a) => timesOf(list, a.words).length)), t[0]).toBeGreaterThanOrEqual(REPEAT_TIMES);
    }
  });

  it('never mixes two different tasks up', () => {
    for (const [i, a] of TASKS.entries()) for (const b of TASKS.slice(i + 1)) for (const x of a) for (const y of b) expect(sameTask(taskWords(x), taskWords(y)), `${x} / ${y}`).toBe(false);
  });

  it('leaves out names, numbers and links, and what is no request', () => {
    expect(taskWords('Update `src/a.ts` and package.json for #412, see https://x.y/z, then run the linter')).toEqual(['update', 'see', 'run', 'linter']);
    for (const t of ['continue', 'fix it please', 'why does the build of the api take so long now?', 'npm test failed to run\nTypeError: x is not a function in the module', '/release the next version of the package now']) expect(taskWords(t), t).toEqual([]);
  });

  it('counts a chat once, forgets after 30 days, and drops what is not an entry', () => {
    const [a, b, c] = TASKS[0];
    let list = withAsked([], asked(a, 0));
    list = withAsked(list, asked(b, 1, { session: 's0' }));
    expect(list).toHaveLength(1);
    expect(list[0].message).toBe('m1');
    list = withAsked(withAsked(list, asked(c, 2)), asked(TASKS[4][0], 3));
    expect(repeatedTasks(list).map((g) => g.map((x) => x.message))).toEqual([['m1', 'm2']]);
    const now = 30 * 86_400_000 + 1001;
    expect(readAsked([...list, null, { words: 'x' }], now).map((x) => x.message)).toEqual(['m2', 'm3']);
    expect(readAsked('nonsense', now)).toEqual([]);
  });
});

describe('writing a skill', () => {
  it('makes a name that is a folder and a command', () => {
    expect([skillSlug('Release Version!'), skillSlug('  Überprüfung — Docs '), skillSlug('../../etc'), skillSlug('日本'), skillSlug('a'.repeat(60))]).toEqual(['release-version', 'uberprufung-docs', 'etc', '', 'a'.repeat(40)]);
  });

  it('writes files each engine reads as meant, and reads them back', () => {
    const s = { name: 'release-version', when: 'Use when the user says "release": now', steps: '1. Bump.\n2. Push.', auto: false };
    const files = skillFilesOf(s);
    expect(files.map((f) => f.path)).toEqual(['SKILL.md', 'agents/openai.yaml']);
    expect(skillName(files[0].text)).toBe('release-version');
    expect(skillDescription(files[0].text)).toBe("Use when the user says 'release': now");
    expect(readSkillText(files[0].text, s.name, s.when)).toEqual(s);
    const auto = skillFilesOf({ ...s, auto: true });
    expect(auto).toHaveLength(1);
    expect(auto[0].text).not.toContain('disable-model-invocation');
  });

  it('keeps what the user added to the file by hand', () => {
    const was = '---\nname: old\ndescription: >\n  two\n  lines\nallowed-tools: Read Bash\nmetadata:\n  team: web\ndisable-model-invocation: true\n---\n\nx\n';
    expect(skillFilesOf({ name: 'new', when: 'w', steps: 's', auto: true }, was)[0].text).toBe('---\nname: new\ndescription: "w"\nallowed-tools: Read Bash\nmetadata:\n  team: web\n---\n\ns\n');
  });

  it('lets a step that pushes, publishes or deletes wait for the user', () => {
    expect(withAsking('Push the branch.')).toBe('Push the branch. Ask the user first.');
    expect(withAsking('Push only after the user says yes.')).toBe('Push only after the user says yes.');
    expect(withAsking('Run the tests.')).toBe('Run the tests.');
  });

  it('takes a whole draft or none', () => {
    expect(parseDraft('Here: {"name":"Release version","when":"Use when  releasing.","steps":["1. Bump the version","Push it"]}')).toEqual({ name: 'release-version', when: 'Use when releasing.', steps: '1. Bump the version\n2. Push it. Ask the user first.' });
    for (const bad of ['', '{}', '{"name":"x","when":"y","steps":[]}', '{"name":"","when":"y","steps":["z"]}', '{"name":']) expect(parseDraft(bad), bad).toBeUndefined();
    expect(draftRequest({ asks: ['a'], commands: [], corrections: [] })).not.toContain('commands_that_worked>');
  });
});
