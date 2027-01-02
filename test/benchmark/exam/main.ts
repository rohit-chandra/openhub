import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { ENGINES } from './engines';
import type { ExamEngineId } from './engines';
import { merge, report } from './report';
import type { Run } from './report';
import { runExam } from './run';
import { EXAM_VERSION } from './tasks';

/** Put in by scripts/exam.mjs. */
declare const OPENHUB_VERSION: string;
declare const OPENHUB_COMMIT: string;

/** One side of `npm run exam`, and the report: scripts/exam.mjs starts it (docs/BENCHMARK.md). */
const args = process.argv.slice(2);
const arg = (name: string): string | undefined => (args.includes(`--${name}`) ? args[args.lastIndexOf(`--${name}`) + 1] : undefined);
const out = path.resolve(arg('out') ?? 'test-results/exam');

async function take(): Promise<void> {
  const model = arg('model');
  if (!model) throw new Error('Name a model: --model <model>.');
  const engine = (arg('engine') ?? 'direct') as ExamEngineId;
  if (!Object.keys(ENGINES).includes(engine)) throw new Error(`--engine takes ${Object.keys(ENGINES).join(', ')}.`);
  const rounds = Number(arg('rounds') ?? 3);
  if (!Number.isInteger(rounds) || rounds < 1) throw new Error('--rounds takes a whole number from 1.');
  const url = (arg('url') ?? 'http://127.0.0.1:11434/v1').replace(/\/+$/, '');
  const key = process.env.BENCHMARK_API_KEY;
  const listed = await fetch(`${url}/models`, { headers: key ? { authorization: `Bearer ${key}` } : {} }).catch(() => undefined);
  if (!listed) throw new Error(`Nothing answers at ${url}. Start the model's server first (Ollama: open the app, or run "ollama serve").`);
  if (listed.status === 401) throw new Error(`${url} wants a key. Put it in the environment variable BENCHMARK_API_KEY.`);
  const ids = listed.ok ? (((await listed.json()) as { data?: { id: string }[] }).data?.map((m) => m.id) ?? []) : [];
  if (ids.length && !ids.includes(model)) throw new Error(`${url} has no model "${model}". It has: ${ids.slice(0, 20).join(', ')}`);
  const shown = await fetch(`${url.replace(/\/v1$/, '')}/api/show`, { method: 'POST', body: JSON.stringify({ model }) }).then(async (r) => (r.ok ? ((await r.json()) as { details?: { parameter_size?: string; quantization_level?: string } }).details : undefined)).catch(() => undefined);
  const side = arg('side') === 'before' ? 'before' : 'now';
  const results = await runExam({ baseUrl: url, model, key, engine, rounds, ...(arg('only') ? { only: new RegExp(arg('only')!) } : {}), log: (l) => console.warn(l) });
  const info = [shown?.parameter_size, shown?.quantization_level].filter(Boolean).join(', ');
  const run: Run = { examVersion: EXAM_VERSION, side, openhub: OPENHUB_VERSION, commit: OPENHUB_COMMIT, engine, model, ...(info ? { modelInfo: info } : {}), at: new Date().toISOString(), rounds, results };
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, `${side}.json`), `${JSON.stringify(run, null, 1)}\n`);
}

function tell(files: string[]): number {
  const runs = files.map((f) => JSON.parse(readFileSync(f, 'utf8')) as Run);
  const of = (side: Run['side']) => runs.filter((r) => r.side === side);
  if (!of('now').length) throw new Error('None of these files holds a run of this version (now.json).');
  const { text, worse } = report(merge(of('now')), of('before').length ? merge(of('before')) : undefined);
  mkdirSync(out, { recursive: true });
  writeFileSync(path.join(out, 'report.md'), text);
  process.stdout.write(`${text}\n`);
  return worse.length ? 1 : 0;
}

// 1 means that a task got clearly worse, and nothing else: whatever goes wrong here is 2.
(args[0] === '--report' ? Promise.resolve().then(() => tell(args.slice(1).filter((f) => f.endsWith('.json')))) : take().then(() => 0)).then((code) => process.exit(code), (err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(2);
});
