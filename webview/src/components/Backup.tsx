import { useEffect, useState } from 'preact/hooks';
import { billingLine } from '../../../src/shared/backup';
import type { BackupCard as Card } from '../../../src/shared/backup';
import type { ReplyToolsAction } from '../../../src/shared/replyTools';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { IconClose } from '../icons';
import { send, store } from '../store';
import '../styles/replyTools.css';

const act = (action: ReplyToolsAction) => send({ type: 'replyTools', action });

/** "9:00 PM", with the day when it is not today. */
export function resetLabel(at: number, now = Date.now()): string {
  const d = new Date(at);
  const time = d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  return d.toDateString() === new Date(now).toDateString() ? time : `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })}, ${time}`;
}

const ENGINE_SHORT: Partial<Record<Card['engine'], string>> = { codex: 'Codex', 'vscode-lm': 'Copilot' };
const engineName = (e: Card['engine']) => ENGINE_SHORT[e] ?? ENGINE_LABELS[e];

/** At the end of a chat whose reply ended on a plan limit or an outage: go on elsewhere, or wait. */
export function BackupCard() {
  const pick = () => store.state.replyTools.backup.cards.find((c) => c.engine === store.state.engine && c.sessionId === store.state.sessionId);
  const [card, setCard] = useState(pick);
  useEffect(() => store.subscribe(() => setCard(pick())), []);
  if (!card) return null;
  const t = card.target;
  const reset = card.resetAt ? resetLabel(card.resetAt) : undefined;
  const close = (
    <button type="button" class="icon-btn" aria-label="Close" title="Close" onClick={() => act({ kind: 'backupDismiss', id: card.id })}>
      <IconClose size={12} />
    </button>
  );
  if (card.status === 'waiting')
    return (
      <section class="tool-card" aria-label="Plan limit" data-backup="waiting">
        <div class="tool-head">
          <strong>Waiting until {reset}</strong>
          {close}
        </div>
        <div class="tool-sub">Your message is sent when the limit resets. VS Code has to be open then.</div>
      </section>
    );
  if (card.status === 'moved')
    return (
      <section class="tool-card" aria-label="Backup model" data-backup="moved">
        <div class="tool-head">
          <strong>{card.title}</strong>
          {close}
        </div>
        <div class="tool-sub">A condensed copy of your chat came along.</div>
        {card.from && (
          <div class="tool-actions">
            <button type="button" class="btn small" onClick={() => act({ kind: 'backupBack', id: card.id })}>
              Back to {card.from.name}
            </button>
            {reset && <span class="tool-sub">Its limit resets at {reset}</span>}
          </div>
        )}
      </section>
    );
  return (
    <section class="tool-card" aria-label={card.title} data-backup={card.status}>
      <div class="tool-head">
        <strong>{card.title}</strong>
        {close}
      </div>
      <div class="tool-sub">
        {reset ? `Resets at ${reset}. ` : card.kind === 'limit' ? 'The provider did not say when it resets. ' : ''}Your message is kept.
      </div>
      <div class="tool-actions">
        {t ? (
          <button type="button" class="btn small primary" disabled={card.status === 'moving'} onClick={() => act({ kind: 'backupContinue', id: card.id })}>
            {card.status === 'moving' ? 'Moving…' : `Continue with ${t.name} on ${engineName(t.engine)}`}
          </button>
        ) : (
          <button type="button" class="btn small primary" onClick={() => act({ kind: 'backupPick' })}>
            Choose a backup model
          </button>
        )}
        {reset && (
          <button type="button" class="btn small" disabled={card.status === 'moving'} onClick={() => act({ kind: 'backupWait', id: card.id })}>
            Wait for the reset
          </button>
        )}
      </div>
      {t && <div class={`tool-sub ${card.billing === 'billed' ? 'warn' : ''}`}>{billingLine(t, card.billing)}</div>}
    </section>
  );
}
