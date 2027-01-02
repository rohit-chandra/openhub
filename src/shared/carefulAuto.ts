/**
 * "Auto mode gets careful after outside content": which steps of an agent read something from
 * outside (a web page, a GitHub issue, an outside MCP server's answer), and which ones send,
 * publish or install something. Text from outside can hold orders for the agent, so after the
 * first kind, Auto mode asks about the second (`src/ui/carefulKeeper.ts`).
 *
 * It reads a command like the command guard does, at a glance: it sees the usual programs, also in
 * chains, subshells and `sh -c`, but not into scripts, aliases or variables. A help against
 * accidents and crude tricks, not a sandbox. Pure; no `vscode`, no Node.
 */
import { baseCommand, commandOf, commandSegments, commandWords, withoutWrappers } from './commandGuard';
import { withoutText } from './ruleCheck';
import type { CarefulAsk } from './types';

/** Something from outside that an agent read. */
export interface Outside {
  /** After "after": "reading a web page". */
  did: string;
  /** What exactly, for "Why": a host or a tool, never an address with its path or query. */
  name: string;
}

/** One thing a step would do. */
export interface Sending {
  /** What "Allow in this chat" is remembered by. */
  key: string;
  /** "sends data out". */
  text: string;
}

export interface Step {
  tool: string;
  input: unknown;
  /** The MCP server and tool, when it is one. */
  mcp?: { server: string; tool: string };
  /** What the server says about this tool; undefined when the engine does not tell OpenHub. */
  readOnly?: boolean;
}

export interface CarefulOptions {
  /** A program of this name is installed in the project (`node_modules/.bin`): `npx` runs that one and downloads nothing. */
  hasBin?(name: string): boolean;
}

/** OpenHub's own servers: what they say is no outside content, and they ask by rules of their own. */
const OWN_SERVERS = new Set(['openhub_vault', 'ochub_approver']);
const MAX_LINE = 200_000;

/* ------------------------------------------------------- reading a command line */

/**
 * A line without comments and line breaks that only continue it, and what stands in `$(…)`,
 * backticks and `<(…)`, which runs too, also inside double quotes. Brackets become separators.
 */
function scan(text: string, from = 0, close?: ')' | '`', nested = 0): { line: string; inner: string[]; end: number } {
  let line = '';
  const inner: string[] = [];
  let quote: string | undefined;
  let open = 0;
  let i = from;
  const sub = (start: number, end: ')' | '`') => {
    const r = scan(text, start, end, nested + 1);
    inner.push(r.line, ...r.inner);
    line += '$()';
    return r.end;
  };
  for (; i < text.length; i++) {
    const c = text[i];
    const next = text[i + 1];
    if (quote === "'") {
      if (c === quote) quote = undefined;
      line += c;
      continue;
    }
    if (c === '\\' && (next === '\n' || next === '\r')) {
      i += next === '\r' && text[i + 2] === '\n' ? 2 : 1;
      line += ' ';
      continue;
    }
    // `"C:\dir\"` ends at its quote on Windows; an escaped quote is rare and only ends the text early.
    if (c === '\\' && next !== undefined && /[$`"'\\]/.test(next)) {
      line += c + next;
      i++;
      continue;
    }
    if (c === '`' && close !== '`') {
      // At the end of a line PowerShell goes on in the next one.
      if (next === '\n' || next === '\r') {
        i += next === '\r' && text[i + 2] === '\n' ? 2 : 1;
        line += ' ';
      } else if (nested < 6) i = sub(i + 1, '`');
      continue;
    }
    if (c === close && !quote && open === 0) break;
    if ((c === '$' || (!quote && (c === '<' || c === '>'))) && next === '(' && nested < 6) {
      // `$((1 + 2))` is a sum.
      const sum = c === '$' && text[i + 2] === '(' ? text.indexOf('))', i) : -1;
      if (sum > 0 && /^[\w\s$+\-*/%()]*$/.test(text.slice(i + 3, sum))) {
        line += '0';
        i = sum + 1;
      } else i = sub(i + 2, ')');
      continue;
    }
    if (quote) {
      if (c === quote) quote = undefined;
      line += c;
      continue;
    }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(') open++;
    else if (c === ')') open = Math.max(0, open - 1);
    else if (c === '#' && (i === from || /[\s;|&(]/.test(text[i - 1]))) {
      while (i + 1 < text.length && text[i + 1] !== '\n') i++;
      continue;
    }
    line += c === '(' || c === ')' ? ' ; ' : c;
  }
  return { line, inner, end: i };
}

const SHELLS = new Set(['sh', 'bash', 'zsh', 'dash', 'ksh', 'fish', 'cmd', 'powershell', 'pwsh']);
/** Words of a shell before a command. */
const LEADS = new Set(['{', '}', '!', '&', '.', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', 'return', 'try']);
/** Programs that run the command that follows somewhere among their words. */
const RUNNERS = new Set('sudo doas env nice ionice timeout gtimeout xargs parallel setsid stdbuf unbuffer watch strace caffeinate script find fd docker podman kubectl busybox npx bunx pnpx pnpm npm yarn bun uv uvx poetry pipenv pipx python python3 py time nohup exec command flock chroot'.split(' '));

/** The program without its folder and ending, then its words. */
type Command = string[];

const OPEN_SHELL = '(shell)';
/** Runs what another command of the line wrote (`curl … | python3`, `sh -c "$(curl …)"`): that matters when it came from the network. */
const RUNS_OUTPUT = '(runs what it was given)';
const INTERPRETERS = new Set('python python2 python3 py node bun deno ruby perl php lua'.split(' '));
const nameOf = (word: string): string => baseCommand(word).replace(/\.(?:cmd|bat|ps1)$/, '');

/** PowerShell's `-EncodedCommand`: UTF-16 in base64. */
function decoded(text: string): string | undefined {
  try {
    const bytes = atob(text);
    let out = '';
    for (let i = 0; i + 1 < bytes.length; i += 2) out += String.fromCharCode(bytes.charCodeAt(i) | (bytes.charCodeAt(i + 1) << 8));
    return out;
  } catch {
    return undefined;
  }
}

/** Every command in a line: chained ones, those in subshells, and those a shell or another program is started for. */
function commandsIn(text: string, depth = 0): Command[] {
  if (depth > 5) return [];
  const { line, inner } = scan(withoutText(text));
  const out = inner.flatMap((t) => commandsIn(t, depth + 1));
  for (const seg of commandSegments(line)) {
    let words = commandWords(seg);
    // `$r = Invoke-RestMethod …` in PowerShell.
    if (/^\$[\w:]+$/.test(words[0] ?? '') && words[1] === '=') words = words.slice(2);
    while (words.length && LEADS.has(words[0])) words = words.slice(1);
    let w = withoutWrappers(words);
    if (!w.length) continue;
    const name = nameOf(w[0]);
    w = [name, ...w.slice(1)];
    if (w[0].includes('$()') || ((SHELLS.has(name) || name === 'source') && w.some((x) => x.includes('$()')))) out.push([RUNS_OUTPUT]);
    // `curl … | python3`: no file and no code, only flags.
    if (INTERPRETERS.has(name) && w.slice(1).every((x) => x.startsWith('-') && !/^--?(?:v|version|h|help)$/i.test(x))) out.push([RUNS_OUTPUT]);
    if (name === 'eval' || name === 'invoke-expression' || name === 'iex') {
      if (w.length === 1) out.push([RUNS_OUTPUT]);
      out.push(...commandsIn(w.slice(1).join(' '), depth + 1));
      continue;
    }
    if (SHELLS.has(name)) {
      const coded = name === 'pwsh' || name === 'powershell' ? w.findIndex((x, i) => i > 0 && /^-e(?:c|nc\w*)?$/i.test(x)) : -1;
      const at = w.findIndex((x, i) => i > 0 && /^(?:-\w*c|\/\/?[ck]|-command)$/i.test(x));
      if (coded > 0) out.push(...commandsIn(decoded(w[coded + 1] ?? '') ?? '', depth + 1));
      // Codex names a command as `bash -lc npm test`: what follows is the command, with its quotes gone.
      else if (at > 0) out.push(...commandsIn(w.slice(at + 1).join(' '), depth + 1));
      // A shell that waits for its commands (`… | sh`, or one Codex types into later): nobody sees them here.
      else if ((w.slice(1).every((x) => x.startsWith('-') && !/^--(?:version|help)$/.test(x)) || w.slice(1).some((x) => /^-\w*s\w*$/.test(x))) && !/(?<!<)<<(?!<)/.test(text)) out.push([OPEN_SHELL]);
      continue;
    }
    out.push(w);
    // `sudo -u bob git push`: the flags of a runner can have values, so what it runs is looked for by name.
    const lead = words.find((x) => !/^[A-Za-z_]\w*=/.test(x));
    if (RUNNERS.has(name) || RUNNERS.has(nameOf(lead ?? ''))) {
      // `find . -name mail` looks for a file; only what stands behind `-exec` runs.
      const after = name === 'find' || name === 'fd' ? w.findIndex((x) => /^(?:-exec(?:dir)?|-ok(?:dir)?|-x|-X|--exec(?:-batch)?)$/.test(x)) : 0;
      const at = after < 0 ? -1 : w.findIndex((x, i) => i > after && (SENDS.has(nameOf(x)) || SHELLS.has(nameOf(x))));
      // `npm publish` and `docker push` name no program of that kind; `npx vsce publish` and `timeout 9 curl` do.
      if (at > 0) {
        const rest = w.slice(at);
        out.push(...(SHELLS.has(nameOf(rest[0])) ? commandsIn(rest.map((x) => (/[\s;|&]/.test(x) ? `'${x.replace(/'/g, `'\\''`)}'` : x)).join(' '), depth + 1) : [[nameOf(rest[0]), ...rest.slice(1)]]));
      }
    }
  }
  return out;
}

/* ------------------------------------------------------------------- hosts */

const LOOPBACK = /^(?:localhost|[\w-]+\.localhost|127(?:\.\d+){3}|0\.0\.0\.0|\[::1\])$/i;

/** The host (with its port) of an address as it is written in a command or a tool's input. */
export function hostOf(address: string): string | undefined {
  const a = address.trim();
  const full = /^[a-z][\w+.-]*:\/\//i.test(a) ? a : /^(?:localhost|\[::1\]|[\w-]+(?:\.[\w-]+)+)(?::\d+)?(?:[/?#]|$)/i.test(a) ? `http://${a}` : undefined;
  if (!full) return undefined;
  try {
    const host = new URL(full).host;
    // A shell's variable, or a whole sentence: no host to name.
    return host && /^[\w.:[\]-]+$/.test(host) ? host : undefined;
  } catch {
    return undefined;
  }
}
const isLocal = (host: string): boolean => LOOPBACK.test(host.replace(/:\d+$/, ''));
/** What follows one of these is a file or a text, also when it looks like a host (`-o page.html`). */
const NO_ADDRESS = /^(?:-\w*[oOdFHAebcTKuwE]|--(?:output|data[\w-]*|form|header|user-agent|user|cookie|cookie-jar|cert|key|cacert|upload-file|write-out|post-\w+|body-\w+|output-document))$/;
const hostsIn = (w: readonly string[]): string[] => w.slice(1).flatMap((x, i) => (x.includes('://') || !NO_ADDRESS.test(w[i]) ? (hostOf(x.replace(/^--?[\w-]+=/, '')) ?? []) : []));

/* ----------------------------------------------------------------- sending */

const OUT: Sending = { key: 'send', text: 'sends data out' };
const REMOTE: Sending = { key: 'remote', text: 'reaches another computer' };
const PUSH: Sending = { key: 'push', text: 'pushes to the remote' };
const PUBLISH: Sending = { key: 'publish', text: 'publishes' };
const MAIL: Sending = { key: 'mail', text: 'sends mail' };
const INSTALL: Sending = { key: 'install', text: 'installs a package' };
const DOWNLOAD: Sending = { key: 'install', text: 'runs a downloaded package' };

const SHELL: Sending = { key: 'shell', text: 'opens a shell that OpenHub cannot see into' };
const FETCHED: Sending = { key: 'shell', text: 'runs code from the network' };

const READING = /^(?:GET|HEAD|OPTIONS)$/i;
/** A value the shell puts in: what `$(cat .env)` holds goes along with the address. */
const FILLED = /\$\(\)|[?&][\w.-]*=[^&]*(?:\$\{?\w|%\w+%)/;
/** This computer is not outside: whoever builds a server tries it with curl all day. */
const to = (w: readonly string[]): Sending | undefined => {
  const hosts = hostsIn(w);
  return hosts.length && hosts.every(isLocal) && !w.some((x) => /^(?:-x|--(?:\w*proxy|resolve|connect-to|config))\b/.test(x)) ? undefined : OUT;
};
const lowers = (w: readonly string[]): string[] => w.map((x) => x.toLowerCase());
/** PowerShell takes any start of a parameter's name that fits only one. */
const param = (word: string, name: string, least: number): boolean => word.startsWith('-') && word.length > least && `-${name}`.startsWith(word.toLowerCase().replace(/:.*$/, ''));

/** curl's short flags that take a value, which may stand right behind them. */
const CURL_VALUE = 'AbcCdDeEFhHKmoPQrtTuUwxXyYz';
function curl(w: string[]): boolean {
  for (let i = 1; i < w.length; i++) {
    const x = w[i];
    if (/^--(?:data(?:-\w+)*|json|form(?:-string)?|upload-file|url-query|config)(?:=|$)/.test(x)) return true;
    if (x === '--request' || x.startsWith('--request=')) {
      if (!READING.test(x.includes('=') ? x.slice(10) : (w[i + 1] ?? ''))) return true;
    }
    if (!/^-[A-Za-z#]/.test(x)) continue;
    for (let j = 1; j < x.length; j++) {
      if ('dFTK'.includes(x[j])) return true;
      if (x[j] === 'X' && !READING.test(x.slice(j + 1) || (w[i + 1] ?? ''))) return true;
      if (CURL_VALUE.includes(x[j])) break;
    }
  }
  return false;
}

function powershellWeb(w: string[]): boolean {
  return w.some((x, i) => {
    if (i === 0) return false;
    if (param(x, 'method', 2) || param(x, 'custommethod', 2)) return !READING.test(x.includes(':') ? x.slice(x.indexOf(':') + 1) : (w[i + 1] ?? ''));
    return param(x, 'body', 1) || param(x, 'infile', 3) || param(x, 'form', 2);
  });
}

/** `host:path` or `user@host:path`, and not `C:\path`. */
const remotePath = (x: string): boolean => /^(?:[\w.-]+@)?[\w.-]{2,}:(?!\\)/.test(x) || /^(?:rsync|scp|sftp|ssh):\/\//i.test(x);
/** The words that are no flags, without the values of the flags that take one. */
function plain(w: readonly string[], valued: RegExp): string[] {
  const out: string[] = [];
  for (let i = 1; i < w.length; i++) {
    if (valued.test(w[i])) i++;
    else if (!w[i].startsWith('-')) out.push(w[i]);
  }
  return out;
}

function gitSub(w: readonly string[]): string[] {
  let i = 1;
  while (i < w.length && w[i].startsWith('-')) i += /^-[Cc]$/.test(w[i]) || w[i] === '--git-dir' || w[i] === '--work-tree' ? 2 : 1;
  return w.slice(i);
}

const DRY = /^(?:--dry-run|--dryrun)(?:=true)?$/;
/** What `gh` and `glab` do without changing anything on the site. */
const LOOKS = new Set('view list ls status diff checks checkout co clone download browse search watch token set-default verify'.split(' '));
const HUB_GROUPS = new Set('pr mr issue release gist snippet repo workflow run secret variable label project ruleset ssh-key gpg-key ci job schedule'.split(' '));

function hub(w: string[]): Sending | undefined {
  const [group, verb] = plain(w, /^(?:-R|--repo|--hostname)$/);
  const text = w[0] === 'glab' ? 'posts to GitLab' : 'posts to GitHub';
  if (group === 'api') {
    const i = w.findIndex((x) => /^(?:-X|--method)/.test(x));
    const method = i < 0 ? undefined : w[i].replace(/^(?:-X|--method)=?/, '') || w[i + 1];
    if (method ? READING.test(method) : !w.some((x) => /^(?:-[fF]|--(?:raw-)?field|--input|--form)/.test(x))) return undefined;
    return { key: 'hub', text };
  }
  if (!group || !HUB_GROUPS.has(group) || !verb || LOOKS.has(verb)) return undefined;
  return { key: 'hub', text };
}

const LOCAL_PACKAGE = /^(?:\.{1,2}(?:[\\/]|$|\[)|[\\/~]|[A-Za-z]:[\\/]|file:|link:|workspace:)|^(?!.*:\/\/).*\.(?:whl|tgz|tar\.gz)$/;
const names = (w: readonly string[], valued: RegExp): boolean => plain(w, valued).some((x) => !LOCAL_PACKAGE.test(x));
const NODE_VALUED = /^(?:-w|--workspace|--prefix|--registry|--filter|-F|--dir|-C|--cwd|--tag|--loglevel)$/;
const PIP_VALUED = /^(?:-r|--requirement|-c|--constraint|-e|--editable|-t|--target|-i|--index-url|--extra-index-url|-f|--find-links|--prefix|--root|--python|-p|--group|-G|--extra)$/;
const ANY_VALUED = /^(?:-n|--name|-c|--channel|--prefix|--root|--path|--source|--version|--features|-F|--tag)$/;
const from = (w: readonly string[], i: number): string[] => [w[0], ...w.slice(i)];

/** The first word that is no flag, and the command from there on. */
function sub(w: readonly string[], valued = NODE_VALUED): { verb: string; rest: string[] } {
  let i = 1;
  while (i < w.length && w[i].startsWith('-')) i += valued.test(w[i]) ? 2 : 1;
  return { verb: w[i] ?? '', rest: from(w, i + 1) };
}

/** `npx name`: the project's own program, or one that is downloaded first. */
function runs(w: string[], o: CarefulOptions): Sending | undefined {
  if (w.some((x) => /^(?:-p|--package)(?:=|$)/.test(x))) return DOWNLOAD;
  const name = plain(w, /^(?:-c|--call|-w|--workspace)$/)[0];
  return name && !LOCAL_PACKAGE.test(name) && !o.hasBin?.(name) ? DOWNLOAD : undefined;
}

function nodePackages(w: string[], o: CarefulOptions): Sending | undefined {
  const { verb, rest } = sub(w);
  const args = rest.slice(1);
  if (verb === 'publish' || (w[0] === 'yarn' && verb === 'npm' && args[0] === 'publish') || (verb === 'stage' && args[0] === 'publish')) return PUBLISH;
  if (verb === 'unpublish' || verb === 'deprecate' || verb === 'dist-tag') return PUBLISH;
  // `yarn install x` is refused by yarn itself; `bun i x` and `pnpm i x` are not.
  if (/^(?:install|i|in|ins|add|isntall|install-test|it|global)$/.test(verb)) return names(rest, NODE_VALUED) ? INSTALL : undefined;
  if (/^(?:dlx|create|init|x)$/.test(verb)) return plain(rest, NODE_VALUED).length ? (verb === 'x' ? runs(rest, o) : DOWNLOAD) : undefined;
  if (verb === 'exec' && w[0] === 'npm') return runs(rest, o);
  return undefined;
}

function pythonPackages(w: string[]): Sending | undefined {
  const { verb, rest } = sub(w, PIP_VALUED);
  if (verb === 'pip') return pythonPackages(rest);
  if (verb === 'publish' || verb === 'upload') return PUBLISH;
  if (verb === 'tool' && /^(?:run|install)$/.test(rest[1] ?? '')) return DOWNLOAD;
  if (verb === 'run' && (w[0] === 'pipx' || w.some((x) => /^--with(?:=|$)/.test(x)))) return DOWNLOAD;
  return /^(?:install|add|download|inject)$/.test(verb) && names(rest, PIP_VALUED) ? INSTALL : undefined;
}

/** `<program> <verb> name…` installs something. */
const installs =
  (...verbs: string[]) =>
  (w: string[]): Sending | undefined => {
    const { verb, rest } = sub(w, ANY_VALUED);
    return verbs.includes(verb.toLowerCase()) && names(rest, ANY_VALUED) ? INSTALL : undefined;
  };
const publishes =
  (...starts: string[]) =>
  (w: string[]): Sending | undefined => {
    const said = ` ${lowers(plain(w, /^$/)).join(' ')} `;
    return starts.some((s) => said.startsWith(` ${s} `)) && !w.some((x) => DRY.test(x)) ? PUBLISH : undefined;
  };
const either =
  (...fs: ((w: string[], o: CarefulOptions) => Sending | undefined)[]) =>
  (w: string[], o: CarefulOptions): Sending | undefined => {
    for (const f of fs) {
      const s = f(w, o);
      if (s) return s;
    }
    return undefined;
  };

/** Code on a command line (`python -c`, `node -e`) that talks to the network. */
const NET_CODE = /\b(?:requests|httpx|aiohttp|urllib|urllib2|http\.client|httplib|smtplib|ftplib|paramiko|socket|websocket|axios|undici|net\/http|Net::HTTP|open-uri|LWP|IO::Socket|fsockopen|curl_exec)\b|\bfetch\s*\(|\bhttps?\s*\.\s*(?:request|get)\b|require\(\s*["'](?:node:)?(?:https?|net|dgram|dns|tls)["']\s*\)|from\s+["'](?:node:)?(?:https?|net|dgram|dns|tls)["']/;
const code =
  (flags: RegExp) =>
  (w: string[], _o: CarefulOptions, whole: string): Sending | undefined => {
    const at = w.findIndex((x, i) => i > 0 && flags.test(x));
    const text = at > 0 ? w.slice(at).join(' ') : /<<-?\s*["']?\w/.test(whole) ? whole : '';
    return NET_CODE.test(text) ? OUT : undefined;
  };

type Judge = (w: string[], o: CarefulOptions, whole: string) => Sending | undefined;
const table = (rows: [string, Judge][]): Map<string, Judge> => new Map(rows.flatMap(([list, f]) => list.split(' ').map((n): [string, Judge] => [n, f])));

const filled = (w: string[]): Sending | undefined => (w.slice(1).some((x) => FILLED.test(x)) ? to(w) : undefined);
const ps: Judge = (w) => (powershellWeb(w) ? to(w) : filled(w));
const copies: Judge = (w) => {
  const last = plain(w, /^$/).pop();
  return last && remotePath(last) && !w.some((x) => x === '-n' || DRY.test(x)) ? OUT : undefined;
};
const python = code(/^-\w*c$/);

/** What a program would send, by its name. Programs that are not here are judged as sending nothing. */
const SENDS: Map<string, Judge> = table([
  // On Windows `curl` and `wget` can be PowerShell's own names for Invoke-WebRequest.
  ['curl curlie', (w) => (curl(w) || w.some((x) => /^-(?:method|body|infile)$/i.test(x)) ? to(w) : filled(w))],
  ['wget wget2', (w) => (w.some((x, i) => /^--(?:post|body)-(?:data|file)/.test(x) || (/^--method(?:=|$)/.test(x) && !READING.test(x.slice(9) || (w[i + 1] ?? ''))) || /^-(?:method|body|infile)$/i.test(x)) ? to(w) : filled(w))],
  ['iwr irm invoke-webrequest invoke-restmethod', ps],
  ['http https xh xhs', (w) => (w.slice(1).some((x) => /^(?:POST|PUT|PATCH|DELETE)$/.test(x) || /^[\w.[\]-]+(?::=|=(?!=)|@)/.test(x)) ? to(w) : filled(w))],
  ['start-bitstransfer', (w) => (w.some((x) => /^upload/i.test(x)) ? OUT : undefined)],
  ['dig nslookup host ping resolve-dnsname', filled],
  ['scp rsync pscp', copies],
  [OPEN_SHELL, () => SHELL],
  ['ssh plink', (w) => (plain(w, /^-[bcDEeFIiJLlmOopQRSWw]$/).length ? REMOTE : undefined)],
  ['sftp ftp lftp tftp psftp telnet socat', (w) => (w.length > 1 ? REMOTE : undefined)],
  ['nc ncat netcat', (w) => (w.length > 2 && !w.some((x) => /^-\w*[lz]/.test(x) || x === '--listen') ? REMOTE : undefined)],
  ['mail mailx sendmail mutt neomutt msmtp swaks send-mailmessage', (w) => (w.length > 1 ? MAIL : undefined)],
  ['git', (w) => {
    const [verb, ...rest] = gitSub(w);
    if (verb === 'send-email') return MAIL;
    const pushes = verb === 'push' || ((verb === 'lfs' || verb === 'subtree') && rest[0] === 'push');
    return pushes && !rest.some((x) => x === '-n' || DRY.test(x)) ? PUSH : undefined;
  }],
  ['gh glab hub', hub],
  ['npm pnpm yarn bun', (w, o) => (w.some((x) => DRY.test(x)) ? undefined : nodePackages(w, o))],
  ['npx bunx pnpx', runs],
  ['pip pip3 pipx uv poetry pipenv pdm rye hatch twine flit', (w) => (w.some((x) => DRY.test(x)) ? undefined : pythonPackages(w))],
  ['uvx', (w) => (w.length > 1 ? DOWNLOAD : undefined)],
  ['python python3 py', (w, o, whole) => (/^(?:pip|twine|pipx|uv|poetry)$/.test(w[w.indexOf('-m') + 1] ?? '') && w.includes('-m') ? pythonPackages(w.slice(w.indexOf('-m') + 1)) : python(w, o, whole))],
  ['node bun deno tsx ts-node', code(/^(?:-\w*[ep]|--eval|--print|eval)$/)],
  ['ruby perl lua', code(/^-\w*[eE]$/)],
  ['php', code(/^-r$/)],
  ['cargo', either(publishes('publish'), installs('install', 'add'))],
  ['gem', either(publishes('push'), installs('install'))],
  ['go', installs('install', 'get')],
  ['deno', (w, o, whole) => code(/^(?:-\w*[ep]|--eval|eval)$/)(w, o, whole) ?? installs('install', 'add')(w) ?? (sub(w).verb === 'run' && hostsIn(w).length ? DOWNLOAD : undefined) ?? publishes('publish', 'deploy')(w)],
  ['brew apt apt-get dnf yum zypper apk choco scoop winget conda mamba port snap flatpak pkg emerge', installs('install', 'add')],
  ['pacman yay paru', (w) => (w.some((x) => /^-S[a-z]*$/.test(x) || x === '--sync') && names(w, /^$/) ? INSTALL : undefined)],
  ['install-module install-package install-script', (w) => (w.length > 1 ? INSTALL : undefined)],
  ['composer', installs('require', 'global')],
  ['bundle', installs('add')],
  ['dotnet nuget', either(publishes('nuget push', 'push'), (w) => (/^add\b.*\bpackage\b/.test(plain(w, /^$/).join(' ')) ? INSTALL : undefined), installs('install'))],
  ['docker podman nerdctl', publishes('push', 'image push', 'manifest push', 'compose push')],
  ['helm', publishes('push')],
  ['mvn mvnw', (w) => (w.includes('deploy') ? PUBLISH : undefined)],
  ['gradle gradlew', (w) => (w.some((x) => /^(?:[\w:-]*:)?publish(?!\w*ToMavenLocal)\w*$/.test(x)) ? PUBLISH : undefined)],
  ['vsce ovsx jsr changeset semantic-release lerna', (w) => (w[0] === 'semantic-release' || w.includes('publish') || w.includes('unpublish') ? (w.some((x) => DRY.test(x)) ? undefined : PUBLISH) : undefined)],
  ['vercel netlify wrangler firebase surge fly flyctl heroku railway eb serverless sls', (w) => (w[0] === 'surge' || w[0] === 'vercel' ? (/^(?:dev|env|ls|list|logs|whoami|inspect|link|pull|build|login|help|--version|--help)$/.test(w[1] ?? '') ? undefined : PUBLISH) : w.some((x) => /^(?:deploy|publish|up|launch)$/.test(x)) ? PUBLISH : undefined)],
  ['aws', (w) => (w.includes('s3') && /^s3:\/\//.test(plain(w, /^--\w/).pop() ?? '') && w.some((x) => /^(?:cp|mv|sync)$/.test(x)) ? OUT : w.some((x) => /^(?:put-|send-|publish|upload-)/.test(x)) ? OUT : undefined)],
  ['gsutil gcloud azcopy', (w) => (w.some((x) => /^(?:cp|mv|rsync|copy|sync)$/.test(x)) && /^(?:gs|https?):\/\//.test(plain(w, /^$/).pop() ?? '') ? OUT : undefined)],
  ['rclone', (w) => (/^(?:copy|copyto|sync|move|moveto|rcat)$/.test(w[1] ?? '') && /^[\w-]{2,}:/.test(plain(w, /^$/).pop() ?? '') ? OUT : undefined)],
]);
// `bun -e` is code, the rest of it packages.
SENDS.set('bun', (w, o, whole) => (w.some((x) => DRY.test(x)) ? undefined : (nodePackages(w, o) ?? code(/^(?:-\w*[ep]|--eval|--print)$/)(w, o, whole))));

/** .NET's own ways in PowerShell, and bash's file that is a connection: no program of their own. */
const unnamed = (w: string[]): boolean => w.some((x) => /\.(?:Upload(?:String|Data|File|Values)|Post|Put|SendMail)(?:Async|TaskAsync)?$/i.test(x) || /^\d*[<>&]*\/dev\/(?:tcp|udp)\//.test(x)) || (w[0] === 'new-object' && /Mail\.SmtpClient|Sockets\.\w*Client/i.test(w[1] ?? ''));

const distinct = (list: Sending[]): Sending[] => list.filter((s, i) => list.findIndex((x) => x.key === s.key) === i);

/** What a command would send, publish or install. Empty: nothing that can be seen in it. */
export function commandSends(command: string, options: CarefulOptions = {}): Sending[] {
  if (/^\s*apply_patch\b/.test(command)) return [];
  // Longer than anyone writes by hand: it is not read to its end, so it counts as one that sends.
  if (command.length > MAX_LINE) return [OUT];
  const all = commandsIn(command);
  const fetched = all.some((w) => w[0] === RUNS_OUTPUT) && all.some((w) => READS.has(w[0]) && to(w));
  return distinct([...(fetched ? [FETCHED] : []), ...all.flatMap((w) => SENDS.get(w[0])?.(w, options, command) ?? (unnamed(w) ? OUT : []))]);
}

/* ----------------------------------------------------------------- reading */

const WEB = 'reading a web page';
const page = (host: string | undefined, otherwise: string): Outside | undefined => (host && isLocal(host) ? undefined : { did: WEB, name: host ?? otherwise });
const READS = new Set('curl curlie wget wget2 iwr irm invoke-webrequest invoke-restmethod http https xh xhs lynx w3m links elinks'.split(' '));

/** What a command reads from the network, when it does. */
export function commandReads(command: string): Outside | undefined {
  for (const w of commandsIn(command.slice(0, MAX_LINE))) {
    if (READS.has(w[0])) {
      const hosts = hostsIn(w);
      const host = hosts.find((h) => !isLocal(h));
      if (!host && hosts.length) continue;
      // `curl --version` reads nothing.
      if (host || w.slice(1).some((x) => /[$%]|:\/\//.test(x))) return page(host, `the output of ${w[0]}`);
    }
    if (w[0] === 'gh' || w[0] === 'glab') {
      const [group] = plain(w, /^(?:-R|--repo|--hostname)$/);
      const site = w[0] === 'gh' ? 'GitHub' : 'GitLab';
      if (group && (HUB_GROUPS.has(group) || group === 'api' || group === 'search')) return { did: `reading from ${site}`, name: site };
    }
    if (w[0] === 'git') {
      const [verb, ...rest] = gitSub(w);
      const host = verb === 'clone' ? rest.flatMap((x) => hostOf(x) ?? /^[\w.-]+@([\w.-]+):/.exec(x)?.[1] ?? [])[0] : undefined;
      if (host) return { did: 'cloning a repository', name: host };
    }
    if ((w[0] === 'ssh' && plain(w, /^$/).length) || ((w[0] === 'scp' || w[0] === 'rsync') && w.slice(1, -1).some(remotePath))) return { did: 'reading from another computer', name: `the output of ${w[0]}` };
  }
  return undefined;
}

/* ------------------------------------------------------------- code as a step */

/** Each `fetch` of a script, with its address when that is written out. */
function fetches(script: string): { address?: string; more: boolean }[] {
  return [...script.matchAll(/(?<![.\w])(?:globalThis\.)?fetch\b(?=\s*(?:[(;,.)\]}]|$))(?:\s*\(\s*(?:(["'`])((?:(?!\1)[^\\\n])*)\1(?=\s*[,)]))?\s*(,)?)?/g)].map((m) => ({ ...(m[2] && !m[2].includes('${') ? { address: m[2] } : {}), more: !!m[3] }));
}

/**
 * A script an engine runs itself (OpenCode 2's `execute`): its `fetch` is a request nobody else
 * sees. What it calls through `tools` comes as a step of its own. An address that is put
 * together can carry data.
 */
export function codeSends(script: string): Sending[] {
  const all = fetches(script);
  const posts = /\bbody\b/.test(script) || [...script.matchAll(/\bmethod\b["']?\s*:?\s*(?:["'`](\w*)["'`])?/g)].some((m) => !READING.test(m[1] ?? ''));
  const sending = all.filter((f) => !f.address || (f.more && posts));
  if (!sending.length) return [];
  return sending.every((f) => isLocal(hostOf(f.address ?? '') ?? '')) ? [] : [OUT];
}

/** The script of a step, when it is one. */
export function scriptOf(step: Step): string | undefined {
  return step.mcp ? undefined : field(step.input, 'code');
}

/* ------------------------------------------------------------------- steps */

/** Said by their names to only look: used when an engine does not pass on what the server says about a tool. */
const LOOKING = /^(?:get|list|search|read|find|fetch|query|view|show|describe|resolve|lookup|look|count|check|inspect|explain|browse|ask|info|status|ping|help|summarize|compare|diff)(?:_|-|[A-Z]|$)/;

const field = (input: unknown, ...keys: string[]): string | undefined => {
  const i = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  return keys.map((k) => i[k]).find((v): v is string => typeof v === 'string');
};
const capital = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);

/** What a step reads from outside, when it does. */
export function readsOutside(step: Step): Outside | undefined {
  if (step.mcp) return OWN_SERVERS.has(step.mcp.server) ? undefined : { did: `using ${capital(step.mcp.server)}`, name: `an answer of the MCP server ${step.mcp.server}` };
  if (/^(?:web_?search|code_?search)$/i.test(step.tool)) return { did: 'searching the web', name: 'the results of a web search' };
  if (/^(?:web_?fetch|fetch|open_?page)$/i.test(step.tool)) return page(hostOf(field(step.input, 'url', 'uri', 'address') ?? ''), 'a web page');
  // Claude Code's and Codex's tools for what an MCP server has to read.
  const server = /^(?:read_mcp_resource|ReadMcpResource(?:Tool)?)$/.test(step.tool) ? field(step.input, 'server') : undefined;
  if (server) return readsOutside({ ...step, mcp: { server, tool: step.tool } });
  const command = commandOf(step.tool, undefined, step.input);
  if (command) return commandReads(command);
  const all = fetches(scriptOf(step) ?? '');
  const away = all.filter((f) => !f.address || !isLocal(hostOf(f.address) ?? ''));
  return away.length ? page(hostOf(away.find((f) => f.address)?.address ?? ''), 'a web page') : undefined;
}

/** What a step would send, publish or install. */
export function stepSends(step: Step, options: CarefulOptions = {}): Sending[] {
  if (step.mcp && OWN_SERVERS.has(step.mcp.server)) return [];
  // An MCP server's tool that takes a command is a shell: judged by the command.
  const command = commandOf(step.mcp ? 'bash' : step.tool, undefined, step.input);
  if (command) return commandSends(command, options);
  const script = scriptOf(step);
  if (script) return codeSends(script);
  if (!step.mcp) return /^(?:publish_?artifact|artifact|send_?message_?to_?user_?mail)$/i.test(step.tool) ? [PUBLISH] : [];
  if (step.readOnly ?? LOOKING.test(step.mcp.tool)) return [];
  return [{ key: `mcp:${step.mcp.server}/${step.mcp.tool}`, text: 'may send or change something' }];
}

const SERVER_TOOL = /^mcp__(.+?)__(.+)$|^(.+?) › (.+)$/;
/** The tools opencode brings itself: any other name with `_` in it is `server_tool`. */
const OPENCODE_OWN = /^(?:apply_patch|todo_?\w*|plan_\w+|external_directory|doom_loop|web_\w+|code_search|background_\w+|str_replace\w*|multi_edit)$/i;

/** The MCP server and tool in a tool's name as an engine writes it. */
export function mcpTool(tool: string, servers: readonly string[] = [], opencode = false): Step['mcp'] {
  const m = SERVER_TOOL.exec(tool);
  if (m) return { server: m[1] ?? m[3], tool: m[2] ?? m[4] };
  for (const s of [...servers, ...OWN_SERVERS].sort((a, b) => b.length - a.length)) {
    const name = s.replace(/[^a-zA-Z0-9_-]/g, '_');
    if (tool.startsWith(`${name}_`)) return { server: s, tool: tool.slice(name.length).replace(/^_+/, '') };
  }
  const own = opencode && !OPENCODE_OWN.test(tool) ? /^([^_]+)_(.+)$/.exec(tool) : undefined;
  return own ? { server: own[1], tool: own[2] } : undefined;
}

const and = (list: string[]): string => (list.length < 2 ? list.join('') : `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}`);

/** What the approval says: the quiet words behind the command, and the sentence of "Why". `read`: latest last. */
export function carefulAsk(read: readonly Outside[], sends: readonly Sending[]): CarefulAsk {
  return {
    short: `${and(sends.map((s) => s.text))}, after ${read[read.length - 1].did}`,
    why: `The agent read ${and([...new Set(read.map((r) => r.name))])} in this chat, and text from outside can hold hidden orders.`,
  };
}
