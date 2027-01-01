import { useEffect, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import { claimButton, claimNote, claimTitle } from '../../../src/shared/claimCheck';
import { send, store } from '../store';
import { SmallCard } from './SmallCard';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** The reply says that a check ran or passed, and its steps do not bear that out. */
export function ClaimCard() {
  const pick = () => {
    const s = store.state;
    const c = s.aids.claim;
    return c && c.engine === s.engine && c.sessionId === s.sessionId && s.activity === 'idle' ? c : undefined;
  };
  const [v, setV] = useState(pick);
  useEffect(() => store.subscribe(() => setV(pick())), []);
  if (!v) return null;
  return (
    <SmallCard
      notice="warn"
      keep
      id={`claim:${v.replyId}`}
      label="What the reply claims"
      tone="warn"
      data={{ 'data-claim': v.why }}
      title={claimTitle(v)}
      note={claimNote(v)}
      primary={{ label: claimButton(v.kind), title: v.command ? `Runs ${v.command} on this computer` : 'Asks the agent to run it', on: () => act({ kind: 'claimRun' }) }}
      close={{ title: 'Leave it as it is', on: () => act({ kind: 'claimClose' }) }}
      detail={
        <pre class="done-output" tabIndex={0} aria-label="The steps of this reply and the last run">
          {v.detail}
        </pre>
      }
    />
  );
}
