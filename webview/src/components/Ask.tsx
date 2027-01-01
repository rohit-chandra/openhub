import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { askLabel, askText, dangerShort } from '../../../src/shared/ask';
import type { PermissionReply, PermissionRequest } from '../../../src/shared/types';
import { IconCheck, IconCopy } from '../icons';
import { send, store } from '../store';
import '../styles/ask.css';

/** A key press (not a click) this soon after a request appears is a stray key meant for something else. */
const ARM_MS = 900;
/** Alt+1, Alt+2 and Alt+3 answer the first request: named in the tooltips. */
export const REPLIES = [
  { reply: 'once', label: 'Allow once', key: '1' },
  { reply: 'always', label: 'Always', key: '2' },
  { reply: 'reject', label: 'Deny', key: '3' },
] as const;
const replyOf = (reply: PermissionReply) => REPLIES.find((r) => r.reply === reply)!;

/** A small copy icon after a command. */
export function CopyIcon({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    send({ type: 'copy', text });
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button type="button" class="copy-icon" aria-label={done ? 'Copied' : 'Copy the command'} title={done ? 'Copied' : 'Copy the command'} onClick={copy}>
      {done ? <IconCheck size={11} /> : <IconCopy size={11} />}
    </button>
  );
}

/** What the call gives the tool: from the request, or from the step it belongs to (opencode names only the tool). */
function sentTo(p: PermissionRequest): string | undefined {
  if (p.detail && p.detail !== '*') return p.detail === '{}' ? undefined : p.detail;
  for (let i = store.state.messages.length - 1; p.callId && i >= 0; i--)
    for (const part of store.state.messages[i].parts) if (part.type === 'tool' && part.callId === p.callId && Object.keys(Object(part.input)).length) return JSON.stringify(part.input, null, 2);
  return undefined;
}

/**
 * The approvals that wait, over the message box: two slim lines each, without a box, beside Agent
 * Smith (`Roamer.tsx` keeps him at the right end while they are there). The first says what, always in
 * full; the second has the answers. A dangerous command is red, Deny is its button, and it has no "Always".
 * One that Auto mode asks about after outside content was read says so, and can be allowed in this chat.
 */
export function AskLines({ requests, onAnswer }: { requests: PermissionRequest[]; onAnswer: (id: string, reply: PermissionReply) => void }) {
  const box = useRef<HTMLDivElement>(null);
  const [long, setLong] = useState(false);
  // More than fits, by its number or by one long command: then the lines scroll, and the first is in view.
  useLayoutEffect(() => {
    const el = box.current;
    // By the lines themselves: the reason behind "no sandbox" stands out of them, and must not be cut off by a scroll box.
    const last = el?.lastElementChild as HTMLElement | null | undefined;
    if (el && last) setLong(last.offsetTop + last.offsetHeight > el.clientHeight + 1);
  });
  if (!requests.length) return null;
  return (
    <div class={`ask-lines ${long ? 'long' : ''}`} ref={box}>
      {requests.map((p, i) => (
        <AskLine key={p.id} request={p} first={i === 0} onAnswer={onAnswer} />
      ))}
    </div>
  );
}

function AskLine({ request: p, first, onAnswer }: { request: PermissionRequest; first: boolean; onAnswer: (id: string, reply: PermissionReply) => void }) {
  const shownAt = useRef(Date.now());
  const [details, setDetails] = useState(false);
  const [why, setWhy] = useState(false);
  /** Auto mode asks about a step that sends something after outside content was read. */
  const careful = p.danger ? undefined : p.careful;
  const { folder, mcp } = store.state;
  const t = askText(p, folder, mcp.map((m) => m.name));
  // `detail` is 0 for a button pressed with Enter or Space: one that comes right after the request appeared was meant for something else.
  const meant = (e: MouseEvent) => e.detail !== 0 || Date.now() - shownAt.current >= ARM_MS;
  const button = (reply: PermissionReply, main = false) => {
    const r = replyOf(reply);
    // A dangerous command is allowed with the mouse only; Alt+3 denies it.
    const key = first && !(p.danger && reply !== 'reject') ? `Alt+${r.key}` : undefined;
    return (
      <button type="button" class={`${main ? 'att-btn main' : 'small-link'} ask-${reply}`} title={`${reply !== 'always' ? r.label : careful ? 'Allow steps of this kind in this chat' : 'Always allow'}${key ? ` (${key})` : ''}`} aria-keyshortcuts={key} onClick={(e) => meant(e) && onAnswer(p.id, reply)}>
        {reply === 'always' && careful ? 'Allow in this chat' : r.label}
      </button>
    );
  };
  const sent = t.more === 'details' ? sentTo(p) : undefined;
  const label = p.danger ? `Dangerous command: ${t.code ?? p.title}. ${p.danger.reason}` : askLabel(t) + (careful ? ` · ${careful.short}` : '');
  return (
    <section class={`ask-line ${p.danger ? 'danger' : ''}`} role="group" aria-label={label}>
      <span class="att-dot" aria-hidden="true" />
      <div class="ask-main">
        <div class="ask-what">
          {!(p.danger && t.command) && <>{t.verb} </>}
          {t.code && <code>{t.code}</code>}
          {t.text}
          {t.command && t.code && <CopyIcon text={t.code} />}
          {t.note && <span class="ask-note"> · {t.note}</span>}
          {careful && <span class="ask-note"> · {careful.short}</span>}
          {p.danger && (
            <span class="ask-why" title={p.danger.reason}>
              {' '}
              {dangerShort(p.danger)}
            </span>
          )}
        </div>
        <div class="ask-acts">
          {p.danger ? (
            <>
              {button('reject', true)}
              {button('once')}
            </>
          ) : (
            <>
              {button('once', true)}
              {button('reject')}
              {button('always')}
            </>
          )}
          {t.more === 'change' && (
            <button type="button" class="small-link ask-change" title="Open what would change in the editor" onClick={() => send({ type: 'permissionChange', requestId: p.id })}>
              Change
            </button>
          )}
          {sent && (
            <button type="button" class="small-link ask-details" title="What is sent to the tool" aria-expanded={details} onClick={() => setDetails(!details)}>
              Details
            </button>
          )}
          {careful && (
            <button type="button" class="small-link ask-reason" title="What was read, and why this is asked in Auto mode" aria-expanded={why} onClick={() => setWhy(!why)}>
              Why
            </button>
          )}
          {p.outside && !p.outside.sandboxed && <NoSandbox reason={p.outside.reason} />}
        </div>
        {careful && why && <p class="ask-because">{careful.why}</p>}
        {details && sent && (
          <div class="ask-sent">
            <pre>{sent}</pre>
            {p.readOnlyServer && !p.danger && (
              <button
                type="button"
                class="small-link"
                title={`Run every tool that ${p.readOnlyServer} marks read only without asking. Change it under MCP servers.`}
                onClick={(e) => {
                  if (!meant(e)) return;
                  send({ type: 'mcpReadOnly', name: p.readOnlyServer!, on: true });
                  onAnswer(p.id, 'once');
                }}
              >
                Always allow reading from {p.readOnlyServer}
              </button>
            )}
          </div>
        )}
      </div>
    </section>
  );
}

/** Codex wants to run it outside its sandbox. Pointing at it, or going to it with Tab, says why. */
function NoSandbox({ reason }: { reason?: string }) {
  const why = reason ?? 'Codex wants to run it without its sandbox.';
  return (
    <span class="ask-sandbox" tabIndex={0} aria-label={`No sandbox. ${why}`}>
      · no sandbox
      <span class="ask-tip" role="tooltip">
        {why}
      </span>
    </span>
  );
}
