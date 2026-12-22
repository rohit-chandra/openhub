import type { RefObject } from 'preact';
import { useEffect } from 'preact/hooks';

/** When Enter last sent a message from this view (`performance.now()`). */
let enteredAt: number | undefined;
export function noteEnter(): void {
  enteredAt = performance.now();
}

const reported = new Set<string>();

/**
 * Says once per streaming message when its first text was painted, so the host can tell how long
 * the chat itself took (see `TurnTimer.painted`). Nothing is said while the chat is hidden:
 * nothing is painted then.
 */
export function useFirstPaint(el: RefObject<HTMLElement | null>, visible: boolean, report: (messageId: string, sinceEnter: number | undefined) => void): void {
  useEffect(() => {
    const id = visible && !document.hidden ? el.current?.closest<HTMLElement>('[data-message-id]')?.dataset.messageId : undefined;
    if (!id || reported.has(id)) return;
    if (reported.size > 500) reported.clear();
    reported.add(id);
    // The frame's callback runs just before it is painted, a task queued from it just after.
    requestAnimationFrame(() => {
      setTimeout(() => {
        const since = enteredAt === undefined ? undefined : Math.round(performance.now() - enteredAt);
        report(id, since);
      }, 0);
    });
  }, [visible]);
}
