/** What a card over the message box needs from it. Set by `Composer`, read by `Elsewhere`. */
export interface MessageBox {
  /** It holds something to send. */
  draft: boolean;
  /** Send what is in it, like the Send button. */
  send(): void;
  /** Queue what is in it. */
  later(): void;
  /** Empty it and return its text (the attachments stay with the host). */
  take(): string;
}

let box: MessageBox | undefined;
const listeners = new Set<() => void>();

export const messageBox = {
  get: () => box,
  set(next: MessageBox | undefined): void {
    const changed = box?.draft !== next?.draft;
    box = next;
    if (changed) for (const l of [...listeners]) l();
  },
  onChange(l: () => void): () => void {
    listeners.add(l);
    return () => listeners.delete(l);
  },
};
