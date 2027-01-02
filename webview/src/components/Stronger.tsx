import { useEffect, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import type { StrongerOffer } from '../../../src/shared/stronger';
import type { ModelRef } from '../../../src/shared/types';
import { IconCheck } from '../icons';
import { send, store } from '../store';
import { SmallLine } from './SmallCard';
import type { SmallCardProps } from './SmallCard';

const act = (action: AidsAction) => send({ type: 'aids', action });
const chosen = (m: ModelRef) => store.state.model?.providerId === m.providerId && store.state.model.modelId === m.modelId;

/** The card of a trouble, with a stronger model as its main button while the model it was offered for is chosen. */
export function withOffer(card: SmallCardProps, offer: StrongerOffer | undefined, links: SmallCardProps['links'], detail: SmallCardProps['detail']): SmallCardProps {
  if (!offer || !chosen(offer.from)) return card;
  return {
    ...card,
    keep: true,
    code: undefined,
    note: offer.note,
    primary: { label: offer.label, title: 'Stops the reply if one runs, and hands over what failed. You can go back after it.', on: () => act({ kind: 'strongerTry' }) },
    links,
    detail,
    close: { title: 'Close, and do not offer this again in this chat', on: () => act({ kind: 'strongerNo' }) },
  };
}

/** What a stronger model did, once its reply is over; nothing when the user chose another one since. */
export function strongerHere() {
  const s = store.state;
  const v = s.aids.stronger;
  return v && v.engine === s.engine && v.sessionId === s.sessionId && s.activity === 'idle' && chosen(v.on) && (v.on.effort === undefined || v.on.effort === s.effort) && s.aids.work.view?.status !== 'running' ? v : undefined;
}

/** Under the reply: whether the stronger model solved it, and the way back. */
export function StrongerLine() {
  const [v, setV] = useState(strongerHere);
  useEffect(() => store.subscribe(() => setV(strongerHere())), []);
  if (!v) return null;
  return <SmallLine label="Stronger model" cls="done-line" data={{ 'data-stronger': v.solved ? 'solved' : 'open' }} icon={v.solved && <IconCheck size={12} />} text={v.solved} main={{ label: v.back, title: 'For the next messages of this chat', on: () => act({ kind: 'strongerBack' }) }} />;
}
