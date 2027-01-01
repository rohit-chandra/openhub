import type { AriaRole, ComponentChildren } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { announce } from '../announcer';
import { IconCheck, IconChevron, IconClose, IconCopy } from '../icons';
import { useNotice } from '../notices';
import type { NoticeRank } from '../notices';
import { send } from '../store';
import '../styles/smallCard.css';

/**
 * Every notice in the chat is one of these, so they look and work alike:
 *  - the first line says what happened, in a few words, with the one thing to do about it;
 *  - the second has one short fact and the other choices as small links;
 *  - a longer explanation is folded behind the arrow (`detail`). What the user has to know before
 *    choosing (a command may already have run, the agent can then read a token) is never folded;
 *  - the border says what kind it is: the engine's colour for something to do, `warn`, `bad`, or
 *    `quiet` for plain information.
 * With `notice` it is one line over the message box, one at a time (`NoticeStack.tsx`).
 * What only informs is a `SmallLine`, without a box. What the user has to decide from its full
 * text is not a notice: an approval is two lines of its own (`Ask.tsx`), questions and plans have cards.
 */
export interface CardAction {
  label: string;
  on(): void;
  title?: string;
  disabled?: boolean;
  /** Outlined: it stops, allows or leaves something, or only opens another place. */
  soft?: boolean;
}

export interface SmallCardProps {
  title: ComponentChildren;
  /** Beside the title, quiet: a time, a size, a cost. */
  meta?: string;
  tone?: 'warn' | 'bad' | 'quiet';
  pending?: boolean;
  primary?: CardAction;
  /** A second thing to do, as a link beside the button. */
  also?: CardAction;
  links?: (CardAction | false | undefined)[];
  close?: { on(): void; title?: string };
  note?: ComponentChildren;
  /** A command to run, with Copy. */
  command?: string;
  /** Code that is only shown; `strike` for a line that would be removed. */
  code?: string;
  strike?: boolean;
  detail?: ComponentChildren;
  /** Keeps an opened card open when it is drawn again. */
  id?: string;
  label: string;
  cls?: string;
  role?: AriaRole;
  data?: Record<string, string | undefined>;
  /** A notice: shown as one line over the message box when its turn comes (`NoticeStack.tsx`), not where it stands. */
  notice?: NoticeRank;
  /** As a line, `note`, `links` and `command` are always in view: the user has to know them before choosing. */
  keep?: boolean;
}

const opened = new Set<string>();

function CopyButton({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  const copy = () => {
    send({ type: 'copy', text });
    setDone(true);
    setTimeout(() => setDone(false), 2000);
  };
  return (
    <button type="button" class="small-copy" aria-label={done ? 'Copied' : 'Copy the command'} title="Copy the command" onClick={copy}>
      {done ? <IconCheck size={12} /> : <IconCopy size={12} />}
      <span>{done ? 'Copied' : 'Copy'}</span>
    </button>
  );
}

export const Link = ({ a, main }: { a: CardAction; main?: boolean }) => (
  <button type="button" class={`small-link ${main ? 'main' : ''}`} title={a.title} disabled={a.disabled} onClick={a.on}>
    {a.label}
  </button>
);

/** The second row: a command or code, one fact, and the other choices. */
export function CardRest({ p }: { p: SmallCardProps }) {
  const links = (p.links ?? []).filter((l): l is CardAction => !!l);
  return (
    <div class="small-row">
      {(p.command || p.code) && (
        <span class={`small-code ${p.strike ? 'strike' : ''}`}>
          <code>{p.command ?? p.code}</code>
          {p.command && <CopyButton text={p.command} />}
        </span>
      )}
      {p.note && <span class="small-note">{p.note}</span>}
      {links.length > 0 && (
        <span class="small-links">
          {links.map((l) => (
            <Link key={l.label} a={l} />
          ))}
        </span>
      )}
    </div>
  );
}

/** `status` and `alert` say that a card is told to a screen reader; the announcer does that, so the element itself is no live region. */
export const roleOf = (p: { role?: AriaRole }): AriaRole | undefined => (p.role === 'status' || p.role === 'alert' ? undefined : p.role);

/** The same card comes back when another one over it goes, or the start screen is shown again: that is not news. */
const TOLD_FOR_MS = 10 * 60_000;

/** Tells a card once, when it appears: its first line and its fact. Not again when a number in it changes. Offers and plain information are there to be found, and are not told. */
export function NoticeSaid({ p }: { p: SmallCardProps }) {
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (p.notice === 'offer' && !p.role) return;
    const card = mark.current?.parentElement;
    const words = ['.small-title', '.small-note'].map((c) => card?.querySelector(c)?.textContent?.trim()).filter(Boolean);
    const text = words.join('. ').replace(/([.!?…])\./g, '$1');
    const now = p.role === 'alert' || p.notice === 'stops';
    announce(text, now ? { now } : { again: TOLD_FOR_MS, key: `${p.label} ${text.replace(/[\d.,]+/g, '#')}` });
  }, [p.label]);
  return <span ref={mark} hidden />;
}

export function SmallCard(p: SmallCardProps) {
  return p.notice ? <InLine {...p} /> : <Card {...p} />;
}

function InLine(p: SmallCardProps) {
  useNotice({ rank: p.notice!, card: p });
  return null;
}

function Card(p: SmallCardProps) {
  const [, again] = useState(0);
  const [own, setOwn] = useState(false);
  const open = p.id ? opened.has(p.id) : own;
  const toggle = () => {
    if (!p.id) return setOwn(!own);
    if (!opened.delete(p.id)) opened.add(p.id);
    again((n) => n + 1);
  };
  const links = (p.links ?? []).filter((l): l is CardAction => !!l);
  const second = p.command || p.code || p.note || links.length > 0;
  return (
    <section class={`small-card ${p.tone ?? ''} ${p.pending ? 'pending' : ''} ${p.cls ?? ''}`} aria-label={p.label} role={roleOf(p)} {...p.data}>
      {roleOf(p) !== p.role && <NoticeSaid p={p} />}
      <div class="small-head">
        {p.detail && (
          <button type="button" class="small-fold" aria-expanded={open} aria-label={open ? 'Hide details' : 'Show details'} title={open ? 'Hide details' : 'Show details'} onClick={toggle}>
            <IconChevron size={12} class={open ? 'down' : ''} />
          </button>
        )}
        {p.pending ? <span class="spinner" /> : <span class="small-dot" aria-hidden="true" />}
        <span class="small-title">{p.title}</span>
        {p.meta && <span class="small-meta">{p.meta}</span>}
        <span class="small-acts">
          {p.primary && (
            <button type="button" class={`btn small ${p.primary.soft ? 'soft' : 'primary'}`} title={p.primary.title} disabled={p.primary.disabled} onClick={p.primary.on}>
              {p.primary.label}
            </button>
          )}
          {p.also && <Link a={p.also} />}
          {p.close && (
            <button type="button" class="icon-btn small-close" aria-label="Dismiss" title={p.close.title ?? 'Dismiss'} onClick={p.close.on}>
              <IconClose size={12} />
            </button>
          )}
        </span>
      </div>
      {second && <CardRest p={p} />}
      {p.detail && open && <div class="small-detail">{p.detail}</div>}
    </section>
  );
}

export interface SmallLineProps {
  icon?: ComponentChildren;
  text: ComponentChildren;
  main?: CardAction;
  links?: (CardAction | false | undefined)[];
  close?: { on(): void; title?: string };
  /** A longer explanation that `more` ("Why") opens under the line. */
  more?: string;
  detail?: ComponentChildren;
  label: string;
  cls?: string;
  role?: AriaRole;
  data?: Record<string, string | undefined>;
}

/** An offer or plain information: one quiet line, no box. */
export function SmallLine(p: SmallLineProps) {
  const [open, setOpen] = useState(false);
  return (
    <div class={`small-line ${p.cls ?? ''}`} aria-label={p.label} role={roleOf(p) ?? 'region'} {...p.data}>
      {(p.icon || p.text) && (
        <span class="small-line-text">
          {p.icon}
          {p.text}
        </span>
      )}
      {p.main && <Link a={p.main} main />}
      {(p.links ?? []).map((l) => l && <Link key={l.label} a={l} />)}
      {p.more && (
        <button type="button" class="small-link main" aria-expanded={open} onClick={() => setOpen(!open)}>
          {p.more}
        </button>
      )}
      {p.close && (
        <button type="button" class="icon-btn small-close" aria-label="Dismiss" title={p.close.title ?? 'Dismiss'} onClick={p.close.on}>
          <IconClose size={11} />
        </button>
      )}
      {open && p.detail && <div class="small-line-detail">{p.detail}</div>}
    </div>
  );
}
