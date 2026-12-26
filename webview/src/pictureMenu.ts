import { announce } from './announcer';
import { barMenu, flashDone, hangMenu, menuRow } from './barMenu';
import { send } from './store';
import { svgPng, standaloneSvg } from './diagramPicture';

/**
 * Copy and Download of whatever is drawn in the chat (a diagram, an SVG, a chart, a picture): the
 * same two buttons with the same words everywhere. Tables have theirs in `table.ts`.
 */
export interface Drawn {
  /** The picture as PNG, made when it is asked for. */
  png(): Promise<Blob>;
  /** The drawing as an SVG file of its own. */
  svg?(): string;
  /** What it was drawn from: Copy then asks which of the two. */
  code?: string;
  /** The name of a downloaded file, without its ending. */
  name: string;
  /** More kinds of file it can be downloaded as. */
  more?: [label: string, run: () => void][];
}

const CANNOT = 'This cannot be made into a picture.';

function noteIn(menu: HTMLElement): (text: string) => void {
  const note = document.createElement('p');
  note.className = 'menu-note';
  note.hidden = true;
  menu.prepend(note);
  return (text) => {
    note.textContent = text;
    note.hidden = !text;
    if (text) announce(text);
  };
}

/** The clipboard takes a promise: asked for a picture only after it is made, Chrome would call the click too old. */
const write = (picture: Promise<Blob>): Promise<void> => ('clipboard' in navigator && typeof ClipboardItem !== 'undefined' ? navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]) : Promise.reject(new Error('no clipboard for pictures')));

/** Say on the button that it is done; an icon shows a check for a moment instead. */
export function done(button: HTMLElement, word = 'Copied'): void {
  if (!button.childElementCount) return flashDone(button, word);
  button.classList.add('done');
  announce(word);
  setTimeout(() => button.classList.remove('done'), 1200);
}

export function copyMenu(button: HTMLElement, d: Drawn, block?: HTMLElement | null): void {
  const menu = barMenu(button, 'Copy');
  if (!menu) return;
  const say = noteIn(menu);
  const save = menuRow('Download as picture', () => png(d, say, () => end(true)));
  const copyCode = d.code === undefined ? undefined : menuRow('Copy code', () => (send({ type: 'copy', text: d.code! }), end(true), done(button)));
  const copy = menuRow('Copy as picture', () => copyPicture());
  function copyPicture(): void {
    say('');
    const picture = d.png();
    picture.catch(() => undefined);
    write(picture).then(
      () => (end(true), done(button)),
      () =>
        picture.then(
          () => (copy.replaceWith(save), show(), save.focus(), say('Pictures cannot be copied here. Download it instead.'), place()),
          () => (copy.remove(), show(), copyCode?.focus(), say(`${CANNOT}${copyCode ? ' You can copy its code.' : ''}`), place()),
        ),
    );
  }
  let hung: ReturnType<typeof hangMenu> | undefined;
  const end = (refocus?: boolean) => hung?.end(refocus);
  const place = () => hung?.place();
  const show = () => (hung ??= hangMenu(button, menu, block));
  menu.append(copy, ...(copyCode ? [copyCode] : []));
  // With one thing to copy there is nothing to choose: the menu comes only when it did not work.
  if (copyCode) show();
  else copyPicture();
}

const png = (d: Drawn, say: (text: string) => void, then: () => void) => {
  say('');
  d.png()
    .then((b) => b.arrayBuffer())
    .then(
      (data) => (send({ type: 'savePicture', data, name: d.name }), then()),
      () => say(CANNOT),
    );
};

export function pictureDownload(button: HTMLElement, d: Drawn, block?: HTMLElement | null): void {
  const menu = barMenu(button, 'Download');
  if (!menu) return;
  const say = noteIn(menu);
  const file = menuRow('PNG picture', () => png(d, (t) => (say(t), t && file.remove(), hung.place()), () => hung.end(true)));
  const pick = (run: () => void) => () => (run(), hung.end(true));
  menu.append(file, ...(d.svg ? [menuRow('SVG file', pick(() => send({ type: 'saveDrawing', svg: d.svg!(), name: d.name })))] : []), ...(d.more ?? []).map(([label, run]) => menuRow(label, pick(run))));
  const hung = hangMenu(button, menu, block);
}

/** What is drawn in a block of a reply, on screen or behind its code; undefined when nothing is. */
export function drawnIn(block: HTMLElement | null | undefined): Drawn | undefined {
  if (!block || block.classList.contains('diagram-failed')) return undefined;
  const svg = block.dataset.mermaid ? block.querySelector<SVGSVGElement>('.diagram-host svg') : block.dataset.drawing ? block.querySelector('.preview-host')?.shadowRoot?.querySelector<SVGSVGElement>('svg') : undefined;
  if (!svg) return undefined;
  return { name: block.dataset.mermaid ? 'diagram' : 'picture', code: block.querySelector('code')?.textContent ?? '', png: () => svgPng(svg, block), svg: () => standaloneSvg(svg) };
}

/** A picture file as PNG, the one kind every clipboard takes. */
export async function imagePng(url: string): Promise<Blob> {
  const img = new Image();
  img.src = url;
  await img.decode();
  const canvas = document.createElement('canvas');
  // An SVG without a size of its own has none here either.
  canvas.width = img.naturalWidth || 800;
  canvas.height = img.naturalHeight || 600;
  canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((r) => canvas.toBlob(r, 'image/png'));
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('the picture could not be made');
  return blob;
}
