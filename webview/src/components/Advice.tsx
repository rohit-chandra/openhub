import { useEffect, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { cacheOffCost, endsIn, signInEndsSoon } from '../../../src/shared/promptCache';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { IconClose, IconUser, IconWarn } from '../icons';
import { send, store } from '../store';
import '../styles/guard.css';
import '../styles/localModels.css';

/** Prompt caching is on with every engine by default: this shows only when it was switched off, or looks off in what was billed. */
export function CacheOffNotice() {
  const pick = () => (store.state.advice.cacheOff?.engine === store.state.engine ? store.state.advice.cacheOff : undefined);
  const [card, setCard] = useState(pick);
  useEffect(() => store.subscribe(() => setCard(pick())), []);
  if (!card) return null;
  const many = card.names.length > 1;
  const engine = ENGINE_LABELS[card.engine];
  return (
    <section class="guard-card warn cache-off" aria-label="Prompt caching">
      <div class="guard-head">
        <IconWarn size={15} />
        <span class="guard-title">
          {card.seen ? 'Prompt caching looks off' : card.partly ? 'Prompt caching is limited' : 'Prompt caching is off'} for {engine}
        </span>
        <button type="button" class="icon-btn guard-close" aria-label="Dismiss" title="Hide until VS Code starts again" onClick={() => send({ type: 'advice', action: 'cacheDismiss' })}>
          <IconClose size={12} />
        </button>
      </div>
      <p class="guard-text">
        {card.seen ? (
          `The last ${card.seen} replies from ${card.model} read nothing from the cache.`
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
        {cacheOffCost(card)}
      </p>
      <div class="guard-actions">
        {card.keepOn && (
          <button type="button" class="btn primary" onClick={() => send({ type: 'advice', action: 'cacheOn' })}>
            Turn caching on
          </button>
        )}
        <button type="button" class="btn quiet" onClick={() => send({ type: 'advice', action: 'cacheKeep' })}>
          {card.seen ? "Don't tell me again" : 'Keep it off'}
        </button>
      </div>
      <p class="guard-foot">
        {card.seen
          ? 'OpenHub found no switch on this computer, so the provider or a gateway in between decides it. Check the settings there, or choose another provider for this model.'
          : `Recommended: turn it on. That applies to ${engine} in OpenHub only; your own settings files are not changed.`}
      </p>
    </section>
  );
}

/** Above the message box in the last three days of a subscription sign-in, for a CLI that says when it ends. */
export function SignInEndsSoon({ s }: { s: ViewState }) {
  const now = Date.now();
  const at = s.auth?.engine === s.engine && s.auth.signedIn && s.auth.billing === 'subscription' ? s.auth.expiresAt : undefined;
  if (!at || !signInEndsSoon(at, s.advice.signInSnoozedUntil, now)) return null;
  const d = new Date(at);
  const later = () => send({ type: 'advice', action: 'signInLater' });
  return (
    <div class="callout account auth-bar ends-soon" role="region" aria-label="Sign-in">
      <IconUser size={15} />
      <div class="ends-soon-text">
        <p class="callout-title">Your Claude sign-in expires {endsIn(at, now)}</p>
        <p>
          On {d.toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric' })} at {d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}. Sign in again now so that it does not end in the middle of your work.
        </p>
        <div class="callout-actions">
          <button type="button" class="btn primary" onClick={() => send({ type: 'signIn' })}>
            Sign in again
          </button>
          <button type="button" class="btn quiet" onClick={later}>
            Remind me tomorrow
          </button>
        </div>
      </div>
      <button type="button" class="icon-btn" aria-label="Remind me tomorrow" title="Remind me tomorrow" onClick={later}>
        <IconClose size={12} />
      </button>
    </div>
  );
}
