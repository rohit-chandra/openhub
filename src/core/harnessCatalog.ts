import raw from './harnessCatalog.json';
import type { Catalog, CatalogEntry } from '../shared/agentSetup';
import { CATEGORY_LABELS, COLLECTIONS, SKILL_LISTING_TOKENS } from '../shared/agentSetup';

/**
 * OpenHub's curated catalog of skills, MCP servers and tools, shipped inside the extension (bundled by
 * esbuild, so it needs no request). Every copied skill is pinned to a repository, a folder, a
 * commit and a checksum of the files OpenHub installs; `scripts/catalog-pin.mjs` writes the pins
 * and `.github/workflows/catalog.yml` proposes new ones weekly as a pull request for review.
 */
export const CATALOG: Catalog = raw as unknown as Catalog;

export function catalogEntry(id: string): CatalogEntry | undefined {
  return CATALOG.entries.find((e) => e.id === id);
}

/** How many entries of one category may carry `recommended`. */
export const RECOMMENDED_PER_CATEGORY = 2;
/**
 * Security has three: the essentials name a secret scan (gitguardian-scan-secrets), a review of
 * finished code (sentry-security-review) and hardening while writing (addy-security-and-hardening),
 * three different jobs, and none is dropped to fit the limit. Code review has three as well: a review
 * (mp-code-review), a review by another model (noodle-adversarial-review) and writing the pull request (pr-showcase).
 */
export const RECOMMENDED_LIMITS: Record<string, number> = { security: 3, 'code-review': 3 };

const LICENCE_OK = /^(MIT|Apache-2\.0|BSD-3-Clause|CC-BY-4\.0|CC-BY-SA-4\.0|GPL-3\.0-or-later|FSL-1\.1-Apache-2\.0|Databricks License|n\/a \(hosted)/;

/** What is wrong with the catalog, one line per problem (the unit tests require none). */
export function catalogProblems(catalog: Catalog): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  const servers = new Set<string>();
  const names = new Map<string, CatalogEntry>();
  const recommended = new Map<string, string[]>();
  const groupPick = new Map<string, string>();
  const collections = new Set(COLLECTIONS.map((c) => c.id));
  if (catalog.installsDate !== undefined && !/^\d{4}-\d{2}-\d{2}$/.test(catalog.installsDate)) out.push('installsDate must be YYYY-MM-DD');
  for (const e of catalog.entries) {
    const at = (msg: string) => out.push(`${e.id}: ${msg}`);
    if (!/^[a-z0-9][a-z0-9-]*$/.test(e.id)) at('id must be lowercase letters, digits and dashes');
    if (ids.has(e.id)) at('duplicate id');
    ids.add(e.id);
    if (!e.name || !e.publisher || !e.category) at('name, publisher and category are required');
    if (!(e.category in CATEGORY_LABELS)) at(`category "${e.category}" is not one of the listed categories`);
    if (e.collection !== undefined && !collections.has(e.collection)) at(`collection "${e.collection}" is not in COLLECTIONS`);
    if (e.similar !== undefined && !/^[a-z0-9][a-z0-9-]*$/.test(e.similar)) at('similar must be lowercase letters, digits and dashes');
    if (e.installs !== undefined) {
      if (!Number.isInteger(e.installs) || e.installs <= 0) at('installs must be a positive whole number');
      if (!catalog.installsDate) at('installs needs the catalog\u2019s installsDate');
    }
    if (e.evidenceTone !== undefined && !['good', 'mixed', 'none', 'bad'].includes(e.evidenceTone)) at('evidenceTone');
    if (e.evidenceTone !== undefined && !e.evidence) at('evidenceTone needs evidence');
    if (e.evidence !== undefined && e.evidence.length > 90) at(`evidence must be at most 90 characters (${e.evidence.length})`);
    if (e.kind !== 'tool' && e.setupUrl !== undefined) at('setupUrl is for tools');
    if (e.recommended) {
      recommended.set(e.category, [...(recommended.get(e.category) ?? []), e.id]);
      if (e.similar) {
        const other = groupPick.get(e.similar);
        if (other) at(`recommended, and so is ${other} of the same similar group ${e.similar}`);
        groupPick.set(e.similar, e.id);
      }
    }
    if (!e.description || e.description.length > 90) at(`description must be 1 to 90 characters (${e.description?.length ?? 0})`);
    if (!e.licence || !LICENCE_OK.test(e.licence)) at(`licence "${e.licence}" is not one the catalog accepts`);
    if (!['official', 'maintainer', 'community'].includes(e.publisherType)) at('publisherType');
    for (const r of e.requires ?? []) if (!catalog.entries.some((x) => x.id === r)) at(`requires unknown entry ${r}`);
    if (e.kind === 'skill') {
      const s = e.source;
      // An empty path is a skill at the repository root.
      if (!s?.repo || !/^[\w.-]+\/[\w.-]+$/.test(s.repo) || typeof s.path !== 'string') at('a skill needs source.repo and source.path');
      if (e.install === 'databricks-cli') {
        if (!s.skill) at('a Databricks skill names the skill for `databricks aitools install`');
        if (s.checksum || s.commit) at('Databricks skills are never mirrored, so they carry no pin');
      } else {
        if (!s.commit || !/^[0-9a-f]{40}$/.test(s.commit)) at('source.commit must be a full commit SHA');
        if (!s.checksum || !/^sha256:[0-9a-f]{64}$/.test(s.checksum)) at('source.checksum must be sha256:<64 hex>');
        if (!s.date || !/^\d{4}-\d{2}-\d{2}$/.test(s.date)) at('source.date must be YYYY-MM-DD');
        if (!s.files || !s.bytes) at('source.files and source.bytes are required');
      }
      if (typeof e.tokens !== 'number' || e.tokens < 0) at('tokens (SKILL.md size ÷ 4) is required');
      // Two skills of one name land in the same folder, so only one can be installed. That is
      // accepted only for alternatives of different collections that share a `similar` group
      // (the sheet offers a swap, and the installer replaces the other one's record).
      const prev = names.get(e.name);
      if (prev && !(e.similar && e.similar === prev.similar && e.collection !== prev.collection)) at(`skill name ${e.name} is used by ${prev.id} too: both would land in the same folder`);
      names.set(e.name, e);
    } else if (e.kind === 'mcp') {
      const m = e.mcp;
      if (!m) {
        at('an MCP entry needs mcp');
        continue;
      }
      if (!/^[a-z0-9][a-z0-9-]*$/.test(m.server)) at('mcp.server must be lowercase letters, digits and dashes');
      if (servers.has(m.server)) at(`duplicate server name ${m.server}`);
      servers.add(m.server);
      if (m.transport === 'http' && !/^https:\/\//.test(m.url ?? '')) at('an http server needs an https url');
      if (m.transport === 'stdio' && !m.command) at('a stdio server needs a command');
      const placeholders = [...(m.url ?? '').matchAll(/\{(\w+)\}/g)].map((x) => x[1]);
      for (const p of placeholders) if (!m.inputs?.some((i) => i.id === p)) at(`url placeholder {${p}} has no input`);
    } else if (e.kind === 'tool') {
      // A program the user installs themselves: a link to its setup steps, never a pin.
      const s = e.source;
      if (!s?.repo || !/^[\w.-]+\/[\w.-]+$/.test(s.repo)) at('a tool needs source.repo');
      if (!e.setupUrl || !/^https:\/\//.test(e.setupUrl)) at('a tool needs an https setupUrl');
      if (s?.path !== undefined || s?.commit || s?.checksum || s?.files || s?.bytes) at('a tool is never installed, so it carries no path and no pin');
      if (e.install || e.mcp || e.requires?.length || e.tokens !== undefined) at('a tool has no install, mcp, requires or tokens');
    } else at('kind must be skill, mcp or tool');
  }
  for (const [category, ids] of recommended) {
    const limit = RECOMMENDED_LIMITS[category] ?? RECOMMENDED_PER_CATEGORY;
    if (ids.length > limit) out.push(`${category}: ${ids.length} recommended entries (${ids.join(', ')}), at most ${limit}`);
  }
  return out;
}

/** About what this entry costs in every session (before an agent uses it). */
export function everySession(e: CatalogEntry): number | undefined {
  if (e.kind === 'tool') return undefined;
  return e.kind === 'skill' ? SKILL_LISTING_TOKENS : e.mcp?.tokens;
}
