#!/usr/bin/env node
// The agent's exam: `npm run exam -- --model <model>` (docs/BENCHMARK.md). Bundles test/benchmark/exam
// with OpenHub's own code and runs it; with `--compare <git ref>` also with the code of that version.
// Ends with 1 only when a task got clearly worse, and with 2 when the exam itself went wrong.
import { build } from 'esbuild';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `Gives OpenHub's agent small tasks with a real model, and checks by code whether it did them.

  npm run exam -- --model qwen2.5:7b
  npm run exam -- --model qwen2.5:7b --compare main          the same with the code of another version
  npm run exam -- --url https://api.openai.com/v1 --model <model>     the key comes from BENCHMARK_API_KEY
  npm run exam -- --merge a/now.json a/before.json b/now.json ...     one table from several runs

  --url      an OpenAI-compatible server (default: Ollama on this computer)
  --model    the model to use; it has to be able to use tools
  --engine   direct (Direct BYOK), the only one so far
  --rounds   how often each task runs (default 3; with fewer, nothing is ever called worse)
  --only     only tasks whose name matches, such as "remembers|long-chat"
  --compare  a commit, branch or tag of this repository
  --out      where results go (default: test-results/exam)`;

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const valueOf = (name) => (args.includes(`--${name}`) ? args[args.lastIndexOf(`--${name}`) + 1] : undefined);
const git = (a, options = {}) => execFileSync('git', a, { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, ...options });
const out = path.resolve(valueOf('out') ?? path.join(root, 'test-results', 'exam'));
// In the repository, so that the other version finds its packages here too.
const work = path.join(root, 'test-results', 'exam', `.run-${process.pid}`);

/** One file with the exam and the OpenHub of `dir`. */
async function bundle(dir, outfile, commit) {
  const version = JSON.parse(readFileSync(path.join(dir, 'package.json'), 'utf8')).version;
  await build({ absWorkingDir: dir, entryPoints: [path.join(dir, 'test/benchmark/exam/main.ts')], outfile, bundle: true, platform: 'node', format: 'cjs', target: 'node20', mainFields: ['module', 'main'], external: ['vscode'], define: { OPENHUB_VERSION: JSON.stringify(version), OPENHUB_COMMIT: JSON.stringify(commit) }, logLevel: 'error' });
  return outfile;
}

/** The code of another version in a folder, with the exam of this one: the tasks have to be the same. */
function checkOut(sha) {
  const dir = path.join(work, 'before');
  mkdirSync(dir, { recursive: true });
  // An index of its own: the user's working copy and what is staged are not touched.
  const env = { ...process.env, GIT_INDEX_FILE: path.join(work, 'index') };
  git(['read-tree', sha], { env });
  const files = git(['ls-files', '-z', '--', 'src', 'test/helpers', 'package.json'], { env });
  git(['checkout-index', '-z', '--stdin', `--prefix=${dir.replace(/\\/g, '/')}/`], { env, input: files });
  cpSync(path.join(root, 'test/benchmark'), path.join(dir, 'test/benchmark'), { recursive: true });
  return dir;
}

const run = (file, more, options = {}) => spawnSync(process.execPath, [file, ...more], { cwd: root, stdio: 'inherit', ...options }).status ?? 2;

async function main() {
  if (args.includes('--help') || (!valueOf('model') && !args.includes('--merge'))) return void console.log(HELP);
  const changed = git(['status', '--porcelain', '--', 'src', 'test/benchmark']).trim();
  const now = await bundle(root, path.join(work, 'now.cjs'), git(['rev-parse', 'HEAD']).trim() + (changed ? ' with changes' : ''));
  if (args.includes('--merge')) return run(now, ['--report', ...args.slice(args.indexOf('--merge') + 1).filter((f) => f.endsWith('.json')).map((f) => path.resolve(f)), '--out', out]);

  const ref = valueOf('compare');
  const sides = [];
  if (ref) {
    let sha;
    try {
      sha = git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`]).trim();
    } catch {
      throw new Error(`This repository has no commit "${ref}".`);
    }
    const dir = checkOut(sha);
    const file = await bundle(dir, path.join(dir, 'before.cjs'), sha).catch((err) => {
      throw new Error(`The exam does not work with the code of ${ref}; it is probably too old.\n${err.message}`);
    });
    sides.push(['before', file]);
  }
  sides.push(['now', now]);
  for (const side of ['before', 'now']) rmSync(path.join(out, `${side}.json`), { force: true });
  for (const [side, file] of sides) {
    console.warn(`\n${side === 'now' ? 'This version' : `The version of ${ref}`}:`);
    const status = run(file, [...args, '--out', out, '--side', side]);
    if (status) return status;
  }
  return run(now, ['--report', ...sides.map(([side]) => path.join(out, `${side}.json`)), '--out', out]);
}

let code = 2;
try {
  code = (await main()) ?? 0;
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
} finally {
  rmSync(work, { recursive: true, force: true });
}
process.exit(code);
