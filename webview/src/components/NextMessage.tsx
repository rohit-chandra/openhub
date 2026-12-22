import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { runLabel, runLine } from '../../../src/shared/runOptions';
import type { RunOptions } from '../../../src/shared/runOptions';
import { useFitAbove } from '../hooks';
import { IconChevron, IconSliders, IconZap } from '../icons';
import { AgentRows, ApprovalRows, moveFocus } from './Pickers';
import { RunChoices } from './RunOptions';
import { WhenRows } from './Scheduled';
import '../styles/nextMessage.css';

type View = 'root' | 'agent' | 'run' | 'approvals' | 'later';

/** The agent, when it is not the engine's usual one (the first it lists). */
const otherAgent = (s: ViewState): string | undefined => (s.agent && s.agents.length > 0 && s.agent !== s.agents[0].name ? s.agent : undefined);

/**
 * The one button for what the next message goes out with. It has words only for what is not on
 * its usual setting; Auto approvals are always said, at every width.
 */
export function NextMessageButton({ s, run, open, onToggle }: { s: ViewState; run: RunOptions; open: boolean; onToggle: () => void }) {
  const auto = s.approvals === 'auto';
  const line = runLine(run);
  const words = [otherAgent(s), line ? runLabel(run) : undefined].filter(Boolean).join(' · ');
  const all = [s.agents.length > 0 && `agent ${s.agent ?? 'none chosen'}`, `how far to go: ${runLabel(run)}`, `approvals: ${auto ? 'Auto, the agent proceeds without asking' : 'Ask first'}`].filter(Boolean).join('; ');
  return (
    <button
      type="button"
      class={`pill options-btn ${open ? 'on' : ''} ${words ? 'set' : ''} ${auto ? 'auto' : ''}`}
      aria-haspopup="dialog"
      aria-expanded={open}
      aria-label={`For the next message: ${all}`}
      title={`For the next message: ${all}; send later${line ? `\nAdds to your message: ${line}` : ''}`}
      onClick={onToggle}
    >
      <IconSliders size={14} />
      {words && <span class="pill-text">{words}</span>}
      {auto && (
        <span class="options-auto">
          <IconZap size={12} />
          Auto
        </span>
      )}
    </button>
  );
}

/** Its list: the agent, how far to go, approvals and Send later, each with what is set now. A row opens that thing's own choices, with a way back. */
export function NextMessageSheet({ s, run, busy, empty, onRun, onLater, onClose }: { s: ViewState; run: RunOptions; busy: boolean; /** Nothing is written or attached: there is nothing to send later. */ empty: boolean; onRun: (patch: Partial<RunOptions>) => void; onLater: (at: number) => void; onClose: (refocus?: boolean) => void }) {
  const [view, setView] = useState<View>('root');
  const root = useRef<HTMLDivElement>(null);
  /** The row whose choices were open last: Back returns to it. */
  const from = useRef<View>('root');
  useFitAbove(root);
  // Before the browser paints, so the arrow keys and Esc work from the first moment.
  useLayoutEffect(() => {
    const el = root.current;
    const start = view === 'root' ? el?.querySelector<HTMLElement>(`[data-row="${from.current}"]`) : el?.querySelector<HTMLElement>('[aria-checked="true"], .menu-item');
    (start ?? el?.querySelector<HTMLElement>('[data-nav]'))?.focus();
  }, [view]);
  const open = (next: View) => {
    from.current = next;
    setView(next);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return view === 'root' ? onClose(true) : setView('root');
    }
    if ((e.target as HTMLElement).matches('input[type="datetime-local"]')) return;
    if (e.key === 'ArrowLeft' && view !== 'root') {
      e.preventDefault();
      return setView('root');
    }
    if (e.key === 'ArrowRight' && view === 'root') return (document.activeElement as HTMLElement).click();
    moveFocus(root.current, e);
  };
  const row = (id: View, label: string, value: string, why?: string) => (
    <button type="button" data-nav data-row={id} class={`cmd-row ${why ? 'wf-greyed' : ''}`} aria-disabled={!!why} title={why} onClick={() => !why && open(id)}>
      <span class="cmd-label">{label}</span>
      {why && <span class="cmd-hint">{why}</span>}
      {!why && (
        <span class="cmd-value">
          <span class="cmd-value-text">{value}</span>
        </span>
      )}
    </button>
  );
  const sub = (title: string, children: ComponentChildren) => (
    <div class="cmd-sub" role={view === 'run' ? 'group' : 'menu'} aria-label={title}>
      <button type="button" role={view === 'run' ? undefined : 'menuitem'} data-nav data-row="back" class="cmd-row cmd-back" aria-label={`Back from ${title}`} onClick={() => setView('root')}>
        <IconChevron size={11} class="chev-left" />
        <span class="cmd-label">{title}</span>
      </button>
      {children}
    </div>
  );
  const done = () => onClose(true);
  return (
    <div class="oh-pop cmd-menu next-menu" ref={root} role="dialog" aria-label="For the next message" onKeyDown={keys}>
      <div class="cmd-list">
        {view === 'root' && (
          <section class="cmd-section">
            <h3>For the next message</h3>
            {s.agents.length > 0 && row('agent', 'Agent', s.agent ?? 'None chosen')}
            {row('run', 'How far to go', runLabel(run))}
            {row('approvals', 'Approvals', s.approvals === 'auto' ? 'Auto' : 'Ask first')}
            {row('later', 'Send later', 'Off', !s.trusted ? 'Trust this folder first' : empty ? 'Type a message first' : undefined)}
          </section>
        )}
        {view === 'agent' && sub('Agent', <AgentRows s={s} onDone={done} />)}
        {view === 'run' && sub('How far to go', <RunChoices run={run} onChange={onRun} />)}
        {view === 'approvals' && sub('Approvals', <ApprovalRows s={s} onDone={done} />)}
        {view === 'later' && sub('Send later', <WhenRows busy={busy} onPick={onLater} />)}
      </div>
    </div>
  );
}
