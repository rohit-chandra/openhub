import { ENGINE_LABELS } from './types';
import { ENGINE_SHORT } from './modelSource';
import type { EngineId } from './types';

/**
 * A session that another program has open at the same time: the engine's own terminal, most of the
 * time. Pure types and texts, shared by the host (`src/ui/elsewhere.ts`) and the chat.
 */

/**
 * `open`: it is open there, and nothing happens. `busy`: a reply is being written there. `held`:
 * the engine takes messages from one side only, and refused ours (Codex).
 */
export type ElsewhereState = 'open' | 'busy' | 'held';

/** Which program it is; a terminal when nothing is said. */
export type ElsewhereProgram = 'terminal' | 'desktop' | 'extension' | 'other';

/** What an engine knows about one of its sessions (`Engine.elsewhere`). */
export interface SessionElsewhere {
  sessionId: string;
  state: ElsewhereState;
  /** When that state began (epoch ms). */
  since?: number;
  by?: ElsewhereProgram;
  /** Both sides share one conversation (OpenCode 2): nothing gets lost, so one quiet line says it. */
  shared?: boolean;
}

export interface ElsewhereView {
  /** Sessions of the engine in use that are open somewhere else. */
  sessions: SessionElsewhere[];
  /** Sessions whose card the user closed, until it is news again. */
  closed: string[];
  /** In a copy made with "Use a copy": the last message that came from the original, and where that is open. */
  copied: { upTo: string; by?: ElsewhereProgram } | undefined;
}

export const NOTHING_ELSEWHERE: ElsewhereView = { sessions: [], closed: [], copied: undefined };

/** `text`: what is in the message box, which moves to the copy. `here`: go on here all the same. */
export type ElsewhereAction = { do: 'copy'; text: string } | { do: 'here' } | { do: 'close' };

export interface ElsewhereCard {
  title: string;
  /** One short fact beside the choices. */
  note: string;
  /** The whole explanation, behind the arrow. */
  text: string;
  /** Offer to send the message in the box by itself later, under this name. */
  later?: string;
  /** Offer to go on here now, under this name. */
  here?: string;
}

const NAMES: Record<ElsewhereProgram, { in: string; the: string }> = {
  terminal: { in: 'in a terminal', the: 'the terminal' },
  desktop: { in: 'in the Claude desktop app', the: 'the desktop app' },
  extension: { in: "in Anthropic's Claude Code extension", the: 'that extension' },
  other: { in: 'in another program', the: 'the other program' },
};
const names = (by: ElsewhereProgram | undefined) => NAMES[by ?? 'terminal'];
const capital = (s: string) => s[0].toUpperCase() + s.slice(1);

/** "40 s", "12 min", "3 h": how long a state has lasted. */
export function lasted(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  if (s < 60) return `${s} s`;
  const min = Math.round(s / 60);
  return min < 60 ? `${min} min` : `${Math.round(min / 60)} h`;
}

/** The card over the message box. `draft`: the box holds something to send; `waiting`: a message waits under Queued. */
export function elsewhereCard(engine: EngineId, at: SessionElsewhere, box: { draft: boolean; waiting: boolean }, now: number): ElsewhereCard {
  const name = names(at.by);
  const label = ENGINE_LABELS[engine];
  const waits = box.waiting && !box.draft;
  if (at.state === 'held') {
    const free = `After you quit ${label} ${name.in}, the session can take a minute to become free.`;
    const one = `${label} lets only one side use a session at a time`;
    if (waits) return { title: `Waiting for ${name.the}`, note: 'Your message goes out by itself.', text: `${one}. Your message goes out by itself once it is free. ${free}` };
    if (!box.draft) return { title: `Open ${name.in}`, note: `${ENGINE_SHORT[engine]} lets one side use a session at a time.`, text: `${one}, so a message from here is refused. ${free}` };
    return { title: `Not sent: open ${name.in}`, note: 'Your message is still in the box.', text: `${one}. Your message is still in the box. ${free}`, later: 'Send when free' };
  }
  const time = at.since && now - at.since >= 1000 ? ` for ${lasted(now - at.since)}` : '';
  if (at.state === 'busy') {
    if (waits) return { title: `Waiting for ${name.the}`, note: 'Your message goes out by itself.', text: `${label} is replying to this session ${name.in}. Your message goes out by itself when that is done.`, here: 'Send now' };
    return { title: `Working ${name.in}`, note: 'Both can change the same files.', text: `${label} has been replying to this session ${name.in}${time}. Two agents at once can change the same files.`, ...(box.draft ? { later: 'Send when done', here: 'Send now' } : {}) };
  }
  return { title: `Also open ${name.in}`, note: 'Going on in both splits the chat.', text: `${label} has this session open ${name.in}${time ? `, idle${time}` : ''}. ${capital(name.the)} won't see what you write here, and going on in both splits the conversation.`, here: 'Continue here' };
}

/** The tag in the history. */
export const elsewhereTag = (at: SessionElsewhere): string => `${at.state === 'busy' ? 'Working' : 'Open'} ${names(at.by).in}`;

/** The one line for an engine where both sides share the conversation. */
export const elsewhereLine = (at: SessionElsewhere): string => `${capital(names(at.by).the.replace(/^the /, 'a '))} is working in this session`;

/** What a queued message waits for. */
export const elsewhereWait = (at: SessionElsewhere): string => `goes when ${names(at.by).the} is done`;

/** The line where a copy begins. */
export const copiedLine = (by: ElsewhereProgram | undefined): string => `Copied here. ${capital(names(by).the)} keeps the original.`;

/** The name of a copy. A copy of a copy does not pile the word up. */
export const copyTitle = (title: string): string => `${title.replace(/ \((?:copy|fork)\)$/, '')} (copy)`;
