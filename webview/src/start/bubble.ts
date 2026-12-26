/** What a remark must not cover. */
export const WORDS = '.brand-mark, .recent h2, .recent-row, .welcome-line, .dictation-offer, .setup-offer, .small-card, .msg, .status-line';
/** No word stands in this part of the window. Rows are as wide as their list: only what is written in them counts. */
export function clearOf(left: number, top: number, right: number, bottom: number): boolean {
  const text = document.createRange();
  return ![...document.querySelectorAll(WORDS)].some((e) => {
    if (e.getBoundingClientRect().bottom < top) return false;
    const parts = e.classList.contains('recent-row') ? [...e.children] : [e];
    return parts.some((p) => {
      text.selectNodeContents(p);
      const r = text.getBoundingClientRect();
      return r.width > 0 && r.left < right && r.right > left && r.top < bottom && r.bottom > top;
    });
  });
}
/** While one of these is open, it has the floor. */
export const OPEN = '.oh-pop, .popup, .menu, .sheet';
let bubble: HTMLElement | undefined;
let timer: ReturnType<typeof setTimeout> | undefined;

export function hush(): void {
  clearTimeout(timer);
  const b = bubble;
  bubble = undefined;
  if (!b) return;
  b.classList.add('out');
  setTimeout(() => b.remove(), 160);
}
/** A remark over his head, for as long as it takes to read. @returns false when there is no room or someone is typing: then nothing shows */
export function speak(text: string, holding: boolean): boolean {
  const him = document.querySelector<HTMLElement>('.roamer'), layer = document.querySelector('.roamer-layer');
  if (!him || !layer || him.dataset.state !== 'stand' || him.querySelector<HTMLElement>('canvas')?.dataset.mood === 'sleepy' || document.hidden || document.querySelector(OPEN) || document.querySelector<HTMLTextAreaElement>('.input-box textarea')?.value) return false;
  hush();
  // Hidden from screen readers: it says nothing that they need.
  const e = Object.assign(document.createElement('div'), { className: 'says', textContent: text });
  e.setAttribute('aria-hidden', 'true');
  him.append(e);
  const L = layer.getBoundingClientRect(), H = him.getBoundingClientRect(), w = e.offsetWidth, h = e.offsetHeight, up = -parseFloat(him.style.getPropertyValue('--on-snow')) || 0;
  const mid = H.left + 30, left = Math.min(L.right - w - 8, Math.max(L.left + 8, mid - w / 2)), top = H.top - up - h + (holding ? -7 : 5);
  const covers = [...document.querySelectorAll(WORDS)].some((x) => {
    const r = x.getBoundingClientRect();
    return r.width > 0 && r.left < left + w && r.right > left && r.top < top + h + 6 && r.bottom > top - 4;
  });
  if (covers || top < L.top + 36) {
    e.remove();
    return false;
  }
  if (holding) e.classList.add('high');
  e.style.left = `${left - H.left}px`;
  e.style.setProperty('--tail', `${mid - left}px`);
  bubble = e;
  timer = setTimeout(hush, 2400 + text.length * 45);
  return true;
}
