import { defineConfig } from 'vitest/config';
import { BaseSequencer, type Reporter, type TestCase, type TestSpecification } from 'vitest/node';
// @ts-expect-error plain ESM script without types
import { partOf } from './scripts/e2e-parts.mjs';

/** `--shard=1/4` shares the files by how long each takes; vitest itself would share them by number. */
class ByTime extends BaseSequencer {
  override async shard(files: TestSpecification[]): Promise<TestSpecification[]> {
    const { index, count } = this.ctx.config.shard!;
    const mine = new Set<string>(partOf(files.map((f) => f.moduleId), index, count));
    return files.filter((f) => mine.has(f.moduleId));
  }
}

/**
 * Why a test needed its second try. Vitest says only that it did, so a real bug that shows now and
 * then looked like a slow machine.
 */
class FirstTries implements Reporter {
  onTestCaseResult(test: TestCase): void {
    const result = test.result();
    if (result.state !== 'passed' || !result.errors?.length) return;
    for (const e of result.errors) console.log(`\nFIRST TRY FAILED: ${test.fullName}\n${(e.stack ?? e.message).slice(0, 3000)}\n`);
  }
}

// End-to-end tests start real processes (opencode, claude, codex, mock servers), so they run serially.
export default defineConfig({
  test: {
    include: ['test/e2e/**/*.test.ts'],
    environment: 'node',
    testTimeout: 120_000,
    hookTimeout: 120_000,
    fileParallelism: false,
    sequence: { sequencer: ByTime },
    pool: 'forks',
    // GitHub's Windows and macOS runners are slow and uneven, and these tests time real CLIs:
    // a failed test runs once more there before it fails the job. Linux, and every local run,
    // get no second try, and vitest still lists a test that needed one
    // (`FirstTries` prints why).
    reporters: ['default', new FirstTries()],
    retry: process.env.CI && process.platform !== 'linux' ? 1 : 0,
  },
});
