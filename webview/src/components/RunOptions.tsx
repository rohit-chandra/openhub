import { useEffect, useRef, useState } from 'preact/hooks';
import type { ViewState } from '../../../src/shared/protocol';
import { NORMAL_RUN, RUN_DEPTHS, RUN_TESTS, RUN_TIMES, runLine, takesNoRunLine, withRunLine } from '../../../src/shared/runOptions';
import type { RunOptions } from '../../../src/shared/runOptions';
import { send } from '../store';
import '../styles/replyTools.css';

/**
 * "Say how far to go": the options of the message box. They are kept by the host, so an unsent
 * message keeps them over a reload. `take` gives the text as it is sent and puts the options back to Normal.
 */
export function useRunOptions(s: ViewState): { run: RunOptions; set: (patch: Partial<RunOptions>) => void; take: (text: string) => string } {
  const [run, setRun] = useState(s.replyTools.run);
  const now = useRef(run);
  now.current = run;
  // The host's word counts when it changes (the view loaded, another view changed it).
  const host = JSON.stringify(s.replyTools.run);
  useEffect(() => setRun(s.replyTools.run), [host]);
  const put = (next: RunOptions) => {
    now.current = next;
    setRun(next);
    send({ type: 'replyTools', action: { kind: 'run', run: next } });
  };
  return {
    run,
    set: (patch) => put({ ...now.current, ...patch }),
    take: (text) => {
      const o = now.current;
      if (takesNoRunLine(text)) return text;
      const out = withRunLine(text, o);
      if (!o.keep && runLine(o)) put(NORMAL_RUN);
      return out;
    },
  };
}

function Seg<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; label: string }[]; value: T; onPick: (v: T) => void }) {
  const keys = (e: KeyboardEvent) => {
    const step = e.key === 'ArrowRight' || e.key === 'ArrowDown' ? 1 : e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 0;
    if (!step) return;
    e.preventDefault();
    const i = (options.findIndex((o) => o.id === value) + step + options.length) % options.length;
    onPick(options[i].id);
    (e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('button')[i]?.focus();
  };
  return (
    <div class="run-group">
      <div class="run-label">{label}</div>
      <div class="run-seg" role="radiogroup" aria-label={label} onKeyDown={keys}>
        {options.map((o) => (
          <button type="button" role="radio" key={o.id} data-run={o.id} aria-checked={o.id === value} tabIndex={o.id === value ? 0 : -1} class={o.id === value ? 'on' : ''} onClick={() => onPick(o.id)}>
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The choices of "How far to go", with the line they add to the message. */
export function RunChoices({ run, onChange }: { run: RunOptions; onChange: (patch: Partial<RunOptions>) => void }) {
  const line = runLine(run);
  return (
    <div class="run-choices">
      <Seg label="Depth" options={RUN_DEPTHS} value={run.depth} onPick={(depth) => onChange({ depth })} />
      <Seg label="Aim for" options={RUN_TIMES} value={run.time} onPick={(time) => onChange({ time })} />
      <Seg label="Tests" options={RUN_TESTS} value={run.tests} onPick={(tests) => onChange({ tests })} />
      <p class="run-added" aria-live="polite">
        {line ? `Added to your message: ${line}` : 'Nothing is added to your message.'}
      </p>
      <label class="run-keep">
        <input type="checkbox" checked={run.keep} onChange={(e) => onChange({ keep: e.currentTarget.checked })} />
        <span>Keep for the messages after it</span>
      </label>
    </div>
  );
}
