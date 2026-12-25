import { useEffect, useState } from 'preact/hooks';
import { inWinter, nextWinterChange } from '../../../src/shared/winter';
import '../styles/snow.css';

/** [left %, size px, seconds to fall, already fallen, seconds to sway]: the flakes that are drawn one by one. */
const FLAKES = [
  [6, 11, 19, 3, 5],
  [19, 8, 23, 14, 7],
  [33, 13, 17, 9, 6],
  [48, 9, 25, 20, 8],
  [61, 12, 18, 6, 5.5],
  [74, 8, 22, 17, 7],
  [86, 14, 16, 11, 6],
  [95, 9, 26, 2, 8],
] as const;
const ARM = 'M0 0V-10M0-6.2-2.6-8.6M0-6.2 2.6-8.6M0-3.4-1.8-5.1M0-3.4 1.8-5.1';

/** Whether the winter look is on now: the switch, and the days. A window left open changes with the day. */
export function useWinter(on: boolean): boolean {
  const [, again] = useState(0);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const wait = () => {
      const ms = nextWinterChange();
      // A timer holds at most 24 days: look again after one.
      if (ms !== undefined) timer = setTimeout(() => (again((n) => n + 1), wait()), Math.min(ms, 86_400_000) + 50);
    };
    wait();
    return () => clearTimeout(timer);
  }, [on]);
  return on && inWinter();
}

/** Snow behind the empty start screen (see `snow.css`). `early`: only the small flakes, until the drawn weather takes over. */
export function Snow({ early }: { early?: 'on' | 'leaving' }) {
  return (
    <div class={`snow ${early ? `early ${early}` : ''}`} aria-hidden="true">
      <i class="far" />
      <i class="mid" />
      {!early && FLAKES.map(([x, size, fall, ahead, sway]) => (
        <i class="one" key={x} style={{ left: `${x}%`, width: `${size}px`, animationDuration: `${fall}s`, animationDelay: `-${ahead}s` }}>
          <b style={{ height: `${size}px`, animationDuration: `${sway}s` }}>
            <svg viewBox="-12 -12 24 24" width="100%" height="100%" fill="none" stroke="currentColor" stroke-width="1.2" stroke-linecap="round">
              {[0, 60, 120, 180, 240, 300].map((a) => (
                <path key={a} transform={`rotate(${a})`} d={ARM} />
              ))}
            </svg>
          </b>
        </i>
      ))}
    </div>
  );
}
