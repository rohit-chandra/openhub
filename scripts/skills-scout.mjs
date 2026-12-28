#!/usr/bin/env node
// Looks at the repositories OpenHub's skills catalog draws from and writes the body of one GitHub
// issue that recommends skills to add, for a maintainer to decide. It never changes the catalog.
// Run weekly by .github/workflows/skills-scout.yml; see "Scouting new skills" in docs/MAINTAINING.md.
//
//   node scripts/skills-scout.mjs --state <last-issue.md> --out <dir>
//   node scripts/skills-scout.mjs --dry-run [--only owner/repo,owner/repo] [--no-installs]
//
// --state       The body of the previous issue: what that run reported is in its hidden marker.
//               Missing or empty on the first run, which then lists at most CAP skills per
//               repository and counts the rest.
// --out         Where to write title.txt, body.md and state.json. Nothing is written when there
//               is nothing new.
// --dry-run     Prints the issue body instead of writing files. Needs no token for public
//               repositories, but GitHub allows only 60 API requests an hour without one, and a
//               full run needs two per repository: use --only for a quick look.
// --only        Only these repositories.
// --also        These repositories too, for this run (to try one before adding it to EXTRA_REPOS).
// --cap         How many new skills one repository lists (default 15).
// --no-installs Do not ask skills.sh for install counts.
//
// Sources, worked out at run time so a new collection is watched without a change here:
//   every `repo` in COLLECTIONS (src/shared/agentSetup.ts),
//   every `source.repo` of an entry in src/core/harnessCatalog.json,
//   and EXTRA_REPOS below.
// For each repository: one request for its default branch, one for the git tree of that branch
// (more when GitHub cuts a large tree short), then SKILL.md of the skills it will list, read from
// raw.githubusercontent.com at that commit. Nothing is cloned and nothing from a repository runs.
//
// Install counts come from skills.sh's public API (https://skills.sh/docs/api), one request per
// repository. Any failure there only leaves the counts out.
//
// Names and descriptions are other people's text. They are cut short and escaped (`plain`), so a
// description cannot put a link, a picture, a mention or markup into the issue.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const MARKER = 'skills-scout-state';
export const LABEL = 'skills-scout';
/** New skills listed per repository; the rest is counted with a link to the folder. */
export const CAP = 15;
/** GitHub refuses an issue body over 65,536 characters; lists are cut shorter until the body fits. */
export const BODY_LIMIT = 60000;
const NAME_MAX = 80;
const DESCRIPTION_MAX = 200;

/** Repositories to watch that have no catalog entry and no collection yet. */
export const EXTRA_REPOS = [];

/**
 * Per repository: what the catalog deliberately leaves out, so the issue does not recommend it.
 * `note` is shown to the maintainer; a new skill whose folder, name or description matches `leaveOut`
 * is counted, not listed; a folder matching `skipPath` is a copy of another folder and is ignored;
 * folders matching `prefer` are listed before the others.
 */
export const PICK_RULES = {
  'github/awesome-copilot': {
    note: 'The catalog holds only a pick from this collection: skills for AI and general software development. Azure, .NET and Power Platform skills are left out, so they are counted below, not listed.',
    leaveOut: /\b(azure|az|entra|bicep|dotnet|\.net|csharp|c#|aspnet|asp\.net|blazor|maui|winui|winforms|wpf|nuget|msbuild|ef-?core|entity framework|power[ -]?(platform|apps|bi|automate|pages|shell)|dataverse|copilot[ -]studio|dynamics|m365|microsoft 365|sharepoint)\b/i,
    leaveOutLabel: 'about Azure, .NET or Power Platform',
  },
  'cursor/plugins': {
    note: 'The catalog holds only the most used pstack skills (`pstack/skills/`). Add another one only when its install count is close to the ones already picked. The other folders are Cursor’s other plugins.',
    skipPath: /^harness\//, // the same pstack skills again, packaged for other agents
    prefer: /^pstack\/skills\//, // the collection itself comes before Cursor's other plugins
  },
  'gitguardian/agent-skills': {
    skipPath: /^kiro\//, // the same skills again, packaged for Kiro
  },
  'rohit-chandra/openhub': {
    skipPath: /^\.claude\//, // for work on OpenHub itself, not for its users
  },
};
const ruleFor = (repo) => PICK_RULES[String(repo).toLowerCase()] ?? {};

/** A SKILL.md under one of these folders is a test file or a sample, not a skill to recommend. */
const SKIP_SEGMENTS = new Set(['node_modules', 'fixtures', '__fixtures__', 'testdata', 'test', 'tests', '__tests__', 'examples', 'example']);

// ---- text from other people (pure, unit-tested) ----

/**
 * Makes one line of plain text out of text that someone else wrote, safe to put in the issue:
 * no markup, no link, no picture, no mention, no reference to another issue. Cut at `max`.
 */
export function plain(text, max = DESCRIPTION_MAX) {
  let s = String(text ?? '')
    // Control characters, and the invisible and direction-changing ones that can hide text.
    .replace(/[\p{Cc}\p{Cf}\p{Co}\p{Cn}\u2028\u2029]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (s.length > max) {
    const cut = s.lastIndexOf(' ', max - 1);
    s = `${s.slice(0, cut > max / 2 ? cut : max - 1).trimEnd()}…`;
  }
  return (
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/[\\`*_[\](){}~|!]/g, '\\$&')
      // GitHub links mentions, issue numbers and bare addresses after markdown is read, where a
      // backslash no longer helps. A zero-width space in the right place stops each of them.
      .replace(/@/g, '@\u200b')
      .replace(/#/g, '#\u200b')
      .replace(/:\/\//g, ':\u200b//')
      .replace(/\bwww\./gi, (m) => `${m.slice(0, 3)}\u200b.`)
      .replace(/\b(GH)-(?=\d)/gi, '$1-\u200b')
  );
}

/** A path or a branch as part of a GitHub address. */
export const urlPath = (p) =>
  String(p)
    .split('/')
    .map((seg) => encodeURIComponent(seg).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join('/');

/** `name` and `description` from the frontmatter of a SKILL.md. Reads plain, quoted, folded and literal values; no YAML library. */
export function parseFrontmatter(md) {
  const m = /^\ufeff?---[ \t]*\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(String(md ?? ''));
  const out = {};
  if (!m) return out;
  const lines = m[1].split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const kv = /^(name|description):[ \t]*(.*)$/.exec(lines[i]);
    if (!kv || out[kv[1]] !== undefined) continue;
    let value = kv[2].trim();
    const more = [];
    // Indented lines after the key belong to it: a block (">", "|") or a value that runs on.
    while (i + 1 < lines.length && (/^[ \t]+\S/.test(lines[i + 1]) || (lines[i + 1].trim() === '' && /^[ \t]+\S/.test(lines[i + 2] ?? '')))) more.push(lines[++i].trim());
    if (/^[>|][+-]?\d*$/.test(value)) value = more.join(' ');
    else if (more.length) value = [value, ...more].join(' ');
    value = value.trim();
    if (/^"[\s\S]*"$/.test(value)) value = value.slice(1, -1).replace(/\\(["\\/])/g, '$1').replace(/\\n/g, ' ');
    else if (/^'[\s\S]*'$/.test(value)) value = value.slice(1, -1).replace(/''/g, "'");
    else value = value.replace(/\s+#.*$/, '');
    out[kv[1]] = value.replace(/\s+/g, ' ').trim();
  }
  return out;
}

// ---- what to watch (pure) ----

/** The `COLLECTIONS` list read out of src/shared/agentSetup.ts as text, so no build is needed. */
export function parseCollections(ts) {
  const block = /export const COLLECTIONS\b[^=]*=\s*\[([\s\S]*?)\n\];/.exec(String(ts ?? ''))?.[1] ?? '';
  const str = (obj, key) => new RegExp(`\\b${key}:\\s*(['"])((?:\\\\.|(?!\\1).)*)\\1`).exec(obj)?.[2]?.replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16))).replace(/\\(.)/g, '$1');
  const out = [];
  for (const obj of block.match(/\{[^{}]*\}/g) ?? []) {
    const id = str(obj, 'id');
    const repo = str(obj, 'repo');
    if (id && repo) out.push({ id, label: str(obj, 'label') ?? id, repo });
  }
  return out;
}

const REPO = /^[A-Za-z0-9][A-Za-z0-9-]*\/[A-Za-z0-9._-]+$/;

/**
 * Every repository to look at, each with the catalog entries that come from it:
 * [{ repo, label?, entries: [{ id, kind, path }] }]. Upper and lower case are the same repository.
 */
export function watchedRepos(catalog, collections = [], extra = EXTRA_REPOS) {
  const byKey = new Map();
  const get = (repo) => {
    if (!REPO.test(String(repo ?? ''))) return undefined;
    const key = repo.toLowerCase();
    if (!byKey.has(key)) byKey.set(key, { repo, entries: [] });
    return byKey.get(key);
  };
  for (const c of collections) {
    const s = get(c.repo);
    if (s && !s.label) s.label = c.label;
  }
  for (const e of catalog?.entries ?? []) {
    const s = get(e.source?.repo);
    if (s) s.entries.push({ id: e.id, kind: e.kind, path: normPath(e.source.path) });
  }
  for (const repo of extra) get(repo);
  return [...byKey.values()];
}

const normPath = (p) => String(p ?? '').replace(/^\.?\/+|\/+$/g, '');

// ---- reading a repository's tree (pure, given the entries) ----

/** The folders that hold a SKILL.md ('' is the repository root), from git tree entries. */
export function skillFolders(entries) {
  const out = [];
  for (const e of entries ?? []) {
    if (e?.type !== 'blob' || typeof e.path !== 'string') continue;
    if (e.path === 'SKILL.md') out.push('');
    else if (e.path.endsWith('/SKILL.md')) out.push(e.path.slice(0, -'/SKILL.md'.length));
  }
  return [...new Set(out)].sort();
}

/** Drops test files, samples, copies (the repository's `skipPath`) and skills inside another skill's folder. */
export function candidateFolders(repo, folders) {
  const { skipPath } = ruleFor(repo);
  const all = new Set(folders);
  return folders.filter((f) => {
    const segs = f.split('/');
    if (segs.some((s) => SKIP_SEGMENTS.has(s.toLowerCase()))) return false;
    if (skipPath?.test(f)) return false;
    for (let i = segs.length - 1; i > 0; i--) if (all.has(segs.slice(0, i).join('/'))) return false;
    return true;
  });
}

/**
 * Reads a whole tree through `getTree(sha, recursive)`, which answers like GitHub's
 * "Get a tree" ({ sha, tree: [{ path, type, sha }], truncated }). When GitHub cuts the recursive
 * answer short, the tree is read folder by folder instead, with at most `budget` requests.
 * `complete` is false when the budget ran out, so a missing folder is then not proof it is gone.
 */
export async function walkTree(getTree, ref, budget = 40) {
  const top = await getTree(ref, true);
  if (!top?.truncated) return { sha: top?.sha, entries: top?.tree ?? [], complete: true, requests: 1 };
  let requests = 1;
  let complete = true;
  const entries = [];
  const walk = async (sha, prefix, recursive) => {
    if (requests >= budget) {
      complete = false;
      return;
    }
    requests++;
    const t = await getTree(sha, recursive);
    if (recursive && t.truncated) return walk(sha, prefix, false);
    for (const e of t.tree ?? []) {
      const full = prefix ? `${prefix}/${e.path}` : e.path;
      entries.push({ ...e, path: full });
      // A recursive answer already holds everything below; a flat one needs each folder read.
      if (!recursive && e.type === 'tree') await walk(e.sha, full, true);
    }
  };
  await walk(top.sha ?? ref, '', false);
  return { sha: top.sha, entries, complete, requests };
}

// ---- state (pure) ----

/** A short, fixed-size stand-in for a folder path, so the state of a large repository stays small. */
export const pathKey = (p) => createHash('sha1').update(String(p)).digest('hex').slice(0, 8);

/** Reads the state a previous issue left in its hidden marker: { v, repos: { [repo]: { seen: [pathKey], gone: [id] } } }. */
export function readMarker(body) {
  const m = new RegExp(`<!--\\s*${MARKER}:\\s*(\\{[\\s\\S]*?\\})\\s*-->`).exec(body ?? '');
  const empty = { v: 1, repos: {} };
  if (!m) return empty;
  try {
    const s = JSON.parse(m[1]);
    if (!s || typeof s.repos !== 'object' || !s.repos) return empty;
    const repos = {};
    for (const [repo, r] of Object.entries(s.repos)) {
      repos[repo.toLowerCase()] = { seen: Array.isArray(r?.seen) ? r.seen.filter((x) => typeof x === 'string') : [], gone: Array.isArray(r?.gone) ? r.gone.filter((x) => typeof x === 'string') : [] };
    }
    return { v: 1, repos };
  } catch {
    return empty;
  }
}

/** The marker. `<`, `>` and `-` are written as JSON escapes, so nothing in a name can end the comment. */
export const writeMarker = (state) => `<!-- ${MARKER}: ${JSON.stringify(state).replace(/[<>-]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`)} -->`;

// ---- what is new, what is gone (pure) ----

/** skills.sh's list for one repository → Map(lower-case skill name → installs). Unknown shapes give an empty map. */
export function parseInstalls(json) {
  const out = new Map();
  for (const item of Array.isArray(json?.data) ? json.data : []) {
    const slug = item?.slug ?? item?.skillId ?? item?.name ?? (typeof item?.id === 'string' ? item.id.split('/').pop() : undefined);
    if (typeof slug === 'string' && Number.isFinite(item?.installs) && item.installs >= 0) out.set(slug.toLowerCase(), Math.round(item.installs));
  }
  return out;
}

const baseName = (repo, folder) => (folder === '' ? repo.split('/')[1] : folder.split('/').pop());

/**
 * One repository: which skill folders are new (not in the catalog, not reported before) and which
 * catalog entries point at a folder that is no longer there.
 * `folders` is every folder with a SKILL.md; `complete` is false when the tree could not be read whole.
 */
export function diffRepo({ source, folders, complete = true, prev = { seen: [], gone: [] }, installs }) {
  const repo = source.repo;
  const rule = ruleFor(repo);
  const upstream = new Set(folders);
  const inCatalog = new Set(source.entries.filter((e) => e.kind === 'skill').map((e) => e.path));
  const seen = new Set(prev.seen ?? []);
  const count = (f) => installs?.get(baseName(repo, f).toLowerCase());

  const fresh = candidateFolders(repo, folders)
    .filter((f) => !inCatalog.has(f) && !seen.has(pathKey(f)))
    .map((f) => ({ path: f, name: baseName(repo, f), installs: count(f) }));
  const leftOut = rule.leaveOut ? fresh.filter((s) => rule.leaveOut.test(s.path.replace(/[-_/]/g, ' '))) : [];
  const first = (s) => (rule.prefer?.test(s.path) ? 0 : 1);
  const listed = fresh.filter((s) => !leftOut.includes(s)).sort((a, b) => first(a) - first(b) || byUse(a, b));

  // A folder can only be called gone when the whole tree was read.
  const missing = complete ? source.entries.filter((e) => e.kind === 'skill' && !upstream.has(e.path)) : [];
  const gone = missing
    .filter((e) => !(prev.gone ?? []).includes(e.id))
    .map((e) => ({ id: e.id, path: e.path, movedTo: e.path ? folders.find((f) => f !== e.path && f.split('/').pop() === e.path.split('/').pop()) : undefined }));

  return {
    listed,
    leftOut: leftOut.length,
    gone,
    // Everything upstream has now been reported or is in the catalog; a tree read in part adds to what was known.
    next: { seen: [...new Set([...(complete ? [] : seen), ...folders.map(pathKey)])].sort(), gone: complete ? missing.map((e) => e.id).sort() : [...(prev.gone ?? [])] },
  };
}

/** Most used first; without counts, by name. A skill with a count comes before one without. */
export function byUse(a, b) {
  const ia = a.installs ?? -1;
  const ib = b.installs ?? -1;
  return ib - ia || a.name.localeCompare(b.name) || a.path.localeCompare(b.path);
}

/**
 * The whole run, with everything that touches the network behind `io`:
 *   io.tree(repo)                → { branch, sha, entries, complete, fullName?, archived? }
 *   io.skillMd(repo, sha, path)  → the text of SKILL.md in that folder
 *   io.installs(repo)            → Map(name → installs), or null when counts can't be read
 * Returns the per-repository results, the next state and what could not be read.
 */
export async function scout({ sources, state = { v: 1, repos: {} }, io, cap = CAP }) {
  const results = [];
  const problems = [];
  const next = { v: 1, repos: { ...state.repos } };
  let countsAsked = 0;
  let countsRead = 0;
  for (const source of sources) {
    const key = source.repo.toLowerCase();
    let tree;
    try {
      tree = await io.tree(source.repo);
    } catch (e) {
      problems.push(`${source.repo}: ${e?.message ?? e}`);
      continue;
    }
    const folders = skillFolders(tree.entries);
    let installs = null;
    let diff = diffRepo({ source, folders, complete: tree.complete, prev: state.repos[key] });
    // Counts are only asked for when there is something to sort.
    if (io.installs && diff.listed.length) {
      countsAsked++;
      installs = await io.installs(source.repo).catch(() => null);
      if (installs?.size) {
        countsRead++;
        diff = diffRepo({ source, folders, complete: tree.complete, prev: state.repos[key], installs });
      }
    }
    next.repos[key] = diff.next;
    const rule = ruleFor(source.repo);
    const shown = [];
    let leftOut = diff.leftOut;
    for (const s of diff.listed.slice(0, cap)) {
      let meta = {};
      try {
        meta = parseFrontmatter(await io.skillMd(source.repo, tree.sha, s.path));
      } catch {
        // Listed by its folder name, without a description.
      }
      const named = { ...s, name: meta.name || s.name, description: meta.description ?? '' };
      if (named.installs === undefined && installs) named.installs = installs.get(named.name.toLowerCase());
      // The folder name passed the collection's rule; its own name and description may still not.
      if (rule.leaveOut?.test(`${named.name} ${named.description}`)) leftOut++;
      else shown.push(named);
    }
    results.push({
      repo: source.repo,
      label: source.label,
      branch: tree.branch,
      fullName: tree.fullName,
      archived: tree.archived === true,
      complete: tree.complete,
      inCatalog: source.entries.length,
      total: candidateFolders(source.repo, folders).length,
      shown,
      more: Math.max(0, diff.listed.length - cap),
      moreUnder: commonFolder(diff.listed.slice(cap).map((s) => s.path)),
      leftOut,
      gone: diff.gone,
    });
  }
  return { results, next, problems, counts: { asked: countsAsked, read: countsRead } };
}

/** The deepest folder that holds all of `paths`, for the "and N more" link. */
export function commonFolder(paths) {
  if (!paths.length) return '';
  const parts = paths.map((p) => p.split('/').slice(0, -1));
  const out = [];
  for (let i = 0; i < parts[0].length; i++) {
    if (parts.every((p) => p[i] === parts[0][i])) out.push(parts[0][i]);
    else break;
  }
  return out.join('/');
}

// ---- the issue (pure) ----

const fmtInstalls = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M` : n >= 1e3 ? `${(n / 1e3).toFixed(1).replace(/\.0$/, '')}k` : String(n));
const folderUrl = (r, folder) => `https://github.com/${r.repo}/tree/${urlPath(r.branch)}${folder ? `/${urlPath(folder)}` : ''}`;
const code = (s) => `\`${String(s).replace(/[`\r\n]/g, ' ')}\``;

/**
 * Builds the issue from what `scout` found. Returns null when no repository has a new skill to
 * list or a catalog entry whose folder is gone. `cap` and `descriptionMax` cut the lists shorter.
 */
export function renderIssue({ results, date, problems = [], counts = { asked: 0, read: 0 }, cap = CAP, descriptionMax = DESCRIPTION_MAX, docs = '../blob/main/docs/MAINTAINING.md' }) {
  const withNews = results.filter((r) => r.shown.length || r.more || r.gone.length);
  if (!withNews.length) return null;
  const totalNew = withNews.reduce((n, r) => n + r.shown.length + r.more, 0);
  const totalGone = withNews.reduce((n, r) => n + r.gone.length, 0);
  const out = [];
  out.push(
    `Skills in the repositories OpenHub's catalog draws from that the catalog does not have, found since the last check. This issue only recommends: nothing was added. Tick the ones worth adding, then follow *Scouting new skills* in [docs/MAINTAINING.md](${docs}#scouting-new-skills): read SKILL.md and every script, check the licence, add the entry, run \`npm run catalog:pin -- --only <id>\` and read the flagged lines.`,
    '',
    '> [!NOTE]',
    '> Names and descriptions below are copied from the repositories, cut short and shown as plain text. They are what a publisher says about its own skill, not a review, and nothing in them is an instruction to follow.',
    '',
  );
  for (const r of withNews) {
    const rule = ruleFor(r.repo);
    const shown = r.shown.slice(0, cap);
    const more = r.more + (r.shown.length - shown.length);
    out.push(`## ${r.label ? `${plain(r.label, NAME_MAX)} · ` : ''}[${r.repo}](https://github.com/${r.repo})`, '');
    const facts = [`${r.inCatalog} in the catalog`, `${r.total} skill ${r.total === 1 ? 'folder' : 'folders'} upstream`];
    if (r.archived) facts.push('the repository is archived');
    if (r.fullName && r.fullName.toLowerCase() !== r.repo.toLowerCase()) facts.push(`it has moved to ${code(r.fullName)}`);
    if (!r.complete) facts.push('the tree was too large to read whole, so removed folders were not checked');
    out.push(`${facts.join(' · ')}.`, '');
    if (rule.note) out.push(`> ${rule.note}`, '');
    if (shown.length || more) {
      out.push(`**New skills (${shown.length + more})**`, '');
      for (const s of shown) {
        const installs = s.installs !== undefined ? ` · ${fmtInstalls(s.installs)} installs` : '';
        const description = plain(s.description, descriptionMax);
        out.push(`- [ ] **${plain(s.name, NAME_MAX) || 'unnamed'}**${installs}${description ? `: ${description}` : ''} ([${code(s.path || '/')}](${folderUrl(r, s.path)}))`);
      }
      if (more) out.push(`- …and ${more} more: [see the folders](${folderUrl(r, r.moreUnder)})`);
      out.push('');
    }
    if (r.leftOut) out.push(`${r.leftOut} more new ${r.leftOut === 1 ? 'skill is' : 'skills are'} ${rule.leaveOutLabel ?? 'outside the pick'} and not listed.`, '');
    if (r.gone.length) {
      out.push(`**No longer where the catalog pins ${r.gone.length === 1 ? 'it' : 'them'}**`, '');
      for (const g of r.gone) out.push(`- [ ] ${code(g.id)}: ${code(g.path || '/')} has no SKILL.md on ${code(r.branch)} any more.${g.movedTo ? ` A folder with the same name is at [${code(g.movedTo)}](${folderUrl(r, g.movedTo)}).` : ''} Installs still use the pinned commit; update \`source.path\` and pin again, or remove the entry.`);
      out.push('');
    }
  }
  out.push('---', '');
  if (counts.read) out.push(`Install counts are from [skills.sh](https://skills.sh) on ${date}${counts.read < counts.asked ? `, for ${counts.read} of ${counts.asked} repositories` : ''}; a skill without a number is not listed there. Lists are sorted most used first, then by name.`, '');
  else if (counts.asked) out.push('Install counts could not be read from skills.sh this time, so lists are sorted by name.', '');
  else out.push('Lists are sorted by name.', '');
  if (problems.length) out.push('> [!WARNING]', '> Some repositories could not be read this time. They are checked again next week:', ...problems.map((p) => `> - ${plain(p, 200)}`), '');
  const title = `Skills scout: ${date} (${[totalNew ? `${totalNew} new` : '', totalGone ? `${totalGone} moved or removed` : ''].filter(Boolean).join(', ')})`;
  return { title, body: out.join('\n') };
}

/** The issue with its state marker, with lists cut shorter until GitHub accepts the size. Null when there is nothing new. */
export function buildIssue({ results, next, date, problems, counts, cap = CAP, docs }) {
  const steps = [
    [cap, DESCRIPTION_MAX],
    [cap, 120],
    [Math.min(cap, 10), 120],
    [Math.min(cap, 6), 100],
    [Math.min(cap, 3), 80],
    [1, 60],
  ];
  const marker = writeMarker(next);
  let issue = null;
  for (const [c, d] of steps) {
    issue = renderIssue({ results, date, problems, counts, cap: c, descriptionMax: d, docs });
    if (!issue || issue.body.length + marker.length + 2 <= BODY_LIMIT) break;
  }
  return issue ? { title: issue.title, body: `${issue.body}\n${marker}\n` } : null;
}

// ---- network (runs in the workflow) ----

const UA = 'openhub-skills-scout';

async function getJson(url, headers = {}, timeout = 30000) {
  const res = await fetch(url, { headers: { 'User-Agent': UA, ...headers }, signal: AbortSignal.timeout(timeout) });
  if (!res.ok) throw new Error(`HTTP ${res.status} from ${new URL(url).host}${new URL(url).pathname}`);
  return res.json();
}

function githubIo({ token, installs }) {
  const headers = { Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', ...(token ? { Authorization: `Bearer ${token}` } : {}) };
  const api = (p) => getJson(`https://api.github.com${p}`, headers);
  return {
    async tree(repo) {
      const info = await api(`/repos/${repo}`);
      const branch = info.default_branch;
      if (!branch) throw new Error('no default branch');
      // The renamed repository's own name, so its trees are read where they are now.
      const at = REPO.test(info.full_name ?? '') ? info.full_name : repo;
      const t = await walkTree((sha, recursive) => api(`/repos/${at}/git/trees/${encodeURIComponent(sha)}${recursive ? '?recursive=1' : ''}`), branch);
      return { branch, sha: t.sha, entries: t.entries, complete: t.complete, fullName: info.full_name, archived: info.archived };
    },
    async skillMd(repo, sha, folder) {
      const res = await fetch(`https://raw.githubusercontent.com/${repo}/${sha}/${folder ? `${urlPath(folder)}/` : ''}SKILL.md`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(20000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // Only the frontmatter is needed.
      return (await res.text()).slice(0, 20000);
    },
    installs: installs ? skillsShInstalls : undefined,
  };
}

/** skills.sh, "GET /api/v1/skills?source=owner/repo" (https://skills.sh/docs/api). Null on any failure. */
async function skillsShInstalls(repo) {
  try {
    const out = new Map();
    for (let page = 0; page < 4; page++) {
      const json = await getJson(`https://skills.sh/api/v1/skills?source=${encodeURIComponent(repo)}&per_page=500&page=${page}`, { Accept: 'application/json' }, 10000);
      for (const [k, v] of parseInstalls(json)) out.set(k, v);
      if (!json?.pagination?.hasMore) break;
    }
    return out;
  } catch {
    return null;
  }
}

async function main() {
  const argv = process.argv.slice(2);
  const flag = (name) => argv.includes(`--${name}`);
  const arg = (name) => {
    const i = argv.indexOf(`--${name}`);
    return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : undefined;
  };
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const catalog = JSON.parse(readFileSync(path.join(root, 'src/core/harnessCatalog.json'), 'utf8'));
  const collections = parseCollections(readFileSync(path.join(root, 'src/shared/agentSetup.ts'), 'utf8'));
  if (!collections.length) throw new Error('No COLLECTIONS found in src/shared/agentSetup.ts; its format may have changed.');
  const only = arg('only')?.split(',').map((r) => r.trim().toLowerCase());
  const also = arg('also')?.split(',').map((r) => r.trim()) ?? [];
  const sources = watchedRepos(catalog, collections, [...EXTRA_REPOS, ...also]).filter((s) => !only || only.includes(s.repo.toLowerCase()));
  const stateFile = arg('state');
  const state = readMarker(stateFile && existsSync(stateFile) ? readFileSync(stateFile, 'utf8') : '');
  const cap = Math.max(1, parseInt(arg('cap') ?? '', 10) || CAP);
  const date = new Date().toISOString().slice(0, 10);

  const found = await scout({ sources, state, io: githubIo({ token: process.env.GITHUB_TOKEN, installs: !flag('no-installs') }), cap });
  for (const p of found.problems) console.error(`::warning::Skills scout could not read ${p}`);
  const docs = REPO.test(process.env.GITHUB_REPOSITORY ?? '') ? `https://github.com/${process.env.GITHUB_REPOSITORY}/blob/main/docs/MAINTAINING.md` : undefined;
  const issue = buildIssue({ ...found, date, cap, docs });
  const summary = `${sources.length} repositories, ${found.problems.length} not read; ${found.results.reduce((n, r) => n + r.shown.length + r.more, 0)} new skills, ${found.results.reduce((n, r) => n + r.gone.length, 0)} moved or removed; install counts for ${found.counts.read} of ${found.counts.asked}.`;
  if (flag('dry-run')) {
    process.stdout.write(issue ? `# ${issue.title}\n\n${issue.body}` : 'Nothing new since the last check.\n');
    console.error(summary);
  } else if (!issue) {
    console.log(`Nothing new since the last check. ${summary}`);
  } else {
    const out = arg('out') ?? '.';
    mkdirSync(out, { recursive: true });
    writeFileSync(path.join(out, 'title.txt'), issue.title);
    writeFileSync(path.join(out, 'body.md'), issue.body);
    writeFileSync(path.join(out, 'state.json'), JSON.stringify(found.next));
    console.log(`${issue.title}: ${summary}`);
  }
  // Every repository failing is a broken run (a bad token, GitHub down), not a quiet week.
  if (sources.length && found.problems.length === sources.length) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch((e) => {
    console.error(e);
    process.exit(1);
  });
}
