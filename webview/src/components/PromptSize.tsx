import { useEffect, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { engineTokens, partName, shortTokens, sumParts } from '../../../src/shared/promptSize';
import type { PromptPart } from '../../../src/shared/promptSize';
import type { ReplyToolsAction } from '../../../src/shared/replyTools';
import { ENGINE_LABELS } from '../../../src/shared/types';
import { IconClose } from '../icons';
import { send, store } from '../store';
import { Sheet } from './Panels';
import '../styles/replyTools.css';

const act = (action: ReplyToolsAction) => send({ type: 'replyTools', action });

/** "What is slowing my replies": what goes out before the first message, with switches for this project. */
export function PromptSizeSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const view = s.replyTools.prompt?.engine === s.engine ? s.replyTools.prompt : undefined;
  // What the user switched here and has not applied yet, by part.
  const [changed, setChanged] = useState<Record<string, boolean>>({});
  const saved = view?.parts.map((p) => `${p.id}:${!!p.off}`).join('|');
  useEffect(() => setChanged({}), [saved, s.engine]);
  const isOff = (p: PromptPart) => changed[p.id] ?? !!p.off;
  const parts = (view?.parts ?? []).map((p) => ({ ...p, off: isOff(p) }));
  const { tokens, unknown } = sumParts(parts);
  const max = Math.max(1, ...parts.map((p) => p.tokens ?? 0));
  const dirty = (view?.parts ?? []).some((p) => isOff(p) !== !!p.off);
  const switches = parts.some((p) => p.timing);
  const later = parts.some((p) => p.timing === 'new');
  // Nothing in it is unknown but the total was counted by the provider: say that number.
  const measured = view?.first && engineTokens(view.parts, view.first) === undefined ? view.first.tokens : undefined;
  const label = ENGINE_LABELS[s.engine];
  return (
    <Sheet title="What is slowing my replies" onClose={onClose}>
      <p class="sheet-lede">Everything here is sent before your first word, in every new chat with {label}.{switches ? ' Turn off what this project does not need.' : ''}</p>
      {!view || (view.busy === 'files' && !view.parts.length) ? (
        <p class="empty-note">
          <span class="spinner" /> Reading sizes…
        </p>
      ) : (
        <div class="prompt-size">
          <div class="ps-total" aria-live="polite">
            <span class="ps-number">{tokens || !unknown ? `about ${shortTokens(tokens)}` : 'not known'}</span>
            <span class="ps-sub">tokens before your first message{unknown > 0 && tokens > 0 ? `, plus ${unknown === 1 ? 'one part' : `${unknown} parts`} whose size is not known` : ''}</span>
            {measured !== undefined && <span class="ps-sub">Your last new chat started with about {shortTokens(measured)}, counted by the provider.</span>}
          </div>
          <ul class="list ps-list">
            {parts.map((p) => (
              <Line key={p.id} p={p} max={max} onSwitch={() => setChanged({ ...changed, [p.id]: !p.off })} />
            ))}
          </ul>
          {view.measurable.length > 0 && (
            <div class="ps-measure">
              <button type="button" class="btn small" disabled={!!view.busy} onClick={() => act({ kind: 'promptMeasure' })}>
                {view.busy === 'servers' ? 'Asking the servers…' : `Measure ${view.measurable.length} ${view.measurable.length === 1 ? 'server' : 'servers'}`}
              </button>
              <span class="ps-sub">Starts {view.measurable.length === 1 ? 'it' : 'each one'} for a moment and asks for the list of tools. No tool is run.</span>
            </div>
          )}
          {switches && (
            <button type="button" class="btn primary ps-apply" disabled={!dirty} onClick={() => act({ kind: 'promptApply', mcpOff: parts.filter((p) => p.kind === 'mcp' && p.off).map((p) => partName(p.id)), skillsOff: parts.some((p) => p.kind === 'skills' && p.off) })}>
              Use for this project
            </button>
          )}
          <p class="sheet-foot">
            Sizes are estimates, about four characters a token.
            {switches ? ` Servers change with your next message${later ? ', skills in your next new chat' : ''}. Only OpenHub's own chats change: your config files are not edited.` : ''}
            {view.why ? ` ${view.why}` : ''}
          </p>
        </div>
      )}
    </Sheet>
  );
}

function Line({ p, max, onSwitch }: { p: PromptPart; max: number; onSwitch: () => void }) {
  return (
    <li class={`ps-line ${p.off ? 'off' : ''}`} data-part={p.id}>
      <div class="ps-text">
        {p.path ? (
          <button type="button" class="link-btn ps-name" title={`Open ${p.path}`} onClick={() => send({ type: 'openFile', path: p.path! })}>
            {p.name}
          </button>
        ) : (
          <span class="ps-name">{p.id === 'openhub' ? "OpenHub's own tools" : p.kind === 'mcp' ? `${p.name} MCP server` : p.name}</span>
        )}
        <span class="ps-sub" title={p.note}>
          {[p.tokens === undefined ? undefined : `about ${shortTokens(p.tokens)}`, p.detail].filter(Boolean).join(', ')}
        </span>
      </div>
      {p.timing && (
        <button type="button" role="switch" class={`switch ${p.off ? '' : 'on'}`} aria-checked={!p.off} aria-label={p.id === 'openhub' ? "OpenHub's own tools" : p.kind === 'mcp' ? `${p.name} MCP server` : p.name} onClick={onSwitch}>
          <span class="knob" />
        </button>
      )}
      <div class="ps-meter" aria-hidden="true">
        <i style={{ width: `${p.off || !p.tokens ? 0 : Math.max(1, (p.tokens / max) * 100)}%` }} />
      </div>
    </li>
  );
}

/** Under a chat whose first request was unusually large. */
export function PromptOffer() {
  const pick = () => {
    const o = store.state.replyTools.promptOffer;
    return o && o.engine === store.state.engine && o.sessionId === store.state.sessionId && store.state.activity === 'idle' ? o : undefined;
  };
  const [offer, setOffer] = useState(pick);
  useEffect(() => store.subscribe(() => setOffer(pick())), []);
  if (!offer) return null;
  return (
    <section class="tool-card" aria-label="Large first request" data-card="prompt-offer">
      <div class="tool-head">
        <strong>This chat started with about {shortTokens(offer.tokens)} tokens</strong>
        <button type="button" class="icon-btn" aria-label="Do not show this again for this project" title="Do not show this again for this project" onClick={() => act({ kind: 'promptOfferDismiss' })}>
          <IconClose size={12} />
        </button>
      </div>
      <div class="tool-sub">That is what goes out before your message: servers, instruction files and skills. The model reads all of it first.</div>
      <div class="tool-actions">
        <button type="button" class="btn small primary" onClick={() => act({ kind: 'promptOpen' })}>
          See what is in it
        </button>
      </div>
    </section>
  );
}
