import { useEffect, useState } from 'preact/hooks';
import { elsewhereCard, elsewhereLine, lasted } from '../../../src/shared/elsewhere';
import type { ViewState } from '../../../src/shared/protocol';
import { useTick } from '../hooks';
import { IconClose, IconTerminal } from '../icons';
import { messageBox } from '../messageBox';
import { send } from '../store';
import { queuedHere } from './Queue';
import '../styles/localModels.css';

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
      <div class="status-line elsewhere-line" role="status" data-state={at.state}>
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
    <div class="callout account auth-bar ends-soon elsewhere" role="region" aria-label={card.title} data-state={at.state}>
      <IconTerminal size={15} />
      <div class="ends-soon-text">
        <p class="callout-title">{card.title}</p>
        <p>{card.text}</p>
        <div class="callout-actions">
          {card.later && (
            <button type="button" class="btn primary" onClick={() => messageBox.get()?.later()}>
              {card.later}
            </button>
          )}
          <button type="button" class={`btn ${card.later ? 'quiet' : 'primary'}`} title="Go on in a copy of this session. The original stays where it is open." onClick={copy}>
            Use a copy
          </button>
          {card.here && (
            <button type="button" class="btn quiet" onClick={here}>
              {card.here}
            </button>
          )}
        </div>
      </div>
      <button type="button" class="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={close}>
        <IconClose size={12} />
      </button>
    </div>
  );
}
