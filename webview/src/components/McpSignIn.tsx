import { Spoken } from './Say';
import type { ViewState } from '../../../src/shared/protocol';
import { mcpProblem } from '../../../src/shared/mcpHelp';
import { ENGINE_LABELS } from '../../../src/shared/types';
import type { McpDo, McpServerInfo } from '../../../src/shared/types';
import { send } from '../store';
import { SmallCard } from './SmallCard';
import '../styles/mcp.css';

const Do = ({ label, on }: { label: string; on: () => void }) => (
  <button type="button" class="small-link" onClick={on}>
    {label}
  </button>
);

/** Under a server that is not connected: what to do, and the button that does it. */
export function McpHelp({ m }: { m: McpServerInfo }) {
  const act = (what: McpDo) => () => send({ type: 'mcpDo', name: m.name, what });
  if (m.signingIn)
    return (
      <div class="mcp-help">
        <Spoken as="span">Finish the sign-in in your browser.</Spoken>
        {m.signingIn.url && <Do label="Open it again" on={act('open')} />}
        {m.signingIn.url && <Do label="Copy the link" on={act('copy')} />}
        <Do label="Cancel" on={act('cancel')} />
      </div>
    );
  const p = mcpProblem(m);
  if (!p) return null;
  return (
    <div class="mcp-help">
      <button type="button" class={`btn small ${p.action === 'retry' ? '' : 'primary'}`} aria-label={`${MCP_BUTTON[p.action]}: ${m.name}`} onClick={act(p.action)}>
        {MCP_BUTTON[p.action]}
      </button>
      {p.todo && <span>{p.todo}</span>}
    </div>
  );
}
const MCP_BUTTON = { signIn: 'Sign in', fix: 'Fix', retry: 'Try again' } as const;

/** Over the message box of a chat: an agent's server wants a sign-in, so its tools are missing. The start screen stays quiet; the server list says it there. */
export function McpSignInNotice({ s }: { s: ViewState }) {
  const m = s.mcp.find((x) => x.enabled && x.status === 'needs_auth' && !x.quiet && (x.signingIn || s.messages.length > 0));
  if (!m) return null;
  const act = (what: McpDo) => () => send({ type: 'mcpDo', name: m.name, what });
  return m.signingIn ? (
    <SmallCard notice="warn" label={`Signing in to ${m.name}`} cls="mcp-sign-in" id="mcp-sign-in" title={<>Finish signing in to <b>{m.name}</b> in your browser</>} links={[m.signingIn.url ? { label: 'Copy the link', on: act('copy') } : undefined]} close={{ title: 'Cancel', on: act('cancel') }} />
  ) : (
    <SmallCard notice="offer" label={`${m.name} needs a sign-in`} cls="mcp-sign-in" id="mcp-sign-in" title={<><b>{m.name}</b> needs you to sign in</>} note={`${ENGINE_LABELS[s.engine]} cannot use its tools until then.`} primary={{ label: 'Sign in', on: act('signIn') }} links={[{ label: 'All servers', on: () => send({ type: 'send', text: '/mcp' }) }]} close={{ title: 'Not again today; closing it twice keeps it away', on: act('later') }} />
  );
}
