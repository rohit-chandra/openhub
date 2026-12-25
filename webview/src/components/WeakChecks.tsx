import { useEffect, useState } from 'preact/hooks';
import type { AidsAction } from '../../../src/shared/aids';
import { weakCounts, weakName, weakTitle } from '../../../src/shared/weakened';
import type { WeakCheck } from '../../../src/shared/weakened';
import { send, store } from '../store';
import { SmallCard } from './SmallCard';
import '../styles/lessons.css';

const act = (action: AidsAction) => send({ type: 'aids', action });

/** A reply that made a check weaker: what, and whether the agent restores it. Files the user undid are out. */
export function WeakCard() {
  const pick = () => {
    const s = store.state;
    const w = s.aids.weak;
    if (!w?.checks.length || w.engine !== s.engine || w.sessionId !== s.sessionId || s.activity !== 'idle') return undefined;
    const undone = new Set(s.changes.turns.flatMap((t) => Object.entries(t.review).flatMap(([f, r]) => (r === 'undone' ? [f] : []))));
    const checks = undone.size ? w.checks.filter((c) => !undone.has(c.file)) : w.checks;
    return checks.length ? { turnId: w.turnId, checks } : undefined;
  };
  const [v, setV] = useState(pick);
  useEffect(
    () =>
      store.subscribe(() =>
        setV((was) => {
          const now = pick();
          return was && now && was.turnId === now.turnId && was.checks.length === now.checks.length && was.checks.every((c, i) => c === now.checks[i]) ? was : now;
        }),
      ),
    [],
  );
  if (!v) return null;
  const { checks, turnId } = v;
  const one = checks.length === 1;
  const open = (c: WeakCheck) => () => send({ type: 'reviewChanges', turnId, path: c.file });
  return (
    <SmallCard
      notice="warn"
      id={`weak:${turnId}`}
      label="The reply made a check weaker"
      tone="warn"
      data={{ 'data-weak': String(checks.length) }}
      title={weakTitle(checks)}
      code={one ? checks[0].code : undefined}
      strike={one && checks[0].line === undefined}
      note={one ? checks[0].file : weakCounts(checks)}
      primary={{ label: one ? 'Restore it' : 'Restore them', soft: true, title: 'Asks the agent to put it back and to fix the cause instead', on: () => act({ kind: 'weakRestore' }) }}
      links={[
        { label: 'Show change', title: 'Opens the change as a diff', on: open(checks[0]) },
        { label: 'Skip', title: 'Leave it as it is', on: () => act({ kind: 'weakSkip' }) },
      ]}
      close={{ title: 'Leave it as it is', on: () => act({ kind: 'weakSkip' }) }}
      detail={
        !one && (
          <ul>
            {checks.map((c) => (
              <li class="weak-check" key={`${c.kind}|${c.file}|${c.line}|${c.code}`}>
                {weakName(c.kind)} ·{' '}
                <button type="button" class="small-link" title="Show the change" onClick={open(c)}>
                  {c.file}
                </button>
                <code class={c.line === undefined ? 'gone' : ''}>{c.code}</code>
              </li>
            ))}
          </ul>
        )
      }
    />
  );
}
