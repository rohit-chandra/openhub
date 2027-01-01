import { costLabel, durationLabel, firstLines } from '../../../src/shared/compare';
import type { Step } from '../../../src/shared/rehearsal';
import { SIDE_NAMES } from '../../../src/shared/skillTest';
import type { SkillTestSide, SkillTestView } from '../../../src/shared/skillTest';
import { IconCompare, IconStop } from '../icons';
import { send } from '../store';
import { Say } from './Say';

const act = (kind: 'skillTest' | 'skillTestStop' | 'skillTestAdd' | 'skillTestLeave' | 'skillTestBeside') => send({ type: 'aids', action: { kind } });
const SHOWN = 4;

const stats = (s: SkillTestSide): string => (s.status === 'running' ? 'working…' : s.status === 'stopped' ? 'stopped' : [durationLabel(s.endedAt !== undefined ? s.endedAt - s.startedAt : undefined), costLabel(s.cost)].filter(Boolean).join(' · '));

/** The commands that matter, in order: `npm test · git tag v1.4.1 · git push (refused)`. */
function Steps({ steps }: { steps: readonly Step[] }) {
  return (
    <div class="compare-note skill-test-steps">
      {steps.length ? 'Commands: ' : 'No command that matters here'}
      {steps.slice(0, SHOWN).map((s, i) => (
        <span key={i}>
          {i > 0 && ' · '}
          <code>{s.label}</code>
          {s.end && ` (${s.end})`}
        </span>
      ))}
      {steps.length > SHOWN && ` and ${steps.length - SHOWN} more`}
    </div>
  );
}

/** A line for an own skill, tested before it is kept: two runs in copies of the project, looking like a comparison. */
export function SkillTestCard({ t }: { t: SkillTestView }) {
  const running = t.sides.some((s) => s.status === 'running');
  return (
    <div class="compare-card skill-test" data-learn="test" role="group" aria-label={`Test of a line for ${t.name}`}>
      {!running && t.said && <Say text={`Tested ${t.name}. ${t.said}`} />}
      <div class="compare-head">
        <IconCompare size={13} />
        <span class="compare-title">
          {running ? 'Testing' : 'Tested'} {t.name}
        </span>
        <span class="spacer" />
        {running ? (
          <button type="button" class="icon-btn compare-stop" title="Stop both runs" aria-label="Stop" onClick={() => act('skillTestStop')}>
            <IconStop size={11} />
          </button>
        ) : (
          <button type="button" class="btn small compare-sbs" onClick={() => act('skillTestBeside')}>
            Side by side
          </button>
        )}
      </div>
      {t.sides.map((s) => (
        <div key={s.key} class={`compare-side ${s.status}`} data-side={s.key}>
          <div class="compare-side-top">
            <span class="compare-name" title={s.key === 'with' ? t.line : undefined}>
              {SIDE_NAMES[s.key]}
            </span>
            <span class="compare-engine">copy of your project</span>
            <span class="spacer" />
            <span class="compare-stats">
              {s.status === 'running' ? <span class="spinner small" /> : null}
              {stats(s)}
            </span>
          </div>
          {s.error ? <div class="compare-text bad">{s.error}</div> : s.status === 'running' ? <div class="compare-text">Running your message again…</div> : <div class="compare-text">{firstLines(s.text, 160) || (s.status === 'stopped' ? 'Stopped before an answer.' : 'No answer.')}</div>}
          {(s.status === 'done' || s.steps.length > 0) && <Steps steps={s.steps} />}
        </div>
      ))}
      {!running && t.said && (
        <div class="compare-diff" role="note">
          <IconCompare size={12} />
          <span>{t.said}</span>
        </div>
      )}
      {running ? (
        <div class="compare-foot skill-test-foot">Two runs of your last message with {t.modelName}, paid like any other. Nothing is pushed or published, and your folder stays as it is.</div>
      ) : (
        <div class="compare-actions">
          <button type="button" class="btn small primary" title={`${t.line}\nThe version before is kept`} onClick={() => act('skillTestAdd')}>
            Add the line
          </button>
          <button type="button" class="btn small" onClick={() => act('skillTestLeave')}>
            Leave the skill as it is
          </button>
          <button type="button" class="btn small quiet" title="Costs two more runs" onClick={() => act('skillTest')}>
            Test again
          </button>
        </div>
      )}
    </div>
  );
}
