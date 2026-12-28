/**
 * When Agent Smith's moves with things of their own play (`ACT_NAMES`): what a change of the view
 * state calls for (`actFor`), what kind of work a running step is (`screenFor`), who stands beside
 * him (`crewFor`), and what he does by himself in a quiet chat (`pickOf`). Pure. The manners that
 * keep all of it rare are those of the other moves (`avatarMoves.ts`).
 *
 * He goes by names, states and exit marks of tool calls, never by what a message says.
 */
import { movesSetting, turnTools } from './avatarMoves';
import type { MovesSetting } from './avatarMoves';
import { toolCommand } from './guard';
import { stoppedBy } from './limits';
import type { ActName, MoveName } from './moveNames';
import type { ViewState } from './protocol';
import { providerBrand } from './providerColors';
import { agentTurn } from './subagents';
import type { AgentNode } from './subagents';
import { failedCount, testRunner } from './testRuns';
import type { TurnStatus } from './turnStatus';
import type { ChatMessage, ToolPart } from './types';

export interface ActCall {
  move: MoveName;
  from?: number;
  until?: number;
  who?: string;
  looks?: number[];
  color?: string;
}

/** A helper beside him. Structurally the avatar's `CrewAgent`. */
export interface CrewMember {
  id: string;
  look: number;
  state: 'running' | 'done' | 'failed' | 'stopped';
}

export type ActState = Pick<ViewState, 'engine' | 'sessionId' | 'messages' | 'activity' | 'activityDetail' | 'model' | 'providers' | 'scheduled' | 'steering' | 'backgroundMarks' | 'background' | 'permissions' | 'questions' | 'replyTools' | 'aids' | 'companionCue'>;

const NOBODY: CrewMember[] = [];
/** Who works beside him: the sub-agents of the latest turn. Only with all his moves on. */
export function crewFor(s: Pick<ViewState, 'messages' | 'activity'>, setting: MovesSetting | undefined): CrewMember[] {
  if (movesSetting(setting) !== 'all') return NOBODY;
  const { agents } = agentTurn(s.messages, s.activity !== 'idle');
  return agents.length ? agents.map((a) => ({ id: a.id, look: a.look, state: a.state === 'completed' ? 'done' : a.state === 'error' ? 'failed' : a.state })) : NOBODY;
}

/* ------------------------------------------------------------------ messages to agents */

/** The calls that say something to an agent: Claude Code, and Codex. */
const SAYS = /^(send_?message|send_input)$/i;
/** Claude Code's address of another session. */
const ELSEWHERE = /^(uds|bridge|did|session):/i;

/** Whom a call says something to: agents of this turn, everyone, or another session. */
export function saidTo(p: ToolPart, agents: readonly AgentNode[]): 'all' | 'elsewhere' | AgentNode | undefined {
  const i = (p.input ?? {}) as Record<string, unknown>;
  // opencode: a task that goes on in the session of an agent it had before.
  if (!SAYS.test(p.tool)) {
    const again = typeof i.task_id === 'string' && i.task_id ? i.task_id : undefined;
    return again ? agents.find((a) => a.sessionId === again && a.callId !== p.callId) : undefined;
  }
  const to = [i.to, i.recipient, i.target, i.id].flatMap((v) => (Array.isArray(v) ? v : [v])).filter((v): v is string => typeof v === 'string' && !!v.trim());
  if (to.includes('*') || to.length > 1) return 'all';
  if (to[0] && ELSEWHERE.test(to[0])) return 'elsewhere';
  const same = (v: string | undefined) => !!v && v.toLowerCase() === to[0]?.toLowerCase();
  return agents.find((a) => same(a.sessionId) || same(a.id) || same(a.callId) || same(a.label) || same(a.type)) ?? agents.filter((a) => a.state === 'running').at(-1) ?? agents.at(-1);
}

/* ------------------------------------------------------------------ what commands did */

const BUILD = /(^|[\s;&|(])((npm|pnpm|yarn|bun)\s+(run\s+)?build(:\S+)?|tsc|make|cargo\s+build|go\s+build|dotnet\s+build|(\.\/)?(gradlew|gradle)\s+(\S+\s+)*(build|assemble)|mvnw?\s+(\S+\s+)*(package|compile|install)|vite\s+build|webpack|esbuild)(\s|$)/;
const INSTALL = /(^|[\s;&|(])((npm|pnpm|bun)\s+(i|ci|install|add)|yarn(\s+(install|add))?|(uv\s+)?pip3?\s+install|uv\s+(sync|add)|poetry\s+(install|add)|cargo\s+(add|fetch|install)|go\s+(get|mod\s+download)|bundle\s+install|composer\s+(install|require)|brew\s+install|apt(-get)?\s+install|dotnet\s+restore)(\s|$)/;
const RELEASE = /(^|[\s;&|(])(gh\s+pr\s+merge|gh\s+release\s+create|(npm|pnpm|yarn)\s+publish|cargo\s+publish|twine\s+upload|vsce\s+publish|git\s+push\s+(\S+\s+)*--(follow-)?tags)(\s|$)/;
const MERGE_TOOL = /(^|[_.:-])(merge_pull_request|merge_pr|pull_request_merge|create_release)$/i;
const CONFLICT = /^CONFLICT \(|Automatic merge failed|fix conflicts and then/m;
const RESOLVES = /(^|[\s;&|(])git(\s+-\S+(\s+[^-\s]\S*)?)*\s+(commit|(merge|rebase|cherry-pick|revert)\s+--continue)(\s|$)/;
const REFUSED = /\[rejected\]|error: failed to push|fatal:/i;

/** A command that writes a whole file into the shell can be very long; what it is stands at its start. */
const COMMAND_CHARS = 4000;
const commandOf = (p: ToolPart): string | undefined => toolCommand(p)?.slice(0, COMMAND_CHARS);

type Outcome = 'tests' | 'build' | 'conflict';
/** What went wrong in a call that has ended, or came right. */
function outcome(p: ToolPart): { of: Outcome; ok: boolean } | undefined {
  if (p.status !== 'completed' && p.status !== 'error') return undefined;
  const cmd = commandOf(p);
  if (!cmd) return undefined;
  const bad = p.status === 'error' || !!p.error;
  if (testRunner(cmd)) return { of: 'tests', ok: !bad && !failedCount(p.output ?? '') };
  if (BUILD.test(` ${cmd} `)) return { of: 'build', ok: !bad };
  if (CONFLICT.test(`${p.output ?? ''}\n${p.error ?? ''}`)) return { of: 'conflict', ok: false };
  if (!bad && RESOLVES.test(` ${cmd} `) && !/nothing to commit/i.test(p.output ?? '')) return { of: 'conflict', ok: true };
  return undefined;
}
/** How far back a failure counts that a call has put right. */
const LOOK_BACK = 60;
/** Whether the last outcome of this kind before `callId` was a failure. */
function wasBroken(messages: readonly ChatMessage[], callId: string, of: Outcome): boolean {
  let past = false, left = LOOK_BACK;
  for (let i = messages.length - 1; i >= 0 && left > 0; i--, left--)
    for (let j = messages[i].parts.length - 1; j >= 0; j--) {
      const p = messages[i].parts[j];
      if (p.type !== 'tool') continue;
      if (p.callId === callId) past = true;
      else if (past) {
        const o = outcome(p);
        if (o?.of === of) return !o.ok;
      }
    }
  return false;
}

/** The act a call that has just ended calls for. */
export function toolAct(p: ToolPart, messages: readonly ChatMessage[]): ActName | undefined {
  if (p.status !== 'completed' || p.error) return undefined;
  const cmd = commandOf(p);
  if (!cmd) return MERGE_TOOL.test(p.tool) ? 'rocket' : undefined;
  const c = ` ${cmd.trim()} `;
  if (RELEASE.test(c) && !REFUSED.test(p.output ?? '')) return 'rocket';
  const o = outcome(p);
  if (o?.ok && wasBroken(messages, p.callId, o.of)) return o.of === 'tests' ? 'bug' : o.of === 'build' ? 'fire' : 'merge';
  return !o && INSTALL.test(c) ? 'install' : undefined;
}

/* ------------------------------------------------------------------ the change of state */

/** The provider said no: the words of the engines for a refused request. */
const REFUSES = /\brefus(?:al|ed)\b|unable to respond to this request|violat\w+ (?:our |the )?(?:usage|content) polic|content[_ ]filter/i;
/** A sub-agent that worked this long deserves a high five. */
export const LONG_AGENT_MS = 2 * 60_000;
/** The first that applies wins. */
const FIRST: ActName[] = ['usageOut', 'refuse', 'rocket', 'merge', 'bug', 'fire', 'relay', 'planeAll', 'plane', 'letterOut', 'letterIn', 'planeBack', 'highFive', 'offline', 'sign', 'memory', 'queued', 'background', 'install', 'compact'];

const mine = <T extends { engine: string; sessionId?: string }>(list: readonly T[], s: ActState): T[] => list.filter((x) => x.engine === s.engine && x.sessionId === s.sessionId);
/** Where in the acts that are played in two parts the second one starts (`acts/work.ts`, `acts/ideas.ts`). */
export const PARTS = { offline: { until: 4.5, from: 4.4 }, usageOut: { until: 4.9 }, queued: { until: 3.5, from: 3.6 }, background: { until: 4.4, from: 3.2 } } as const;

/**
 * What a change from `prev` to `next` calls for. Each signal is a transition, and another session
 * that opens is history, not news.
 */
export function actFor(prev: ActState | undefined, next: ActState, now = Date.now()): ActCall | undefined {
  if (!prev || !next.sessionId || prev.sessionId !== next.sessionId || prev.engine !== next.engine) return undefined;
  const found = new Map<ActName, ActCall>();
  const add = (move: ActName, more: Omit<ActCall, 'move'> = {}) => void (found.has(move) || found.set(move, { move, ...more }));

  if (prev.messages !== next.messages) {
    const { agents } = agentTurn(next.messages, next.activity !== 'idle');
    const was = new Map(turnTools(prev.messages).map((p) => [p.callId, p]));
    for (const p of turnTools(next.messages)) {
      const before = was.get(p.callId);
      // What an agent does further down is the agent's business.
      if (p.parentCallId || before?.status === p.status) continue;
      const act = toolAct(p, next.messages);
      if (act) add(act);
      if (p.status !== 'completed' || p.error) continue;
      const to = agents.length || SAYS.test(p.tool) ? saidTo(p, agents) : undefined;
      if (to === 'all') add('planeAll', { looks: agents.slice(0, 4).map((a) => a.look) });
      else if (to === 'elsewhere') add('letterOut');
      else if (to) add('plane', { who: to.id, looks: [to.look] });
    }
    // Agents that have just reported.
    const old = agentTurn(prev.messages, prev.activity !== 'idle').agents;
    for (const a of agents) {
      if (a.state !== 'completed' || old.find((o) => o.id === a.id)?.state !== 'running') continue;
      const looks = agents.filter((x) => x.state === 'completed').slice(-3).map((x) => x.look);
      if (agents.some((x) => x.state === 'running')) add('planeBack', { who: a.id, looks: [a.look] });
      else if (looks.length >= 3) add('relay', { looks });
      else if (a.startedAt && (a.endedAt ?? now) - a.startedAt >= LONG_AGENT_MS) add('highFive', { looks: [a.look] });
    }
  }
  // The turn ended: the plan's limit, or a no.
  if (prev.activity !== 'idle' && next.activity === 'idle') {
    const error = next.messages.at(-1)?.role === 'assistant' ? next.messages.at(-1)?.error : undefined;
    if (stoppedBy(error, now)?.kind === 'limit') add('usageOut', { until: PARTS.usageOut.until });
    else if (error && REFUSES.test(error)) add('refuse');
  }
  // The engine tries again. A limit is no lost connection.
  if (prev.activity !== 'retry' && next.activity === 'retry' && stoppedBy(next.activityDetail, now)?.kind !== 'limit') add('offline', { until: PARTS.offline.until });
  if (prev.activity === 'retry' && next.activity === 'busy') add('offline', { from: PARTS.offline.from });
  // Something waits for the user's yes or answer.
  if (!prev.permissions.length && !prev.questions.length && (next.permissions.length || next.questions.length)) add('sign');
  // A message of the user's waits for its turn, and gets it.
  const before = mine(prev.scheduled, prev), after = mine(next.scheduled, next);
  if (next.activity !== 'idle' && after.some((m) => m.sendAt <= now && !m.held && !before.some((b) => b.id === m.id))) add('queued', { until: PARTS.queued.until });
  if (before.some((m) => !after.some((a) => a.id === m.id)) && prev.messages !== next.messages && lastAsked(next) !== lastAsked(prev)) add('queued', { from: PARTS.queued.from });
  // A second opinion: another model reads the change, and its letter comes back.
  const asks = (s: ActState) => mine(s.replyTools.opinions, s);
  for (const o of asks(next)) {
    const was = asks(prev).find((x) => x.id === o.id)?.status;
    if (o.status === 'running' && was !== 'running') add('letterOut', { color: opinionColor(next, o.model) });
    if (o.status === 'done' && was === 'running') add('letterIn', { color: opinionColor(next, o.model) });
  }
  // A lesson is kept.
  const saved = next.aids.lessons.saved;
  if (saved && saved.id !== prev.aids.lessons.saved?.id && saved.sessionId === next.sessionId) add('memory');
  // A command goes on in the background, or one there came to its end.
  const commands = (s: ActState) => s.background.tasks.filter((t) => t.kind !== 'agent');
  if (commands(next).some((t) => !commands(prev).some((x) => x.id === t.id))) add('background', { until: PARTS.background.until });
  const ended = (s: ActState) => s.backgroundMarks.flatMap((m) => m.tasks);
  if (prev.backgroundMarks !== next.backgroundMarks && ended(next).some((t) => !t.failed && !t.stoppedBy && !ended(prev).some((x) => x.id === t.id))) found.set('background', { move: 'background', from: PARTS.background.from });

  const name = FIRST.find((m) => found.has(m));
  return name && found.get(name);
}
const lastAsked = (s: ActState): string | undefined => s.messages.filter((m) => m.role === 'user').at(-1)?.id;
const opinionColor = (s: ActState, model: string | undefined): string | undefined => {
  if (!model) return undefined;
  const p = s.providers.find((x) => x.models.some((m) => m.modelId === model || m.name === model));
  return p && providerBrand('opencode', { providerId: p.id, modelId: model }).color;
};

/** Another move for the same moment, so that not each one looks the same. @param dice 0..1 @param dressed he wears a hat: no nightcap */
export function vary(call: ActCall, dice: number, dressed = false): ActCall {
  if (call.move === 'plane' && dice < 0.3) return { ...call, move: 'call' };
  if (call.move === 'deepBreath') return dice < 0.7 ? { ...call, move: 'compact' } : call;
  if (call.move === 'usageOut' && dice < 0.3 && !dressed) return { move: 'nightcap' };
  return call;
}
/** Which of the two has more to say, when a moment calls for a plain move and for one of these. */
const SAYS_MORE = new Set<MoveName>(['rocket', 'merge', 'bug', 'fire', 'refuse', 'usageOut']);
/** One of these for its moment, or one of the plain moves (`moveFor`). */
export const better = (plain: MoveName | undefined, act: ActCall | undefined): ActCall | undefined => (!plain ? act : act && SAYS_MORE.has(act.move) ? act : { move: plain });

/* ------------------------------------------------------------------ while he works and thinks */

/** A step runs this long before a small screen shows what kind of step it is. */
export const SCREEN_AFTER_MS = 2500;
/** A command as long as this may bring out the big keyboard. */
export const LONG_COMMAND_MS = 20_000;
/** A think as long as this is one to get lost in. */
export const LONG_THINK_MS = 25_000;
const WEB = /web|fetch|browser|http|url/i;

/** What the open turn's state looks like on the screen beside him. */
export function screenFor(status: TurnStatus | undefined, tool: string | undefined, now: number): ActName | undefined {
  if (!status || now - status.since < SCREEN_AFTER_MS) return undefined;
  if (status.kind === 'writing') return 'scrReply';
  if (status.kind !== 'tool') return undefined;
  const name = (tool ?? '').toLowerCase();
  if (WEB.test(name)) return 'scrWeb';
  if (/(edit|write|patch|apply|replace|create|notebook)/.test(name)) return 'scrDiff';
  if (/(read|grep|glob|search|find|list|^ls$|view|open)/.test(name)) return 'scrRead';
  if (/^(task|agent|subagent|spawn_agent|wait|wait_agent)$/.test(name)) return undefined;
  return now - status.since >= LONG_COMMAND_MS ? 'bigKeys' : 'scrTerminal';
}

export const THINKS: readonly ActName[] = ['duck', 'tangle', 'balloon', 'bonk', 'slowSpin'];
export const IDLES: readonly ActName[] = ['butterfly', 'book', 'music', 'sprout', 'ball', 'gum', 'sit', 'leaf', 'peek', 'sweep', 'yawn', 'stretch', 'sneeze', 'balance', 'scratch', 'turnRound'];
export const ARRIVALS: readonly ActName[] = ['popWave', 'climb', 'spring', 'parcel', 'lift', 'buildUp', 'sproutIn', 'switchOn'];
/** These need his head, or all of him, as he is without a hat and a scarf. */
const BARE: ReadonlySet<ActName> = new Set<ActName>(['music', 'leaf', 'nightcap', 'buildUp', 'sproutIn']);

/** One of a list by chance, never the last one again. @param dice 0..1 */
export function pickOf(list: readonly ActName[], last: string | undefined, dressed: boolean, dice: number): ActName {
  const can = list.filter((a) => a !== last && !(dressed && BARE.has(a)));
  return can[Math.min(can.length - 1, Math.floor(dice * can.length))];
}

