#!/usr/bin/env node
// A CI run that a workflow started with its own token is followed by nothing: GitHub starts neither the
// Release workflow nor ci-no-machine.yml when it is done, so that workflows cannot start each other for
// ever. Only a direct start of a workflow is allowed. prices.yml calls this after it has started CI for
// the commit it pushed to main: it waits for the run, runs jobs again that got no machine, and starts
// the release of exactly that commit once CI is green. COMMIT: the commit.
import { pathToFileURL } from 'node:url';
import { act, githubApi, say } from './no-machine.mjs';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Looks in a row that GitHub may leave without an answer. */
const MISSES = 10;

export async function follow(api, commit, { every = 30_000, looks = 20, tell = say } = {}) {
  /** Asks again when GitHub does not answer: a hiccup in an hour of waiting is no reason to give up. */
  const get = async (rest) => {
    for (let miss = 1; ; miss++) {
      try {
        return await api('GET', rest);
      } catch (err) {
        if (miss >= MISSES) throw err;
        await wait(every);
      }
    }
  };
  /** Whoever pushed the newer commit has started a CI run that is followed, and it holds this version too. */
  const movedOn = async () => (await get('git/ref/heads/main')).object.sha !== commit;
  const left = () => (tell('main has a newer commit. Its own CI run decides about the release.'), 'moved');

  let run;
  for (let look = 0; !run; look++) {
    run = (await get(`actions/workflows/ci.yml/runs?event=workflow_dispatch&branch=main&head_sha=${commit}`)).workflow_runs[0];
    if (run) break;
    if (await movedOn()) return left();
    if (look >= looks) throw new Error(`No CI run for ${commit} was found. Start CI on main by hand: a run that a person starts releases by itself.`);
    await wait(every);
  }
  tell(`Waiting for CI: ${run.html_url}`);

  // `attempt`: after a start of the jobs without a machine, GitHub shows the old result for a moment.
  for (let attempt = 1; ; ) {
    run = await get(`actions/runs/${run.id}`);
    if (run.status !== 'completed' || run.run_attempt < attempt) {
      await wait(every);
      continue;
    }
    if (await movedOn()) return left();
    if (run.conclusion === 'success') break;
    const { again } = await act(api, run.id, run.run_attempt, tell);
    if (!again.length) throw new Error(`CI is ${run.conclusion}, so nothing is released: ${run.html_url}`);
    attempt = run.run_attempt + 1;
  }
  await api('POST', 'actions/workflows/release.yml/dispatches', { ref: 'main', inputs: { commit } });
  tell('CI is green. The Release workflow is started.');
  return 'released';
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await follow(githubApi(), process.env.COMMIT, { every: Number(process.env.FOLLOW_EVERY_MS) || undefined });
