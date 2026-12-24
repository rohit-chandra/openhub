import { createContext } from 'preact';
import type { ComponentChildren } from 'preact';
import { useContext, useEffect, useRef, useState } from 'preact/hooks';
import { addressLabel, isServerCommand, markTitle, taskAddress, taskProgress } from '../../../src/shared/background';
import type { BackgroundMark, EndedTask } from '../../../src/shared/background';
import type { ViewState } from '../../../src/shared/protocol';
import { formatDuration } from '../../../src/shared/subagents';
import type { AgentNode, AgentTurn } from '../../../src/shared/subagents';
import { failedCount } from '../../../src/shared/testRuns';
import { cleanOutput } from '../../../src/shared/shell';
import { LONG_QUIET_MS } from '../../../src/shared/turnStatus';
import type { BackgroundTask } from '../../../src/shared/turnStatus';
import { ENGINE_LABELS } from '../../../src/shared/types';
import type { ToolPart } from '../../../src/shared/types';
import { openAgentTranscript } from '../agentOpen';
import { StateMark } from '../agents/Flow';
import { useTick } from '../hooks';
import { IconCheck, IconChevron, IconClose } from '../icons';
import { send, store } from '../store';
import { agentMeta } from './AgentMap';
import { agentName } from './Waiting';
import '../styles/background.css';

/** A command holds the reply for this long before its step becomes a card with buttons. */
export const CARD_AFTER_MS = 10_000;
/** How many of a task's last lines an opened card shows. */
const LINES = 10;

/** A part of the state; draws again only when that part changes, not with every streamed token. */
function usePart<T>(pick: (s: ViewState) => T): T {
  const [value, setValue] = useState(() => pick(store.state));
  useEffect(() => {
    const check = () => setValue(() => pick(store.state));
    check();
    return store.subscribe(check);
  }, []);
  return value;
}

/** Which cards are open, by id: kept while the view lives, so a re-render does not fold them. */
const opened = new Map<string, boolean>();
function useOpen(id: string): [boolean, () => void] {
  const [, again] = useState(0);
  return [opened.get(id) ?? false, () => (opened.set(id, !opened.get(id)), again((n) => n + 1))];
}

/** The last lines of an output, without colours and with redrawn lines as they ended up. */
export function lastLines(output: string | undefined, max = LINES): string[] {
  const lines = cleanOutput(output ?? '');
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  return lines.slice(-max);
}

type Dot = 'live' | 'stopped' | 'ok' | 'bad';
function StateDot({ dot }: { dot: Dot }) {
  if (dot === 'ok' || dot === 'bad') return <span class={`bg-dot ${dot}`} aria-hidden="true">{dot === 'ok' ? <IconCheck size={12} /> : <IconClose size={12} />}</span>;
  return <span class={`bg-dot ${dot}`} aria-hidden="true" />;
}

interface HeadProps {
  id: string;
  open: boolean;
  onToggle(): void;
  dot: Dot;
  title?: string;
  command?: string;
  time?: string;
  actions?: ComponentChildren;
}

/** The one line of a card, or of a row in it: what it is, how long, and what can be done about it. */
function Head({ id, open, onToggle, dot, title, command, time, actions }: HeadProps) {
  return (
    <div class="change-head bg-line">
      <button type="button" class="change-toggle" aria-expanded={open} aria-controls={`${id}-body`} title={command ?? title} onClick={onToggle}>
        <IconChevron size={12} class={`change-chev ${open ? 'down' : ''}`} />
        <StateDot dot={dot} />
        {title && <span class="change-title">{title}</span>}
        {command && <code class="bg-command">{command}</code>}
        {time && <span class="bg-elapsed">{time}</span>}
      </button>
      {actions && <span class="change-head-actions">{actions}</span>}
    </div>
  );
}

function Output({ text, empty }: { text: string | undefined; empty: string }) {
  const lines = lastLines(text);
  return lines.length ? <pre class="bg-text" aria-label="Recent output">{lines.join('\n')}</pre> : <p class="bg-nothing">{empty}</p>;
}

function Foot({ text, children }: { text: string; children?: ComponentChildren }) {
  return (
    <div class="change-foot">
      <span class="change-foot-text muted">{text}</span>
      {children}
    </div>
  );
}

const since = (at: number | undefined): string | undefined => (at ? formatDuration(Math.max(0, Date.now() - at)) : undefined);

/* -------------------------------------------- the command the reply waits for */

/** What happens to this command when nobody does anything, in the words of the engine's rules. */
function frontNote(s: Pick<ViewState, 'engine' | 'capabilities' | 'backgroundAfter' | 'scheduled' | 'sessionId'>, command: string): string {
  const how = s.capabilities.background;
  if (how === 'yields') return `${ENGINE_LABELS[s.engine]} goes on by itself within 30 seconds and leaves this running.`;
  if (!how) return `${ENGINE_LABELS[s.engine]} waits for this command. It cannot run in the background here.`;
  if (s.backgroundAfter <= 0) return 'Run in background lets the reply go on. The command keeps running.';
  if (isServerCommand(command)) return 'A server: it goes to the background by itself in a moment.';
  if (s.scheduled.some((m) => m.queued && m.engine === s.engine && m.sessionId === s.sessionId)) return 'Stays here until it ends, because a message waits for this reply. Send now does not wait.';
  return `Goes to the background by itself after ${s.backgroundAfter} ${s.backgroundAfter === 1 ? 'minute' : 'minutes'}.`;
}

/** In place of the step of a command that takes long: Run in background, and Stop for this command alone. */
export function RunningCommandCard({ part, command, seenAt }: { part: ToolPart; command: string; seenAt: number }) {
  useTick(true, 1000);
  const s = usePart((x) => x);
  const [open, toggle] = useOpen(part.id);
  const how = s.capabilities.background;
  const started = part.startedAt ?? seenAt;
  // From an engine that watches the output as it comes: a command that says nothing for long is said to be alive.
  const quiet = part.live ? Date.now() - (part.live.outputAt ?? started) : 0;
  return (
    <div class={`change-card bg-card live ${open ? 'open' : ''}`} data-part={part.id} data-bg="front">
      <Head
        id={part.id}
        open={open}
        onToggle={toggle}
        dot="live"
        title="Running"
        command={command}
        time={[since(started), quiet >= LONG_QUIET_MS && `no output for ${formatDuration(quiet)}`].filter(Boolean).join(' · ')}
        actions={
          <>
            {how === 'move' && (
              <button type="button" class="btn small primary bg-move" title="The command keeps running and the reply goes on" onClick={() => send({ type: 'backgroundMove' })}>
                Run in background
              </button>
            )}
            <button type="button" class="btn small bg-stop" title={how ? 'Stop this command. The reply goes on.' : 'Stop this command and the reply'} onClick={() => send({ type: 'commandStop', callId: part.callId })}>
              Stop
            </button>
          </>
        }
      />
      {open && (
        <div id={`${part.id}-body`}>
          <Output text={part.output} empty={part.live ? 'It has not printed anything yet.' : `${ENGINE_LABELS[s.engine]} shows the output when the command ends.`} />
          <Foot text={frontNote(s, command)}>
            {!!part.output?.trim() && (
              <button type="button" class="bg-link" onClick={() => send({ type: 'openText', text: part.output! })}>
                Open full output
              </button>
            )}
          </Foot>
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------- what runs in the background now */

const nameOf = (t: Pick<BackgroundTask, 'kind' | 'label' | 'command'>): string => (t.kind === 'monitor' ? `Monitor: ${t.label}` : (t.command ?? t.label)).replace(/\s+/g, ' ');

function TaskActions({ t }: { t: BackgroundTask }) {
  const url = taskAddress(t);
  const progress = url ? undefined : taskProgress(t.output);
  return (
    <>
      {url && (
        <button type="button" class="bg-link address" title={`Open ${url} in the browser`} onClick={() => send({ type: 'openExternal', url })}>
          {addressLabel(url)}
        </button>
      )}
      {progress && <span class="bg-progress">{progress}</span>}
      {t.canStop && (
        <button type="button" class="btn small bg-stop" aria-label={`Stop ${nameOf(t)}`} title="Stop this task. The chat and its other tasks go on." onClick={() => send({ type: 'backgroundStop', taskId: t.id })}>
          Stop
        </button>
      )}
    </>
  );
}

function TaskBody({ t, engine }: { t: BackgroundTask; engine: ViewState['engine'] }) {
  return <Output text={t.output} empty={t.output === undefined ? `${ENGINE_LABELS[engine]} shows the output of this task when it ends.` : 'It has not printed anything yet.'} />;
}

const FullOutput = ({ t }: { t: BackgroundTask }) =>
  t.outputPath || t.output?.trim() ? (
    <button type="button" class="bg-link" onClick={() => send({ type: 'backgroundOutput', taskId: t.id })}>
      Open full output
    </button>
  ) : null;

function TaskRow({ t, engine }: { t: BackgroundTask; engine: ViewState['engine'] }) {
  const [open, toggle] = useOpen(t.id);
  return (
    <li class="bg-row" data-task={t.id}>
      <Head id={t.id} open={open} onToggle={toggle} dot="live" command={nameOf(t)} time={since(t.startedAt)} actions={<TaskActions t={t} />} />
      {open && (
        <div id={`${t.id}-body`} class="bg-row-body">
          <TaskBody t={t} engine={engine} />
          <FullOutput t={t} />
        </div>
      )}
    </li>
  );
}

/** What the agent hears of a task that ends, by engine. */
const toldNote = (s: Pick<ViewState, 'engine' | 'capabilities'>): string => (s.capabilities.background === 'yields' ? `Keep chatting. ${agentName(s.engine)} hears how it ended with your next message.` : `Keep chatting. ${agentName(s.engine)} is told when one ends.`);

/** The agents of the reply as the tray shows them: the same object until one of those things changes, not a new one with every word. */
export function useTrayAgents(turn: AgentTurn): AgentTurn {
  const last = useRef<{ key: string; turn: AgentTurn } | undefined>(undefined);
  const key = JSON.stringify(turn.agents.map((a) => [a.id, a.name, a.label, a.state, a.activity, a.toolCount, a.tokens, a.startedAt, a.endedAt]));
  if (last.current?.key !== key) last.current = { key, turn };
  return last.current!.turn;
}

/** One agent: who, what for, what it does right now, and how long it has been at it. Opens its steps. */
function AgentRow({ a }: { a: AgentNode }) {
  return (
    <li class="bg-row" data-agent-row={a.id}>
      <button type="button" class="bg-agent" title={`${a.name}: ${a.label}. Show its steps.`} onClick={() => openAgentTranscript(a.id)}>
        <StateMark state={a.state} />
        <span class="bg-agent-name">{a.name}</span>
        <span class="bg-agent-task">{a.label}</span>
        {a.state === 'running' && a.activity && <span class="bg-agent-now">{a.activity}</span>}
        <span class="bg-elapsed">{agentMeta(a, Date.now(), true)}</span>
      </button>
    </li>
  );
}

/**
 * Over the message box, for as long as the open conversation has agents or commands running: one
 * folding card, however many there are. It does not depend on what the reply is doing (that is the
 * status line's business), so it stays where it is while commands come and go. The agents of a
 * reply stay on it until that reply is over, so it does not leave between one agent and the next.
 */
export function BackgroundTray({ s, agents, waiting }: { s: ViewState; agents: AgentTurn; waiting: boolean }) {
  const tasks = s.background.tasks.filter((t) => t.kind !== 'agent');
  // An agent the engine lists as a task but that has no step in the conversation yet.
  const calls = new Set(agents.agents.map((a) => a.callId));
  const unlisted = s.background.tasks.filter((t) => t.kind === 'agent' && !(t.callId && calls.has(t.callId)));
  const total = agents.agents.length + unlisted.length;
  const running = agents.running + unlisted.length;
  const team = total > 0 && (running > 0 || s.activity !== 'idle');
  const live = tasks.length > 0 || running > 0;
  useTick(live, 1000);
  // One choice for the session: it stays open or folded when a task or an agent is added or ends.
  const id = `tray-${s.sessionId}`;
  const [open, toggle] = useOpen(id);
  if (!tasks.length && !team) return null;
  const one = !team && tasks.length === 1 ? tasks[0] : undefined;
  const stoppable = tasks.filter((t) => t.canStop).length;
  const many = running + tasks.length > 1;
  const title = team ? `Agents · ${total - running} of ${total} done${tasks.length ? ` · ${tasks.length} ${tasks.length === 1 ? 'command' : 'commands'} running` : ''}` : `${tasks.length} running in the background`;
  const started = Math.min(...agents.agents.map((a) => a.startedAt ?? Infinity), ...unlisted.map((t) => t.startedAt));
  const note = waiting ? `${agentName(s.engine)} carries on when ${many ? 'they finish' : 'it finishes'}. Nothing needed from you.` : !team ? toldNote(s) : running ? `${agentName(s.engine)} works on while they run.` : 'All agents are done. The reply goes on.';
  return (
    <section class={`change-card bg-card bg-tray ${live ? 'live' : ''} ${open ? 'open' : ''}`} aria-label={team ? 'Agents and background tasks' : 'Running in the background'} data-bg="tray">
      {one ? (
        <Head id={id} open={open} onToggle={toggle} dot="live" title="In the background" command={nameOf(one)} time={since(one.startedAt)} actions={<TaskActions t={one} />} />
      ) : (
        <Head id={id} open={open} onToggle={toggle} dot={live ? 'live' : 'ok'} title={title} time={team && running && Number.isFinite(started) ? since(started) : undefined} />
      )}
      {open && (
        <div id={`${id}-body`}>
          {one ? (
            <TaskBody t={one} engine={s.engine} />
          ) : (
            <ul class="bg-rows">
              {team && agents.agents.map((a) => <AgentRow key={a.id} a={a} />)}
              {unlisted.map((t) => (
                <li class="bg-row" key={t.id} data-agent-row={t.id}>
                  <div class="bg-agent">
                    <StateMark state="running" />
                    <span class="bg-agent-task">{t.label}</span>
                    <span class="bg-elapsed">{since(t.startedAt)}</span>
                  </div>
                </li>
              ))}
              {tasks.map((t) => (
                <TaskRow key={t.id} t={t} engine={s.engine} />
              ))}
            </ul>
          )}
          <Foot text={note}>
            {one && <FullOutput t={one} />}
            {!one && stoppable > 1 && (
              <button type="button" class="bg-link bad" onClick={() => send({ type: 'backgroundStopAll' })}>
                Stop all…
              </button>
            )}
          </Foot>
        </div>
      )}
    </section>
  );
}

/* -------------------------------------------------------- what is over */

/** The cards of ended tasks by the message they stand after. */
export const MarksContext = createContext<Map<string, BackgroundMark[]>>(new Map());

const dotOf = (t: EndedTask): Dot => (t.stoppedBy ? 'stopped' : t.failed ? 'bad' : 'ok');

/** "3m 12s · 41 of 63", "4m 02s · 1 failed", "4m 02s · exit code 2" */
function endedDetail(t: EndedTask): string {
  const failed = t.failed ? failedCount(t.output ?? '') : undefined;
  const how = t.stoppedBy ? taskProgress(t.output) : failed ? `${failed} failed` : t.failed ? (t.exitCode ? `exit code ${t.exitCode}` : 'failed') : undefined;
  return [formatDuration(Math.max(0, t.endedAt - t.startedAt)), how].filter(Boolean).join(' · ');
}

function endedNoteText(s: Pick<ViewState, 'engine' | 'capabilities'>, t: EndedTask): string {
  const who = agentName(s.engine);
  if (s.capabilities.background === 'yields') return `${who} is told with your next message.`;
  if (s.engine === 'claude-code' && t.stoppedBy === 'you') return `${who} is told with your next message. It does not start a reply about it.`;
  return `${who} was told.`;
}

const nothing = 'It did not print anything.';

function EndedRow({ mark, t }: { mark: BackgroundMark; t: EndedTask }) {
  const [open, toggle] = useOpen(`${mark.id}-${t.id}`);
  return (
    <li class="bg-row" data-task={t.id}>
      <Head id={`${mark.id}-${t.id}`} open={open} onToggle={toggle} dot={dotOf(t)} command={nameOf({ kind: 'command', label: t.label, command: t.command })} time={endedDetail(t)} />
      {open && (
        <div id={`${mark.id}-${t.id}-body`} class="bg-row-body">
          <Output text={t.output} empty={nothing} />
          {!!t.output?.trim() && <MarkOutput mark={mark} t={t} />}
        </div>
      )}
    </li>
  );
}

const MarkOutput = ({ mark, t }: { mark: BackgroundMark; t: EndedTask }) => (
  <button type="button" class="bg-link" onClick={() => send({ type: 'markOutput', markId: mark.id, taskId: t.id })}>
    Open full output
  </button>
);

/** A plain card where tasks ended or were stopped; it stays there, and later messages come below it. */
function MarkCard({ mark }: { mark: BackgroundMark }) {
  const [open, toggle] = useOpen(mark.id);
  const s = store.state;
  const one = mark.tasks.length === 1 ? mark.tasks[0] : undefined;
  return (
    <div class={`change-card bg-card ${open ? 'open' : ''}`} data-bg="ended" data-mark={mark.id}>
      <Head id={mark.id} open={open} onToggle={toggle} dot={one ? dotOf(one) : 'stopped'} title={markTitle(mark.tasks)} command={one && nameOf({ kind: 'command', label: one.label, command: one.command })} time={one && endedDetail(one)} />
      {open && (
        <div id={`${mark.id}-body`}>
          {one ? (
            <Output text={one.output} empty={nothing} />
          ) : (
            <ul class="bg-rows">
              {mark.tasks.map((t) => (
                <EndedRow key={t.id} mark={mark} t={t} />
              ))}
            </ul>
          )}
          <Foot text={endedNoteText(s, mark.tasks[0])}>{one && !!one.output?.trim() && <MarkOutput mark={mark} t={one} />}</Foot>
        </div>
      )}
    </div>
  );
}

/** The cards that stand after these messages. */
export function MarksAfter({ ids }: { ids: string[] }) {
  const all = useContext(MarksContext);
  const mine = ids.flatMap((id) => all.get(id) ?? []);
  return mine.length ? <>{mine.map((m) => <MarkCard key={m.id} mark={m} />)}</> : null;
}
