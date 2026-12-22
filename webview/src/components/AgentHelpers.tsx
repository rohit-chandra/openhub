import { useEffect, useState } from 'preact/hooks';
import type { AgentNote } from '../../../src/shared/agentNote';
import type { AidSwitch, AidsAction } from '../../../src/shared/aids';
import { effortLabel } from '../../../src/shared/effort';
import { mixLevels } from '../../../src/shared/effortMix';
import { CARD_MAX_WORDS, cardText, checkable } from '../../../src/shared/projectCard';
import type { CardLine } from '../../../src/shared/projectCard';
import type { ViewState } from '../../../src/shared/protocol';
import type { ModelInfo } from '../../../src/shared/types';
import { IconCheck, IconChevron, IconClose } from '../icons';
import { send, store } from '../store';
import { NewTag, seenFeature } from './NewTag';
import { Sheet } from './Panels';
import '../styles/replyTools.css';
import '../styles/agentHelpers.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** A message OpenHub sent to the agent itself: one line, with what the agent was told behind it. */
export function NoteLine({ id, note }: { id: string; note: AgentNote }) {
  const pick = () => {
    const c = store.state.aids.check;
    return c?.status === 'clear' && c.sessionId === store.state.sessionId && c.note.endsWith(note.title);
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
            <IconCheck size={11} /> No problems left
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
  useEffect(() => store.subscribe(() => setC(pick())), []);
  if (!c) return null;
  return (
    <section class="tool-card" aria-label="The agent may be going in circles" data-circle={c.told ? 'told' : 'seen'}>
      <div class="tool-head">
        <strong>{c.title}</strong>
        <button type="button" class="icon-btn" aria-label="Close" title="Close, and do not say this again in this reply" onClick={() => act({ kind: 'circleCarryOn' })}>
          <IconClose size={12} />
        </button>
      </div>
      <code class="circle-what">{c.detail}</code>
      <div class="tool-sub">{c.told ? 'Asked the agent to question its first idea before another fix.' : 'It may be chasing the wrong idea.'}</div>
      <div class="tool-actions">
        <button type="button" class="btn small" title="Stops the reply and asks the agent what it tried and what else could be the cause" onClick={() => act({ kind: 'circleDiscuss' })}>
          Stop and discuss
        </button>
        <button type="button" class="btn small quiet" onClick={() => act({ kind: 'circleCarryOn' })}>
          Carry on
        </button>
      </div>
    </section>
  );
}

const SWITCHES: { name: AidSwitch; label: string; hint: string }[] = [
  { name: 'editorChecks', label: 'Check edits in the editor', hint: 'New errors VS Code sees go to the agent' },
  { name: 'reviewer', label: 'Review larger changes', hint: 'From 3 files or 80 lines, on a low-cost model' },
  { name: 'circles', label: 'Notice going in circles', hint: 'The same failure again and again' },
  { name: 'code', label: 'Find and rename like an editor', hint: 'Two tools from your language extensions' },
  { name: 'app', label: 'Let agents see your app', hint: 'A picture and the errors of a local page, without your sign-ins' },
];

function Switch({ on, label, onClick }: { on: boolean; label: string; onClick: () => void }) {
  return (
    <button type="button" role="switch" class={`switch ${on ? 'on' : ''}`} aria-checked={on} aria-label={label} onClick={onClick}>
      <span class="knob" />
    </button>
  );
}

/** "Agent helpers": the switches, and the project card. */
export function AgentHelpersSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const a = s.aids;
  return (
    <Sheet title="Agent helpers" onClose={onClose}>
      <ul class="list helper-list">
        {SWITCHES.map((x) => (
          <li class="helper-row" key={x.name} data-helper={x.name}>
            <div>
              {x.label}
              <span class="tool-sub">{x.name === 'app' && a.on.app && a.appWhy ? a.appWhy : x.hint}</span>
            </div>
            <Switch on={a.on[x.name]} label={x.label} onClick={() => act({ kind: 'switch', name: x.name, on: !a.on[x.name] })} />
          </li>
        ))}
      </ul>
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
  return (
    <section class="project-card" aria-label="Project card">
      <div class="helper-row">
        <div>
          Project card
          <span class="tool-sub">How to run it and what lives where, sent with every new chat</span>
        </div>
        <Switch on={s.aids.on.card} label="Send the project card" onClick={() => act({ kind: 'switch', name: 'card', on: !s.aids.on.card })} />
      </div>
      {!card && !busy && (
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
      {error && <div class="tool-sub warn">{error}</div>}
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

