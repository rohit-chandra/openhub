import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import {
  BUDGET_HEAVY,
  BUDGET_LABELS,
  BUDGET_OK,
  CATEGORY_LABELS,
  COLLECTIONS,
  ENGINE_SKILLS,
  ESSENTIALS,
  NEW_COLLECTIONS,
  OTHER_COLLECTION,
  PACKS,
  ROLES,
  SCOPE_LABELS,
  SKILL_LISTING_TOKENS,
  SORT_LABELS,
  TYPE_LABELS,
  budgetLevel,
  budgetSteps,
  byCategory,
  categoryCounts,
  categoryLabel,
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
  mostUsed,
  pills,
  recommendedFirst,
  rowCost,
  sameFolder,
  scopeFolder,
  searchEntries,
  selectable,
  selectionCost,
  shortLicence,
  similarPicked,
  similarRows,
  someNames,
  sortCollection,
  tickState,
  warnPill,
  withRequires,
} from '../../../src/shared/agentSetup';
import type { AgentSetupAction, AgentSetupView, CatalogEntry, CollectionSort, EngineReach, SetupOpenView, SetupScope, TypeFilter } from '../../../src/shared/agentSetup';
import { engineBrand } from '../../../src/shared/providerColors';
import { ENGINE_LABELS } from '../../../src/shared/types';
import type { EngineId } from '../../../src/shared/types';
import { IconCheck, IconChevron, IconClose, IconSearch, IconShield, IconSpark, IconStar, IconUser, IconWarn } from '../icons';
import { send } from '../store';
import { NewTag, seenFeature } from './NewTag';
import { OPEN_PROTECTED } from './Guard';
import { Sheet } from './Panels';
import '../styles/agentSetup.css';

const act = (action: AgentSetupAction) => send({ type: 'agentSetup', action });

/**
 * OpenHub's own secret check before a push (`opencodeHub.git.secretCheckBeforePush`). The field in
 * `state.git` and the `git` action are added by claude/as2-prepush; until that branch is merged the
 * field is absent here, which counts as on. The casts can go once both are in `protocol.ts`.
 */
const secretCheckOn = (s: ViewState): boolean => (s.git as { secretCheckBeforePush?: boolean } | undefined)?.secretCheckBeforePush ?? true;
const setSecretCheck = (on: boolean) => send({ type: 'git', action: { kind: 'secretCheckBeforePush', on } } as unknown as Parameters<typeof send>[0]);

/** Open the sheet: Start here, or Installed once something is installed. Clears the NEW tag. */
export function openAgentSetup(s: ViewState, view?: 'setup' | 'manage'): void {
  seenFeature('agentSetup', s.newFeatures);
  act({ kind: 'open', view: view ?? (s.agentSetup.installed.length ? 'manage' : 'setup') });
}

/* ------------------------------------------------------------ welcome line */

/** The welcome screen's offer, until the user answers it (same pattern as dictation's). */
export function AgentSetupOffer({ s }: { s: ViewState }) {
  if (!s.agentSetup.offer) return null;
  return (
    <div class="dict-offer as-offer" role="region" aria-label="Set up your agents">
      <div class="dict-offer-title">
        <IconSpark size={13} />
        <span>Set up your agents</span>
        <span class="dict-optional">optional</span>
        <NewTag id="agentSetup" />
      </div>
      <p>Skills and MCP servers for opencode, Claude Code, Codex and Copilot, from a checked list. Nothing is installed unless you choose.</p>
      <div class="dict-offer-actions">
        <button type="button" class="btn small primary" onClick={() => openAgentSetup(s, 'setup')}>
          Choose…
        </button>
        <button type="button" class="btn small quiet" title="Ask again in a week" onClick={() => act({ kind: 'offer', answer: 'later' })}>
          Not now
        </button>
        <button type="button" class="btn small quiet" title="The / menu still has it under Customize" onClick={() => act({ kind: 'offer', answer: 'never' })}>
          Don’t show again
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ pieces */

function Engines({ list, extra }: { list: EngineId[]; extra?: preact.ComponentChildren }) {
  return (
    <div class="as-engines">
      {list.map((e) => (
        <span key={e} style={{ '--c': engineBrand(e).color }}>
          {ENGINE_LABELS[e]}
        </span>
      ))}
      {extra}
    </div>
  );
}

function Pills({ e }: { e: CatalogEntry }) {
  return (
    <>
      {pills(e).map((p) => (
        <span key={p.label} class={`as-pill ${p.tone ?? ''}`} title={p.title}>
          {p.label}
        </span>
      ))}
    </>
  );
}

/** A text with what the search matched marked. */
function Hl({ text, q }: { text: string; q?: string }) {
  if (!q) return <>{text}</>;
  return <>{highlight(text, q).map((p, i) => (p.hit ? <mark key={i}>{p.text}</mark> : p.text))}</>;
}

/** A tick box: on, off, or mixed when only some of a set are ticked. */
function Box({ state, label, onClick, disabled, title }: { state: boolean | 'mixed'; label: string; onClick: () => void; disabled?: boolean; title?: string }) {
  return (
    <button type="button" role="checkbox" aria-checked={state === 'mixed' ? 'mixed' : state} class={`as-box ${state === true ? 'on' : state === 'mixed' ? 'mixed' : ''}`} aria-label={label} title={title} disabled={disabled} onClick={onClick}>
      {state === true && <IconCheck size={10} />}
      {state === 'mixed' && <span class="as-dash" />}
    </button>
  );
}

/** The four-step meter of what a selection adds to every session, with its word. */
function Meter({ tokens }: { tokens: number }) {
  const level = budgetLevel(tokens);
  const lit = budgetSteps(tokens);
  return (
    <span class={`as-meter ${level}`} role="img" aria-label={`${BUDGET_LABELS[level]}: about ${kTokens(tokens)} tokens in every session`} title={`Light under ${kTokens(BUDGET_OK)} tokens, OK under ${kTokens(BUDGET_HEAVY)}, Heavy from there`}>
      <span class="as-steps" aria-hidden="true">
        {[1, 2, 3, 4].map((n) => (
          <i key={n} class={n <= lit ? 'lit' : ''} />
        ))}
      </span>
      <span class="as-level">{BUDGET_LABELS[level]}</span>
    </span>
  );
}

interface Option<T extends string> {
  value: T;
  label: string;
  /** Grey text at the right: a repository, a count. */
  hint?: string;
  isNew?: boolean;
  disabled?: boolean;
  title?: string;
}

/** A compact dropdown: a button that says "Label Value" and a list under (or over) it. Esc closes it, arrows move. */
function Dropdown<T extends string>({ label, value, options, onChange, anchor = 'left', up, name }: { label: string; value: T; options: Option<T>[]; onChange: (v: T) => void; anchor?: 'left' | 'right' | 'row'; up?: boolean; name: string }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const current = options.find((o) => o.value === value) ?? options[0];
  const close = (focus = true) => {
    setOpen(false);
    if (focus) ref.current?.querySelector<HTMLElement>('.as-dd-btn')?.focus();
  };
  // Before the browser paints, so Esc and the arrows belong to the list from the moment it can be seen.
  useLayoutEffect(() => {
    if (!open) return;
    const items = () => [...(ref.current?.querySelectorAll<HTMLButtonElement>('[role="option"]:not(:disabled)') ?? [])];
    (items().find((b) => b.getAttribute('aria-selected') === 'true') ?? items()[0])?.focus();
    // In the capture phase, so Esc closes this list and not the whole sheet.
    const onKey = (e: KeyboardEvent) => {
      const list = items();
      const at = list.indexOf(document.activeElement as HTMLButtonElement);
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        e.preventDefault();
        list[(at + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length]?.focus();
      } else if (e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        list[e.key === 'Home' ? 0 : list.length - 1]?.focus();
      } else if (e.key === 'Tab') close(false);
    };
    const onDown = (e: MouseEvent) => !ref.current?.contains(e.target as Node) && close(false);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown);
    };
  }, [open]);
  return (
    <div class={`as-dd at-${anchor} ${up ? 'dd-up' : ''} ${open ? 'dd-open' : ''}`} ref={ref} data-dd={name}>
      <button type="button" class="as-dd-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={`${label}: ${current?.label ?? ''}`} onClick={() => setOpen(!open)}>
        <span class="as-dd-label">{label}</span>
        <span class="as-dd-value">{current?.label}</span>
        <IconChevron size={12} />
      </button>
      {open && (
        <div class="as-dd-pop" role="listbox" aria-label={label}>
          {options.map((o) => (
            <button type="button" role="option" key={o.value} aria-selected={o.value === value} class={o.value === value ? 'on' : ''} disabled={o.disabled} title={o.title} onClick={() => (onChange(o.value), close())}>
              <span class="as-dd-name">
                {o.label}
                {o.isNew && <span class="as-new">New</span>}
              </span>
              {o.hint && <span class="as-dd-hint">{o.hint}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** What OpenHub blocks itself; skills only add advice. Opened from the one line on Start here. */
function SafetyCard({ s }: { s: ViewState }) {
  const g = s.guard;
  const parts = [
    { on: g.protectedOn, label: 'Protected files' },
    { on: true, label: 'secret check' },
    { on: g.guardOn, label: 'command guard' },
    { on: g.envClean, label: 'a cleaned environment' },
  ];
  const off = parts.filter((p) => !p.on);
  return (
    <div class="as-card">
      <div class="as-row">
        <b>Safety in OpenHub</b>
        <span class="spacer" />
        <span class={off.length ? 'as-warn' : 'as-ok'}>{off.length ? 'Partly off' : 'On'}</span>
      </div>
      <div class="as-sub">
        {parts.map((p) => p.label).join(', ').replace(/, ([^,]*)$/, ' and $1')} keep secrets away from agents. Skills add advice; these are the actual barrier.
        {off.length > 0 && ` Off now: ${off.map((p) => p.label).join(', ')}.`}{' '}
        <button type="button" class="link-btn" onClick={() => window.dispatchEvent(new CustomEvent(OPEN_PROTECTED))}>
          Protected files
        </button>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- the sheet */

type Tab = 'start' | 'browse' | 'installed';
type Over = 'details' | 'review' | 'request' | 'safety';
const TABS: Tab[] = ['start', 'browse', 'installed'];
const tabOf = (view: SetupOpenView | undefined): Tab => (view === 'manage' ? 'installed' : view === 'servers' ? 'browse' : 'start');

/** What a row shows at its right edge. */
type RowRight = 'cost' | 'category' | 'installs';

export function AgentSetupSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const a = s.agentSetup;
  const secretCheck = secretCheckOn(s);
  const catalog = a.catalog ?? [];
  const by = useMemo(() => new Map(catalog.map((e) => [e.id, e])), [catalog]);
  const [tab, setTab] = useState<Tab>(tabOf(a.open?.view));
  const [over, setOver] = useState<Over>();
  const [detail, setDetail] = useState<string>();
  const [picked, setPicked] = useState<Set<string>>(() => new Set(defaultSelection()));
  /** A skill ticked while another that does the same job was: new id → the one picked before. */
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [scope, setScope] = useState<SetupScope>(a.scope);
  const [inputs, setInputs] = useState<Record<string, Record<string, string>>>({});
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TypeFilter>(a.open?.view === 'servers' ? 'mcp' : 'all');
  const [collection, setCollection] = useState('');
  const [category, setCategory] = useState('');
  const [sort, setSort] = useState<CollectionSort>('installs');
  const [openCards, setOpenCards] = useState<Set<string>>(() => new Set(['essentials']));
  const [openSimilar, setOpenSimilar] = useState<Set<string>>(() => new Set());
  const [hideRun, setHideRun] = useState(false);

  useEffect(() => {
    if (!a.open) return;
    setTab(tabOf(a.open.view));
    setOver(undefined);
    if (a.open.view === 'servers') {
      setType('mcp');
      setCollection('');
      setCategory('');
      setQuery('');
    }
  }, [a.open?.nonce]);
  useEffect(() => {
    if (!a.catalog) act({ kind: 'open', view: a.open?.view ?? 'setup' });
  }, []);
  useEffect(() => setHideRun(false), [a.run?.rows.length, a.run?.done]);
  // What is installed and what else is on this computer is read again each time its tab opens.
  useEffect(() => {
    if (tab === 'installed') act({ kind: 'refresh' });
  }, [tab]);

  const installedIds = new Set(a.installed.filter((i) => i.scope === scope || i.kind === 'mcp').map((i) => i.id));
  const selection = withRequires([...picked], catalog).filter((id) => !installedIds.has(id));
  const chosen = selection.map((id) => by.get(id)).filter((e): e is CatalogEntry => !!e);
  const cost = selectionCost(chosen);
  const missingInput = chosen.find((e) => e.mcp?.inputs?.some((i) => !(inputs[e.id]?.[i.id] ?? '').trim()));
  /** Two picked skills that install into one folder: one of them has to go before anything is installed. */
  const clash = chosen.find((e) => chosen.some((x) => x !== e && sameFolder(e, x)));
  const q = query.trim();

  /** Tick or untick; a newly ticked skill that does the same job as a ticked one gets the note with Swap and Keep both. */
  const pick = (ids: readonly string[], on: boolean): boolean => {
    const next = new Set(picked);
    const n = { ...notes };
    let asked = false;
    for (const id of ids) {
      const e = by.get(id);
      if (!e || !selectable(e)) continue;
      if (on) {
        // One that installs into the same folder comes first: of those two only one can stay.
        const other = next.has(id) ? undefined : ([...next].map((x) => by.get(x)).find((x) => !!x && x.id !== id && sameFolder(e, x)) ?? similarPicked(id, next, catalog));
        if (other) {
          n[id] = other.id;
          asked = true;
        }
        next.add(id);
      } else {
        next.delete(id);
        delete n[id];
      }
    }
    setPicked(next);
    setNotes(n);
    return asked;
  };
  const toggle = (id: string) => pick([id], !picked.has(id));
  const noteFor = (id: string): CatalogEntry | undefined => (notes[id] && picked.has(id) && picked.has(notes[id]) ? by.get(notes[id]) : undefined);
  /** swap: the one picked before goes; cancel: the new tick goes; keep: both stay. */
  const settle = (id: string, how: 'swap' | 'cancel' | 'keep') => {
    const gone = how === 'swap' ? notes[id] : how === 'cancel' ? id : undefined;
    if (gone)
      setPicked((p) => {
        const n = new Set(p);
        n.delete(gone);
        return n;
      });
    setNotes(({ [id]: _gone, ...rest }) => rest);
  };
  /** The picks of a pack or a role that are its own to tick: the essentials have their own card. */
  const own = (picks: readonly string[]) => entriesOf(picks.some((p) => !ESSENTIALS.includes(p)) ? picks.filter((p) => !ESSENTIALS.includes(p)) : picks, catalog).map((e) => e.id);
  const setState = (picks: readonly string[]): boolean | 'mixed' => {
    const st = tickState(picks, picked, catalog);
    return st === 'all' ? true : st === 'some' ? 'mixed' : false;
  };
  const flip = (set: Set<string>, key: string, on = !set.has(key)) => {
    const n = new Set(set);
    if (on) n.add(key);
    else n.delete(key);
    return n;
  };
  const toggleSet = (key: string, picks: readonly string[]) => {
    const on = setState(picks) !== true;
    // A note has to be seen: the card opens when one of its skills does a job that is covered already.
    if (pick(picks, on)) setOpenCards((c) => flip(c, key, true));
  };

  const showDetail = (id: string) => (setDetail(id), setOver('details'));
  const install = (ids = selection, accept?: string[]) => {
    if (!ids.length) return;
    setHideRun(false);
    act({ kind: 'install', ids, scope, inputs, acceptFindings: accept });
  };
  const goTab = (t: Tab) => (setTab(t), setQuery(''));

  const run = a.run && !hideRun ? a.run : undefined;
  if (run) return <RunView s={s} onClose={onClose} onHide={() => (setHideRun(true), setTab('installed'), setOver(undefined))} onRetry={(ids, accept) => install(ids, accept)} />;

  const footer = (review = true) => <Footer count={chosen.length} cost={cost} disabled={!chosen.length || !!missingInput || !!clash} missing={missingInput?.name} clash={clash?.name} scope={scope} setScope={setScope} hasProject={a.hasProject} onInstall={() => install()} onSkip={onClose} onReview={review ? () => setOver('review') : undefined} />;

  if (over === 'details' && detail && by.get(detail)) return <DetailsView s={s} e={by.get(detail)!} on={picked.has(detail)} toggle={() => toggle(detail)} onBack={() => setOver(undefined)} onClose={onClose} />;
  if (over === 'request') return <RequestView onBack={() => setOver(undefined)} onClose={onClose} />;
  if (over === 'safety')
    return (
      <Sheet title="What OpenHub blocks itself" onClose={onClose} onBack={() => setOver(undefined)}>
        <p class="sheet-lede">Skills are advice an agent may or may not follow. These parts of OpenHub work whatever a skill says.</p>
        <SafetyCard s={s} />
        <div class="as-card">
          <div class="as-row">
            <b>Secret check before push</b>
            <span class="spacer" />
            <span class={secretCheck ? 'as-ok' : 'as-warn'}>{secretCheck ? 'On' : 'Off'}</span>
          </div>
          <div class="as-sub">Stops an agent's git push when the outgoing commits hold a key or password. Built into OpenHub; turn it on or off in the essentials on Start here.</div>
        </div>
      </Sheet>
    );
  if (over === 'review')
    return (
      <Sheet title="Read before you install" onClose={onClose} onBack={() => setOver(undefined)}>
        <div class="as-sheet">
          <div class="as-main as-pad">
            <p class="sheet-lede">Each skill's SKILL.md at the pinned commit. MCP servers link to their repository.</p>
            {chosen.map((e) => (
              <div key={e.id} class="as-item">
                <div class="as-item-main">
                  <div class="as-row">
                    <span class="as-item-name">{e.name}</span>
                    <span class="as-pub">{collectionLabel(e)}</span>
                    <span class="spacer" />
                    <button type="button" class="btn small" onClick={() => act({ kind: 'readSkill', id: e.id })}>
                      {e.kind === 'skill' ? 'Read SKILL.md' : 'Open'}
                    </button>
                  </div>
                  {e.note && <div class="as-sub">{e.note}</div>}
                </div>
              </div>
            ))}
          </div>
          {footer(false)}
        </div>
      </Sheet>
    );

  /* ------------------------------------------------------------- one row */

  const row = (e: CatalogEntry, o: { right?: RowRight; top?: boolean; evidence?: boolean; nested?: boolean; plain?: boolean } = {}) => {
    const tool = !selectable(e);
    const installed = installedIds.has(e.id);
    const on = installed || picked.has(e.id) || selection.includes(e.id);
    const warn = warnPill(e);
    const other = noteFor(e.id);
    const right = o.right ?? 'cost';
    return (
      <div class={`as-item ${o.nested ? 'nested' : ''} ${tool ? 'tool' : ''}`} key={e.id} data-entry={e.id}>
        {tool ? <span class="as-box-gap" aria-hidden="true" /> : <Box state={on} disabled={installed} title={installed ? 'Installed already' : undefined} label={`${on ? 'Untick' : 'Tick'} ${e.name}`} onClick={() => toggle(e.id)} />}
        <div class="as-item-main">
          <div class="as-line">
            <button type="button" class="as-name-btn" title="Details" onClick={() => showDetail(e.id)}>
              <Hl text={e.name} q={q} />
            </button>
            {/* In one collection's list the header card names it already. */}
            {(right !== 'installs' || e.kind === 'mcp') && (
              <span class="as-pub">
                {right !== 'installs' && <Hl text={collectionLabel(e)} q={q} />}
                {e.kind === 'mcp' ? `${right !== 'installs' ? ' · ' : ''}MCP server` : ''}
              </span>
            )}
            {isNewEntry(e) && <span class="as-new">New</span>}
            {e.recommended && !o.top && !o.plain && (
              <span class="as-rec">
                <IconStar size={11} />
                Recommended
              </span>
            )}
            {o.top && (
              <span class="as-rec">
                <IconStar size={11} />
                Most used
              </span>
            )}
            {tool && (
              <span class="as-pill" title="A program you set up yourself. OpenHub links to its setup steps and installs nothing.">
                External tool
              </span>
            )}
            {warn && (
              <span class={`as-pill ${warn.tone ?? ''}`} title={warn.title}>
                {warn.label}
              </span>
            )}
            {installed && <span class="as-installed">Installed</span>}
            <span class="as-right">
              {right !== 'cost' && <span class="as-cat">{categoryLabel(e.category)}</span>}
              {right === 'installs' && <span class="as-installs">{e.installs ? e.installs.toLocaleString('en-US') : ''}</span>}
              {tool ? (
                <button type="button" class="link-btn" onClick={() => act({ kind: 'setupSteps', id: e.id })}>
                  Setup steps
                </button>
              ) : (
                right === 'cost' && (
                  <span class="as-cost" title={costLine(e)}>
                    {rowCost(e)}
                  </span>
                )
              )}
            </span>
          </div>
          <div class="as-sub">
            <Hl text={e.description} q={q} />
          </div>
          {o.evidence && e.evidence && <div class={`as-evidence ${e.evidenceTone ?? 'none'}`}>{e.evidence}</div>}
          {on &&
            !installed &&
            e.mcp?.inputs?.map((i) => (
              <label key={i.id} class="as-input">
                <span>{i.label}</span>
                <input type="text" value={inputs[e.id]?.[i.id] ?? ''} placeholder={i.placeholder} onInput={(ev) => setInputs((x) => ({ ...x, [e.id]: { ...x[e.id], [i.id]: (ev.target as HTMLInputElement).value } }))} />
              </label>
            ))}
          {other && (
            <div class="as-note" role="status" data-note={e.id}>
              <div>
                Same job as <b>{other.name}</b> from {collectionLabel(other)}, which you already picked. {sameFolder(e, other) ? `Both install into the folder ${e.name}, so only one of the two can be installed.` : 'Both would load in every session and the agent may follow either.'}
              </div>
              <div class="as-note-actions">
                <button type="button" class="btn small" onClick={() => settle(e.id, 'swap')}>
                  Swap to this one
                </button>
                {sameFolder(e, other) ? (
                  <button type="button" class="btn small" title={`Keep ${other.name} from ${collectionLabel(other)} and untick this one`} onClick={() => settle(e.id, 'cancel')}>
                    Cancel
                  </button>
                ) : (
                  <button type="button" class="btn small" onClick={() => settle(e.id, 'keep')}>
                    Keep both
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  /** A list with the skills that do the same job folded under the recommended one. */
  const folded = (list: CatalogEntry[], o: { evidence?: boolean } = {}) =>
    similarRows(recommendedFirst(list)).map(({ entry, similar }) => {
      const key = `${entry.category}:${entry.similar}`;
      // Open once one of the folded skills is ticked, so a tick is never hidden.
      const open = openSimilar.has(key) || similar.some((x) => picked.has(x.id));
      return (
        <div class="as-fold" key={entry.id}>
          {row(entry, o)}
          {similar.length > 0 && (
            <>
              <button type="button" class="as-similar" aria-expanded={open} data-similar={entry.similar} onClick={() => setOpenSimilar((x) => flip(x, key, !open))}>
                <IconChevron size={11} class={open ? '' : 'as-shut'} />
                {similar.length === 1 ? '1 similar skill' : `${similar.length} similar skills`}
              </button>
              {open && similar.map((x) => row(x, { ...o, nested: true }))}
            </>
          )}
        </div>
      );
    });

  const requestLine = (lead: string, link: string) => (
    <p class="as-request">
      {lead}{' '}
      <button type="button" class="link-btn" onClick={() => setOver('request')}>
        {link}
      </button>
    </p>
  );

  /* ---------------------------------------------------------- the three tabs */

  const typed = filterEntries(catalog, { type });
  const scoped = filterEntries(typed, { collection: collection || undefined });
  const counts = collectionCounts(typed);
  const oneCollection = COLLECTIONS.find((c) => c.id === collection);
  const categories = categoryCounts(scoped).filter((c) => c.count > 0 || c.id in CATEGORY_LABELS);

  const filters = (
    <div class="as-filters">
      {!oneCollection && !q && (
        <span class="as-narrow-only as-catpick">
          <Dropdown name="category" label="Category" anchor="row" value={category} onChange={setCategory} options={[{ value: '', label: 'All', hint: String(scoped.length) }, ...categories.map((c) => ({ value: c.id, label: c.label, hint: String(c.count) }))]} />
        </span>
      )}
      <div class="segmented as-type" role="radiogroup" aria-label="Type">
        {(Object.keys(TYPE_LABELS) as TypeFilter[]).map((t) => (
          <button type="button" role="radio" key={t} aria-checked={type === t} class={type === t ? 'on' : ''} onClick={() => setType(t)}>
            {TYPE_LABELS[t]}
          </button>
        ))}
      </div>
      <Dropdown
        name="collection"
        label="Collection"
        anchor="row"
        value={collection}
        onChange={(v) => (setCollection(v), setCategory(''))}
        options={[
          { value: '', label: collection ? 'All collections' : 'All', hint: String(typed.length) },
          ...counts.collections.map(({ collection: c, count }) => ({ value: c.id, label: c.label, hint: `${c.repo} · ${count}`, isNew: NEW_COLLECTIONS.includes(c.id) })),
          ...(counts.other.count ? [{ value: OTHER_COLLECTION, label: 'Other publishers', hint: `${someNames(counts.other.publishers)} · ${counts.other.count}` }] : []),
        ]}
      />
    </div>
  );

  const results = () => {
    const found = searchEntries(catalog, tab === 'browse' ? { type, collection: collection || undefined, query: q } : { query: q });
    const cats = new Set(found.map((e) => e.category)).size;
    return (
      <div class="as-main as-pad" role="region" aria-label="Search results">
        <div class="as-list-head">
          <span>
            <b>{found.length === 1 ? '1 result' : `${found.length} results`}</b>
            {found.length > 0 && <span class="as-muted"> in {cats === 1 ? '1 category' : `${cats} categories`}</span>}
          </span>
          <span class="spacer" />
          {found.length > 0 && <span class="as-col">category</span>}
        </div>
        {found.map((e) => row(e, { right: 'category', evidence: e.category === 'token-optimization' }))}
        {requestLine(found.length ? 'Not here?' : `Nothing matches "${q}". Not here?`, 'Request a skill')}
      </div>
    );
  };

  const start = () => {
    const essentials = entriesOf(ESSENTIALS, catalog);
    const essCost = selectionCost(entriesOf(withRequires(ESSENTIALS, catalog), catalog));
    const essOpen = openCards.has('essentials');
    // Skills an essential cannot work without are installed with it and counted in the footer: name them here.
    const helpers = entriesOf(withRequires(ESSENTIALS, catalog), catalog)
      .filter((e) => !ESSENTIALS.includes(e.id))
      .map((e) => ({ name: e.name, by: essentials.find((x) => x.requires?.includes(e.id))?.name ?? 'another' }));
    const packCard = (p: { id: string; label: string; picks: string[]; by?: string }) => {
      const items = entriesOf(p.picks, catalog);
      if (!items.length) return null;
      const open = openCards.has(p.id);
      // What the pack itself adds; what one of its skills needs besides (often an essential) shows in the footer.
      const c = selectionCost(items);
      return (
        <section class={`as-pack ${open ? 'open' : ''}`} key={p.id} data-pack={p.id}>
          <div class="as-pack-head">
            <Box state={setState(own(p.picks))} label={`${setState(own(p.picks)) === true ? 'Untick' : 'Tick'} the pack ${p.label}`} onClick={() => toggleSet(p.id, own(p.picks))} />
            <button type="button" class="as-pack-open" aria-expanded={open} onClick={() => setOpenCards((x) => flip(x, p.id))}>
              <span class="as-pack-title">{p.label}</span>
              <IconChevron size={12} class={open ? '' : 'as-shut'} />
              <span class="as-pack-names">{items.map((e) => e.name).join(', ')}</span>
              <span class="as-pack-meta">
                {p.by ? `${p.by} · ` : ''}
                {countWords(c.skills, c.servers)} · ~{kTokens(c.always)} tokens
              </span>
            </button>
          </div>
          {open && <div class="as-pack-items">{items.map((e) => row(e, { right: 'category' }))}</div>}
        </section>
      );
    };
    const rolesOpen = openCards.has('roles');
    return (
      <div class="as-main as-pad" role="tabpanel" id="as-panel-start" aria-labelledby="as-tab-start">
        <section class={`as-pack as-ess ${essOpen ? 'open' : ''}`} data-pack="essentials">
          <div class="as-pack-head">
            <Box state={setState(ESSENTIALS)} label={`${setState(ESSENTIALS) === true ? 'Untick' : 'Tick'} the essentials`} onClick={() => toggleSet('essentials', entriesOf(ESSENTIALS, catalog).map((e) => e.id))} />
            <button type="button" class="as-pack-open" aria-expanded={essOpen} onClick={() => setOpenCards((x) => flip(x, 'essentials'))}>
              <span class="as-pack-title">
                Essentials
                <span class="as-rec">
                  <IconStar size={11} />
                  Recommended for everyone
                </span>
              </span>
              <IconChevron size={12} class={essOpen ? '' : 'as-shut'} />
              <span class="as-pack-names">
                One top pick per everyday job: {essentials.length === 1 ? '1 skill' : `${essentials.length} skills`} across {new Set(essentials.map((e) => e.category)).size} categories, ~{kTokens(essCost.always)} tokens in every session
              </span>
            </button>
          </div>
          {essOpen && (
            <div class="as-pack-items">
              <button type="button" role="switch" aria-checked={secretCheck} class="as-item as-builtin" data-builtin="secretCheck" title={secretCheck ? 'Click to turn it off' : 'Click to turn it on'} onClick={() => setSecretCheck(!secretCheck)}>
                <span class="as-box-gap">
                  <IconShield size={15} class={secretCheck ? 'as-ok' : 'as-muted'} />
                </span>
                <span class="as-item-main">
                  <span class="as-line">
                    <span class="as-item-name">Secret check before push</span>
                    <span class="as-pub">built into OpenHub, not a skill</span>
                    <span class={`as-right as-onoff ${secretCheck ? 'as-ok' : 'as-warn'}`}>{secretCheck ? 'On' : 'Off'}</span>
                  </span>
                  <span class="as-sub">Stops an agent's git push when the outgoing commits hold a key or password</span>
                </span>
              </button>
              {essentials.map((e) => row(e, { right: 'category', plain: true }))}
              {helpers.length > 0 && (
                <p class="as-helpers">
                  Plus {helpers.length === 1 ? '1 helper' : `${helpers.length} helpers`} these need: {helpers.map((h) => `${h.name} (for ${h.by})`).join(', ')}
                </p>
              )}
            </div>
          )}
        </section>
        <div class="as-list-head as-packs-head">
          <span class="as-h">Add a pack</span>
          <span class="spacer" />
          <span class="as-col">Each skill stays in one pack and one category</span>
        </div>
        <div class="as-packs">
          {PACKS.map(packCard)}
          <section class={`as-pack ${rolesOpen ? 'open' : ''}`} data-pack="roles">
            <div class="as-pack-head">
              <span class="as-box-gap">
                <IconUser size={15} class="as-muted" />
              </span>
              <button type="button" class="as-pack-open" aria-expanded={rolesOpen} onClick={() => setOpenCards((x) => flip(x, 'roles'))}>
                <span class="as-pack-title">By role</span>
                <IconChevron size={12} class={rolesOpen ? '' : 'as-shut'} />
                <span class="as-pack-names">{someNames(ROLES.map((r) => r.label), 3)}</span>
                <span class="as-pack-meta">{ROLES.length} role packs</span>
              </button>
            </div>
            {rolesOpen && (
              <div class="as-pack-items as-roles" role="group" aria-label="I work as">
                {ROLES.map((r) => {
                  const items = entriesOf(r.picks, catalog);
                  if (!items.length) return null;
                  const st = setState(own(r.picks));
                  return (
                    <div class="as-item" key={r.id} data-role={r.id}>
                      <Box state={st} label={`${st === true ? 'Untick' : 'Tick'} the picks for ${r.label}`} onClick={() => pick(own(r.picks), st !== true)} />
                      <div class="as-item-main">
                        <div class="as-line">
                          <span class="as-item-name">{r.label}</span>
                          <span class="as-right as-cat">{items.length === 1 ? '1 pick' : `${items.length} picks`}</span>
                        </div>
                        <div class="as-sub">{items.map((e) => e.name).join(', ')}</div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
        {!catalog.length && <p class="sheet-lede">Loading the catalog…</p>}
        <p class="as-links">
          <button type="button" class="link-btn" onClick={() => setOver('safety')}>
            Skills are advice, not a barrier: what OpenHub blocks itself
          </button>
        </p>
      </div>
    );
  };

  const browse = () => {
    if (oneCollection) {
      const list = sortCollection(scoped, sort);
      const top = mostUsed(scoped);
      const licences = [...new Set(scoped.map((e) => shortLicence(e.licence)))];
      return (
        <div class="as-main as-pad" role="tabpanel" id="as-panel-browse" aria-labelledby="as-tab-browse">
          <div class="as-card as-collection" data-collection={oneCollection.id}>
            <div class="as-line">
              <b>{oneCollection.label}</b>
              <span class="as-pub">{[oneCollection.by, licences.length === 1 ? licences[0] : '', oneCollection.repo].filter(Boolean).join(' · ')}</span>
              <span class="as-right">
                <button type="button" class="link-btn" onClick={() => send({ type: 'openExternal', url: `https://github.com/${oneCollection.repo}` })}>
                  Open on GitHub
                </button>
              </span>
            </div>
            <div class="as-sub">
              Every {type === 'mcp' ? 'server' : 'skill'} of this collection that OpenHub lists, most installed first.{oneCollection.note ? ` ${oneCollection.note}` : ''}
            </div>
          </div>
          <div class="as-list-head">
            <b>{countWords(list.filter((e) => e.kind !== 'mcp').length, list.filter((e) => e.kind === 'mcp').length)}</b>
            <Dropdown name="sort" label="Sort" value={sort} onChange={setSort} options={(Object.keys(SORT_LABELS) as CollectionSort[]).map((v) => ({ value: v, label: SORT_LABELS[v] }))} />
            <span class="spacer" />
            <span class="as-col" title={a.installsDate ? `Installs counted by skills.sh on ${a.installsDate}` : 'Installs counted by skills.sh'}>
              installs
            </span>
          </div>
          {list.map((e) => row(e, { right: 'installs', top: sort === 'installs' && e.id === top }))}
          {requestLine('Missing something?', 'Request a skill or MCP server')}
        </div>
      );
    }
    const list = filterEntries(scoped, { category: category || undefined });
    const groups = category ? [{ id: category, label: categoryLabel(category), entries: list }] : byCategory(list);
    return (
      <div class="as-split" role="tabpanel" id="as-panel-browse" aria-labelledby="as-tab-browse">
        <nav class="as-rail" aria-label="Categories">
          {[{ id: '', label: 'All', count: scoped.length }, ...categories].map((c) => (
            <button type="button" key={c.id} class={category === c.id ? 'on' : ''} aria-current={category === c.id ? 'true' : undefined} data-category={c.id || 'all'} onClick={() => setCategory(c.id)}>
              <span>{c.label}</span>
              <span class="as-n">{c.count}</span>
            </button>
          ))}
        </nav>
        <div class="as-main as-pad">
          {groups.map((g, i) => (
            <section class="as-section" key={g.id} data-group={g.id}>
              <div class="as-list-head">
                <span>
                  <b>{g.label}</b> <span class="as-muted">{g.entries.length}</span>
                </span>
                <span class="spacer" />
                {i === 0 && <span class="as-col">tokens in every session</span>}
              </div>
              {g.id === 'token-optimization' && <div class="as-sub as-evidence-head">Each one shows what independent tests found, not the project's own claim.</div>}
              {folded(g.entries, { evidence: g.id === 'token-optimization' })}
            </section>
          ))}
          {!list.length && <p class="sheet-lede">{catalog.length ? 'Nothing here with these filters.' : 'Loading the catalog…'}</p>}
          {requestLine('Missing something?', 'Request a skill or MCP server')}
        </div>
      </div>
    );
  };

  const label: Record<Tab, string> = { start: 'Start here', browse: 'Browse all', installed: 'Installed' };
  const count: Record<Tab, number | undefined> = { start: undefined, browse: catalog.length, installed: a.installed.length };
  const tabKey = (e: KeyboardEvent, t: Tab) => {
    const step = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const next = TABS[(TABS.indexOf(t) + step + TABS.length) % TABS.length];
    goTab(next);
    document.getElementById(`as-tab-${next}`)?.focus();
  };
  const searchLabel = `Search ${catalog.length} skills and MCP servers`;

  return (
    <Sheet title="Set up your agents" onClose={onClose}>
      <div class="as-sheet" data-tab={tab}>
        <div class="as-top">
          <div class="as-tabs" role="tablist" aria-label="Set up your agents">
            {TABS.map((t) => (
              <button type="button" role="tab" key={t} id={`as-tab-${t}`} aria-selected={tab === t} aria-controls={`as-panel-${t}`} tabIndex={tab === t ? 0 : -1} class={tab === t ? 'on' : ''} onClick={() => goTab(t)} onKeyDown={(e) => tabKey(e, t)}>
                {label[t]}
                {count[t] !== undefined && <span class="as-n">{count[t]}</span>}
              </button>
            ))}
          </div>
          <div class="as-searchbox">
            <IconSearch size={14} />
            <input
              type="text"
              role="searchbox"
              placeholder={searchLabel}
              aria-label={searchLabel}
              value={query}
              onInput={(e) => setQuery((e.target as HTMLInputElement).value)}
              onKeyDown={(e) => {
                // Esc empties the box first; a second Esc closes the sheet.
                if (e.key === 'Escape' && query) {
                  e.stopPropagation();
                  setQuery('');
                }
              }}
            />
            {query && (
              <button type="button" class="icon-btn" aria-label="Clear the search" title="Clear" onClick={() => setQuery('')}>
                <IconClose size={12} />
              </button>
            )}
          </div>
          {tab === 'browse' && filters}
        </div>
        {q ? results() : tab === 'start' ? start() : tab === 'browse' ? browse() : <InstalledView s={s} onRequest={() => setOver('request')} />}
        {(q || tab !== 'installed') && footer()}
      </div>
    </Sheet>
  );
}

function Footer({ count, cost, disabled, missing, clash, scope, setScope, hasProject, onInstall, onSkip, onReview }: { count: number; cost: ReturnType<typeof selectionCost>; disabled: boolean; missing?: string; clash?: string; scope: SetupScope; setScope: (s: SetupScope) => void; hasProject: boolean; onInstall: () => void; onSkip: () => void; onReview?: () => void }) {
  return (
    <div class="as-footer">
      <div class="as-foot-top">
        <b>{count} selected</b>
        <span class="spacer" />
        <span class="as-sub" title={`Up to ${kTokens(cost.whenUsed)} when every skill is used`}>
          ~{kTokens(cost.always)} tokens in every session
          {cost.unknownServers > 0 && ` · ${cost.unknownServers === 1 ? '1 server' : `${cost.unknownServers} servers`} measured when added`}
        </span>
        <Meter tokens={cost.always} />
      </div>
      {missing && <div class="as-sub as-warn">Fill in what {missing} needs first.</div>}
      {clash && <div class="as-sub as-warn">Two picked skills are named {clash} and install into the same folder. Untick one of them first.</div>}
      <div class="as-actions">
        <button type="button" class="btn primary" disabled={disabled} onClick={onInstall}>
          Install selected
        </button>
        <button type="button" class="btn" onClick={onSkip}>
          Skip
        </button>
        {onReview && (
          <button type="button" class="link-btn as-review" disabled={!count} title="Each skill's SKILL.md at the pinned commit" onClick={onReview}>
            Read every SKILL.md first
          </button>
        )}
        <span class="spacer" />
        <span class="as-scope">
          <Dropdown
            name="scope"
            label="Install for"
            anchor="right"
            up
            value={scope}
            onChange={setScope}
            options={[
              { value: 'user', label: SCOPE_LABELS.user, hint: '~/.agents/skills', title: 'Every project on this computer' },
              { value: 'project', label: SCOPE_LABELS.project, hint: hasProject ? '.agents/skills' : 'open a folder first', disabled: !hasProject, title: hasProject ? '.agents/skills in this folder' : 'Open a folder first' },
            ]}
          />
        </span>
      </div>
    </div>
  );
}

/* --------------------------------------------------------------- installed */

function InstalledView({ s, onRequest }: { s: ViewState; onRequest: () => void }) {
  const a: AgentSetupView = s.agentSetup;
  const catalog = a.catalog ?? [];
  const by = new Map(catalog.map((e) => [e.id, e]));
  const list = installedByCost(a.installed, catalog);
  const total = installedTotal(a.installed, a.found, catalog);
  const level = budgetLevel(total.tokens);
  const claude = a.engines.some((e) => e.engine === 'claude-code' && e.found);
  const what = [total.skills + total.servers ? `${countWords(total.skills, total.servers)} from OpenHub` : '', total.found ? `${total.found === 1 ? '1 skill' : `${total.found} skills`} found on this computer` : ''].filter(Boolean);
  return (
    <div class="as-main as-pad" role="tabpanel" id="as-panel-installed" aria-labelledby="as-tab-installed">
      <div class={`as-card as-summary ${level}`} data-level={level}>
        <div class="as-foot-top">
          <b>~{kTokens(total.tokens)} tokens before your first message</b>
          <Meter tokens={total.tokens} />
        </div>
        <div class="as-sub">
          {what.length ? `${what.join(' and ')} ${total.skills + total.servers + total.found === 1 ? 'loads' : 'load'} into every session.` : 'Nothing is installed yet, so nothing is added to a session.'}
          {total.unknownServers > 0 && ` ${total.unknownServers === 1 ? 'One server is' : `${total.unknownServers} servers are`} not measured, so the real number is higher.`}
          {level === 'heavy' && ' That is a lot before any work starts: remove what you do not use, and keep one of the skills that do the same job.'}
        </div>
      </div>
      <div class="as-list-head">
        <span>
          <b>Installed</b> <span class="as-muted">sorted by cost</span>
        </span>
        <span class="spacer" />
        <button type="button" class="link-btn" onClick={() => act({ kind: 'openFolder', scope: 'user' })}>
          Open folder
        </button>
        <span class="as-col">every session</span>
      </div>
      {!list.length && <p class="sheet-lede">Nothing installed by OpenHub yet.</p>}
      {list.map(({ item: i, tokens, sameJobAs }) => {
        const e = by.get(i.id);
        return (
          <div class="as-item" key={`${i.id}-${i.scope}`} data-installed={i.id}>
            <div class="as-item-main">
              <div class="as-line">
                <span class="as-item-name">{i.name}</span>
                <span class="as-pub">
                  {(e && collectionLabel(e)) || i.publisher}
                  {i.kind === 'mcp' ? ' · MCP server' : ''}
                  {i.scope === 'project' ? ' · this project' : ''}
                </span>
                <span class="as-right">
                  <span class="as-cost" title={tokens === undefined ? 'Not measured: every tool it offers is sent in every session' : 'Tokens in every session'}>
                    {tokens === undefined ? 'not measured' : `~${kTokens(tokens)}`}
                  </span>
                  {i.update && (
                    <button type="button" class="btn small" title="A newer, reviewed version ships with this OpenHub" onClick={() => act({ kind: 'update', id: i.id, scope: i.scope })}>
                      Update
                    </button>
                  )}
                  {i.folder && (
                    <button type="button" class="btn small quiet" onClick={() => act({ kind: 'readSkill', id: i.id })}>
                      Show
                    </button>
                  )}
                  <button type="button" class="btn small" onClick={() => act({ kind: 'remove', id: i.id, scope: i.scope })}>
                    Remove
                  </button>
                </span>
              </div>
              {i.update && <div class="as-sub as-warn">Update · reviewed</div>}
              {sameJobAs && <div class="as-sub as-warn">Same job as {sameJobAs}, which is also installed</div>}
              <Engines list={i.engines} extra={i.kind === 'skill' && claude && !i.engines.includes('claude-code') ? <span class="as-warn as-noDot">not in Claude Code</span> : undefined} />
              {i.problem && <div class="as-sub as-warn">{i.problem}</div>}
            </div>
          </div>
        );
      })}
      {a.found.length > 0 && (
        <div class="as-list-head as-found-head">
          <span>
            <b>Found on this computer</b> <span class="as-muted">{a.found.length}, not managed by OpenHub</span>
          </span>
        </div>
      )}
      {a.found.map((f) => (
        <div class="as-item" key={f.folder} data-found={f.name}>
          <div class="as-item-main">
            <div class="as-line">
              <span class="as-item-name">{f.name}</span>
              <span class="as-pub">{f.where}</span>
              <span class="as-right">
                <span class="as-cost" title="Tokens in every session">
                  ~{SKILL_LISTING_TOKENS}
                </span>
                {f.canLinkClaude ? (
                  <button type="button" class="btn small" onClick={() => act({ kind: 'linkClaude', folder: f.folder })}>
                    Link to Claude Code
                  </button>
                ) : (
                  <button type="button" class="btn small quiet" onClick={() => act({ kind: 'openFolder', folder: f.folder })}>
                    Show
                  </button>
                )}
              </span>
            </div>
            <Engines list={f.engines} extra={f.canLinkClaude ? <span class="as-warn as-noDot">not in Claude Code</span> : undefined} />
          </div>
        </div>
      ))}
      <p class="as-caveat">OpenHub never changes or removes skills it did not install. Databricks' skills update with databricks aitools update.</p>
      <p class="as-request">
        Missing something?{' '}
        <button type="button" class="link-btn" onClick={onRequest}>
          Request a skill or MCP server
        </button>
      </p>
    </div>
  );
}

/* ----------------------------------------------------------------- details */

const NEED_TOOL: [RegExp, string[]][] = [
  [/^node/, ['node']],
  [/^git$/, ['git']],
  [/^python/, ['python3', 'python']],
  [/\buv\b/, ['uv']],
  [/^gh\b/, ['gh']],
  [/databricks CLI/i, ['databricks']],
  [/ggshield/, ['ggshield']],
  [/LibreOffice/, ['soffice']],
  [/pandoc/, ['pandoc']],
];

function needState(need: string, tools: Record<string, boolean>): boolean | undefined {
  const hit = NEED_TOOL.find(([re]) => re.test(need));
  if (!hit) return undefined;
  return hit[1].some((t) => tools[t]);
}

function worksIn(e: CatalogEntry, engines: EngineReach[]): { engine: EngineId; text: string }[] {
  return engines.map((x) => {
    if (e.kind === 'mcp') return { engine: x.engine, text: x.engine === 'direct' || x.engine === 'vscode-lm' ? 'through OpenHub' : 'added to its configuration' };
    if (e.install === 'databricks-cli') return { engine: x.engine, text: x.engine === 'direct' || x.engine === 'vscode-lm' ? 'loaded by OpenHub' : 'written by the Databricks CLI' };
    return { engine: x.engine, text: (e.flags?.includes('subAgents') && (x.engine === 'direct' || x.engine === 'vscode-lm') ? 'no sub-agents: partly' : ENGINE_SKILLS[x.engine]) + (x.found ? '' : ' · not installed') };
  });
}

function DetailsView({ s, e, on, toggle, onBack, onClose }: { s: ViewState; e: CatalogEntry; on: boolean; toggle: () => void; onBack: () => void; onClose: () => void }) {
  const a = s.agentSetup;
  const src = e.source;
  const sizeKb = src.bytes ? (src.bytes > 1024 * 1024 ? `${(src.bytes / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(src.bytes / 1024))} KB`) : undefined;
  const engines = a.engines.length ? a.engines : (['opencode', 'claude-code', 'codex', 'vscode-lm', 'direct'] as EngineId[]).map((engine) => ({ engine, found: true }));
  return (
    <Sheet title={`${e.publisher} ${e.name}`} onClose={onClose} onBack={onBack}>
      <div class="as-meta">
        <Pills e={e} />
      </div>
      <p class="as-desc">{e.description}.</p>
      {e.evidence && <div class={`as-evidence ${e.evidenceTone ?? 'none'}`}>{e.evidence}</div>}
      {e.note && (
        <div class="as-findings">
          <b>Before you add it</b>
          <br />
          {e.note}
        </div>
      )}
      <div class="as-h">Source</div>
      <dl class="as-dl">
        <dt>Publisher</dt>
        <dd>{e.publisher}</dd>
        {src.repo && (
          <>
            <dt>Repository</dt>
            <dd>
              <code>{src.repo}</code>
            </dd>
          </>
        )}
        {src.path && (
          <>
            <dt>Folder</dt>
            <dd>
              <code>{src.path}</code>
            </dd>
          </>
        )}
        <dt>Licence</dt>
        <dd>{e.licence}</dd>
        {src.commit && (
          <>
            <dt>Pinned to</dt>
            <dd>
              {src.date} · <code>{src.commit.slice(0, 7)}</code>
            </dd>
          </>
        )}
      </dl>
      {e.mcp && (
        <>
          <div class="as-h">How it is added</div>
          <div class="as-sub">
            <code>{e.mcp.transport === 'http' ? e.mcp.url : [e.mcp.command, ...(e.mcp.args ?? [])].join(' ')}</code>
            {e.mcp.headers && Object.entries(e.mcp.headers).map(([k, v]) => <div key={k}>Header {k}: {v}</div>)}
            <div>For all your projects, in every engine you have. {e.mcp.signIn === 'oauth' ? 'Each engine signs in on first use.' : e.mcp.signIn === 'env' ? `Reads ${e.mcp.envVars?.join(', ')} from your environment; OpenHub never stores it.` : 'No sign-in needed.'}</div>
          </div>
        </>
      )}
      {(e.needs?.length ?? 0) > 0 && (
        <>
          <div class="as-h">What it needs</div>
          <ul class="as-needs">
            {e.needs!.map((n) => {
              const st = needState(n, a.tools);
              return (
                <li key={n}>
                  {n}
                  {st === true && <span class="as-ok"> · found</span>}
                  {st === false && <span class="as-warn"> · not found</span>}
                </li>
              );
            })}
          </ul>
        </>
      )}
      {e.kind === 'tool' && (
        <>
          <div class="as-h">How it is set up</div>
          <div class="as-sub">You install it yourself from its own page. OpenHub installs nothing for it and it cannot be ticked.</div>
        </>
      )}
      {e.kind === 'skill' && !e.install && (
        <>
          <div class="as-h">Files</div>
          <div class="as-sub">
            {src.files} {src.files === 1 ? 'file' : 'files'}
            {sizeKb ? `, ${sizeKb}` : ''}, licence files included. Copied into {scopeFolder('user')} (or .agents/skills for this project). OpenHub runs nothing on install.
          </div>
          <div class="as-h">Checks on install</div>
          <div class="as-sub">
            Matches the pinned checksum · secret check over every file · command guard over its scripts and shell examples.{' '}
            {src.findings ? `${src.findings === 1 ? '1 line is' : `${src.findings} lines are`} flagged in this version; a maintainer read ${src.findings === 1 ? 'it' : 'them'} when it was pinned (they are usually examples in its reference files). Anything more holds it back for you to read.` : 'Nothing is flagged in this version; anything found at install holds it back for you to read.'}
          </div>
        </>
      )}
      {e.kind !== 'tool' && (
        <>
          <div class="as-h">Context cost</div>
          <div class="as-sub">{e.kind === 'mcp' ? (e.mcp?.tokens ? `About ${kTokens(e.mcp.tokens)} tokens in every session (${e.mcp.tools} tools).` : e.mcp?.costNote ? `${e.mcp.costNote}.` : 'Every tool it offers is sent to the model in every session. OpenHub counts them once it is added.') : `About 100 tokens in every session (its name and description). About ${kTokens(e.tokens ?? 0)} when an agent uses it.`}</div>
          <div class="as-h">Works in</div>
          <ul class="as-works">
            {worksIn(e, engines).map((w) => (
              <li key={w.engine} style={{ '--c': engineBrand(w.engine).color }}>
                <span>{ENGINE_LABELS[w.engine]}</span> · {w.text}
              </li>
            ))}
          </ul>
        </>
      )}
      <div class="as-actions">
        {e.kind === 'tool' ? (
          <button type="button" class="btn primary" onClick={() => act({ kind: 'setupSteps', id: e.id })}>
            Setup steps
          </button>
        ) : (
          <>
            <button type="button" class="btn primary" onClick={toggle}>
              {on ? 'Remove from selection' : 'Add to selection'}
            </button>
            <button type="button" class="btn" onClick={() => act({ kind: 'readSkill', id: e.id })}>
              {e.kind === 'skill' ? 'Read SKILL.md' : 'Open on GitHub'}
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

/* ----------------------------------------------------- progress and result */

function RunView({ s, onClose, onHide, onRetry }: { s: ViewState; onClose: () => void; onHide: () => void; onRetry: (ids: string[], accept: string[]) => void }) {
  const run = s.agentSetup.run!;
  const done = run.rows.filter((r) => r.state !== 'waiting' && r.state !== 'running').length;
  const r = run.result;
  if (!run.done || !r)
    return (
      <Sheet title="Setting up your agents" onClose={onClose}>
        <p class="sheet-lede">
          Installing {run.rows.length} for {run.scope === 'user' ? 'all your projects' : 'this project'}. You can keep chatting; this panel can close.
        </p>
        <div class="as-bar" role="progressbar" aria-valuemin={0} aria-valuemax={run.rows.length} aria-valuenow={done}>
          <span style={{ width: `${Math.round((done / Math.max(1, run.rows.length)) * 100)}%` }} />
        </div>
        <Rows s={s} />
      </Sheet>
    );
  const held = [...new Set((run.findings ?? []).map((f) => f.id))];
  return (
    <Sheet title={r.failed && !r.skills && !r.servers ? 'Nothing was installed' : 'Your agents are set up'} onClose={onClose}>
      <div class={`as-card ${r.skills + r.servers ? 'good' : ''}`}>
        <div class="as-card-title">
          {r.skills + r.servers > 0 ? <IconCheck size={13} /> : <IconWarn size={13} />}
          {[r.skills ? `${r.skills === 1 ? '1 skill' : `${r.skills} skills`}` : '', r.servers ? `${r.servers === 1 ? '1 MCP server' : `${r.servers} MCP servers`}` : ''].filter(Boolean).join(' and ') || 'Nothing'} installed
          {r.failed > 0 && <span class="as-warn"> · {r.failed} not</span>}
        </div>
        <div class="as-sub">
          Skills in <code>{r.folder}</code>, for {run.scope === 'user' ? 'all your projects' : 'this project'}. MCP servers for all projects. New sessions pick them up.
        </div>
      </div>
      <Rows s={s} />
      <div class="as-h">Your engines</div>
      <ul class="as-works">
        {r.engines.map((x) => (
          <li key={x.engine} style={{ '--c': engineBrand(x.engine).color }}>
            <span>{ENGINE_LABELS[x.engine]}</span> · <span class={x.text.startsWith('not set up') ? 'as-muted' : 'as-ok'}>{x.text}</span>
          </li>
        ))}
      </ul>
      {r.needs.length > 0 && <div class="as-h">Needs you</div>}
      {r.needs.map((n) => (
        <div key={n.id} class="as-card">
          <div class="as-row">
            <b>{n.title}</b>
          </div>
          <div class="as-sub">{n.text}</div>
          {n.id === 'findings' && (
            <ul class="as-findings-list">
              {(run.findings ?? []).slice(0, 12).map((f, i) => (
                <li key={i}>
                  <b>{f.id}</b> <code>{f.file}:{f.line}</code> {f.what}
                </li>
              ))}
            </ul>
          )}
          <div class="as-actions">
            {n.id === 'findings' && (
              <button type="button" class="btn small" onClick={() => onRetry(held, held)}>
                Install anyway
              </button>
            )}
            {n.command && (
              <button type="button" class="btn small" onClick={() => act({ kind: 'runCommand', id: n.id })}>
                Run in terminal
              </button>
            )}
            {n.link && (
              <button type="button" class="btn small" onClick={() => act({ kind: 'runCommand', id: n.id })}>
                Open instructions
              </button>
            )}
          </div>
        </div>
      ))}
      <div class="as-actions">
        <button type="button" class="btn primary" onClick={() => (act({ kind: 'dismissRun' }), onClose())}>
          Done
        </button>
        <span class="spacer" />
        <button type="button" class="link-btn" onClick={() => (act({ kind: 'dismissRun' }), onHide())}>
          Manage skills and MCP
        </button>
      </div>
    </Sheet>
  );
}

function Rows({ s }: { s: ViewState }) {
  return (
    <div class="as-rows">
      {s.agentSetup.run!.rows.map((r) => (
        <div key={r.id} class={`as-progress ${r.state}`} data-row={r.id}>
          {r.state === 'running' ? <span class="as-spin" aria-label="Working" /> : r.state === 'done' ? <span class="as-ok">✓</span> : r.state === 'waiting' ? <span class="as-muted">·</span> : <span class="as-warn">!</span>}
          <span class="as-progress-name">{r.name}</span>
          <span class="as-sub">{r.note}</span>
        </div>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------- request */

function RequestView({ onBack, onClose }: { onBack: () => void; onClose: () => void }) {
  const [f, setF] = useState({ name: '', link: '', purpose: '', engines: '' });
  const field = (k: keyof typeof f, label: string, placeholder: string, area = false) => (
    <label class="as-field">
      <span>{label}</span>
      {area ? <textarea rows={3} value={f[k]} placeholder={placeholder} onInput={(e) => setF({ ...f, [k]: (e.target as HTMLTextAreaElement).value })} /> : <input type="text" value={f[k]} placeholder={placeholder} onInput={(e) => setF({ ...f, [k]: (e.target as HTMLInputElement).value })} />}
    </label>
  );
  return (
    <Sheet title="Request a skill or MCP server" onClose={onClose} onBack={onBack}>
      <p class="sheet-lede">Tell the maintainers what is missing. Each request is checked (licence, SKILL.md, scripts) before it is pinned in a release.</p>
      {field('name', 'Name', 'e.g. kubernetes-troubleshooting')}
      {field('link', 'Link to the repository or docs', 'https://github.com/…')}
      {field('purpose', 'What it is for', 'What would your agents do with it?', true)}
      {field('engines', 'Which engines', 'opencode, Claude Code, Codex, Copilot, your own endpoint')}
      <div class="as-actions">
        <button type="button" class="btn primary" disabled={!f.name.trim()} onClick={() => act({ kind: 'request', ...f })}>
          Open the request on GitHub
        </button>
      </div>
      <p class="as-caveat">OpenHub sends nothing itself: this opens a pre-filled issue in your browser, which you can edit before you submit it.</p>
    </Sheet>
  );
}
