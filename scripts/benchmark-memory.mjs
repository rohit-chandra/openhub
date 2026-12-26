#!/usr/bin/env node
// Bundles test/benchmark/main.ts and runs it: `npm run benchmark:memory` (docs/BENCHMARK.md).
// `--bundle <file>` only writes the one file, which runs with Node alone on another computer.
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const only = args[0] === '--bundle' ? args[1] : undefined;
if (args[0] === '--bundle' && !only) throw new Error('Name the file to write.');
const outfile = only ? path.resolve(only) : path.join(root, 'test-results', 'benchmark', '.run', 'main.cjs');
const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8' }).trim();
const define = {
  OPENHUB_VERSION: JSON.stringify(JSON.parse(readFileSync(path.join(root, 'package.json'), 'utf8')).version),
  // A number belongs to a commit; say so when there is more than the commit.
  OPENHUB_COMMIT: JSON.stringify(git('rev-parse', 'HEAD') + (git('status', '--porcelain', '--', 'src', 'test/benchmark') ? ' with changes' : '')),
};
await build({ absWorkingDir: root, entryPoints: ['test/benchmark/main.ts'], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20', mainFields: ['module', 'main'], external: ['vscode'], define, logLevel: 'error' });
if (!only) process.exit(spawnSync(process.execPath, [outfile, '--out', 'test-results/benchmark', ...args], { cwd: root, stdio: 'inherit' }).status ?? 1);
