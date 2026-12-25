#!/usr/bin/env node
// GitHub cancels a job that gets no machine within about 15 to 20 minutes, and the whole run is red
// although nothing failed. ci-no-machine.yml calls this after a CI run: it runs only those jobs again,
// up to MAX_ATTEMPTS runs in all. A test that failed is never run again here: red has to stay red.
import { appendFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

export const MAX_ATTEMPTS = 4;

/** GitHub's API below this repository, with the workflow's token. */
export const githubApi = ({ GITHUB_API_URL = 'https://api.github.com', GITHUB_REPOSITORY, GH_TOKEN } = process.env) => async (method, rest, body) => {
  const res = await fetch(`${GITHUB_API_URL}/repos/${GITHUB_REPOSITORY}/${rest}`, { method, headers: { accept: 'application/vnd.github+json', authorization: `Bearer ${GH_TOKEN}` }, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(30_000) });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${rest}: GitHub answered ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : undefined;
};

/** A line in the log and in the run's summary. */
export const say = (text) => {
  console.log(text);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
};

export const failed = (job) => job.conclusion === 'failure' || job.conclusion === 'timed_out';

/**
 * The jobs of an attempt, each with `noMachine`. A job that a newer push or a person cancelled while it
 * waited looks the same (cancelled, no steps); only GitHub's note on it tells them apart.
 */
export async function jobsOf(api, runId, attempt) {
  const { jobs } = await api('GET', `actions/runs/${runId}/attempts/${attempt}/jobs?per_page=100`);
  return Promise.all(
    jobs.map(async (job) => {
      const never = job.conclusion === 'cancelled' && !job.steps?.length;
      const notes = never ? await api('GET', `check-runs/${job.id}/annotations`) : [];
      return { ...job, noMachine: notes.some((n) => /not acquired by Runner/i.test(n.message ?? '')) };
    }),
  );
}

export async function act(api, runId, attempt, tell = say) {
  const run = await api('GET', `actions/runs/${runId}`);
  const nothing = (why) => (tell(why), { again: [] });
  if (run.conclusion === 'success') return nothing('The run passed.');
  const jobs = await jobsOf(api, runId, attempt);
  const waiting = jobs.filter((j) => j.noMachine);
  if (!waiting.length) return nothing('No job went without a machine.');
  const list = waiting.map((j) => `- ${j.name}`).join('\n');
  const broken = jobs.filter(failed);
  if (broken.length) return nothing(`Not run again, because these failed:\n\n${broken.map((j) => `- ${j.name}`).join('\n')}`);
  if (attempt >= MAX_ATTEMPTS) return nothing(`GitHub had no machine in ${attempt} attempts for:\n\n${list}\n\nRun the failed jobs again by hand later.`);
  // An old commit's run would stop the run of the newest one: they share a concurrency group.
  const branch = await api('GET', `git/matching-refs/heads/${encodeURI(run.head_branch)}`);
  if (branch.find((b) => b.ref === `refs/heads/${run.head_branch}`)?.object.sha !== run.head_sha) return nothing('Not run again: the branch has moved on or is gone.');
  await api('POST', `actions/runs/${runId}/rerun-failed-jobs`);
  tell(`GitHub had no machine for these jobs. Only they run again (attempt ${attempt + 1} of ${MAX_ATTEMPTS}):\n\n${list}`);
  return { again: waiting.map((j) => j.name) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await act(githubApi(), process.env.RUN_ID, Number(process.env.RUN_ATTEMPT));
