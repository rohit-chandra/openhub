import { Say } from './Say';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import type { ViewState } from '../../../src/shared/protocol';
import type { OutboundMatch } from '../../../src/shared/secretCheck';
import { siteOf } from '../../../src/shared/secretScan';
import type { Attachment } from '../../../src/shared/types';
import { VAULT_NAME, countSecrets, secretWord } from '../../../src/shared/vault';
import type { SecretDecision } from '../../../src/shared/vault';
import { IconChevron, IconClose } from '../icons';
import { useNotice } from '../notices';
import { send } from '../store';
import '../styles/notices.css';
import '../styles/secrets.css';

/** What Send found: in the texts, in files attached by their path, and in pictures. */
export interface Found {
  matches: OutboundMatch[];
  files: Attachment[];
  pictures: Attachment[];
  /** Pictures with text that could not be made out. */
  unread: Attachment[];
}

const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** "Password in message", "3 secrets in picture", "4 secrets found". */
export function foundTitle(f: Found): string {
  const kinds = [...f.matches.map((m) => m.kind), ...f.files.flatMap((a) => spread(a)), ...f.pictures.flatMap((a) => spread(a))];
  if (!kinds.length) return f.unread.length > 1 ? `${f.unread.length} pictures not readable` : 'Picture not readable';
  const places = new Set([...f.matches.map((m) => (m.where === 'text' ? 'message' : 'file')), ...f.files.map(() => 'file'), ...f.pictures.map(() => 'picture')]);
  const what = kinds.length === 1 ? cap(secretWord(kinds[0])) : countSecrets(kinds);
  return places.size === 1 ? `${what} in ${[...places][0]}` : `${what} found`;
}
/** One kind for each secret of an attachment (it says how many, and which kinds). */
const spread = (a: Attachment) => Array.from({ length: a.check?.count ?? 1 }, (_, i) => a.check?.kinds?.[Math.min(i, (a.check.kinds.length || 1) - 1)] ?? 'secret');

/**
 * Send found a secret: one line over the message box. One button does the safe thing; the arrow opens
 * the other choices. "Send anyway" asks once more, in red. Nothing leaves before one is chosen.
 */
export function SecretLine({ s, found, nonce, left, onSend, onEdit }: { s: ViewState; found: Found; /** Another one for every Send: what was opened for the message before does not carry over. */ nonce: number; /** Values the user clicked in the box: they stay as they are. */ left: ReadonlySet<string>; onSend: (d: SecretDecision[]) => void; onEdit: () => void }) {
  // The notice is drawn by the stack; what is chosen in it lives there.
  const title = foundTitle(found);
  useNotice({
    rank: 'asks',
    card: { label: title, title },
    line: (more) => <Line key={`${nonce} ${title}`} s={s} found={found} left={left} onSend={onSend} onEdit={onEdit} title={title} more={more} />,
  });
  // Esc is Edit message, wherever the focus is: before the message box sees it, where Esc would stop a reply.
  useLayoutEffect(() => {
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      onEdit();
    };
    window.addEventListener('keydown', esc, true);
    return () => window.removeEventListener('keydown', esc, true);
  }, [onEdit]);
  return null;
}

/** Why "Save" cannot be chosen for this secret, or undefined. */
function saveBlocked(s: ViewState, m: OutboundMatch): string | undefined {
  if (!s.secrets.save.ok) return s.secrets.save.why ?? 'This engine cannot use saved secrets.';
  return m.saveable ? undefined : (m.why ?? 'This kind of secret cannot be added to a web request.');
}

function uniqueName(name: string, s: ViewState): string {
  const taken = (n: string) => s.secrets.saved.some((e) => e.name === n);
  if (!taken(name)) return name;
  for (let n = 2; n < 100; n++) if (!taken(`${name}-${n}`)) return `${name}-${n}`;
  return name;
}

function Line({ s, found, left, onSend, onEdit, title, more }: { s: ViewState; found: Found; left: ReadonlySet<string>; onSend: (d: SecretDecision[]) => void; onEdit: () => void; title: string; more: ComponentChildren }) {
  const { matches, files, pictures, unread } = found;
  const one = matches.length === 1 && !files.length && !pictures.length && !unread.length ? matches[0] : undefined;
  const blocked = one ? saveBlocked(s, one) : 'one at a time';
  const word = one ? secretWord(one.kind) : 'secret';
  // A token with its site is worth more to the agent saved than masked: it can use it without seeing it.
  const offerSave = !!one && !blocked && word !== 'password' && !!one.site;
  const [row, setRow] = useState(() => ({ name: one ? uniqueName(one.name, s) : '', site: one?.site ?? '', keep: 'session' as 'session' | 'forever' }));
  const [form, setForm] = useState(false);
  const [open, setOpen] = useState(offerSave);
  const [sure, setSure] = useState(false);
  const any = matches.length + files.length + pictures.length > 0;
  const saving = !!one && (form || offerSave);
  const problem = !saving
    ? undefined
    : !VAULT_NAME.test(row.name)
      ? 'Name: lowercase letters, digits and dashes.'
      : s.secrets.saved.some((e) => e.name === row.name)
        ? `${row.name} is taken. Pick another name.`
        : /^http:\/\//i.test(row.site.trim())
          ? 'Only https sites can be used.'
          : !siteOf(row.site)
            ? 'Only for: a site like wiki.example.com.'
            : undefined;

  const decide = (action: SecretDecision['action']) => {
    const attached = [...files, ...pictures, ...unread].map((a) => ({ value: '', attachment: a.id, action: action === 'save' ? ('mask' as const) : action }));
    onSend([...matches.map((m): SecretDecision => (left.has(m.value) ? { value: m.value, action: m.uncertain ? 'allow' : 'send' } : { value: m.value, action, ...(action === 'save' ? { name: row.name, site: siteOf(row.site) ?? row.site, keep: row.keep } : {}) })), ...attached]);
  };
  // A sure find that stays in the message is sent as it is: asked once more, like Send anyway.
  const leaves = matches.some((m) => left.has(m.value) && !m.uncertain);
  const allLeft = matches.length > 0 && !files.length && !pictures.length && matches.every((m) => left.has(m.value));

  if (sure)
    return (
      <Shell title="Send it as it is?" tone="bad" label="Send it as it is?" rest={<span>The model sees {matches.length + files.length + pictures.length + unread.length > 1 ? 'them, and they stay' : 'it, and it stays'} in the chat history.</span>} open more={undefined} onClose={() => setSure(false)} closeTitle="Back">
        <button type="button" class="btn small soft" onClick={() => decide(leaves ? 'mask' : 'send')}>
          Send anyway
        </button>
      </Shell>
    );
  if (!any)
    return (
      <Shell title={title} tone="warn" label={title} open={open} onToggle={() => setOpen(!open)} more={more} onClose={onEdit} closeTitle="Edit message (Esc)" rest={<><span>Its text is too blurred to check for secrets.</span><LinkTo onClick={() => { unread.forEach((a) => send({ type: 'removeAttachment', id: a.id })); onEdit(); }}>Remove it</LinkTo></>}>
        <button type="button" class="btn small soft" onClick={() => decide('send')}>
          Send anyway
        </button>
      </Shell>
    );
  const main = saving ? { label: 'Save and send', on: () => decide('save') } : allLeft ? { label: 'Send', on: () => (leaves ? setSure(true) : decide('mask')) } : { label: pictures.length && !matches.length && !files.length ? 'Cover and send' : 'Mask and send', on: () => (leaves ? setSure(true) : decide('mask')) };
  const several = matches.length + files.length + pictures.length > 1 || (pictures[0]?.check?.count ?? files[0]?.check?.count ?? 1) > 1;
  const rest = (
    <>
      {pictures.map((a) => open && <CoveredPicture key={a.id} a={a} />)}
      {form && one && (
        <div class="secret-form">
          <label for="secret-name">Name</label>
          <input id="secret-name" type="text" aria-label="Name" value={row.name} spellcheck={false} onInput={(e) => setRow({ ...row, name: e.currentTarget.value.toLowerCase() })} />
          <label for="secret-site">Only for</label>
          <input id="secret-site" type="text" aria-label="Only for" value={row.site} placeholder="wiki.example.com" spellcheck={false} onInput={(e) => setRow({ ...row, site: e.currentTarget.value })} />
          <span>Keep</span>
          <span class="secret-seg" role="radiogroup" aria-label="Keep">
            {(['session', 'forever'] as const).map((k) => (
              <button key={k} type="button" role="radio" aria-checked={row.keep === k} class={row.keep === k ? 'on' : ''} onClick={() => setRow({ ...row, keep: k })}>
                {k === 'session' ? 'This session' : 'Until I remove it'}
              </button>
            ))}
          </span>
          {problem && <span class="secret-problem">{problem}</span>}
        </div>
      )}
      <span class="secret-links">
        {saving && !form && <LinkTo onClick={() => setForm(true)} title={`The agent uses it on this site and never sees it. Click to change the name, the site or how long it is kept`}>{siteOf(row.site) ?? row.site} only</LinkTo>}
        {saving && <LinkTo onClick={() => decide('mask')} title="The agent cannot use it">Mask it</LinkTo>}
        {!saving && one && !blocked && <LinkTo onClick={() => setForm(true)} title="The agent can use it on one site and never sees it">Save it for the agent</LinkTo>}
        {matches.length > 1 && <span>Click a marked value to leave it as it is</span>}
        {!(saving && !one!.uncertain) && <LinkTo onClick={() => decide('allow')} title="Send it as it is, and do not ask about it again">{several ? 'Not secrets' : 'Not a secret'}</LinkTo>}
        <LinkTo onClick={() => setSure(true)}>Send anyway</LinkTo>
      </span>
    </>
  );
  return (
    <Shell title={title} label={title} open={open} onToggle={() => setOpen(!open)} rest={rest} more={more} onClose={onEdit} closeTitle="Edit message (Esc): nothing is sent or saved">
      <button type="button" class="btn small primary" disabled={!!problem} title={problem} onClick={main.on}>
        {main.label}
      </button>
    </Shell>
  );
}

const LinkTo = ({ onClick, title, children }: { onClick: () => void; title?: string; children: ComponentChildren }) => (
  <button type="button" class="small-link" title={title} onClick={onClick}>
    {children}
  </button>
);

/** The line itself, in the look of every notice (`NoticeStack.tsx`). */
export function Shell({ title, label, tone = '', open, onToggle, rest, more, onClose, closeTitle, children }: { title: string; label: string; tone?: string; open: boolean; onToggle?: () => void; rest: ComponentChildren; more: ComponentChildren; onClose?: () => void; closeTitle?: string; children: ComponentChildren }) {
  return (
    <section class={`small-card notice-line secret-line ${tone}`} role="group" aria-label={label}>
      <Say text={`${label}. ${title}`} now />
      <div class="notice-main">
        <span class="small-dot" aria-hidden="true" />
        <span class="small-title">{title}</span>
        <span class="small-acts">
        {children}
        {more}
        {onToggle && (
          <button type="button" class="small-fold" aria-expanded={open} aria-label={open ? 'Hide other choices' : 'Other choices'} title={open ? 'Hide other choices' : 'Other choices'} onClick={onToggle}>
            <IconChevron size={12} class={open ? 'down' : 'up'} />
          </button>
        )}
        {onClose && (
          <button type="button" class="icon-btn small-close" aria-label={closeTitle ?? 'Close'} title={closeTitle ?? 'Close'} onClick={onClose}>
            <IconClose size={10} />
          </button>
        )}
        </span>
      </div>
      {open && <div class="notice-more">{rest}</div>}
    </section>
  );
}

/** The covered copy as it goes out; a click on a black box uncovers what is under it. */
function CoveredPicture({ a }: { a: Attachment }) {
  const c = a.check;
  const pct = (n: number, of: number) => `${(100 * n) / of}%`;
  if (!c?.width || !c.height || !a.dataUrl) return null;
  return (
    <div class="secret-picture">
      <div>
        <img src={a.dataUrl} alt={`${a.name}, as it is sent`} />
        {c.boxes?.map((b, i) => (
          <button key={i} type="button" class={`secret-box ${b.open ? 'open' : ''}`} aria-pressed={b.open === true} title={b.open ? 'Cover it again' : 'Not a secret: uncover it'} aria-label={b.open ? `Cover part ${i + 1} again` : `Uncover part ${i + 1}`} style={{ left: pct(b.x, c.width!), top: pct(b.y, c.height!), width: pct(b.w, c.width!), height: pct(b.h, c.height!) }} onClick={() => send({ type: 'pictureBox', id: a.id, index: i })} />
        ))}
      </div>
    </div>
  );
}

/** Pictures of a kind the reader does not know (WebP, GIF, BMP…) are drawn as PNG here and handed back. */
export function useConvertedPictures(attachments: readonly Attachment[]): void {
  const waiting = attachments.filter((a) => a.check?.state === 'convert');
  useEffect(() => {
    for (const a of waiting) {
      const img = new Image();
      const done = (dataUrl: string) => send({ type: 'picturePng', id: a.id, dataUrl });
      img.onload = () => {
        try {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth;
          c.height = img.naturalHeight;
          c.getContext('2d')!.drawImage(img, 0, 0);
          done(c.toDataURL('image/png'));
        } catch {
          done('');
        }
      };
      img.onerror = () => done('');
      img.src = a.dataUrl ?? '';
    }
  }, [waiting.map((a) => a.id).join()]);
}
