import { useEffect, useState } from 'preact/hooks';
import type { NextTask } from '../../../src/shared/followUp';
import { IconChevron, IconClose, IconSpark } from '../icons';
import { send, store } from '../store';

/** The suggestion and whether a turn runs; re-renders only when those change, not with every streamed token. */
function useSuggestion(): { task: NextTask | undefined; idle: boolean; sessionId: string | undefined } {
  const pick = () => ({ task: store.state.suggestion, idle: store.state.activity === 'idle', sessionId: store.state.sessionId });
  const [v, setV] = useState(pick);
  useEffect(
    () =>
      store.subscribe(() => {
        const next = pick();
        if (next.task !== v.task || next.idle !== v.idle || next.sessionId !== v.sessionId) setV(next);
      }),
    [v],
  );
  return v;
}

/** Cards the user opened, by id: a re-render does not fold them. */
const opened = new Set<string>();

/**
 * "Next step" under the answer of the turn it came from: one task the agent noticed but left alone
 * (see `src/shared/followUp.ts`), folded to a line like the other cards. Never while a turn runs.
 */
export function SuggestedNextCard({ replyIds }: { replyIds: string[] }) {
  const { task, idle, sessionId } = useSuggestion();
  const [, again] = useState(0);
  if (!task || !idle || task.sessionId !== sessionId || !replyIds.includes(task.afterId)) return null;
  const open = opened.has(task.id);
  const act = (action: 'new' | 'here' | 'dismiss') => send({ type: 'suggestion', id: task.id, action });
  return (
    <div class={`change-card next-card ${open ? 'open' : ''}`} role="group" aria-label="Suggested next step" data-next={task.id}>
      <div class="change-head">
        <button type="button" class="change-toggle" aria-expanded={open} title={open ? 'Fold' : task.text} onClick={() => (open ? opened.delete(task.id) : opened.add(task.id), again((n) => n + 1))}>
          <IconChevron size={12} class="change-chev" />
          <IconSpark size={13} class="next-icon" />
          <span class="next-title">Next step</span>
          {!open && <span class="next-line">{task.text}</span>}
        </button>
        <span class="change-head-actions">
          <button type="button" class="btn small next-new" title="Start a new session with this task and a short summary of this one" onClick={() => act('new')}>
            New session
          </button>
          <button type="button" class="btn small next-here" title="Send this task as your next message here" onClick={() => act('here')}>
            Do it
          </button>
          <button type="button" class="icon-btn" title="Dismiss" aria-label="Dismiss this suggestion" onClick={() => act('dismiss')}>
            <IconClose size={12} />
          </button>
        </span>
      </div>
      {open && (
        <>
          <p class="next-text">{task.text}</p>
          <div class="change-foot">
            <span class="change-foot-text muted">Suggested because the reply left this open.</span>
            <button type="button" class="bg-link" onClick={() => send({ type: 'suggestNext', on: false })}>
              Turn off suggestions
            </button>
          </div>
        </>
      )}
    </div>
  );
}
