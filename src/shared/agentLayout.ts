import { agentRows } from './subagents';
import type { AgentNode } from './subagents';

/** Where each agent stands in the flow: `x` is its middle, `y` its top, px. The main agent is `main`. */
export interface AgentFlow {
  nodes: Map<string, { x: number; y: number }>;
  /** From whom to whom. */
  edges: { from: string; to: string }[];
  width: number;
  height: number;
}

export interface FlowSize {
  /** An agent's place, with the space to its neighbour. */
  w: number;
  h: number;
  /** Between two levels, for the lines. */
  gap: number;
  /** The main agent's height and width. */
  mainH: number;
  mainW: number;
}

export const MAIN = 'main';

/**
 * The main agent on top, those it started in a row under it, those they started under them, each
 * parent over the middle of its own. The shape is the same at every width: a flow that is wider
 * than its place is scrolled, never broken into rows.
 */
export function layoutAgents(agents: AgentNode[], size: FlowSize): AgentFlow {
  const rows = agentRows(agents);
  const ids = new Set(agents.map((a) => a.id));
  const parentOf = (a: AgentNode) => (a.parentId && ids.has(a.parentId) ? a.parentId : MAIN);
  const kids = new Map<string, string[]>();
  for (const { agent } of rows) kids.set(parentOf(agent), [...(kids.get(parentOf(agent)) ?? []), agent.id]);

  // As close together as they go: two families may stand under each other's parents as long as
  // nobody overlaps on any level.
  interface Family {
    /** Everyone in it, from the middle of its head. */
    at: Map<string, number>;
    /** How far it reaches on each level, its head's first. */
    left: number[];
    right: number[];
  }
  const family = (id: string): Family => {
    const half = (id === MAIN ? size.mainW : size.w) / 2;
    const own = (kids.get(id) ?? []).map(family);
    const at = new Map([[id, 0]]);
    const shifts: number[] = [];
    const right: number[] = [];
    for (const f of own) {
      const shift = shifts.length ? Math.max(...f.left.flatMap((l, d) => (right[d] === undefined ? [] : [right[d] - l]))) : 0;
      shifts.push(shift);
      f.right.forEach((r, d) => (right[d] = r + shift));
    }
    const mid = own.length ? (shifts[0] + shifts[shifts.length - 1]) / 2 : 0;
    const left: number[] = [];
    own.forEach((f, i) => {
      for (const [k, x] of f.at) at.set(k, x + shifts[i] - mid);
      f.left.forEach((l, d) => (left[d] = Math.min(left[d] ?? Infinity, l + shifts[i] - mid)));
    });
    return { at, left: [-half, ...left], right: [half, ...right.map((r) => r - mid)] };
  };

  const all = family(MAIN);
  const from = Math.min(...all.left);
  const depth = new Map(rows.map((r) => [r.agent.id, r.depth]));
  const under = size.mainH + size.gap;
  const step = size.h + size.gap;
  const nodes = new Map([...all.at].map(([id, x]) => [id, { x: x - from, y: id === MAIN ? 0 : under + step * depth.get(id)! }]));
  const levels = Math.max(0, ...rows.map((r) => r.depth + 1));
  return { nodes, edges: rows.map(({ agent }) => ({ from: parentOf(agent), to: agent.id })), width: Math.max(...all.right) - from, height: under + step * levels - size.gap };
}
