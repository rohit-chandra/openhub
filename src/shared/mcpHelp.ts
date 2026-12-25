import type { McpServerInfo } from './types';

/** What is wrong with a server in plain words, and what the user can do about it. */
export interface McpProblem {
  text: string;
  /** What to do when no button settles it. */
  todo?: string;
  action: 'signIn' | 'fix' | 'retry';
}

const quoted = (m: RegExpExecArray | null): string | undefined => m?.slice(1).find(Boolean)?.trim();

export function mcpProblem(m: McpServerInfo): McpProblem | undefined {
  if (!m.enabled) return undefined;
  if (m.status === 'needs_auth') return { text: 'Sign in to use it. An earlier sign-in may have ended.', action: 'signIn' };
  if (m.status !== 'failed') return undefined;
  const e = m.error ?? '';
  const where = m.source && m.source !== 'opencode' ? (m.source === 'settings' ? 'your VS Code settings' : m.source) : m.source === 'opencode' ? 'opencode.json' : 'its configuration';
  if (m.fix) return { text: 'It takes long to start, and opencode then mixes up two versions of the protocol.', todo: `Fix adds ${m.fix} to it in opencode.json.`, action: 'fix' };
  if (/ENOENT|executable not found|program not found|command not found|no such file|not recognized|NotFound: ChildProcess/i.test(e)) {
    const program = quoted(/spawn (?!ENOENT)([^\s)]+)|not found in \$PATH: "([^"]+)"/i.exec(e));
    return { text: `${program ? `The program ${program}` : 'Its program'} was not found on this computer.`, todo: `Install it, or put its full path in ${where}. Then try again.`, action: 'retry' };
  }
  if (/\b(401|403)\b|unauthorized|forbidden|invalid.token/i.test(e)) return { text: 'It refused the token or key it was given.', todo: `Renew the token in ${where}, then try again.`, action: 'retry' };
  if (/timed? ?out|did not (respond|answer)/i.test(e)) return { text: 'It did not answer in time.', todo: 'It may still be downloading: try again in a minute.', action: 'retry' };
  if (/ECONNREFUSED|ENOTFOUND|EAI_AGAIN|fetch failed|unable to connect|error sending request/i.test(e)) return { text: 'Its address cannot be reached.', todo: `Check that the server is running, and its address in ${where}.`, action: 'retry' };
  if (/connection closed|closed|exited|process/i.test(e)) return { text: 'It stopped while it was starting.', todo: `Run its command from ${where} in a terminal to see why: its program may not be installed.`, action: 'retry' };
  return { text: 'It could not be connected.', action: 'retry' };
}
