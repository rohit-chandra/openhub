import { useEffect, useRef, useState } from 'preact/hooks';
import { RULES_LINE } from '../../../src/shared/commandGuard';
import type { CommandDanger } from '../../../src/shared/commandGuard';
import { blockedFile, blockedVerb } from '../../../src/shared/guard';
import type { GuardAction, GuardStop } from '../../../src/shared/guard';
import { DEFAULT_PROTECTED } from '../../../src/shared/protectedFiles';
import type { ViewState } from '../../../src/shared/protocol';
import { ENGINE_LABELS } from '../../../src/shared/types';
import type { EngineId, PermissionRequest, ToolPart } from '../../../src/shared/types';
import { IconClose, IconInfo, IconShield, IconWarn } from '../icons';
import { send, store } from '../store';
import { useStore } from '../hooks';
import { Sheet } from './Panels';
import { SmallCard, SmallLine } from './SmallCard';
import '../styles/guard.css';

const act = (guard: GuardAction) => send({ type: 'guard', guard });

/** A sentence with one part in bold (the command guard's reasons). */
function Emphasized({ text, emphasis }: { text: string; emphasis?: string }) {
  const at = emphasis ? text.indexOf(emphasis) : -1;
  if (!emphasis || at < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, at)}
      <b>{emphasis}</b>
      {text.slice(at + emphasis.length)}
    </>
  );
}

/* ------------------------------------------------------------- environment */

/**
 * "3 secrets kept from Claude Code": one quiet line on the start screen and at the top of a chat,
 * once per engine start. A click opens the names, with Allow for each.
 */
export function EnvNoticeLine() {
  const s = useStore();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const notice = s.guard.notices[s.engine];
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => !e.composedPath().includes(root.current as EventTarget) && setOpen(false);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      setOpen(false);
      root.current?.querySelector<HTMLElement>('.env-line-btn')?.focus();
    };
    window.addEventListener('click', away);
    window.addEventListener('keydown', esc, true);
    return () => (window.removeEventListener('click', away), window.removeEventListener('keydown', esc, true));
  }, [open]);
  if (!notice) return null;
  const engine = ENGINE_LABELS[notice.engine];
  const n = notice.removed.length;
  return (
    <div class={`env-line ${notice.external ? 'warn' : 'ok'}`} ref={root}>
      <button type="button" class="env-line-btn" aria-expanded={open} title={open ? undefined : 'Show details'} onClick={() => setOpen(!open)}>
        {notice.external ? <IconWarn size={12} /> : <IconShield size={12} />}
        <span>{notice.external ? `${engine}'s environment was not cleaned` : `${n} ${n === 1 ? 'secret' : 'secrets'} kept from ${engine}`}</span>
      </button>
      {open && (
        <section class="env-pop" aria-label="Environment">
          {notice.external ? (
            <p class="guard-text">OpenHub didn't start this opencode server, so it can't remove variables from it. Start it without tokens you don't want the agent to read, or clear "opencodeHub.opencode.serverUrl" to let OpenHub start one.</p>
          ) : (
            <ul class="env-list">
              {notice.removed.map((v) => (
                <li key={v.name}>
                  <code title={`${v.name} (${v.kind})`}>{v.name}</code>
                  <button type="button" class="link-btn env-allow" title={`Start ${engine} with ${v.name} in this project`} onClick={() => act({ action: 'allowEnv', name: v.name })}>
                    Allow
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div class="env-pop-foot">
            <span>
              {notice.kept.length > 0 && (
                <>
                  Kept:{' '}
                  {notice.kept.map((k, i) => (
                    <span key={k.name}>
                      {i > 0 && ', '}
                      <code>{k.name}</code> ({k.reason})
                    </span>
                  ))}
                  .{' '}
                </>
              )}
              {!notice.external && 'Allow applies to this project.'}
            </span>
            <button type="button" class="link-btn env-hide" title="Hide this line (Options › Environment… shows it again)" onClick={() => act({ action: 'dismissNotice', engine: notice.engine })}>
              Hide
            </button>
          </div>
        </section>
      )}
    </div>
  );
}

/** "gh needs GITHUB_TOKEN, which OpenHub kept from the agent." */
export function EnvHintCard() {
  const s = useStore();
  const hint = s.guard.hint;
  if (!hint || hint.sessionId !== s.sessionId || hint.engine !== s.engine) return null;
  return (
    <SmallCard
      notice="warn"
      keep
      label="Missing variable"
      cls="env-hint"
      title={
        <>
          {hint.cli === hint.name ? 'The command' : hint.cli} needs <code>{hint.name}</code>
        </>
      }
      note="OpenHub kept it from the agent. If you allow it for this project, the agent can read it too."
      primary={{ label: 'Allow', soft: true, title: `Start the agent with ${hint.name} in this project`, on: () => act({ action: 'allowEnv', name: hint.name }) }}
      close={{ title: 'Not now', on: () => act({ action: 'dismissHint' }) }}
    />
  );
}

/* ---------------------------------------------------------- protected files */

/** The protected file a step was refused, if that is what the step is. */
export function blockedOf(part: ToolPart): { path: string; short: string } | undefined {
  const g = store.state.guard;
  if (!g.protectedOn) return undefined;
  return blockedFile(part, g.patterns, { cwd: store.state.folder, home: g.home });
}

/** The line in place of a refused file step, with what can be done about it. */
export function BlockedStep({ part, short, path }: { part: ToolPart; short: string; path: string }) {
  // Its own subscription: whether one read can be allowed follows the engine and the activity.
  const s = useStore();
  const allowOnce = s.guard.engines[s.engine]?.allowOnce && s.activity === 'idle';
  return (
    <SmallLine
      label={`Kept ${short} from the agent`}
      role="note"
      cls="blocked-step"
      data={{ 'data-part': part.id }}
      icon={<IconShield size={13} />}
      text={<span title="The agent was told it can't open it.">{`Blocked: ${blockedVerb(part.tool)} ${short} (protected file)`}</span>}
      main={allowOnce ? { label: 'Allow once', title: 'Let the agent open this file one time, and tell it so', on: () => act({ action: 'allowOnce', path }) } : undefined}
      links={[{ label: 'Protected files', on: () => window.dispatchEvent(new CustomEvent(OPEN_PROTECTED)) }]}
    />
  );
}

/** Asks the app to open the Protected files panel. */
export const OPEN_PROTECTED = 'openhub-open-protected';

const ENGINE_ORDER: EngineId[] = ['claude-code', 'opencode', 'vscode-lm', 'direct', 'codex'];
const ENGINE_NAMES: Record<EngineId, string> = { 'claude-code': 'Claude Code', opencode: 'opencode', 'vscode-lm': 'Copilot / VS Code', direct: 'Direct BYOK', codex: 'Codex' };
/** How the command guard reaches each engine's commands, said plainly in the panel. */
const GUARD_BY_ENGINE: Record<EngineId, { level: 'blocked' | 'partly'; word: string; note: string }> = {
  'claude-code': { level: 'blocked', word: 'Asks first', note: 'Unless your Claude settings allow Bash: then it is stopped as it starts' },
  opencode: { level: 'partly', word: 'Asks first if opencode asks', note: "opencode runs commands without asking by default; set its bash permission to ask so the guard sees them" },
  'vscode-lm': { level: 'blocked', word: 'Asks first', note: 'MCP tools that run commands' },
  direct: { level: 'blocked', word: 'Asks first', note: 'MCP tools that run commands' },
  codex: { level: 'partly', word: 'Stops', note: 'Codex runs commands without asking; a dangerous one stops the reply, and may already have run' },
};
const LEVEL_WORDS = { blocked: 'Blocked', partly: 'Partly', none: "Can't block" } as const;

/** `/` › Options › Protected files. */
export function ProtectedPanel({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const g = s.guard;
  const remove = (p: string) => act({ action: 'setPatterns', patterns: g.patterns.filter((x) => x !== p) });
  const isDefault = g.patterns.length === DEFAULT_PROTECTED.length && g.patterns.every((p, i) => p === DEFAULT_PROTECTED[i]);
  return (
    <Sheet title="Protected files" onClose={onClose}>
      <label class="check-row protected-switch">
        <input type="checkbox" checked={g.protectedOn} onChange={(e) => act({ action: 'setProtected', on: e.currentTarget.checked })} />
        <span>Agents can't open these files</span>
      </label>
      <ul class={`pattern-list ${g.protectedOn ? '' : 'off'}`} aria-label="Protected files">
        {g.patterns.map((p) => (
          <li key={p}>
            <code>{p}</code>
            <button type="button" class="icon-btn" aria-label={`Remove ${p}`} title={`Remove ${p}`} onClick={() => remove(p)}>
              <IconClose size={10} />
            </button>
          </li>
        ))}
        {g.patterns.length === 0 && <li class="pattern-empty">No files are protected.</li>}
      </ul>
      <div class="guard-actions">
        <button type="button" class="btn" onClick={() => act({ action: 'addPattern' })}>
          Add pattern…
        </button>
        <button type="button" class="btn" disabled={isDefault} onClick={() => act({ action: 'resetPatterns' })}>
          Reset to defaults
        </button>
      </div>
      <h3 class="guard-section">By engine</h3>
      <ul class="engine-protection">
        {ENGINE_ORDER.map((e) => {
          const p = g.engines[e];
          return (
            <li key={e} data-engine={e}>
              <span class={`engine-dot e-${e}`} aria-hidden="true" />
              <div>
                <div>
                  {ENGINE_NAMES[e]} · <span class={`level ${p.level}`}>{LEVEL_WORDS[p.level]}</span>
                </div>
                <div class="row-sub">{p.note}</div>
              </div>
            </li>
          );
        })}
      </ul>
      <h3 class="guard-section">Command guard {g.guardOn ? '' : '(off)'}</h3>
      <ul class="engine-protection guard-engines">
        {ENGINE_ORDER.map((e) => (
          <li key={e} data-engine={e}>
            <span class={`engine-dot e-${e}`} aria-hidden="true" />
            <div>
              <div>
                {ENGINE_NAMES[e]} · <span class={`level ${GUARD_BY_ENGINE[e].level}`}>{GUARD_BY_ENGINE[e].word}</span>
              </div>
              <div class="row-sub">{GUARD_BY_ENGINE[e].note}</div>
            </div>
          </li>
        ))}
      </ul>
      <p class="guard-caveat">
        <IconWarn size={12} /> A shell command like <code>cat .env</code> can still read a file. {g.guardOn ? 'The command guard warns about those, but can\'t catch every way.' : 'The command guard is off ("opencodeHub.commandGuard.enabled"), so nothing warns about those.'}
      </p>
    </Sheet>
  );
}

/* ------------------------------------------------------------ command guard */

/** The red card for a permission request whose command the guard flagged (board 3). Deny first, no "Always allow". */
export function DangerCard({ request: p, danger, onAnswer }: { request: PermissionRequest; danger: CommandDanger; onAnswer: (e: MouseEvent, reply: 'once' | 'reject') => void }) {
  const tool = /^bash$/i.test(p.kind) ? 'Bash' : p.kind === 'mcp' ? 'MCP tool' : p.kind;
  return (
    <div class="request danger-card" role="alertdialog" aria-label="Dangerous command">
      <div class="danger-head">
        <IconWarn size={14} />
        <span class="danger-title">Dangerous command</span>
        <span class="danger-tool">{tool}</span>
      </div>
      {p.detail && <pre class="danger-command">{commandText(p)}</pre>}
      <div class="danger-reason">
        <Emphasized text={danger.reason} emphasis={danger.emphasis} />
      </div>
      <div class="request-actions danger-actions">
        <button type="button" class="btn deny" title="Deny (Alt+3)" onClick={(e) => onAnswer(e, 'reject')}>
          Deny
        </button>
        <button type="button" class="btn danger-allow" onClick={(e) => onAnswer(e, 'once')}>
          Allow once
        </button>
        <span class="danger-note">No “always” for this one</span>
      </div>
      <div class="danger-rules">
        {RULES_LINE} ·{' '}
        <button type="button" class="link-btn" onClick={() => act({ action: 'openSettings', query: 'opencodeHub.commandGuard' })}>
          Edit in settings
        </button>
      </div>
    </div>
  );
}

function commandText(p: PermissionRequest): string {
  if (p.kind !== 'mcp' || !p.detail) return p.detail ?? '';
  try {
    const o = JSON.parse(p.detail) as Record<string, unknown>;
    const c = o.command ?? o.cmd ?? o.script;
    return typeof c === 'string' ? c : Array.isArray(c) ? c.join(' ') : p.detail;
  } catch {
    return p.detail;
  }
}

/** "Reply stopped: dangerous command" (board 3b), and Codex's one-time explanation. */
export function GuardStopCards() {
  const s = useStore();
  const stop = s.guard.stops.find((x) => x.sessionId === s.sessionId && x.engine === s.engine);
  const codexInfo = s.engine === 'codex' && !!s.sessionId && !s.guard.codexInfoSeen;
  return (
    <>
      {stop && <StopCard stop={stop} busy={s.activity !== 'idle'} />}
      {codexInfo && <CodexInfo key={s.sessionId} sandbox={s.guard.codexSandbox} />}
    </>
  );
}

function StopCard({ stop, busy }: { stop: GuardStop; busy: boolean }) {
  const codex = stop.engine === 'codex';
  const choose = (choice: 'stopped' | 'continued') => act({ action: 'stopChoice', sessionId: stop.sessionId, choice });
  return (
    <SmallCard
      label="Reply stopped: dangerous command"
      role="alert"
      cls="stop-card"
      tone="bad"
      id={`stop-${stop.sessionId}`}
      title="Stopped: dangerous command"
      code={stop.command}
      note={stop.settled ? (stop.settled === 'continued' ? 'You let it continue.' : 'Left stopped.') : <b>It may already have run.</b>}
      primary={stop.settled ? undefined : { label: 'Leave stopped', soft: true, on: () => choose('stopped') }}
      links={[!stop.settled && { label: 'Let it continue', disabled: busy, title: 'Send a short message asking it to go on; the command is let through this once', on: () => choose('continued') }]}
      detail={
        <>
          {stop.reason} {codex ? 'Codex runs commands without asking OpenHub' : 'Claude Code ran this without asking OpenHub (your Claude settings allow it)'}, so this was stopped as it started.
        </>
      }
    />
  );
}

function CodexInfo({ sandbox }: { sandbox: string }) {
  const full = sandbox === 'danger-full-access';
  // Said once, not in every new chat: this chat's end is the end of it.
  useEffect(() => () => act({ action: 'codexInfoSeen' }), []);
  if (full)
    return <SmallCard notice="warn" keep label="Command guard with Codex" cls="codex-info" tone="warn" title="Codex can change files outside the project" note="Its sandbox is off, and OpenHub can only stop a dangerous command, not ask first." primary={{ label: 'Change', soft: true, title: 'Open the setting opencodeHub.codex.sandbox', on: () => act({ action: 'openSettings', query: 'opencodeHub.codex.sandbox' }) }} />;
  return <SmallLine label="Command guard with Codex" cls="codex-info" icon={<IconInfo size={12} />} text="Codex: dangerous commands are stopped, not asked first." more="Why" detail="Codex runs commands without asking OpenHub, so the guard can only stop one as it starts. Keep its sandbox on “workspace-write” (the default) so it cannot touch files outside the project." />;
}
