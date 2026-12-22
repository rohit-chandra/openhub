import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { CardLine, ProjectCard } from '../shared/projectCard';

const MAX_FILES = 20_000;
const LISTED = 400;

const read = (root: string, file: string): Promise<string | undefined> => fs.readFile(path.join(root, file), 'utf8').catch(() => undefined);
const json = (text: string | undefined): Record<string, unknown> | undefined => {
  try {
    return text ? (JSON.parse(text) as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
};

/** The project's files as git sees them (ignored ones left out); outside a repository, the first two levels. */
export async function projectFiles(root: string, git = 'git'): Promise<string[]> {
  const listed = await new Promise<string | undefined>((done) => execFile(git, ['-c', 'core.quotePath=false', 'ls-files', '--cached', '--others', '--exclude-standard'], { cwd: root, maxBuffer: 32 * 1024 * 1024, timeout: 10_000, windowsHide: true }, (err, out) => done(err ? undefined : out)));
  if (listed !== undefined) return listed.split('\n').filter(Boolean).slice(0, MAX_FILES);
  const out: string[] = [];
  for (const e of await fs.readdir(root, { withFileTypes: true }).catch(() => [])) {
    if (e.name.startsWith('.') || e.name === 'node_modules') continue;
    if (!e.isDirectory()) out.push(e.name);
    else for (const f of await fs.readdir(path.join(root, e.name)).catch(() => [])) out.push(`${e.name}/${f}`);
  }
  return out.slice(0, MAX_FILES);
}

/** A list short enough for a small model: whole when it fits, otherwise the folders with their file counts first. */
export function shortFileList(files: readonly string[], max = LISTED): string[] {
  if (files.length <= max) return [...files];
  const folders = new Map<string, number>();
  for (const f of files) {
    const parts = f.split('/').slice(0, -1);
    for (let i = 1; i <= Math.min(3, parts.length); i++) {
      const d = parts.slice(0, i).join('/');
      folders.set(d, (folders.get(d) ?? 0) + 1);
    }
  }
  const top = files.filter((f) => !f.includes('/')).slice(0, 60);
  return [...top, ...[...folders].sort((a, b) => b[1] - a[1]).map(([d]) => d)].slice(0, max);
}

/** The commands the project's own files name. Nothing is run and nothing is guessed. */
export async function scanCommands(root: string): Promise<CardLine[]> {
  const lines: CardLine[] = [];
  const add = (found: Record<string, string>) => {
    for (const [label, value] of Object.entries(found)) if (!lines.some((l) => l.label === label)) lines.push({ label, value, kind: 'command' });
  };
  const has = async (f: string) => (await fs.stat(path.join(root, f)).catch(() => undefined)) !== undefined;
  const pkg = json(await read(root, 'package.json'));
  if (pkg) {
    const pm = (await has('pnpm-lock.yaml')) ? 'pnpm' : (await has('yarn.lock')) ? 'yarn' : (await has('bun.lockb')) || (await has('bun.lock')) ? 'bun' : 'npm';
    const scripts = pkg.scripts && typeof pkg.scripts === 'object' ? (pkg.scripts as Record<string, unknown>) : {};
    const run = (s: string) => (pm === 'npm' ? (s === 'test' || s === 'start' ? `npm ${s}` : `npm run ${s}`) : pm === 'bun' ? `bun run ${s}` : `${pm} ${s}`);
    for (const [label, names] of [['Test', ['test', 'test:unit']], ['Build', ['build', 'compile']], ['Run', ['dev', 'start', 'serve']], ['Lint', ['lint']], ['Types', ['typecheck', 'type-check', 'check-types', 'tsc']]] as const) {
      const s = names.find((n) => typeof scripts[n] === 'string' && !/no test specified/.test(String(scripts[n])));
      if (s) add({ [label]: run(s) });
    }
  }
  if ((await has('Cargo.toml')) && !pkg) add({ Test: 'cargo test', Build: 'cargo build', Run: 'cargo run' });
  if (await has('go.mod')) add({ Test: 'go test ./...', Build: 'go build ./...' });
  const py = await read(root, 'pyproject.toml');
  if (py !== undefined || (await has('pytest.ini'))) if (/pytest/.test(py ?? '') || (await has('pytest.ini')) || (await has('conftest.py'))) add({ Test: (await has('uv.lock')) ? 'uv run pytest' : (await has('poetry.lock')) ? 'poetry run pytest' : 'pytest' });
  if (await has('manage.py')) add({ Test: 'python manage.py test', Run: 'python manage.py runserver' });
  const gradle = process.platform === 'win32' ? '.\\gradlew.bat' : './gradlew';
  if (await has('gradlew')) add({ Test: `${gradle} test`, Build: `${gradle} build` });
  else if (await has('pom.xml')) add({ Test: 'mvn test', Build: 'mvn package' });
  const make = await read(root, 'Makefile');
  if (make) for (const [label, t] of [['Test', 'test'], ['Build', 'build'], ['Run', 'run'], ['Lint', 'lint']] as const) if (new RegExp(`^${t}\\s*:`, 'm').test(make)) add({ [label]: `make ${t}` });
  return lines;
}

/** Lines that stopped being true: a script that is gone, a place that is not there any more. Cheap; runs nothing. */
export async function staleLines(root: string, card: ProjectCard): Promise<CardLine[]> {
  const pkg = json(await read(root, 'package.json'));
  const scripts = pkg?.scripts && typeof pkg.scripts === 'object' ? (pkg.scripts as Record<string, unknown>) : undefined;
  return Promise.all(
    card.lines.map(async (l) => {
      let gone: string | undefined;
      if (l.kind === 'place' && !(await fs.stat(path.resolve(root, l.value)).catch(() => undefined))) gone = 'not there any more';
      const script = l.kind === 'command' ? /^(?:npm run|pnpm(?: run)?|yarn(?: run)?|bun run|npm)\s+([\w:.-]+)$/.exec(l.value)?.[1] : undefined;
      if (script && scripts && !(script in scripts) && !/^(ci|install|i|add|x|exec|dlx)$/.test(script)) gone = 'not in package.json any more';
      if (gone) return { ...l, check: 'gone' as const, said: gone };
      return l.check === 'gone' ? { ...l, check: undefined, said: undefined } : l;
    }),
  );
}

/** Whether the project has a page to look at, so the browser tool is worth its place in the prompt. */
export async function hasWebApp(root: string): Promise<boolean> {
  const pkg = json(await read(root, 'package.json'));
  const deps = { ...((pkg?.dependencies as object) ?? {}), ...((pkg?.devDependencies as object) ?? {}) };
  if (Object.keys(deps).some((d) => /^(vite|next|nuxt|astro|parcel|webpack-dev-server|react-scripts|gatsby|express|fastify|koa|hono|@angular\/core|@sveltejs\/kit|@remix-run\/.*|react-dom|vue|svelte|solid-js|preact)$/.test(d))) return true;
  for (const f of ['index.html', 'public/index.html', 'src/index.html', 'manage.py', 'config/routes.rb']) if (await fs.stat(path.join(root, f)).catch(() => undefined)) return true;
  const py = `${(await read(root, 'requirements.txt')) ?? ''}\n${(await read(root, 'pyproject.toml')) ?? ''}`;
  return /\b(flask|django|fastapi|streamlit)\b/i.test(py);
}
