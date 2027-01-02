import { useEffect, useMemo, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { STOPPED_COMMAND, STOPPED_UNCHECKED, placeholdersIn } from '../../../src/shared/secretOutput';
import type { ChatMessage, EngineId, ToolPart } from '../../../src/shared/types';
import { ENGINE_LABELS } from '../../../src/shared/types';
import type { UncheckedAsk } from '../../../src/shared/vault';
import { IconInfo, IconShield } from '../icons';
import { useNotice } from '../notices';
import { send, store } from '../store';
import { Sheet } from './Panels';
import { SmallLine } from './SmallCard';
import { Shell } from './SecretLine';

/* --------------------------------------------------- when it cannot run */

/** What an agent reads cannot be checked: Stop or Continue, once per conversation. */
export function UncheckedAsks({ s }: { s: ViewState }) {
  const a = s.secrets.unchecked[0];
  return a ? <Unchecked key={a.id} a={a} /> : null;
}

function Unchecked({ a }: { a: UncheckedAsk }) {
  const title = 'Can’t check for secrets';
  const answer = (choice: 'stop' | 'continue') => send({ type: 'uncheckedAnswer', id: a.id, choice });
  useNotice({
    rank: 'asks',
    card: { label: title, title },
    line: (more) => (
      <Shell title={title} label={title} tone="warn" open more={more} rest={<span>{a.what ? <><code>{a.what}</code> waits. The model may see its secrets.</> : 'Your message waits. The model may see secrets in what the agent reads.'}</span>}>
        <button type="button" class="btn small soft even" onClick={() => answer('stop')}>
          Stop
        </button>
        <button type="button" class="btn small soft even" onClick={() => answer('continue')}>
          Continue
        </button>
      </Shell>
    ),
  });
  return null;
}

/** The secrets' part of the state; drawn again only when that part is another one. */
function useSecrets() {
  const [v, setV] = useState(store.state.secrets);
  useEffect(() => store.subscribe(() => setV(store.state.secrets)), []);
  return v;
}

/* ------------------------------------------------- grey lines in the chat */

const text = (p: ToolPart) => `${p.output ?? ''}\n${p.error ?? ''}`;
const cache = new WeakMap<ToolPart, string[]>();
const keptIn = (p: ToolPart) => {
  let k = cache.get(p);
  if (!k) cache.set(p, (k = placeholdersIn(text(p))));
  return k;
};
const program = (p: ToolPart) => {
  const i = (p.input ?? {}) as { command?: unknown; cmd?: unknown };
  const c = i.command ?? i.cmd;
  return (Array.isArray(c) ? c.join(' ') : typeof c === 'string' ? c : p.tool).split('\n')[0];
};

/** Where a step read: the file, or the command. */
const source = (p: ToolPart) => {
  const i = (p.input ?? {}) as Record<string, unknown>;
  const file = i.file_path ?? i.filePath ?? i.path;
  return typeof file === 'string' ? (file.split(/[\\/]/).pop() ?? file) : program(p).slice(0, 80);
};

/** Under a reply, one line each: how many secrets the agent did not get, and what was not run because of one. */
export function KeptLines({ replies, last }: { replies: readonly ChatMessage[]; /** The newest reply, and nothing runs: "Run it" is offered. */ last: boolean }) {
  const found = useMemo(() => {
    const steps = replies.flatMap((m) => m.parts).filter((p): p is ToolPart => p.type === 'tool' && !!(p.output || p.error));
    const kept = new Map<string, string>();
    for (const p of steps) if (!text(p).includes(STOPPED_COMMAND)) for (const k of keptIn(p)) if (!kept.has(k)) kept.set(k, source(p));
    return { kept: [...kept], needs: steps.filter((p) => text(p).includes(STOPPED_COMMAND)), unchecked: steps.filter((p) => text(p).includes(STOPPED_UNCHECKED)) };
  }, [replies]);
  const n = found.kept.length;
  return (
    <>
      {n > 0 && (
        <SmallLine
          label="Secrets kept from the agent"
          cls="kept-line"
          icon={<IconShield size={13} />}
          text={`Kept ${n} ${n === 1 ? 'secret' : 'secrets'} from the agent`}
          more="Details"
          detail={
            <>
              {found.kept.map(([name, where]) => (
                <div key={name}>
                  <code>{name}</code> in {where}
                </div>
              ))}
              The model sees only these names. When the agent writes the file again, OpenHub puts the value back.
            </>
          }
        />
      )}
      {found.needs.length > 0 && <SmallLine label="Command stopped" cls="kept-line" icon={<IconShield size={13} />} text={`Stopped ${program(found.needs[0]).split(/\s/)[0]}: it needs a secret the agent can’t see`} more="Why" detail="The command held the secret’s name, not its value. The program can read the value from its own config file or an environment variable, or you can save the secret for the agent to use." />}
      {found.unchecked.length > 0 && <SmallLine label="Command not run" cls="kept-line" icon={<IconInfo size={13} />} text={`Did not run ${program(found.unchecked[0]).slice(0, 60)}`} links={[last && { label: 'Run it', title: 'Go on in this chat without the check, and ask the agent to run it', on: () => send({ type: 'outputChoice', choice: 'continue', run: program(found.unchecked[0]) }) }]} />}
    </>
  );
}

/** Under the user's message: what was masked or covered in it without asking. */
export function MaskedNotes({ message, next }: { message: ChatMessage; /** When the user's next message was written. */ next: number | undefined }) {
  const { notes } = useSecrets();
  // The engine's clock may be a moment behind.
  const mine = notes.filter((n) => n.at <= message.createdAt + 60_000 && n.at > message.createdAt - 15_000 && (next === undefined || n.at < next - 1000));
  return (
    <>
      {mine.map((n) => (
        <SmallLine key={n.id} label="Secret check" cls="kept-line" icon={<IconShield size={13} />} text={n.text} links={[n.again && { label: 'Ask me again', title: 'Ask before a secret is masked, from the next message on', on: () => send({ type: 'secretsAskAgain' }) }]} />
      ))}
    </>
  );
}

/** At the end of a chat that goes on without the check, or with an engine that cannot be checked (said once). */
export function UncheckedLine() {
  const s = useSecrets();
  const slot = `${store.state.engine}:${store.state.sessionId ?? ''}`;
  if (s.goingOn.includes(slot)) return <SmallLine label="Secret check" cls="unchecked-line" icon={<IconInfo size={13} />} text="Not checked for secrets in this chat" links={[{ label: 'Turn on', title: 'Try the check again from the next step', on: () => send({ type: 'outputChoice' }) }]} />;
  if (s.uncheckedEngine) return <SmallLine label="Secret check" cls="unchecked-line" icon={<IconInfo size={13} />} text={`What ${ENGINE_LABELS[store.state.engine]} reads is not checked for secrets`} more="Why" detail={`${s.uncheckedEngine}. Your own messages, files and pictures are checked.`} />;
  return null;
}

/* -------------------------------------------------------------- the panel */

const ORDER: EngineId[] = ['claude-code', 'opencode', 'codex', 'grok', 'vscode-lm', 'direct'];
const NAMES: Record<EngineId, string> = { 'claude-code': 'Claude Code', opencode: 'opencode', codex: 'Codex', grok: 'Grok', 'vscode-lm': 'Copilot / VS Code', direct: 'Direct BYOK' };
const WORDS = { checked: 'Checked', partly: 'Partly', none: 'Not checked', failed: 'Not working' } as const;
const COLOURS = { checked: 'blocked', partly: 'partly', none: 'none', failed: 'none' } as const;
type Change = Omit<Extract<Parameters<typeof send>[0], { type: 'setSecrets' }>, 'type'>;
const set = (c: Change) => send({ type: 'setSecrets', ...c });

function Seg<T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) {
  return (
    <span class="secret-seg" role="radiogroup" aria-label={label}>
      {options.map(([v, name]) => (
        <button key={v} type="button" role="radio" aria-checked={value === v} class={value === v ? 'on' : ''} onClick={() => onChange(v)}>
          {name}
        </button>
      ))}
    </span>
  );
}

/** `/` › Options › Secret check. */
export function SecretCheckPanel({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const c = s.secrets;
  const row = (on: boolean, name: string, hint: string, change: (on: boolean) => void) => (
    <label class="check-row">
      <input type="checkbox" checked={on} onChange={(e) => change(e.currentTarget.checked)} />
      <span>
        {name}
        <span class="row-sub">{hint}</span>
      </span>
    </label>
  );
  return (
    <Sheet title="Secret check" onClose={onClose}>
      <div class="check-group">
        {row(c.check, 'Messages and attached files', 'Asks before a secret is sent', (check) => set({ check }))}
        {row(c.pictures, 'Pictures', 'Read on this computer, about a second each', (pictures) => set({ pictures }))}
        {row(c.output, 'What agents read', 'Files, command output and MCP tools. From the next chat on', (output) => set({ output }))}
      </div>
      <h3 class="guard-section">When I send a secret</h3>
      <Seg label="When I send a secret" value={c.whenSending} options={[['once', 'Ask once, then mask'], ['always', 'Ask every time']]} onChange={(whenSending) => set({ whenSending })} />
      <h3 class="guard-section">When the check can't run</h3>
      <Seg label="When the check can't run" value={c.whenUnchecked} options={[['ask', 'Ask once per chat'], ['stop', 'Stop'], ['continue', 'Continue']]} onChange={(whenUnchecked) => set({ whenUnchecked })} />
      <h3 class="guard-section">What agents read, by engine</h3>
      <ul class="engine-protection">
        {ORDER.map((e) => {
          const v = c.coverage[e];
          return (
            <li key={e} data-engine={e}>
              <span class={`engine-dot e-${e}`} aria-hidden="true" />
              <div>
                <div>
                  {NAMES[e]} · <span class={`level ${v ? COLOURS[v.level] : ''}`}>{v ? WORDS[v.level] : 'Not started yet'}</span>
                </div>
                <div class="row-sub">{v?.note ?? 'Known once the engine runs'}</div>
              </div>
            </li>
          );
        })}
      </ul>
      <p class="sheet-note">It finds most secrets, not all. Nothing leaves this computer for it.</p>
    </Sheet>
  );
}
