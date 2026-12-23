import { useState } from 'preact/hooks';
import { formatDuration } from '../../../src/shared/subagents';
import type { AgentTurn } from '../../../src/shared/subagents';
import { openAgent } from '../agentOpen';
import { IconChevron } from '../icons';
import { send } from '../store';
import { AgentFlow, Portrait } from './Flow';

const FACES = 5;

/**
 * The agents of a turn, in the reply that started them: open while they work, one line with
 * their faces once they are done. A click on one shows its instructions, its steps and its report.
 */
export function AgentTeamCard({ turn, live }: { turn: AgentTurn; live: boolean }) {
  const [chosen, setChosen] = useState<boolean>();
  const { agents, running } = turn;
  const open = chosen ?? live;
  const total = agents.length;
  const done = total - running;
  const failed = agents.filter((a) => a.state === 'error').length;
  const start = Math.min(...agents.map((a) => a.startedAt ?? Infinity));
  const end = Math.max(...agents.map((a) => a.endedAt ?? 0));
  const side = [running && done ? `${done} finished` : '', failed ? `${failed} failed` : '', !running && end > start ? formatDuration(end - start) : ''].filter(Boolean).join(' · ');
  return (
    <section class={`change-card team-card ${open ? 'open' : ''}`} aria-label="Agents of this reply">
      <div class="change-head">
        <button type="button" class="change-toggle" aria-expanded={open} onClick={() => setChosen(!open)}>
          <span class="change-chev" aria-hidden="true">
            <IconChevron size={12} />
          </span>
          {!open && (
            <span class="team-faces" aria-hidden="true">
              {agents.slice(0, FACES).map((a) => (
                <Portrait key={a.id} look={a.look} size={22} />
              ))}
            </span>
          )}
          <span class="change-title">
            {total} agents {running ? <span class="team-rest">are </span> : ''}
            {running ? 'working' : 'worked'}
            <span class="team-rest"> on this</span>
          </span>
          {side && <span class="team-side">{side}</span>}
        </button>
        {open && (
          <button type="button" class="btn small quiet" title="Open the agents in an editor tab" onClick={() => send({ type: 'agentsLarge', id: agents[0].id })}>
            Open large
          </button>
        )}
      </div>
      {open && (
        <div class="team-flow">
          <AgentFlow agents={agents} main={{ busy: live, sub: 'Main agent' }} onPick={(id) => openAgent(id, 'details')} />
        </div>
      )}
    </section>
  );
}
