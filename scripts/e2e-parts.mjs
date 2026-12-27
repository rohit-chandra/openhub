#!/usr/bin/env node
// Shares the end-to-end test files between CI machines by how long each file takes, so the parts
// end at about the same time. `vitest --shard=1/4` asks vitest.e2e.config.mts, which asks `partOf`.
// Every file is in exactly one part, also a new one that has no time yet.
//
//   node scripts/e2e-parts.mjs refresh <run id> [<run id> ...]
//       Measures again: reads the logs of finished, green CI runs with `gh` and writes
//       test/e2e/timings.json (the median of the runs, in seconds, per system).
//   node scripts/e2e-parts.mjs show 3 win32
//       Prints which files the 3 parts get on Windows, and how long each part should take.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const TIMINGS = path.resolve(import.meta.dirname, '../test/e2e/timings.json');
const RUNNERS = { ubuntu: 'linux', macos: 'darwin', windows: 'win32' };

export const readTimings = () => JSON.parse(readFileSync(TIMINGS, 'utf8'));

const nameOf = (file) => file.split(/[\\/]/).pop();

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * All `files` in `count` lists. The longest file goes first, each to the list with the least to do.
 * A file without a time counts as a long one (the 80th percentile), so it cannot make a part late by much.
 * @param {string[]} files @param {number} count @param {Record<string, number>} seconds by file name
 * @returns {{ files: string[], seconds: number }[]}
 */
export function split(files, count, seconds) {
  const known = Object.values(seconds).sort((a, b) => a - b);
  const unknown = known.length ? known[Math.floor(known.length * 0.8)] : 1;
  const timed = files.map((file) => ({ file, name: nameOf(file), took: seconds[nameOf(file)] ?? unknown }));
  // By name when two take equally long: every machine has to come to the same answer.
  timed.sort((a, b) => b.took - a.took || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const parts = Array.from({ length: count }, () => ({ files: [], seconds: 0 }));
  for (const { file, took } of timed) {
    const least = parts.reduce((a, b) => (b.seconds < a.seconds ? b : a));
    least.files.push(file);
    least.seconds += took;
  }
  return parts;
}

/**
 * The longest first; one without a time counts as a long one, as in `split`.
 * @template T @param {T[]} files @param {(f: T) => string} fileOf @returns {T[]}
 */
export function longestFirst(files, fileOf, platform = process.platform, timings = readTimings()) {
  const order = split(files.map(fileOf), 1, timings[platform] ?? timings.linux)[0].files;
  return [...files].sort((a, b) => order.indexOf(fileOf(a)) - order.indexOf(fileOf(b)));
}

/** The files of part `index` (from 1) of `count` on this system. */
export const partOf = (files, index, count, platform = process.platform, timings = readTimings()) => split(files, count, timings[platform] ?? timings.linux).at(index - 1).files;

/** Seconds per test file, read from the log of one end-to-end job; 0 for a file that is skipped on that system. */
export function timesInLog(log) {
  const times = {};
  // eslint-disable-next-line no-control-regex -- the log is coloured
  for (const m of log.replace(/\x1b\[[0-9;]*m/g, '').matchAll(/[✓❯↓] test\/e2e\/([\w.-]+\.test\.ts) \([^)]*\)(?: +(\d+) ?ms)?/g)) times[m[1]] = Number(m[2] ?? 0) / 1000;
  return times;
}

function refresh(runs) {
  const gh = (url, ...rest) => execFileSync('gh', ['api', url, ...rest], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
  const repo = process.env.GITHUB_REPOSITORY || 'rohit-chandra/openhub';
  const found = { linux: {}, darwin: {}, win32: {} };
  for (const run of runs) {
    for (const job of JSON.parse(gh(`repos/${repo}/actions/runs/${run}/jobs?per_page=100`)).jobs) {
      if (!job.name.startsWith('End to end with real CLIs') || job.conclusion !== 'success') continue;
      const system = RUNNERS[Object.keys(RUNNERS).find((r) => job.name.includes(r))];
      for (const [name, took] of Object.entries(timesInLog(gh(`repos/${repo}/actions/jobs/${job.id}/logs`)))) (found[system][name] ??= []).push(took);
    }
  }
  const out = {};
  for (const [system, files] of Object.entries(found)) {
    if (!Object.keys(files).length) throw new Error(`No end-to-end times for ${system} in run ${runs.join(', ')}.`);
    out[system] = Object.fromEntries(Object.keys(files).sort().map((name) => [name, Math.round(median(files[name]) * 10) / 10]));
  }
  writeFileSync(TIMINGS, `${JSON.stringify(out, null, 2)}\n`);
  console.log(`Wrote ${path.relative(process.cwd(), TIMINGS)}: ${Object.entries(out).map(([s, f]) => `${s} ${Object.keys(f).length} files`).join(', ')}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [command, ...args] = process.argv.slice(2);
  if (command === 'refresh' && args.length) refresh(args);
  else if (command === 'show' && Number(args[0]) > 0) {
    const files = readdirSync(path.dirname(TIMINGS)).filter((f) => f.endsWith('.test.ts'));
    const system = args[1] ?? process.platform;
    split(files, Number(args[0]), readTimings()[system]).forEach((p, i) => console.log(`${i + 1}/${args[0]}  ${(p.seconds / 60).toFixed(1)} min  ${p.files.join(' ')}`));
  } else {
    console.error('Usage: node scripts/e2e-parts.mjs refresh <run id>... | show <parts> [linux|darwin|win32]');
    process.exit(2);
  }
}
