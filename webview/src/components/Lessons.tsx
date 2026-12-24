import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import { LESSONS_SENT, LESSON_CHARS, lessonsForAgent } from '../../../src/shared/lessons';
import type { LessonFrom, LessonOffer, LessonView, LessonsState } from '../../../src/shared/lessons';
import type { ViewState } from '../../../src/shared/protocol';
import { roughTokens } from '../../../src/shared/shell';
import { shortDate } from '../format';
import { IconBrain, IconCheck, IconClose, IconPencil, IconTrash } from '../icons';
import { send, store } from '../store';
import { NewTag } from './NewTag';
import { SmallLine } from './SmallCard';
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
      aria-label="Lesson"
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

/** After a correction or a repeated fix: one line under the reply. One click keeps it, × does not. */
export function LessonLine() {
  const pick = () => {
    const s = store.state;
    const l = s.aids.lessons;
    const here = <T extends { engine: string; sessionId: string }>(x: T | undefined) => (x && x.engine === s.engine && x.sessionId === s.sessionId ? x : undefined);
    return { offer: here(l.offer), saved: here(l.saved), error: l.error };
  };
  const [v, setV] = useState(pick);
  useEffect(
    () =>
      store.subscribe(() =>
        setV((was) => {
          const now = pick();
          return now.offer === was.offer && now.saved === was.saved && now.error === was.error ? was : now;
        }),
      ),
    [],
  );
  if (v.offer) return <Offer key={`${v.offer.sessionId}|${v.offer.text}`} offer={v.offer} error={v.error} />;
  if (!v.saved) return null;
  return (
    <SmallLine
      label="Lesson saved"
      icon={<IconCheck size={12} />}
      text={v.saved.all ? 'Saved for all projects, on every engine' : 'Saved for this project, on every engine'}
      data={{ 'data-lesson': 'saved' }}
      links={[
        { label: 'Undo', on: () => act({ kind: 'lessonUndo' }) },
        { label: 'All lessons', on: () => act({ kind: 'cardOpen' }) },
      ]}
    />
  );
}

function Offer({ offer, error }: { offer: LessonOffer; error: string | undefined }) {
  const [draft, setDraft] = useState<string>();
  const text = draft ?? offer.text;
  const save = (all: boolean) => text.trim() && act({ kind: 'lessonSave', text, all });
  return (
    <div class="small-line lesson-offer" role="region" aria-label="Remember this for later chats?" data-lesson="offer">
      <span class="small-line-text">
        <IconBrain size={12} />
        {draft === undefined ? (
          <>
            {offer.before !== undefined && `${sameFix(offer.before, Date.now())} `}
            Remember: <b>{offer.text}</b>
          </>
        ) : (
          'Remember'
        )}
      </span>
      <button type="button" class="icon-btn small-close" aria-label="Do not remember" title="Do not remember this, and do not offer it again" onClick={() => act({ kind: 'lessonNo' })}>
        <IconClose size={11} />
      </button>
      {draft !== undefined && <LessonText value={draft} onInput={setDraft} onSave={() => save(false)} onCancel={() => setDraft(undefined)} />}
      <span class="lesson-for">Save for</span>
      <button type="button" class="small-link main" title="Sent with every new chat in this project, on every engine" disabled={!text.trim()} onClick={() => save(false)}>
        This project
      </button>
      <button type="button" class="small-link main" title="Sent with every new chat in every project, on every engine" disabled={!text.trim()} onClick={() => save(true)}>
        All projects
      </button>
      <button type="button" class="small-link" onClick={() => setDraft(draft === undefined ? offer.text : undefined)}>
        {draft === undefined ? 'Edit' : 'Cancel'}
      </button>
      {error && <span class="small-line-detail lesson-error">{error}</span>}
    </div>
  );
}

/* ----------------------------------------------------------------- the list */

const FROM: Record<LessonFrom, string> = { said: 'you said so', fixed: 'fixed the same failure twice', own: 'added by you' };

/** Whether a lesson counts here or everywhere, while it is written. */
function Where({ all, onChange }: { all: boolean; onChange: (all: boolean) => void }) {
  return (
    <span class="lesson-where" role="radiogroup" aria-label="Where it counts">
      {[false, true].map((x) => (
        <button type="button" role="radio" key={String(x)} aria-checked={all === x} class={all === x ? 'on' : ''} onClick={() => onChange(x)}>
          {x ? 'All projects' : 'This project'}
        </button>
      ))}
    </span>
  );
}

function Editor({ text, all, onSave, onCancel }: { text: string; all: boolean; onSave: (text: string, all: boolean) => void; onCancel: () => void }) {
  const [draft, setDraft] = useState(text);
  const [where, setWhere] = useState(all);
  const save = () => {
    if (!draft.trim()) return;
    onSave(draft, where);
    onCancel();
  };
  return (
    <div class="lesson-editor">
      <LessonText value={draft} onInput={setDraft} onSave={save} onCancel={onCancel} />
      <div class="tool-actions">
        <Where all={where} onChange={setWhere} />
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

function Row({ l, sent }: { l: LessonView; sent: boolean }) {
  const [edit, setEdit] = useState(false);
  if (edit) return <Editor text={l.text} all={l.all} onSave={(text, all) => act({ kind: 'lessonEdit', id: l.id, text, all })} onCancel={() => setEdit(false)} />;
  return (
    <div class="lesson" data-lesson-id={l.id}>
      <div>
        {l.text}
        <span class="tool-sub">
          {l.all ? 'All projects' : 'This project'} · {FROM[l.from]}, {shortDate(l.at)}
          {!sent && ' · not sent, over the limit'}
        </span>
        {l.old && (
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
      <button type="button" class="icon-btn" aria-label={`Edit: ${l.text}`} title="Edit, or change where it counts" onClick={() => setEdit(true)}>
        <IconPencil size={13} />
      </button>
      <button type="button" class="icon-btn" aria-label={`Remove: ${l.text}`} title="Remove" onClick={() => act({ kind: 'lessonRemove', id: l.id })}>
        <IconTrash size={13} />
      </button>
    </div>
  );
}

/** In "Agent helpers": every lesson that counts here, and what can be done with them. */
export function LessonsList({ s }: { s: ViewState }) {
  const l = s.aids.lessons;
  const on = s.aids.on.lessons;
  const [adding, setAdding] = useState(false);
  const here = l.list.filter((x) => !x.all).length;
  const sent = l.list.slice(0, LESSONS_SENT);
  // An open question belongs to this visit.
  useEffect(() => () => store.state.aids.lessons.share && act({ kind: 'lessonsShareClose' }), []);
  return (
    <section class="project-card lessons" aria-label="Lessons">
      <div class="helper-row" data-helper="lessons">
        <div>
          Lessons <NewTag id="lessons" />
          <span class="tool-sub">What you taught the agents, sent with every new chat</span>
        </div>
        <Switch on={on} label="Lessons" onClick={() => act({ kind: 'switch', name: 'lessons', on: !on })} />
      </div>
      <div class="tool-card">
        {l.list.length === 0 && !adding && <div class="tool-sub">None yet. Correct an agent, and OpenHub offers to remember it.</div>}
        {l.list.map((x, i) => (
          <Row key={x.id} l={x} sent={i < LESSONS_SENT} />
        ))}
        {adding && <Editor text="" all={false} onSave={(text, all) => act({ kind: 'lessonAdd', text, all })} onCancel={() => setAdding(false)} />}
        {l.error && <div class="tool-sub warn">{l.error}</div>}
        {!adding && (
          <div class="tool-actions">
            <button type="button" class="btn small" onClick={() => setAdding(true)}>
              Add a lesson
            </button>
            {here > 0 && (
              <button type="button" class="btn small quiet" title="Put this project's lessons into its AGENTS.md, for everyone who works on it" onClick={() => act({ kind: 'lessonsShare' })}>
                Copy to AGENTS.md
              </button>
            )}
            {(l.list.length > 0 || l.others > 0) && (
              <button type="button" class="btn small quiet" title="Removes the lessons of every project. You are asked first." onClick={() => act({ kind: 'lessonsClear' })}>
                Remove all
              </button>
            )}
            {l.list.length > 0 && (
              <span class="tool-sub">
                {sent.length} of {LESSONS_SENT} · about {roughTokens(lessonsForAgent(sent.map((x) => x.text)))} tokens
              </span>
            )}
          </div>
        )}
      </div>
      {l.share && <Share share={l.share} someForAll={l.list.some((x) => x.all)} />}
      <div class="helper-row" data-helper="lessonsSync">
        <div>
          Sync to my other computers
          <span class="tool-sub">Through VS Code Settings Sync, with your own account. Windows and WSL on one computer always share.</span>
        </div>
        <Switch on={l.sync} label="Sync lessons to my other computers" onClick={() => act({ kind: 'lessonsSync', on: !l.sync })} />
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
        text={share.done ? `Added ${share.done === 1 ? '1 lesson' : `${share.done} lessons`} to AGENTS.md. Commit it to share.` : 'AGENTS.md already has all of them.'}
        links={[{ label: 'Open', on: () => send({ type: 'openFile', path: 'AGENTS.md' }) }]}
        close={{ on: close }}
      />
    );
  }
  return (
    <div class="tool-card" data-lesson="share">
      <strong>{share.exists ? `Add ${n === 1 ? '1 lesson' : `${n} lessons`} to AGENTS.md?` : `Create AGENTS.md with ${n === 1 ? '1 lesson' : `${n} lessons`}?`}</strong>
      <span class="tool-sub">For everyone who works on this project. Nothing is committed.</span>
      <pre class="lesson-diff">{['## Lessons', ...share.add.map((t) => `- ${t}`)].map((t) => `+ ${t}`).join('\n')}</pre>
      <div class="tool-actions">
        <button type="button" class="btn small primary" onClick={() => act({ kind: 'lessonsShareWrite' })}>
          Add to file
        </button>
        <button type="button" class="btn small quiet" onClick={close}>
          Cancel
        </button>
        {someForAll && <span class="tool-sub">Lessons for all projects stay out</span>}
      </div>
    </div>
  );
}
