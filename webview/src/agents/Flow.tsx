import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { MAIN, layoutAgents } from '../../../src/shared/agentLayout';
import type { FlowSize } from '../../../src/shared/agentLayout';
import type { AgentNode, AgentState } from '../../../src/shared/subagents';
import { IconCheck, IconClose } from '../icons';
import look0 from './0.webp';
import look1 from './1.webp';
import look2 from './2.webp';
import look3 from './3.webp';
import look4 from './4.webp';
import look5 from './5.webp';
import look6 from './6.webp';
import look7 from './7.webp';
import look8 from './8.webp';
import lookMain from './main.webp';
import '../styles/agentFlow.css';

const LOOKS = [look0, look1, look2, look3, look4, look5, look6, look7, look8];

/** An agent as Agent Smith in one of his other looks; without `look`, himself. */
export function Portrait({ look, size }: { look?: number; size: number }) {
  return <img class="agent-portrait" src={look === undefined ? lookMain : LOOKS[look % LOOKS.length]} alt="" width={Math.round(size * 1.173)} height={size} draggable={false} />;
}

export const STATE_WORD: Record<AgentState, string> = { running: 'Running', completed: 'Done', error: 'Failed', stopped: 'Stopped' };

/** A turning ring, a check or a cross beside an agent's name. */
export function StateMark({ state }: { state: AgentState }) {
  return (
    <span class={`agent-mark ${state}`} role="img" aria-label={STATE_WORD[state]}>
      {state === 'running' ? <span class="spinner" /> : state === 'completed' ? <IconCheck size={12} /> : state === 'error' ? <IconClose size={11} /> : <span class="agent-dot stopped" />}
    </span>
  );
}

export interface FlowProps {
  agents: AgentNode[];
  main: { busy: boolean; sub: string };
  /** Under an agent's task: its time and size. Left out in the chat. */
  meta?: (a: AgentNode, short: boolean) => string;
  picked?: string;
  onPick(id: string): void;
  large?: boolean;
}

interface Look extends FlowSize {
  /** The portrait's height, and the space between two cards. */
  face: number;
  space: number;
}
const COMPACT: Look = { w: 91, h: 118, gap: 36, mainH: 88, mainW: 150, face: 46, space: 8 };
const ROOMY: Look = { w: 132, h: 138, gap: 42, mainH: 104, mainW: 200, face: 58, space: 14 };
const LARGE: Look = { w: 184, h: 154, gap: 54, mainH: 130, mainW: 190, face: 78, space: 22 };
/** Around the flow, so shadows and rings are not cut off: above and below, and at the sides. */
const PAD = 14;
const SIDE = 5;

/** Each look's own colour, for its card and its line. */
const COLORS = ['#5aa9ff', '#b48cff', '#4fd08a', '#ff8fb0', '#f2c14e', '#58d6d6', '#a9d34f', '#8b86ff', '#ff8a80'];
const colorOf = (a: AgentNode): string => COLORS[a.look % COLORS.length];

/**
 * Who started whom: the main agent on top, a line to each agent it started, and on to the ones
 * those started. It has the same shape at every width: where it does not fit it is scrolled
 * sideways, by wheel, by keyboard or by dragging it.
 */
export function AgentFlow({ agents, main, meta, picked, onPick, large }: FlowProps) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [ends, setEnds] = useState({ left: false, right: false });
  /** Kept in the middle until the user has scrolled. */
  const moved = useRef(false);
  useLayoutEffect(() => {
    const el = box.current!;
    const measure = () => setWidth(el.clientWidth);
    measure();
    const o = new ResizeObserver(measure);
    o.observe(el);
    return () => o.disconnect();
  }, []);

  // The larger cards when they fit, else the smaller ones, scrolled when those do not fit either.
  const fits = (large ? [LARGE, ROOMY] : [ROOMY, COMPACT]).map((z) => ({ z, flow: layoutAgents(agents, z) }));
  const { z, flow } = fits.find((f) => f.flow.width + SIDE * 2 <= width) ?? fits[1];
  const inner = Math.max(width, flow.width + SIDE * 2);
  const off = (inner - flow.width) / 2;
  const by = new Map(agents.map((a) => [a.id, a]));
  const at = (id: string) => {
    const p = flow.nodes.get(id)!;
    const w = (id === MAIN ? z.mainW : z.w) - z.space;
    return { left: `${off + p.x - w / 2}px`, top: `${PAD + p.y}px`, width: `${w}px`, height: `${id === MAIN ? z.mainH : z.h}px` };
  };

  const mark = () => {
    const el = box.current!;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft < el.scrollWidth - el.clientWidth - 4;
    setEnds((e) => (e.left === left && e.right === right ? e : { left, right }));
  };
  useLayoutEffect(() => {
    const el = box.current!;
    if (!moved.current) el.scrollLeft = off + flow.nodes.get(MAIN)!.x - width / 2;
    mark();
  }, [inner, width, agents.length]);
  // The picked agent is always in view.
  useLayoutEffect(() => {
    if (picked && width) box.current!.querySelector('.agent-node.selected')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }, [picked, width > 0]);

  const drag = (e: PointerEvent) => {
    const el = box.current!;
    if (e.button !== 0 || e.pointerType !== 'mouse' || el.scrollWidth <= el.clientWidth) return;
    const x = e.clientX;
    const from = el.scrollLeft;
    let far = false;
    const move = (m: PointerEvent) => {
      if (!far && Math.abs(m.clientX - x) < 5) return;
      far = moved.current = true;
      el.classList.add('dragging');
      el.scrollLeft = from - (m.clientX - x);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      el.classList.remove('dragging');
      // The end of a drag is not a click on the agent under the pointer.
      if (far) {
        const eat = (c: MouseEvent) => (c.stopPropagation(), c.preventDefault());
        window.addEventListener('click', eat, { capture: true, once: true });
        setTimeout(() => window.removeEventListener('click', eat, true), 0);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div class={`agent-flow ${ends.left ? 'more-left' : ''} ${ends.right ? 'more-right' : ''}`}>
      <div class="agent-scroll" ref={box} onScroll={mark} onWheel={() => (moved.current = true)} onPointerDown={drag}>
        <div class="agent-plane" style={{ width: `${inner}px`, height: `${flow.height + PAD * 2}px`, visibility: width ? undefined : 'hidden' }}>
          <svg class="agent-lines" width={inner} height={flow.height + PAD * 2} aria-hidden="true">
            {flow.edges.map(({ from, to }) => {
              const a = flow.nodes.get(from)!;
              const b = flow.nodes.get(to)!;
              const x1 = off + a.x;
              const x2 = off + b.x;
              const y1 = PAD + a.y + (from === MAIN ? z.mainH : z.h);
              const y2 = PAD + b.y;
              const bend = (y2 - y1) * 0.55;
              const path = `M${x1} ${y1}C${x1} ${y1 + bend} ${x2} ${y2 - bend} ${x2} ${y2}`;
              const agent = by.get(to)!;
              return (
                <g key={to} class={`agent-line ${agent.state}`} data-to={to} style={{ '--look': colorOf(agent) }}>
                  <path class="agent-line-glow" d={path} />
                  <path d={path} />
                  {agent.state === 'running' && <circle class="agent-spark" r={z === LARGE ? 3.5 : 2.5} style={{ offsetPath: `path("${path}")` }} />}
                  <circle cx={x2} cy={y2} r={z === LARGE ? 4 : 3} />
                </g>
              );
            })}
          </svg>
          <div class={`agent-node agent-root ${main.busy ? 'running' : 'completed'}`} style={at(MAIN)}>
            <span class="agent-face">
              <Portrait size={z.face} />
            </span>
            <span class="agent-name">
              <span class="agent-name-text">Agent Smith</span>
              <StateMark state={main.busy ? 'running' : 'completed'} />
            </span>
            <span class="agent-task" title={main.sub}>
              {main.sub}
            </span>
          </div>
          <ul class="agent-branches" aria-label="Sub-agents">
            {agents.map((a) => (
              <li key={a.id}>
                <button
                  type="button"
                  class={`agent-node ${a.state} ${picked === a.id ? 'selected' : ''}`}
                  style={{ ...at(a.id), '--look': colorOf(a) }}
                  data-agent={a.id}
                  aria-pressed={picked === undefined ? undefined : picked === a.id}
                  title={`${a.name}: ${a.label}${a.activity ? `\n${a.activity}` : ''}`}
                  onClick={() => onPick(a.id)}
                >
                  <span class="agent-face">
                    <Portrait look={a.look} size={z.face} />
                  </span>
                  <span class="agent-name">
                    <span class="agent-name-text">{a.name}</span>
                    <StateMark state={a.state} />
                  </span>
                  <span class="agent-task">{a.label}</span>
                  {meta && <span class="agent-meta">{meta(a, z === COMPACT)}</span>}
                </button>
              </li>
            ))}
          </ul>
        </div>
      </div>
    </div>
  );
}
