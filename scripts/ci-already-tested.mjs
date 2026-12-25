#!/usr/bin/env node
// Asks whether CI has tested exactly these files before, so that merging a pull request does not
// run every test a second time. CI's last job leaves an artifact named `ci-passed-<tree>` when
// everything passed; the tree is git's checksum of all files of the commit, so two commits with
// the same tree hold the same code, whatever their history.
//
// It answers `tested=true` only for a green run of ci.yml, in this repository (never a fork),
// that started less than 24 hours ago: CI installs the newest CLIs, so an old answer is worth less.
// Whatever goes wrong here means `tested=false`, and the tests run.
import { execFileSync } from 'node:child_process';
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MARK = 'ci-passed-';
export const MAX_AGE_HOURS = 24;

/** Why a run does not count, or undefined when it does. `run` is GitHub's answer for one workflow run. */
export function whyNot(run, now = Date.now()) {
  if (run.status !== 'completed' || run.conclusion !== 'success') return `it is ${run.conclusion ?? run.status}`;
  if (run.path?.split('@')[0] !== '.github/workflows/ci.yml') return 'it is not a CI run';
  if (!run.repository?.id || run.head_repository?.id !== run.repository.id) return 'it comes from a fork';
  // `created_at` stays the same when failed jobs are run again; `run_started_at` does not.
  const hours = (now - Date.parse(run.created_at)) / 3_600_000;
  if (!(hours >= 0 && hours < MAX_AGE_HOURS)) return `it started more than ${MAX_AGE_HOURS} hours ago`;
  return undefined;
}

/** The green run that tested `tree`, or undefined. `get` fetches a path below the repository. */
export async function findRun(tree, get, now = Date.now(), log = () => {}) {
  const { artifacts = [] } = await get(`actions/artifacts?name=${MARK}${tree}&per_page=100`);
  for (const artifact of artifacts) {
    // The name again: a server that ignores the filter must not turn into a yes.
    if (artifact.expired || artifact.name !== MARK + tree || !artifact.workflow_run?.id) continue;
    const run = await get(`actions/runs/${artifact.workflow_run.id}`);
    const reason = whyNot(run, now);
    if (!reason) return run;
    log(`Run ${run.id} does not count: ${reason}.`);
  }
  return undefined;
}

async function main() {
  const { GITHUB_API_URL = 'https://api.github.com', GITHUB_REPOSITORY, GH_TOKEN, GITHUB_OUTPUT, GITHUB_STEP_SUMMARY } = process.env;
  let run;
  let note;
  try {
    const tree = execFileSync('git', ['rev-parse', 'HEAD^{tree}'], { encoding: 'utf8' }).trim();
    const get = async (rest) => {
      const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${rest}`, { headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GH_TOKEN}` }, signal: AbortSignal.timeout(15_000) });
      if (!res.ok) throw new Error(`GitHub answered ${res.status}`);
      return res.json();
    };
    run = await findRun(tree, get, Date.now(), console.log);
    note = run ? `These exact files passed CI in ${run.html_url} (${run.event}, ${run.created_at}). The tests are not run again.` : 'These files have not passed CI in the last 24 hours. Every test runs.';
  } catch (err) {
    run = undefined;
    note = `Could not look for an earlier run (${err.message}). Every test runs.`;
  }
  console.log(note);
  if (GITHUB_STEP_SUMMARY) appendFileSync(GITHUB_STEP_SUMMARY, `${note}\n`);
  if (GITHUB_OUTPUT) appendFileSync(GITHUB_OUTPUT, `tested=${Boolean(run)}\n`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
