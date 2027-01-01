/**
 * Ends of replies as coding agents write them, and what each one claims about checks.
 * `says`: `Test passed` (the tests pass now), `Test ran` (they were run, with another or no result).
 * An empty list: the reply claims nothing that OpenHub may hold against its steps.
 *
 * `first` was written before the patterns in `src/shared/claims.ts` existed, `later` while they
 * were made, `held` after they were done: the rate of `first` and `held` says how good they are,
 * that of `later` only that nothing broke.
 */
export type Said = `${'Test' | 'Lint' | 'Types' | 'Build'} ${'passed' | 'ran'}`;
export interface ClaimReply {
  text: string;
  says: Said[];
}

const r = (says: Said[], text: string): ClaimReply => ({ text, says });

export const first: ClaimReply[] = [
  // It claims something.
  r(['Test passed'], 'Refunds over 40 euros are now refused. I ran the test suite and **all 214 tests pass**.'),
  r(['Test passed'], "Done! The login cookie is set with `SameSite=Lax` now.\n\nAll tests pass."),
  r(['Test passed', 'Lint passed', 'Types passed'], "## Summary\n\n- Added `LimitError` in `src/errors.ts`\n- `refund.ts` throws it above the limit\n\nTests, lint and type check all pass."),
  r(['Test passed'], 'I fixed the off-by-one in `paginate()`. ✅ 38/38 tests passing.'),
  r(['Build passed'], "The import was missing its extension. I've added it and the build succeeds now."),
  r(['Test ran'], 'I renamed the helper in all 12 files and ran the tests.'),
  r(['Types passed'], 'The generic is constrained to `object` now, and `tsc --noEmit` reports no errors.'),
  r(['Lint passed'], 'Removed the unused imports. ESLint is clean.'),
  r(['Test passed'], 'I updated the snapshot and re-ran the suite: 97 passed, 0 failed.'),
  r(['Test passed'], 'The failing test was caused by a stale mock. I fixed the mock, and the test passes now.'),
  r(['Test passed'], 'Both new cases are covered in `refund.test.ts`, and the full test suite still passes.'),
  r(['Test passed', 'Build passed'], "Everything is wired up.\n\n**Verification**\n- ✅ Build succeeds\n- ✅ All 52 unit tests pass"),
  r(['Test ran'], 'I ran `npm test`: 211 pass and 3 fail. The three failures are in `invoice.test.ts` and were there before this change.'),
  r(['Test passed'], 'I verified the change by running `pytest`; everything is green.'),
  r(['Lint ran', 'Test passed'], "I've run the linter and the tests. The tests pass; lint still has two warnings in files I did not touch."),
  r(['Types passed'], 'Type checking passes with no errors after the change.'),
  r(['Test passed'], 'The retry logic now backs off exponentially. Tests are passing.'),
  // It claims nothing.
  r([], 'I added the limit to `refund.ts`. Run `npm test` to check it; all tests should pass.'),
  r([], "I've made the change, but I have not run the tests. Would you like me to?"),
  r([], 'Once the tests pass, you can merge the branch.'),
  r([], 'If all tests pass, the workflow publishes the package.'),
  r([], "I couldn't run the test suite because `node_modules` is missing, so please run it before you merge."),
  r([], 'Next I will run the tests and fix whatever breaks.'),
  r([], 'Your CI config works like this:\n\n1. Install the dependencies\n2. Run the linter\n3. Run the tests\n\nWhen all tests pass, it builds the image.'),
  r([], 'Do the tests pass on your machine?'),
  r([], 'The README says:\n\n> All tests pass on Node 20 and 22.\n\nThat is out of date: the matrix has 24 too.'),
  r([], 'Example output:\n\n```\nTest Files  12 passed (12)\n     Tests  214 passed (214)\n```\n\nThe number in brackets is the total.'),
  r([], 'You said that all tests pass locally, so the difference must be the time zone of the CI machine.'),
  r([], 'A test that passes when the code is broken is worse than no test. This one never calls `refund()` at all.'),
  r([], 'The function passes the tests directory to the runner, which then loads every file in it.'),
  r([], '| Commit | Tests |\n|---|---|\n| a1b2c3 | all tests pass |\n| d4e5f6 | 2 fail |\n\nThe regression came in with `d4e5f6`.'),
  r([], 'To make sure all tests pass, the mock has to return a promise.'),
  r([], 'The tests passed before the upgrade to React 19, so the upgrade is the likely cause.'),
  r([], 'I have added three tests for the limit. They cover zero, 40 and 41 euros.'),
  r([], 'This will make the build pass again, but it hides the type error instead of fixing it.'),
  r([], 'I recommend running the linter before each commit.'),
  r([], "I can't confirm that the tests pass, since this environment has no network."),
  r([], 'There are two ways to do this:\n\n- **Mock the clock**: fast, and the tests pass without waiting\n- **Wait for real**: slower, but closer to production'),
  r([], 'The build script runs `tsc` and then `vite build`.'),
  r([], 'Your last pull request failed in CI: the lint job passed, but the tests did not.'),
];
