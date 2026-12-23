import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { layoutAgents } from '../../src/shared/agentLayout';
import { AGENT_LOOKS, nameAgents } from '../../src/shared/agentNames';
import type { AgentNode } from '../../src/shared/subagents';
import { agentTurnWith } from '../../src/shared/subagents';
import type { ChatMessage } from '../../src/shared/types';

const names = (...tasks: string[]) => nameAgents(tasks).map((a) => a.name);

describe('names for agents', () => {
  it('hint at the job', () => {
    expect(names('Check the refund rules', 'Test the payments', 'Look for security problems', 'Read the payment docs', 'Test card payments', 'Compare serving engines')).toEqual(['Ledger', 'Litmus', 'Cipher', 'Footnote', 'Swipe', 'Relay']);
  });

  it('are never shared within a turn, however many agents there are', () => {
    for (const task of ['Run the tests', 'x', '']) {
      const all = names(...Array.from({ length: 90 }, () => task));
      expect(new Set(all).size).toBe(90);
    }
  });

  it('stay when more agents join', () => {
    const tasks = ['Test A', 'Test B', 'Fix the bug', 'Something else', 'Test C'];
    for (let n = 1; n <= tasks.length; n++) expect(names(...tasks.slice(0, n))).toEqual(names(...tasks).slice(0, n));
  });

  it('every look has its picture', () => {
    expect(nameAgents(Array.from({ length: 30 }, () => 'x')).every((a) => a.look >= 0 && a.look < AGENT_LOOKS)).toBe(true);
    for (let i = 0; i < AGENT_LOOKS; i++) expect(existsSync(`webview/src/agents/${i}.webp`), String(i)).toBe(true);
  });
});

describe('the flow of agents', () => {
  const agent = (id: string, parentId?: string) => ({ id, parentId }) as AgentNode;
  const size = { w: 92, h: 112, gap: 36, mainH: 88, mainW: 124 };
  const check = (agents: AgentNode[]) => {
    const f = layoutAgents(agents, size);
    const all = [...f.nodes.entries()];
    expect(all).toHaveLength(agents.length + 1);
    expect(f.edges).toHaveLength(agents.length);
    const wide = (id: string) => (id === 'main' ? size.mainW : size.w);
    for (const [id, p] of all) {
      expect(p.x - wide(id) / 2, `${id} is inside`).toBeGreaterThanOrEqual(-0.01);
      expect(p.x + wide(id) / 2, `${id} is inside`).toBeLessThanOrEqual(f.width + 0.01);
      for (const [other, q] of all) if (id < other) expect(Math.abs(p.x - q.x) >= size.w - 0.01 || p.y !== q.y, `${id} and ${other} do not overlap`).toBe(true);
    }
    for (const e of f.edges) expect(f.nodes.get(e.to)!.y - f.nodes.get(e.from)!.y).toBe(e.from === 'main' ? size.mainH + size.gap : size.h + size.gap);
    return f;
  };

  it('a parent stands over the middle of the agents it started, and families stand close', () => {
    const f = check([agent('a'), agent('b'), agent('c'), agent('d'), agent('b1', 'b'), agent('b2', 'b')]);
    const x = (id: string) => f.nodes.get(id)!.x;
    expect(x('b')).toBeCloseTo((x('b1') + x('b2')) / 2);
    expect(x('main')).toBeCloseTo((x('a') + x('d')) / 2);
    // Four in a row: the two under one of them need no more room.
    expect(f.width).toBe(4 * size.w);
    expect(f.height).toBe(size.mainH + 2 * (size.gap + size.h));
  });

  it('holds its shape for any number of agents, without overlaps', () => {
    for (const n of [0, 1, 2, 5, 9, 24]) {
      expect(check(Array.from({ length: n }, (_, i) => agent(`a${i}`))).width).toBe(Math.max(size.mainW, n * size.w));
      check(Array.from({ length: n }, (_, i) => agent(`a${i}`, i > 2 ? `a${i % 3}` : undefined)));
      check(Array.from({ length: n }, (_, i) => agent(`a${i}`, i ? `a${Math.floor((i - 1) / 2)}` : undefined)));
    }
  });
});

it('the agents of an earlier turn can still be shown', () => {
  const user = (id: string): ChatMessage => ({ id, sessionId: 's', role: 'user', createdAt: 1, parts: [] });
  const reply = (id: string, ...parts: string[]): ChatMessage => ({ id, sessionId: 's', role: 'assistant', createdAt: 1, parts: parts.map((p) => ({ id: p, type: 'tool', tool: 'Agent', callId: `c${p}`, status: 'completed', sub: { status: 'completed', description: p } })) });
  const messages = [user('u1'), reply('r1', 'a'), reply('r2', 'b'), user('u2'), reply('r3', 'c')];
  expect(agentTurnWith(messages, 'b', true).agents.map((a) => a.id)).toEqual(['a', 'b']);
  expect(agentTurnWith(messages, 'nope', true).agents).toEqual([]);
});
