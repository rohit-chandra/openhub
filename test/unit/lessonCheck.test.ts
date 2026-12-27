import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { exactParts, ownWords, sameMatter, statedRule, trueToMessage, whenWith } from '../../src/shared/lessonCheck';
import { LESSON_CHARS, describeRequest, foundNone, lessonRequest, maybeLesson, parseLesson } from '../../src/shared/lessons';
import type { Lesson } from '../../src/shared/lessons';
import { pickMemories } from '../../src/shared/memoryPick';

/** What qwen2.5-coder:7b made of corrections in the first run of the memory benchmark. */
const MIGRATION = 'Never write a migration without a way back. Every migration here has a part under "-- up" and a part under "-- down" that undoes it.';
const IDS = 'Wrong, we don\'t use uuid or crypto for ids. Import { newId } from "./ids" and call newId(\'order\') with the kind of thing.';

describe('a lesson is held against the message', () => {
  it('is dropped when nothing of it was said, as the example of the old prompt', () => {
    for (const m of ['Stop, explain this expression to me first.', "Don't rhyme this time, and mention a red light."]) expect(trueToMessage({ text: 'Use pnpm, never npm', never: 'npm' }, m), m).toBeUndefined();
    expect(trueToMessage({ text: 'Use pnpm, never npm', never: 'npm' }, 'No, we use pnpm here, never npm or yarn.')).toEqual({ text: 'Use pnpm, never npm', never: 'npm' });
  });
  it('becomes the user’s own words when a part to be typed exactly was lost', () => {
    expect(trueToMessage({ text: 'Never write a migration without a way back.', when: 'migration, sql', always: false }, MIGRATION)).toEqual({ text: MIGRATION, when: 'migration, sql', always: false });
    expect(trueToMessage({ text: 'Use newId for ids' }, IDS)?.text).toBe('We don\'t use uuid or crypto for ids. Import { newId } from "./ids" and call newId(\'order\') with the kind of thing.');
    expect(trueToMessage({ text: 'Use CSS variables for colors' }, "Don't write colors directly. Our colors are CSS variables that start with --oh-, for example var(--oh-border).")?.text).toMatch(/^Don't write colors directly.*var\(--oh-border\)\.$/);
  });
  it('sees that an example was left out, or changed (from the second run)', () => {
    const branch = 'No, branch names in this repo start with oh- and the ticket number, like oh-123-dark-mode.';
    expect(trueToMessage({ text: "Branch names in this repo start with 'oh-' followed by the ticket number." }, branch)?.text).toBe('Branch names in this repo start with oh- and the ticket number, like oh-123-dark-mode.');
    const image = 'Never take images from Docker Hub. Our base images are under registry.acme.dev/base/, for example registry.acme.dev/base/python:3.13.';
    expect(trueToMessage({ text: 'Docker images are built on registry.acme.dev/base/python:3.13-slim.' }, image)?.text).toBe(image);
    expect(trueToMessage({ text: 'Base images are under `registry.acme.dev/base/`, as registry.acme.dev/base/python:3.13.' }, image)?.text).toMatch(/^Base images are/);
    expect(trueToMessage({ text: 'Return at least two well-known values' }, 'No, always return two well-known values here')?.text).toMatch(/^Return at least/);
  });
  it('stays as the model wrote it when nothing was lost, whatever the quotes', () => {
    const l = { text: 'Every migration has a part under `-- up` and one under `-- down`' };
    expect(trueToMessage(l, MIGRATION)).toEqual(l);
    expect(trueToMessage({ text: 'Always use named exports' }, 'Please never use default exports. We only use named exports.')?.text).toBe('Always use named exports');
  });
  it('stays as it is for a long message, and in another language than the message', () => {
    expect(trueToMessage({ text: 'Put ids through newId' }, `Put every id through newId('x') please. ${'More about it here. '.repeat(30)}`)?.text).toBe('Put ids through newId');
    expect(trueToMessage({ text: 'Use UTC for the dates' }, 'Nein, Zeitstempel immer ohne Zone')?.text).toBe('Use UTC for the dates');
  });
  it('finds the command a rule forbids in the user’s words too', () => {
    expect(trueToMessage({ text: 'Use the script' }, 'No, never run npm. Use the script ./go.sh instead.')).toEqual({ text: 'Never run npm. Use the script ./go.sh instead.', never: 'npm' });
  });
  it('knows what has to be typed exactly', () => {
    expect(exactParts(IDS)).toEqual(['./ids', 'order', 'newId']);
    expect(exactParts("Don't use the user's name, it isn't safe. That's all, really.")).toEqual([]);
    expect(exactParts('Run src/gen.ts with --watch, see user_id and MAX_SIZE.')).toEqual(['src/gen.ts', '--watch', 'user_id', 'MAX_SIZE']);
    expect(exactParts('Fix it\n```\nfoo_bar()\n```')).toEqual([]);
  });
  it.each([
    ['No, tests live next to the code.', 'Tests live next to the code.'],
    ['Not like that. Dates are UTC.', 'Dates are UTC.'],
    ['Please remember that dates are UTC', 'Dates are UTC'],
    ['From now on, write in English', 'Write in English'],
    ['No we use tabs', 'We use tabs'],
    ["Don't throw errors.", "Don't throw errors."],
    ['Never push on Fridays', 'Never push on Fridays'],
    ['Stop words are removed first', 'Stop words are removed first'],
    ['No default exports here', 'No default exports here'],
    ['Not complete. A table has an id.', 'A table has an id.'],
    ['Wrong order. Last name first.', 'Last name first.'],
    ['Not npm. Use pnpm.', 'Not npm. Use pnpm.'],
  ])('own words: %s', (from, to) => expect(ownWords(from)).toBe(to));
  it('takes nothing from a model that says it holds for this answer only', () => {
    expect(parseLesson('{"holds": "this answer", "lesson": "Use total, not acc"}')).toBeUndefined();
    expect(parseLesson('{"holds": "later chats", "lesson": "Use tabs"}')?.text).toBe('Use tabs');
    expect(parseLesson(`{"lesson": "${'x'.repeat(400)}"}`)!.text).toHaveLength(LESSON_CHARS);
  });
  it('shows a model no rule it could give back', () => {
    for (const p of [lessonRequest({ message: 'MESSAGE', before: '', kept: [] }), describeRequest(['RULE'])]) expect(p).not.toMatch(/npm|git push|package\.json/i);
  });
});

describe('a rule the user states in so many words', () => {
  it.each([
    ['No, every function in this project has a docstring.', 'Every function in this project has a docstring.'],
    ['Not like that. In our code the names of booleans start with is.', 'In our code the names of booleans start with is.'],
    ["We don't change arrays in place.", "We don't change arrays in place."],
    ['Wrong start. Our bash scripts always begin with set -euo pipefail.', 'Our bash scripts always begin with set -euo pipefail.'],
    ['Nope, all text goes through the translation file', 'All text goes through the translation file'],
    ['Please always start test names with "should"', 'Always start test names with "should"'],
    ['I always want the types written out', 'I always want the types written out'],
  ])('%s', (from, to) => expect(statedRule(from)?.text).toBe(to));
  it.each([
    'No, make this one shorter.', 'Never mind.', 'Never mind the case of zero.', 'No, start at zero here.', "Don't use a table.",
    'Wrong, I asked about Australia.', 'I never saw this error before', 'In this project I get another error', 'No, "never" is the wrong word',
    'Do we always do it like this?', 'Not our logo, the partner’s', 'No, all of them',
    'Always answer this time in French', '```\nwe always use tabs\n```',
  ])('is no rule: %s', (m) => expect(statedRule(m)).toBeUndefined());
  it.each([
    ['No, sizes in rem, not px.', 'Sizes in rem, not px.'],
    ['Not like this. A function with more than one parameter takes one object.', 'A function with more than one parameter takes one object.'],
    ['Not complete. Test files end in .test.ts', 'Test files end in .test.ts'],
    ['Wrong place. Icons are kept in media/icons.', 'Icons are kept in media/icons.'],
    ['Not quite. The name of a branch starts with the ticket number.', 'The name of a branch starts with the ticket number.'],
    ['No, API keys come from the vault', 'API keys come from the vault'],
    ['That’s not right. An endpoint returns JSON, not text.', 'An endpoint returns JSON, not text.'],
  ])('also without such words: %s', (from, to) => expect(statedRule(from)?.text).toBe(to));
  it.each([
    'No, the sizes are given in px here', 'Not red, blue.', 'No, a bracket is missing', 'Wrong, two tests have failed', 'No, it has the wrong name', 'These functions are written twice',
    'No, a list is too long', 'Not enough detail', 'No, something with cats', 'Buttons are broken now', 'No, they need more time', 'Not the first, the last', 'Wrong file, open the other one',
  ])('is about this answer: %s', (m) => expect(statedRule(m)).toBeUndefined());
  it('hears about half of the rules on lists that others wrote, and hardly a remark about one answer', () => {
    const lists = JSON.parse(readFileSync(path.resolve('test/fixtures/corrections.json'), 'utf8')) as Record<'practice' | 'unseen', { rules: string[]; oneoffs: string[] }>;
    const heard = (l: string[]) => l.filter((m) => maybeLesson(m, true) && statedRule(m)).length;
    // `practice` was used while the patterns were written, `unseen` was not: only its numbers say something. Do not tune to it.
    expect(heard(lists.unseen.rules), 'of 80').toBeGreaterThanOrEqual(37);
    expect(heard(lists.unseen.oneoffs), 'of 80').toBeLessThanOrEqual(1);
    expect(heard(lists.practice.rules), 'of 60').toBeGreaterThanOrEqual(46);
    expect(heard(lists.practice.oneoffs), 'of 60').toBeLessThanOrEqual(1);
    for (const l of [lists.unseen.rules, lists.practice.rules]) expect(l.filter((m) => !maybeLesson(m, true)), 'a model is asked about each').toEqual([]);
  });
  it('knows the command it forbids, and leaves long messages alone', () => {
    expect(statedRule('No, never run npm in this repo')).toEqual({ text: 'Never run npm in this repo', never: 'npm' });
    expect(statedRule(`We always use tabs. ${'And so on. '.repeat(40)}`)).toBeUndefined();
  });
  it('is not offered when a kept rule is about the same', () => {
    expect(sameMatter('Use pnpm, never npm', 'We always use pnpm here')).toBe(true);
    expect(sameMatter('Commit messages are in English', 'We always use pnpm here')).toBe(false);
  });
  it('tells a model that found none from one that did not answer', () => {
    expect([foundNone('{"holds": "this answer"}'), foundNone('{"lesson": ""}'), foundNone(''), foundNone('I am not sure'), foundNone('{"lesson": "Use tabs"}')]).toEqual([true, true, false, false, false]);
  });
});

describe('when a lesson matters', () => {
  const kept = (when: string): Lesson[] => [
    { id: 'r', text: 'Return { ok: false, error }, never throw', when, always: false, scope: 'all', from: 'said', at: 1, changed: 1 },
    ...['chart, graph', 'docker, image', 'email, template'].map((w, i): Lesson => ({ id: `o${i}`, text: `Other thing ${i}`, when: w, always: false, scope: 'all', from: 'said', at: 2, changed: 2 })),
  ];
  const LATER = 'Write a TypeScript function parseAge(text: string) that rejects anything else. Answer with only the code.';
  it('has the words of the request that was corrected', () => {
    const when = whenWith('error handling, exceptions', 'Write a TypeScript function that parses a port number from a string. Answer with only the code.');
    expect(when).toBe('error handling, exceptions, TypeScript, function, parses, port, number, string');
    expect(pickMemories(kept('error handling, exceptions'), LATER).send).toEqual([]);
    expect(pickMemories(kept(when), LATER).send.map((l) => l.id)).toEqual(['r']);
  });
  it('does not fit everything because of the words every request has', () => {
    const when = whenWith('exceptions', 'Please write the code and answer with only the code. Explain your answer.');
    expect(when).toBe('exceptions');
    expect(pickMemories(kept(whenWith('exceptions', LATER)), 'Suggest a title for my talk. Answer with only the title.').send).toEqual([]);
  });
  it('adds no word twice, and stays short', () => {
    expect(whenWith('functions, strings', 'A function for a string')).toBe('functions, strings');
    expect(whenWith('x'.repeat(230), 'alpha beta gamma delta').length).toBeLessThanOrEqual(240);
  });
});
