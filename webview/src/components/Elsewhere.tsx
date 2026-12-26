import { Say } from './Say';
import { useEffect, useState } from 'preact/hooks';
import { elsewhereCard, elsewhereLine, lasted } from '../../../src/shared/elsewhere';
import type { ViewState } from '../../../src/shared/protocol';
import { useTick } from '../hooks';
import { IconTerminal } from '../icons';
import { messageBox } from '../messageBox';
import { send } from '../store';
import { queuedHere } from './Queue';
import { SmallCard } from './SmallCard';

const COPY_TITLE = 'Go on in a copy of this session. The original stays where it is open.';

/** Over the message box while another program has the open session too: what that means here, and ways to go on. */
export function OpenElsewhere({ s }: { s: ViewState }) {
  const [, redraw] = useState(0);
  useEffect(() => messageBox.onChange(() => redraw((n) => n + 1)), []);
  const at = s.elsewhere.sessions.find((x) => x.sessionId === s.sessionId);
  // Seconds count while a reply is written there; how long it has been idle needs no more than minutes.
  useTick(!!at?.since, at?.state === 'busy' ? 1000 : 30_000);
  if (!at) return null;
  const now = Date.now();
  if (at.shared) {
    return (
      <div class="status-line elsewhere-line" data-state={at.state}>
        <Say text={elsewhereLine(at)} />
        <IconTerminal size={13} class="status-icon" />
        <span class="status-text">{elsewhereLine(at)}</span>
        {at.since && (
          <span class="status-time" aria-hidden="true">
            · {lasted(now - at.since)}
          </span>
        )}
      </div>
    );
  }
  if (s.elsewhere.closed.includes(at.sessionId)) return null;
  const draft = messageBox.get()?.draft ?? false;
  const waiting = queuedHere(s).length > 0;
  const card = elsewhereCard(s.engine, at, { draft, waiting }, now);
  const copy = () => send({ type: 'elsewhere', action: { do: 'copy', text: messageBox.get()?.take() ?? '' } });
  const here = () => {
    send({ type: 'elsewhere', action: { do: 'here' } });
    if (at.state === 'busy' && draft) messageBox.get()?.send();
  };
  const close = () => send({ type: 'elsewhere', action: { do: 'close' } });
  return (
    <SmallCard
      notice="stops"
      keep
      label={card.title}
      cls="elsewhere"
      id={`elsewhere-${at.sessionId}`}
      data={{ 'data-state': at.state }}
      title={card.title}
      meta={at.state === 'busy' && at.since ? lasted(now - at.since) : undefined}
      note={card.note}
      detail={card.text}
      primary={card.later ? { label: card.later, on: () => messageBox.get()?.later() } : { label: 'Use a copy', title: COPY_TITLE, on: copy }}
      links={[card.later ? { label: 'Use a copy', title: COPY_TITLE, on: copy } : undefined, card.here ? { label: card.here, on: here } : undefined]}
      close={{ on: close }}
    />
  );
}
