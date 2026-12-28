import { Spoken } from './Say';
import { useEffect, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import type { ViewState } from '../../../src/shared/protocol';
import { NAME_CHARS, STEPS_CHARS, WHEN_CHARS, offerLabel, skillSlug } from '../../../src/shared/skillOffers';
import type { FitsOffer, OwnSkillView, RepeatOffer, SkillDraft, SkillsState, TaskView } from '../../../src/shared/skillOffers';
import { shortDate } from '../format';
import { IconPencil, IconTrash } from '../icons';
import { send, store } from '../store';
import { NewTag } from './NewTag';
import { Sheet } from './Panels';
import { SkillVersions } from './Learning';
import { SmallCard } from './SmallCard';
import { Switch } from './Switch';
import '../styles/skillOffer.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** "Today", "Wed", "Dec 3". */
function dayWord(at: number, now = Date.now()): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(at)) / 86_400_000);
  return days <= 0 ? 'Today' : days < 7 ? new Date(at).toLocaleDateString('en-US', { weekday: 'short' }) : shortDate(at);
}

/** After a reply: a checked skill for it, a task asked for again, or what was just installed. One line over the message box. */
export function SkillLine() {
  const pick = () => {
    const s = store.state;
    const k = s.aids.skills;
    const here = <T extends { engine: string; sessionId: string }>(x: T | undefined) => (x && x.engine === s.engine && x.sessionId === s.sessionId ? x : undefined);
    return { offer: here(k.offer), done: here(k.done), installing: k.installing, error: k.error };
  };
  const [v, setV] = useState(pick);
  useEffect(
    () =>
      store.subscribe(() =>
        setV((was) => {
          const now = pick();
          return (Object.keys(now) as (keyof typeof now)[]).every((k) => now[k] === was[k]) ? was : now;
        }),
      ),
    [],
  );
  if (v.offer) return v.offer.kind === 'fits' ? <Fits key={v.offer.id} o={v.offer} {...v} /> : <Repeat key={v.offer.key} o={v.offer} error={v.error} />;
  if (v.done) return <Done key={v.done.id} d={v.done} />;
  return null;
}

const later = { title: 'Skip for now', on: () => act({ kind: 'skillLater' }) };
const never = { label: 'Never suggest', on: () => act({ kind: 'skillNever' }) };

function Fits({ o, installing, error }: { o: FitsOffer; installing: boolean; error: string | undefined }) {
  // What it adds and costs comes first: a long description is cut at the end, never those.
  const more = [o.needs.length ? `Needs ${o.needs.join(', ')}.` : '', o.also.length ? `Adds ${o.also.join(', ')} too.` : '', `~${100 * (1 + o.also.length)} tokens a chat.`, `By ${o.publisher}. ${o.description}.`].filter(Boolean).join(' ');
  return (
    <SmallCard
      notice="offer"
      id={`skill-${o.id}`}
      label={offerLabel(o)}
      cls="skill-offer"
      data={{ 'data-skill': 'fits' }}
      pending={installing}
      title={
        <>
          Skill for this: <b>{o.name}</b>
        </>
      }
      primary={{ label: installing ? 'Installing…' : 'Install', title: 'For all your projects, on every engine', disabled: installing, on: () => act({ kind: 'skillInstall', id: o.id, all: true }) }}
      note={error ? <span class="lesson-error">{error}</span> : <span class="skill-about" title={more}>{more}</span>}
      links={[{ label: 'This project only', disabled: installing, on: () => act({ kind: 'skillInstall', id: o.id, all: false }) }, { label: 'Read it', title: 'Opens its SKILL.md on GitHub', on: () => act({ kind: 'skillRead', id: o.id }) }, never]}
      close={later}
    />
  );
}

function Repeat({ o, error }: { o: RepeatOffer; error: string | undefined }) {
  return (
    <SmallCard
      notice="offer"
      id={`task-${o.key}`}
      label={offerLabel(o)}
      cls="skill-offer"
      data={{ 'data-skill': 'repeat' }}
      title={`You asked this ${o.asks.length} times`}
      primary={{ label: 'Make a skill', title: 'Opens a draft. Nothing is saved until you press Save.', on: () => act({ kind: 'skillDraft', key: o.key }) }}
      detail={
        <ul class="skill-asks">
          {o.asks.map((a) => (
            <li key={a.at}>
              <span>{dayWord(a.at)}</span>
              {a.text}
            </li>
          ))}
        </ul>
      }
      note={error && <span class="lesson-error">{error}</span>}
      links={[never]}
      close={later}
    />
  );
}

function Done({ d }: { d: NonNullable<SkillsState['done']> }) {
  return (
    <SmallCard
      notice="warn"
      label="Skill ready"
      tone="quiet"
      cls="skill-offer"
      data={{ 'data-skill': 'done' }}
      title={d.own ? `Saved. Type /${d.name}` : `${d.name} installed`}
      primary={d.own ? undefined : { label: 'Use it now', soft: true, title: 'Asks the same again, this time with the skill', on: () => act({ kind: 'skillUse' }) }}
      note={`Works with every engine, in ${d.all ? 'all projects' : 'this project'}.`}
      links={[{ label: 'Undo', on: () => act({ kind: 'skillUndo' }) }]}
      close={{ on: () => act({ kind: 'skillDone' }) }}
    />
  );
}

/* -------------------------------------------------------------- the sheet */

function Pick({ on, set, label, no, yes, disabled }: { on: boolean; set: (on: boolean) => void; label: string; no: string; yes: string; disabled?: boolean }) {
  return (
    <span class="lesson-where" role="radiogroup" aria-label={label}>
      {[false, true].map((x) => (
        <button type="button" role="radio" key={String(x)} aria-checked={on === x} class={on === x ? 'on' : ''} disabled={disabled && !x} onClick={() => set(x)}>
          {x ? yes : no}
        </button>
      ))}
    </span>
  );
}

export function SkillDraftSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const d = s.aids.skills.draft;
  const close = () => {
    act({ kind: 'skillCancel' });
    onClose();
  };
  return (
    <Sheet title={d?.was ? 'Change skill' : 'New skill'} onClose={close}>
      {d && <Draft key={d.nonce} d={d} hasProject={s.agentSetup.hasProject} onCancel={close} />}
    </Sheet>
  );
}

function Draft({ d, hasProject, onCancel }: { d: SkillDraft; hasProject: boolean; onCancel: () => void }) {
  const [name, setName] = useState(d.name);
  const [when, setWhen] = useState(d.when);
  const [steps, setSteps] = useState(d.steps);
  const [auto, setAuto] = useState(d.auto);
  const [all, setAll] = useState(d.all || !hasProject);
  // While it is written there is nothing to edit; while it is saved, what was typed stays in view.
  const writing = d.busy && !d.steps;
  if (writing)
    return (
      <Spoken class="tool-head skill-writing">
        <span class="spinner" />
        <span>Writing a draft from the {d.from} times you asked…</span>
        <span class="spacer" />
        <button type="button" class="btn small quiet" onClick={onCancel}>
          Stop
        </button>
      </Spoken>
    );
  const slug = skillSlug(name);
  const ready = !!slug && !!when.trim() && !!steps.trim() && !d.busy;
  return (
    <form
      class="skill-draft"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready) act({ kind: 'skillSave', name, when, steps, auto, all });
      }}
    >
      <p class="tool-sub">{d.from ? `Written from the ${d.from} times you asked. ` : ''}Nothing is saved until you press Save.</p>
      <label class="skill-field">
        Name
        <input class="card-edit" value={name} maxLength={NAME_CHARS} placeholder="release-version" onInput={(e) => setName(e.currentTarget.value)} />
      </label>
      <label class="skill-field">
        When to use it
        <textarea class="card-edit" rows={2} value={when} maxLength={WHEN_CHARS} placeholder="Use when the user asks to release a new version." onInput={(e) => setWhen(e.currentTarget.value)} />
      </label>
      <label class="skill-field">
        What to do
        <textarea class="card-edit" rows={9} value={steps} maxLength={STEPS_CHARS} placeholder={'1. First step\n2. Next step'} onInput={(e) => setSteps(e.currentTarget.value)} />
      </label>
      <div class="helper-row skill-pick">
        <div>
          Used
          <span class="tool-sub">{auto ? 'The agent decides, and you can type its name. ~100 tokens in every chat' : `You type /${slug || 'name'}${d.listed ? '. OpenCode 1 lists it in every chat anyway' : ''}`}</span>
        </div>
        <Pick on={auto} set={setAuto} label="Used" no="When I ask" yes="When it fits" />
      </div>
      <div class="helper-row skill-pick">
        <div>
          For
          <span class="tool-sub">{all ? 'In ~/.agents/skills' : 'In .agents/skills of this project. Commit it to share it'}</span>
        </div>
        <Pick on={all} set={setAll} label="For" no="This project" yes="All projects" disabled={!hasProject} />
      </div>
      {d.error && (
        <Spoken class="tool-sub warn" now>
          {d.error}
        </Spoken>
      )}
      <div class="tool-actions">
        <button type="submit" class="btn small primary" disabled={!ready}>
          {d.busy ? 'Saving…' : 'Save'}
        </button>
        <button type="button" class="btn small quiet" onClick={onCancel}>
          Cancel
        </button>
        {d.model && (
          <span class="tool-sub">
            Drafted by {d.model}
            {d.tokens ? ` · ${d.tokens < 1000 ? d.tokens : `${(d.tokens / 1000).toFixed(1)}k`} tokens` : ''}
          </span>
        )}
      </div>
    </form>
  );
}

/* --------------------------------------------------------------- the list */

const Task = ({ t, installing }: { t: TaskView; installing: boolean }) => (
  <div class="lesson" data-task={t.key}>
    <div>
      {t.title}
      <span class="tool-sub">
        {t.times} times · last {dayWord(t.last).replace('Today', 'today')}
        {t.skill && ` · skill: ${t.skill.name}`}
      </span>
    </div>
    {t.skill ? (
      <button type="button" class="small-link main" disabled={installing} title={`Install ${t.skill.name} for all your projects`} onClick={() => act({ kind: 'skillInstall', id: t.skill!.id, all: true })}>
        Install
      </button>
    ) : (
      <button type="button" class="small-link main" onClick={() => act({ kind: 'skillDraft', key: t.key })}>
        Make a skill
      </button>
    )}
    <button type="button" class="icon-btn" aria-label={`Forget: ${t.title}`} title="Forget this task" onClick={() => act({ kind: 'taskForget', key: t.key })}>
      <IconTrash size={13} />
    </button>
  </div>
);

const Own = ({ o }: { o: OwnSkillView }) => (
  <div class="lesson" data-own={o.id}>
    <div>
      /{o.name}
      <span class="tool-sub">
        Your skill · {o.all ? 'all projects' : 'this project'}
        {o.versions && ` · changed ${o.versions.length === 2 ? 'once' : `${o.versions.length - 1} times`}`}
        {o.used > 0 && ` · asked for ${o.used === 1 ? 'once' : `${o.used} times`}`}
      </span>
      {o.versions && <SkillVersions id={o.id} list={o.versions} />}
    </div>
    <button type="button" class="icon-btn" aria-label={`Edit: ${o.name}`} title="Edit" onClick={() => act({ kind: 'skillEdit', id: o.id })}>
      <IconPencil size={13} />
    </button>
    <button type="button" class="icon-btn" aria-label={`Remove: ${o.name}`} title="Remove" onClick={() => act({ kind: 'skillRemove', id: o.id })}>
      <IconTrash size={13} />
    </button>
  </div>
);

/** In "Agent helpers": tasks asked for more than once, and the skills the user made. */
export function SkillsList({ s }: { s: ViewState }) {
  const k = s.aids.skills;
  const on = s.aids.on.skills;
  return (
    <section class="project-card skill-list" aria-label="Skill suggestions">
      <div class="helper-row" data-helper="skills">
        <div>
          Skill suggestions <NewTag id="skillSuggestions" />
          <span class="tool-sub">When a checked skill fits, or you ask for the same a third time</span>
        </div>
        <Switch on={on} label="Skill suggestions" onClick={() => act({ kind: 'switch', name: 'skills', on: !on })} />
      </div>
      <div class="tool-card">
        {!k.tasks.length && !k.own.length && <div class="tool-sub">Nothing repeats yet.</div>}
        {k.tasks.map((t) => (
          <Task key={t.key} t={t} installing={k.installing} />
        ))}
        {k.own.map((o) => (
          <Own key={o.id} o={o} />
        ))}
        {k.error && <div class="tool-sub warn">{k.error}</div>}
        <div class="tool-actions">
          <button type="button" class="btn small" onClick={() => act({ kind: 'skillDraft' })}>
            Write a skill
          </button>
          {k.tasks.length > 0 && (
            <button type="button" class="btn small quiet" title="Forgets what repeats in this project. Your skills stay." onClick={() => act({ kind: 'tasksForget' })}>
              Forget all tasks
            </button>
          )}
          <span class="tool-sub">Kept on this computer for 30 days</span>
        </div>
      </div>
    </section>
  );
}
