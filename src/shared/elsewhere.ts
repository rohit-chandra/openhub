import type { EngineId } from './types';

/**
 * A session that another program has open at the same time: the engine's own terminal, most of the
 * time. Pure types and texts, shared by the host (`src/ui/elsewhere.ts`) and the chat.
 */

/** `held`: the engine takes messages from one side only, and refused ours (Codex). */
export type ElsewhereState = 'held';

/** What an engine knows about one of its sessions (`Engine.elsewhere`). */
export interface SessionElsewhere {
  sessionId: string;
  state: ElsewhereState;
}

export interface ElsewhereView {
  /** Sessions of the engine in use that are open somewhere else. */
  sessions: SessionElsewhere[];
  /** Sessions whose card the user closed, until it is news again. */
  closed: string[];
  /** In a copy made with "Use a copy": the last message that came from the original. */
  copiedUpTo: string | undefined;
}

export const NOTHING_ELSEWHERE: ElsewhereView = { sessions: [], closed: [], copiedUpTo: undefined };

/** `text`: what is in the message box, which moves to the copy. */
export type ElsewhereAction = { do: 'copy'; text: string } | { do: 'close' };

export interface ElsewhereCard {
  title: string;
  text: string;
  /** Offer to send the message in the box by itself later, under this name. */
  later?: string;
}

/** The card over the message box. `draft`: the box holds something to send; `waiting`: a message waits under Queued. */
export function elsewhereCard(engine: EngineId, at: SessionElsewhere, box: { draft: boolean; waiting: boolean }): ElsewhereCard {
  const free = 'After you quit Codex in the terminal, the session can take a minute to become free.';
  if (box.waiting && !box.draft) return { title: 'Waiting for the terminal', text: `Codex lets only one side use a session at a time. Your message goes out by itself once it is free. ${free}` };
  if (!box.draft) return { title: 'Open in a terminal', text: `Codex lets only one side use a session at a time, so a message from here is refused. ${free}` };
  return { title: 'Not sent: open in a terminal', text: `Codex lets only one side use a session at a time. Your message is still in the box. ${free}`, later: 'Send when free' };
}

/** The name of a copy. A copy of a copy does not pile the word up. */
export const copyTitle = (title: string): string => `${title.replace(/ \((?:copy|fork)\)$/, '')} (copy)`;
