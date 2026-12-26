import { useFocusInside } from '../focus';
import { useEffect, useId, useMemo, useRef, useState } from 'preact/hooks';
import type { RefObject } from 'preact';
import type { ViewState } from '../../../src/shared/protocol';
import { isBuiltin, parseSlash } from '../../../src/core/slashCommands';
import { shellCommand } from '../../../src/shared/shell';
import { checkText, isHashed, scanOutbound } from '../../../src/shared/secretCheck';
import type { CheckOptions, OutboundMatch } from '../../../src/shared/secretCheck';
import { agoText } from '../../../src/shared/vault';
import type { VaultAsk } from '../../../src/shared/vault';
import { IconCopy, IconKey, IconShield, IconWarn } from '../icons';
import { send } from '../store';
import { Sheet } from './Panels';
import type { Found } from './SecretLine';
import '../styles/secrets.css';

const optionsOf = (s: ViewState): CheckOptions => ({ deep: true, extraPatterns: s.secrets.extraPatterns, ignore: s.secrets.ignore, known: s.secrets.known, allowed: s.secrets.allowed });

/** Secrets in what Send would send now (the text, a quote, attachments' text); none when the check does not apply. */
export function findSecrets(s: ViewState, text: string, quote?: string): OutboundMatch[] {
  if (!s.secrets.check || s.secrets.local) return [];
  if (shellCommand(text) !== undefined) return [];
  const slash = parseSlash(text.trim());
  if (slash && isBuiltin(slash.name)) return [];
  // An attachment the host has looked at is counted there (`findAll`), not a second time here.
  const all = scanOutbound({ text: quote ? `${quote}\n\n${text}` : text, attachments: s.attachments.filter((a) => !a.check) }, optionsOf(s));
  // One row per value: the same token twice is one decision.
  const seen = new Set<string>();
  return all.filter((m) => (seen.has(m.value) ? false : (seen.add(m.value), true)));
}

/** The attachments the host looked at: files read by their path, and pictures. */
export function findAll(s: ViewState, text: string, quote?: string): Found {
  const matches = findSecrets(s, text, quote);
  const on = s.secrets.check && !s.secrets.local && !(shellCommand(text) !== undefined);
  const with_ = (...states: string[]) => (on ? s.attachments.filter((a) => a.check && states.includes(a.check.state)) : []);
  // A covered picture whose boxes are all open again has nothing left to ask about.
  return { matches, files: with_('found'), pictures: with_('covered').filter((a) => a.check!.boxes?.some((b) => !b.open)), unread: with_('unreadable') };
}

/** Whether Send has to ask. After "Mask and send" was chosen once, sure finds are masked without a question, and so is a value that was masked before. */
export function mustAsk(s: ViewState, f: Found): boolean {
  if (f.unread.length) return true;
  if (!f.matches.length && !f.files.length && !f.pictures.length) return false;
  if (s.secrets.whenSending === 'always') return true;
  const before = (v: string) => isHashed(s.secrets.maskedBefore, v);
  if (!s.secrets.maskFromNow) return f.files.length > 0 || f.pictures.length > 0 || f.matches.some((m) => !before(m.value));
  return f.matches.some((m) => m.uncertain && !before(m.value)) || f.files.some((a) => a.check!.uncertain);
}

/**
 * The secrets drawn highlighted in the message box while the card is open (a textarea cannot
 * colour a part of its text): a copy of the text in the same box is shown, and the textarea's
 * own text is made transparent until the card closes.
 */
export function SecretMirror({ input, text, s, width, left, onLeave }: { input: RefObject<HTMLTextAreaElement | null>; text: string; s: ViewState; width: number; /** Values that stay as they are, and a click on a marked one. */ left: ReadonlySet<string>; onLeave?: (value: string) => void }) {
  const [box, setBox] = useState<{ top: number; left: number; width: number; height: number; style: Record<string, string> }>();
  const matches = useMemo(() => checkText(text, optionsOf(s)), [text]);
  // After the message box has sized itself to the text (its own layout effect runs after this one).
  useEffect(() => {
    const el = input.current;
    if (!el) return;
    const cs = getComputedStyle(el);
    const style: Record<string, string> = {};
    for (const k of ['fontFamily', 'fontSize', 'fontWeight', 'lineHeight', 'letterSpacing', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft', 'borderTopWidth', 'borderLeftWidth', 'whiteSpace', 'wordBreak', 'overflowWrap', 'tabSize'] as const) style[k] = cs[k];
    // A textarea lays text out a hair wider than a div of the same width: a few pixels more keeps the lines the same.
    setBox({ top: el.offsetTop, left: el.offsetLeft, width: el.offsetWidth + 4, height: Math.max(el.offsetHeight, el.scrollHeight), style });
  }, [text, width]);
  if (!box || !matches.length) return null;
  const parts: preact.ComponentChildren[] = [];
  let at = 0;
  for (const m of matches) {
    parts.push(text.slice(at, m.start));
    parts.push(<mark key={m.start} class={`${left.has(m.value) ? 'left' : ''} ${onLeave ? 'can' : ''}`} title={onLeave ? (left.has(m.value) ? 'Mask it' : 'Leave it as it is') : undefined} onClick={onLeave && (() => onLeave(m.value))}>{text.slice(m.start, m.end)}</mark>);
    at = m.end;
  }
  parts.push(text.slice(at));
  return (
    <div class="secret-mirror" aria-hidden={onLeave ? undefined : 'true'} style={{ top: `${box.top}px`, left: `${box.left}px`, width: `${box.width}px`, height: `${box.height}px`, ...box.style, borderStyle: 'solid', borderColor: 'transparent' }}>
      {parts}
    </div>
  );
}

/* ------------------------------------------------------------ saved secrets */

/** `/` → Options → Saved secrets, and OpenHub: Manage saved secrets (board 2b). Values are never shown. */
export function SavedSecretsPanel({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const [copying, setCopying] = useState<string>();
  const saved = s.secrets.saved;
  return (
    <Sheet title="Saved secrets" onClose={onClose}>
      <div class="vault-panel">
        <p class="vault-safe">
          <IconShield size={13} />
          <span>Agents can use these on the site shown, but never see the values. Stored encrypted by VS Code on this computer.</span>
        </p>
        {!s.secrets.save.ok && <p class="vault-note">{s.secrets.save.why}</p>}
        {saved.length === 0 && <p class="vault-empty">No saved secrets yet. Paste a token in a message and choose Save for the agent to use, or add one here.</p>}
        <ul class="vault-list">
          {saved.map((e) => (
            <li class="vault-row" key={e.name}>
              <div class="vault-head">
                <IconKey size={13} />
                <span class="vault-name">{e.name}</span>
                <span class="vault-keep">{e.keep === 'session' ? 'This session' : 'Until removed'}</span>
              </div>
              <div class="vault-line">
                Only for <span class="vault-site">{e.site}</span>
              </div>
              <div class="vault-line">
                Value <span class="vault-dots">••••••••••••</span> · {e.lastUsed ? `last used ${agoText(e.lastUsed)}` : 'not used yet'}
              </div>
              <div class="vault-actions">
                <button type="button" class="btn small" onClick={() => setCopying(e.name)}>
                  Copy
                </button>
                <button type="button" class="btn small" onClick={() => send({ type: 'vaultAction', action: 'replace', name: e.name })}>
                  Replace…
                </button>
                <button type="button" class="btn small danger-outline" onClick={() => send({ type: 'vaultAction', action: 'remove', name: e.name })}>
                  Remove
                </button>
              </div>
            </li>
          ))}
        </ul>
        <div>
          <button type="button" class="btn" onClick={() => send({ type: 'vaultAction', action: 'add' })}>
            Add secret…
          </button>
        </div>
        <p class="vault-foot">Also in the Command Palette: OpenHub: Manage saved secrets. Removing one stops every agent from using it at once.</p>
        {copying && <CopyConfirm name={copying} onClose={() => setCopying(undefined)} />}
      </div>
    </Sheet>
  );
}

function CopyConfirm({ name, onClose }: { name: string; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), onClose());
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, []);
  const root = useRef<HTMLDivElement>(null);
  const id = useId();
  useFocusInside(root, '.primary');
  return (
    <div class="vault-dialog-back" onClick={onClose}>
      <div class="vault-dialog" ref={root} role="alertdialog" aria-label={`Copy ${name} to the clipboard?`} aria-describedby={id} onClick={(e) => e.stopPropagation()}>
        <div class="vault-dialog-title">
          <IconCopy size={14} />
          <span>Copy {name} to the clipboard?</span>
        </div>
        <p id={id}>The clipboard is cleared again in 30 seconds. The value is never shown here or in the chat.</p>
        <p class="vault-dialog-warn">
          <IconWarn size={12} />
          <span>Pasting it into the chat would show it to the model. OpenHub will catch it and offer to mask it.</span>
        </p>
        <div class="vault-dialog-actions">
          <button type="button" class="btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            class="btn primary"
            onClick={() => {
              send({ type: 'vaultAction', action: 'copy', name });
              onClose();
            }}
          >
            Copy
          </button>
        </div>
      </div>
    </div>
  );
}

/* ---------------------------------------------------------------- approvals */

/** "the wiki" for wiki.example.com; the host itself when its first word says little. */
function siteWord(site: string): string {
  const first = site.split('.').find((l) => !/^(?:api|www|app|rest)$/.test(l)) ?? site;
  return /^[a-z]{2,12}$/.test(first) && site.split('.').length > 2 ? `the ${first}` : site;
}

/** An agent's request with a saved secret that waits for the user (board A3). */
export function VaultAsks({ s }: { s: ViewState }) {
  if (!s.secrets.asks.length) return null;
  return (
    <div class="requests vault-asks">
      {s.secrets.asks.map((a) => (
        <VaultAskCard key={a.id} a={a} />
      ))}
    </div>
  );
}

function VaultAskCard({ a }: { a: VaultAsk }) {
  const change = a.kind === 'change';
  return (
    <div class="vault-ask" role="group" aria-label={change ? `Agent wants to change ${a.site}` : `Agent wants to read ${a.site}`}>
      <div class="vault-ask-head">
        <IconKey size={14} />
        <span class="vault-ask-title">{change ? `Agent wants to change ${siteWord(a.site)}` : `Agent wants to read ${siteWord(a.site)}`}</span>
        <span class="vault-ask-uses">uses {a.secret}</span>
      </div>
      <div class="vault-ask-what">
        <div>
          {a.method}
          {'  '}
          {a.site}
        </div>
        <div>{a.path}</div>
      </div>
      <div class="vault-ask-summary">{renderSummary(a.summary)}</div>
      <div class="request-actions">
        <button type="button" class="btn allow" onClick={() => send({ type: 'vaultAnswer', id: a.id, answer: 'once' })}>
          Allow once
        </button>
        <button type="button" class="btn" onClick={() => send({ type: 'vaultAnswer', id: a.id, answer: 'deny' })}>
          Deny
        </button>
        {a.hasBody && (
          <button type="button" class="btn" onClick={() => send({ type: 'vaultAnswer', id: a.id, answer: 'see' })}>
            See change
          </button>
        )}
      </div>
      <div class="vault-ask-foot">{change ? `The agent never sees the token. Every change asks you${a.readAllowed ? '; reading this site was allowed earlier' : ''}.` : 'The agent never sees the token. Later reads of this site in this conversation will not ask; every change will.'}</div>
    </div>
  );
}

/** "Updates the page Release notes: +34 lines" with the page name in bold. */
function renderSummary(summary: string) {
  const m = /^(\w+ the page )(.+?)(: .*|\.)$/.exec(summary);
  if (!m) return summary;
  return (
    <>
      {m[1]}
      <b>{m[2]}</b>
      {m[3]}
    </>
  );
}
