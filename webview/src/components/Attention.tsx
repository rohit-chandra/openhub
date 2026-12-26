import { Say } from './Say';
import { useEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ViewState } from '../../../src/shared/protocol';
import { ATTENTION_EVENTS, NOTIFY_LEVELS, counted } from '../../../src/shared/attention';
import type { AttentionEvent, AttentionItem, NotifyLevel } from '../../../src/shared/attention';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { notHeld } from '../../../src/shared/sessionStates';
import { relativeTime } from '../format';
import { IconClose, IconHourglass } from '../icons';
import { send, store } from '../store';
import { useNotice } from '../notices';
import { Sheet } from './Panels';
import '../styles/attention.css';

export const attentionKey = (i: { engine: string; sessionId: string }) => `${i.engine}|${i.sessionId}`;

const isOpen = (s: ViewState, i: AttentionItem) => i.engine === s.engine && i.sessionId === s.sessionId;

/** Sessions that wait for the user and count under the settings, the open one left out. */
export function waitingElsewhere(s: ViewState): AttentionItem[] {
  return counted(notHeld(s.attention, s.sessionMarks ?? {}), s.notify).filter((i) => i.kind === 'needs' && !isOpen(s, i));
}

/** How many sessions the History button should show: waiting ones, and finished unseen ones if the badge counts them. */
export function historyCount(s: ViewState): number {
  return counted(notHeld(s.attention, s.sessionMarks ?? {}), s.notify).filter((i) => !isOpen(s, i)).length;
}

const open = (i: AttentionItem) => send({ type: 'switchSession', sessionId: i.sessionId, engine: i.engine });

/** A session's state at a glance: amber dot (needs you), spinner (working), hourglass (waiting for background work), check (done), cross (failed). Shape tells them apart, not only colour. */
export function AttentionMark({ item }: { item: AttentionItem | undefined }) {
  if (!item) return <span class="att-mark none" aria-hidden="true" />;
  if (item.kind === 'needs') return <span class="att-mark needs" role="img" aria-label="Needs you" title="Needs you" />;
  if (item.kind === 'working') return <span class="att-mark working spinner" role="img" aria-label="Working" title="Working" />;
  // Waiting for a background task or agents: an hourglass, grey and still. Not "needs you".
  if (item.kind === 'waiting')
    return (
      <span class="att-mark waiting" role="img" aria-label="Waiting" title={item.text}>
        <IconHourglass size={12} />
      </span>
    );
  if (item.kind === 'failed')
    return (
      <svg class="att-mark failed" width="12" height="12" viewBox="0 0 12 12" role="img" aria-label="Stopped, not seen yet">
        <circle cx="6" cy="6" r="6" fill="currentColor" />
        <path d="M4 4l4 4M8 4l-4 4" stroke="var(--vscode-editor-background, #1e1e1e)" stroke-width="1.6" stroke-linecap="round" />
      </svg>
    );
  return (
    <svg class="att-mark done" width="12" height="12" viewBox="0 0 12 12" role="img" aria-label="Finished, not seen yet">
      <circle cx="6" cy="6" r="6" fill="currentColor" />
      <path d="M3.4 6.2l1.7 1.7 3.5-3.6" stroke="var(--vscode-editor-background, #1e1e1e)" stroke-width="1.6" fill="none" stroke-linecap="round" />
    </svg>
  );
}

/** One row of the History's "Needs you" and "Working" sections. */
export function AttentionRow({ item, onDone }: { item: AttentionItem; onDone: () => void }) {
  return (
    <li class={`row session att-row ${item.kind}`}>
      <button type="button" class="row-main" title={`Open ${item.title}`} onClick={() => (open(item), onDone())}>
        <span class="row-title">
          <AttentionMark item={item} />
          {item.title}
        </span>
        {item.kind !== 'working' && <span class="row-sub att-text">{item.text}</span>}
        <span class="row-sub">
          {ENGINE_LABELS[item.engine]} · {relativeTime(item.since)}
        </span>
      </button>
    </li>
  );
}

/**
 * Another session that waits for the user, while a chat is open: one line over the message box,
 * beside Agent Smith. Its name glows for a few seconds when it starts to wait and stays amber.
 * A short, ordinary command can be denied or allowed once from here; anything else (edits, long or
 * risky commands, questions, plans) only opens the session. In a narrow view there is no room to
 * show the command, so it cannot be allowed there either (`styles/attention.css`).
 *
 * The start screen has no line: the session's own row says that it waits (`Recent` in App.tsx).
 */
export function AttentionLine({ s, onShowAll }: { s: ViewState; onShowAll: () => void }) {
  const items = waitingElsewhere(s);
  const signature = items.map(attentionKey).join(',');
  const [dismissed, setDismissed] = useState('');
  // A new session that needs you brings the line back.
  useEffect(() => {
    if (dismissed && !signature.split(',').every((k) => dismissed.split(',').includes(k))) setDismissed('');
  }, [signature]);
  const i = s.messages.length && dismissed !== signature ? items[0] : undefined;
  const hide = () => setDismissed(signature);
  useNotice(
    i && {
      rank: 'waits',
      card: { label: 'Sessions that need you', title: i.title, primary: { label: 'Open', on: () => open(i) }, close: { on: hide } },
      line: (more) => <WaitingLine i={i} count={items.length - 1} signature={signature} onShowAll={onShowAll} onHide={hide} others={more} />,
    },
  );
  return null;
}

function WaitingLine({ i, count: more, signature, onShowAll, onHide, others }: { i: AttentionItem; count: number; signature: string; onShowAll: () => void; onHide: () => void; others: ComponentChildren }) {
  const view = i.event === 'question' ? 'Answer' : 'Review';
  return (
    <section class="att-line-row" aria-label="Sessions that need you">
      <Say text={more > 0 ? `${i.title} and ${more} more sessions need you.` : `Another session, ${i.title}, ${i.quick ? `wants to run ${i.quick.command}` : lowerFirst(i.text)}`} />
      <span class="att-dot" key={`dot ${signature}`} />
      <button type="button" class="att-name" key={signature} title={`Open ${i.title} (${ENGINE_LABELS[i.engine]})`} onClick={() => open(i)}>
        {i.title}
      </button>
      {more > 0 ? (
        <>
          <span class="att-what">and {more} more need you</span>
          <button type="button" class="att-btn main" onClick={onShowAll}>
            Show all
          </button>
        </>
      ) : (
        <>
          <span class="att-what">{i.quick ? <>wants to run <code>{i.quick.command}</code></> : lowerFirst(i.text)}</span>
          {i.quick && (
            <span class="att-quick">
              <button type="button" class="att-btn" onClick={() => send({ type: 'attentionReply', requestId: i.quick!.requestId, reply: 'reject' })}>
                Deny
              </button>
              <button type="button" class="att-btn main" onClick={() => send({ type: 'attentionReply', requestId: i.quick!.requestId, reply: 'once' })}>
                Allow once
              </button>
            </span>
          )}
          <button type="button" class={`att-btn main ${i.quick ? 'narrow-only' : ''}`} onClick={() => open(i)}>
            {view}
          </button>
        </>
      )}
      {others}
      <button type="button" class="icon-btn att-hide" title="Hide until another session needs you" aria-label="Hide until another session needs you" onClick={onHide}>
        <IconClose size={10} />
      </button>
    </section>
  );
}
/** "Asked you a question" after a name reads "asked you a question"; "OpenAI is down" stays. */
const lowerFirst = (t: string) => (/^[A-Z][a-z]+ /.test(t) ? t.charAt(0).toLowerCase() + t.slice(1) : t);

const EVENT_ROWS: Record<AttentionEvent, { name: string; hint: string }> = {
  approval: { name: 'Needs your approval', hint: 'A command, an edit, a tool' },
  question: { name: 'Asks a question or shows a plan', hint: 'The agent waits for your answer' },
  finished: { name: 'Finished', hint: 'Only for sessions you are not looking at' },
  failed: { name: 'Failed or stopped', hint: 'Errors, usage limits, a crashed engine' },
};
const LEVEL_LABELS: Record<NotifyLevel, string> = { off: 'Off', openhub: 'In OpenHub', vscode: '+ VS Code', desktop: '+ Desktop' };
const LEVEL_TITLES: Record<NotifyLevel, string> = {
  off: 'Not shown anywhere',
  openhub: 'The session list, the line over the message box and the badges',
  vscode: 'Also a VS Code notification when the session is not on screen',
  desktop: 'Also a desktop notification while VS Code is in the background',
};

/** Which events are told, and how far: Off, In OpenHub, + VS Code, + Desktop. */
export function NotificationsPanel({ s, onClose }: { s: ViewState; onClose: () => void }) {
  return (
    <Sheet title="Notifications" onClose={onClose}>
      <p class="sheet-note">Each level includes the ones to its left. A session you are looking at never sends a notification.</p>
      <ul class="list notify-list">
        {ATTENTION_EVENTS.map((event) => (
          <li class="notify-row" key={event}>
            <div class="notify-words">
              <span class="notify-name">{EVENT_ROWS[event].name}</span>
              <span class="row-sub">{EVENT_ROWS[event].hint}</span>
            </div>
            <div class="segmented notify-levels" role="radiogroup" aria-label={EVENT_ROWS[event].name}>
              {NOTIFY_LEVELS.map((level) => (
                <button key={level} type="button" role="radio" aria-checked={s.notify.levels[event] === level} class={s.notify.levels[event] === level ? 'on' : ''} title={LEVEL_TITLES[level]} onClick={() => send({ type: 'setNotify', levels: { [event]: level } })}>
                  {LEVEL_LABELS[level]}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ul>
      <label class="check-row">
        <input type="checkbox" checked={s.notify.sound} onChange={(e) => send({ type: 'setNotify', sound: e.currentTarget.checked })} />
        <span>Play a short sound with each notification</span>
      </label>
      <label class="check-row">
        <input type="checkbox" checked={s.notify.badgeUnseen} onChange={(e) => send({ type: 'setNotify', badgeUnseen: e.currentTarget.checked })} />
        <span>Count finished sessions I have not opened in the badges</span>
      </label>
      <div class="notify-foot">
        <button type="button" class="btn" onClick={() => send({ type: 'testNotification' })}>
          Send a test notification
        </button>
        <span class="row-sub">Desktop notifications work on Windows, macOS, Linux and WSL; over SSH or in a browser you get VS Code's instead.</span>
      </div>
    </Sheet>
  );
}

let audio: AudioContext | undefined;
/** Two soft notes. Silent if the webview may not play sound yet (no click in it so far). */
export function chime(): void {
  try {
    audio ??= new AudioContext();
    const t = audio.currentTime;
    for (const [i, f] of [880, 1320].entries()) {
      const o = audio.createOscillator();
      const g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t + i * 0.12);
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.12 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.12 + 0.25);
      o.connect(g).connect(audio.destination);
      o.start(t + i * 0.12);
      o.stop(t + i * 0.12 + 0.3);
    }
  } catch {
    /* no sound here */
  }
}

/** Play the chime when the host asks for it. */
export function useChime(): void {
  useEffect(() => store.onHostMessage((m) => m.type === 'chime' && chime()), []);
}
