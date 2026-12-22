/**
 * Messages OpenHub itself hands to the agent (an editor check, "you are going in circles", the
 * next step of "Think hard, then work fast"). They travel as ordinary messages, because that is
 * the one way every engine has, and start with a tag, so the chat draws them as one quiet line
 * instead of something the user typed. Pure; no `vscode`, no Node.
 */
const TAG = '[OpenHub]';

export interface AgentNote {
  title: string;
  body: string;
}

export function noteText(title: string, body: string): string {
  return `${TAG} ${title.replace(/\s+/g, ' ').trim()}\n\n${body.trim()}`;
}

export function readNote(text: string): AgentNote | undefined {
  if (!text.startsWith(`${TAG} `)) return undefined;
  const nl = text.indexOf('\n');
  const title = (nl < 0 ? text : text.slice(0, nl)).slice(TAG.length).trim();
  return title ? { title, body: nl < 0 ? '' : text.slice(nl).trim() } : undefined;
}
