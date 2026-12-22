import type { ViewState } from '../../../src/shared/protocol';
import { addUsage, emptyUsage } from '../../../src/shared/types';
import type { OwnRequests, SessionUsage, TokenUsage } from '../../../src/shared/types';
import { compact, contextAfter, money, tokensAll, tokensCached, tokensIn, tokensOut, usageDetail } from '../format';

export interface Headline {
  what: string;
  figure: string;
  how: string;
}

/**
 * The one figure to compare with the engine's own app. Each of them counts something else, so
 * the same session shows 34k in one and $0.84 in another; this says which one it is.
 * `replies`: the session's usage without OpenHub's own requests, which those apps know nothing of.
 */
export function headline(s: Pick<ViewState, 'messages' | 'auth'>, session: SessionUsage, replies: TokenUsage): Headline {
  if (session.engine === 'opencode') {
    const last = [...s.messages].reverse().find((m) => m.role === 'assistant' && m.usage && !m.id.startsWith('local_'));
    const context = last && contextAfter(last, 'opencode');
    if (context) return { what: 'Context now', figure: compact(context), how: 'What the last model call read and wrote, counted like the side bar of opencode.' };
  }
  if (session.engine === 'claude-code' && replies.cost > 0) {
    const plan = s.auth?.billing === 'subscription' ? ' At list prices: your subscription covers it.' : '';
    return { what: 'Session cost', figure: money(replies.cost), how: `What the replies cost, sub-agents included, counted like /cost in Claude Code.${plan}` };
  }
  const codex = session.engine === 'codex';
  return { what: codex ? 'Token usage' : 'Tokens used', figure: `${replies.estimated ? '≈ ' : ''}${compact(tokensAll(replies))}`, how: `New input plus output, without what was read back from the cache${codex ? ', counted like /status in Codex' : ''}.` };
}

const KINDS: [keyof Omit<OwnRequests, 'usage'>, string, string][] = [
  ['names', 'name', 'names'],
  ['suggestions', 'suggestion', 'suggestions'],
  ['asides', 'side question', 'side questions'],
  ['comparisons', 'comparison', 'comparisons'],
  ['opinions', 'second opinion', 'second opinions'],
];

/** "1 name, 2 side questions, 1.8k tokens", or "none". */
export function ownText(own: OwnRequests | undefined): string {
  if (!own) return 'none';
  const parts = KINDS.filter(([k]) => own[k] > 0).map(([k, one, many]) => `${own[k]} ${own[k] === 1 ? one : many}`);
  return [...parts, `${compact(tokensAll(own.usage))} tokens`].join(', ');
}

/** The top of Usage > Session. */
export function TokenBoard({ s, session }: { s: ViewState; session: SessionUsage }) {
  const own = session.own;
  const replies = addUsage(session.usage, own?.usage ?? emptyUsage(), -1);
  const count = session.messages - KINDS.reduce((n, [k]) => n + (own?.[k] ?? 0), 0);
  const h = headline(s, session, replies);
  return (
    <div class="token-board">
      <div class="token-what">{h.what}</div>
      <div class="token-figure">{h.figure}</div>
      <p>{h.how}</p>
      <div class="token-row" title={usageDetail(replies)}>
        <span>
          All replies in this session ({count})
        </span>
        <b>
          new {compact(tokensIn(replies))}, cached {compact(tokensCached(replies))}, out {compact(tokensOut(replies))}
          {replies.cost > 0 ? `, ${money(replies.cost)}` : ''}
        </b>
      </div>
      <div class="token-row own" title={own ? usageDetail(own.usage) : 'OpenHub made no request of its own in this session'}>
        <span>OpenHub's own requests</span>
        <b>
          {ownText(own)}
          {own && own.usage.cost > 0 ? `, ${money(own.usage.cost)}` : ''}
        </b>
      </div>
    </div>
  );
}
