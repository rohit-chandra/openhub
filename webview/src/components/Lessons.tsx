import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import { valueText } from '../../../src/shared/appSettings';
import { TOO_MANY, joinWords, triedText } from '../../../src/shared/codeCheck';
import type { CodeRule } from '../../../src/shared/codeCheck';
import { ALWAYS_SENT, LESSON_CHARS, lessonsForAgent } from '../../../src/shared/lessons';
import type { LessonFrom, LessonOffer, LessonView, LessonsState, NoteView, RuleMet } from '../../../src/shared/lessons';
import type { ViewState } from '../../../src/shared/protocol';
import { roughTokens } from '../../../src/shared/shell';
import { shortDate } from '../format';
import { useStore } from '../hooks';
import { IconBrain, IconCheck, IconChevron, IconPencil, IconTrash } from '../icons';
import { send, store } from '../store';
import { Did, HabitRows, LearnRow } from './Learning';
import { NewTag } from './NewTag';
import { SmallCard, SmallLine } from './SmallCard';
import { Switch } from './Switch';
import '../styles/lessons.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** "Same fix as on Tuesday." */
export function sameFix(before: number, now: number): string {
  const day = (t: number) => new Date(t).setHours(0, 0, 0, 0);
  const days = Math.round((day(now) - day(before)) / 86_400_000);
  return `Same fix as ${days <= 0 ? 'earlier today' : days === 1 ? 'yesterday' : `on ${days < 7 ? new Date(before).toLocaleDateString('en-US', { weekday: 'long' }) : shortDate(before)}`}.`;
}

function LessonText({ value, onInput, onSave, onCancel }: { value: string; onInput: (t: string) => void; onSave: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLTextAreaElement>(null);
  // Before the next key: what is typed right after the click counts.
  useLayoutEffect(() => {
    const el = ref.current;
    el?.focus();
    el?.setSelectionRange(el.value.length, el.value.length);
  }, []);
  return (
    <textarea
      ref={ref}
      class="card-edit"
      rows={2}
      aria-label="Rule"
      maxLength={LESSON_CHARS}
      value={value}
      onInput={(e) => onInput(e.currentTarget.value)}
      onKeyDown={(e) => {
        if (e.isComposing) return;
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          onSave();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          onCancel();
        }
      }}
    />
  );
}

const aboutHere = <T extends { engine: string; sessionId: string }>(x: T | undefined) => (x && x.engine === store.state.engine && x.sessionId === store.state.sessionId ? x : undefined);

/** Under the reply: what was learned, a rule that was broken, and what an agent changed in OpenHub. */
export function LessonLine() {
  const pick = () => {
    const { lessons: l, app } = store.state.aids;
    return { offer: aboutHere(l.offer), saved: aboutHere(l.saved), met: aboutHere(l.met), error: l.error, nudge: l.nudge ? l.waiting.length : 0, restored: l.restored, checked: l.list.find((x) => x.id === l.saved?.id)?.code?.by === 'code', done: aboutHere(app.done), place: aboutHere(app.place), ask: app.ask };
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
  const { saved, done, place, ask } = v;
  return (
    <>
      {ask && (
        <SmallCard
          notice="asks"
          keep
          id={ask.id}
          label={ask.title}
          tone="warn"
          data={{ 'data-app': ask.kind }}
          title={<span title={ask.title}>{ask.title}</span>}
          primary={{ label: ask.yes, soft: true, on: () => act({ kind: 'appYes', id: ask.id }) }}
          note={ask.note}
          links={[{ label: ask.no, on: () => act({ kind: 'appNo', id: ask.id }) }]}
          close={{ title: ask.no, on: () => act({ kind: 'appNo', id: ask.id }) }}
        />
      )}
      {v.met && <RuleLine met={v.met} />}
      {v.offer && <Offer key={`${v.offer.sessionId}|${v.offer.text}`} offer={v.offer} error={v.error} />}
      {v.nudge > 0 && !v.offer && (
        <SmallCard
          notice="offer"
          label="Suggestions wait"
          title={v.nudge === 1 ? '1 suggestion for your memory waits' : `${v.nudge} suggestions for your memory wait`}
          primary={{ label: 'Look', on: () => (act({ kind: 'lessonsLooked' }), act({ kind: 'cardOpen' })) }}
          close={{ title: 'Not this week', on: () => act({ kind: 'lessonsLooked' }) }}
        />
      )}
      {saved && (
        <SmallLine
          label="Memory saved"
          icon={<IconCheck size={12} />}
          text={saved.asked ? `Saved, because you asked: ${saved.asked}` : `Saved for ${saved.all ? 'all projects' : 'this project'}, on every engine${v.checked ? '. New code is checked for it' : ''}`}
          data={{ 'data-lesson': 'saved' }}
          links={[
            { label: 'Undo', on: () => act({ kind: 'lessonUndo' }) },
            { label: 'All memory', on: () => act({ kind: 'cardOpen' }) },
          ]}
        />
      )}
      {done && (
        <SmallLine
          label="Settings changed"
          icon={<IconCheck size={12} />}
          text={`Changed ${done.changes.length === 1 ? '' : `${done.changes.length} settings: `}${done.changes.map((c) => `${c.label} ${valueText(c.to)}`).join(', ')}`}
          data={{ 'data-app': 'done' }}
          links={[{ label: 'Undo', title: done.changes.map((c) => `${c.label}: back to ${valueText(c.from)}`).join('\n'), on: () => act({ kind: 'appUndo' }) }]}
        />
      )}
      {place && <SmallLine label={place.label} text={place.text} data={{ 'data-app': 'place' }} main={{ label: place.label, on: () => act({ kind: 'appOpen' }) }} />}
      {v.restored && <SmallLine label="Memory is back" icon={<IconCheck size={12} />} text={`${v.restored === 1 ? '1 memory' : `${v.restored} memories`} came back from the copy in your home folder`} links={[{ label: 'All memory', on: () => act({ kind: 'cardOpen' }) }]} />}
    </>
  );
}

/** A rule: broken by a command or by a new line of code, right often enough to stop such commands, or held. */
function RuleLine({ met }: { met: RuleMet }) {
  const never = store.state.aids.lessons.list.find((l) => l.id === met.id)?.run?.never ?? met.command;
  const more = met.times > 1 ? `${met.times} times` : undefined;
  if (met.kind === 'stopped') {
    return (
      <SmallLine
        label="Stopped by your rule"
        icon={<IconCheck size={12} />}
        text={<span title={met.command}>{`Stopped ${met.times === 1 ? '1 command' : `${met.times} commands`}: ${met.text}`}</span>}
        data={{ 'data-rule': 'stopped' }}
        links={[
          { label: 'Allow once', title: `Lets ${met.command} run one time, and tells the agent`, on: () => act({ kind: 'ruleOnce' }) },
          { label: 'Only warn', title: 'Such commands run again, and you are told', on: () => act({ kind: 'lessonStop', id: met.id, on: false }) },
        ]}
      />
    );
  }
  if (met.kind === 'fixed') {
    const code = met.code;
    return (
      <SmallLine
        label="Fixed for your rule"
        icon={<IconCheck size={12} />}
        text={`Fixed for your rule: ${met.text}`}
        data={{ 'data-rule': 'fixed' }}
        links={[
          code && { label: 'Show change', title: 'Opens the change as a diff', on: () => send({ type: 'reviewChanges', turnId: code.turnId, path: code.file }) },
          { label: 'Only warn', title: 'You are told, and nothing is fixed until you click', on: () => act({ kind: 'lessonAuto', id: met.id, on: false }) },
        ]}
      />
    );
  }
  if (met.kind === 'askFix') {
    return (
      <SmallCard
        notice="offer"
        id={`rule-auto-${met.id}`}
        label="Always have it fixed"
        data={{ 'data-rule': 'askFix' }}
        title={`Right ${met.times} times. Always have it fixed?`}
        primary={{ label: 'Always', title: 'The agent sets such a line right without a question, once per reply', on: () => act({ kind: 'lessonAuto', id: met.id, on: true }) }}
        note={met.text}
        links={[{ label: 'Keep asking me', on: () => act({ kind: 'lessonAuto', id: met.id, on: false }) }]}
        close={{ title: 'Keep asking me', on: () => act({ kind: 'ruleClose' }) }}
      />
    );
  }
  if (met.kind === 'ask') {
    return (
      <SmallCard
        notice="offer"
        id={`rule-ask-${met.id}`}
        label="Stop these commands"
        data={{ 'data-rule': 'ask' }}
        title={`Right ${met.times} times. Stop ${never} from now on?`}
        primary={{ label: 'Stop it', title: 'Such a command does not run any more. The agent is told the rule.', on: () => act({ kind: 'lessonStop', id: met.id, on: true }) }}
        note={met.text}
        links={[{ label: 'Keep warning', on: () => act({ kind: 'lessonStop', id: met.id, on: false }) }]}
        close={{ title: 'Keep warning', on: () => act({ kind: 'ruleClose' }) }}
      />
    );
  }
  if (met.code) {
    const { file, line, text, turnId } = met.code;
    return (
      <SmallCard
        notice="warn"
        id={`rule-${met.id}`}
        label="Rule broken"
        tone="warn"
        meta={met.times > 1 ? `${met.times} lines` : undefined}
        data={{ 'data-rule': 'code' }}
        title={<span title={met.text}>{`Broke your rule: ${met.text}`}</span>}
        primary={{ label: 'Fix it', soft: true, title: 'Asks the agent to set it right and to keep to the rule', on: () => act({ kind: 'ruleFix' }) }}
        code={text}
        note={`${file}, line ${line}`}
        links={[
          { label: 'Show change', title: 'Opens the change as a diff', on: () => send({ type: 'reviewChanges', turnId, path: file }) },
          { label: 'It was fine', title: 'This line does not count as breaking the rule any more', on: () => act({ kind: 'ruleFine' }) },
          { label: 'Change rule', on: () => (act({ kind: 'ruleClose' }), act({ kind: 'cardOpen' })) },
        ]}
        close={{ on: () => act({ kind: 'ruleClose' }) }}
      />
    );
  }
  return (
    <SmallCard
      notice="warn"
      id={`rule-${met.id}`}
      label="Rule broken"
      tone="warn"
      meta={more}
      data={{ 'data-rule': 'broke' }}
      title={<span title={met.text}>{`Broke your rule: ${met.text}`}</span>}
      primary={{ label: 'Fix it', soft: true, title: 'Asks the agent to set it right and to keep to the rule', on: () => act({ kind: 'ruleFix' }) }}
      code={met.command}
      links={[
        { label: 'It was fine', title: 'This command does not count as breaking the rule any more', on: () => act({ kind: 'ruleFine' }) },
        { label: 'Change rule', on: () => (act({ kind: 'ruleClose' }), act({ kind: 'cardOpen' })) },
      ]}
      close={{ on: () => act({ kind: 'ruleClose' }) }}
    />
  );
}

/** "3 memories" on a message: which went with this chat, and a way to leave one out of it. */
export function MemoryChip({ name }: { name: string }) {
  const [open, setOpen] = useState(false);
  const s = useStore();
  const sent = s.aids.lessons.list.filter((l) => l.here || l.skipped);
  return (
    <>
      <button type="button" class="chip file" aria-expanded={open} title="From your memory, sent with this message. Click to see what this chat was given." onClick={() => setOpen(!open)}>
        <IconBrain size={13} />
        <span>{name}</span>
      </button>
      {open && (
        <div class="mem-sent" aria-label="Memory in this chat" role="region">
          {sent.map((l) => (
            <div key={l.id} class={l.skipped ? 'off' : ''}>
              <span>{l.text}</span>
              <button type="button" class="small-link" onClick={() => act({ kind: 'lessonSkip', id: l.id, on: !l.skipped })}>
                {l.skipped ? 'Use it again' : 'Not in this chat'}
              </button>
            </div>
          ))}
          <button type="button" class="small-link main" onClick={() => act({ kind: 'cardOpen' })}>
            All memory
          </button>
        </div>
      )}
    </>
  );
}

function Offer({ offer, error }: { offer: LessonOffer; error: string | undefined }) {
  const [draft, setDraft] = useState<string>();
  const text = draft ?? offer.text;
  const save = (all: boolean) => text.trim() && act({ kind: 'lessonSave', text, all });
  const editing = draft !== undefined;
  const instead = offer.replaces && <span title={offer.replaces.text}>Instead of: {offer.replaces.text}</span>;
  return (
    <SmallCard
      notice="offer"
      keep={editing}
      id={`lesson-${offer.sessionId}|${offer.text}`}
      label="Remember this for later chats?"
      cls="lesson-offer"
      data={{ 'data-lesson': 'offer' }}
      title={
        <>
          {offer.before !== undefined && `${sameFix(offer.before, Date.now())} `}
          Remember: <span title={offer.text}>{offer.text}</span>
        </>
      }
      primary={{ label: 'Save', title: offer.always === false ? 'Sent with messages it fits in this project, on every engine' : 'Sent with every chat in this project, on every engine', disabled: !text.trim(), on: () => save(false) }}
      note={editing || error ? <>{editing && <LessonText value={draft} onInput={setDraft} onSave={() => save(false)} onCancel={() => setDraft(undefined)} />}{error && <span class="lesson-error">{error}</span>}</> : instead || `${offer.did ? `${offer.did.title} ` : ''}Waits in your list if you don't answer.`}
      detail={offer.did && !editing ? <Did asks={offer.did.asks} /> : undefined}
      links={[
        { label: 'Save for all projects', title: 'It counts in every project, on every engine', disabled: !text.trim(), on: () => save(true) },
        { label: editing ? 'Cancel' : 'Edit', on: () => setDraft(editing ? undefined : offer.text) },
      ]}
      close={{ title: 'Do not remember this, and do not offer it again', on: () => act({ kind: 'lessonNo' }) }}
    />
  );
}

/* ----------------------------------------------------------------- the list */

const FROM: Record<LessonFrom, string> = { said: 'you said so', fixed: 'fixed the same failure twice', own: 'added by you', claude: "from Claude Code's notes", undid: 'you undid it 3 times', rewrote: 'you rewrote it 3 times', denied: 'you denied it 3 times' };

function Choice({ label, on, names, onChange }: { label: string; on: boolean; names: [string, string]; onChange: (on: boolean) => void }) {
  return (
    <span class="lesson-where" role="radiogroup" aria-label={label}>
      {[false, true].map((x, i) => (
        <button type="button" role="radio" key={names[i]} aria-checked={on === x} class={on === x ? 'on' : ''} onClick={() => onChange(x)}>
          {names[i]}
        </button>
      ))}
    </span>
  );
}

interface Check {
  by: CodeRule['by'];
  words: string;
  files: string;
}
const BY: [CodeRule['by'], string][] = [
  ['off', 'Not checked'],
  ['code', 'In new code'],
  ['review', 'By the review'],
];

/** How a rule is held against code: which words a new line must not have, or the automatic review. */
function CheckFields({ c, was, set }: { c: Check; was: CodeRule | undefined; set: (c: Check) => void }) {
  return (
    <div class="check-edit">
      <span class="lesson-where" role="radiogroup" aria-label="How it is checked">
        {BY.map(([by, name]) => (
          <button type="button" role="radio" key={by} aria-checked={c.by === by} class={c.by === by ? 'on' : ''} onClick={() => set({ ...c, by })}>
            {name}
          </button>
        ))}
      </span>
      {c.by === 'code' && (
        <>
          <label class="skill-field">
            Warn when a new line has
            <input class="card-edit" value={c.words} placeholder="console.log(, debugger" onInput={(e) => set({ ...c, words: e.currentTarget.value })} />
          </label>
          <label class="skill-field">
            In these files
            <input class="card-edit" value={c.files} placeholder="All code, or *.ts, src/api/**" onInput={(e) => set({ ...c, files: e.currentTarget.value })} />
          </label>
          <span class="tool-sub">{was?.tried ? `${triedText(was.tried)}.` : 'It is tried on your last commits when you save.'} Comments, text in quotes and tests do not count.</span>
        </>
      )}
      {c.by === 'review' && <span class="tool-sub">The automatic review of larger changes looks for it.</span>}
    </div>
  );
}

function Editor({ text, all, always, check, onSave, onCancel }: { text: string; all: boolean; always?: boolean; check?: { was: CodeRule | undefined }; onSave: (text: string, all: boolean, always?: boolean, check?: Check) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  const [where, setWhere] = useState(all);
  const [every, setEvery] = useState(always);
  const [first] = useState<Check>({ by: check?.was?.by ?? 'off', words: joinWords(check?.was?.words ?? []), files: (check?.was?.files ?? []).join(', ') });
  const [held, setHeld] = useState(first);
  const save = () => {
    if (!draft.trim()) return;
    onSave(draft, where, every === always ? undefined : every, held === first ? undefined : held);
    onCancel();
  };
  return (
    <div class="lesson-editor">
      <LessonText value={draft} onInput={setDraft} onSave={save} onCancel={onCancel} />
      {check && <CheckFields c={held} was={check.was} set={setHeld} />}
      <div class="tool-actions">
        <Choice label="Where it counts" on={where} names={['This project', 'All projects']} onChange={setWhere} />
        {every !== undefined && <Choice label="When it is sent" on={every} names={['When it fits', 'Every chat']} onChange={setEvery} />}
        <button type="button" class="btn small primary" disabled={!draft.trim()} onClick={save}>
          Save
        </button>
        <button type="button" class="btn small quiet" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

const times = (n: number): string => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);

function Row({ l }: { l: LessonView }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <Editor text={l.text} all={l.all} always={l.always} check={l.run ? undefined : { was: l.code }} onSave={(text, all, always, check) => act({ kind: 'lessonEdit', id: l.id, text, all, ...(always === undefined ? {} : { always }), ...(check ? { check } : {}) })} onCancel={() => setEdit(false)} />;
  const { run } = l;
  return (
    <div class="lesson" data-lesson-id={l.id}>
      <div>
        {l.text}
        <span class="tool-sub" title={l.when ? `Fits: ${l.when}` : undefined}>
          {l.all ? 'All projects' : 'This project'} · {FROM[l.from]}, {shortDate(l.at)}
        </span>
        {run && (
          <span class="tool-sub">
            {run.stop ? `Stops ${run.never}` : `Warns about ${run.never}`}
            {run.met ? `, ${run.stop ? 'met' : 'broken'} ${times(run.met)}` : ''} ·{' '}
            <button type="button" class="small-link" onClick={() => act({ kind: 'lessonStop', id: l.id, on: !run.stop })}>
              {run.stop ? 'Only warn' : 'Stop it instead'}
            </button>
          </span>
        )}
        {l.code && <CodeLine id={l.id} code={l.code} />}
        {l.against && (
          <span class="tool-sub warn">
            Says the opposite of: {l.against.text}{' '}
            <button type="button" class="small-link main" onClick={() => act({ kind: 'lessonKeep', id: l.id })}>
              Keep this one
            </button>{' '}
            <button type="button" class="small-link" onClick={() => act({ kind: 'lessonRemove', id: l.id })}>
              Keep the other
            </button>
          </span>
        )}
        {l.old && !l.against && (
          <span class="tool-sub warn">
            Not looked at for 60 days. Still right?{' '}
            <button type="button" class="small-link main" onClick={() => act({ kind: 'lessonKeep', id: l.id })}>
              Yes, keep
            </button>{' '}
            <button type="button" class="small-link" onClick={() => act({ kind: 'lessonRemove', id: l.id })}>
              Remove
            </button>
          </span>
        )}
      </div>
      <button type="button" class="icon-btn" aria-label={`Edit: ${l.text}`} title="Edit, or change where and when it counts" onClick={() => setEdit(true)}>
        <IconPencil size={13} />
      </button>
      <button type="button" class="icon-btn" aria-label={`Remove: ${l.text}`} title="Remove. You can restore it below." onClick={() => act({ kind: 'lessonRemove', id: l.id })}>
        <IconTrash size={13} />
      </button>
    </div>
  );
}

/** Under a rule: how it is held against code, when it is. */
function CodeLine({ id, code }: { id: string; code: CodeRule }) {
  const { by, met, tried, own, auto } = code;
  if (by === 'review') return <span class="tool-sub">Checked when a larger change is reviewed</span>;
  if (by === 'code') return <span class="tool-sub" title={tried && triedText(tried)}>New code is checked{auto ? ' and fixed' : ''}{met ? `, broken ${times(met)}` : ''} ·{' '}<button type="button" class="small-link" title={auto ? 'You are told, and nothing is fixed until you click' : 'The agent sets such a line right without a question, once per reply'} onClick={() => act({ kind: 'lessonAuto', id, on: !auto })}>{auto ? 'Only warn' : 'Always fix'}</button></span>;
  // Looked at, and it would warn all the time: say why nothing is checked.
  return !own && tried && tried.hits > TOO_MANY ? <span class="tool-sub">Not checked: it would have warned in {tried.hits} of your last {tried.of} commits</span> : null;
}

const ABOUT: Record<NoteView['kind'], string> = { feedback: 'What you told Claude', user: 'About you', project: 'About the project', reference: 'Where to find something' };

/** Claude Code's notes on this project: one line, then a list to tick. */
function Notes({ notes }: { notes: NonNullable<LessonsState['notes']> }) {
  const { count, list, added } = notes;
  const main = (list ?? []).filter((n) => n.kind === 'feedback');
  const rest = (list ?? []).filter((n) => n.kind !== 'feedback');
  const [picked, setPicked] = useState<Record<string, boolean>>({});
  const on = (n: NoteView) => picked[n.id] ?? (n.kind === 'feedback' && !n.against);
  if (added) return <SmallLine label="Notes added" icon={<IconCheck size={12} />} text={`Added ${added.length}, for every engine`} links={[{ label: 'Undo', on: () => act({ kind: 'notesUndo' }) }]} />;
  if (!list) return <SmallLine label="Claude Code's notes" text={`Claude Code has ${count === 1 ? '1 note' : `${count} notes`} on this project`} main={{ label: 'Look', title: 'Choose which ones every engine should follow', on: () => act({ kind: 'notesLook' }) }} close={{ title: 'Do not show these again', on: () => act({ kind: 'notesHide' }) }} />;
  const ids = list.filter(on).map((n) => n.id);
  const row = (n: NoteView) => (
    <li key={n.id} data-note={n.id}>
      <label>
        <span>
          {n.text}
          <span class={`tool-sub ${n.against ? 'warn' : ''}`}>{n.against ? `Says the opposite of: ${n.against}` : `${ABOUT[n.kind]}, ${shortDate(n.at)}`}</span>
        </span>
        <input type="checkbox" checked={on(n)} onChange={(e) => setPicked({ ...picked, [n.id]: e.currentTarget.checked })} />
      </label>
    </li>
  );
  return (
    <div class="tool-card" data-memory="notes">
      <strong>Claude Code's notes on this project</strong>
      {main.length > 0 && <ul class="opinion-list">{main.map(row)}</ul>}
      <Fold title="About you and the project" n={rest.length}>
        <ul class="opinion-list">{rest.map(row)}</ul>
      </Fold>
      <div class="tool-actions">
        <button type="button" class="btn small primary" disabled={!ids.length} onClick={() => act({ kind: 'notesAdd', ids })}>
          {ids.length ? `Add ${ids.length}` : 'Add'}
        </button>
        <button type="button" class="btn small quiet" onClick={() => act({ kind: 'notesClose' })}>
          Cancel
        </button>
        <span class="tool-sub">Claude's own files stay as they are</span>
      </div>
    </div>
  );
}

const WHY: Partial<Record<LessonFrom, string>> = { fixed: 'The same failure was fixed so twice', undid: 'You undid this 3 times', rewrote: 'You rewrote this 3 times', denied: 'You denied this 3 times' };

function Waiting({ l }: { l: LessonView }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <Editor text={l.text} all={l.all} onSave={(text, all) => act({ kind: 'lessonEdit', id: l.id, text, all })} onCancel={() => setEdit(false)} />;
  return (
    <div class="lesson" data-waiting-id={l.id}>
      <div>
        {l.text}
        <span class="tool-sub">
          {WHY[l.from] ?? 'From something you said'}, {shortDate(l.at)}
        </span>
        <span class="tool-sub lesson-choices">
          <button type="button" class="small-link main" onClick={() => act({ kind: 'lessonKeep', id: l.id })}>
            Keep
          </button>
          <button type="button" class="small-link" onClick={() => setEdit(true)}>
            Edit
          </button>
          <button type="button" class="small-link" onClick={() => act({ kind: 'lessonRemove', id: l.id })}>
            No
          </button>
        </span>
      </div>
    </div>
  );
}

function Fold({ title, children, n }: { title: string; n: number; children: ComponentChildren }) {
  const [open, setOpen] = useState(false);
  if (!n) return null;
  return (
    <>
      <button type="button" class="mem-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconChevron size={12} class={open ? 'down' : ''} /> {title} · {n}
      </button>
      {open && children}
    </>
  );
}

const MAX_FILE = 5_000_000;

/** In "Agent helpers": everything that counts here, what waits and what was removed. */
export function LessonsList({ s }: { s: ViewState }) {
  const l = s.aids.lessons;
  const on = s.aids.on.lessons;
  const [adding, setAdding] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const every = l.list.filter((x) => x.always);
  const fits = l.list.filter((x) => !x.always);
  const here = s.sessionId ? l.list.filter((x) => x.here) : [];
  const sent = here.length ? here : every.slice(0, ALWAYS_SENT);
  const tokens = sent.length ? roughTokens(lessonsForAgent(sent.map((x) => x.text))) : 0;
  const saved = l.list.length;
  // An open question belongs to this visit, and who looks here needs no reminder.
  useEffect(() => {
    if (store.state.aids.lessons.waiting.length) act({ kind: 'lessonsLooked' });
    return () => void (store.state.aids.lessons.share && act({ kind: 'lessonsShareClose' }));
  }, []);
  const read = async (f: File | undefined) => {
    if (file.current) file.current.value = '';
    if (f && f.size < MAX_FILE) act({ kind: 'lessonsImport', content: await f.text() });
  };
  return (
    <section class="project-card lessons" aria-label="Memory">
      <div class="helper-row" data-helper="lessons">
        <div>
          Memory <NewTag id="memory" /> <NewTag id="codeRules" />
          <span class="tool-sub">Your rules and choices, for every agent on every engine</span>
        </div>
        <Switch on={on} label="Memory" onClick={() => act({ kind: 'switch', name: 'lessons', on: !on })} />
      </div>
      {on && <LearnRow on={s.aids.on.learn} />}
      {on && l.notes && <Notes notes={l.notes} />}
      {l.unchecked && <div class="tool-sub warn">Your rules about code were not checked in the last reply: what it changed is not known.</div>}
      {l.waiting.length > 0 && (
        <div class="tool-card" data-memory="waiting">
          <strong>Waiting for you</strong>
          {l.waiting.map((x) => (
            <Waiting key={x.id} l={x} />
          ))}
        </div>
      )}
      <div class="tool-card" data-memory="kept">
        {saved === 0 && !adding && <div class="tool-sub">Nothing yet. Correct an agent, or tell it to remember something.</div>}
        {every.length > 0 && <strong>In every chat</strong>}
        {every.map((x) => (
          <Row key={x.id} l={x} />
        ))}
        {every.length > ALWAYS_SENT && <div class="tool-sub">The first {ALWAYS_SENT} go with every chat, the others where they fit.</div>}
        <Fold title="Only when it fits" n={fits.length}>
          {fits.map((x) => (
            <Row key={x.id} l={x} />
          ))}
        </Fold>
        <Fold title="Usual effort" n={s.aids.on.learn ? s.aids.learn.habits.length : 0}>
          <HabitRows habits={s.aids.learn.habits} />
        </Fold>
        <Fold title="Removed" n={l.removed.length}>
          {l.removed.map((x) => (
            <div class="lesson" key={x.id} data-removed-id={x.id}>
              <div>
                {x.text}
                <span class="tool-sub lesson-choices">
                  <button type="button" class="small-link main" onClick={() => act({ kind: 'lessonRestore', id: x.id })}>
                    Restore
                  </button>
                  <button type="button" class="small-link" title="Its text goes from every copy. You are asked first." onClick={() => act({ kind: 'lessonErase', id: x.id })}>
                    Erase for good
                  </button>
                </span>
              </div>
            </div>
          ))}
        </Fold>
        {adding && <Editor text="" all={false} onSave={(text, all) => act({ kind: 'lessonAdd', text, all })} onCancel={() => setAdding(false)} />}
        {l.error && <div class="tool-sub warn">{l.error}</div>}
        {!adding && (
          <div class="tool-actions">
            <button type="button" class="btn small" onClick={() => setAdding(true)}>
              Add
            </button>
            {saved > 0 && (
              <button type="button" class="btn small quiet" title="Everything in one file, to keep or to take along" onClick={() => act({ kind: 'lessonsExport' })}>
                Export
              </button>
            )}
            <button type="button" class="btn small quiet" title="Put a file from Export together with what is here" onClick={() => file.current?.click()}>
              Import
            </button>
            <input ref={file} type="file" accept=".json" hidden aria-label="Memory file" onChange={(e) => void read(e.currentTarget.files?.[0])} />
            {saved > 0 && (
              <span class="tool-sub">
                {saved} saved · {here.length ? `${here.length} sent in this chat` : `${sent.length} with every chat`}, about {tokens} tokens
              </span>
            )}
          </div>
        )}
        {!adding && (saved > 0 || l.removed.length > 0 || l.others > 0) && (
          <div class="lesson-choices">
            {l.list.some((x) => !x.all) && (
              <button type="button" class="small-link" title="Put this project's rules into its AGENTS.md, for everyone who works on it" onClick={() => act({ kind: 'lessonsShare' })}>
                Copy to AGENTS.md
              </button>
            )}
            <button type="button" class="small-link" title="Erases the memory of every project, for good. You are asked first." onClick={() => act({ kind: 'lessonsClear' })}>
              Erase all
            </button>
          </div>
        )}
      </div>
      {l.share && <Share share={l.share} someForAll={l.list.some((x) => x.all)} />}
      <div class="helper-row" data-helper="lessonsSync">
        <div>
          Sync to my other computers
          <span class="tool-sub">Through VS Code Settings Sync, with your own account. A copy is always in your home folder.</span>
        </div>
        <Switch on={l.sync} label="Sync memory to my other computers" onClick={() => act({ kind: 'lessonsSync', on: !l.sync })} />
      </div>
    </section>
  );
}

function Share({ share, someForAll }: { share: NonNullable<LessonsState['share']>; someForAll: boolean }) {
  const close = () => act({ kind: 'lessonsShareClose' });
  const n = share.add.length;
  if (!n) {
    return (
      <SmallLine
        label="AGENTS.md"
        icon={<IconCheck size={12} />}
        text={share.done ? `Added ${share.done === 1 ? '1 rule' : `${share.done} rules`} to AGENTS.md. Commit it to share.` : 'AGENTS.md already has all of them.'}
        links={[{ label: 'Open', on: () => send({ type: 'openFile', path: 'AGENTS.md' }) }]}
        close={{ on: close }}
      />
    );
  }
  return (
    <div class="tool-card" data-lesson="share">
      <strong>{share.exists ? `Add ${n === 1 ? '1 rule' : `${n} rules`} to AGENTS.md?` : `Create AGENTS.md with ${n === 1 ? '1 rule' : `${n} rules`}?`}</strong>
      <span class="tool-sub">For everyone who works on this project. Nothing is committed.</span>
      <pre class="lesson-diff">{['## Lessons', ...share.add.map((t) => `- ${t}`)].map((t) => `+ ${t}`).join('\n')}</pre>
      <div class="tool-actions">
        <button type="button" class="btn small primary" onClick={() => act({ kind: 'lessonsShareWrite' })}>
          Add to file
        </button>
        <button type="button" class="btn small quiet" onClick={close}>
          Cancel
        </button>
        {someForAll && <span class="tool-sub">Rules for all projects stay out</span>}
      </div>
    </div>
  );
}
