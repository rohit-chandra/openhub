import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { runMemoryBenchmark } from './memory';
import type { Result } from './memory';
import { report } from './report';
import type { Run } from './report';
import { TASKS_VERSION } from './tasks';

/** Put in by scripts/benchmark-memory.mjs: the file may run on a computer without the repository. */
declare const OPENHUB_VERSION: string;
declare const OPENHUB_COMMIT: string;

/** The command behind `npm run benchmark:memory`: see docs/BENCHMARK.md. */
const HELP = `Measures whether OpenHub's memory saves the user from repeating a correction, with a real model.

  npm run benchmark:memory -- --model qwen2.5-coder:7b
  npm run benchmark:memory -- --url https://api.openai.com/v1 --model <model>     the key comes from BENCHMARK_API_KEY
  npm run benchmark:memory -- --merge a.json b.json                               one report from several runs

  --url      an OpenAI-compatible server (default: Ollama on this computer)
  --model    the model to use
  --rounds   how often each task runs (default 3)
  --parts    rule,one-off,unrelated (default: all)
  --only     only tasks whose name matches
  --shard    a share of the work, as 1/3, for several computers; --merge puts them together
  --out      where results go (default: the folder openhub-benchmark)`;

const args = process.argv.slice(2);
const arg = (name: string): string | undefined => (args.includes(`--${name}`) ? args[args.lastIndexOf(`--${name}`) + 1] : undefined);

function save(run: Run, dir: string): void {
  mkdirSync(dir, { recursive: true });
  const name = `memory-${run.model.replace(/[^\w.-]+/g, '-')}-${run.at.replace(/[:.]/g, '-')}${run.shard ? `-part-${run.shard.replace('/', '-of-')}` : ''}`;
  writeFileSync(path.join(dir, `${name}.json`), `${JSON.stringify(run, null, 1)}\n`);
  writeFileSync(path.join(dir, `${name}.md`), report(run));
  console.log(`\n${report(run)}\nSaved as ${path.join(dir, name)}.json and .md`);
}

async function main(): Promise<void> {
  const out = path.resolve(arg('out') ?? 'openhub-benchmark');
  if (args.includes('--merge')) {
    const runs = args.slice(args.indexOf('--merge') + 1).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(f, 'utf8')) as Run);
    if (!runs.length) throw new Error('Name the .json files to merge.');
    if (new Set(runs.map((r) => `${r.model} ${r.modelInfo} ${r.commit} ${r.tasksVersion}`)).size > 1) throw new Error('These runs are of different models, tasks or versions of OpenHub.');
    // Each run counts its rounds from 1; the shares of one round belong to the same.
    const before = new Map<string, number>();
    const results: Result[] = runs.flatMap((r) => {
      const at = before.get(r.shard ?? '') ?? 0;
      before.set(r.shard ?? '', at + r.rounds);
      return r.results.map((x) => ({ ...x, round: x.round + at }));
    });
    const { shard: _, ...first } = runs[0];
    return save({ ...first, rounds: Math.max(...before.values()), results }, out);
  }
  const model = arg('model');
  if (!model || args.includes('--help')) return void console.log(HELP);
  // Answers are run with Node's `--permission`; without it each would count as wrong.
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 13) || (major === 23 && minor < 5)) throw new Error(`This needs Node 22.13 or later; you have ${process.versions.node}.`);
  const url = (arg('url') ?? 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
  const key = process.env.BENCHMARK_API_KEY;
  const parts = (arg('parts') ?? 'rule,one-off,unrelated').split(',') as Result['part'][];
  if (parts.some((p) => !['rule', 'one-off', 'unrelated'].includes(p))) throw new Error('--parts takes rule, one-off and unrelated.');
  const rounds = Number(arg('rounds') ?? 3);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error('--rounds takes a whole number from 1.');
  const shard = arg('shard')?.split('/').map(Number) as [number, number] | undefined;
  if (shard && !(shard.length === 2 && shard.every(Number.isInteger) && shard[0] >= 1 && shard[0] <= shard[1])) throw new Error('--shard takes a share such as 1/3.');
  const listed = await fetch(`${url}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {} }).catch(() => undefined);
  if (!listed) throw new Error(`Nothing answers at ${url}. Start the model's server first (Ollama: open the app, or run "ollama serve").`);
  if (listed.ok) {
    const ids = ((await listed.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? [];
    if (ids.length && !ids.includes(model)) throw new Error(`${url} has no model "${model}". It has: ${ids.slice(0, 20).join(', ')}`);
  } else if (listed.status === 401) throw new Error(`${url} wants a key. Put it in the environment variable BENCHMARK_API_KEY.`);
  // Ollama says how the model was packed, which matters as much as its name.
  const shown = await fetch(`${url.replace(/\/v1$/, '')}/api/show`, { method: 'POST', body: JSON.stringify({ model }) }).then(async (r) => (r.ok ? ((await r.json()) as { details?: { parameter_size?: string; quantization_level?: string } }).details : undefined)).catch(() => undefined);
  const results = await runMemoryBenchmark({ baseUrl: url, model, key, rounds, parts, ...(arg('only') ? { only: new RegExp(arg('only')!) } : {}), ...(shard ? { shard } : {}), log: (l) => console.log(l) });
  save({ tasksVersion: TASKS_VERSION, openhub: OPENHUB_VERSION, commit: OPENHUB_COMMIT, model, ...(shown ? { modelInfo: [shown.parameter_size, shown.quantization_level].filter(Boolean).join(', ') } : {}), at: new Date().toISOString(), rounds, ...(shard ? { shard: shard.join('/') } : {}), results }, out);
}

main().then(() => process.exit(0), (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
