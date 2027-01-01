import { useEffect, useState } from 'preact/hooks';
import type { AgentNote } from '../../../src/shared/agentNote';
import type { AidSwitch, AidsAction } from '../../../src/shared/aids';
import { effortLabel } from '../../../src/shared/effort';
import { mixLevels } from '../../../src/shared/effortMix';
import { CARD_MAX_WORDS, cardText, checkable } from '../../../src/shared/projectCard';
import type { CardLine } from '../../../src/shared/projectCard';
import type { NewFeature } from '../../../src/shared/newFeatures';
import type { ViewState } from '../../../src/shared/protocol';
import type { ModelInfo } from '../../../src/shared/types';
import { weakBack } from '../../../src/shared/weakened';
import { IconCheck, IconChevron } from '../icons';
import { send, store } from '../store';
import { LessonsList } from './Lessons';
import { NewTag, seenFeature } from './NewTag';
import { Sheet } from './Panels';
import { SkillsList } from './SkillOffer';
import { SmallCard } from './SmallCard';
import type { SmallCardProps } from './SmallCard';
import { withOffer } from './Stronger';
import { Switch } from './Switch';
import { WorkRow } from './WorkCheck';
import '../styles/replyTools.css';
import '../styles/agentHelpers.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** A message OpenHub sent to the agent itself: one line, with what the agent was told behind it. */
export function NoteLine({ id, note }: { id: string; note: AgentNote }) {
  const pick = () => {
    const { check: c, weak: w } = store.state.aids;
    if (w?.asked?.done && w.sessionId === store.state.sessionId && w.asked.note === note.title) return weakBack(w.asked.checks);
    return c?.status === 'clear' && c.sessionId === store.state.sessionId && c.note.endsWith(note.title) ? 'No problems left' : undefined;
  };
  const [clear, setClear] = useState(pick);
  useEffect(() => store.subscribe(() => setClear(pick())), [note.title]);
  return (
    <details class="msg oh-note" data-message-id={id}>
      <summary title="OpenHub sent this to the agent. Click to see what it was told.">
        <IconChevron size={11} class="oh-note-chev" />
        <span>{note.title}</span>
        {clear && (
          <span class="oh-note-clear">
            <IconCheck size={11} /> {clear}
          </span>
        )}
      </summary>
      <div class="oh-note-body">{note.body}</div>
    </details>
  );
}

/** The agent goes in circles: what repeats, and whether to step in. */
export function CircleCard() {
  const pick = () => {
    const c = store.state.aids.circle;
    return c && c.engine === store.state.engine && c.sessionId === store.state.sessionId ? c : undefined;
  };
  const [c, setC] = useState(pick);
  const [busy, setBusy] = useState(store.state.activity !== 'idle');
  // The card with a stronger model goes by the chosen model too.
  const [, setModel] = useState(store.state.model);
  useEffect(() => store.subscribe(() => (setC(pick()), setBusy(store.state.activity !== 'idle'), setModel(store.state.model))), []);
  if (!c) return null;
  const carryOn = { label: 'Carry on', on: () => act({ kind: 'circleCarryOn' }) };
  const discuss = { title: 'Stops the reply and asks the agent what it tried and what else could be the cause', on: () => act({ kind: 'circleDiscuss' }) };
  const why = c.told ? 'It may be chasing the wrong idea. OpenHub asked it to question its first idea before another fix.' : 'It may be chasing the wrong idea.';
  const card: SmallCardProps = {
    notice: 'warn',
    label: 'The agent may be going in circles',
    tone: 'warn',
    data: { 'data-circle': c.told ? 'told' : 'seen' },
    title: c.title,
    code: c.detail,
    primary: { label: 'Discuss', soft: true, ...discuss },
    links: [carryOn],
    detail: why,
    close: { title: 'Close, and do not say this again in this reply', on: carryOn.on },
  };
  // The reply may have ended meanwhile: then there is nothing to stop or to carry on.
  const links = busy ? [{ label: 'Stop and discuss', ...discuss }, carryOn] : [{ label: 'Discuss', ...discuss }];
  return <SmallCard {...withOffer(card, c.offer, links, <><code>{c.detail}</code> {why}</>)} />;
}

const SWITCHES: { name: AidSwitch; label: string; hint: string; tag?: NewFeature }[] = [
  { name: 'editorChecks', label: 'Check edits in the editor', hint: 'New errors VS Code sees go to the agent' },
  { name: 'reviewer', label: 'Review larger changes', hint: 'From 3 files or 80 lines, on a low-cost model' },
  { name: 'circles', label: 'Notice going in circles', hint: 'The same failure again and again' },
  { name: 'weakened', label: 'Notice weakened checks', hint: 'Skipped tests, lint rules switched off, looser settings', tag: 'weakenedChecks' },
  { name: 'claims', label: 'Check what the agent claims', hint: 'It says tests pass, and none ran', tag: 'claims' },
  { name: 'code', label: 'Find and rename like an editor', hint: 'Two tools from your language extensions' },
  { name: 'app', label: 'Let agents see your app', hint: 'A picture and the errors of a local page, without your sign-ins' },
  { name: 'openhub', label: 'Change OpenHub by asking', hint: 'Settings, model and memory. What matters waits for your click', tag: 'askOpenHub' },
];

/** "Agent helpers": the switches, the memory and the project card. */
export function AgentHelpersSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const a = s.aids;
  // Seen once the sheet closes: its rows are read, not clicked.
  useEffect(() => () => (['checkWork', 'skillSuggestions', 'memory', 'weakenedChecks', 'askOpenHub', 'codeRules', 'learn', 'claims'] as const).forEach((id) => seenFeature(id, store.state.newFeatures)), []);
  return (
    <Sheet title="Agent helpers" onClose={onClose}>
      <ul class="list helper-list">
        <WorkRow s={s} />
        {SWITCHES.map((x) => (
          <li class="helper-row" key={x.name} data-helper={x.name}>
            <div>
              {x.label} {x.tag && <NewTag id={x.tag} />}
              <span class="tool-sub">{x.name === 'app' && a.on.app && a.appWhy ? a.appWhy : x.hint}</span>
            </div>
            <Switch on={a.on[x.name]} label={x.label} onClick={() => act({ kind: 'switch', name: x.name, on: !a.on[x.name] })} />
          </li>
        ))}
      </ul>
      <SkillsList s={s} />
      <LessonsList s={s} />
      <Card s={s} />
      {s.engine === 'opencode' && <p class="sheet-foot">opencode reads its tools when it starts: a tool switched here changes there after a restart.</p>}
    </Sheet>
  );
}

const SAID: Record<NonNullable<CardLine['check']>, string> = { works: 'works', failed: 'failed', gone: 'no longer true', running: 'running' };

function Card({ s }: { s: ViewState }) {
  const { card, busy, error } = s.aids.project;
  const [draft, setDraft] = useState<string>();
  const [seen, setSeen] = useState(card);
  // The card changed underneath (written again, checked): the draft of the old one goes.
  if (seen !== card) {
    setSeen(card);
    if (draft !== undefined && !busy) setDraft(undefined);
  }
  const gone = card?.lines.filter((l) => l.check === 'gone').length ?? 0;
  const tryable = card?.lines.some(checkable);
  /** Without it there is nothing to write a card from. */
  const needs = !s.folder ? 'folder' : !s.trusted ? 'trust' : undefined;
  return (
    <section class="project-card" aria-label="Project card">
      <div class="helper-row">
        <div>
          Project card
          <span class="tool-sub">How to run it and what lives where, sent with every new chat</span>
        </div>
        <Switch on={s.aids.on.card} label="Send the project card" onClick={() => act({ kind: 'switch', name: 'card', on: !s.aids.on.card })} />
      </div>
      {!card && !busy && needs && (
        <div class="tool-actions">
          <button type="button" class="btn small primary" onClick={() => send({ type: 'hostPage', page: needs })}>
            {needs === 'folder' ? 'Open folder' : 'Trust folder'}
          </button>
          <span class="tool-sub">{needs === 'folder' ? 'No folder is open. The card is kept for each project.' : 'This folder is not trusted yet. The card is written from its files.'}</span>
        </div>
      )}
      {!card && !busy && !needs && (
        <div class="tool-actions">
          <button type="button" class="btn small" onClick={() => act({ kind: 'cardWrite' })}>
            Write the card
          </button>
          <span class="tool-sub">Reads the project's scripts and file names, and asks a low-cost model once.</span>
        </div>
      )}
      {busy === 'writing' && (
        <div class="tool-head">
          <span class="spinner" />
          <span>Reading the project…</span>
          <span class="spacer" />
          <button type="button" class="btn small quiet" onClick={() => act({ kind: 'cardStop' })}>
            Stop
          </button>
        </div>
      )}
      {error && (card || !needs) && <div class="tool-sub warn">{error}</div>}
      {card && busy !== 'writing' && (
        <div class="tool-card">
          <strong>{card.name}</strong>
          {draft === undefined ? (
            <dl class="card-lines">
              {card.lines.map((l, i) => (
                <div class={`card-line ${l.check ?? ''}`} key={i}>
                  <dt>{l.label}</dt>
                  <dd>
                    <code>{l.value}</code>
                    {l.check && (
                      <span class="tool-sub" title={l.said}>
                        {l.check === 'running' && <span class="spinner small" />} {SAID[l.check]}
                        {l.said ? `, ${l.said}` : ''}
                      </span>
                    )}
                  </dd>
                </div>
              ))}
            </dl>
          ) : (
            <>
              <textarea class="card-edit" aria-label="Project card, one line each as Label: value" rows={Math.min(14, draft.split('\n').length + 2)} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} />
              <div class="tool-sub">One line each: Label: value. Up to {CARD_MAX_WORDS} words are kept.</div>
            </>
          )}
          {gone > 0 && draft === undefined && <div class="tool-sub warn">{gone === 1 ? 'One line is' : `${gone} lines are`} no longer true and not sent. Edit the card, or write it again.</div>}
          <div class="tool-actions">
            {draft !== undefined ? (
              <>
                <button type="button" class="btn small primary" onClick={() => (act({ kind: 'cardSave', text: draft }), setDraft(undefined))}>
                  Save
                </button>
                <button type="button" class="btn small quiet" onClick={() => setDraft(undefined)}>
                  Cancel
                </button>
              </>
            ) : busy === 'checking' ? (
              <button type="button" class="btn small" onClick={() => act({ kind: 'cardStop' })}>
                Stop
              </button>
            ) : (
              <>
                <button type="button" class="btn small" onClick={() => setDraft(cardText(card))}>
                  Edit
                </button>
                {tryable && (
                  <button type="button" class="btn small" title="Runs the test, build and lint commands on this computer. You see them first." onClick={() => act({ kind: 'cardCheck' })}>
                    {card.checkedAt ? 'Check again' : 'Check by running'}
                  </button>
                )}
                <button type="button" class="btn small quiet" onClick={() => act({ kind: 'cardWrite' })}>
                  Write again
                </button>
                <button type="button" class="btn small quiet" onClick={() => act({ kind: 'cardRemove' })}>
                  Remove
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

const DEPTH: Record<string, number> = { low: 30, medium: 45, high: 80, xhigh: 100 };

/** Under the effort slider: high effort for the plan and the check, less in between. */
export function EffortMix({ s, model }: { s: ViewState; model: ModelInfo | undefined }) {
  const levels = mixLevels(model);
  if (!levels) return null;
  const on = s.aids.mix;
  const steps = [
    ['Plan', levels.plan],
    ['Build', levels.build],
    ['Check', levels.check],
  ] as const;
  return (
    <div class="effort-mix">
      <button
        type="button"
        role="switch"
        aria-checked={on}
        data-nav
        class="effort-mix-switch"
        title="A message becomes up to three turns: a plan, the work, and a check of the result. A question that changes no files stays one turn."
        onClick={() => {
          seenFeature('effortMix', s.newFeatures);
          act({ kind: 'mix', on: !on });
        }}
      >
        <span>
          Think hard, then work fast <NewTag id="effortMix" />
        </span>
        <span class={`switch-mark ${on ? 'on' : ''}`} aria-hidden="true" />
      </button>
      {on && (
        <div class="mix-steps">
          {steps.map(([name, level]) => (
            <div key={name}>
              <span>{name}</span>
              <span class="tool-sub">{effortLabel(level)}</span>
              <i style={{ width: `${DEPTH[level] ?? 60}%` }} aria-hidden="true" />
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

