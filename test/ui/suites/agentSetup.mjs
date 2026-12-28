// Agent setup: skills and MCP servers from OpenHub's pinned catalog. The host's side is driven
// through `agentSetup` in the view state; what the webview asks for is read from the posted
// messages. Screenshots are prefixed `as-`.
import { readFileSync } from 'node:fs';
import * as path from 'node:path';

const root = path.resolve(import.meta.dirname, '../../..');
const catalog = JSON.parse(readFileSync(path.join(root, 'src/core/harnessCatalog.json'), 'utf8')).entries;
const entry = (id) => catalog.find((e) => e.id === id);
// What the tests expect is worked out here from the catalog the page is given, apart from the sheet's own code.
/** The selection with what each entry requires, the way an install sends it. */
const withRequires = (ids, list = catalog) => {
  const out = [];
  const add = (id) => {
    const e = list.find((x) => x.id === id);
    if (!e || e.kind === 'tool' || out.includes(id)) return;
    (e.requires ?? []).forEach(add);
    out.push(id);
  };
  ids.forEach(add);
  return out;
};
const kTokens = (n) => (n < 1000 ? String(n) : `${(Math.round(n / 100) / 10).toFixed(1).replace(/\.0$/, '')}k`);
/** "12 selected~1.2k tokens in every session": every skill counts 100, a measured server its tools. */
const selected = (ids) => {
  const all = withRequires(ids).map(entry);
  return `${all.length} selected~${kTokens(all.reduce((n, e) => n + (e.kind === 'mcp' ? (e.mcp.tokens ?? 0) : 100), 0))} tokens in every session`;
};
const recommendedFirst = (list) => [...list.filter((e) => e.recommended), ...list.filter((e) => !e.recommended)];
/** A category as Browse all shows it: each similar group under its recommended (or first) entry. */
const folded = (category, list = catalog) => {
  const entries = recommendedFirst(list.filter((e) => e.category === category));
  const rows = [];
  for (const e of entries) {
    const group = e.similar ? entries.filter((x) => x.similar === e.similar) : [e];
    if (group[0] !== e) continue;
    const head = group.find((x) => x.recommended) ?? group[0];
    rows.push({ head: head.id, similar: group.filter((x) => x !== head).map((x) => x.id), group: e.similar });
  }
  return rows;
};
const byInstalls = (list) => [...list].sort((a, b) => (b.installs ?? 0) - (a.installs ?? 0) || a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }) || a.id.localeCompare(b.id));
const CATEGORY = { 'token-optimization': 'Token optimization', security: 'Security', 'code-review': 'Code review and PRs', planning: 'Planning and tracking', testing: 'Testing and debugging', diagrams: 'Architecture and diagrams', frontend: 'Frontend and design', data: 'Data and SQL', cloud: 'Cloud and DevOps', 'agent-building': 'Agent building', documents: 'Documents and writing' };
const ESSENTIALS = ['ponytail', 'karpathy-guidelines', 'mp-grill-me', 'gitguardian-scan-secrets', 'sentry-security-review', 'addy-security-and-hardening', 'mp-code-review', 'mp-diagnosing-bugs', 'archify', 'asd-ste100'];

export default async function ({ test, open, sleep, slashMenu, assert, fixtures }) {
  const engines = [
    { engine: 'opencode', found: true, version: '1' },
    { engine: 'claude-code', found: true },
    { engine: 'codex', found: true },
    { engine: 'vscode-lm', found: true },
    { engine: 'direct', found: false },
  ];
  const base = (patch = {}) => ({ ...fixtures.base, newFeatures: ['agentSetup'], agentSetup: { ...fixtures.base.agentSetup, catalog, engines, tools: { node: true, git: true, python3: true, uv: false }, ...patch } });
  const actions = async (t) => (await t.posted('agentSetup')).map((m) => m.action);
  const openSheet = async (t, state, view = 'setup') => {
    await t.host({ type: 'state', state: { ...state, agentSetup: { ...state.agentSetup, open: { view, nonce: Date.now() } }, panel: { name: 'agentSetup', nonce: Date.now() } } });
    await t.page.waitForSelector('.sheet');
    // Let the sheet's slide-in finish, so screenshots show it, not the welcome screen through it.
    await sleep(400);
  };

  await test('agent setup: the welcome line offers it with NEW, Set up opens the sheet and clears the tag', async () => {
    const t = await open();
    await t.host({ type: 'state', state: base({ offer: true }) });
    await t.page.waitForSelector('.as-offer');
    assert.equal(await t.text('.as-offer .small-line-text'), 'Skills and MCP servers NEW');
    await t.shot('as-a-welcome-offer');
    await t.page.$$eval('.as-offer button', (els) => els.find((b) => b.textContent === 'Set up').click());
    assert.deepEqual(await actions(t), [{ kind: 'open', view: 'setup' }]);
    assert.deepEqual((await t.posted('seenFeature')).map((m) => m.id), ['agentSetup']);
    await t.clearPosted();
    await t.page.click('.as-offer .small-close');
    assert.deepEqual(await actions(t), [{ kind: 'offer', answer: 'never' }]);
    // Once seen, the tag is gone.
    await t.host({ type: 'patch', patch: { newFeatures: [] } });
    assert.equal((await t.text('.as-offer .small-line-text')).trim(), 'Skills and MCP servers');
    await t.host({ type: 'patch', patch: { agentSetup: { ...base().agentSetup, offer: false } } });
    assert.equal(await t.page.$('.as-offer'), null);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: the / menu has "Skills and MCP" under Customize with NEW until it is clicked', async () => {
    const t = await open();
    await t.host({ type: 'state', state: base() });
    await slashMenu(t);
    const row = '.cmd-menu [data-row="agentSetup"]';
    assert.equal(await t.page.$eval(row, (el) => el.querySelector('.cmd-label').textContent), 'Skills and MCPNEW');
    assert.equal(await t.page.$eval(row, (el) => el.querySelector('.cmd-hint').textContent), 'Set up your agents');
    await t.page.$eval(row, (el) => el.scrollIntoView({ block: 'center' }));
    await t.shot('as-j-menu-row');
    await t.page.click(row);
    assert.deepEqual((await t.posted('seenFeature')).map((m) => m.id), ['agentSetup']);
    assert.deepEqual(await actions(t), [{ kind: 'open', view: 'setup' }]);
    await t.host({ type: 'patch', patch: { newFeatures: [] } });
    await slashMenu(t);
    assert.equal(await t.page.$eval(row, (el) => el.querySelector('.cmd-label').textContent), 'Skills and MCP');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });


  /* ---------------------------------------------------------------- helpers */
  const tab = async (t, name) => {
    await t.page.click(`#as-tab-${name}`);
    await sleep(30);
  };
  const clickText = (t, sel, text) => t.page.$$eval(sel, (els, x) => els.find((b) => b.textContent.trim() === x).click(), text);
  const ticked = (t, within = '.as-sheet') => t.page.$$eval(`${within} .as-item[data-entry]`, (els) => els.filter((e) => e.querySelector('.as-box.on')).map((e) => e.dataset.entry));
  const shown = (t, within = '.as-main') => t.page.$$eval(`${within} .as-item[data-entry]`, (els) => els.map((e) => e.dataset.entry));
  const box = (id) => `.as-main .as-item[data-entry="${id}"] > .as-box`;
  const footer = (t) => t.text('.as-footer .as-foot-top');
  const search = async (t, text) => {
    await t.page.$eval('.as-searchbox input', (el) => ((el.value = ''), el.dispatchEvent(new Event('input', { bubbles: true }))));
    if (text) await t.page.type('.as-searchbox input', text);
    await sleep(30);
  };
  /** Pick an option of one of the sheet's dropdowns (collection, category, sort, scope). */
  const choose = async (t, name, label) => {
    if (!(await t.page.$(`[data-dd="${name}"] .as-dd-pop`))) await t.page.click(`[data-dd="${name}"] .as-dd-btn`);
    await t.page.waitForSelector(`[data-dd="${name}"] .as-dd-pop`);
    await t.page.$$eval(`[data-dd="${name}"] [role="option"]`, (els, l) => els.find((b) => b.querySelector('.as-dd-name').firstChild.textContent === l).click(), label);
    await sleep(30);
  };
  /** Nothing in the sheet is wider than its box, and no text runs out of the view. */
  const fits = async (t, what) => {
    const over = await t.page.evaluate(() => {
      const out = [];
      for (const el of document.querySelectorAll('.sheet, .sheet-body, .as-sheet, .as-top, .as-filters, .as-main, .as-footer, .as-rail, .as-pack, .as-item, .as-line, .as-actions')) if (el.scrollWidth - el.clientWidth > 1) out.push(`${el.className}: ${el.scrollWidth - el.clientWidth}px`);
      const w = document.documentElement.clientWidth;
      for (const el of document.querySelectorAll('.sheet button, .sheet .as-sub, .sheet .as-pub, .sheet .as-right, .sheet .as-dd-pop')) {
        const r = el.getBoundingClientRect();
        if (r.width && (r.right > w + 0.5 || r.left < -0.5)) out.push(`${el.className || el.tagName} "${el.textContent.slice(0, 30)}" leaves the view (${Math.round(r.left)}..${Math.round(r.right)} of ${w})`);
      }
      return out;
    });
    assert.deepEqual(over, [], `${what}: nothing overflows sideways`);
  };
  const tabs = (t) => t.page.$$eval('.as-tabs [role="tab"]', (els) => els.map((e) => [e.textContent, e.getAttribute('aria-selected')]));

  /* ------------------------------------------------------------- start here */

  for (const [theme, width, height] of [
    ['dark', 680, 1380],
    ['light', 680, 1380],
    ['dark', 400, 1500],
    ['light', 400, 1500],
    ['dark', 300, 1700],
    ['light', 300, 1700],
  ]) {
    await test(`agent setup: tabs and Start here with the essentials ticked at ${width} px, ${theme}`, async () => {
      const t = await open(theme, width, height);
      await openSheet(t, base({ hasProject: true }));
      await t.page.waitForSelector('.as-item[data-entry]');
      assert.equal(await t.text('.sheet-head h2'), 'Set up your agents');
      assert.deepEqual(await tabs(t), [['Start here', 'true'], [`Browse all${catalog.length}`, 'false'], ['Installed0', 'false']]);
      assert.equal(await t.page.$eval('.as-searchbox input', (el) => el.getAttribute('aria-label')), `Search ${catalog.length} skills and MCP servers`);
      // The essentials are ticked for everyone, in the contract's order; caveman and token-efficiency are not any more.
      assert.deepEqual(await ticked(t, '[data-pack="essentials"]'), ESSENTIALS);
      assert.deepEqual(await ticked(t), ESSENTIALS);
      assert.match(await t.text('[data-pack="essentials"] .as-pack-open'), new RegExp(`^EssentialsRecommended for everyoneOne top pick per everyday job: 10 skills across ${new Set(ESSENTIALS.map((id) => entry(id).category)).size} categories, ~1\\.2k tokens in every session$`));
      assert.equal(await t.page.$eval('[data-pack="essentials"] > .as-pack-head > .as-box', (b) => b.getAttribute('aria-checked')), 'true');
      // Each one with its category at the right.
      assert.equal(await t.text('.as-item[data-entry="ponytail"] .as-cat'), 'Token optimization');
      assert.equal(await t.text('.as-item[data-entry="asd-ste100"] .as-cat'), 'Documents and writing');
      // The first row is OpenHub's own check, not a skill: no tick box, On.
      const first = await t.page.$eval('[data-pack="essentials"] .as-pack-items > :first-child', (el) => ({ id: el.dataset.builtin, role: el.getAttribute('role'), on: el.getAttribute('aria-checked'), text: el.textContent, box: !!el.querySelector('.as-box') }));
      assert.deepEqual(first, { id: 'secretCheck', role: 'switch', on: 'true', text: "Secret check before pushbuilt into OpenHub, not a skillOnStops an agent's git push when the outgoing commits hold a key or password", box: false });
      // The packs, none ticked; a pack whose skills the catalog does not have would not be listed.
      assert.deepEqual(await t.page.$$eval('.as-packs > .as-pack', (els) => els.map((e) => `${e.querySelector('.as-pack-title').textContent}|${e.querySelector('.as-box')?.getAttribute('aria-checked') ?? '-'}`)), ['More token optimization|false', 'Security review|false', 'Architecture diagrams|false', 'Rohit Chandra\u2019s Skills|false', 'Anthropic Skills|false', 'OpenAI Skills|false', 'Matt Pocock Skills|false', 'pstack and Noodle|false', 'Superpowers|false', 'Databricks|false', 'By role|-']);
      assert.equal(await t.text('[data-pack="token-optimization"] .as-pack-names'), 'caveman, token-efficiency');
      assert.equal(await t.text('[data-pack="token-optimization"] .as-pack-meta'), '2 skills · ~200 tokens');
      assert.equal(await t.text('[data-pack="databricks"] .as-pack-meta'), '5 skills and 1 MCP server · ~500 tokens');
      // A pack says how many skills it has itself and what those add: 100 tokens each.
      const pstack = (await t.text('[data-pack="pstack-noodle"] .as-pack-names')).split(', ');
      assert.ok(pstack.length >= 2 && pstack.includes('unslop') && pstack.at(-1) === 'adversarial-review', `pstack and Noodle: ${pstack}`);
      assert.equal(await t.text('[data-pack="pstack-noodle"] .as-pack-meta'), `Lauren Tan (poteto) · ${pstack.length} skills · ~${pstack.length * 100} tokens`);
      // What the essentials need besides is named, so the count in the footer is no surprise.
      assert.equal(await t.text('[data-pack="essentials"] .as-helpers'), 'Plus 2 helpers these need: grilling (for grill-me), setup-matt-pocock-skills (for code-review)');
      // Two columns of packs, one when the panel is narrow.
      const cols = await t.page.$$eval('.as-packs > .as-pack', (els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().left))).size);
      assert.equal(cols, width >= 460 ? 2 : 1);
      // The footer: what is selected (with what those skills need), its cost in every session, the meter.
      assert.equal(withRequires(ESSENTIALS).length, 12);
      assert.equal(await footer(t), '12 selected~1.2k tokens in every sessionOK');
      assert.deepEqual(await t.page.$eval('.as-footer .as-meter', (m) => [m.className, m.querySelectorAll('i.lit').length, m.querySelectorAll('i').length, m.getAttribute('aria-label')]), ['as-meter ok', 2, 4, 'OK: about 1.2k tokens in every session']);
      assert.deepEqual(await t.page.$$eval('.as-footer .as-actions > button, .as-footer .as-dd-btn', (els) => els.map((b) => b.textContent)), ['Install selected', 'Skip', 'Read every SKILL.md first', 'Install forAll my projects']);
      assert.equal(await t.text('.as-links'), 'Skills are advice, not a barrier: what OpenHub blocks itself');
      await fits(t, `start here at ${width}`);
      await t.shot(`as-b-setup-${width}-${theme}`);
      if (width === 400 && theme === 'dark') {
        // Install sends the selection with what it needs, and the scope.
        await clickText(t, '.as-footer button', 'Install selected');
        const [install] = (await actions(t)).filter((a) => a.kind === 'install');
        assert.deepEqual(install.ids, ['ponytail', 'karpathy-guidelines', 'mp-grilling', 'mp-grill-me', 'gitguardian-scan-secrets', 'sentry-security-review', 'addy-security-and-hardening', 'mp-setup', 'mp-code-review', 'mp-diagnosing-bugs', 'archify', 'asd-ste100']);
        assert.deepEqual(install.ids, withRequires(ESSENTIALS));
        assert.equal(install.scope, 'user');
      }
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('agent setup: essentials can be unticked one by one or all at once, and the secret check row changes the setting', async () => {
    const t = await open('dark', 680, 1100);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    await t.page.click(box('asd-ste100'));
    assert.deepEqual(await ticked(t), ESSENTIALS.slice(0, -1));
    assert.equal(await t.page.$eval('[data-pack="essentials"] > .as-pack-head > .as-box', (b) => b.getAttribute('aria-checked')), 'mixed');
    assert.match(await footer(t), /^11 selected~1\.1k tokens/);
    // The card's own box: mixed → all, all → none.
    await t.page.click('[data-pack="essentials"] > .as-pack-head > .as-box');
    assert.deepEqual(await ticked(t), ESSENTIALS);
    await t.page.click('[data-pack="essentials"] > .as-pack-head > .as-box');
    assert.deepEqual(await ticked(t), []);
    assert.equal(await footer(t), '0 selected~0 tokens in every sessionLight');
    assert.equal(await t.page.$eval('.as-footer .as-meter', (m) => m.querySelectorAll('i.lit').length), 0);
    assert.ok(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled));
    // The card folds; its ticks stay.
    await t.page.click('[data-pack="essentials"] > .as-pack-head > .as-box');
    await t.page.click('[data-pack="essentials"] .as-pack-open');
    assert.equal(await t.page.$('[data-pack="essentials"] .as-pack-items'), null);
    assert.equal(await t.page.$eval('[data-pack="essentials"] .as-pack-open', (b) => b.getAttribute('aria-expanded')), 'false');
    assert.match(await footer(t), /^12 selected/);
    await t.page.click('[data-pack="essentials"] .as-pack-open');
    // The secret check: a click asks the host to turn the setting off; the row follows what the host says.
    await t.clearPosted();
    await t.page.click('[data-builtin="secretCheck"]');
    assert.deepEqual(await t.posted('git'), [{ type: 'git', action: { kind: 'secretCheckBeforePush', on: false } }]);
    await t.host({ type: 'patch', patch: { git: { ...fixtures.base.git, secretCheckBeforePush: false } } });
    assert.equal(await t.page.$eval('[data-builtin="secretCheck"]', (b) => b.getAttribute('aria-checked')), 'false');
    assert.equal(await t.text('[data-builtin="secretCheck"] .as-onoff'), 'Off');
    await t.shot('as-l-secret-check-off');
    await t.clearPosted();
    await t.page.click('[data-builtin="secretCheck"]');
    assert.deepEqual(await t.posted('git'), [{ type: 'git', action: { kind: 'secretCheckBeforePush', on: true } }]);
    // The safety information is one link away, not a card at the top.
    assert.equal(await t.page.$('.as-main .as-card'), null);
    await clickText(t, '.as-links .link-btn', 'Skills are advice, not a barrier: what OpenHub blocks itself');
    await t.page.waitForSelector('.sheet-back');
    assert.match(await t.text('.sheet-body'), /Safety in OpenHub.*Protected files, secret check, command guard and a cleaned environment keep secrets away from agents.*Secret check before pushOff/s);
    await sleep(300);
    await t.shot('as-m-safety');
    await t.page.click('.sheet-back');
    await t.page.waitForSelector('.as-tabs');
    assert.match(await footer(t), /^12 selected/);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: a pack ticks and unticks all its skills, opens to show them, and skips what the catalog does not have', async () => {
    const t = await open('dark', 680, 1300);
    // Without the skills that are still to come: the essentials and packs show what there is, and nothing breaks.
    // A catalog without some of the skills the essentials and packs name: they show what there is, and nothing breaks.
    const less = catalog.filter((e) => !['pstack', 'noodle', 'karpathy', 'superpowers'].includes(e.collection) && !['gitguardian-install-hooks', 'asd-ste100'].includes(e.id));
    await openSheet(t, base({ catalog: less }));
    await t.page.waitForSelector('.as-item[data-entry]');
    assert.deepEqual(await ticked(t), ESSENTIALS.filter((id) => id !== 'karpathy-guidelines' && id !== 'asd-ste100'));
    assert.match(await t.text('[data-pack="essentials"] .as-pack-open'), /One top pick per everyday job: 8 skills across /);
    assert.deepEqual(await t.page.$$eval('.as-packs > .as-pack', (els) => els.map((e) => e.dataset.pack)), ['token-optimization', 'security-review', 'diagrams', 'rohit-chandra', 'anthropic', 'openai', 'matt-pocock', 'databricks', 'roles']);
    assert.equal(await t.text('[data-pack="security-review"] .as-pack-names'), 'differential-review, gha-security-review');
    await t.host({ type: 'patch', patch: { agentSetup: base().agentSetup } });
    await t.page.waitForSelector('[data-pack="pstack-noodle"]');
    const before = await footer(t);
    assert.match(before, /^12 selected/);
    // Tick the pack: its box goes on, the count grows by its four skills.
    const packBox = '[data-pack="anthropic"] > .as-pack-head > .as-box';
    await t.page.click(packBox);
    assert.equal(await t.page.$eval(packBox, (b) => b.getAttribute('aria-checked')), 'true');
    const anthropic = ['anthropic-frontend-design', 'anthropic-skill-creator', 'anthropic-mcp-builder', 'anthropic-pdf', 'anthropic-webapp-testing'];
    assert.equal(await footer(t), `${selected([...ESSENTIALS, ...anthropic])}OK`);
    assert.match(await footer(t), /^17 selected~1\.7k /);
    // Open it: the five, each ticked, each with its category at the right.
    await t.page.click('[data-pack="anthropic"] .as-pack-open');
    assert.deepEqual(await ticked(t, '[data-pack="anthropic"]'), anthropic);
    assert.equal(await t.text('[data-pack="anthropic"] .as-item[data-entry="anthropic-pdf"] .as-cat'), 'Documents and writing');
    await t.shot('as-n-pack-open');
    // Untick one inside: the pack's box is mixed; a click on it ticks all again, the next unticks all.
    await t.page.click('[data-pack="anthropic"] .as-item[data-entry="anthropic-pdf"] > .as-box');
    assert.equal(await t.page.$eval(packBox, (b) => b.getAttribute('aria-checked')), 'mixed');
    await t.page.click(packBox);
    assert.equal(await t.page.$eval(packBox, (b) => b.getAttribute('aria-checked')), 'true');
    await t.page.click(packBox);
    assert.deepEqual(await ticked(t, '[data-pack="anthropic"]'), []);
    assert.equal(await footer(t), before);
    // By role: the list of roles, each ticking its picks (the essentials among them stay as they are).
    await t.page.click('[data-pack="roles"] .as-pack-open');
    assert.deepEqual(await t.page.$$eval('[data-pack="roles"] [data-role] .as-item-name', (els) => els.map((e) => e.textContent)), ['Software developer', 'AI engineer', 'ML engineer', 'Data engineer', 'Data analyst', 'Lead or reviewer', 'Manager', 'Security-minded']);
    await t.page.click('[data-role="lead"] > .as-box');
    assert.equal(await t.page.$eval('[data-role="lead"] > .as-box', (b) => b.getAttribute('aria-checked')), 'true');
    // Two of the four picks for a lead are essentials already; the other two are added.
    assert.match(await footer(t), new RegExp(`^${selected([...ESSENTIALS, 'mp-to-tickets', 'mermaid-diagrams'])}`));
    assert.match(await footer(t), /^14 selected/);
    await t.shot('as-o-by-role');
    await t.page.click('[data-role="lead"] > .as-box');
    assert.equal(await footer(t), before);
    assert.deepEqual(await ticked(t, '[data-pack="essentials"]'), ESSENTIALS);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  /* ----------------------------------------------------------------- browse */

  await test('agent setup: Browse all with the category rail, the type and collection filters, and test results in Token optimization', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    await tab(t, 'browse');
    assert.deepEqual((await tabs(t)).map((x) => x[1]), ['false', 'true', 'false']);
    // Every entry once, under its category.
    const all = await shown(t);
    await t.page.$$eval('.as-similar', (els) => els.forEach((b) => b.getAttribute('aria-expanded') === 'false' && b.click()));
    const unfolded = await shown(t);
    assert.equal(unfolded.length, catalog.length);
    assert.equal(new Set(unfolded).size, catalog.length);
    assert.ok(all.length < unfolded.length, 'similar skills start folded');
    const rail = await t.page.$$eval('.as-rail button', (els) => els.map((b) => [b.firstChild.textContent, Number(b.lastChild.textContent)]));
    assert.deepEqual(rail.map((r) => r[0]), ['All', 'Token optimization', 'Security', 'Code review and PRs', 'Planning and tracking', 'Testing and debugging', 'Architecture and diagrams', 'Frontend and design', 'Data and SQL', 'Cloud and DevOps', 'Agent building', 'Documents and writing']);
    assert.equal(rail[0][1], catalog.length);
    assert.equal(rail.slice(1).reduce((n, r) => n + r[1], 0), catalog.length);
    assert.equal(await t.page.$('[data-dd="category"] .as-dd-btn').then((b) => b.isVisible()), false);
    // Token optimization: what independent tests found, coloured by how it went; tools have no tick box.
    await t.page.click('.as-rail [data-category="token-optimization"]');
    const savers = recommendedFirst(catalog.filter((e) => e.category === 'token-optimization'));
    assert.equal(await t.text('.as-main .as-list-head'), `Token optimization ${savers.length}tokens in every session`);
    assert.equal(await t.text('.as-evidence-head'), "Each one shows what independent tests found, not the project's own claim.");
    assert.deepEqual(await t.page.$$eval('.as-main .as-item[data-entry]', (els) => els.map((e) => [e.dataset.entry, e.querySelector('.as-evidence')?.className.replace('as-evidence ', '') ?? ''])), savers.map((e) => [e.id, e.evidenceTone]));
    // The recommended one leads, and the catalog has an entry of every tone to show.
    assert.equal(savers[0].id, 'ponytail');
    assert.deepEqual(['ponytail', 'caveman', 'token-efficiency', 'tool-headroom'].map((id) => entry(id).evidenceTone), ['good', 'mixed', 'none', 'bad']);
    assert.equal(await t.text('.as-item[data-entry="tool-headroom"] .as-evidence'), entry('tool-headroom').evidence);
    const tones = await t.page.$$eval('.as-main .as-evidence', (els) => Object.fromEntries(els.map((e) => [e.className.replace('as-evidence ', ''), getComputedStyle(e).color])));
    assert.equal(new Set(Object.values(tones)).size, 4, 'four tones, four colours');
    assert.equal(await t.text('.as-item[data-entry="ponytail"] .as-line'), 'ponytailDietrichGebertRecommended~100');
    assert.equal(await t.text('.as-item[data-entry="mcp-serena"] .as-pub'), 'Oraios AI · MCP server');
    assert.deepEqual(await t.page.$eval('.as-item[data-entry="tool-headroom"]', (el) => ({ box: !!el.querySelector('.as-box, [role="checkbox"]'), line: el.querySelector('.as-line').textContent, link: el.querySelector('.as-right .link-btn').textContent })), { box: false, line: 'HeadroomHeadroom LabsExternal toolSetup steps', link: 'Setup steps' });
    await t.shot('as-c-browse-token-optimization');
    // Setup steps asks the host for the tool's page; a click on the row's name opens details without a way to add it.
    await t.clearPosted();
    await t.page.click('.as-item[data-entry="tool-snip"] .as-right .link-btn');
    assert.deepEqual(await actions(t), [{ kind: 'setupSteps', id: 'tool-snip' }]);
    await t.page.click('.as-item[data-entry="tool-snip"] .as-name-btn');
    await t.page.waitForSelector('.as-dl');
    // The name alone: who publishes it is in the list below.
    assert.equal(await t.text('.sheet-head h2'), entry('tool-snip').name);
    assert.deepEqual(await t.page.$$eval('.sheet .as-actions .btn', (els) => els.map((b) => b.textContent)), ['Setup steps']);
    assert.match(await t.text('.sheet-body'), /External tool.*You install it yourself from its own page\. OpenHub installs nothing for it/s);
    await sleep(300);
    await t.shot('as-p-tool-details');
    await t.page.click('.sheet-back');
    await t.page.waitForSelector('.as-rail');
    assert.match(await footer(t), /^12 selected/);
    // A row: at most New, Recommended and one warning; the rest is in the details.
    await t.page.click('.as-rail [data-category="security"]');
    assert.equal(await t.text('.as-item[data-entry="gitguardian-install-hooks"] .as-line'), 'install-hooksGitGuardian Agent Skills~100');
    assert.equal(await t.text('.as-item[data-entry="addy-security-and-hardening"] .as-line'), 'security-and-hardeningAddy Osmani\u2019s Agent SkillsRecommended~100');
    // Of several warnings only one is on the row: a skill that posts and has scripts says that it posts.
    const loud = catalog.find((e) => e.flags?.includes('outward') && e.flags.includes('scripts')) ?? catalog.find((e) => e.flags?.includes('scripts') && e.flags.includes('heavy'));
    await t.page.click(`.as-rail [data-category="${loud.category}"]`);
    await t.page.$$eval('.as-similar', (els) => els.forEach((b) => b.getAttribute('aria-expanded') === 'false' && b.click()));
    assert.deepEqual(await t.page.$$eval(`.as-item[data-entry="${loud.id}"] .as-line .as-pill`, (els) => els.map((e) => e.textContent)), [loud.flags.includes('outward') ? 'Posts or pushes' : 'Has scripts']);
    await t.page.click('.as-rail [data-category="security"]');
    assert.equal(await t.page.$('.as-main .as-meta'), null);
    await t.shot('as-d-browse-security');
    // Type: MCP servers only, and the counts follow.
    await t.page.click('.as-rail [data-category="all"]');
    await clickText(t, '.as-type button', 'MCP servers');
    const servers = catalog.filter((e) => e.kind === 'mcp').map((e) => e.id);
    assert.deepEqual((await shown(t)).sort(), [...servers].sort());
    assert.equal(await t.text('.as-rail [data-category="all"] .as-n'), String(servers.length));
    assert.equal(await t.text('.as-rail [data-category="security"] .as-n'), '0');
    await clickText(t, '.as-type button', 'Skills');
    assert.equal((await shown(t)).filter((id) => servers.includes(id) || id.startsWith('tool-')).length, 0);
    await clickText(t, '.as-type button', 'All');
    // Collection: every collection with its repository and count, then the other publishers.
    await t.page.click('[data-dd="collection"] .as-dd-btn');
    await t.page.waitForSelector('[data-dd="collection"] .as-dd-pop');
    const options = await t.page.$$eval('[data-dd="collection"] [role="option"]', (els) => els.map((b) => [b.querySelector('.as-dd-name').textContent, b.querySelector('.as-dd-hint').textContent]));
    assert.deepEqual(options[0], ['All', String(catalog.length)]);
    const inCollection = (id) => catalog.filter((e) => e.collection === id).length;
    assert.deepEqual(options[1], ['Rohit Chandra\u2019s Skills', `rohit-chandra/openhub · ${inCollection('rohit-chandra')}`]);
    assert.deepEqual(options[2], ['Anthropic Skills', `anthropics/skills · ${inCollection('anthropic')}`]);
    assert.ok(options.some((o) => o[0] === 'Cursor SkillsNew' && o[1] === `cursor/plugins · ${inCollection('cursor')}`));
    assert.ok(options.some((o) => o[0] === 'Noodle skills' && o[1] === `poteto/noodle · ${inCollection('noodle')}`));
    assert.ok(options.some((o) => o[0] === 'Matt Pocock Skills'), 'a collection that is not new has no tag');
    assert.match(options.at(-1).join('|'), /^Other publishers\|.* and \d+ more · \d+$/);
    assert.equal(options.slice(1).reduce((n, o) => n + Number(o[1].split(' · ').at(-1)), 0), catalog.length);
    assert.equal(inCollection('rohit-chandra'), catalog.filter((e) => e.publisher === 'Rohit Chandra').length);
    await fits(t, 'the collection list');
    await t.shot('as-q-collections');
    // Esc closes the list, not the sheet, and the button has the focus again.
    await t.page.keyboard.press('ArrowDown');
    assert.equal(await t.page.evaluate(() => document.activeElement.querySelector('.as-dd-name')?.textContent), 'Rohit Chandra\u2019s Skills');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('[data-dd="collection"] .as-dd-pop'), null);
    assert.ok(await t.page.$('.sheet .as-tabs'));
    assert.equal(await t.page.evaluate(() => document.activeElement.className), 'as-dd-btn');
    // Other publishers: what is in no collection, still by category.
    await choose(t, 'collection', 'Other publishers');
    const other = catalog.filter((e) => !e.collection).map((e) => e.id);
    await t.page.$$eval('.as-similar', (els) => els.forEach((b) => b.getAttribute('aria-expanded') === 'false' && b.click()));
    assert.deepEqual((await shown(t)).sort(), [...other].sort());
    assert.ok(await t.page.$('.as-rail'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: one collection lists all its skills by installs, with Most used and a Sort control', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base({ installsDate: '2026-12-19' }));
    await t.page.waitForSelector('.as-item[data-entry]');
    await tab(t, 'browse');
    await choose(t, 'collection', 'Noodle skills');
    assert.equal(await t.text('[data-dd="collection"] .as-dd-btn'), 'CollectionNoodle skills');
    assert.equal(await t.page.$('.as-rail'), null);
    assert.equal(await t.text('.as-collection .as-line'), 'Noodle skillsLauren Tan (poteto) · MIT · poteto/noodleOpen on GitHub');
    assert.match(await t.text('.as-collection .as-sub'), /most installed first\. Noodle itself is an agent orchestrator you install separately; a few skills only work with it\.$/);
    const noodle = byInstalls(catalog.filter((e) => e.collection === 'noodle'));
    assert.equal(await t.text('.as-main .as-list-head'), `${noodle.length} skillsSortMost usedinstalls`);
    // Most installed first, ties and those without a count by name; the count and the category at the right.
    assert.deepEqual(await t.page.$$eval('.as-main .as-item[data-entry]', (els) => els.map((e) => [e.dataset.entry, e.querySelector('.as-installs').textContent, e.querySelector('.as-cat').textContent])), noodle.map((e) => [e.id, e.installs ? e.installs.toLocaleString('en-US') : '', CATEGORY[e.category]]));
    assert.ok(noodle[0].installs > noodle.at(-1).installs, 'the collection has install counts to sort by');
    assert.equal(noodle[0].id, 'noodle-adversarial-review');
    assert.equal(await t.text('.as-item[data-entry="noodle-adversarial-review"] .as-installs'), '1,900');
    assert.deepEqual(await t.page.$$eval('.as-main .as-item .as-rec', (els) => els.map((e) => [e.closest('.as-item').dataset.entry, e.textContent])), [['noodle-adversarial-review', 'Most used']]);
    // The header names the collection, so the rows do not repeat it.
    assert.equal(await t.page.$('.as-main .as-item[data-entry] .as-pub'), null);
    assert.equal(await t.page.$eval('.as-main .as-col', (el) => el.title), 'Installs counted by skills.sh on 2026-12-19');
    await fits(t, 'one collection');
    await t.shot('as-r-collection');
    await t.clearPosted();
    await t.page.click('.as-collection .link-btn');
    assert.deepEqual(await t.posted('openExternal'), [{ type: 'openExternal', url: 'https://github.com/poteto/noodle' }]);
    // By name: no "Most used" then.
    await choose(t, 'sort', 'Name');
    const names = await t.page.$$eval('.as-main .as-item[data-entry] .as-name-btn', (els) => els.map((e) => e.textContent));
    assert.equal(names.length, noodle.length);
    assert.deepEqual(names, [...names].sort((a, b) => a.localeCompare(b, 'en', { sensitivity: 'base' })));
    assert.notDeepEqual(await shown(t), noodle.map((e) => e.id));
    // Its recommended entries carry that tag again instead.
    assert.deepEqual(await t.page.$$eval('.as-main .as-item .as-rec', (els) => els.map((e) => [e.closest('.as-item').dataset.entry, e.textContent])), noodle.filter((e) => e.recommended).sort((a, b) => a.name.localeCompare(b.name)).map((e) => [e.id, 'Recommended']));
    // A collection without install counts has no "Most used" either.
    const plain = catalog.filter((e) => e.collection === 'databricks');
    assert.ok(plain.length > 0 && plain.every((e) => !e.installs));
    await choose(t, 'collection', 'Databricks Agent Skills');
    await choose(t, 'sort', 'Most used');
    assert.deepEqual(await t.page.$$eval('.as-main .as-item .as-rec', (els) => els.map((e) => e.textContent).filter((x) => x === 'Most used')), []);
    assert.deepEqual(await shown(t), byInstalls(plain).map((e) => e.id));
    // Back to all collections: the rail is there again.
    await choose(t, 'collection', 'All collections');
    assert.ok(await t.page.$('.as-rail'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: typing in the search box shows flat results across categories, with the match marked', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    // On Start here already: the results take the place of the tab's content, the footer stays.
    await search(t, 'review');
    const expected = catalog.filter((e) => `${e.name} ${e.publisher} ${e.description}`.toLowerCase().includes('review') || e.category === 'code-review');
    const found = await shown(t);
    assert.equal(found.length, expected.length);
    assert.equal(await t.page.$('[data-pack]'), null);
    assert.match(await t.text('.as-main .as-list-head'), new RegExp(`^${found.length} results in \\d+ categoriescategory$`));
    // A match in the name comes first, recommended ones before the rest; the category is at the right.
    const inName = found.map((id) => catalog.find((e) => e.id === id).name.includes('review'));
    assert.ok(inName[0] && inName.lastIndexOf(true) < inName.indexOf(false), 'matches in the name come before matches in the description');
    assert.ok(catalog.find((e) => e.id === found[0]).recommended);
    assert.equal(await t.text('.as-item[data-entry="mp-code-review"] .as-line'), 'code-reviewMatt Pocock SkillsRecommendedCode review and PRs');
    assert.deepEqual(await t.page.$$eval('.as-item[data-entry="addy-code-review-and-quality"] .as-name-btn mark', (els) => els.map((m) => m.textContent)), ['review']);
    assert.ok((await t.page.$$('.as-main .as-sub mark')).length > 0, 'a match in a description is marked too');
    assert.equal(await t.text('.as-item[data-entry="noodle-adversarial-review"] .as-cat'), 'Code review and PRs');
    assert.equal(await t.text('.as-main .as-request'), 'Not here? Request a skill');
    assert.match(await footer(t), /^12 selected/);
    await tab(t, 'browse');
    assert.equal(await t.page.$eval('.as-searchbox input', (el) => el.value), '', 'a click on a tab leaves the search');
    await search(t, 'review');
    await t.shot('as-s-search');
    // On Browse all the type and collection filters narrow the results.
    await choose(t, 'collection', 'Sentry Skills');
    assert.deepEqual((await shown(t)).sort(), expected.filter((e) => e.collection === 'sentry').map((e) => e.id).sort());
    await choose(t, 'collection', 'All collections');
    await clickText(t, '.as-type button', 'MCP servers');
    assert.deepEqual(await shown(t), expected.filter((e) => e.kind === 'mcp').map((e) => e.id));
    await clickText(t, '.as-type button', 'All');
    // A tick from the results counts like any other.
    await t.page.click(box('noodle-adversarial-review'));
    assert.match(await footer(t), /^13 selected/);
    assert.equal(withRequires([...ESSENTIALS, 'noodle-adversarial-review']).length, 13);
    // Nothing found: say so, and offer the request form.
    await search(t, 'kubernetes-zzz');
    assert.equal(await t.text('.as-main .as-list-head'), '0 results');
    assert.equal(await t.text('.as-main .as-request'), 'Nothing matches "kubernetes-zzz". Not here? Request a skill');
    await clickText(t, '.as-request .link-btn', 'Request a skill');
    await t.page.waitForSelector('.as-field input');
    await t.page.click('.sheet-back');
    await t.page.waitForSelector('.as-searchbox');
    // Esc empties the box first and keeps the sheet; the clear button does the same.
    assert.equal(await t.page.$eval('.as-searchbox input', (el) => el.value), 'kubernetes-zzz');
    await t.page.focus('.as-searchbox input');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$eval('.as-searchbox input', (el) => el.value), '');
    assert.ok(await t.page.$('.sheet .as-rail'));
    await search(t, 'pdf');
    await t.page.click('.as-searchbox .icon-btn');
    assert.equal(await t.page.$eval('.as-searchbox input', (el) => el.value), '');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: similar skills fold under the recommended one, and a second tick asks to swap or keep both', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    await tab(t, 'browse');
    await t.page.click('.as-rail [data-category="testing"]');
    // The recommended one of a group leads; the others are one click away. Each entry is there once.
    const rows = folded('testing');
    assert.deepEqual(await shown(t), rows.map((r) => r.head));
    const groups = rows.filter((r) => r.similar.length);
    assert.deepEqual(await t.page.$$eval('.as-similar', (els) => els.map((b) => [b.dataset.similar, b.textContent, b.getAttribute('aria-expanded')])), groups.map((r) => [r.group, r.similar.length === 1 ? '1 similar skill' : `${r.similar.length} similar skills`, 'false']));
    assert.deepEqual(rows.find((r) => r.group === 'tdd'), { head: 'mp-tdd', similar: ['addy-test-driven-development', 'pstack-tdd'], group: 'tdd' });
    assert.deepEqual(rows.find((r) => r.group === 'debugging'), { head: 'mp-diagnosing-bugs', similar: ['addy-debugging-and-error-recovery', 'noodle-debugging', 'superpowers-systematic-debugging'], group: 'debugging' });
    assert.equal(rows.reduce((n, r) => n + 1 + r.similar.length, 0), catalog.filter((e) => e.category === 'testing').length);
    await t.page.click('.as-similar[data-similar="tdd"]');
    assert.deepEqual((await shown(t)).slice(0, 2), ['mp-tdd', 'addy-test-driven-development']);
    assert.ok(await t.page.$eval('.as-item[data-entry="addy-test-driven-development"]', (el) => el.classList.contains('nested')));
    // One of a group: no note.
    await t.page.click(box('mp-tdd'));
    assert.equal(await t.page.$('.as-note'), null);
    assert.match(await footer(t), /^13 selected/);
    // A second one: the note, under the row that was ticked.
    await t.page.click(box('addy-test-driven-development'));
    assert.equal(await t.text('.as-item[data-entry="addy-test-driven-development"] .as-note'), 'Same job as tdd from Matt Pocock Skills, which you already picked. Both would load in every session and the agent may follow either.Swap to this oneKeep both');
    assert.match(await footer(t), /^14 selected/);
    await fits(t, 'the similar note');
    await t.shot('as-t-similar');
    // Swap: the first one is unticked, this one stays.
    await clickText(t, '.as-note .btn', 'Swap to this one');
    assert.equal(await t.page.$('.as-note'), null);
    const tdd = async () => (await ticked(t)).filter((id) => entry(id).similar === 'tdd');
    assert.deepEqual(await tdd(), ['addy-test-driven-development']);
    assert.match(await footer(t), /^13 selected/);
    // Tick the first again: the note is now on that row. Keep both: both stay ticked and the note goes.
    await t.page.click(box('mp-tdd'));
    assert.match(await t.text('.as-item[data-entry="mp-tdd"] .as-note'), /^Same job as test-driven-development from Addy Osmani\u2019s Agent Skills, which you already picked\..*Swap to this oneKeep both$/);
    await clickText(t, '.as-note .btn', 'Keep both');
    assert.equal(await t.page.$('.as-note'), null);
    assert.deepEqual(await tdd(), ['mp-tdd', 'addy-test-driven-development']);
    assert.match(await footer(t), /^14 selected/);
    // Unticking the one that was asked about takes its note with it.
    await t.page.click(box('mp-tdd'));
    await t.page.click(box('mp-tdd'));
    assert.ok(await t.page.$('.as-item[data-entry="mp-tdd"] .as-note'));
    await t.page.click(box('mp-tdd'));
    assert.equal(await t.page.$('.as-note'), null);
    assert.deepEqual(await tdd(), ['addy-test-driven-development']);
    // From the search results: diagnosing-bugs is an essential, so a second debugging skill asks too.
    await search(t, 'debugging');
    await t.page.click(box('noodle-debugging'));
    assert.match(await t.text('.as-item[data-entry="noodle-debugging"] .as-note'), /^Same job as diagnosing-bugs from Matt Pocock Skills, which you already picked\./);
    await clickText(t, '.as-note .btn', 'Keep both');
    // A folded group opens by itself while one of its folded skills is ticked.
    await search(t, '');
    assert.equal(await t.page.$eval('.as-similar[data-similar="debugging"]', (b) => b.getAttribute('aria-expanded')), 'true');
    assert.equal(await t.page.$eval(box('noodle-debugging'), (b) => b.getAttribute('aria-checked')), 'true');
    // From a pack: Matt Pocock's pack has tdd, and Addy's is ticked already. The pack opens to show the note.
    await tab(t, 'start');
    assert.equal(await t.page.$('[data-pack="matt-pocock"] .as-pack-items'), null);
    await t.page.click('[data-pack="matt-pocock"] > .as-pack-head > .as-box');
    assert.match(await t.text('[data-pack="matt-pocock"] .as-item[data-entry="mp-tdd"] .as-note'), /^Same job as test-driven-development from Addy Osmani\u2019s Agent Skills, which you already picked\. Both would load in every session/);
    assert.equal((await t.page.$$('[data-pack="matt-pocock"] .as-note')).length, 1);
    await t.page.$eval('[data-pack="matt-pocock"] .as-note', (el) => el.scrollIntoView({ block: 'center' }));
    await t.shot('as-u-similar-from-pack');
    await clickText(t, '[data-pack="matt-pocock"] .as-note .btn', 'Swap to this one');
    assert.deepEqual(await ticked(t, '[data-pack="matt-pocock"]'), ['mp-tdd', 'mp-to-spec', 'mp-to-tickets', 'mp-handoff', 'mp-pr']);
    await tab(t, 'browse');
    assert.equal(await t.page.$eval(box('addy-test-driven-development'), (b) => b.getAttribute('aria-checked')), 'false');
    // Two skills of one group with the same name install into one folder: swap or cancel, never both.
    assert.deepEqual([entry('pstack-unslop'), entry('noodle-unslop')].map((e) => [e.name, e.similar]), [['unslop', 'plain-writing'], ['unslop', 'plain-writing']]);
    await search(t, 'unslop');
    await t.page.click(box('noodle-unslop'));
    assert.equal(await t.page.$('.as-note'), null);
    await tab(t, 'start');
    await t.page.click('[data-pack="pstack-noodle"] > .as-pack-head > .as-box');
    const note = '[data-pack="pstack-noodle"] .as-item[data-entry="pstack-unslop"] .as-note';
    assert.equal(await t.text(note), 'Same job as unslop from Noodle skills, which you already picked. Both install into the folder unslop, so only one of the two can be installed.Swap to this oneCancel');
    assert.ok(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled), 'nothing is installed while both are ticked');
    assert.match(await t.text('.as-footer'), /Two picked skills are named unslop and install into the same folder\. Untick one of them first\./);
    await t.page.$eval(note, (el) => el.scrollIntoView({ block: 'center' }));
    await t.shot('as-u-same-folder');
    await clickText(t, `${note} .btn`, 'Cancel');
    assert.equal(await t.page.$('.as-note'), null);
    assert.equal(await t.page.$eval('[data-pack="pstack-noodle"] .as-item[data-entry="pstack-unslop"] > .as-box', (b) => b.getAttribute('aria-checked')), 'false');
    assert.ok(!(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled)));
    await t.page.click('[data-pack="pstack-noodle"] .as-item[data-entry="pstack-unslop"] > .as-box');
    await clickText(t, `${note} .btn`, 'Swap to this one');
    await search(t, 'unslop');
    assert.deepEqual((await ticked(t, '.as-main')).filter((id) => entry(id).name === 'unslop'), ['pstack-unslop']);
    assert.ok(!(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled)));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: the meter says Light, OK or Heavy for what the selection adds to every session', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    const meter = () => t.page.$eval('.as-footer .as-meter', (m) => [m.querySelector('.as-level').textContent, m.querySelectorAll('i.lit').length, m.className.replace('as-meter ', '')]);
    assert.deepEqual(await meter(), ['OK', 2, 'ok']);
    // Fewer than 1k: Light, one step.
    for (const id of ['karpathy-guidelines', 'asd-ste100', 'archify']) await t.page.click(box(id));
    assert.equal(await footer(t), '9 selected~900 tokens in every sessionLight');
    assert.equal(withRequires(ESSENTIALS.filter((id) => !['karpathy-guidelines', 'asd-ste100', 'archify'].includes(id))).length, 9);
    assert.deepEqual(await meter(), ['Light', 1, 'light']);
    // A measured MCP server takes it past 3k: Heavy, three steps, in the warning colour.
    await tab(t, 'browse');
    await clickText(t, '.as-type button', 'MCP servers');
    await t.page.click(box('mcp-playwright'));
    assert.equal(await footer(t), '10 selected~4.7k tokens in every sessionHeavy');
    assert.deepEqual(await meter(), ['Heavy', 3, 'heavy']);
    const colours = await t.page.evaluate(() => [getComputedStyle(document.querySelector('.as-meter i.lit')).backgroundColor, getComputedStyle(document.querySelector('.as-meter i:not(.lit)')).backgroundColor]);
    assert.notEqual(colours[0], colours[1]);
    // A server that is not measured is named instead of guessed.
    await t.page.click(box('mcp-notion'));
    assert.equal(await footer(t), '11 selected~4.7k tokens in every session · 1 server measured when addedHeavy');
    await t.shot('as-v-meter-heavy');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const theme of ['dark', 'light']) {
    await test(`agent setup: at 300 px the category is a dropdown, rows wrap and nothing overflows, ${theme}`, async () => {
      const t = await open(theme, 300, 990);
      await openSheet(t, base({ hasProject: true }));
      await t.page.waitForSelector('.as-item[data-entry]');
      await fits(t, 'start here');
      await tab(t, 'browse');
      // No rail: Category is a dropdown beside Type and Collection.
      assert.equal(await t.page.$eval('.as-rail', (el) => getComputedStyle(el).display), 'none');
      assert.equal(await t.text('[data-dd="category"] .as-dd-btn'), 'CategoryAll');
      await fits(t, 'browse all');
      await t.page.click('[data-dd="category"] .as-dd-btn');
      await t.page.waitForSelector('[data-dd="category"] .as-dd-pop');
      assert.deepEqual(await t.page.$$eval('[data-dd="category"] [role="option"]', (els) => els.map((b) => b.textContent)), [`All${catalog.length}`, ...Object.entries(CATEGORY).map(([id, label]) => `${label}${catalog.filter((e) => e.category === id).length}`)]);
      await fits(t, 'the category list');
      await choose(t, 'category', 'Security');
      assert.equal(await t.text('[data-dd="category"] .as-dd-btn'), 'CategorySecurity');
      assert.ok((await shown(t)).every((id) => catalog.find((e) => e.id === id).category === 'security'));
      await fits(t, 'security');
      await t.shot(`as-w-narrow-security-${theme}`);
      await t.page.click('[data-dd="collection"] .as-dd-btn');
      await t.page.waitForSelector('[data-dd="collection"] .as-dd-pop');
      await fits(t, 'the collection list');
      await t.shot(`as-w-narrow-collections-${theme}`);
      await t.page.keyboard.press('Escape');
      await choose(t, 'collection', 'Noodle skills');
      await fits(t, 'one collection');
      await t.shot(`as-w-narrow-collection-${theme}`);
      await choose(t, 'collection', 'All collections');
      await choose(t, 'category', 'Token optimization');
      await fits(t, 'token optimization');
      await t.shot(`as-w-narrow-token-optimization-${theme}`);
      await choose(t, 'category', 'Testing and debugging');
      await t.page.click('.as-similar[data-similar="tdd"]');
      await t.page.click(box('mp-tdd'));
      await t.page.click(box('addy-test-driven-development'));
      await t.page.waitForSelector('.as-note');
      await fits(t, 'the similar note');
      await t.shot(`as-w-narrow-similar-${theme}`);
      await search(t, 'review');
      await fits(t, 'search results');
      await t.shot(`as-w-narrow-search-${theme}`);
      // The scope list opens upwards, inside the view.
      await t.page.click('[data-dd="scope"] .as-dd-btn');
      await t.page.waitForSelector('[data-dd="scope"] .as-dd-pop');
      await fits(t, 'the scope list');
      const pop = await t.page.$eval('[data-dd="scope"] .as-dd-pop', (el) => { const r = el.getBoundingClientRect(); return [r.top >= 0, r.bottom <= document.querySelector('[data-dd="scope"] .as-dd-btn').getBoundingClientRect().top]; });
      assert.deepEqual(pop, [true, true]);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('agent setup: tabs and dropdowns work from the keyboard', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base({ hasProject: true }));
    await t.page.waitForSelector('.as-item[data-entry]');
    // Arrow keys move between the tabs; only the chosen one is in the tab order.
    await t.page.focus('#as-tab-start');
    await t.page.keyboard.press('ArrowRight');
    assert.deepEqual((await tabs(t)).map((x) => x[1]), ['false', 'true', 'false']);
    assert.equal(await t.page.evaluate(() => document.activeElement.id), 'as-tab-browse');
    assert.deepEqual(await t.page.$$eval('.as-tabs [role="tab"]', (els) => els.map((e) => e.tabIndex)), [-1, 0, -1]);
    assert.equal(await t.page.$eval('[role="tabpanel"]', (el) => el.getAttribute('aria-labelledby')), 'as-tab-browse');
    await t.page.keyboard.press('ArrowLeft');
    await t.page.keyboard.press('ArrowLeft');
    assert.equal(await t.page.evaluate(() => document.activeElement.id), 'as-tab-installed');
    await t.page.keyboard.press('ArrowRight');
    assert.equal(await t.page.evaluate(() => document.activeElement.id), 'as-tab-start');
    // Focus can be seen on a tab, a tick box and a dropdown.
    for (const sel of ['#as-tab-start', '.as-main .as-box', '[data-dd="scope"] .as-dd-btn']) {
      await t.page.focus(sel);
      await t.page.keyboard.press('Shift');
      const outline = await t.page.$eval(sel, (el) => { el.focus(); const c = getComputedStyle(el); return el.matches(':focus-visible') ? `${c.outlineStyle} ${c.outlineWidth}` : 'not focus-visible'; });
      assert.notEqual(outline.split(' ')[0], 'none', `${sel} shows its focus (${outline})`);
    }
    // A tick box answers to Space, the scope list to Enter, arrows and Esc.
    await t.page.focus(box('ponytail'));
    await t.page.keyboard.press('Space');
    assert.equal(await t.page.$eval(box('ponytail'), (b) => b.getAttribute('aria-checked')), 'false');
    await t.page.focus('[data-dd="scope"] .as-dd-btn');
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('[data-dd="scope"] .as-dd-pop');
    assert.equal(await t.page.$eval('[data-dd="scope"] .as-dd-btn', (b) => b.getAttribute('aria-expanded')), 'true');
    assert.equal(await t.page.evaluate(() => document.activeElement.getAttribute('aria-selected')), 'true');
    await t.page.keyboard.press('ArrowDown');
    await t.page.keyboard.press('Enter');
    assert.equal(await t.text('[data-dd="scope"] .as-dd-btn'), 'Install forThis project');
    assert.equal(await t.page.$('[data-dd="scope"] .as-dd-pop'), null);
    await t.page.keyboard.press('Enter');
    await t.page.waitForSelector('[data-dd="scope"] .as-dd-pop');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('[data-dd="scope"] .as-dd-pop'), null);
    assert.ok(await t.page.$('.sheet'), 'Esc closed the list, not the sheet');
    // A click outside closes a list too.
    await t.page.click('[data-dd="scope"] .as-dd-btn');
    await t.page.waitForSelector('[data-dd="scope"] .as-dd-pop');
    await t.page.click('.as-main');
    assert.equal(await t.page.$('[data-dd="scope"] .as-dd-pop'), null);
    await clickText(t, '.as-footer button', 'Install selected');
    assert.equal((await actions(t)).find((a) => a.kind === 'install').scope, 'project');
    // With nothing else open, Esc closes the sheet.
    await t.page.keyboard.press('Escape');
    await t.page.waitForFunction(() => !document.querySelector('.sheet'));
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: scope, inputs a server needs, reading before install and the request form', async () => {
    const t = await open('dark', 400, 1000);
    await openSheet(t, base({ hasProject: false }));
    await t.page.waitForSelector('.as-item[data-entry]');
    // Without a folder, "This project" cannot be chosen.
    await t.page.click('[data-dd="scope"] .as-dd-btn');
    assert.deepEqual(await t.page.$$eval('[data-dd="scope"] [role="option"]', (els) => els.map((b) => [b.textContent, b.disabled])), [['All my projects~/.agents/skills', false], ['This projectopen a folder first', true]]);
    await t.page.keyboard.press('Escape');
    await t.host({ type: 'patch', patch: { agentSetup: { ...base({ hasProject: true }).agentSetup, open: undefined } } });
    await choose(t, 'scope', 'This project');
    // Supabase needs a project ref before Install is possible.
    await search(t, 'supabase');
    await t.page.click(box('mcp-supabase'));
    assert.ok(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled));
    assert.match(await t.text('.as-footer'), /Fill in what Supabase MCP needs first/);
    await t.page.type('.as-item[data-entry="mcp-supabase"] .as-input input', 'abcdefgh');
    assert.ok(!(await t.page.$eval('.as-footer .btn.primary', (b) => b.disabled)));
    // Read every SKILL.md first: the selection, one button each, and the same footer.
    await clickText(t, '.as-footer button', 'Read every SKILL.md first');
    await t.page.waitForSelector('.sheet-back');
    assert.equal(await t.text('.sheet-head h2'), 'Read before you install');
    assert.equal((await t.page.$$('.as-main .as-item')).length, withRequires([...ESSENTIALS, 'mcp-supabase']).length);
    assert.deepEqual(await t.page.$$eval('.as-main .as-item .as-item-name', (els) => els.map((e) => e.textContent)), withRequires([...ESSENTIALS, 'mcp-supabase']).map((id) => entry(id).name));
    await sleep(300);
    await t.shot('as-x-read-first');
    await clickText(t, '.as-main .btn', 'Read SKILL.md');
    assert.deepEqual((await actions(t)).filter((a) => a.kind === 'readSkill'), [{ kind: 'readSkill', id: 'ponytail' }]);
    await t.page.click('.as-footer .btn.primary');
    const [install] = (await actions(t)).filter((a) => a.kind === 'install');
    assert.equal(install.scope, 'project');
    assert.equal(install.ids.at(-1), 'mcp-supabase');
    assert.deepEqual(install.inputs, { 'mcp-supabase': { project_ref: 'abcdefgh' } });
    await t.page.click('.sheet-back');
    // Missing something? A pre-filled GitHub issue, opened by the host.
    await search(t, '');
    await tab(t, 'browse');
    await clickText(t, '.as-request .link-btn', 'Request a skill or MCP server');
    await t.page.waitForSelector('.as-field input');
    const inputs = await t.page.$$('.as-field input, .as-field textarea');
    await inputs[0].type('k8s-debugging');
    await inputs[1].type('https://github.com/example/k8s-skill');
    await inputs[2].type('Find why pods crash');
    await sleep(300);
    await t.shot('as-k-request');
    await t.page.click('.sheet .btn.primary');
    const req = (await actions(t)).find((a) => a.kind === 'request');
    assert.deepEqual(req, { kind: 'request', name: 'k8s-debugging', link: 'https://github.com/example/k8s-skill', purpose: 'Find why pods crash', engines: '' });
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: item details with source, pin, needs, cost and engines', async () => {
    const t = await open('dark', 400, 1250);
    await openSheet(t, base());
    await t.page.waitForSelector('.as-item[data-entry]');
    // It is folded under the recommended security review in Browse all; the search finds it directly.
    await tab(t, 'browse');
    await search(t, 'security-audit');
    await clickText(t, '.as-name-btn', 'security-audit');
    await t.page.waitForSelector('.as-dl');
    await sleep(400);
    const body = await t.text('.sheet-body');
    assert.match(body, /Before you add it/);
    assert.match(body, /1 to 2\.5 hours/);
    assert.match(body, /cloudflare\/security-audit-skill/);
    assert.match(body, /Pinned to\d{4}-\d{2}-\d{2} · [0-9a-f]{7}/);
    assert.match(body, /git · found/);
    assert.match(body, /About 10k when an agent uses it/);
    assert.match(body, /Claude Code · reads ~\/\.claude\/skills: OpenHub links each skill there/);
    // Everything a row leaves out is here: the publisher's kind, the licence, every pill.
    assert.deepEqual(await t.page.$$eval('.sheet-body > .as-meta .as-pill', (els) => els.map((e) => e.textContent)), ['Official', 'Has scripts', 'Needs sub-agents', 'Heavy']);
    await t.shot('as-e-item-details');
    await clickText(t, '.sheet .btn', 'Read SKILL.md');
    assert.deepEqual((await actions(t)).filter((a) => a.kind === 'readSkill'), [{ kind: 'readSkill', id: 'cloudflare-security-audit' }]);
    // Add to selection from here, and it is ticked back in the list.
    await clickText(t, '.sheet .btn', 'Add to selection');
    await t.page.click('.sheet-back');
    await t.page.waitForSelector('.as-tabs');
    assert.equal(await t.page.$eval(box('cloudflare-security-audit'), (b) => b.getAttribute('aria-checked')), 'true');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('agent setup: progress, then the result per engine with what needs the user', async () => {
    const t = await open('dark', 400, 1150);
    const rows = [
      ['ponytail', 'done', 'checked · installed'],
      ['karpathy-guidelines', 'done', 'checked · installed'],
      ['grill-me', 'done', 'checked · installed'],
      ['scan-secrets', 'done', 'checked · installed'],
      ['security-review', 'running', 'checking files…'],
      ['code-review', 'waiting', 'waiting'],
      ['Context7', 'waiting', 'waiting'],
    ].map(([name, state, note]) => ({ id: name, name, state, note }));
    await openSheet(t, base({ run: { scope: 'user', done: false, rows } }));
    await t.page.waitForSelector('.as-progress');
    assert.match(await t.text('.sheet-body'), /Installing 7 for all your projects\. You can keep chatting/);
    await t.shot('as-f-installing');
    const result = {
      skills: 6,
      servers: 1,
      failed: 0,
      folder: '~/.agents/skills',
      engines: [
        { engine: 'opencode', ok: true, text: '6 skills, Context7' },
        { engine: 'claude-code', ok: true, text: '6 skills (linked into ~/.claude/skills), Context7' },
        { engine: 'codex', ok: true, text: '6 skills, Context7' },
        { engine: 'vscode-lm', ok: true, text: '6 skills loaded by OpenHub, Context7' },
        { engine: 'direct', ok: true, text: 'not set up · nothing to do' },
      ],
      needs: [{ id: 'cmd-mcp-serena', title: 'Serena', text: 'Serena is not installed yet. Install it with uv, then restart your engines.', command: 'uv tool install -p 3.13 serena-agent' }],
    };
    await t.host({ type: 'patch', patch: { agentSetup: { ...base().agentSetup, run: { scope: 'user', done: true, rows: rows.map((r) => ({ ...r, state: 'done', note: 'checked · installed' })), result } } } });
    await t.page.waitForSelector('.as-card.good');
    assert.match(await t.text('.as-card.good'), /6 skills and 1 MCP server installed/);
    await t.shot('as-g-result');
    await clickText(t, '.sheet .btn', 'Run in terminal');
    assert.deepEqual((await actions(t)).filter((a) => a.kind === 'runCommand'), [{ kind: 'runCommand', id: 'cmd-mcp-serena' }]);
    // "Manage skills and MCP" leads to the Installed tab.
    await clickText(t, '.sheet .link-btn', 'Manage skills and MCP');
    await t.page.waitForSelector('.as-tabs');
    assert.deepEqual((await tabs(t)).map((x) => x[1]), ['false', 'false', 'true']);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  /* -------------------------------------------------------------- installed */

  const all = ['opencode', 'claude-code', 'codex', 'vscode-lm'];
  const installed = [
    { id: 'caveman', kind: 'skill', name: 'caveman', publisher: 'Julius Brussee', scope: 'user', folder: '/home/u/.agents/skills/caveman', engines: all, update: true },
    { id: 'mp-tdd', kind: 'skill', name: 'tdd', publisher: 'Matt Pocock', scope: 'user', folder: '/home/u/.agents/skills/tdd', engines: all },
    { id: 'mcp-context7', kind: 'mcp', name: 'Context7', publisher: 'Upstash', scope: 'user', engines: all },
    { id: 'mcp-notion', kind: 'mcp', name: 'Notion MCP', publisher: 'Notion', scope: 'user', engines: all },
    { id: 'addy-test-driven-development', kind: 'skill', name: 'test-driven-development', publisher: 'Addy Osmani', scope: 'project', folder: '/work/app/.agents/skills/test-driven-development', engines: ['opencode', 'codex'] },
    { id: 'mcp-playwright', kind: 'mcp', name: 'Playwright MCP', publisher: 'Microsoft', scope: 'user', engines: all },
  ];
  const found = [
    { name: 'my-release-notes', where: '~/.claude/skills', folder: '/home/u/.claude/skills/my-release-notes', engines: ['claude-code', 'opencode'] },
    { name: 'frontend-design', where: '~/.agents/skills', folder: '/home/u/.agents/skills/frontend-design', engines: ['opencode', 'codex'], canLinkClaude: true },
  ];

  await test('agent setup: Installed lists what OpenHub installed by cost, with the meter, updates, removal and what it found', async () => {
    const t = await open('dark', 680, 990);
    await openSheet(t, base({ installed, found }), 'manage');
    await t.page.waitForSelector('[data-installed]');
    assert.deepEqual(await tabs(t), [['Start here', 'false'], [`Browse all${catalog.length}`, 'false'], ['Installed6', 'true']]);
    assert.equal(await t.page.$('.as-footer'), null);
    // What loads before the first message: three skills, the two measured servers, and the two skills found elsewhere.
    assert.equal(await t.text('.as-summary .as-foot-top'), '~5.3k tokens before your first messageHeavy');
    assert.equal(await t.page.$eval('.as-summary', (el) => el.dataset.level), 'heavy');
    assert.equal(await t.page.$eval('.as-summary .as-meter', (m) => m.querySelectorAll('i.lit').length), 3);
    assert.equal(await t.text('.as-summary .as-sub'), '3 skills and 3 MCP servers from OpenHub and 2 skills found on this computer load into every session. One server is not measured, so the real number is higher. That is a lot before any work starts: remove what you do not use, and keep one of the skills that do the same job.');
    // Largest first; the unmeasured server last.
    assert.deepEqual(await t.page.$$eval('[data-installed]', (els) => els.map((e) => [e.dataset.installed, e.querySelector('.as-cost').textContent])), [['mcp-playwright', '~3.8k'], ['mcp-context7', '~1k'], ['caveman', '~100'], ['mp-tdd', '~100'], ['addy-test-driven-development', '~100'], ['mcp-notion', 'not measured']]);
    assert.equal(await t.text('[data-installed="mp-tdd"] .as-pub'), 'Matt Pocock Skills');
    assert.equal(await t.text('[data-installed="mcp-playwright"] .as-pub'), 'Microsoft · MCP server');
    assert.equal(await t.text('[data-installed="addy-test-driven-development"] .as-pub'), 'Addy Osmani\u2019s Agent Skills · this project');
    // Two installed skills that do the same job say so, each naming the other.
    assert.match(await t.text('[data-installed="addy-test-driven-development"]'), /Same job as tdd, which is also installed/);
    assert.match(await t.text('[data-installed="mp-tdd"]'), /Same job as test-driven-development, which is also installed/);
    assert.doesNotMatch(await t.text('[data-installed="caveman"]'), /Same job/);
    assert.match(await t.text('[data-installed="caveman"]'), /Update · reviewed/);
    assert.match(await t.text('[data-installed="addy-test-driven-development"]'), /not in Claude Code/);
    assert.match(await t.text('.as-found-head'), /^Found on this computer 2, not managed by OpenHub$/);
    // Nothing that was deferred: no usage counts, no "Only when asked".
    assert.doesNotMatch(await t.text('.as-main'), /sessions|Only when asked|last 30 days/);
    await fits(t, 'installed');
    await t.shot('as-h-installed-680');
    // The picture in the feature gallery (docs/images/features/agent-setup-manage.png) is the side bar's width.
    await t.page.setViewport({ width: 400, height: 1100, deviceScaleFactor: 2 });
    await sleep(550);
    await fits(t, 'installed at 400');
    await t.shot('as-h-manage');
    await t.page.setViewport({ width: 680, height: 990, deviceScaleFactor: 2 });
    await sleep(100);
    await t.clearPosted();
    await clickText(t, '[data-found="frontend-design"] .btn', 'Link to Claude Code');
    await clickText(t, '[data-found="my-release-notes"] .btn', 'Show');
    await clickText(t, '[data-installed="caveman"] .btn', 'Update');
    await clickText(t, '[data-installed="caveman"] .btn', 'Show');
    await clickText(t, '[data-installed="mp-tdd"] .btn', 'Remove');
    await clickText(t, '[data-installed="addy-test-driven-development"] .btn', 'Remove');
    await clickText(t, '.as-main .link-btn', 'Open folder');
    assert.deepEqual(await actions(t), [
      { kind: 'linkClaude', folder: '/home/u/.agents/skills/frontend-design' },
      { kind: 'openFolder', folder: '/home/u/.claude/skills/my-release-notes' },
      { kind: 'update', id: 'caveman', scope: 'user' },
      { kind: 'readSkill', id: 'caveman' },
      { kind: 'remove', id: 'mp-tdd', scope: 'user' },
      { kind: 'remove', id: 'addy-test-driven-development', scope: 'project' },
      { kind: 'openFolder', scope: 'user' },
    ]);
    // In the catalog, what is installed already is marked and cannot be picked again.
    await tab(t, 'browse');
    await clickText(t, '.as-type button', 'MCP servers');
    assert.deepEqual(await t.page.$eval('.as-item[data-entry="mcp-playwright"]', (el) => [el.querySelector('.as-installed').textContent, el.querySelector('.as-box').disabled, el.querySelector('.as-box').getAttribute('aria-checked')]), ['Installed', true, 'true']);
    assert.match(await footer(t), /^12 selected~1\.2k/);
    // A light setup says so; an empty one says there is nothing.
    await t.host({ type: 'patch', patch: { agentSetup: { ...base({ installed: installed.slice(0, 2), found: [] }).agentSetup } } });
    await tab(t, 'installed');
    assert.equal(await t.text('.as-summary .as-foot-top'), '~200 tokens before your first messageLight');
    assert.equal(await t.text('.as-summary .as-sub'), '2 skills from OpenHub load into every session.');
    await t.host({ type: 'patch', patch: { agentSetup: { ...base().agentSetup } } });
    assert.equal(await t.text('.as-summary .as-sub'), 'Nothing is installed yet, so nothing is added to a session.');
    assert.match(await t.text('.as-main'), /Nothing installed by OpenHub yet\./);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  for (const theme of ['light', 'dark']) {
    await test(`agent setup: Installed at 300 px, ${theme}`, async () => {
      const t = await open(theme, 300, 1100);
      await openSheet(t, base({ installed, found }), 'manage');
      await t.page.waitForSelector('[data-installed]');
      await fits(t, 'installed at 300');
      await t.shot(`as-i-manage-300-${theme}`);
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }

  await test('agent setup: the MCP sheet opens Browse all on the MCP servers', async () => {
    const t = await open('dark', 680, 900);
    await openSheet(t, base(), 'servers');
    await t.page.waitForSelector('.as-item[data-entry]');
    assert.deepEqual((await tabs(t)).map((x) => x[1]), ['false', 'true', 'false']);
    assert.equal(await t.page.$eval('.as-type [aria-checked="true"]', (b) => b.textContent), 'MCP servers');
    assert.ok((await shown(t)).every((id) => catalog.find((e) => e.id === id).kind === 'mcp'));
    await t.shot('as-y-mcp-servers');
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  // The whole catalog as a user sees it, wide and narrow, in both themes: nothing may run out of its box.
  for (const [theme, width] of [['dark', 680], ['light', 680], ['dark', 300], ['light', 300]]) {
    await test(`agent setup: every state with the whole catalog at ${width} px, ${theme}`, async () => {
      const t = await open(theme, width, 990);
      const name = (what) => `as-z-${what}-${width}-${theme}`;
      const category = async (id) => (width >= 560 ? t.page.click(`.as-rail [data-category="${id}"]`) : choose(t, 'category', id === 'all' ? 'All' : CATEGORY[id]));
      await openSheet(t, base({ hasProject: true, installsDate: '2026-12-19' }));
      await t.page.waitForSelector('.as-item[data-entry]');
      await fits(t, 'start here');
      await t.shot(name('start'));
      await tab(t, 'browse');
      await fits(t, 'all');
      await t.shot(name('browse-all'));
      await category('token-optimization');
      await fits(t, 'token optimization');
      await t.shot(name('token-optimization'));
      await category('planning');
      assert.equal(await t.text('.as-main .as-list-head b'), 'Planning and tracking');
      assert.deepEqual(await shown(t), folded('planning').map((r) => r.head));
      await t.page.$$eval('.as-similar', (els) => els.forEach((b) => b.click()));
      assert.equal((await shown(t)).length, catalog.filter((e) => e.category === 'planning').length);
      await fits(t, 'planning');
      await t.page.$$eval('.as-similar', (els) => els.forEach((b) => b.click()));
      await t.shot(name('planning'));
      await choose(t, 'collection', 'Addy Osmani\u2019s Agent Skills');
      const addy = byInstalls(catalog.filter((e) => e.collection === 'addy-osmani'));
      assert.deepEqual(await shown(t), addy.map((e) => e.id));
      assert.equal(await t.text(`.as-item[data-entry="${addy[0].id}"] .as-rec`), 'Most used');
      await fits(t, 'the Addy Osmani collection');
      await t.shot(name('collection-addy'));
      await choose(t, 'collection', 'All collections');
      await category('testing');
      await t.page.click('.as-similar[data-similar="tdd"]');
      await t.page.click(box('mp-tdd'));
      await t.page.click(box('addy-test-driven-development'));
      await t.page.waitForSelector('.as-note');
      await fits(t, 'the similar note');
      await t.shot(name('similar'));
      await search(t, 'review');
      await fits(t, 'search');
      await t.shot(name('search'));
      await t.host({ type: 'patch', patch: { agentSetup: { ...base({ installed, found }).agentSetup, open: undefined } } });
      await tab(t, 'installed');
      await t.page.waitForSelector('[data-installed]');
      await fits(t, 'installed');
      await t.shot(name('installed'));
      assert.deepEqual(t.consoleErrors, []);
      await t.page.close();
    });
  }
}
