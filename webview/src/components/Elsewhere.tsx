import { useEffect, useState } from 'preact/hooks';
import { elsewhereCard } from '../../../src/shared/elsewhere';
import type { ViewState } from '../../../src/shared/protocol';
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
  if (!at || s.elsewhere.closed.includes(at.sessionId)) return null;
  const card = elsewhereCard(s.engine, at, { draft: messageBox.get()?.draft ?? false, waiting: queuedHere(s).length > 0 });
  const copy = () => send({ type: 'elsewhere', action: { do: 'copy', text: messageBox.get()?.take() ?? '' } });
  const close = () => send({ type: 'elsewhere', action: { do: 'close' } });
  return (
    <div class="callout account auth-bar ends-soon elsewhere" role="region" aria-label="Open in a terminal" data-state={at.state}>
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
          <button type="button" class={`btn ${card.later ? 'quiet' : 'primary'}`} title="Go on in a copy of this session. The terminal keeps the original." onClick={copy}>
            Use a copy
          </button>
        </div>
      </div>
      <button type="button" class="icon-btn" aria-label="Dismiss" title="Dismiss" onClick={close}>
        <IconClose size={12} />
      </button>
    </div>
  );
}
