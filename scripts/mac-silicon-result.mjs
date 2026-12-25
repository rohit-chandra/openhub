#!/usr/bin/env node
// What to do after a run of the Apple silicon workflow (mac-silicon-result.yml calls this):
//   everything passed                    close the open issue, if there is one
//   no machine, or failed the first time run those jobs again, up to MAX_ATTEMPTS runs in all
//   the same job failed twice            open an issue, or add to the open one
//   still no machine after that          say so in the summary; the next night tries again
import { pathToFileURL } from 'node:url';
import { failed, githubApi, jobsOf, say } from './no-machine.mjs';

export const LABEL = 'apple-silicon';
export const MAX_ATTEMPTS = 5;

/**
 * @param {object[]} jobs of this attempt @param {object[]} before the jobs of the attempt before it @param {number} attempt from 1
 * @returns {{ do: 'close' | 'again' | 'issue' | 'nothing', jobs: string[], why: string }}
 */
export function decide(jobs, before, attempt) {
  const names = (list) => list.map((j) => j.name);
  if (jobs.length && jobs.every((j) => j.conclusion === 'success')) return { do: 'close', jobs: [], why: 'Everything passed.' };
  const broken = jobs.filter(failed);
  const twice = broken.filter((j) => before.some((b) => b.name === j.name && failed(b)));
  const waiting = jobs.filter((j) => j.noMachine);
  const last = attempt >= MAX_ATTEMPTS;
  if (twice.length || (broken.length && last)) return { do: 'issue', jobs: names(twice.length ? twice : broken), why: twice.length ? 'Failed twice.' : 'Failed in the last attempt.' };
  if ((broken.length || waiting.length) && !last) return { do: 'again', jobs: names([...broken, ...waiting]), why: waiting.length ? 'GitHub had no Apple silicon machine for every job.' : 'Failed for the first time.' };
  if (waiting.length) return { do: 'nothing', jobs: names(waiting), why: `GitHub had no Apple silicon machine in ${attempt} attempts. The next night tries again.` };
  return { do: 'nothing', jobs: [], why: 'Stopped by a person or by a newer run.' };
}

export async function act(api, runId, attempt) {
  const jobs = await jobsOf(api, runId, attempt);
  const next = decide(jobs, attempt > 1 ? await jobsOf(api, runId, attempt - 1) : [], attempt);
  say(`${next.why}${next.jobs.length ? `\n\n${next.jobs.map((n) => `- ${n}`).join('\n')}` : ''}`);
  if (next.do === 'again') await api('POST', `actions/runs/${runId}/rerun-failed-jobs`);
  if (next.do !== 'close' && next.do !== 'issue') return next;
  const open = (await api('GET', `issues?labels=${LABEL}&state=open&per_page=1`))[0];
  if (next.do === 'close') {
    if (open) {
      await api('POST', `issues/${open.number}/comments`, { body: `Everything passes on Apple silicon again: ${await linkOf(api, runId)}` });
      await api('PATCH', `issues/${open.number}`, { state: 'closed', state_reason: 'completed' });
    }
    return next;
  }
  const links = jobs.filter((j) => next.jobs.includes(j.name)).map((j) => `- [${j.name}](${j.html_url})${stepOf(j)}`);
  const text = `${links.join('\n')}\n\nThe run: ${await linkOf(api, runId)}`;
  if (open) await api('POST', `issues/${open.number}/comments`, { body: `Still failing.\n\n${text}` });
  else await api('POST', 'issues', { title: 'Tests fail on Apple silicon', labels: [LABEL], body: `The nightly tests on an Apple silicon Mac failed twice in a row.\n\n${text}\n\nPull requests and releases do not wait for these tests. This issue closes by itself after the next run that passes.` });
  return next;
}

const linkOf = async (api, runId) => (await api('GET', `actions/runs/${runId}`)).html_url;
const stepOf = (job) => {
  const steps = (job.steps ?? []).filter((s) => s.conclusion === 'failure').map((s) => s.name);
  return steps.length ? `: ${steps.join(', ')}` : '';
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const next = await act(githubApi(), process.env.RUN_ID, Number(process.env.RUN_ATTEMPT));
  console.log(`Done: ${next.do}.`);
}
