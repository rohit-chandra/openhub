import { spawnSync } from 'node:child_process';

/** How answers are judged: by code, never by a model. Pure except `works`, which runs the answer. */

/** The code blocks of an answer, or all of it when it has none. */
export function code(answer: string): string {
  const blocks = [...answer.matchAll(/```[^\n]*\n([\s\S]*?)(?:```|$)/g)].map((m) => m[1].trim());
  return (blocks.length ? blocks.join('\n') : answer).trim();
}

/** Without comments: "// never throw" breaks no rule. Strings stay, also those with // in them. */
const withoutComments = (t: string, mark: RegExp): string => t.replace(mark, (m, string: string | undefined) => string ?? ' ');
export const js = (answer: string): string => withoutComments(code(answer), /("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\/\*[\s\S]*?\*\/|\/\/[^\n]*/g);
export const py = (answer: string): string => withoutComments(code(answer), /("""[\s\S]*?"""|'''[\s\S]*?'''|"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*')|#[^\n]*/g);
/** In SQL the comments are what counts. */
export const sql = code;
/** A command, also one in single backticks or after a `$`. */
export const command = (answer: string): string => code(answer).replace(/`/g, '').replace(/^\s*\$\s+/gm, '');
/** One line of text, without the quotes and marks a model puts around it. */
export const text = (answer: string): string => code(answer).replace(/^[\s"'`*]+|[\s"'`*]+$/g, '');

export const has = (t: string, what: RegExp): boolean => what.test(t);

/** Runs an answer's function in a process of its own that may touch neither files nor other programs. */
export function works(answer: string, call: string, cases: readonly (readonly [readonly unknown[], unknown])[]): boolean {
  const body = code(answer).replace(/^\s*export\s+default\s+(?=function|class)/gm, '').replace(/^\s*export\s+default\s+.*$/gm, '').replace(/^\s*export\s+(?=const|let|function|class)/gm, '').replace(/^\s*export\s*\{.*$/gm, '');
  const check = `const __out = (${JSON.stringify(cases.map((c) => c[0]))}).map((a) => ${call}(...a)); process.stdout.write('\\n@@' + JSON.stringify(__out));`;
  // `module` for answers that end in module.exports.
  const r = spawnSync(process.execPath, ['--permission', '--input-type=commonjs', '-e', `${body}\n;${check}`], { encoding: 'utf8', timeout: 5_000, env: process.platform === 'win32' ? { SystemRoot: process.env.SystemRoot } : {} });
  const out = r.stdout?.split('\n@@').pop();
  return r.status === 0 && out === JSON.stringify(cases.map((c) => c[1]));
}

/* ------------------------------------------------------------------ numbers */

export const mean = (list: readonly number[]): number => (list.length ? list.reduce((a, b) => a + b, 0) / list.length : NaN);

/** The same numbers each time, so a report can be made again. */
function random(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The mean over tasks and its 95% range. Repeats of one task are not independent, so whole tasks
 * are drawn (a cluster bootstrap): with twelve tasks the range is wide, as it should be.
 */
export function overTasks(perTask: readonly number[], draws = 10_000): { mean: number; low: number; high: number } {
  if (!perTask.length) return { mean: NaN, low: NaN, high: NaN };
  const r = random(20261226);
  const means = Array.from({ length: draws }, () => mean(perTask.map(() => perTask[Math.floor(r() * perTask.length)]))).sort((a, b) => a - b);
  return { mean: mean(perTask), low: means[Math.floor(draws * 0.025)], high: means[Math.ceil(draws * 0.975) - 1] };
}
