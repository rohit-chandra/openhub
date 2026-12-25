import { useEffect, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { cacheOffCost, endsIn, signInEndsSoon } from '../../../src/shared/promptCache';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { send, store } from '../store';
import { SmallCard } from './SmallCard';

/** Prompt caching is on with every engine by default: this shows only when it was switched off, or looks off in what was billed. */
export function CacheOffNotice() {
  const pick = () => (store.state.advice.cacheOff?.engine === store.state.engine ? store.state.advice.cacheOff : undefined);
  const [card, setCard] = useState(pick);
  useEffect(() => store.subscribe(() => setCard(pick())), []);
  if (!card) return null;
  const many = card.names.length > 1;
  const engine = ENGINE_LABELS[card.engine];
  return (
    <SmallCard
      notice="warn"
      label="Prompt caching"
      cls="cache-off"
      tone="warn"
      id={`cache-${card.engine}`}
      title={card.seen ? 'Prompt caching looks off' : card.partly ? 'Prompt caching is limited' : 'Prompt caching is off'}
      note={card.partly ? 'Long chats can cost more.' : card.plan ? 'Your plan’s limits run out faster.' : 'Every step pays full price.'}
      primary={card.keepOn ? { label: 'Turn on', title: 'Turn prompt caching on in OpenHub', on: () => send({ type: 'advice', action: 'cacheOn' }) } : undefined}
      links={[{ label: card.seen ? "Don't tell me again" : 'Keep it off', on: () => send({ type: 'advice', action: 'cacheKeep' }) }]}
      close={{ title: 'Not again today; closing it twice keeps it away', on: () => send({ type: 'advice', action: 'cacheDismiss' }) }}
      detail={
        <>
          {card.seen ? (
            `The last ${card.seen} replies from ${card.model} read nothing from the cache of ${engine}.`
          ) : (
            <>
              {card.names.map((n, i) => (
                <>
                  {i > 0 && ' and '}
                  <code>{n}</code>
                </>
              ))}{' '}
              {many ? 'are' : 'is'} set {card.where}.
            </>
          )}{' '}
          {cacheOffCost(card)}{' '}
          {card.seen
            ? 'OpenHub found no switch on this computer, so the provider or a gateway in between decides it. Check the settings there, or choose another provider for this model.'
            : `Recommended: turn it on. That applies to ${engine} in OpenHub only; your own settings files are not changed.`}
        </>
      }
    />
  );
}

/** Above the message box in the last three days of a subscription sign-in, for a CLI that says when it ends. */
export function SignInEndsSoon({ s }: { s: ViewState }) {
  const now = Date.now();
  const at = s.auth?.engine === s.engine && s.auth.signedIn && s.auth.billing === 'subscription' ? s.auth.expiresAt : undefined;
  if (!at || !signInEndsSoon(at, s.advice.signInSnoozedUntil, now)) return null;
  const d = new Date(at);
  const later = () => send({ type: 'advice', action: 'signInLater' });
  const when = `${d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at ${d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`;
  return <SmallCard notice="warn" label="Sign-in" cls="ends-soon" title={<span title={`On ${when}. Signing in again now keeps it from ending in the middle of your work.`}>Claude sign-in expires {endsIn(at, now)}</span>} primary={{ label: 'Sign in again', on: () => send({ type: 'signIn' }) }} close={{ title: 'Remind me tomorrow', on: later }} />;
}
