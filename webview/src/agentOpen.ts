import { drawMessage } from './olderMessages';

/**
 * Asking for the agent map from somewhere else in the chat (an agent in a reply, the agents'
 * editor tab), without the components importing one another.
 */
export const OPEN_AGENTS = 'oh-open-agents';

export interface WantedAgent {
  id: string;
  /** Its details under the map, or everything it did. */
  what: 'details' | 'transcript';
}

let wanted: WantedAgent | undefined;

/** Open the agent map on one agent. */
export function openAgent(id: string, what: WantedAgent['what']): void {
  wanted = { id, what };
  window.dispatchEvent(new Event(OPEN_AGENTS));
}
export const openAgentTranscript = (id: string): void => openAgent(id, 'transcript');

/** The agent that was asked for, once. */
export function takeWantedAgent(): WantedAgent | undefined {
  const w = wanted;
  wanted = undefined;
  return w;
}

/** Go to the place in the conversation where an agent was started. */
export function showAgentInChat(id: string, messageId: string): void {
  drawMessage(messageId);
  requestAnimationFrame(() => {
    const find = () => [...document.querySelectorAll<HTMLElement>('.messages [data-part], .messages [data-agent]')].find((el) => (el.dataset.part ?? el.dataset.agent) === id);
    const show = (el: HTMLElement | undefined) => {
      el?.scrollIntoView({ block: 'center' });
      (el?.matches('button') ? el : el?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
    };
    const el = find();
    if (el) return show(el);
    // Folded away: open the agents' card, or the line of the finished turn, then go to it.
    const card = [...document.querySelectorAll<HTMLElement>('[data-team]')].find((c) => (c.dataset.team ?? '').split(' ').includes(id));
    const line = [...document.querySelectorAll<HTMLElement>('.work-line[data-parts]:not(.open)')].find((c) => (c.dataset.parts ?? '').split(' ').includes(id));
    (card?.querySelector<HTMLElement>('.change-toggle') ?? line?.querySelector<HTMLElement>('.step-head'))?.click();
    // It is there a few frames later, once it has been drawn and measured.
    let left = 20;
    const wait = () => {
      const there = find();
      if (there || !left--) show(there);
      else requestAnimationFrame(wait);
    };
    requestAnimationFrame(wait);
  });
}
