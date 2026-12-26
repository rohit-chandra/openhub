import { announce } from './announcer';
import { moveFocus } from './components/Pickers';
import { diagramPng } from './diagramPicture';
import { send } from './store';

/**
 * The menu behind **Copy** of a drawn diagram: copy or save it as a picture, or copy its code. Plain
 * DOM like the bar it belongs to, which is part of the reply's HTML. It hangs on the page, not in the
 * reply, where a small diagram or the edge of the chat would cut it.
 */
let close: ((refocus?: boolean) => void) | undefined;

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

/** Whether this block has a drawing to copy, on screen or behind its code. */
export const hasDiagram = (block: HTMLElement | null | undefined): block is HTMLElement => !!block?.dataset.mermaid && !block.classList.contains('diagram-failed') && !!block.querySelector('.diagram-host svg');

export function toggleDiagramMenu(button: HTMLElement, block: HTMLElement, code: string): void {
  const again = button.getAttribute('aria-expanded') === 'true';
  close?.();
  if (again) return;

  const menu = document.createElement('div');
  menu.className = 'menu diagram-menu';
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-label', 'Copy the diagram');
  const note = document.createElement('p');
  note.className = 'menu-note';
  note.hidden = true;
  const item = (label: string, run: () => void) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'menu-item';
    b.dataset.nav = '';
    b.setAttribute('role', 'menuitem');
    b.textContent = label;
    b.addEventListener('click', run);
    return b;
  };
  const line = document.createElement('div');
  line.className = 'menu-sep';
  line.setAttribute('role', 'separator');
  /** What did not work, in the menu itself, so the next thing to try is right there. */
  const say = (text: string) => {
    note.textContent = text;
    note.hidden = false;
    announce(text);
    if (menu.isConnected) place();
  };

  const copy = item('Copy as picture', () => {
    note.hidden = true;
    const picture = diagramPng(block);
    picture.catch(() => undefined);
    const written = 'clipboard' in navigator && typeof ClipboardItem !== 'undefined' ? navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]) : Promise.reject(new Error('no clipboard for pictures'));
    written.then(
      () => (end(true), flashDone(button)),
      () =>
        picture.then(
          () => (copy.remove(), save.focus(), say('Pictures cannot be copied here. Save it instead.')),
          () => cannotDraw(),
        ),
    );
  });
  const save = item('Save as picture…', () => {
    note.hidden = true;
    diagramPng(block)
      .then((png) => png.arrayBuffer())
      .then(
        (data) => (end(true), send({ type: 'savePicture', data })),
        () => cannotDraw(),
      );
  });
  const copyCode = item('Copy code', () => (send({ type: 'copy', text: code }), end(true), flashDone(button)));
  const cannotDraw = () => (copy.remove(), save.remove(), line.remove(), copyCode.focus(), say('This diagram cannot be made into a picture. You can copy its code.'));
  menu.append(note, copy, save, line, copyCode);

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
    block.classList.remove('menu-open');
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
  block.classList.add('menu-open');
  button.setAttribute('aria-expanded', 'true');
  document.body.append(menu);
  place();
  copy.focus({ preventScroll: true });
  moved.observe(document.getElementById('root') ?? document.body, { childList: true, subtree: true });
  window.addEventListener('pointerdown', outside, true);
  window.addEventListener('keydown', key, true);
  window.addEventListener('scroll', follow, true);
  window.addEventListener('resize', follow);
  window.addEventListener('blur', leave);
}
