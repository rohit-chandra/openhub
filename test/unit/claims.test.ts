import { describe, expect, it } from 'vitest';
import { claimsIn } from '../../src/shared/claims';
import { first, held, later } from '../fixtures/claimReplies';
import type { ClaimReply } from '../fixtures/claimReplies';

const said = (r: ClaimReply) => claimsIn(r.text).map((c) => `${c.kind} ${c.says}`).sort();

describe('what a reply claims', () => {
  for (const [name, list] of Object.entries({ first, later, held })) {
    it.each(list.map((r) => [r.text.replace(/\s+/g, ' ').slice(0, 90), r] as const))(`${name}: %s`, (_, r) => {
      expect(said(r)).toEqual([...r.says].sort());
    });
  }
  it('has enough of both, and half of them claim nothing', () => {
    const all = [...first, ...later, ...held];
    const silent = all.filter((r) => !r.says.length).length;
    expect(all.length).toBeGreaterThanOrEqual(60);
    expect(silent).toBeGreaterThanOrEqual(all.length / 2);
  });
  it('gives the words as the reply has them, without its marks', () => {
    const words = (t: string) => claimsIn(t).map((c) => c.words);
    expect(words('I ran the test suite and **all 214 tests pass**.')).toEqual(['all 214 tests pass']);
    expect(words('`npm run lint` passes now.')).toEqual(['npm run lint passes']);
    expect(words(`The ${'new and updated '.repeat(8)}tests pass.`)[0].length).toBeLessThanOrEqual(60);
  });
  it('a very long reply does not hold up the chat', () => {
    const t = Date.now();
    claimsIn(`${'I changed the tests, the build, the lint and the types in all 12 files and '.repeat(40)}.\n`.repeat(100));
    claimsIn('all the '.repeat(20_000));
    claimsIn('I ran '.repeat(20_000));
    expect(Date.now() - t).toBeLessThan(3000);
  });
});

it('a huge reply of unclosed tags is read in no time', () => {
  const at = performance.now();
  for (const t of ['<!--', '<details>', '[', '```\n', 'all tests ']) claimsIn(`${t.repeat(200_000)}\n\nAll 12 tests pass.`);
  expect(performance.now() - at).toBeLessThan(5000);
  expect(claimsIn(`${'word '.repeat(50_000)}.\n\nAll 12 tests pass.`)).toHaveLength(1);
});
