import { useEffect, useState } from 'preact/hooks';
import { keepsPartialTurn, markKey, stoppedLine, stoppedTime } from '../../../src/shared/sessionStates';
import type { SessionMark } from '../../../src/shared/sessionStates';
import { IconAsked } from '../sessionIcons';
import { send, store } from '../store';
import { SmallCard } from './SmallCard';
import '../styles/sessions.css';

/** The open session's mark; re-renders only when it changes, not with every streamed token. */
function useOpenMark(): SessionMark | undefined {
  const pick = () => (store.state.sessionId ? store.state.sessionMarks?.[markKey(store.state.engine, store.state.sessionId)] : undefined);
  const [mark, setMark] = useState(pick);
  useEffect(
    () =>
      store.subscribe(() => {
        const next = pick();
        if (next !== mark) setMark(next);
      }),
    [mark],
  );
  return mark;
}

/** Whether the open session's last turn was cut off by a reload (its card replaces the Retry row). */
export function openStopped(): boolean {
  const s = store.state;
  return !!s.sessionId && !!s.sessionMarks?.[markKey(s.engine, s.sessionId)]?.stopped;
}

/** "Asked you a question" next to the footer icons of the reply that asked it. */
export function AskedPill({ replyId }: { replyId: string }) {
  const mark = useOpenMark();
  if (!mark?.asked || (mark.asked.messageId && mark.asked.messageId !== replyId)) return null;
  return (
    <span class="asked-pill" title="This reply ends by asking you something. Answering clears it; it counts under Needs you until then.">
      <IconAsked size={11} />
      Asked you a question
    </span>
  );
}

/**
 * The card at the end of a conversation whose turn VS Code's reload cut off. Engines that keep
 * the half-finished turn in their own history can continue it; the others can only start over.
 */
export function ResumeCard({ busy }: { busy: boolean }) {
  const mark = useOpenMark();
  const stopped = mark?.stopped;
  if (!stopped || busy) return null;
  const engine = store.state.engine;
  const keeps = keepsPartialTurn(engine);
  const retry = () => send({ type: 'resumeTurn', action: 'retry' });
  return (
    <SmallCard
      notice="broke"
      keep
      label="Reply cut off by a reload"
      cls="resume-card"
      id={`resume-${stopped.at}`}
      title={`Stopped when VS Code reloaded at ${stoppedTime(stopped.at)}`}
      note={keeps ? 'A step that was cut off may run again.' : "It can't be continued."}
      primary={keeps ? { label: 'Continue', title: 'Ask the agent to pick up where it stopped', on: () => send({ type: 'resumeTurn', action: 'continue' }) } : { label: 'Try again', title: 'Send your last message again', on: retry }}
      links={[keeps && { label: 'Start over', title: 'Send your last message again', on: retry }]}
      close={{ on: () => send({ type: 'resumeTurn', action: 'dismiss' }) }}
      detail={stoppedLine(engine, stopped.files)}
    />
  );
}

/** Cut replies the user said no to, in this window. */
const left = new Set<string>();

/** The last message of the open conversation, when its connection ended before it did. */
function cutReply(): { id: string; by: string } | undefined {
  const last = store.state.messages.at(-1);
  return last?.role === 'assistant' && last.cutBy && !left.has(last.id) ? { id: last.id, by: last.cutBy } : undefined;
}

/** Over the message box when the connection to the provider broke in the middle of an answer: without it half an answer looks like a whole one. */
export function CutCard({ busy }: { busy: boolean }) {
  const [cut, setCut] = useState(cutReply);
  useEffect(
    () =>
      store.subscribe(() => {
        const next = cutReply();
        setCut((now) => (now?.id === next?.id ? now : next));
      }),
    [],
  );
  if (!cut || busy) return null;
  const close = () => {
    left.add(cut.id);
    setCut(undefined);
  };
  return (
    <SmallCard
      notice="broke"
      keep
      label="The reply was cut off"
      tone="warn"
      cls="cut-card"
      id={`cut-${cut.id}`}
      title="The reply was cut off"
      note={`The connection to ${cut.by} ended before it was complete.`}
      primary={{ label: 'Continue', title: 'Ask for the rest', on: () => send({ type: 'continueReply' }) }}
      close={{ on: close }}
    />
  );
}
