import { useLayoutEffect } from 'preact/hooks';
import { moveFocus } from './components/Pickers';

/** Where typing goes on when what had the keyboard is gone. */
const messageBox = (): HTMLElement | null => document.querySelector<HTMLElement>('textarea[aria-label="Message"]');

/**
 * The keyboard goes into something that opens over the chat (a sheet, a small menu, a question about an
 * action) and back to what opened it when it closes. `first` says which part gets it; without one, or
 * when it is not there or cannot be seen, the element itself (give it `tabIndex={-1}`), so a screen reader says its name
 * and reads on from its start. `back`: the button to return to, beside this element, when the one that
 * opened it was drawn anew. Whoever has moved on by then keeps the keyboard.
 */
export function useFocusInside(root: { current: HTMLElement | null }, first?: string, back?: string): void {
  useLayoutEffect(() => {
    const el = root.current;
    const from = document.activeElement as HTMLElement | null;
    if (el && !el.contains(from)) ((first && [...el.querySelectorAll<HTMLElement>(first)].find((x) => x.checkVisibility() && !x.matches('[type=file], :disabled'))) || el).focus({ preventScroll: true });
    const around = el?.parentElement;
    return () => {
      const at = document.activeElement;
      if (at && at !== document.body && !el?.contains(at)) return;
      // After it is taken off the page, which drops the focus; what its button did may have moved it by then.
      setTimeout(() => {
        if (document.activeElement && document.activeElement !== document.body) return;
        // Nothing had it before: nothing gets it now.
        if (!from || from === document.body) return;
        ((from.isConnected && from.checkVisibility() ? from : back && around?.querySelector<HTMLElement>(back)) || messageBox())?.focus({ preventScroll: true });
      }, 0);
    };
  }, []);
}

/** The keys of a small menu: arrows, Home and End walk its rows, Esc closes it (and nothing around it). */
export function menuKeys(close: () => void): (e: KeyboardEvent) => void {
  return (e) => {
    const menu = e.currentTarget as HTMLElement;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      return close();
    }
    if ((e.target as HTMLElement).matches('input')) return;
    if (e.key === 'Home' || e.key === 'End') {
      const rows = [...menu.querySelectorAll<HTMLButtonElement>('[data-nav]')].filter((r) => !r.disabled && !r.hidden);
      e.preventDefault();
      return rows.at(e.key === 'Home' ? 0 : -1)?.focus();
    }
    moveFocus(menu, e);
  };
}
