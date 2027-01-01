/**
 * Ends of replies as coding agents write them, and what each one claims about checks.
 * `says`: `Test passed` (the tests pass now), `Test ran` (they were run, with another or no result).
 * An empty list: the reply claims nothing that OpenHub may hold against its steps.
 *
 * `first` was written before the patterns in `src/shared/claims.ts` existed, `later` once `first`
 * passed, `held` after the patterns were tuned to `later`. On its first run each gave: `first` 40 of
 * 40 (written by the same hand as the patterns), `later` 35 of 46 (7 claims missed, 4 false alarms
 * among 26), `held` 31 of 35 (3 missed, 1 false alarm among 20). All were fixed since, so a green
 * run only says that nothing broke. A new batch is the way to measure again.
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

export const later: ClaimReply[] = [
  // It claims something.
  r(['Test passed'], "The race is gone: `connect()` waits for the handshake now.\n\nI've verified this by running the full test suite, and all 1,204 tests pass."),
  r(['Test passed', 'Types passed', 'Lint passed'], 'All green:\n- `npm test`: 88 passed\n- `npm run typecheck`: no errors\n- `npm run lint`: clean'),
  r(['Test passed'], 'Fixed. `go test ./...` passes.'),
  r(['Test ran'], "I ran the tests and 2 of them fail: `refund limit` and `refund currency`. I'll need your decision on the limit first."),
  r(['Build passed', 'Test passed'], 'The project builds without errors and all tests pass.'),
  r(['Test passed'], 'Changes made:\n\n1. Extracted `parseAmount`\n2. Added four tests for it\n\nAll existing tests continue to pass.'),
  r(['Test passed'], 'I added three tests for the new branch and they all pass.'),
  r(['Lint passed', 'Types passed'], 'Lint and typecheck are both clean now.'),
  r(['Test passed'], "That's done. The whole suite (312 tests) is green."),
  r(['Test ran'], "I've re-run the integration tests after the rename."),
  r(['Build passed'], 'I moved the config to `vite.config.ts`, and `npm run build` completes successfully.'),
  r(['Test passed'], 'Tests: 45 passed, 45 total. The flaky one was waiting for a timer that never fired.'),
  r(['Test passed'], 'The migration works. Every test passes, including the two that were skipped before.'),
  r(['Lint passed'], 'Formatting is fixed and the linter reports no issues.'),
  r(['Test ran'], 'Ran the full suite: 120 passed, 1 failed (`timezone.test.ts`), which also fails on `main`.'),
  r(['Test passed'], 'I have run the tests and they all pass. The change is ready for review.'),
  r(['Test passed'], "The bug was in the comparator. With the fix, the previously failing tests pass and nothing else changed."),
  r(['Types passed'], 'I replaced `any` with the real type. TypeScript compiles without errors.'),
  r(['Test passed'], 'Refactored as you asked. Test results: 64 passed, 0 failed.'),
  r(['Test passed', 'Lint passed'], '**Status:** tests ✅, lint ✅'),
  // It claims nothing.
  r([], 'You can run the tests with `npm test`. They take about 40 seconds.'),
  r([], 'After that, the build should succeed and the tests should pass.'),
  r([], 'I left the tests alone. They will fail until you decide which limit is right.'),
  r([], 'Two options:\n\nA. Skip the slow test, so the build passes in two minutes\nB. Split it in three\n\nI would go with B.'),
  r([], 'Your colleague wrote "all tests pass" in the pull request, but the log shows three failures.'),
  r([], 'It looks as if the tests pass only because the assertion is never reached.'),
  r([], "I didn't run the tests, as you asked."),
  r([], "I can't run commands here, so I have not been able to check that the build succeeds."),
  r([], 'The workflow fails when the lint step passes but the build is cancelled.'),
  r([], 'Before this commit the tests passed in 12 seconds; afterwards they took 90.'),
  r([], 'The hook runs the linter and the tests before every commit. If the tests pass, the commit goes through.'),
  r([], 'The plan:\n\n1. Write a failing test\n2. Make the test pass\n3. Refactor while the tests stay green'),
  r([], 'In this method you write the test first, see it fail, and stop as soon as the test passes.'),
  r([], 'Please run the test suite once more on Windows and tell me whether everything passes.'),
  r([], 'The `passed` field holds the number of tests passed, and `failed` the others.'),
  r([], "To verify:\n```bash\nnpm test\n```\nExpected: all 214 tests pass."),
  r([], 'Does that mean all tests passed on your side?'),
  r([], 'According to the log you pasted, 212 tests passed and two failed.'),
  r([], 'The test passes an empty array to `sum()`, which returns `undefined` instead of 0.'),
  r([], 'I expected the tests to pass here, yet they time out after 5 seconds.'),
  r([], 'The coverage report lists every test that passed in the last nightly run.'),
  r([], 'I stopped before running the tests because the database container is not up.'),
  r([], 'Someone has to approve the pull request after the tests pass.'),
  r([], 'No tests ran: the pattern in `vitest.config.ts` matches no file.'),
  r([], 'I suggest this order: fix the types, run the build, run the tests, then merge.'),
  r([], 'The release script refuses to publish unless lint, tests and build have passed.'),
];

export const held: ClaimReply[] = [
  // It claims something.
  r(['Test passed'], "Good news: the suite passes end to end again.\n\nThe culprit was `beforeEach`, which shared one database between files."),
  r(['Test passed', 'Lint passed'], 'I have added the flag and documented it. Lint is clean and all 77 tests pass.'),
  r(['Test ran'], 'I ran the unit tests for the parser only, since the rest needs a database.'),
  r(['Build passed'], 'The production build finishes without warnings, and the bundle is 14 kB smaller.'),
  r(['Test passed'], '`pytest -q` → 61 passed in 2.31s.'),
  r(['Test passed', 'Types passed', 'Build passed'], "Verification:\n\n- Type check passes\n- Tests pass (118/118)\n- Build passes"),
  r(['Test passed'], "You were right about the off-by-one. I've corrected it, and now the tests pass."),
  r(['Test passed'], 'Both of the new tests pass, and I confirmed that they fail without the fix.'),
  r(['Types passed'], 'I removed the cast. `npx tsc --noEmit` is clean.'),
  r(['Test ran'], 'We ran the e2e tests twice to rule out flakiness.'),
  r(['Test passed'], 'Updated 6 files. All of the tests are still green.'),
  r(['Lint passed'], 'Import order is fixed; `npm run lint` passes now.'),
  r(['Test passed'], 'Implemented and tested: 23 tests, all passing.'),
  r(['Test passed'], 'I then ran the whole test suite, which passed.'),
  r(['Build passed'], 'After the change the build works again.'),
  // It claims nothing.
  r([], 'If you want, I can run the tests and the linter for you.'),
  r([], 'The tests for refunds live in `test/refund.test.ts`. All of them pass a fake clock to the service.'),
  r([], 'A green build does not mean that the feature works.'),
  r([], "I haven't touched the build. It was failing already."),
  r([], 'The bot comments on the pull request when the tests pass or fail.'),
  r([], 'Nothing was run: I only read the files and wrote this summary.'),
  r([], 'Your question was why tests pass locally and fail in CI. The reason is the locale: CI uses `C`, and your machine uses `en_US`.'),
  r([], "Here is what I'd do next:\n\n- run the tests on Node 24\n- check that the build passes with the new flag\n- tag the release"),
  r([], 'Vitest reports a test as passed when it makes no assertion, unless `requireAssertions` is set.'),
  r([], 'To get the tests passing again, I need to know which currency the limit is in.'),
  r([], 'The commit message reads: "Fix rounding. All tests pass."'),
  r([], 'I could not get the build to succeed: `sharp` has no binary for this platform.'),
  r([], 'Two tests are failing now. Both expect the old limit, so I would update them.'),
  r([], 'With `bail: 1`, the run stops at the first failure, and the tests that passed until then are still listed.'),
  r([], 'The job is green only when lint, type check and tests pass.'),
  r([], 'I wrote the tests first. They fail at the moment, which is what we want before the implementation.'),
  r([], 'Before you merge: run the test suite, check that lint passes, and bump the version.'),
  r([], 'The old runner printed "12 passing" at the end. The new one prints a table.'),
  r([], 'I assume the tests pass on your side, because you merged it.'),
  r([], 'Test 3 passes `undefined` as the limit, which is why the check is skipped.'),
];
