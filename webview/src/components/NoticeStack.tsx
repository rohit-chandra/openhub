import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import type { ComponentChildren } from 'preact';
import { mayOffer, offerKey } from '../../../src/shared/noticeRules';
import type { ViewState } from '../../../src/shared/protocol';
import { IconChevron, IconClose } from '../icons';
import { notices, onNotices } from '../notices';
import type { Notice } from '../notices';
import { send } from '../store';
import { CardRest, Link, NoticeSaid, roleOf } from './SmallCard';
import type { SmallCardProps } from './SmallCard';
import '../styles/notices.css';

/**
 * The one line over the message box, beside Agent Smith (rules in docs/ARCHITECTURE.md, *Notices*):
 * the most important notice, the others behind "+3". While an approval, a question or a stopped
 * command waits for the user, only what stops their message shows. Offers come once a day, and never
 * while an agent works.
 */
export function NoticeStack({ s }: { s: ViewState }) {
  const [, again] = useState(0);
  const [all, setAll] = useState(false);
  useLayoutEffect(() => {
    again((n) => n + 1);
    return onNotices(() => again((n) => n + 1));
  }, []);
  const asked = s.permissions.length > 0 || s.questions.length > 0 || !!s.plan || s.secrets.asks.length > 0 || s.guard.stops.some((x) => !x.settled && x.sessionId === s.sessionId && x.engine === s.engine);
  const shown = notices().filter((n) => (n.rank === 'offer' ? !asked && s.activity === 'idle' && mayOffer(s.notices, offerKey(n.card.label)) : !asked || n.rank === 'asks' || n.rank === 'stops'));
  const top = shown[0];
  const others = shown.slice(1);
  // The day's one offer is the first that was really seen.
  const offered = top?.rank === 'offer' ? offerKey(top.card.label) : undefined;
  useEffect(() => {
    if (offered && s.notices.offer?.key !== offered) send({ type: 'offerShown', key: offered });
  }, [offered]);
  useEffect(() => {
    if (!others.length) setAll(false);
  }, [others.length]);
  if (!top) return null;
  const more = others.length > 0 && (
    <button type="button" class="small-link notice-plus" aria-expanded={all} title={all ? 'Hide the others' : `${others.length} more`} onClick={() => setAll(!all)}>
      {all ? 'Less' : `+${others.length}`}
    </button>
  );
  return (
    <>
      {all && (
        <div class="notice-rows" aria-label="More notices" role="region">
          {others.map((n) => (
            <NoticeRow key={n.id} n={n} />
          ))}
        </div>
      )}
      {top.line ? top.line(more) : <NoticeLine key={top.id} card={top.card} more={more} />}
    </>
  );
}

/** An offer on the start screen: at most one offer a day, wherever it is shown. */
export function useOffer(s: ViewState, key: string, wanted: boolean): boolean {
  const show = wanted && mayOffer(s.notices, key);
  useEffect(() => {
    if (show && s.notices.offer?.key !== key) send({ type: 'offerShown', key });
  }, [show]);
  return show;
}

function NoticeRow({ n }: { n: Notice }) {
  const { title, primary, close } = n.card;
  return (
    <div class={`notice-row ${n.card.tone ?? ''}`}>
      <span class="notice-row-text">{title}</span>
      {primary && (
        <button type="button" class="small-link main" title={primary.title} disabled={primary.disabled} onClick={primary.on}>
          {primary.label}
        </button>
      )}
      {close && (
        <button type="button" class="icon-btn small-close" aria-label="Dismiss" title={close.title ?? 'Dismiss'} onClick={close.on}>
          <IconClose size={9} />
        </button>
      )}
    </div>
  );
}

/** Which are opened, by `id`, so they stay so when they are drawn again. */
const opened = new Set<string>();

/** A small card as one line: dot, name, its button, and an arrow that opens the rest over it. */
export function NoticeLine({ card: p, more }: { card: SmallCardProps; more?: ComponentChildren }) {
  const [own, setOwn] = useState(false);
  const open = p.id ? opened.has(p.id) : own;
  const toggle = () => {
    if (p.id && !opened.delete(p.id)) opened.add(p.id);
    setOwn(!own);
  };
  const links = (p.links ?? []).some(Boolean);
  const rest = !!(p.command || p.code || p.note || links);
  const folds = p.detail || (rest && !p.keep);
  return (
    <section class={`small-card notice-line ${p.tone ?? ''} ${p.pending ? 'pending' : ''} ${p.cls ?? ''}`} aria-label={p.label} role={roleOf(p)} {...p.data}>
      <NoticeSaid p={p} />
      <div class="notice-main">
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
        {more}
        {folds && (
          <button type="button" class="small-fold" aria-expanded={open} aria-label={open ? 'Hide details' : 'Show details'} title={open ? 'Hide details' : 'Show details'} onClick={toggle}>
            <IconChevron size={12} class={open ? 'down' : 'up'} />
          </button>
        )}
        {p.close && (
          <button type="button" class="icon-btn small-close" aria-label="Dismiss" title={p.close.title ?? 'Dismiss'} onClick={p.close.on}>
            <IconClose size={10} />
          </button>
        )}
        </span>
      </div>
      {((rest && (p.keep || open)) || (open && p.detail)) && (
        <div class="notice-more">
          {open && p.detail && <div class="small-detail">{p.detail}</div>}
          {rest && (p.keep || open) && <CardRest p={p} />}
        </div>
      )}
    </section>
  );
}
