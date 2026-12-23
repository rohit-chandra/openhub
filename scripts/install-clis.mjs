// Installs the newest release of the CLIs that the end-to-end tests run, for CI:
//   node scripts/install-clis.mjs [--prefix <folder>] <package>=<command> ...
// npm lists a new version some minutes before all its files can be downloaded, and leaves out a
// missing program for this platform without an error. So every command is run once, and when that
// does not work, the release before it is installed instead, with a warning on the run.
import { execFileSync } from 'node:child_process';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';

const windows = process.platform === 'win32';

/** The newest full release and the ones before it, newest first. No previews, and nothing newer than what `latest` names. */
export function candidates(versions, latest, count = 3) {
  const parts = (v) => v.split('.').map(Number);
  const compare = (a, b) => parts(a).reduce((d, n, i) => d || n - parts(b)[i], 0);
  const older = versions.filter((v) => /^\d+\.\d+\.\d+$/.test(v) && compare(v, latest) < 0).sort((a, b) => compare(b, a));
  return [latest, ...older].slice(0, count);
}

/** npm and the installed commands are `.cmd` files on Windows, which only a shell starts. Every argument here is quoted for it. */
function run(command, args) {
  // A command found on the PATH stays without quotes: in quotes, npm.cmd looks for its files in the current folder.
  const quoted = windows ? [path.isAbsolute(command) ? `"${command}"` : command, ...args.map((a) => `"${a}"`)] : [];
  const options = { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], timeout: 5 * 60_000 };
  return (windows ? execFileSync(quoted.join(' '), { ...options, shell: true }) : execFileSync(command, args, options)).trim();
}

export function installCli(spec, prefix, log = console.log) {
  const at = spec.lastIndexOf('=');
  const [name, command] = [spec.slice(0, at), spec.slice(at + 1)];
  const info = JSON.parse(run('npm', ['view', name, 'versions', 'dist-tags', '--json']));
  const tried = candidates([info.versions].flat(), info['dist-tags'].latest);
  const folder = prefix ? path.join(prefix, 'node_modules', '.bin') : windows ? run('npm', ['prefix', '-g']) : path.join(run('npm', ['prefix', '-g']), 'bin');
  for (const version of tried) {
    try {
      run('npm', ['install', ...(prefix ? ['--prefix', prefix] : ['-g']), '--no-audit', '--no-fund', `${name}@${version}`]);
      const says = run(path.join(folder, windows ? `${command}.cmd` : command), ['--version']);
      if (version !== tried[0]) log(`::warning::${name} ${tried[0]} cannot be installed yet. The tests run with ${version}.`);
      log(`${name} ${version}: ${says.split('\n')[0]}`);
      return version;
    } catch (err) {
      log(`${name} ${version} does not work here:\n${String(err.stderr || err.message).trim().split('\n').slice(0, 6).join('\n')}`);
    }
  }
  throw new Error(`None of these versions of ${name} works here: ${tried.join(', ')}.`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  const prefix = args[0] === '--prefix' ? path.resolve(args.splice(0, 2)[1]) : undefined;
  try {
    for (const spec of args) installCli(spec, prefix);
  } catch (err) {
    console.log(`::error::${err.message}`);
    process.exit(1);
  }
}
