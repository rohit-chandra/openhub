import { useEffect, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import { WORK_COMMAND_CHARS, WORK_ENGINES_TEXT, WORK_OFFER_KEY, checksWork, triedText } from '../../../src/shared/doneChecks';
import type { WorkCommand, WorkView } from '../../../src/shared/doneChecks';
import type { ViewState } from '../../../src/shared/protocol';
import { formatStepMs } from '../../../src/shared/steps';
import { useTick } from '../hooks';
import { IconCheck, IconInfo, IconTrash } from '../icons';
import { send, store } from '../store';
import { NewTag } from './NewTag';
import { useOffer } from './NoticeStack';
import { SmallCard, SmallLine } from './SmallCard';
import type { SmallCardProps } from './SmallCard';
import { strongerHere, withOffer } from './Stronger';
import { Switch } from './Switch';
import '../styles/workCheck.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

const Output = ({ text }: { text: string }) => (
  <pre class="done-output" tabIndex={0} aria-label="What the checks printed">
    {text}
  </pre>
);

/** Under a reply that changed code: the offer, the running check, and what came of it. */
export function DoneLine() {
  const pick = () => {
    const s = store.state;
    const v = s.aids.work.view;
    return v && v.engine === s.engine && v.sessionId === s.sessionId && s.activity === 'idle' ? v : undefined;
  };
  const [v, setV] = useState(pick);
  const [solved, setSolved] = useState(!!strongerHere()?.solved);
  const [, setModel] = useState(store.state.model);
  useEffect(() => store.subscribe(() => (setV(pick()), setSolved(!!strongerHere()?.solved), setModel(store.state.model))), []);
  if (!v) return null;
  if (v.status === 'offer') return <Offer v={v} />;
  if (v.status === 'running' && !v.asked) return <Running v={v} />;
  if (v.status === 'failed') {
    const again = { label: v.tries ? 'Try again' : 'Send to agent', title: v.asked ? 'Sends what it printed to the agent' : 'Sends what the checks printed to the agent, and checks again after its reply', on: () => act({ kind: 'workAgain' }) };
    const output = v.output && <Output text={v.output} />;
    const card: SmallCardProps = {
      notice: 'warn',
      keep: true,
      id: `work:${v.sessionId}`,
      label: "The project's checks fail",
      tone: 'warn',
      data: { 'data-check': 'failed' },
      title: v.title,
      note: triedText(v),
      primary: { ...again, soft: true },
      close: { title: 'Leave it as it is', on: () => act({ kind: 'workClose' }) },
      detail: output,
    };
    return <SmallCard {...withOffer(card, v.offer, [again], <>{triedText(v)}{output}</>)} />;
  }
  const passed = v.status === 'passed';
  if (v.asked) return <Asked v={v} />;
  // "Opus 5.6 solved it" says it already.
  if (passed && solved) return null;
  return (
    <SmallLine
      key={v.title}
      label="The project's checks"
      cls="done-line"
      data={{ 'data-check': v.status }}
      icon={passed ? <IconCheck size={12} /> : <IconInfo size={12} />}
      text={[v.title, v.ms && formatStepMs(v.ms)].filter(Boolean).join(' · ')}
      more={v.output ? 'Show' : undefined}
      detail={v.output && <Output text={v.output} />}
    />
  );
}

function Offer({ v }: { v: WorkView }) {
  if (!useOffer(store.state, WORK_OFFER_KEY, true)) return null;
  return (
    <SmallLine
      label="Check the work after a change"
      cls="done-line"
      data={{ 'data-check': 'offer' }}
      text={v.title}
      main={{ label: 'Turn on', title: "Runs the project's own commands on this computer after each reply that changed code. A failure goes to the agent once.", on: () => act({ kind: 'workOn' }) }}
      close={{ title: 'Do not offer this again. It stays in Agent helpers.', on: () => act({ kind: 'workNo' }) }}
    />
  );
}

/** The user had it run from the line about what the reply claims: its result stays in that line. */
function Asked({ v }: { v: WorkView }) {
  const running = v.status === 'running';
  useTick(running, 1000);
  const now = Date.now();
  const s = Math.max(0, Math.round((now - (v.startedAt ?? now)) / 1000));
  return (
    <SmallCard
      notice="warn"
      id={`asked:${v.sessionId}`}
      label="The check you asked for"
      tone="quiet"
      pending={running}
      data={{ 'data-check': v.status }}
      title={v.title}
      meta={running ? (s < 60 ? `${s}s` : formatStepMs(s * 1000)) : v.ms ? formatStepMs(v.ms) : undefined}
      primary={running ? { label: 'Stop', soft: true, on: () => act({ kind: 'workStop' }) } : undefined}
      close={running ? undefined : { on: () => act({ kind: 'workClose' }) }}
      detail={v.output && <Output text={v.output} />}
    />
  );
}

function Running({ v }: { v: WorkView }) {
  useTick(true, 1000);
  const now = Date.now();
  const s = Math.max(0, Math.round((now - (v.startedAt ?? now)) / 1000));
  return (
    <SmallLine
      label="The project's checks"
      cls="done-line"
      role="status"
      data={{ 'data-check': 'running' }}
      icon={<span class="spinner" />}
      text={
        <>
          {v.title} <span aria-hidden="true">· {s < 60 ? `${s}s` : formatStepMs(s * 1000)}</span>
        </>
      }
      links={[{ label: 'Stop', on: () => act({ kind: 'workStop' }) }]}
    />
  );
}

/* --------------------------------------------------------------- the switch */

/** The first row of "Agent helpers". */
export function WorkRow({ s }: { s: ViewState }) {
  const { commands, error } = s.aids.work;
  const [open, setOpen] = useState(false);
  const on = s.aids.on.checkWork;
  const picked = commands.filter((c) => c.on).map((c) => c.command);
  return (
    <li data-helper="checkWork">
      <div class="helper-row">
        <div>
          Check the work after a change <NewTag id="checkWork" />
          <span class="tool-sub">
            {!checksWork(s.engine) ? WORK_ENGINES_TEXT : picked.length ? picked.join(', ') : commands.length ? 'No command chosen' : 'No test or lint command found'} ·{' '}
            <button type="button" class="small-link main" aria-expanded={open} onClick={() => setOpen(!open)}>
              Choose
            </button>
          </span>
        </div>
        <Switch on={on} label="Check the work after a change" onClick={() => act({ kind: 'switch', name: 'checkWork', on: !on })} />
      </div>
      {open && <Choose commands={commands} error={error} />}
    </li>
  );
}

function Choose({ commands, error }: { commands: WorkCommand[]; error: string | undefined }) {
  const [draft, setDraft] = useState('');
  // It is in the list now: the box is free for the next one.
  useEffect(() => setDraft(''), [commands.length]);
  return (
    <div class="tool-card done-choose">
      {commands.map((c) => (
        <div class="done-command" key={c.command}>
          <label>
            <input type="checkbox" checked={c.on} onChange={(e) => act({ kind: 'workPick', command: c.command, on: e.currentTarget.checked })} />
            <code>{c.command}</code>
          </label>
          {c.kind === 'own' && (
            <button type="button" class="icon-btn" aria-label={`Remove: ${c.command}`} title="Remove" onClick={() => act({ kind: 'workRemove', command: c.command })}>
              <IconTrash size={13} />
            </button>
          )}
        </div>
      ))}
      <form
        class="done-add"
        onSubmit={(e) => {
          e.preventDefault();
          if (draft.trim()) act({ kind: 'workAdd', command: draft });
        }}
      >
        <input class="card-edit" aria-label="Another command" placeholder="Another command" maxLength={WORK_COMMAND_CHARS} value={draft} onInput={(e) => setDraft(e.currentTarget.value)} />
        <button type="submit" class="btn small" disabled={!draft.trim()}>
          Add
        </button>
      </form>
      {error && <div class="tool-sub warn">{error}</div>}
      <div class="tool-sub">{WORK_ENGINES_TEXT}, on this computer, without asking each time. 10 minutes at most each.</div>
    </div>
  );
}
