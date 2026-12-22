import { useEffect, useRef } from 'preact/hooks';

/** How long the pointer has to stay on something before it counts as resting there, not passing over. */
export const REST_MS = 250;

/** Pointer handlers that call `fn` once when the pointer rests on the element; leaving or pressing first calls nothing. */
export function useRest(fn: () => void, ms = REST_MS) {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const clear = () => {
    clearTimeout(timer.current);
    timer.current = undefined;
  };
  useEffect(() => clear, []);
  return {
    onPointerEnter: (e: PointerEvent) => {
      clear();
      // A finger does not rest before it presses.
      if (e.pointerType !== 'touch') timer.current = setTimeout(fn, ms);
    },
    onPointerLeave: clear,
    onPointerDown: clear,
  };
}
