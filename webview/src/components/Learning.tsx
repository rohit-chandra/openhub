import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import type { DiffLine, LearnState } from '../../../src/shared/learning';
import type { ViewState } from '../../../src/shared/protocol';
import { TWO_RUNS } from '../../../src/shared/skillTest';
import { shortDate } from '../format';
import { IconCheck, IconChevron, IconTrash } from '../icons';
import { send, store } from '../store';
import { NewTag } from './NewTag';
import { SmallCard, SmallLine } from './SmallCard';
import { SkillTestCard } from './SkillTest';
import { Switch } from './Switch';
import '../styles/learning.css';

const act = (action: AidsAction) => send({ type: 'aids', action });
const here = <T extends { engine: string; sessionId: string | undefined }>(x: T | undefined) => (x && x.engine === store.state.engine && x.sessionId === store.state.sessionId ? x : undefined);

/** What the user did that led to a rule, one line each: when, and what. */
export const Did = ({ asks }: { asks: { day: string; text: string }[] }) => (
  <ul class="skill-asks">
    {asks.map((a, i) => (
      <li key={i}>
        <span>{a.day}</span>
        <code>{a.text}</code>
      </li>
    ))}
  </ul>
);

/** After Deny: the reason goes to the agent, and can become a rule. */
function DenyWhy({ command }: { command: string }) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const box = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => box.current?.focus(), [open]);
  if (!open) return <SmallLine label="Denied" data={{ 'data-learn': 'denied' }} text={<>You denied <code>{command}</code></>} links={[{ label: 'Say why', title: 'The agent is told, and it can become a rule', on: () => setOpen(true) }]} close={{ on: () => act({ kind: 'denyClose' }) }} />;
  const go = () => text.trim() && act({ kind: 'denyWhy', text });
  return (
    <div class="deny-why" data-learn="why">
      <input
        class="card-edit"
        aria-label={`Why did you deny ${command}?`}
        ref={box}
        value={text}
        maxLength={1000}
        placeholder="Why? The agent is told"
        onInput={(e) => setText(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.isComposing) return;
          if (e.key !== 'Enter' && e.key !== 'Escape') return;
          e.preventDefault();
          e.stopPropagation();
          if (e.key === 'Enter') go();
          else act({ kind: 'denyClose' });
        }}
      />
      <button type="button" class="btn small primary" disabled={!text.trim()} onClick={go}>
        Send
      </button>
    </div>
  );
}

const Diff = ({ d }: { d: readonly DiffLine[] }) => (
  <div class="learn-diff">
    {d.map((x, i) => (
      <div key={i} class={x.sign === '+' ? 'add' : ''}>
        {x.sign} {x.text}
      </div>
    ))}
  </div>
);

/** They switched to the newer model, until the next message. */
function Moved({ l, cls }: { l: LearnState; cls?: string }) {
  const moved = here(l.moved);
  return moved ? <SmallLine label="Model" cls={cls} icon={<IconCheck size={12} />} data={{ 'data-learn': 'moved' }} text={moved.text} links={[{ label: `Back to ${moved.from}`, on: () => act({ kind: 'newerBack' }) }]} /> : null;
}

/** In the chat: the reason after Deny, a line for the user's own skill, and the usual effort. */
export function LearnLine() {
  const [l, set] = useState<LearnState>(store.state.aids.learn);
  const [at, setAt] = useState(store.state.sessionId);
  useEffect(() => store.subscribe(() => (set(store.state.aids.learn), setAt(store.state.sessionId))), []);
  void at;
  const denied = here(l.denied);
  const skill = here(l.skill);
  const changed = here(l.changed);
  const test = here(l.test);
  const habit = here(l.habit);
  const used = here(l.used);
  return (
    <>
      {denied && <DenyWhy key={denied.command} command={denied.command} />}
      {skill && (
        <SmallCard
          notice="offer"
          id={`skill-line-${skill.id}`}
          label="Change your skill"
          data={{ 'data-learn': 'skill' }}
          title={
            <>
              Add to <b>/{skill.name}</b>: <span title={skill.line}>{skill.line}</span>
            </>
          }
          primary={{ label: 'Add', title: 'The version before is kept', on: () => act({ kind: 'skillLineAdd' }) }}
          also={skill.test && { label: 'Test it first', title: TWO_RUNS, on: () => act({ kind: 'skillTest' }) }}
          note={skill.noTest}
          detail={<Diff d={skill.diff} />}
          links={[
            { label: 'Edit', on: () => act({ kind: 'skillLineEdit' }) },
            { label: 'Remember for every chat instead', on: () => act({ kind: 'skillLineRemember' }) },
          ]}
          close={{ title: 'Leave the skill as it is', on: () => act({ kind: 'skillLineNo' }) }}
        />
      )}
      {test && <SkillTestCard t={test} />}
      {changed && <SmallLine label="Skill changed" icon={<IconCheck size={12} />} data={{ 'data-learn': 'changed' }} text={`/${changed.name} changed, for every engine`} links={[{ label: 'Undo', on: () => act({ kind: 'skillLineUndo' }) }, { label: 'Open skill', on: () => act({ kind: 'skillEdit', id: changed.id }) }]} />}
      {habit && (
        <SmallCard
          notice="offer"
          id={`habit-${habit.job}`}
          label="Use your usual effort"
          data={{ 'data-learn': 'habit' }}
          title={habit.title}
          primary={{ label: 'Always', title: 'Such requests then go with this effort', on: () => act({ kind: 'habitYes' }) }}
          note="Other work keeps the effort you set. What you set by hand always wins."
          links={[{ label: 'Never suggest', on: () => act({ kind: 'habitNever' }) }]}
          close={{ title: 'Not now', on: () => act({ kind: 'habitLater' }) }}
        />
      )}
      <Moved l={l} />
      {used && <SmallLine label="Your usual effort" icon={<IconCheck size={12} />} data={{ 'data-learn': 'used' }} text={used.text} links={[{ label: 'Stop doing this', on: () => act({ kind: 'habitStop', job: used.job }) }]} />}
      {l.error && <SmallLine label="Learning" text={l.error} />}
    </>
  );
}

/** A newer version of the model in use is out: in a chat and on the start screen. */
export function NewerModel({ s }: { s: ViewState }) {
  const { learn } = s.aids;
  const newer = learn.newer?.engine === s.engine ? learn.newer : undefined;
  return (
    <>
      {/* In a chat it stands under the last reply (`LearnLine`). */}
      {s.messages.length === 0 && <Moved l={learn} cls="learn-start" />}
      {newer && (
        <SmallCard
          notice="offer"
          id={`newer-${newer.key}`}
          label="Newer model"
          data={{ 'data-learn': 'newer' }}
          title={
            <>
              <b>{newer.to}</b> is out. You use {newer.from}
            </>
          }
          primary={{ label: 'Switch', title: 'For this chat and new ones in this project', on: () => act({ kind: 'newerSwitch' }) }}
          note={newer.note}
          links={[
            { label: `Keep ${newer.from}`, on: () => act({ kind: 'newerKeep' }) },
            { label: 'Never tell me', title: 'About any newer model', on: () => act({ kind: 'newerNever' }) },
          ]}
          close={{ title: 'Not now', on: () => act({ kind: 'newerLater' }) }}
        />
      )}
    </>
  );
}

/** In the memory list: the switch. */
export function LearnRow({ on }: { on: boolean }) {
  return (
    <div class="helper-row" data-helper="learn">
      <div>
        Learn from what I do <NewTag id="learn" />
        <span class="tool-sub">What you undo, deny, rewrite and pick. You approve each rule</span>
      </div>
      <Switch on={on} label="Learn from what I do" onClick={() => act({ kind: 'switch', name: 'learn', on: !on })} />
    </div>
  );
}

export const HabitRows = ({ habits }: { habits: LearnState['habits'] }) => (
  <>
    {habits.map((h) => (
      <div class="lesson" key={h.job} data-habit={h.job}>
        <div>
          {h.text}
          <span class="tool-sub">Every engine whose model has it · {shortDate(h.at)}</span>
        </div>
        <button type="button" class="icon-btn" aria-label={`Remove: ${h.text}`} title="Stop doing this" onClick={() => act({ kind: 'habitStop', job: h.job })}>
          <IconTrash size={13} />
        </button>
      </div>
    ))}
  </>
);

/** Under an own skill: what it was before, and a way back. */
export function SkillVersions({ id, list }: { id: string; list: readonly { at: number; what: string }[] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" class="mem-fold" aria-expanded={open} onClick={() => setOpen(!open)}>
        <IconChevron size={12} class={open ? 'down' : ''} /> Versions · {list.length}
      </button>
      {open &&
        list.map((v, i) => (
          <div class="learn-version" key={v.at}>
            <span class="tool-sub">{shortDate(v.at)}</span>
            <span>{v.what}</span>
            {i === 0 ? (
              <span class="tool-sub">Now</span>
            ) : (
              <button type="button" class="small-link main" aria-label={`Go back to: ${v.what}`} onClick={() => act({ kind: 'skillBack', id, at: v.at })}>
                Go back
              </button>
            )}
          </div>
        ))}
    </>
  );
}
