import type { ChatMessage, SandboxReview } from '../../../src/shared/types';
import { IconShield } from '../icons';
import { send } from '../store';
import { useStore } from '../hooks';
import { CopyIcon } from './Ask';
import { SmallLine } from './SmallCard';

/**
 * Codex in Auto mode, under the reply: what its own reviewer let out of the sandbox, in one quiet
 * line, and one for each thing it refused, which the user can allow once while it is the latest reply.
 */
export function SandboxReviews({ replies, last }: { replies: ChatMessage[]; last: boolean }) {
  const reviews = replies.flatMap((m) => m.reviews ?? []);
  if (!reviews.length) return null;
  const allowed = reviews.filter((r) => r.allowed);
  // Tried again and let through in the same reply: nothing was refused in the end.
  const refused = reviews.filter((r) => !r.allowed && !allowed.some((a) => a.text === r.text));
  return (
    <div class="sandbox-reviews">
      {allowed.length > 0 && (
        <SmallLine
          label="Codex's reviewer"
          cls="sandbox-review"
          icon={<IconShield size={13} />}
          text={allowedText(allowed)}
          more="Show"
          detail={
            <ul>
              {allowed.map((r) => (
                <li key={r.id}>{r.command ? <code>{r.text}</code> : r.text}</li>
              ))}
            </ul>
          }
        />
      )}
      {refused.map((r) => (
        <Refused key={r.id} review={r} last={last} />
      ))}
    </div>
  );
}

export function allowedText(allowed: SandboxReview[]): string {
  const n = allowed.length;
  return allowed.every((r) => r.command) ? `Codex's reviewer let ${n} ${n === 1 ? 'command' : 'commands'} out of the sandbox` : `Codex's reviewer let ${n} ${n === 1 ? 'step' : 'steps'} out of the sandbox`;
}

function Refused({ review: r, last }: { review: SandboxReview; last: boolean }) {
  const s = useStore();
  const open = last && !r.allowedOnce && s.activity === 'idle';
  return (
    <SmallLine
      label="Refused by Codex's reviewer"
      cls="sandbox-review refused"
      icon={<IconShield size={13} />}
      text={
        <>
          Refused: {r.command ? <code>{r.text}</code> : r.text}
          {r.command && <CopyIcon text={r.text} />}
          {r.allowedOnce && ' · you allowed it once'}
        </>
      }
      main={open ? { label: 'Allow once', title: 'Tell Codex that it may do this, one time', on: () => send({ type: 'reviewAllow', reviewId: r.id }) } : undefined}
      more={r.why ? 'Why' : undefined}
      detail={r.why}
    />
  );
}
