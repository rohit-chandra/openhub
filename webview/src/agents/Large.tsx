import { Spoken } from '../components/Say';
import { useLayoutEffect, useState } from 'preact/hooks';
import type { AgentsView, HostToWebview } from '../../../src/shared/protocol';
import { AgentDetails, agentMeta } from '../components/AgentMap';
import { useTick } from '../hooks';
import { send } from '../store';
import { AgentFlow } from './Flow';

/** The editor tab of a turn's agents: who started whom on the left, the picked agent on the right. */
export function AgentsLarge() {
  const [view, setView] = useState<AgentsView>();
  const [picked, setPicked] = useState<string>();
  // A layout effect, so it listens before main.tsx posts `ready`.
  useLayoutEffect(() => {
    let n = -1;
    const on = (e: MessageEvent) => {
      const m = e.data as HostToWebview | undefined;
      if (e.origin === 'null' || m?.type !== 'agentsTab') return;
      setView(m.view);
      if (m.view.n !== n) setPicked(m.view.picked);
      n = m.view.n;
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);
  const running = view?.agents.filter((a) => a.state === 'running').length ?? 0;
  useTick(running > 0, 1000);
  if (!view) return <div class="agents-large empty">Waiting for the agents…</div>;
  const now = Date.now();
  const total = view.agents.length;
  const agent = view.agents.find((a) => a.id === picked) ?? view.agents[0];
  return (
    <div class={`agents-large ${view.accent ? 'branded' : ''}`} style={view.accent ? { '--oh-provider': view.accent } : undefined}>
      <div class="agents-large-flow">
        <div class="agents-large-bar">
          <Spoken as="span">{running ? `${total} agents are working on this` : `${total} agents worked on this`}</Spoken>
          <span class="agents-large-side">{running && running < total ? `${total - running} finished` : ''}</span>
          <span class="agents-large-title" title={view.title}>
            {view.title}
          </span>
        </div>
        <div class="agents-large-scroll">
          <AgentFlow agents={view.agents} main={{ busy: view.busy, sub: view.model ?? 'Main agent' }} meta={(a, short) => agentMeta(a, now, short)} picked={agent?.id} onPick={setPicked} large />
        </div>
      </div>
      <div class="agents-large-detail">
        {agent && (
          <AgentDetails
            key={agent.id}
            agent={agent}
            parent={view.agents.find((a) => a.id === agent.parentId)}
            now={now}
            onPick={setPicked}
            onRead={() => send({ type: 'agentInChat', id: agent.id, what: 'transcript' })}
            onShow={() => send({ type: 'agentInChat', id: agent.id, what: 'chat' })}
          />
        )}
      </div>
    </div>
  );
}
