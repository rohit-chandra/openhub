import { useEffect, useState } from 'preact/hooks';
import type { ReplyToolsAction } from '../../../src/shared/replyTools';
import { shortTokens } from '../../../src/shared/promptSize';
import { findingPlace } from '../../../src/shared/secondOpinion';
import type { Opinion } from '../../../src/shared/secondOpinion';
import { compact, money } from '../format';
import { IconClose } from '../icons';
import { send, store } from '../store';
import '../styles/replyTools.css';

const act = (action: ReplyToolsAction) => send({ type: 'replyTools', action });

/** The review of one turn, and whether the turn changed files; re-renders only when one of them changes. */
function useTurn(turnId: string): { opinion: Opinion | undefined; changed: boolean; newest: boolean } {
  const pick = () => {
    const s = store.state;
    const turns = s.changes.turns;
    return { opinion: s.replyTools.opinions.find((o) => o.turnId === turnId && o.engine === s.engine && o.sessionId === s.sessionId), changed: turns.some((t) => t.turnId === turnId && t.files.length > 0), newest: turns[turns.length - 1]?.turnId === turnId };
  };
  const [v, setV] = useState(pick);
  useEffect(() => {
    const check = () =>
      setV((was) => {
        const next = pick();
        return next.opinion === was.opinion && next.changed === was.changed && next.newest === was.newest ? was : next;
      });
    check();
    return store.subscribe(check);
  }, [turnId]);
  return v;
}

/** Under a finished turn that changed files: ask a fresh agent to check it, then pick what to fix. */
export function SecondOpinionCard({ turnId }: { turnId: string }) {
  const { opinion: o, changed, newest } = useTurn(turnId);
  // Offered under the newest changes; a review that was made stays under its turn.
  const offer = changed && newest && !o;
  useEffect(() => {
    if (offer) act({ kind: 'opinionEstimate', turnId });
  }, [offer, turnId]);
  if (!o || !changed || (o.status === 'ready' && !newest)) return null;
  const cost = `about ${shortTokens(o.tokens)} tokens`;
  const start = () => act({ kind: 'opinionStart', turnId });
  if (o.status === 'ready' || o.status === 'closed' || o.status === 'stopped')
    return newest ? (
      <div class="opinion-row" data-opinion={o.status}>
        <button type="button" class="btn small" title="A fresh agent reads your request and this diff, and says what it would fix. It changes nothing." onClick={start}>
          Second opinion
        </button>
        <span class="tool-sub" title={`An estimate of what is sent, the engine's own instructions not counted.${o.cut ? ' Only the first part of this large change is sent.' : ''}`}>
          {cost}
          {o.cut ? ', first part only' : ''}
        </span>
      </div>
    ) : null;
  return (
    <section class="tool-card opinion" aria-label="Second opinion" data-opinion={o.status}>
      {o.status === 'running' ? (
        <div class="tool-head">
          <span class="spinner" />
          <span>{o.auto ? 'Reviewing this larger change' : 'A fresh agent is checking the changes'}</span>
          <span class="spacer" />
          <button type="button" class="btn small quiet" onClick={() => act({ kind: 'opinionStop', id: o.id })}>
            Stop
          </button>
        </div>
      ) : o.status === 'failed' ? (
        <>
          <Head title="The second opinion did not come" id={o.id} />
          <div class="tool-sub">{o.error}</div>
          <div class="tool-actions">
            <button type="button" class="btn small" onClick={start}>
              Try again
            </button>
            <span class="tool-sub">{cost}</span>
          </div>
        </>
      ) : (
        <Findings key={o.id + (o.sent ?? '')} o={o} />
      )}
    </section>
  );
}

function Head({ title, id }: { title: string; id: string }) {
  return (
    <div class="tool-head">
      <strong>{title}</strong>
      <button type="button" class="icon-btn" aria-label="Close" title="Close" onClick={() => act({ kind: 'opinionClose', id })}>
        <IconClose size={12} />
      </button>
    </div>
  );
}

function Findings({ o }: { o: Opinion }) {
  const list = o.findings ?? [];
  const [picked, setPicked] = useState(() => list.map(() => true));
  const chosen = picked.map((on, i) => (on ? i : -1)).filter((i) => i >= 0);
  const foot = [o.model, o.used ? `${compact(o.used)} tokens` : undefined, o.cost ? money(o.cost) : undefined, o.cut ? 'only the first part of the change was checked' : undefined, o.leftOut ? `${o.leftOut} protected ${o.leftOut === 1 ? 'file' : 'files'} left out` : undefined].filter(Boolean).join(' · ');
  return (
    <>
      <Head title={o.text !== undefined ? 'What the second agent said' : o.auto ? (list.length === 0 ? 'Reviewed: nothing to fix found' : `Reviewed: ${list.length} ${list.length === 1 ? 'thing' : 'things'} to look at`) : list.length === 0 ? 'Nothing to fix found' : `${list.length} ${list.length === 1 ? 'thing' : 'things'} to look at`} id={o.id} />
      {o.text !== undefined && <div class="opinion-text">{o.text}</div>}
      {list.length > 0 && (
        <ul class="opinion-list">
          {list.map((f, i) => (
            <li key={i}>
              <label>
                <span>
                  {f.title}
                  {f.why && <span class="tool-sub">{f.why}</span>}
                  {f.file && (
                    <span class="tool-sub opinion-place" title={f.file}>
                      {findingPlace(f)}
                    </span>
                  )}
                </span>
                <input type="checkbox" checked={picked[i]} disabled={!!o.sent} onChange={(e) => setPicked(picked.map((v, j) => (j === i ? e.currentTarget.checked : v)))} />
              </label>
            </li>
          ))}
        </ul>
      )}
      {list.length > 0 && (
        <div class="tool-actions">
          {o.sent ? (
            <span class="tool-sub">Sent {o.sent === list.length ? 'all of them' : `${o.sent} of them`} to be fixed</span>
          ) : (
            <>
            <button type="button" class="btn small primary" disabled={!chosen.length} onClick={() => act({ kind: 'opinionFix', id: o.id, picked: chosen })}>
              {list.length === 1 ? 'Fix it' : 'Fix the ticked ones'}
            </button>
              {o.auto && (
                <button type="button" class="btn small quiet" onClick={() => act({ kind: 'opinionClose', id: o.id })}>
                  Ignore
                </button>
              )}
            </>
          )}
        </div>
      )}
      {foot && <div class="tool-sub opinion-foot">{foot}</div>}
    </>
  );
}
