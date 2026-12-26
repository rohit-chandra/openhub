import { Spoken } from './Say';
import { useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { FIT_LABEL, GOOD_CONTEXT, LOCAL_RUNTIME_NAMES, contextBytes, contextLabel, contextOf, contextStops, fitOf, gb, gib, localKey } from '../../../src/shared/localModels';
import type { LocalModel, LocalModelsAction, LocalModelsView, LocalRuntime } from '../../../src/shared/localModels';
import { IconChevron, IconRefresh, IconWarn } from '../icons';
import { send } from '../store';
import { Sheet } from './Panels';
import '../styles/localModels.css';

const act = (action: LocalModelsAction) => send({ type: 'localModels', action });
const HOW: Record<LocalRuntime['id'], string> = {
  ollama: 'Open the Ollama app, or run "ollama serve" in a terminal. Then press Refresh.',
  lmstudio: 'In LM Studio, open the Developer tab and start the server, or run "lms server start" in a terminal. Then press Refresh.',
};

function RuntimeRow({ r, models }: { r: LocalRuntime; models: number }) {
  const [how, setHow] = useState(false);
  const says = r.problem ? `Running. ${r.problem}` : r.state === 'running' ? `Running, ${models} ${models === 1 ? 'model' : 'models'}` : r.state === 'stopped' ? 'Installed, its server is off' : 'Not found on this computer';
  return (
    <li>
      <div class="local-runtime">
        <span class={`dot ${r.problem ? 'failed' : r.state === 'running' ? 'connected' : 'disabled'}`} />
        <span class="row-main static">
          <span class="row-title">{LOCAL_RUNTIME_NAMES[r.id]}</span>
          <span class="row-sub">{says}</span>
        </span>
        {r.state === 'stopped' && (
          <button type="button" class="btn small" aria-expanded={how} onClick={() => setHow(!how)}>
            How to start it
          </button>
        )}
        {r.state === 'missing' && (
          <button type="button" class="btn small" onClick={() => act({ kind: 'site', runtime: r.id })}>
            Get it
          </button>
        )}
      </div>
      {how && r.state === 'stopped' && <p class="local-how">{HOW[r.id]}</p>}
    </li>
  );
}

function Details({ m, v, onBack, onClose }: { m: LocalModel; v: LocalModelsView; onBack: () => void; onClose: () => void }) {
  const stops = contextStops(m.maxContext);
  const [context, setContext] = useState(() => contextOf(m));
  const at = Math.max(0, stops.indexOf(context));
  const fit = fitOf(m, context, v.machine);
  const extra = contextBytes(m, context);
  // A model can be split between the graphics card and the processor, so both memories count.
  const total = v.machine && v.machine.memoryBytes + (v.machine.gpu?.memoryBytes ?? 0);
  const free = total ? total - m.sizeBytes - (extra ?? 0) : undefined;
  const share = (n: number) => `${Math.min(100, Math.max(0, (n / (total ?? 1)) * 100))}%`;
  const busy = v.busy === localKey(m);
  const where = v.machine?.gpu ? `the graphics card's ${gib(v.machine.gpu.memoryBytes)}` : undefined;
  const good = context >= Math.min(GOOD_CONTEXT, stops[stops.length - 1]);
  return (
    <Sheet title={m.id} onClose={onClose} onBack={onBack}>
      <p class="sheet-lede">
        {[LOCAL_RUNTIME_NAMES[m.runtime], m.sizeBytes ? gb(m.sizeBytes) : '', m.tools === undefined ? '' : m.tools ? 'can use tools' : 'cannot use tools'].filter(Boolean).join(', ')}.{m.loaded ? ` Loaded now${m.loadedContext ? ` with ${contextLabel(m.loadedContext)} of context` : ''}.` : ''}
      </p>
      <h3 class="local-h">Context length</h3>
      <div class="effort-row local-context">
        <div class="effort-head">
          <span>How much it can keep in mind</span>
          <span class="effort-now">{contextLabel(context)} tokens</span>
        </div>
        <input type="range" class="effort-range" style={{ '--at': `${(at / Math.max(1, stops.length - 1)) * 100}%` }} aria-label="Context length" aria-valuetext={`${contextLabel(context)} tokens`} min={0} max={stops.length - 1} step={1} value={at} onInput={(e) => setContext(stops[Number(e.currentTarget.value)])} />
        <div class="effort-stops" aria-hidden="true">
          {stops.map((n) => (
            <button type="button" tabIndex={-1} key={n} class={`effort-stop ${n === context ? 'on' : ''}`} onClick={() => setContext(n)}>
              {contextLabel(n)}
            </button>
          ))}
        </div>
        <div class={`effort-hint ${good ? '' : 'warn'}`}>{good ? 'Agents work best from 32K up' : 'Short for an agent: it may forget the start of the work'}</div>
      </div>
      {total && m.sizeBytes > 0 && (
        <>
          <h3 class="local-h">Memory it needs, estimated</h3>
          <div class="local-bar" aria-hidden="true">
            <i style={{ width: share(m.sizeBytes) }} />
            <i style={{ width: share(extra ?? 0) }} />
          </div>
          <dl class="local-kv">
            <dt>Model</dt>
            <dd>{gb(m.sizeBytes)}</dd>
            <dt>Context at {contextLabel(context)}</dt>
            <dd>{extra ? gb(extra) : 'not known'}</dd>
            <dt>Left for everything else</dt>
            <dd>{free && free > 0 ? `${gb(free)} of ${gib(total)}${v.machine?.gpu ? ', graphics card included' : ''}` : 'nothing'}</dd>
          </dl>
          {fit === 'slow' && (
            <p class="local-note">
              <IconWarn size={13} />
              <span>{where ? `Part of it runs on the processor, because it needs more than ${where}. Replies will be slower.` : v.machine?.unified ? 'It leaves little memory for other programs, so the computer may get slow.' : 'It runs on the processor, so replies will be slower.'}</span>
            </p>
          )}
          {fit === 'no' && (
            <p class="local-note bad">
              <IconWarn size={13} />
              <span>This is more than the computer has. Choose a shorter context or a smaller model.</span>
            </p>
          )}
        </>
      )}
      {m.tools === false && <p class="local-note"><IconWarn size={13} /><span>Without tools it can answer questions, but not use your MCP servers.</span></p>}
      {v.error && <Spoken as="p" class="local-note bad" now><IconWarn size={13} /><span>{v.error}</span></Spoken>}
      <div class="sheet-actions">
        <button type="button" class="btn primary" disabled={!!v.busy} onClick={() => act({ kind: 'use', runtime: m.runtime, id: m.id, context })}>
          {busy ? 'Working… a large model takes a while' : 'Use this model'}
        </button>
        {m.loaded && !busy && (
          <button type="button" class="btn" disabled={!!v.busy} onClick={() => act({ kind: 'unload', runtime: m.runtime, id: m.id })}>
            Unload from memory
          </button>
        )}
      </div>
    </Sheet>
  );
}

/** "Local models": what Ollama and LM Studio have on this computer, and what fits. */
export function LocalModelsSheet({ s, onClose }: { s: ViewState; onClose: () => void }) {
  const v = s.localModels;
  const [open, setOpen] = useState<string>();
  const model = v.models.find((m) => localKey(m) === open);
  if (model) return <Details key={open} m={model} v={v} onBack={() => setOpen(undefined)} onClose={onClose} />;
  const gpu = v.machine?.gpu;
  return (
    <Sheet
      title="Local models"
      onClose={onClose}
      actions={
        <button type="button" class="icon-btn" title="Refresh" aria-label="Refresh" onClick={() => act({ kind: 'refresh' })}>
          <IconRefresh size={14} />
        </button>
      }
    >
      {v.state !== 'ready' && (
        <Spoken as="p" class="sheet-lede">
          <span class="spinner small" /> Looking for Ollama and LM Studio…
        </Spoken>
      )}
      {v.machine && (
        <div class="local-machine">
          <div>
            <span>Memory</span> {gib(v.machine.memoryBytes)}
          </div>
          <div>
            <span>Graphics</span> {gpu ? `${gpu.name}, ${gib(gpu.memoryBytes)}` : v.machine.unified ? 'Apple silicon, shares it' : 'not detected'}
          </div>
        </div>
      )}
      <ul class="list">
        {v.runtimes.map((r) => (
          <RuntimeRow key={r.id} r={r} models={v.models.filter((m) => m.runtime === r.id).length} />
        ))}
      </ul>
      {v.models.length > 0 && (
        <>
          <h3 class="local-h">On this computer</h3>
          <ul class="list">
            {v.models.map((m) => {
              const fit = fitOf(m, contextOf(m), v.machine);
              return (
                <li key={localKey(m)} class="row">
                  <button type="button" class="row-main" title={m.id} onClick={() => setOpen(localKey(m))}>
                    <span class="row-title">{m.id}</span>
                    <span class="row-sub">{[m.runtime === 'lmstudio' ? 'LM Studio' : '', m.sizeBytes ? gb(m.sizeBytes) : '', m.tools ? 'tools' : m.tools === false ? 'no tools' : '', m.loaded ? 'loaded now' : ''].filter(Boolean).join(', ')}</span>
                  </button>
                  <span class={`local-fit ${fit}`}>{FIT_LABEL[fit]}</span>
                  <IconChevron size={12} class="chev-right" />
                </li>
              );
            })}
          </ul>
        </>
      )}
      {v.runtimes.some((r) => r.state === 'running' && !r.problem) && (
        <>
          <h3 class="local-h">Get another model</h3>
          <p class="sheet-foot local-get">{v.runtimes.find((r) => r.id === 'ollama')?.state === 'running' ? 'Download it in a terminal, then press Refresh:' : 'Download it in LM Studio, then press Refresh.'}</p>
          {v.runtimes.find((r) => r.id === 'ollama')?.state === 'running' && <pre class="request-detail local-cmd">ollama pull &lt;model&gt;</pre>}
        </>
      )}
      {v.remote && <p class="sheet-foot">OpenHub runs in {v.remote === 'wsl' ? 'WSL' : `a remote window (${v.remote})`}, so it looks for Ollama and LM Studio there, not on the computer in front of you.</p>}
      <p class="sheet-foot">Local models run through the Direct BYOK engine: free, and nothing leaves this computer. Claude Code, Codex and Copilot run their own models; opencode has its own list.</p>
    </Sheet>
  );
}
