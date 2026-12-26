import type { ComponentChildren } from 'preact';
import { useRef } from 'preact/hooks';
import { menuKeys, useFocusInside } from '../focus';

/** A small menu under or over its button: the keyboard is in it while it is open (see `focus.ts`). Its rows are buttons with `role="menuitem"` and `data-nav`. */
export function Menu({ class: cls, label, onClose, children }: { class?: string; label: string; onClose: () => void; children: ComponentChildren }) {
  const root = useRef<HTMLDivElement>(null);
  useFocusInside(root, '[data-nav]:not(:disabled)');
  return (
    <div class={`menu ${cls ?? ''}`} ref={root} role="menu" aria-label={label} tabIndex={-1} onKeyDown={menuKeys(onClose)}>
      {children}
    </div>
  );
}
