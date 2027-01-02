import type { EngineId } from './types';
import { MAX_ISSUE_URL, prefilledIssueUrl } from './feedback';

/**
 * Optional agent setup: skills and MCP servers from OpenHub's own pinned catalog
 * (`src/core/harnessCatalog.json`). Shared by the host (`src/ui/agentSetup.ts`) and the webview
 * (`webview/src/components/AgentSetup.tsx`): the catalog's types, the essentials, packs and role
 * bundles, the filters of the browse view, the pills, the token arithmetic and its budget and the link that asks for something missing. No Node, no vscode.
 */

export type PublisherType = 'official' | 'maintainer' | 'community';
/** What independent tests of a token saver found: good (lower bill), mixed, none (no test), bad (no saving or a higher bill). */
export type EvidenceTone = 'good' | 'mixed' | 'none' | 'bad';
export type EntryFlag = 'scripts' | 'subAgents' | 'outward' | 'manual' | 'heavy' | 'bestOnClaude';

export interface CatalogSource {
  repo?: string;
  path?: string;
  commit?: string;
  /** Commit date, YYYY-MM-DD. */
  date?: string;
  /** `sha256:<hex>` over the files OpenHub installs (`folderChecksum` in `src/core/skillArchive.ts`). */
  checksum?: string;
  files?: number;
  bytes?: number;
  /** Licence files from the repository root added to the copy, when its folder has none. */
  licenceFiles?: string[];
  /** Paths inside the folder that are not installed (test fixtures with fake secrets and the like). */
  exclude?: string[];
  /** How many lines the secret check and the command guard flag in this pin; read by the reviewer. */
  findings?: number;
  /** Databricks: the name `databricks aitools install` takes. */
  skill?: string;
}

export interface McpInput {
  id: string;
  label: string;
  placeholder?: string;
  /** What a value must look like (a regular expression), checked before anything is written. */
  pattern?: string;
}

export interface CatalogMcp {
  /** The name it gets in each engine's configuration. */
  server: string;
  transport: 'http' | 'stdio';
  /** May hold `{input}` placeholders from `inputs`. */
  url?: string;
  headers?: Record<string, string>;
  command?: string;
  args?: string[];
  /** Variables the server reads from the user's own environment (named, never stored by OpenHub). */
  envVars?: string[];
  inputs?: McpInput[];
  /** none: works as added; oauth: each engine signs in on first use; env: needs a variable set. */
  signIn: 'none' | 'oauth' | 'env';
  /** A program that must be on PATH for a stdio server. */
  needsCommand?: string;
  tools?: number;
  /** Measured tokens of its tool definitions, when known. */
  tokens?: number;
  costNote?: string;
}

export interface CatalogEntry {
  id: string;
  /** tool: a program the user installs themselves (a proxy, a CLI with hooks); OpenHub links to its setup steps and installs nothing. */
  kind: 'skill' | 'mcp' | 'tool';
  name: string;
  publisher: string;
  publisherType: PublisherType;
  category: string;
  /** A `COLLECTIONS` id: the publisher's set this entry belongs to. */
  collection?: string;
  /** One of the one or two top picks of its category. */
  recommended?: boolean;
  /** Entries that do the same job share this id (tdd, debugging, code-review …); the sheet folds them under the recommended one and warns on a second pick. */
  similar?: string;
  /** Installs counted by skills.sh when the catalog was last refreshed (`Catalog.installsDate`); sorts a collection, most used first. */
  installs?: number;
  /** One line, at most 90 characters, saying what `evidence` rests on is good, mixed, absent or bad. */
  evidenceTone?: EvidenceTone;
  /** kind tool: the page with its setup steps. */
  setupUrl?: string;
  /** One line, at most 90 characters. */
  description: string;
  licence: string;
  source: CatalogSource;
  /** Databricks' skills are installed by its own CLI, never copied. */
  install?: 'databricks-cli';
  /** About what SKILL.md costs when an agent uses it (its size ÷ 4). */
  tokens?: number;
  needs?: string[];
  flags?: EntryFlag[];
  /** Other entries that are added with this one. */
  requires?: string[];
  /** A short, measured reason to pick it, shown in green. */
  evidence?: string;
  /** What to know before adding it. */
  note?: string;
  mcp?: CatalogMcp;
}

export interface Catalog {
  version: number;
  /** YYYY-MM-DD: when `installs` were last read. */
  installsDate?: string;
  entries: CatalogEntry[];
}

export type SetupScope = 'user' | 'project';
export const SCOPE_LABELS: Record<SetupScope, string> = { user: 'All my projects', project: 'This project' };

/** Every skill costs its name and description in every session, before it is used. */
export const SKILL_LISTING_TOKENS = 100;

/** One list of categories: every entry is in exactly one. */
export const CATEGORY_LABELS: Record<string, string> = {
  'token-optimization': 'Token optimization',
  security: 'Security',
  'code-review': 'Code review and PRs',
  planning: 'Planning and tracking',
  testing: 'Testing and debugging',
  diagrams: 'Architecture and diagrams',
  frontend: 'Frontend and design',
  data: 'Data and SQL',
  cloud: 'Cloud and DevOps',
  'agent-building': 'Agent building',
  documents: 'Documents and writing',
};

export interface Collection {
  id: string;
  /** The publisher's own name for its set of skills. */
  label: string;
  /** owner/repo on GitHub. */
  repo: string;
  /** Who is behind it, when the label does not say. */
  by?: string;
  note?: string;
}

/** Sets of skills by one publisher: a filter and the grey label on a row, never a second grouping. */
export const COLLECTIONS: Collection[] = [
  { id: 'rohit-chandra', label: 'Rohit Chandra\u2019s Skills', repo: 'rohit-chandra/openhub', note: 'By the maker of OpenHub.' },
  { id: 'anthropic', label: 'Anthropic Skills', repo: 'anthropics/skills' },
  { id: 'openai', label: 'OpenAI Skills', repo: 'openai/skills', note: 'OpenAI archived the repository; these are pinned copies.' },
  { id: 'databricks', label: 'Databricks Agent Skills', repo: 'databricks/databricks-agent-skills', note: 'Installed by the Databricks CLI.' },
  { id: 'addy-osmani', label: 'Addy Osmani\u2019s Agent Skills', repo: 'addyosmani/agent-skills' },
  { id: 'matt-pocock', label: 'Matt Pocock Skills', repo: 'mattpocock/skills' },
  { id: 'pstack', label: 'pstack', repo: 'cursor/plugins', by: 'Lauren Tan (poteto)', note: 'Written for Cursor; the skills are plain SKILL.md folders.' },
  { id: 'superpowers', label: 'Superpowers', repo: 'obra/superpowers', by: 'Jesse Vincent (obra)' },
  { id: 'cursor', label: 'Cursor Skills', repo: 'cursor/plugins', by: 'Cursor' },
  { id: 'noodle', label: 'Noodle skills', repo: 'poteto/noodle', by: 'Lauren Tan (poteto)', note: 'Noodle itself is an agent orchestrator you install separately; a few skills only work with it.' },
  { id: 'karpathy', label: 'Karpathy Guidelines', repo: 'multica-ai/andrej-karpathy-skills', note: 'Made by the community from Andrej Karpathy\u2019s notes, not by him.' },
  { id: 'gitguardian', label: 'GitGuardian Agent Skills', repo: 'GitGuardian/agent-skills', note: 'Needs a GitGuardian account; ggshield scans through GitGuardian\u2019s service.' },
  { id: 'sentry', label: 'Sentry Skills', repo: 'getsentry/skills' },
  { id: 'trail-of-bits', label: 'Trail of Bits Skills', repo: 'trailofbits/skills' },
  { id: 'awesome-copilot', label: 'Awesome GitHub Copilot', repo: 'github/awesome-copilot' },
  { id: 'vercel', label: 'Vercel Agent Skills', repo: 'vercel-labs/agent-skills' },
  { id: 'cloudflare', label: 'Cloudflare Skills', repo: 'cloudflare/skills' },
  { id: 'owasp', label: 'OWASP', repo: 'OWASP/secure-agent-playbook' },
];

export function collectionOf(e: Pick<CatalogEntry, 'collection'>): Collection | undefined {
  return COLLECTIONS.find((c) => c.id === e.collection);
}

const CATEGORY_ORDER = Object.keys(CATEGORY_LABELS);

/** Ticked for everyone, in this order: one top pick per everyday job. An id the catalog does not have (yet) is skipped. */
export const ESSENTIALS = ['ponytail', 'karpathy-guidelines', 'mp-grill-me', 'gitguardian-scan-secrets', 'sentry-security-review', 'addy-security-and-hardening', 'mp-code-review', 'mp-diagnosing-bugs', 'archify', 'asd-ste100'];

export interface Pack {
  id: string;
  label: string;
  picks: string[];
  /** Who is behind it, when the label does not say. */
  by?: string;
}

/**
 * The most used pstack skills for the "pstack and Noodle" pack ("PSTACK_PACK" in the catalog builder's notes).
 * COORDINATOR: extend or change this list when the catalog's pstack picks change.
 */
export const PSTACK_PACK = ['pstack-unslop', 'pstack-typescript-best-practices', 'pstack-blast-radius', 'pstack-how', 'pstack-why', 'pstack-architect', 'pstack-principle-fix-root-causes', 'pstack-create-verification-skill'];

/** Sets to add on top of the essentials, none ticked. An entry is in one pack at most. */
export const PACKS: Pack[] = [
  { id: 'token-optimization', label: 'More token optimization', picks: ['caveman', 'token-efficiency'] },
  { id: 'security-review', label: 'Security review', picks: ['tob-differential-review', 'gitguardian-install-hooks', 'sentry-gha-security-review'] },
  { id: 'diagrams', label: 'Architecture diagrams', picks: ['archify-pr', 'mermaid-diagrams'] },
  { id: 'rohit-chandra', label: 'Rohit Chandra\u2019s Skills', picks: ['pr-showcase'] },
  { id: 'anthropic', label: 'Anthropic Skills', picks: ['anthropic-frontend-design', 'anthropic-skill-creator', 'anthropic-mcp-builder', 'anthropic-pdf', 'anthropic-webapp-testing'] },
  { id: 'openai', label: 'OpenAI Skills', picks: ['openai-gh-fix-ci', 'openai-gh-address-comments', 'openai-jupyter-notebook', 'openai-security-threat-model', 'openai-define-goal'] },
  { id: 'matt-pocock', label: 'Matt Pocock Skills', picks: ['mp-tdd', 'mp-to-spec', 'mp-to-tickets', 'mp-handoff', 'mp-pr'] },
  { id: 'pstack-noodle', label: 'pstack and Noodle', by: 'Lauren Tan (poteto)', picks: [...PSTACK_PACK, 'noodle-adversarial-review'] },
  { id: 'superpowers', label: 'Superpowers', by: 'Jesse Vincent (obra)', picks: ['superpowers-systematic-debugging', 'superpowers-verification-before-completion', 'superpowers-requesting-code-review', 'superpowers-receiving-code-review', 'superpowers-dispatching-parallel-agents'] },
  { id: 'databricks', label: 'Databricks', picks: ['databricks-core', 'databricks-data-discovery', 'databricks-dbsql', 'databricks-jobs', 'databricks-mlflow-evaluation', 'mcp-databricks'] },
];

/** New in this release: a "New" tag on the row and on the collection. Keep it short; clear it with the next release. */
export const NEW_COLLECTIONS = ['cursor', 'superpowers'];
export const NEW_ENTRIES = [
  'pr-showcase',
  'visual-pr',
  'vercel-dogfood',
  'google-agents-cli-adk-code',
  'vercel-agent-browser',
  'openai-security-best-practices',
  'openai-security-threat-model',
  'openai-security-ownership-map',
  'openai-define-goal',
  'openai-cli-creator',
  'openai-transcribe',
  'anthropic-webapp-testing',
  'anthropic-canvas-design',
  'anthropic-algorithmic-art',
  'anthropic-theme-factory',
  'anthropic-slack-gif-creator',
  'pstack-create-verification-skill',
  'pstack-maintain-verification-skill',
  'pstack-principle-fix-root-causes',
  'pstack-principle-attack-the-premise',
  'pstack-principle-test-behavior-not-implementation',
  'pstack-principle-explain-the-number',
  'pstack-principle-sequence-verifiable-units',
  'pstack-principle-outcome-oriented-execution',
  'pstack-principle-migrate-callers-then-delete-legacy-apis',
  'pstack-principle-build-the-lever',
  'pstack-principle-subtract-before-you-add',
  'pstack-principle-laziness-protocol',
  'pstack-principle-minimize-reader-load',
  'pstack-principle-foundational-thinking',
  'pstack-principle-model-the-domain',
  'pstack-principle-make-operations-idempotent',
  'pstack-principle-separate-before-serializing-shared-state',
  'pstack-principle-exhaust-the-design-space',
  'pstack-principle-experience-first',
  'pstack-correct',
  'pstack-sharpen',
  'pstack-teach',
  'pstack-bro',
  'pstack-ketchup',
  'pstack-tdd',
];

export function isNewEntry(e: Pick<CatalogEntry, 'id' | 'collection'>): boolean {
  return NEW_ENTRIES.includes(e.id) || (!!e.collection && NEW_COLLECTIONS.includes(e.collection));
}

export interface SetupRole {
  id: string;
  label: string;
  picks: string[];
}

/** Role bundles from the catalog research (section 5): 3 to 5 items, the smallest useful context. */
export const ROLES: SetupRole[] = [
  { id: 'developer', label: 'Software developer', picks: ['sentry-find-bugs', 'mp-tdd', 'mp-diagnosing-bugs', 'mp-pr', 'mcp-context7'] },
  { id: 'ai', label: 'AI engineer', picks: ['anthropic-mcp-builder', 'owasp-mcp-server-review', 'owasp-agent-security-audit', 'mp-writing-for-agents', 'sentry-skill-scanner'] },
  { id: 'ml', label: 'ML engineer', picks: ['openai-jupyter-notebook', 'tob-property-based-testing', 'mp-diagnosing-bugs'] },
  { id: 'data-engineer', label: 'Data engineer', picks: ['ac-sql-code-review', 'ac-sql-optimization', 'mcp-postgres'] },
  { id: 'data-analyst', label: 'Data analyst', picks: ['anthropic-xlsx', 'openai-jupyter-notebook', 'ac-sql-optimization', 'mcp-postgres'] },
  { id: 'lead', label: 'Lead or reviewer', picks: ['mp-grill-me', 'mp-code-review', 'mp-to-tickets', 'mermaid-diagrams'] },
  { id: 'manager', label: 'Manager', picks: ['anthropic-internal-comms', 'ac-meeting-minutes', 'mp-handoff', 'mcp-linear'] },
  { id: 'security', label: 'Security-minded', picks: ['sentry-security-review', 'tob-differential-review', 'sentry-gha-security-review', 'tob-supply-chain-risk-auditor'] },
];

/** What an engine does with skills and MCP servers, for the "Works in" lines. */
export const ENGINE_SKILLS: Record<EngineId, string> = {
  opencode: 'reads ~/.agents/skills itself',
  'claude-code': 'reads ~/.claude/skills: OpenHub links each skill there',
  codex: 'reads ~/.agents/skills itself',
  grok: 'reads ~/.agents/skills itself',
  'vscode-lm': 'loaded by OpenHub',
  direct: 'loaded by OpenHub',
};

export function categoryLabel(c: string): string {
  return CATEGORY_LABELS[c] ?? c.replace(/-/g, ' ').replace(/^./, (x) => x.toUpperCase());
}

/** Entries grouped by category, in the sheet's order. */
export function byCategory(entries: readonly CatalogEntry[]): { id: string; label: string; entries: CatalogEntry[] }[] {
  const map = new Map<string, CatalogEntry[]>();
  for (const e of entries) map.set(e.category, [...(map.get(e.category) ?? []), e]);
  const rank = (c: string) => (CATEGORY_ORDER.includes(c) ? CATEGORY_ORDER.indexOf(c) : CATEGORY_ORDER.length);
  return [...map.entries()].sort((a, b) => rank(a[0]) - rank(b[0]) || a[0].localeCompare(b[0])).map(([id, list]) => ({ id, label: categoryLabel(id), entries: list }));
}

/** A tool is set up by the user from its own page: never ticked, never installed by OpenHub. */
export function selectable(e: Pick<CatalogEntry, 'kind'>): boolean {
  return e.kind !== 'tool';
}

/** These ids as entries, in the same order: what the catalog does not have is skipped, and so are tools. */
export function entriesOf(ids: readonly string[], catalog: readonly CatalogEntry[]): CatalogEntry[] {
  const by = new Map(catalog.map((e) => [e.id, e]));
  return [...new Set(ids)].map((id) => by.get(id)).filter((e): e is CatalogEntry => !!e && selectable(e));
}

/** The ids to tick at the start: the essentials plus each chosen role's picks. With a catalog, only what it has. */
export function defaultSelection(roles: readonly string[] = [], catalog?: readonly CatalogEntry[]): string[] {
  const out = new Set(ESSENTIALS);
  for (const r of ROLES) if (roles.includes(r.id)) r.picks.forEach((p) => out.add(p));
  return catalog ? entriesOf([...out], catalog).map((e) => e.id) : [...out];
}

/** all: every pick is ticked; some: a few; none. Picks the catalog does not have do not count. */
export function tickState(picks: readonly string[], picked: ReadonlySet<string>, catalog: readonly CatalogEntry[]): 'all' | 'some' | 'none' {
  const there = entriesOf(picks, catalog);
  const on = there.filter((e) => picked.has(e.id)).length;
  return on === 0 ? 'none' : on === there.length ? 'all' : 'some';
}

/** The selection with what each entry needs added (setup for code-review, archify for archify-pr …). Unknown ids and tools drop out. */
export function withRequires(ids: readonly string[], catalog: readonly CatalogEntry[]): string[] {
  const by = new Map(catalog.map((e) => [e.id, e]));
  const out: string[] = [];
  const add = (id: string) => {
    if (out.includes(id) || !by.has(id) || by.get(id)?.kind === 'tool') return;
    for (const r of by.get(id)?.requires ?? []) add(r);
    out.push(id);
  };
  ids.forEach(add);
  return out;
}

export interface SelectionCost {
  skills: number;
  servers: number;
  /** Tokens in every session: each skill's listing, and the tool definitions of servers whose cost is known. */
  always: number;
  /** Plus every selected skill's SKILL.md, if an agent used them all. */
  whenUsed: number;
  /** Servers whose cost is not known until they are added. */
  unknownServers: number;
}

export function selectionCost(entries: readonly CatalogEntry[]): SelectionCost {
  const c: SelectionCost = { skills: 0, servers: 0, always: 0, whenUsed: 0, unknownServers: 0 };
  for (const e of entries) {
    if (e.kind === 'tool') continue;
    if (e.kind === 'mcp') {
      c.servers++;
      if (e.mcp?.tokens) c.always += e.mcp.tokens;
      else c.unknownServers++;
    } else {
      c.skills++;
      c.always += SKILL_LISTING_TOKENS;
      c.whenUsed += e.tokens ?? 0;
    }
  }
  c.whenUsed += c.always;
  return c;
}

/** 940, 1.2k, 13k. */
export function kTokens(n: number): string {
  if (n < 1000) return String(Math.round(n));
  return n >= 10_000 ? `${Math.round(n / 1000)}k` : `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`;
}

/** The cost line under an entry. */
export function costLine(e: CatalogEntry): string {
  if (e.kind === 'tool') return 'set up outside OpenHub';
  if (e.kind === 'mcp') {
    const m = e.mcp;
    if (m?.costNote) return `${m.costNote} every session`;
    if (m?.tokens) return `${m.tools ? `${m.tools} tools · ` : ''}~${kTokens(m.tokens)} every session`;
    return 'cost measured when added';
  }
  return `~${SKILL_LISTING_TOKENS} every session · ${kTokens(e.tokens ?? 0)} when used`;
}

/** What one entry adds to every session: a skill's listing, a server's tool definitions when measured. */
export function alwaysTokens(e: CatalogEntry | undefined, kind: CatalogEntry['kind'] = 'skill'): number | undefined {
  const k = e?.kind ?? kind;
  if (k === 'tool') return 0;
  if (k === 'mcp') return e?.mcp?.tokens;
  return SKILL_LISTING_TOKENS;
}

/** The cost at the right of a row: "~100", "~3.8k"; empty when it is not known yet or there is none. */
export function rowCost(e: CatalogEntry): string {
  const n = alwaysTokens(e);
  return e.kind === 'tool' || n === undefined ? '' : `~${kTokens(n)}`;
}

/* ------------------------------------------------------------- the budget */

/** Tokens in every session: under this is Light. */
export const BUDGET_OK = 1000;
/** From this on it is Heavy. */
export const BUDGET_HEAVY = 3000;
/** From this on all four steps of the meter are lit. */
export const BUDGET_FULL = 6000;

export type BudgetLevel = 'light' | 'ok' | 'heavy';
export const BUDGET_LABELS: Record<BudgetLevel, string> = { light: 'Light', ok: 'OK', heavy: 'Heavy' };

export function budgetLevel(tokens: number): BudgetLevel {
  return tokens < BUDGET_OK ? 'light' : tokens < BUDGET_HEAVY ? 'ok' : 'heavy';
}

/** How many of the meter's four steps are lit: none for nothing, one for Light, two for OK, three or four for Heavy. */
export function budgetSteps(tokens: number): 0 | 1 | 2 | 3 | 4 {
  if (tokens <= 0) return 0;
  return tokens < BUDGET_OK ? 1 : tokens < BUDGET_HEAVY ? 2 : tokens < BUDGET_FULL ? 3 : 4;
}

/* ------------------------------------------------------- browse and search */

export type TypeFilter = 'all' | 'skill' | 'mcp';
export const TYPE_LABELS: Record<TypeFilter, string> = { all: 'All', skill: 'Skills', mcp: 'MCP servers' };
/** The collection filter's value for entries of no collection. */
export const OTHER_COLLECTION = 'other';

export interface EntryFilter {
  type?: TypeFilter;
  /** A `COLLECTIONS` id, `OTHER_COLLECTION`, or nothing for all. */
  collection?: string;
  category?: string;
  query?: string;
}

/** The label after a row's name: its collection, or its publisher when it is in none. */
export function collectionLabel(e: Pick<CatalogEntry, 'collection' | 'publisher'>): string {
  return collectionOf(e)?.label ?? e.publisher;
}

const words = (q: string | undefined): string[] => (q ?? '').toLowerCase().split(/\s+/).filter(Boolean);

/** Every word of the query is in the name, the publisher, the collection, the description or the category. */
export function matchesQuery(e: CatalogEntry, query: string | undefined): boolean {
  const w = words(query);
  if (!w.length) return true;
  const text = `${e.name} ${e.publisher} ${collectionOf(e)?.label ?? ''} ${e.description} ${categoryLabel(e.category)} ${e.kind === 'mcp' ? 'mcp server' : e.kind}`.toLowerCase();
  return w.every((x) => text.includes(x));
}

export function filterEntries(entries: readonly CatalogEntry[], f: EntryFilter): CatalogEntry[] {
  return entries.filter((e) => {
    if (f.type && f.type !== 'all' && e.kind !== f.type) return false;
    if (f.collection === OTHER_COLLECTION ? !!collectionOf(e) : f.collection ? e.collection !== f.collection : false) return false;
    if (f.category && e.category !== f.category) return false;
    return matchesQuery(e, f.query);
  });
}

/** Search results: a match in the name first, then recommended, otherwise the catalog's order. */
export function searchEntries(entries: readonly CatalogEntry[], f: EntryFilter): CatalogEntry[] {
  const w = words(f.query);
  const rank = (e: CatalogEntry) => (w.some((x) => e.name.toLowerCase().includes(x)) ? 0 : 2) + (e.recommended ? 0 : 1);
  return filterEntries(entries, { ...f, category: undefined })
    .map((e, i) => ({ e, i, r: rank(e) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map((x) => x.e);
}

/** A text cut at what the query matches, to mark the hits. */
export function highlight(text: string, query: string | undefined): { text: string; hit: boolean }[] {
  const w = words(query).map((x) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!w.length || !text) return [{ text, hit: false }];
  const out: { text: string; hit: boolean }[] = [];
  let last = 0;
  for (const m of text.matchAll(new RegExp(w.join('|'), 'gi'))) {
    if (!m[0]) continue;
    if (m.index > last) out.push({ text: text.slice(last, m.index), hit: false });
    out.push({ text: m[0], hit: true });
    last = m.index + m[0].length;
  }
  if (last < text.length) out.push({ text: text.slice(last), hit: false });
  return out;
}

/** The category list with how many entries each has: the eleven, then any the list does not know. */
export function categoryCounts(entries: readonly CatalogEntry[]): { id: string; label: string; count: number }[] {
  const n = new Map<string, number>();
  for (const e of entries) n.set(e.category, (n.get(e.category) ?? 0) + 1);
  const ids = [...CATEGORY_ORDER, ...[...n.keys()].filter((c) => !CATEGORY_ORDER.includes(c)).sort()];
  return ids.map((id) => ({ id, label: categoryLabel(id), count: n.get(id) ?? 0 }));
}

/** The collection filter: every collection that has entries with its count, and what is in none. */
export function collectionCounts(entries: readonly CatalogEntry[]): { collections: { collection: Collection; count: number }[]; other: { count: number; publishers: string[] } } {
  const collections = COLLECTIONS.map((collection) => ({ collection, count: entries.filter((e) => e.collection === collection.id).length })).filter((c) => c.count > 0);
  const rest = entries.filter((e) => !collectionOf(e));
  return { collections, other: { count: rest.length, publishers: [...new Set(rest.map((e) => e.publisher))] } };
}

/** "Cloudflare, Google, AWS and 9 more". */
export function someNames(names: readonly string[], show = 3): string {
  if (names.length <= show + 1) return names.join(', ');
  return `${names.slice(0, show).join(', ')} and ${names.length - show} more`;
}

/** A category's list: the recommended ones first, otherwise the catalog's order. */
export function recommendedFirst(entries: readonly CatalogEntry[]): CatalogEntry[] {
  return [...entries.filter((e) => e.recommended), ...entries.filter((e) => !e.recommended)];
}

export interface SimilarRow {
  entry: CatalogEntry;
  /** Entries of this list that do the same job, folded under it. */
  similar: CatalogEntry[];
}

/** A list with entries that do the same job folded under the recommended one of them (or the first). */
export function similarRows(entries: readonly CatalogEntry[]): SimilarRow[] {
  const groups = new Map<string, CatalogEntry[]>();
  for (const e of entries) if (e.similar) groups.set(e.similar, [...(groups.get(e.similar) ?? []), e]);
  const head = (g: CatalogEntry[]) => g.find((e) => e.recommended) ?? g[0];
  const rows: SimilarRow[] = [];
  for (const e of entries) {
    const g = e.similar ? groups.get(e.similar)! : [e];
    // The group stands where its first entry stood, led by the recommended one.
    if (g[0] !== e) continue;
    const h = head(g);
    rows.push({ entry: h, similar: g.filter((x) => x !== h) });
  }
  return rows;
}

/** An entry already picked (or installed) that does the same job as this one. */
export function similarPicked(id: string, picked: Iterable<string>, catalog: readonly CatalogEntry[]): CatalogEntry | undefined {
  const by = new Map(catalog.map((e) => [e.id, e]));
  const group = by.get(id)?.similar;
  if (!group) return undefined;
  for (const p of picked) if (p !== id && by.get(p)?.similar === group) return by.get(p);
  return undefined;
}

/**
 * Two skills of one similar group with the same name install into the same folder (pstack's and
 * Noodle's `unslop`): the installer replaces one with the other, so only one of them can be picked.
 */
export function sameFolder(a: Pick<CatalogEntry, 'name' | 'similar' | 'kind'>, b: Pick<CatalogEntry, 'name' | 'similar' | 'kind'>): boolean {
  return !!a.similar && a.similar === b.similar && a.name === b.name && a.kind === 'skill' && b.kind === 'skill';
}

export type CollectionSort = 'installs' | 'name';
export const SORT_LABELS: Record<CollectionSort, string> = { installs: 'Most used', name: 'Name' };

/** One collection's entries: most installed first, then by name; or by name alone. */
export function sortCollection(entries: readonly CatalogEntry[], sort: CollectionSort = 'installs'): CatalogEntry[] {
  const name = (a: CatalogEntry, b: CatalogEntry) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id);
  return [...entries].sort((a, b) => (sort === 'installs' ? (b.installs ?? 0) - (a.installs ?? 0) : 0) || name(a, b));
}

/** The entry that gets "Most used": the most installed one, when installs are known at all. */
export function mostUsed(entries: readonly CatalogEntry[]): string | undefined {
  const top = sortCollection(entries)[0];
  return top?.installs ? top.id : undefined;
}

/** The one warning a row shows; the rest is in its details. */
export function warnPill(e: CatalogEntry): Pill | undefined {
  const all = pills(e);
  return ['Posts or pushes', 'Has scripts', 'Heavy'].map((l) => all.find((p) => p.label === l)).find((p) => !!p);
}

/* ---------------------------------------------------------- what is installed */

export interface InstalledCost {
  item: InstalledItem;
  /** Tokens it adds to every session; undefined for a server that was not measured. */
  tokens?: number;
  /** Another installed entry that does the same job. */
  sameJobAs?: string;
}

/** What OpenHub installed, largest cost first (then by name), each with what it adds to every session. */
export function installedByCost(installed: readonly InstalledItem[], catalog: readonly CatalogEntry[]): InstalledCost[] {
  const by = new Map(catalog.map((e) => [e.id, e]));
  const ids = [...new Set(installed.map((i) => i.id))];
  return installed
    .map((item) => ({ item, tokens: alwaysTokens(by.get(item.id), item.kind), sameJobAs: similarPicked(item.id, ids, catalog)?.name }))
    .sort((a, b) => (b.tokens ?? 0) - (a.tokens ?? 0) || a.item.name.localeCompare(b.item.name, 'en', { sensitivity: 'base' }));
}

export interface InstalledTotal {
  skills: number;
  servers: number;
  /** Skills on this computer that OpenHub did not install: each one's listing loads too. */
  found: number;
  tokens: number;
  unknownServers: number;
}

/** What loads before the first message: every installed skill's listing, the measured servers, and the skills found elsewhere. */
export function installedTotal(installed: readonly InstalledItem[], found: readonly FoundSkill[], catalog: readonly CatalogEntry[]): InstalledTotal {
  const t: InstalledTotal = { skills: 0, servers: 0, found: found.length, tokens: found.length * SKILL_LISTING_TOKENS, unknownServers: 0 };
  for (const c of installedByCost(installed, catalog)) {
    if (c.item.kind === 'mcp') {
      t.servers++;
      if (c.tokens === undefined) t.unknownServers++;
    } else t.skills++;
    t.tokens += c.tokens ?? 0;
  }
  return t;
}

/** "3 skills and 1 MCP server". */
export function countWords(skills: number, servers: number): string {
  return [skills ? (skills === 1 ? '1 skill' : `${skills} skills`) : '', servers ? (servers === 1 ? '1 MCP server' : `${servers} MCP servers`) : ''].filter(Boolean).join(' and ') || 'nothing';
}

export interface Pill {
  label: string;
  tone?: 'official' | 'warn';
  title?: string;
}

export function pills(e: CatalogEntry): Pill[] {
  const p: Pill[] = [];
  const f = new Set(e.flags ?? []);
  p.push(e.publisherType === 'official' ? { label: 'Official', tone: 'official', title: `Published by ${e.publisher}` } : e.publisherType === 'maintainer' ? { label: 'Maintainer', title: 'A well-known individual maintainer' } : { label: 'Community', title: 'A community project' });
  if (e.kind === 'mcp') p.push({ label: 'MCP server' });
  if (e.kind === 'tool') p.push({ label: 'External tool', title: 'A program you set up yourself. OpenHub links to its setup steps and installs nothing.' });
  if (f.has('scripts')) p.push({ label: 'Has scripts', tone: 'warn', title: 'Comes with scripts the agent may run. OpenHub runs nothing on install.' });
  if (f.has('subAgents')) p.push({ label: 'Needs sub-agents', title: 'Works in engines with sub-agents: opencode, Claude Code, Codex' });
  if (f.has('outward')) p.push({ label: 'Posts or pushes', tone: 'warn', title: 'Can post to GitHub or your tracker: comments, issues or pushes' });
  if (e.install === 'databricks-cli') p.push({ label: 'Via Databricks CLI', title: 'Installed by `databricks aitools install`, not copied by OpenHub' });
  if (f.has('bestOnClaude')) p.push({ label: 'Best on Claude Code' });
  if (f.has('heavy')) p.push({ label: 'Heavy', title: 'Large: costs many tokens when used' });
  if (f.has('manual')) p.push({ label: 'Runs when asked', title: 'Runs only when you ask for it by name' });
  return p;
}

/** The licence without its explanation: "Apache-2.0 (reference files …)" → "Apache-2.0". */
export function shortLicence(l: string): string {
  return l.replace(/\s*\(.*\)\s*$/, '').trim();
}

/** The folder a scope installs into, as the user would type it. */
export function scopeFolder(scope: SetupScope): string {
  return scope === 'user' ? '~/.agents/skills' : '.agents/skills';
}

/** A link to the pinned SKILL.md (or the folder) on GitHub. */
export function sourceUrl(e: CatalogEntry, file = 'SKILL.md'): string | undefined {
  const s = e.source;
  if (!s.repo) return undefined;
  // No path: an MCP server or a tool. An empty path: a skill at the repository root.
  if (s.path === undefined || (!s.path && !s.commit)) return `https://github.com/${s.repo}`;
  return `https://github.com/${s.repo}/blob/${s.commit ?? 'HEAD'}/${s.path ? `${s.path}/` : ''}${file}`;
}

/* ---------------------------------------------------------------- the view */

export interface EngineReach {
  engine: EngineId;
  /** The CLI or API is there (opencode, Claude Code and Codex: found on PATH; Copilot: models in VS Code; Direct: a provider set). */
  found: boolean;
  /** For opencode: 1 or 2 (they write different configuration). */
  version?: string;
}

/** One thing OpenHub installed, from its manifest. */
export interface InstalledItem {
  id: string;
  /** tool: a program the user installs themselves (a proxy, a CLI with hooks); OpenHub links to its setup steps and installs nothing. */
  kind: 'skill' | 'mcp' | 'tool';
  name: string;
  publisher: string;
  scope: SetupScope;
  /** The checksum that was installed; differs from the catalog's when an update was reviewed and shipped. */
  checksum?: string;
  /** Where the skill's real copy is. */
  folder?: string;
  /** Engines that see it now. */
  engines: EngineId[];
  /** A newer, reviewed pin ships in this OpenHub. */
  update?: boolean;
  /** Its folder was changed or removed by something else. */
  problem?: string;
}

/** A skill on this computer that OpenHub did not install. Never changed by OpenHub. */
export interface FoundSkill {
  name: string;
  /** `~/.agents/skills`, `~/.claude/skills`, `.agents/skills` … */
  where: string;
  folder: string;
  engines: EngineId[];
  /** In the agents' folder but not visible to Claude Code: OpenHub may link it there. */
  canLinkClaude?: boolean;
}

export type RowState = 'waiting' | 'running' | 'done' | 'failed' | 'skipped';

export interface ProgressRow {
  id: string;
  name: string;
  state: RowState;
  /** What it is doing now or what happened: "checking files…", "checked · installed". */
  note: string;
}

/** What the secret scan and the command guard found in a skill's files, before install. */
export interface Finding {
  id: string;
  file: string;
  line: number;
  what: string;
}

export interface EngineResult {
  engine: EngineId;
  /** "7 skills, Context7" or what went wrong. */
  text: string;
  ok: boolean;
}

export interface NeedsYou {
  id: string;
  title: string;
  text: string;
  /** Run a command in a terminal ("Run in terminal"), or open a link. */
  command?: string;
  link?: string;
}

export interface SetupRun {
  scope: SetupScope;
  rows: ProgressRow[];
  done: boolean;
  /** Findings that stopped an install until the user says go on (per entry id). */
  findings?: Finding[];
  result?: {
    skills: number;
    servers: number;
    failed: number;
    folder: string;
    engines: EngineResult[];
    needs: NeedsYou[];
  };
}

export interface AgentSetupView {
  /** The welcome screen's line. */
  offer: boolean;
  /** The catalog, sent once the sheet opens. */
  catalog?: CatalogEntry[];
  /** YYYY-MM-DD: when the catalog's `installs` were read. */
  installsDate?: string;
  /** The scope the sheet starts with (the default is all projects). */
  scope: SetupScope;
  /** A folder is open, so "This project" can be chosen. */
  hasProject: boolean;
  engines: EngineReach[];
  installed: InstalledItem[];
  found: FoundSkill[];
  /** Programs a catalog entry needs, found on PATH or not: node, git, python, uv, gh, databricks … */
  tools: Record<string, boolean>;
  run?: SetupRun;
  /** Which tab the sheet opens on, with a nonce so the same one can open again. */
  open?: { view: SetupOpenView; nonce: number };
}

/** setup: Start here; manage: Installed; servers: Browse all, MCP servers only. */
export type SetupOpenView = 'setup' | 'manage' | 'servers';

export const NO_AGENT_SETUP: AgentSetupView = { offer: false, scope: 'user', hasProject: false, engines: [], installed: [], found: [], tools: {} };

/** Webview → host. */
export type AgentSetupAction =
  | { kind: 'open'; view: SetupOpenView }
  | { kind: 'offer'; answer: 'later' | 'never' }
  | { kind: 'install'; ids: string[]; scope: SetupScope; inputs?: Record<string, Record<string, string>>; acceptFindings?: string[] }
  | { kind: 'remove'; id: string; scope: SetupScope }
  | { kind: 'update'; id: string; scope: SetupScope }
  | { kind: 'linkClaude'; folder: string }
  | { kind: 'openFolder'; folder?: string; scope?: SetupScope }
  | { kind: 'readSkill'; id: string }
  /** Open a tool's page with its setup steps (the host looks the link up in its own catalog). */
  | { kind: 'setupSteps'; id: string }
  | { kind: 'request'; name: string; link: string; purpose: string; engines: string }
  | { kind: 'runCommand'; id: string }
  | { kind: 'refresh' }
  | { kind: 'dismissRun' };

/* ---------------------------------------------------- catalog requests */

export const CATALOG_REQUEST_TEMPLATE = 'catalog-request.yml';

export interface CatalogRequest {
  name: string;
  link: string;
  purpose: string;
  engines: string;
}

/**
 * "Missing something?": a pre-filled issue on OpenHub's repository, opened in the user's browser.
 * The field ids are those of `.github/ISSUE_TEMPLATE/catalog-request.yml`. Nothing is sent until
 * the user submits it on GitHub.
 */
export function catalogRequestUrl(slug: string, req: CatalogRequest): string {
  const name = req.name.replace(/\s+/g, ' ').trim().slice(0, 80);
  return prefilledIssueUrl(slug, CATALOG_REQUEST_TEMPLATE, name ? `Catalog request: ${name}` : 'Catalog request: ', { name, link: req.link.trim(), purpose: req.purpose.trim(), engines: req.engines.trim() }, 'purpose', MAX_ISSUE_URL);
}
