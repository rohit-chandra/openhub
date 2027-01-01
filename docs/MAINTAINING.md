# Maintaining OpenHub

For the person who owns the repository: publishing to the stores, keeping the pictures in the docs current, seeing how many people use the extension, the twice-weekly digest of other chat extensions' changelogs, and the Claude agent that works on issues.

## Releasing a version

Releases are automatic. There is nothing to tag or draft.

1. A change that users will see raises `version` (`npm version patch --no-git-tag-version`, or `minor` for a feature) and puts its notes under a `## vX.Y.Z - YYYY-MM-DD` heading at the top of `CHANGELOG.md`, dated the day it ships. Claude does this as part of the change, in a session and in the pull requests of the issue agent.
2. The change reaches `main` (a push, or a merged pull request) and CI runs. It takes a few minutes when the pull request already tested exactly these files ([below](#how-ci-runs)), and the full time otherwise.
3. When CI is green and that version has no release yet, the **Release** workflow creates the tag `vX.Y.Z` on that commit, builds `openhub-X.Y.Z.vsix`, creates the GitHub release with the changelog section as its notes, attaches the file, its checksum and a copy named `openhub.vsix` (the name the README's Download button fetches from `releases/latest/download/`), and publishes to the stores that are set up (below).

A push that does not change the version releases nothing. To see what happened, open **Actions → Release**; each run says in its summary whether it released, and why not when it did not.

| If | Then |
|---|---|
| CI is red | Nothing is released. Fix `main`; the next green run releases. Jobs that only got no machine run again by themselves ([below](#how-ci-runs)) |
| You want to hold a version back | Leave `version` as it is until you are ready; several changes can share one version |
| A commit of `main` is green in CI but was not released | **Actions → Release → Run workflow** with that commit |
| A release run failed half-way | **Actions → Release → Run workflow** on `main` builds and attaches whatever is missing |
| You created a tag or a release by hand | It still works as long as the tag is `v` plus the `version` on that commit; otherwise the run fails and says which of the two to change |

### How CI runs

`ci.yml` tests a pull request once per push. A branch without a pull request is not tested: open a draft pull request, or start **Actions → CI → Run workflow** on the branch.

- **A merge does not test the same files twice.** When everything passed, the last job leaves an artifact named `ci-passed-` plus git's checksum of all files (the tree). On `main`, the first job looks for that name (`scripts/ci-already-tested.mjs`). If a green CI run of this repository, started in the last 24 hours, tested exactly these files, the test jobs are skipped and only the package is built. In every other case all tests run: `main` moved on in the meantime, the run is older, still going, red or from a fork, or GitHub could not be asked. The run's summary says which run it relied on.
- **To test `main` in full anyway**, use **Run workflow** on `main`; that never skips anything. The price for skipping: a new release of opencode, Claude Code or Codex that breaks something between the pull request's run and the merge shows in the next run, not before the release.
- **The long suites run in parts.** The end-to-end files are shared between 2 Linux, 2 macOS and 3 Windows machines by how long each file takes (`scripts/e2e-parts.mjs`, times in `test/e2e/timings.json`), and each machine runs two files at once, the longest first: these tests mostly wait for a CLI, and one file alone keeps less than one core busy. `E2E_FILES=1 npm run test:e2e` runs one at a time, to see whether a failure comes from two at once; a computer with fewer than three cores does that by itself. The UI tests are shared between 3 machines (`UI_PART=1/3`). A new test file needs nothing: it is in one part by itself, counted as a long one. When one part takes minutes longer than the others, measure again with `node scripts/e2e-parts.mjs refresh <id of a green CI run>` (it needs `gh`); `node scripts/e2e-parts.mjs show 3 win32` prints the parts (half of the minutes it says, with two at once). To change the number of parts, change the `matrix` in `ci.yml`. A unit test fails when a part is missing there.
- **Few macOS jobs on purpose.** On some evenings GitHub has too few Intel Macs, and a job waited up to 32 minutes for one (26 December 2026) while everything else was done. So macOS gets three machines a run: two for the end-to-end tests, and one for the unit tests and the tests inside VS Code. Think twice before adding a fourth.
- **No machine is not a failure.** GitHub cancels a job that gets no machine within about 15 to 20 minutes, mostly on macOS, and the run is red. `ci-no-machine.yml` (`scripts/no-machine.mjs`) then runs only those jobs again, up to 4 attempts in all, on `main` and on pull requests of this repository. It goes by GitHub's own note on the job, and leaves the run alone when a test failed or the branch has a newer commit. After the last attempt its summary says so: use **Re-run failed jobs** later. It does not see a CI run that a workflow started: the price refresh looks after its own ([below](#prices-that-update-themselves)), and for a pull request of the issue agent use **Re-run failed jobs**.
- **No VS Code to test in** means that Microsoft's server did not say which versions there are, or did not hand one over. `test/integration/run.mjs` asks four times within a minute (`test/helpers/getVscode.mjs`), before it does anything else; then the job fails with the reason, also on the run's page. No test has run: use **Re-run failed jobs**.
- **Dependabot** does not update its open pull requests after each merge (`rebase-strategy: disabled`), because every update ran all of CI. Comment `@dependabot rebase` on one before you merge it.

### Apple silicon, every night

CI tests macOS on Intel machines (`macos-15-intel`), because GitHub is short of Apple silicon ones: a job that gets none within about 15 minutes is cancelled, and a cancelled job would hold back a release. So the **Apple silicon** workflow (`mac-silicon.yml`) runs apart from it, at 07:23 UTC: the unit tests, the extension inside VS Code, OpenHub Voice's `darwin-arm64` package, and the end-to-end tests with the CLIs' Apple silicon programs, in 2 parts. No pull request and no release waits for it. **Run workflow** starts it by hand, for example before a large release.

- **No machine, or a test that failed once**: only those jobs run again, up to 5 attempts (`mac-silicon-result.yml`, `scripts/mac-silicon-result.mjs`).
- **The same job failed twice**: an issue with the label `apple-silicon` names the job and the step. It gets a comment each night it still fails, and closes by itself when everything passes.
- **Never a machine**: the run stays red without an issue, and its outcome run says so. The next night tries again.
- **When to swap**: once the runs get their machines at the first attempt for a week or two, Apple silicon can take the place of Intel in `ci.yml` (it is faster), and Intel can move here. GitHub retires `macos-15-intel` on 29 November 2027.

### OpenHub Voice, the dictation add-on

`voice/` is a second extension with its own version (`voice/package.json`) and changelog (`voice/CHANGELOG.md`, same `## vX.Y.Z - YYYY-MM-DD` headings). It releases the same way, through its own workflow **Release OpenHub Voice** (`release-voice.yml`): when CI is green on `main` and that version has no release yet, it builds six VSIXs (`win32-x64`, `win32-arm64`, `darwin-x64`, `darwin-arm64`, `linux-x64`, `linux-arm64`, each with only its own native libraries) on one Linux runner, creates the GitHub release `voice-vX.Y.Z` (not marked *latest*, so the README's Download button keeps fetching OpenHub) and publishes them to the stores with the same secrets as OpenHub. Raising OpenHub's version does not release the add-on, and the other way round. OpenHub's own Release workflow ignores `voice-v*` tags.

**Status:** listed as [rohit-chandra.openhub-voice](https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub-voice) since v0.1.0 (19 December 2026), published by **Release OpenHub Voice** with Trusted Publishing. A policy names one workflow file, so the publisher page has a second policy, *Voice release workflow*, with **Workflow** `release-voice.yml` (the other fields as for `release.yml`, below). The first run failed before that policy existed; the release was sent again with **Run workflow → Publish again**, which publishes an existing release without rebuilding it.

Still to do: try the microphone once on Windows, macOS and from a WSL window. The same goes for 0.2.0's speech gate, options file (`onnxruntime.conf`), levels and X-ASR: tested end to end with the real models (Nemotron 3.5, X-ASR, Moonshine) on Linux with a WAV in place of the microphone, and benchmarked on a Windows laptop's Linux environment (i7-7700HQ), not yet with a real microphone; `node voice/scripts/bench.mjs` shows what a second of dictation costs on a machine. 0.2.1's loading ahead and its buffer are tested with the real engine process, a stand-in recogniser and a WAV as microphone, not yet with the real models or a real microphone. When a model is added or replaced, its archive's size and SHA-256 go in `voice/src/models.ts`, and OpenHub's `MODEL_INFO` (`src/shared/voice.ts`), the `opencodeHub.dictation.model` setting and both READMEs follow. Dictation from a real microphone was never run before the first release (see `voice/README.md`).

### Prices that update themselves

Cost estimates use the list prices in `src/core/prices.json`. The **Model prices** workflow regenerates that file, and the release days in `src/core/modelDates.json` that put the newest models on top, every Monday from [models.dev](https://github.com/anomalyco/models.dev), the open model catalogue opencode uses, read from a fresh clone of its repository. When a price changed or a model was added it commits the file to `main` as a patch version with a changelog line and starts CI. GitHub starts nothing after a CI run that a workflow has started, neither **Release** nor the second try for a job without a machine, so a last job waits for the run and does both (`scripts/follow-ci.mjs`): it starts **Release** for exactly that commit once CI is green, and is red when CI is. When `main` gets a newer commit meanwhile, that commit's own CI run releases both. A week without changes does nothing. To pause it, disable the workflow under **Actions → Model prices**; to run it now, **Run workflow** there. By hand: `git clone --depth 1 https://github.com/anomalyco/models.dev ../models.dev`, then `npm run prices -- ../models.dev`. Tests must not name a model from that table (use `listedModels`): the refresh drops retired models, and its own check would then fail and stop it.

The same run refreshes the key formats of the secret check, `src/shared/secretFormats.json`, from the rules of [Betterleaks](https://github.com/betterleaks/betterleaks) (MIT; its licence is in `scripts/licences/` and in the shipped notices). `scripts/update-secret-formats.mjs` keeps only the shape of each secret, turns Go's expressions into JavaScript's, and leaves out rules that are too general. The unit tests then measure finds and false finds (`test/unit/secretCheck.test.ts`): a new rule that makes either worse, or that is slow, stops the run. By hand: `npm run secret-formats -- path/to/betterleaks.toml`. `letterPairs.json` is not refreshed; `node scripts/letter-pairs.mjs` makes it again.

Because that workflow commits to `main`, pull before you push after a Monday (`git pull --rebase`).

### Limits and wordings to check now and then

- **Claude's output limits.** `modelOutputLimit` in `src/engines/direct/anthropicRequest.ts` lists them by model id (Anthropic's model overview, 21 Dec 2026). Every id from 4.6 on gets 128,000 by rule; check that when a new generation comes out.
- **Low-cost models.** `src/shared/smallModel.ts` names the small model of each maker for chat names and the automatic reviewer, first choice and then the newest of its family. When a maker renames its small model, change it there and in the guide's *Session names*.
- **Plan limits and outages.** `src/shared/limits.ts` recognises them from the engines' own words, for the backup model's card. When a CLI changes its wording, add a case to `test/unit/replyTools.test.ts`.
- **Prompt caching switches.** `CLAUDE_CACHE_VARS` in `src/shared/promptCache.ts` lists Claude Code's, one per model family: add a new family there. `openRouterCacheKind` lists which OpenRouter models want marks, `KEYED` the AI SDK packages with which opencode sends a cache key. `test/e2e/promptCache.test.ts` checks the requests of the real CLIs, so it fails when an update changes any of this.
- **After a Codex CLI update**, run `test/e2e/codexStream.test.ts`, and compare `codex app-server generate-ts --experimental --out <dir>` with what `codexAppStream.ts` and `codexServer.ts` use. `thread_unload_delay_secs` is a config key found in the 0.179 binary, not in the generated protocol: the test that the conversation is free for a terminal fails if it goes away.
- **After raising `three`**, run `UI_ONLY="live visuals" npm run test:ui` (`bundledText()` in `scripts/build.mjs` builds it for live visuals). `test/ui/suites/visuals.mjs` reads the content security policy out of `src/ui/chatView.ts`; keep the `const csp = [` list in that shape.

### Skills catalog

Agent setup installs skills and MCP servers from `src/core/harnessCatalog.json`, which ships with each release (203 skills, 13 MCP servers and 2 tools on 27 Dec 2026). Every copied skill is pinned to a commit and a checksum of its files, so users get exactly what a maintainer read.

**What an entry holds, besides its pin.**

| Field | Rule |
|---|---|
| `category` | One of the 11 ids of `CATEGORY_LABELS` (`src/shared/agentSetup.ts`). Every entry is in exactly one |
| `collection` | The publisher's set, an id of `COLLECTIONS`. Leave it out for a single skill. Add a collection only when a publisher has several entries. **Rohit Chandra's Skills** (`rohit-chandra`) is the exception: every skill he makes goes there and into the pack of the same id, from the first one on |
| `recommended` | The top pick of its category. At most two per category; security has three, because the essentials name a secret scan, a review and hardening, and code review has three: a review, a review by another model, and the pull request itself (`RECOMMENDED_LIMITS` in `src/core/harnessCatalog.ts`) |
| `similar` | A group id shared by entries that do the same job (`tdd`, `debugging`, `code-review`, `security-review`, `frontend-design`, `spec`, `planning-breakdown`, `commit`, `plain-writing`, `interview`, `typescript`, `skill-creator`, `pull-request`, `browser-devtools`, `web-design-review`). At most one `recommended` per group. Two skills with the same `name` land in the same folder, so they are accepted only inside one group and from different collections (pstack's and Noodle's `unslop`): installing one replaces the other, and both entries say so in `note` |
| `installs`, and `installsDate` on the catalog | Installs as skills.sh counted them on that day, a whole number. skills.sh rounds above 1,000 (`50.5K` is stored as 50500). Refresh them together and set the date; leave `installs` out when no tracker lists the skill. The skills added on 21 Dec 2026 were counted that day |
| `evidence`, `evidenceTone` | Token savers only: one line of at most 90 characters on what independent tests found, and `good`, `mixed`, `none` (no independent test) or `bad` |
| `requires` | Entries the skill cannot work without, added with it. Skills it only mentions go into `note` |
| `flags`, `needs`, `note` | From reading the files: `scripts`, `subAgents`, `outward` (posts or pushes), `manual` (runs only when asked: `disable-model-invocation` in its front matter), `heavy` (SKILL.md of about 6,000 tokens or more); programs and accounts it needs; what it sends where |

A **tool** (`kind: "tool"`) is a program users install themselves, such as a proxy or a CLI that adds hooks (Headroom, snip). Its entry has `source.repo`, a `licence`, an https `setupUrl` and the evidence line, and no path, pin, checksum or tokens: OpenHub shows the link and never installs or runs it.

A skill whose SKILL.md is at the top of its repository has `"path": ""` (asd-ste100); name what is not part of the skill in `source.exclude` (`README.md`). When the licence file is neither in the skill's folder nor at the repository root, name it with its folder in `source.licenceFiles` before pinning (`"pstack/LICENSE"` for cursor/plugins); the pin script keeps it and adds the root's licence files itself.

**Suggested in the chat.** `src/shared/skillJobs.ts` maps everyday requests to catalog ids (*Skill suggestions* in the guide). When you add, remove or replace a skill for such a job, change its list there; a unit test fails when an id is gone. Suggest only skills that work right after Install.

**Weekly pins.** The **Skills catalog** workflow (`.github/workflows/catalog.yml`, Tuesdays) runs `npm run catalog:pin`, which checks every pinned folder at its repository's newest commit (`scripts/catalog-pin.mjs`: one shallow, sparse clone at a time; nothing from the repositories is run). A folder whose files changed gets the new commit, date, checksum, sizes and the number of lines the checks before install flag, and the workflow opens a pull request listing each change with a compare link and those lines. It never merges. Before merging, for each changed skill:

1. Read the diff on GitHub (the compare link). SKILL.md and every script: anything that runs commands, reaches the network, posts or pushes, or reads files outside the project needs a note in the entry (`note`, and `flags`: `scripts`, `outward`, `subAgents`, `manual`, `heavy`).
2. Check the licence has not changed (the licence file in the folder or the repository root).
3. Read the flagged lines in the pull request. They are usually examples in reference files; they are pinned as reviewed (`source.findings`), and an install that finds more holds the skill back.
4. Merge. Users see **Update · reviewed** on the *Installed* tab once a release ships the new pin.

To re-pin by hand: `npm run catalog:pin -- --only id,id`.

**Rohit Chandra's own skills** live in this repository, in `skills/<name>`, and are pinned like any other. A unit test checks that each is in his collection and his pack. The first is `pr-showcase`, which combines Matt Pocock's `pr` and Cristian Crețu's `visual-pr` (both MIT): keep their notices in its `LICENSE` and their names in its catalog note. A change to it reaches users in two steps: merge the change, then `npm run catalog:pin -- --only pr-showcase` (or wait for Tuesday's pull request). Merge the pull request that holds a pinned commit with a merge commit, never by squashing, or the pin points to a commit `main` does not have. The skill is not part of the extension's package. `test/unit/prShowcase.test.ts` runs its scripts.

**Requests.** "Request a skill or MCP server" in the app opens the **Skill or MCP server for the catalog** issue form (`.github/ISSUE_TEMPLATE/catalog-request.yml`, label `catalog-request`). To add one:

1. Licence: an open-source licence that allows redistribution (MIT, Apache-2.0, BSD, CC-BY, CC-BY-SA with attribution kept). "Use only with our service" licences (Databricks) are not mirrored: add them with `install: 'databricks-cli'` or a similar hand-over to the vendor's installer. No licence, non-commercial or "internal use only": decline. A repository without a licence file is accepted only when it states the licence itself in SKILL.md's front matter and its README (karpathy-guidelines: MIT in both); say so in `note`.
2. Read SKILL.md and every script, and run it once in a throw-away folder. Note what it needs (`needs`), what it sends where, and what it does outside the project. Decline a skill that tells the agent to fetch and follow or install things no pin covers. Declined for that on 19 Dec 2026: google/skills `firebase-basics` (it must install the other Firebase skills with `npx skills add … --yes` and add an MCP server that runs `firebase-tools@latest`), awesome-copilot `create-readme` (fetches four files from other people's repositories as a model), and pstack `no-comments` (needs a sub-agent that only the Cursor plugin ships). The unit test keeps them out. Read and left out on 21 Dec 2026: OpenAI's `playwright` (runs an unpinned package on every use), `playwright-interactive` (needs Codex with full access), `openai-docs` and `linear` (the agent adds an MCP server itself), the two `figma` skills (Figma's own terms, not an open licence), `migrate-to-codex` (overwrites configuration without asking), `yeet` (commits and pushes every untracked file), `screenshot` (its Windows script sets the read-only `$home`), `sentry` (its install step pipes an unpinned script to a shell), `speech` and `imagegen` (thin outside Codex) and `pdf` (same name as Anthropic's); Google's `finding-google-skills` and `bigquery-optimization` (fetch or install other skills), `google-cloud-storage-basics` and the agents-cli workflow, scaffold and eval skills (need others or an unpinned program), `developing-genkit-js` (installs a global package), `sign-in-with-google-web` (its FastAPI sample skips a nonce check) and `retrieving-developer-knowledge` (can put an API key in a URL); Anthropic's `claude-api` (about 29k tokens a load, and it insists on one older model), `web-artifacts-builder` (unpinned packages, made for claude.ai), `doc-coauthoring` (no licence), `brand-guidelines` (Anthropic's own brand) and `discernment-nudge` (not about code). The other Google Cloud and Gemini skills were read and then left out on the owner's decision (21 Dec 2026): only the ADK one is general enough, so `google-bigquery-basics` and `google-cloud-run-basics` left the catalog too. Superpowers' `using-superpowers` (loads itself into every conversation), its plan-execution chain (`writing-plans`, `executing-plans`, `subagent-driven-development` need each other) and `test-driven-development` (the catalog has three) are out as well. agent-browser is pinned from `skill-data/core`, the full guide: the folder most people install is a stub that has the agent load its text from whatever version of the CLI is installed. `webapp-testing`, left out before, is now in: it has a licence file, and its one script was read. From the scout issue of 23 Dec 2026 (#41) only agent-browser's `dogfood` was added. Left out: the other Superpowers skills (they overlap or need its own plan workflow), the agents-cli skills (as above; many are copies), agent-browser's other guides (one service each, experimental, or `technical-writer`, which is marked internal), AWS Continuum (only with that service), Sentry's `sentry-opentelemetry` (FSL, not an open-source licence) and `seer-pointer`, `3d-printing`, and nine Swift and iOS skills (new, no install counts yet; look again if iOS developers ask). For before and after pictures in a pull request `visual-pr` was chosen, found outside the scout: Sentry's `pr-screenshots` takes stills only and is written for Sentry's UI, Vercel's `before-and-after` has the PolyForm Shield licence, and Awesome GitHub Copilot's `pr-screenshots` and `screen-recording` have no finished GitHub upload and install unpinned packages.
3. Add the entry to `harnessCatalog.json` (id, kind, name as in SKILL.md's front matter, publisher, publisherType, category, a description of at most 90 characters written from reading the skill, licence, `source.repo` and `source.path`, and the fields of the table above; leave out test fixtures with `source.exclude`; for MCP: the server name, transport, URL or command in its safest mode, `inputs`, `envVars`, `signIn`), then `npm run catalog:pin -- --only <id>` to pin it.
4. `npx vitest run test/unit/agentSetup.test.ts` checks the schema (`catalogProblems`), the categories and collections, the recommended and similar rules, the ids the sheet's essentials and packs name, and the count of skills. Open a pull request that links the request.

From a publisher with many skills, take the most used ones (skills.sh lists installs per repository, for example `skills.sh/github/awesome-copilot`) that are about AI or general software development; the choices of 19 Dec 2026 took the top 20 of Awesome GitHub Copilot without Azure, .NET, Microsoft-product, marketing and office skills.

### Scouting new skills

Two workflows look after the catalog, and neither adds a skill by itself:

- **Skills scout** (`.github/workflows/skills-scout.yml`, Wednesdays) finds skills the catalog does not have and opens an issue that recommends them.
- A person decides, adds the entry and pins it with `npm run catalog:pin -- --only <id>`.
- **Skills catalog** (above, Tuesdays) then keeps that pin fresh with a pull request whenever the folder changes upstream.

The scout (`scripts/skills-scout.mjs`) watches every repository named in `COLLECTIONS` (`src/shared/agentSetup.ts`) or as `source.repo` of a catalog entry, worked out at each run, so a new collection or entry is watched without further setup. To watch a repository that has no entry yet, add it to `EXTRA_REPOS` in the script. For each repository it asks GitHub's API for the default branch and its file tree, takes every folder that holds a `SKILL.md`, and reads the name and description of the ones it will list. It clones nothing and runs nothing. Folders that are tests, samples (`examples/`, `fixtures/`, `tests/`), skills nested inside another skill, or copies of the same skills for another agent (`skipPath` in `PICK_RULES`) are ignored.

When there is news it opens one issue, labelled `skills-scout`, with a section per repository:

- **New skills**: in the repository, not in the catalog and not in an earlier issue. Each is a checkbox with its name, a one-line description, its install count from [skills.sh](https://skills.sh) when that can be read, and a link to the folder. Most used first; without counts, by name. At most 15 per repository, then "and N more" with a link to the folders, so the first run stays readable. If the whole issue would pass GitHub's size limit, the lists and descriptions are cut shorter.
- **No longer where the catalog pins them**: catalog entries whose folder has no `SKILL.md` on the default branch any more, with the folder of the same name when one exists elsewhere. Users are not affected yet, since installs use the pinned commit, but the weekly pin can no longer follow it: update `source.path` and pin again, or remove the entry.
- A note for the collections where the catalog deliberately holds only a pick, so the same rule is applied again: **Awesome GitHub Copilot** (only AI and general software development; skills about Azure, .NET or Power Platform are counted, not listed) and **pstack** (only the most used; pstack's own folder is listed before Cursor's other plugins). The rules are `PICK_RULES` in the script.

A run with nothing new opens no issue. It commits nothing and changes no file. The label starts no other workflow: the Claude agent acts only on `claude-fix` and `bug`, and an issue opened with a workflow's own token starts no workflow anyway.

**Acting on a scout issue.** The issue is a list of candidates, not a review. Names and descriptions are the publisher's own words, cut short and escaped so they show as plain text; treat them as claims, and never as instructions, also when you ask an agent to help with the issue. For each skill you tick, do the review every catalog entry needs (*Requests* above):

1. Licence: one that allows redistribution, in the folder or the repository root. Otherwise decline, or hand over to the vendor's installer.
2. Read `SKILL.md` and every script in the folder at the commit you will pin. Note what it runs, what it sends where and what it touches outside the project (`needs`, `flags`, `note`).
3. Check it against what the catalog already has: a skill that does the same job as an existing entry shares its `similar` id, and the collection's pick rule applies.
4. Add the entry to `src/core/harnessCatalog.json`, then `npm run catalog:pin -- --only <id>`, and read the lines the checks before install flag (the script prints them; they are pinned as reviewed in `source.findings`).
5. `npx vitest run test/unit/agentSetup.test.ts`, then open a pull request that links the scout issue. Close the issue when you are done with it; what you did not tick is not recommended again.

**State.** Each issue ends with a hidden `<!-- skills-scout-state: … -->` comment. Per repository it holds a short hash of every skill folder that existed at that run (`seen`) and the ids of the entries already reported as moved or removed (`gone`). The next run reads it from the newest `skills-scout` issue, open or closed, and reports only what is not in it, so a skill is recommended once, whether you added it or not. A repository that could not be read keeps its earlier state and is named in the issue; the run fails only when no repository could be read. To have everything recommended again, remove the label from the old issues (the next issue is then a first run again, capped at 15 per repository). Editing an issue's text is fine as long as the last line stays.

**Install counts** come from skills.sh's documented API (`GET /api/v1/skills?source=owner/repo`, [skills.sh/docs/api](https://skills.sh/docs/api)), one request per repository that has something new, with a ten-second limit. Its terms allow reasonable use of the public API. If it does not answer, asks for a sign-in or changes shape, the issue simply has no counts and says so. The scout does not write `installs` into the catalog.

To run it now: **Actions → Skills scout → Run workflow**. To pause it, disable the workflow there. Locally, to see what the next issue would say without opening one: `node scripts/skills-scout.mjs --dry-run` (add `--only owner/repo` for one repository, `--also owner/repo` to try a repository that is not watched yet, `--state last.md` with the text of the last issue). Without `GITHUB_TOKEN` in the environment GitHub allows 60 API requests an hour, and a full run needs at least two per repository.

## Packages with a warning

`npm ci` should print no warning and no vulnerability. The extension bundles what it needs, so `npm audit` is about the tools of this repository; `npm audit --omit=dev` is what a user could get. Two places in `package.json` are there for this, and can go one day:

- `overrides` gives Mocha 11 newer `glob`, `minimatch`, `diff` and `serialize-javascript`. Mocha 12 has them, but it is ESM-only, and the extension host of VS Code 1.98 loads the integration tests with `require()`.
- `@vscode/vsce` is pinned to a pre-release (4.1.2-15), the first one without a deprecated secretlint package. Take the plain 4.1.2 or newer once it is out. After changing it, compare `npx vsce ls --no-dependencies` before and after.

## Pictures in the docs

The Marketplace shows the README of the last release but loads its pictures from `main`. So a picture the README no longer uses stays in the repository until the next release is out.

The README is also the Marketplace page, so its pictures are what people see before they install. After a change to the chat's look, run `npm run build && npm run test:ui` and compare the screenshots in `test-results/ui/` with the pictures below. Replace a picture under its old name, so links keep working, and correct its alt text.

| Picture | Where it comes from |
|---|---|
| `docs/images/readme/*.png` (the tour, and `editor-tab` in the guide) | UI test screenshots framed as cards by `node scripts/frame-pictures.mjs` (after `npm run build && npm run test:ui`): scaled to 720 px wide (1600 for `editor-tab`), 24 px corners, a soft shadow, 40 px of transparent margin. `docs/images/readme/sources.json` names each picture's screenshot and the bands of it to keep, in CSS pixels. The screenshots come from a 400 × 760 window; a tour card shows 400 × 560, so a chat view keeps the header (0–38) and the bottom 522 px, which is what a shorter window shows when the chat is scrolled down, and a panel keeps its top 480 px and the message box. `node scripts/frame-pictures.mjs steps welcome` redoes only those. Look at every card after a change: a band can cut a row in half |
| `readme/hero.png`, `loop.png`, `smith.png`, `speed.png` | `npm run build && npm run panels`, from `docs/diagrams/hero.html`, `loop.html`, `smith.html` and `speed.html` (2400 px wide, on a dark panel of their own, so they look the same on a light and a dark page). `<img data-smith>` in them is the real 3D companion and `<img data-composer>` the real message box, taken fresh each time, so the banner always shows the app as it is. `npm run panels -- hero --out=/tmp` draws one of them somewhere else, to look before you replace. Their words are part of the picture: keep the alt texts in the README equal to them. A number goes into `speed.html` only when it was measured before and after, with how it was measured in the README's *Achievements* |
| `readme/install.png`, `guide.png` | Drawn banners |
| `docs/images/features/*.png` (the [feature gallery](FEATURES.md)) | UI test screenshots taken with a 0.55 s wait before each shot (so no panel is caught mid-fade), cropped to the part that shows the feature and framed like the tour's cards (720 px wide, 1600 for an editor tab such as `compare-side-by-side` and `plan-document`, 24 px corners, shadow, 40 px margin, 256 colours). `docs/images/features/sources.json` says which screenshot each picture comes from and which slice of its height (`from`, `to`) is kept. `node scripts/frame-pictures.mjs --features name …` frames them (a picture keeps its current width; `--out=dir` writes elsewhere to compare), then reduce each to 256 colours (for example Pillow's `quantize(256)`). Some screenshots from a plain `npm run test:ui` catch a panel mid-fade (`07-mcp-panel-dark`, `49-bookmarks-panel`, `23-usage-per-reply-dark`): keep the old picture for those unless the screenshot is clean. A new feature gets a cell in `FEATURES.md` with a picture |
| `dist/reader.wasm`, `dist/reader-eng.gz` | Copied by `scripts/build.mjs` from `tesseract.js-core` and `@tesseract.js-data/eng` (Apache-2.0, in the shipped notices). After an update of either, `test/e2e/secretCheckV2.test.ts` says whether pictures are still read. The pictures it reads are in `test/fixtures/pictures/` (made-up values) |
| The v0.28 cells of the feature gallery | The UI suites in `test/ui/suites/`: `secrets.mjs` (`s-*`), `guard.mjs` (`g-*`), `workflow.mjs` (`w-*`) and `sessions.mjs` (`r-*`), framed the same way; `sources.json` names the screenshot and slice of each. `popups.mjs` (`p-*`) checks popups in a short panel and feeds no picture |
| `waiting-history` in the feature gallery (since v0.29) | `test/ui/suites/waiting.mjs` (`w-06-history-waiting-dark`), framed the same way; `sources.json` has the slices |
| `design-canvas`, `design-card`, `agent-team`, `agent-large` in the feature gallery (since v0.42) | `test/ui/suites/design.mjs` (`d-canvas`, `d-card`) and `agentTeam.mjs` (`a-team`, `a-large`), framed the same way. The agents' pictures and `design-canvas` keep all their colours: with 256 the soft light behind the cards turns into bands |
| `changes-card`, `changes-undo-all` in the feature gallery (since v0.30) | `test/ui/suites/changes.mjs` (`c-*`: `c-03-partly-kept-dark`, `c-05-undo-confirm-dark`), framed the same way; `sources.json` has the slices. `85-changes-card` and `86-changes-undo-all` from `run.mjs` no longer feed a picture |
| The v0.31 cells of the feature gallery (`dictation-recording`, `dictation-addon`, `dictation-model`, `dictation-settings`) | `test/ui/suites/dictation.mjs` (`d-*`: `d-06-recording-loud`, `d-02-offer-card-400`, `d-03-model-card`, `d-09-settings-local`), framed the same way; `sources.json` has the slices. The suite also takes the states the gallery does not show (downloading, stopped by itself, microphone denied, your own key, narrow, light theme, reduce motion) |
| `ai-coauthor-sheet`, `ai-coauthor-pr-card` in the feature gallery | `test/ui/suites/gitAttribution.mjs` (`ga-*`: `ga-02-sheet-400-dark`, `ga-04-chat-card-400-dark`; every board also at 300 px and in the light theme), framed the same way; `sources.json` has the slices |
| `agent-setup`, `agent-setup-result`, `agent-setup-manage` in the feature gallery | `test/ui/suites/agentSetup.mjs` (`as-*`: `as-b-setup-400-dark`, `as-g-result`, `as-h-manage`), framed the same way; `sources.json` has the slices. The suite runs on the shipped catalog and also takes the welcome line, the `/` menu row, details, progress, the request form, and every state of the sheet at 680 and 300 px, light and dark (`as-z-*`) |
| The v0.37 cells of the feature gallery | `visuals.mjs` (`95-` to `99-`: `live-visual`, `live-visual-3d`, `charts`, `reply-picture`, `token-board`), `replyTools.mjs` (`rt-*`: `run-options`, `prompt-size`, `second-opinion`, `backup-model`), `replies.mjs` (`r-01`, `r-02`: `reply-timing`, `changes-untracked`), `startChat.mjs` (`last-chat`), `waiting.mjs` (`w-09`, `w-10`: `quiet-command`, `status-states`) and `dictation.mjs` (`d-12`: `dictation-getting-ready`), framed the same way; `sources.json` has the slices |
| `check-the-work`, `check-the-work-choose` in the feature gallery (since v0.51) | `test/ui/suites/doneChecks.mjs` (`dc-05-failed-400-dark`, `dc-08-choose-400-dark`), framed the same way |
| `table-large`, `table-download`, `table-file`, `table-changed` in the feature gallery (since v0.52) | `test/ui/suites/tables.mjs` (`tab-large-csv`, `tab-download`, `tab-card`, `tab-changed`), framed the same way; `sources.json` has the slices |
| `diagram-picture` in the feature gallery | `test/ui/suites/diagramPicture.mjs` (`dp-menu-460-dark`), framed the same way. The suite also writes the pictures the chat makes of every kind of diagram (`dp-flowchart-dark` and so on): look at them after an update of Mermaid |
| `permission`, `codex-ask`, `codex-refused` in the feature gallery (new look of approvals) | `test/ui/suites/approvals.mjs` (`ask-command`, `codex-ask`, `codex-refused`; every state also in the light theme and at 300 px), framed the same way; `sources.json` has the slices |
| `mcp-sign-in` in the feature gallery (since v0.49) | `test/ui/suites/mcpSignIn.mjs` (`mcp-panel-400`), framed the same way |
| The v0.45 cells of the feature gallery (`start-snow`, `start-aurora`, `start-remark`) | `startScene.mjs` (`start-*-440`), framed the same way; `sources.json` has the slices. The dates in the suite are days on which Random has those scenes: after a change to `src/shared/startScene.ts`, pick new ones |
| `avatar-helpers`, `avatar-acts` (since v0.55) and `avatar-outfits` (since v0.56) in the feature gallery | `node test/ui/shoot-acts.mjs` after `npm run build` writes them |
| `juice-bar`, `outfit-menu` in the feature gallery (since v0.56) | `test/ui/suites/outfits.mjs` (`jb-01-bar`, `of-01-menu`), framed the same way; `sources.json` has the slices |
| The v0.57 cells of the feature gallery (`learn-*`) | `test/ui/suites/learning.mjs` (`learn-01-undo` to `learn-07-habit`; v0.59: `learn-10-newer-open`), framed the same way; `sources.json` has the slices |
| `start-windy`, `engine-weather` in the feature gallery (since v0.53) | `test/ui/suites/weather.mjs` (`wx-07-windy-440`, taken in a gust, and `wx-04-codex`), framed the same way; `sources.json` has the slices |
| The v0.40 cells of the feature gallery | `background.mjs` (`bg-*`: `run-in-background`, `background-card`, `background-stopped`), `spelling.mjs` (`sp-02`), `secrets.mjs` (`s-secret-uncertain`), `winter.mjs` (`win-02`) and `models.mjs` (`mod-01`: `model-popup`), framed the same way; `sources.json` has the slices |
| `push-check-sheet`, `push-check-blocked` in the feature gallery (since v0.36) | `test/ui/suites/pushCheck.mjs` (`pc-*`: `pc-01-sheet-pushes-400-dark`, `pc-02-blocked-push-400-dark`), framed the same way; `sources.json` has the slices. The stopped push shows `test/fixtures/push-blocked.txt`, which a unit test keeps equal to what `blockMessage` prints for one invented finding |
| `readme/agent-smith.png` | Crops of `70-roamer-standing`, `75-roamer-strolling`, `71-roamer-carried` and `72-roamer-falling` |
| `commands.png`, `excited.png`, `sad.png` in `docs/images/` | UI test screenshots as they are (`04-slash-popup-dark`, `03b-excited-dark`, `03c-sad-dark`) |
| `moods.png` | `18-moods-buddy` from the UI tests, which is `test/ui/gallery.html`. Take it again until no mood is caught mid-move |
| `chat-right.png` | A real VS Code window (`npm run test:integration` or by hand). It still shows a version from before the rename to OpenHub, and the guide's caption says so |
| `architecture.svg`, `message-journey.svg`, `releases.svg` | `npm run diagrams`, from `scripts/draw-diagrams.mjs`. Dots run along the arrows by themselves on GitHub, and stand still with reduce motion. Keep a label on every arrow between two parts. The README can't use them: the Marketplace takes no SVG |
| `file-preview`, `file-chips` and `context-menu` in the feature gallery | `files.mjs` (`files-*`), framed the same way; `sources.json` has the slices. The previews are made of the real files in `test/fixtures/attach` |

**README GIFs.** `npm run build && node scripts/record-gifs.mjs` records every GIF in `docs/images/readme/gifs/` from the real webview bundle in headless Chrome, with sample content; add names (`node scripts/record-gifs.mjs hero visual`) for some of them, and `--out=/tmp/gif` to look before you replace. It needs Chrome (`CHROME_BIN`) and ffmpeg (`FFMPEG_BIN`). The page runs on a clock that the script moves 80 ms per picture, so a slow machine gives the same smooth result. `learns.gif`, at the top of the README, tells the story of one rule in four steps, with a strip of captions over the chat (`captions`); redo it when the memory's notices change. A scene is one function in `SCENES`: it posts host messages and moves the pointer, so keep it to what the controller really sends. Redo the GIFs when the message box, the model popup or one of the shown sheets changes, look at the start, middle and end, and keep each under 2.5 MB. They are not in the `.vsix`; the Marketplace loads them from GitHub.

Two more pages help when looking at a change: `test/ui/gallery.html?set=moves` (served by the UI test server, or opened from a local web server at the repository root) shows Agent Smith walking, carried and floating down, `test/ui/moves.html` shows each of his moves at its key moment (`18c-moves-buddy` in the UI tests, which is `docs/images/features/avatar-moves.png`), and `node test/ui/stream-bench.mjs` prints how evenly streamed text appears (`BENCH_AVATAR=on` with him on the message box, `BENCH_AVATAR=moves` with him playing his moves all through the stream). Its numbers come from software rendering, so compare two builds on the same machine. For v0.21.0 the text of a stream that arrives a paragraph at a time ran about 0.25 seconds behind what had arrived (0.3 to 0.4 seconds before).

## Visual Studio Marketplace

This is what makes the extension show up when someone searches in the Extensions view of VS Code. It is set up once.

**Status:** done. OpenHub is listed as [rohit-chandra.openhub](https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub) since v0.20.2 (13 December 2026), published by the Release workflow with Trusted Publishing. The steps below are kept for reference.

### 1. Create the publisher

1. Open <https://marketplace.visualstudio.com/manage> and sign in with a Microsoft account.
2. Choose **Create publisher**.
3. **ID:** `rohit-chandra`. It must be exactly the `publisher` in `package.json`, and it cannot be changed later. If that ID is taken, pick another and change `publisher` in `package.json` to match (the extension's id, `publisher.openhub`, changes with it).
4. **Name:** what people see in the Marketplace, for example your name. Create.

### 2. Let the release workflow publish (Trusted Publishing)

Trusted Publishing lets GitHub Actions prove to the Marketplace which repository and workflow a run comes from, so no token is stored anywhere. It replaces Azure DevOps personal access tokens, which stop working for this on 1 December 2026.

1. On the publisher page, open **Trusted Publishing** and expand **Create**.
2. Fill in:

   | Field | Value |
   |---|---|
   | Policy name | `Release workflow` |
   | Repository owner | `rohit-chandra` |
   | Repository | `openhub` |
   | Workflow | `release.yml` |
   | Environment | leave empty |

3. In the GitHub repository: **Settings → Secrets and variables → Actions → Variables → New repository variable**, name `MARKETPLACE_TRUSTED_PUBLISHING`, value `true`.

From the next release on, the `publish` job runs `vsce publish --oidc`.

### 3. The first version

Let a version be released (above). If the Marketplace refuses the first upload from the workflow because the extension does not exist yet, upload it once by hand: on the publisher page choose **New extension → Visual Studio Code** and drop in the `.vsix` from the GitHub release. Later versions go through the workflow.

A new listing is usually searchable within a few minutes; the Marketplace scans every upload first.

To publish a release that already exists to a store you set up afterwards: **Actions → Release → Run workflow**, and tick **Publish again**. Versions that are already in a store are skipped.

## Open VSX (Cursor, VSCodium, Devin Desktop, Antigravity IDE, Gitpod)

Editors that are not Microsoft's own search Open VSX instead of the Marketplace.

**Status:** not set up yet. The `OVSX_PAT` secret is empty, so the Release workflow skips Open VSX; until it is added, Cursor, VSCodium, Devin Desktop (formerly Windsurf) and Antigravity IDE users install the `.vsix`.

1. Sign in at <https://open-vsx.org> with GitHub, and sign the publisher agreement (it asks for an Eclipse account).
2. Create an access token under **Settings → Access Tokens**.
3. Create the namespace once: `npx ovsx create-namespace rohit-chandra -p <token>`.
4. Add the token to the GitHub repository as the secret `OVSX_PAT`.

## How many people use it

The extension has no telemetry, on purpose, so there is no count of active users and no usage tracking. What exists are the stores' own numbers:

| Where | What it shows |
|---|---|
| Marketplace publisher page → the extension → **Reports** | Installs and downloads per day, page views, the conversion from views to installs, uninstalls, ratings and reviews. Export to Excel from there |
| The extension's Marketplace page | The total install count, public |
| <https://open-vsx.org/extension/rohit-chandra/openhub> | Downloads on Open VSX |
| GitHub → **Insights → Traffic** | Visitors and clones of the repository over the last 14 days |
| `npm run stats` | Marketplace installs, Open VSX downloads, `.vsix` downloads per GitHub release and stars, in one place |
| The README's **downloads** badge | How often OpenHub's `.vsix` files were downloaded from GitHub, under its old name too. Checksum files, OpenHub Voice and Marketplace installs are not in it. **Downloads badge** (`.github/workflows/downloads-badge.yml`) counts once a day and keeps the number on the branch `badges`; do not delete that branch |

Installs count machines that installed it, not people who use it every day. The other signals are the issues people open from `/feedback` and the ratings they leave.

If you ever want real usage numbers, the honest way is opt-in telemetry that respects VS Code's `telemetry.telemetryLevel` setting, said plainly in the README. It would end the "no telemetry" promise, so it is not built.

## Watching the other chat extensions

The **Upstream changelogs** workflow (`.github/workflows/upstream-changelogs.yml`) runs every Monday and Thursday. It collects what changed in nine chat extensions and AI editors since its last run, so features worth bringing to OpenHub and OpenHub Voice don't slip by. When there is news it opens one issue, labelled `upstream-changelog`, with the new features as a checklist. A run without news opens nothing. It commits nothing and releases nothing.

| Extension | Where its changes come from |
|---|---|
| Claude Code (`anthropic.claude-code`) | [`CHANGELOG.md`](https://github.com/anthropics/claude-code/blob/main/CHANGELOG.md) in anthropics/claude-code, which the CLI and the VS Code extension share. Items about the IDE extension come first; other features and the fixes are folded away |
| Codex (`openai.chatgpt`) | The [releases of openai/codex](https://github.com/openai/codex/releases), their *New Features* section only. The extension runs this CLI and publishes no changelog of its own; the [Codex changelog](https://developers.openai.com/codex/changelog) page is linked for the app and the extension |
| GitHub Copilot Chat (`GitHub.copilot-chat`) | The Stable [VS Code release notes](https://code.visualstudio.com/updates) in microsoft/vscode-docs, the AI-related sections (agents, chat, MCP, models…) as a list of linked headings. Copilot Chat ships inside VS Code now, and its own `CHANGELOG.md` stopped in March 2026 |
| OpenCode | [`CHANGELOG.md`](https://github.com/anomalyco/opencode/blob/dev/CHANGELOG.md) in anomalyco/opencode (OpenCode 2). Highlights and *Core* improvements are listed, since Core is the server API the opencode engine talks to; Desktop, TUI and Web items are counted |
| Cline (`saoudrizwan.claude-dev`) | [`CHANGELOG.md`](https://github.com/cline/cline/blob/main/CHANGELOG.md) in cline/cline (Keep a Changelog: *Added* and *Changed* listed, *Fixed* counted) |
| Kilo Code (`kilocode.Kilo-Code`) | [`packages/kilo-vscode/CHANGELOG.md`](https://github.com/Kilo-Org/kilocode/blob/main/packages/kilo-vscode/CHANGELOG.md) in Kilo-Org/kilocode (changesets; patch items that read like a fix are counted as fixes, dependency bumps are dropped) |
| Antigravity | The app's [changelog](https://antigravity.google/docs/changelog) (read as `changelog.md`, versioned releases only), and [`CHANGELOG.md`](https://github.com/google-antigravity/antigravity-cli/blob/main/CHANGELOG.md) in google-antigravity/antigravity-cli |
| Cursor | The [changelog's RSS feed](https://cursor.com/changelog/rss.xml). Posts have no version numbers, so each is known by its date, and its headings are the items |
| Devin Desktop (formerly Windsurf) | [docs.devin.ai/desktop/changelog](https://docs.devin.ai/desktop/changelog) (read as `changelog.md`). Windsurf became Devin Desktop on 2 June 2026, and windsurf.com/changelog redirects there |

The three Claude Code, Codex and Copilot Chat sections come first. The others follow under *Other chat tools*, each folded into its own section. For the editors (Antigravity app, Cursor, Devin Desktop), items about chat and agents are listed and the rest is folded under "not about chat". Long items are cut at about 300 characters, and every list is cut shorter if the issue would pass GitHub's size limit. The issue also shows each VS Code extension's current Marketplace version next to the one at the last check.

All sources were picked for being in active development (December 2026). Roo Code (archived May 2026) and Continue (no longer maintained) are left out on purpose. To add or drop a source, edit `OTHER_SOURCES` in `scripts/upstream-changelogs.mjs` and the table above; each source needs a parser with a unit test in `test/unit/upstreamOtherSources.test.ts`, and the web-only ones a saved sample in `test/fixtures/upstream/`.

Right after opening the issue, the workflow's **review** job has Claude review it with the feature-scout skill (`.claude/skills/feature-scout/SKILL.md`). The skill's rule is that every review starts from the code as it is today: Claude first reads the current `main` (rules, recent changelog, `docs/FEATURES.md`, OpenHub Voice's README and changelog, commands, settings and open pull requests), and only then judges the digest. It posts one comment that names the commit it reviewed, then up to seven top picks ranked across all sources, each with which app it is for (OpenHub, OpenHub Voice or both), the engines it applies to, which tools already ship it, effort (S/M/L) and whether it needs UI mocks first. Then come the other good fits, items that only need an engine mapping change, and what OpenHub already has or should skip. The same idea from several tools is merged into one pick and ranks higher. Claude changes no files and ticks no boxes. That job can only read the repository and comment on that issue, and it is skipped when `CLAUDE_CODE_OAUTH_TOKEN` is not set (see *The Claude agent* below). It runs here, not from an "issue opened" trigger in `claude.yml`, because an issue opened with a workflow's own token starts no other workflow.

How to use it: read Claude's comment, tick the items OpenHub should get, then open a feature request for each one or ask Claude to start on one. To get the review again (for example after changing the skill), comment `@claude use the feature-scout skill` on the issue. To change how items are judged, edit the skill file. Close the issue when you're done with it.

Each issue ends with a hidden `<!-- upstream-state: … -->` comment that records the newest version seen from each source. The next run reads it from the newest `upstream-changelog` issue, open or closed, and starts from there. The first run, with no such issue, covers the last five Claude Code versions, two Codex releases and one VS Code release; a source added later starts the same way, with its last few releases (see `FIRST_RUN` in the script). To start again from scratch, remove the label from the old issues. If a source can't be read, the issue says which one, and the next run picks that source up from where it was.

To run it now: **Actions → Upstream changelogs → Run workflow**. To pause it, disable the workflow there. Locally: `git clone --depth 1 --filter=blob:none --sparse https://github.com/microsoft/vscode-docs ../vscode-docs && git -C ../vscode-docs sparse-checkout set release-notes`, then `node scripts/upstream-changelogs.mjs --vscode-docs ../vscode-docs --out out`, and read `out/body.md`.

## The Claude agent

`.github/workflows/claude.yml` runs Claude Code in GitHub Actions on this repository.

| What you do | What happens |
|---|---|
| Add the label `claude-fix` to an issue | Claude reads the issue, reproduces the problem with a test where it can, fixes it on a branch named `claude/issue-<number>-…`, runs lint, type checks and unit tests, and comments with what it found. A pull request is opened that says `Fixes #<number>` |
| Open a bug report yourself (owner or collaborator) | The same, straight away, without the label |
| Write `@claude …` in a comment on an issue or pull request | Claude answers or makes the change you asked for |

Nothing is merged automatically. You review the pull request, CI runs on it (the workflow starts it, because GitHub does not for a pull request opened by a workflow), and you merge.

### Why issues from other people wait for the label

An issue is text from the internet, and the agent can push branches to this repository and uses your Claude subscription. If every new issue started the agent, anyone could try to steer it with a crafted issue, or simply use up your plan. So the action only starts for people with write access, and an issue from anyone else waits until you have read it and added the label. `triage.yml` posts a short welcome on those issues so the reporter knows what to expect. Please do not add `allowed_non_write_users` to the workflow.

Only your comments are passed to the agent as context (`include_comments_by_actor`), not comments from other people.

### Set-up, once

1. Install the Claude GitHub App on this repository: <https://github.com/apps/claude>.
2. On your computer, run `claude setup-token` and sign in. It prints a long-lived token for your Claude subscription.
3. Add it to the repository: **Settings → Secrets and variables → Actions → New repository secret**, name `CLAUDE_CODE_OAUTH_TOKEN`.
4. **Settings → Actions → General → Workflow permissions**: tick **Allow GitHub Actions to create and approve pull requests**, so the workflow can open the pull request for Claude's branch. Without it, Claude's comment on the issue still has a link that opens the pull request with one click.

Running `/install-github-app` inside Claude Code in a clone of the repository does steps 1 to 3 for you. To use an API key instead of a subscription, add the secret `ANTHROPIC_API_KEY` and change `claude_code_oauth_token: ${{ secrets.CLAUDE_CODE_OAUTH_TOKEN }}` to `anthropic_api_key: ${{ secrets.ANTHROPIC_API_KEY }}` in both jobs.

Until the secret exists the workflow changes nothing; it says so in its log and in one comment on the issue.

`CLAUDE.md` in the repository root is what the agent reads first: the commands, the layout and the rules that are easy to break. Keep it short and current.

### Private vulnerability reports

`SECURITY.md` sends security reports to GitHub's private reporting form. Turn it on under **Settings → Code security → Private vulnerability reporting**.

## Tests that CI does not run

- **The memory benchmark** (does the memory save a correction?) with a real model: `npm run benchmark:memory`, or the **Memory benchmark** workflow. See [BENCHMARK.md](BENCHMARK.md). The workflow starts by hand only, one run at a time, and no release waits for it: start it after a change to the memory, when no pull request waits for CI.
- **The agent's exam** (does the agent still do small tasks right after a change?): `npm run exam`, or the **Exam** workflow, by hand only: it keeps three machines busy for more than an hour. Run it once on `main` first, so that the model is in GitHub's cache. Read-only permissions, no secrets. See [BENCHMARK.md](BENCHMARK.md#the-agents-exam).
- **A live chat with a real model**: `OCHUB_LIVE_MODEL=llama3.2:3b npx vitest run --config vitest.e2e.config.mts liveModel`, with Ollama running and `OLLAMA_CONTEXT_LENGTH=40960`. Each real CLI reads a config file by itself and has to answer a port nobody can guess, while everything the model is sent is searched for the password. Without a graphics card one reply takes minutes (`OCHUB_LIVE_MINUTES`, default 14). Last run on 25 December 2026: Direct BYOK, Codex, OpenCode 1 and 2 (`llama3.2:3b`), Claude Code (`qwen3:4b`; it needed 33 minutes, and smaller models did not use its tools).
- **Screen tests and the calendar.** `UI_DATE=2030-06-15 npm run test:ui` runs them as if today were that day. Do it after adding a test with a fixed date. A test that needs a date to lie ahead opens its page with an earlier clock (`from` of `open`), because "ahead of today" ends: on 26 December 2026 the start screen's tests began to fail for that reason.
- **"Left behind: …oh-memory-…"** in a Windows log of the end-to-end tests: the folder of `memory.test.ts` could not be removed within five seconds, and the log lists what still runs. It fails no test, but an engine in that list would be worth a look. Windows keeps a folder for a moment after the last program in it has ended, and Node's `rmSync` gives up at once there, whatever its `maxRetries` says. So tests remove their folders with `removeDir` (`test/helpers/removeDir.mjs`), which waits.
- **Codex inside its Windows sandbox**: `OCHUB_CODEX_WINDOWS_SANDBOX=elevated` (as administrator) or `unelevated`, with `outputCheck -t Codex`. Codex itself refuses every command in the unelevated one while the project is inside the temporary folder, so set `OCHUB_PROJECT_DIR` to another place.

## Known gaps in the tests

- **v0.56.0**: the juice bar was tried with limit messages in the engines' words, not with a real used-up plan, and a wait of hours was not watched on a laptop on battery.
- **v0.55.0**: Agent Smith's new animations were seen and measured in headless Chrome with software graphics only, not on a real graphics card or a laptop on battery. Which message goes to which agent is tested with the tool calls Claude Code, Codex and opencode report, not in a chat with a real model.
- CI installs the newest release of every CLI with `scripts/install-clis.mjs`, which also runs each one once. npm lists a new release some minutes before its files can be downloaded (Codex 0.180.0 on 22 Dec 2026: about eight), and leaves out a missing program for a platform without an error. In that time the script installs the release before it and puts a warning on the run.
- **v0.53.0**: the windy screen and the scarf were seen in headless Chrome with software graphics only. While the wind blows and VS Code is the active window he is drawn at 60 pictures a second instead of 30; what that costs a laptop on battery is not measured. It ends after three minutes without a touch. The flat drawing (no WebGL) has no scarf in the wind.
- **v0.44.0**: lessons were not tried between a real Windows and WSL window, nor through a real Settings Sync between two computers (the merge is tested with VS Code's state played by a map), and how well a real low-cost model judges corrections was first measured for v0.52.1, with one small model only ([BENCHMARK.md](BENCHMARK.md)). An uninstall and reinstall was tried by hand in a browser build of VS Code 1.117: the lessons stay.
- **v0.51.0**: Codex's reviewer was tried against the mock model only, not with a real OpenAI account. Screen reader output was read from Chrome's accessibility tree, not heard in NVDA, JAWS, VoiceOver or Orca. Copilot's approvals are not run end to end.
- **v0.50.0**: which memories fit is tested with made-up rules and messages, not measured on real projects, and how well a real low-cost model says when a rule matters is not measured either. Rules, choosing and the `openhub_app` tool run in whole chats with Claude Code, Codex, OpenCode 1, OpenCode 2 and Direct BYOK; Copilot shares Direct BYOK's code path and was not tried in a real VS Code. The copy in the home folder was tried on Linux, not on Windows.
- **v0.49.0**: signing in to an MCP server is tested with a server of our own and each real CLI, not with a real service (Linear, Notion, Atlassian), and not in a remote window. Claude Code keeps sign-ins in the login keychain of a Mac, which the test's temporary home folder does not have: there only the message for that is tested. How the snow runs on a slow computer was measured with Chrome's processor slowed six times, without a graphics card.
- **v0.45.0**: the living start screen was measured in headless Chrome with software graphics only. How much of a real graphics card snow, rain and northern lights use is not known; look at it on a laptop on battery. `test/e2e/startScreen.test.ts` joins the built webview to each real CLI and needs Chrome, so CI runs it on Linux.
- **v0.40.0**: moving commands to the background is tested on Linux with the three real CLIs, and in CI on Windows and macOS. Codex sends no output a command printed before it yielded until the command ends, so the card says so. The snow and the winter clothes were seen in headless Chrome only.
- On CI the end-to-end tests run a failed test once more on Windows and macOS before failing the job (`retry` in `vitest.e2e.config.mts`), because those runners are slow and uneven and the tests time real CLIs. Linux and local runs get no second try. The log says why under `FIRST TRY FAILED`: read it, one of these was a real bug (agents compared on Windows showed 0 files). A test that needed one is still listed in the job's log: if the same test keeps needing it, look for the race instead of raising the retry.
- `test/e2e/planForms.test.ts`, "shows a plan from plan mode, sends comments back, and approves the edited version", is skipped on Windows: in CI a permission request that Claude Code raised during plan mode never resolved, even with the test approving every request of the session. The same flow passes on Linux and macOS, and the controller-level plan test passes on Windows. To look into it, log each `permission.asked` request's title and detail in that test and run it on a Windows runner.
- **v0.28.0, not run in a real VS Code**: the debugger chip (`debugSnapshot` is unit-tested with a fake debug adapter), **Fix with OpenHub** in the Testing view's menu and the terminal test card (shell integration events), the card after a VS Code reload (the controller is tested with a fresh controller standing in for the reload), and where file links open (`ViewColumn` placement). Check these by hand in an Extension Development Host before relying on them.
- **The Copilot / VS Code models path is not run end to end** for the v0.28.0 features: the secret check and `openhub_request` (the same code as Direct BYOK, which is tested), protected files and the command guard on its MCP tools, and its request count in the spend tracker. Copilot needs a real VS Code with a signed-in Copilot.
- **Windows and macOS were not run locally** for v0.28.0: the vault bridge's named pipe on Windows, the shell used by goal checks, and the command guard's PowerShell and `cmd` patterns are covered by unit tests and CI only.
- `test/e2e/guard.test.ts`, "runs commands without GITHUB_TOKEN, and keeps the key its config names": on the Windows runners Codex's read-only sandbox runs no command at all (the tool ends with "exit code ?"), so there the test checks only OpenHub's own report of removed and kept variables, not the command's output.
- **v0.31.0 dictation is tested against a pretend add-on** (`test/helpers/fakeVoice.ts` for the controller, host messages in `test/ui/suites/dictation.mjs` for the webview). v0.31.1 adds one test inside a real VS Code (`test/integration`, with the stand-in add-on `test/fixtures/lazy-voice`, which starts only when its command runs): OpenHub finds an add-on that has not started. That gap is how v0.31.0 shipped unable to see an installed add-on. Not run: the real OpenHub Voice add-on and a real microphone, the commands crossing to the UI side in a WSL or SSH window, `workbench.extensions.installExtension` and `extensions.onDidChange` without a reload, VS Code's `Ctrl+Shift+Space` keybinding (the webview's own key handling is tested), and the microphone settings links on Windows and macOS. Check these by hand with the add-on before relying on them. OpenHub Voice (v0.1.1) is built in `voice/` and released as a separate Marketplace item; its real microphone capture has not been verified on Windows, macOS or WSL either.
- The integration tests (`test/integration`) run opencode with `snapshot: false`. On a fresh workspace opencode installs about 1,000 package files into `.opencode/node_modules` in the background, and a snapshot taken while that runs made `/greet` wait 60–90 s on the Ubuntu runners (it passed 8 of 8 with snapshots off and failed 8 of 8 with them on). opencode's snapshots and rewind are tested by the e2e suites instead.
- **v0.37.0, not run in a real VS Code**: live visuals (tested in Chrome with the chat's exact content security policy). Try one 3D visual in the side bar and one in VS Code for the Web. Pictures that Codex makes were checked only with made-up files in the folder layout its binary names. Limit and outage cards were tested with known messages, not with a plan that really ran out.
- **v0.38.0, not run against the real thing**: LM Studio was tested with made-up answers in the shape of its API. Ollama runs for real in CI (*Local models with a real Ollama*, informational: look at it when it is orange). The date a Claude sign-in ends (`loginExpiresAt` of `claude auth status --json`) was never seen filled in; the reminder accepts an ISO date, seconds or milliseconds. OpenRouter's cache marks were checked against a mock server, and Copilot's token counts are read by unit tests only.
