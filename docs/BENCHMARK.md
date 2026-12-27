# Memory benchmark

It answers one question with a real model: **does OpenHub's memory save you from saying a correction again?**

## Results

Tasks version 3, Direct BYOK, Ollama, three rounds of each, 26 Dec 2026 ([run](https://github.com/rohit-chandra/openhub/actions/runs/51975256461)):

| | 7B, v0.51.1 | 7B, v0.52.1 | 14B, v0.51.1 | 14B, v0.52.1 |
|---|---|---|---|---|
| **Later chats that kept the rule, memory on** | 17 of 36 | **22 of 36** | 17 of 36 | **27 of 36** |
| Memory off | 2 of 36 | 3 of 36 | 0 of 36 | 1 of 36 |
| Rule typed again by hand | 31 of 36 | 30 of 36 | 35 of 36 | 35 of 36 |
| Having to say it again, compared with no memory | 44% less | **58% less** | 47% less | **74% less** |
| Real rules learned | 20 of 36 | 27 of 36 | 20 of 36 | 30 of 36 |
| One-off remarks offered as a rule | 7 of 36 | 1 of 36 | 0 of 36 | 1 of 36 |
| Unrelated tasks solved with memory | 18 of 18 | 18 of 18 | 17 of 18 | 16 of 18 |

The models are `qwen2.5-coder:7b` and `qwen2.5-coder:14b`. The goal, half fewer repeats, is met with both. Read it with care:

- **Few tasks, a wide range.** The difference between memory on and off is 53 points for 7B (range over tasks 25 to 78) and 72 for 14B (47 to 94).
- **Most of the 12 corrections state the rule in plain words** ("our data classes are always frozen"), which v0.52.1 looks for. On version 2 of the tasks, before that was added, v0.52.1 was no better than v0.51.1 with 7B (19 and 20 of 72): it ended the needless offers and learned fewer rules. The three rules 7B never learned here are those said without such words ("No, sizes in rem, not px").
- 14B failed two of 18 unrelated tasks with memory and none without. Both were ordinary slips (an empty string, a leading zero), one of which it also made with the old memory. So few cannot tell chance from harm.

Version 1 of the tasks found the faults v0.52.1 fixes. One of its rules was also the example in OpenHub's own request, so its numbers are not used.

### Rules said indirectly

Version 4 of the tasks has harder corrections: "Not quite. Text is put together with f-strings, not with + or format()" instead of "in this project always…". Its numbers cannot be compared with those above. Three rounds, 26 Dec 2026 ([run](https://github.com/rohit-chandra/openhub/actions/runs/52044186661)):

| | 7B, v0.53.0 | 7B, v0.54.1 | 14B, v0.53.0 | 14B, v0.54.1 |
|---|---|---|---|---|
| **Later chats that kept the rule, memory on** | 3 of 36 | **30 of 36** | 8 of 36 | **30 of 36** |
| Memory off | 4 of 36 | 4 of 36 | 4 of 36 | 4 of 36 |
| Rule typed again by hand | 30 of 36 | 31 of 36 | 33 of 36 | 34 of 36 |
| Real rules learned | 0 of 36 | 36 of 36 | 6 of 36 | 36 of 36 |
| One-off remarks offered as a rule | 0 of 36 | 0 of 36 | 3 of 36 | 3 of 36 |
| Unrelated tasks solved with memory | 18 of 18 | 16 of 18 | 18 of 18 | 18 of 18 |

- **36 of 36 learned is too good to expect.** The same author wrote these 12 corrections and the patterns that hear them. On 80 corrections from someone who did not know the patterns, OpenHub hears 37 without the model's help (v0.53.0: 4). The rest depends on the model.
- What it does show: once a rule is learned, both models follow it nearly as often as when it is typed again.
- A second run, against v0.54.0, says the same ([run](https://github.com/rohit-chandra/openhub/actions/runs/52061051810)): 7B from 5 to 30 of 36, 14B from 9 to 31.
- The two unrelated tasks 7B failed were chance, as far as so few can tell: in the second run it solved 18 of 18, and 14B 17.
- 14B still offers one of the 12 one-off remarks as a rule nearly every time: "do not begin with a question". It did so before, too.

## How it works

1. In one chat the agent does a small task and the user corrects it ("Colors are given as hsl(), not hex").
2. OpenHub's own code decides whether that is worth keeping and offers it. The user says yes, without changing it.
3. A new chat gets a different task that needs the rule ("Write the CSS for a green message"). Nobody mentions the rule.
4. Code, not a model, checks whether the answer kept it.

The chat, the memory, the choice of what to send and the Direct BYOK engine are the real ones. Only VS Code is a stand-in. Twenty unrelated memories are already in the list, as with a user of some months.

| Part | Tasks | Compared |
|---|---|---|
| Rules | 12 | Memory off, memory on, and the rule typed again by hand (the best this model can do) |
| One-off corrections | 12 | "No, add a third reason" must not be kept |
| Unrelated tasks | 6 | Solved as often with memory as without? The answers are run |

Goals, set in the plan before the first run: having to repeat a correction falls by half; unrelated tasks do not get worse; no more than 5% extra tokens. The last one is judged on real requests, not here: these tasks are so short that every extra token looks large, so the report gives the number of tokens as well.

## Run it

You need Node 22.13 or later and a model behind an OpenAI-compatible address.

```bash
ollama pull qwen2.5-coder:7b
npm run benchmark:memory -- --model qwen2.5-coder:7b
```

- Another server: `--url https://api.openai.com/v1 --model <model>`, with the key in the environment variable `BENCHMARK_API_KEY`. The key is never written anywhere.
- Shorter: `--rounds 1`, `--parts rule`, `--only hsl`. `--help` lists everything.
- A computer without the repository: `npm run benchmark:memory -- --bundle memory-benchmark.cjs` writes one file, which runs there with `node memory-benchmark.cjs --model <model>`.
- On GitHub: **Actions → Memory benchmark → Run workflow**, on the branch to measure. It never starts by itself, because it keeps most of the account's machines busy for one to more than two hours: start it when no pull request waits for CI. It runs three rounds with two free models (`qwen2.5-coder` with 7B and 14B), once with the memory as it is on `main` and once as it is on the branch, each round shared by two machines (`--shard 1/2`), and puts the reports on the run's page. Start it again after a change to the memory (`src/shared/lessons.ts`, `lessonCheck.ts`, `memoryPick.ts`, `ruleCheck.ts`), the Direct BYOK engine or the benchmark itself; anything else gives the same numbers. A second run waits for the first.

Each run writes a report and a `.json` with every answer. The log shows what was learned, for which requests, and every answer that failed, so a verdict can be checked by reading. One round is about 120 requests.

## Reading the numbers

- The range covers the choice of tasks: whole tasks are drawn again, because three rounds of one task are not three independent results. With 12 tasks it is wide.
- *Where it is lost* tells three faults apart: not learned (OpenHub's question or the model), not sent (OpenHub's choice), not followed (the model).
- Runs in which the server failed are left out and counted.

## What it does not show

- The tasks are written by the project, with rules no model can know. How often such rules come up in your work is another question.
- The user in it approves every offer.
- One engine. The memory code is the same for all five, but each CLI has its own instructions around it.
- The model answers with text only: no files are edited and no commands run. Rules that stop a command are tested in `test/e2e/memory.test.ts`.

## Changing it

The tasks are in `test/benchmark/tasks.ts`. Do not tune them, or the memory's prompts, to a result and then report that result. After a change to the tasks raise `TASKS_VERSION`; runs of different versions cannot be merged. A new task needs answers with a known verdict in `samples.ts`. `test/e2e/memoryBenchmark.test.ts` runs the whole benchmark on a model that always obeys and one that never does, so the benchmark itself is tested.
