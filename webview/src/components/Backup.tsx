import { useEffect, useState } from 'preact/hooks';
import { billingLine } from '../../../src/shared/backup';
import type { BackupCard as Card } from '../../../src/shared/backup';
import type { ReplyToolsAction } from '../../../src/shared/replyTools';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { send, store } from '../store';
import { SmallCard } from './SmallCard';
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
  const close = { title: 'Close', on: () => act({ kind: 'backupDismiss', id: card.id }) };
  if (card.status === 'waiting') return <SmallCard notice="broke" keep label="Plan limit" data={{ 'data-backup': 'waiting' }} title={`Waiting until ${reset}`} note="Your message goes out then, if VS Code is open." close={close} />;
  if (card.status === 'moved')
    return (
      <SmallCard
        notice="broke"
        keep
        label="Backup model"
        data={{ 'data-backup': 'moved' }}
        title={card.title}
        note={`A condensed copy of your chat came along.${reset && card.from ? ` The limit resets at ${reset}.` : ''}`}
        primary={card.from ? { label: `Back to ${card.from.name}`, soft: true, on: () => act({ kind: 'backupBack', id: card.id }) } : undefined}
        close={close}
      />
    );
  const moving = card.status === 'moving';
  return (
    <SmallCard
      notice="broke"
      keep
      label={card.title}
      tone="warn"
      data={{ 'data-backup': card.status }}
      title={card.title}
      primary={t ? { label: moving ? 'Moving…' : `Use ${t.name}`, title: `Continue with ${t.name} on ${engineName(t.engine)}. Your message is kept.`, disabled: moving, on: () => act({ kind: 'backupContinue', id: card.id }) } : { label: 'Choose a model', title: 'Choose a backup model. Your message is kept.', on: () => act({ kind: 'backupPick' }) }}
      links={[!!reset && { label: 'Wait', title: 'Send the message by itself when the limit resets', disabled: moving, on: () => act({ kind: 'backupWait', id: card.id }) }]}
      note={
        <>
          {reset ? `Resets ${reset}. ` : card.kind === 'limit' ? 'No reset time given. ' : ''}
          {t && <span class={card.billing === 'billed' ? 'warn' : undefined}>{`${t.name}: ${billingLine(t, card.billing).replace(/^./, (c) => c.toLowerCase())}.`}</span>}
        </>
      }
      close={close}
    />
  );
}
