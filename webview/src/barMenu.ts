import { announce } from './announcer';
import { moveFocus } from './components/Pickers';

/**
 * A small menu behind a button in the bar of a block (Copy of a diagram, Download of a table). Plain
 * DOM like the bar it belongs to, which is part of the reply's HTML. It hangs on the page, not in the
 * reply, where a small block or the edge of the chat would cut it.
 */

/** Space between the button and its menu, and between the menu and the edge of the view. */
const GAP = 4;
const EDGE = 8;
const DONE_MS = 1200;

/** Say on the button for a moment that it worked. */
export function flashDone(button: HTMLElement, word = 'Copied'): void {
  // Pressed again while it still says so: the word to go back to is the one from before.
  const label = (button.dataset.label ??= button.textContent ?? '');
  button.textContent = word;
  announce(word);
  setTimeout(() => (button.textContent = label), DONE_MS);
}

let close: ((refocus?: boolean) => void) | undefined;

/** A row of such a menu. */
export function menuRow(label: string, run: () => void): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = 'menu-item';
  b.dataset.nav = '';
  b.setAttribute('role', 'menuitem');
  b.textContent = label;
  b.addEventListener('click', run);
  return b;
}

/** An empty menu for `button`; undefined when the press only closed the one that was open. */
export function barMenu(button: HTMLElement, label: string): HTMLElement | undefined {
  const again = button.getAttribute('aria-expanded') === 'true';
  close?.();
  if (again) return undefined;
  const menu = document.createElement('div');
  menu.className = 'menu diagram-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', label);
  return menu;
}

/** Open `menu` at `button`, whose bar stays in sight (`block`) until the menu is closed. */
export function hangMenu(button: HTMLElement, menu: HTMLElement, block?: HTMLElement | null): { end(refocus?: boolean): void; place(): void } {
  /** Under the button, or over it where there is no room, and always inside the view. */
  const place = () => {
    const at = button.getBoundingClientRect();
    // Measured from the left edge: further right, the edge of the view would already narrow it.
    menu.style.left = '0';
    const { offsetWidth: w, offsetHeight: h } = menu;
    const below = at.bottom + GAP;
    const top = below + h <= innerHeight - EDGE ? below : at.top - GAP - h;
    menu.style.left = `${Math.max(EDGE, Math.min(at.right - w, innerWidth - EDGE - w))}px`;
    menu.style.top = `${Math.max(EDGE, Math.min(top, innerHeight - EDGE - h))}px`;
  };
  const outside = (e: Event) => !menu.contains(e.target as Node) && !button.contains(e.target as Node) && end();
  const key = (e: KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      // Only the menu closes: not what is open around it, and the running reply is not stopped.
      e.stopImmediatePropagation();
      return end(true);
    }
    if (e.key === 'Tab') return end(true);
    moveFocus(menu, e);
  };
  /** A reply that grows moves the button under the menu, and a new drawing takes it away. */
  const follow = () => {
    if (!button.isConnected) return end();
    const at = button.getBoundingClientRect();
    if (at.bottom < 0 || at.top > innerHeight) return end();
    place();
  };
  const end = (refocus = false) => {
    if (close !== end) return;
    close = undefined;
    menu.remove();
    moved.disconnect();
    block?.classList.remove('menu-open');
    button.setAttribute('aria-expanded', 'false');
    window.removeEventListener('pointerdown', outside, true);
    window.removeEventListener('keydown', key, true);
    window.removeEventListener('scroll', follow, true);
    window.removeEventListener('resize', follow);
    window.removeEventListener('blur', leave);
    if (refocus && button.isConnected) button.focus({ preventScroll: true });
  };
  // A click in the editor beside the chat never reaches this page.
  const leave = () => end();
  const moved = new MutationObserver(follow);

  close = end;
  block?.classList.add('menu-open');
  button.setAttribute('aria-expanded', 'true');
  // A chart or a picture at full size covers the page: its menu has to be inside it.
  (button.closest('dialog, [popover].full') ?? document.body).append(menu);
  place();
  menu.querySelector<HTMLElement>('[data-nav]')?.focus({ preventScroll: true });
  moved.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);
  window.addEventListener('blur', leave);
  return { end, place };
}
