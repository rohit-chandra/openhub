import type { ToolPart } from '../../shared/types';

/**
 * When a running command last printed something.
 *
 * opencode reports the output of a running shell command as it comes, in the call's metadata.
 * Only the moment is kept here (the chat says "Last output 8s ago"): sending the text along
 * with every update would cost far more than it is worth. A call that reports output this way
 * is one opencode is watching, so while it is `running` its process is too.
 */
export class LiveOutput {
  private seen = new Map<string, { text: string; at?: number }>();

  /** What to put on the part of call `key`; undefined once it has ended, or when it reports no output of its own. */
  note(key: string, status: ToolPart['status'], metadata: Record<string, unknown> | undefined, now = Date.now()): ToolPart['live'] {
    if (status !== 'running') {
      this.seen.delete(key);
      return undefined;
    }
    const output = metadata?.output;
    if (typeof output !== 'string') return undefined;
    const before = this.seen.get(key);
    // The end is what changes: opencode sends the last part of a long output.
    const text = `${output.length}|${output.slice(-200)}`;
    if (!before || before.text !== text) this.seen.set(key, { text, at: output.trim() ? now : undefined });
    const at = this.seen.get(key)!.at;
    return at ? { outputAt: at } : {};
  }
}
