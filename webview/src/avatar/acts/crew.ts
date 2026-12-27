/**
 * The sub-agents at work, each a small Agent Smith with a laptop beside him. One comes up from
 * behind the message box when its agent starts, types while it runs, cheers and leaves when it is
 * done, and gives up in smoke when it failed. An animation may borrow them for its time (`minis`).
 */
import { GROUND, Kit, Mini, RED, arc, at, env, go, lookOf, rand, rise } from './kit';
import type { Rig, Side } from './kit';

export type AgentEnd = 'running' | 'done' | 'failed' | 'stopped';
export interface CrewAgent {
  id: string;
  /** Which of the looks (`LOOKS`), as on the agents card. */
  look: number;
  state: AgentEnd;
}
/** This many stand beside him; the aura says when there are more. */
export const MAX_CREW = 4;
const FIRST = 2.2, STEP = 1.4;
/** Where the helper in place `i` stands, in the scene. */
export const placeOf = (i: number, side: Side): number => side * (FIRST + i * STEP);
/** How much of the scene `n` places need on their side, in canvas heights. */
export const reachOf = (n: number): number => (n <= 0 ? 0 : Math.round(((FIRST + (n - 1) * STEP + 0.78) / 4.126) * 100) / 100);
/** How many fit into this much. */
export const fitting = (room: number): number => {
  let n = 0;
  while (n < MAX_CREW && reachOf(n + 1) <= room) n++;
  return n;
};
/** How long a helper takes to leave: done, failed, or stopped. */
const LEAVES = { done: 1.3, failed: 3.2, stopped: 0.5 } as const;

interface Member {
  id: string;
  place: number;
  kit: Kit;
  mini: Mini;
  age: number;
  end?: 'done' | 'failed' | 'stopped';
  since: number;
}

export class Crew {
  private readonly members: Member[] = [];
  /** Ids that were there once: an agent that ended does not come back when the list is told again. */
  private readonly gone = new Set<string>();
  side: Side = -1;
  room: readonly [number, number] = [2, 2];

  constructor(private readonly rig: () => Rig) {}

  get size(): number {
    return this.members.length;
  }
  /** How much of the scene they need on their side. */
  get reach(): number {
    return this.members.reduce((n, m) => Math.max(n, reachOf(m.place + 1)), 0);
  }
  /** Those an animation can count on, the nearest first; `asked` is among them also when it has just ended. */
  minis(asked?: string): { minis: Mini[]; target: number | undefined } {
    const list = this.members.filter((m) => (!m.end && m.age > 0.7) || m.id === asked).sort((a, b) => a.place - b.place);
    const i = list.findIndex((m) => m.id === asked);
    return { minis: list.map((m) => m.mini), target: i < 0 ? undefined : i };
  }
  /** Who is at work now. */
  set(agents: readonly CrewAgent[]): void {
    for (const m of this.members) {
      if (m.end) continue;
      const a = agents.find((x) => x.id === m.id);
      if (a?.state === 'running') continue;
      m.end = a ? (a.state as Exclude<AgentEnd, 'running'>) : 'stopped';
      m.since = 0;
    }
    for (const a of agents) {
      if (a.state !== 'running' || this.gone.has(a.id) || this.members.some((m) => m.id === a.id)) continue;
      this.pickSide();
      let place = 0;
      while (this.members.some((m) => m.place === place)) place++;
      if (place >= this.places) continue;
      const kit = new Kit(this.rig(), { side: this.side }), look = lookOf(a.look);
      const mini = new Mini(kit, kit.group(), look.color, look.hat, placeOf(place, this.side));
      this.members.push({ id: a.id, place, kit, mini, age: 0, since: 0 });
    }
    if (!agents.length) this.gone.clear();
  }
  /** Which side has more room; it stays while somebody stands there. */
  pickSide(): Side {
    if (!this.members.length) this.side = fitting(this.room[1]) > fitting(this.room[0]) ? 1 : -1;
    return this.side;
  }
  /** How many fit on that side. */
  get places(): number {
    return fitting(this.room[this.side < 0 ? 0 : 1]);
  }
  /** Those who have ended leave the stage at once: an animation brings them back itself. */
  dropEnded(): void {
    for (const m of [...this.members]) if (m.end) this.remove(m);
  }
  /** @param lent an animation moves them now: their own time stands still */
  update(dt: number, accent: string, lent: boolean): void {
    for (const m of [...this.members]) {
      m.age += dt;
      m.kit.tick(m.age, accent);
      if (lent) continue;
      if (m.end) m.since += dt;
      if (m.end && m.since > LEAVES[m.end]) {
        this.remove(m);
        continue;
      }
      draw(m);
      m.kit.after(dt);
    }
  }
  dispose(): void {
    for (const m of [...this.members]) this.remove(m);
    this.gone.clear();
  }
  private remove(m: Member): void {
    this.gone.add(m.id);
    m.kit.dispose();
    this.members.splice(this.members.indexOf(m), 1);
  }
}

function draw(m: Member): void {
  const { kit: k, mini, age: u, end } = m, v = m.since, x = mini.x;
  const come = rise(u, 0, 0.6), hello = 0.12 * arc(u, 0, 0.3) - 0.1 * arc(u, 0.3, 0.5), type = go(u, 0.45, 0.75);
  if (k.crossed(0.12)) k.puff(x, GROUND + 0.05, 0.7, 5);
  if (!end) return mini.pose({ t: u, up: come, squash: hello, type, lap: go(u, 0.3, 0.55), face: u < 0.6 ? 'happy' : 'working' });
  if (end === 'stopped') return mini.pose({ t: u, up: come * (1 - go(v, 0, 0.45)), type: 1 - go(v, 0, 0.2), face: 'idle' });
  if (end === 'done') {
    if (v > 0 && k.due('cheer', 99)) k.burst('spark', x, GROUND + 1.3, 0.9, 6, '#b9ffcc', 0.8, 0.16);
    return mini.pose({ t: u, up: come * (1 - go(v, 0.85, 1.25)), type: type * (1 - go(v, 0, 0.15)), arms: env(v, 0, 0.14, 0.6, 0.8), hop: 0.2 * arc(v, 0, 0.32) + 0.14 * arc(v, 0.36, 0.62), mark: 'ok', face: 'happy' });
  }
  // It failed: the laptop gives out, it shakes it, shrugs and ducks away.
  const shrug = env(v, 1.4, 1.6, 2.15, 2.35);
  if (v > 0 && k.due('bad', 99)) k.burst('spark', x, GROUND + 0.4, 1.1, 6, RED, 0.8, 0.16);
  if (at(v, 0.05, 2) && k.due('smoke', 0.22)) k.emit('dot', { x: x + rand(-0.12, 0.12), y: GROUND + 0.45, z: 1, vx: rand(-0.08, 0.12), vy: 0.6, ttl: 1.2, size: 0.12, grow: 2.6, color: '#7c8494' });
  mini.pose({ t: u, up: come * (1 - go(v, 2.7, 3.15)), type: type * (1 - go(v, 0, 0.25)), mark: 'fail', holds: env(v, 0.35, 0.5, 1.05, 1.25), roll: Math.sin(v * 38) * 0.07 * env(v, 0.4, 0.5, 0.95, 1.1), hop: 0.08 * arc(v, 0, 0.2), arms: 0.45 * shrug, squash: -0.07 * env(v, 1.15, 1.45, 2.65, 2.95), face: v < 1.15 ? 'waiting' : 'sad', gx: shrug > 0.4 ? -0.9 * m.kit.cast.side : 0 });
}
