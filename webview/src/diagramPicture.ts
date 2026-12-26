/**
 * A drawn Mermaid diagram as a PNG, to copy or save.
 *
 * The drawing in the chat is already sanitized (`diagram.ts`), and only that drawing is used here,
 * never the model's source. It is turned into an image from a `data:` address, which can neither
 * run code nor load anything, and painted on a canvas over the chat's background.
 */

/** Sharp on a high-density screen, and when it is enlarged in a document. */
const SCALE = 2;
/** Room around the drawing, in its own pixels. */
const MARGIN = 16;
/** What a canvas may be at most: within what Chromium draws on every graphics card, and about 100 MB while it is painted. */
const MAX_SIDE = 8192;
const MAX_PIXELS = 24_000_000;
/** A drawing the browser has not turned into an image by then will not become one. */
const GIVE_UP_MS = 20_000;

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The pixels of the picture of a drawing of this size: twice as many as it has, fewer when that would be too large to paint. */
export function pictureSize(width: number, height: number): { width: number; height: number; scale: number } {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  const scale = Math.min(SCALE, MAX_SIDE / w, MAX_SIDE / h, Math.sqrt(MAX_PIXELS / (w * h)));
  return { width: Math.max(1, Math.floor(w * scale)), height: Math.max(1, Math.floor(h * scale)), scale };
}

/**
 * The part of the drawing to show: what Mermaid framed, and whatever was drawn past it (a label
 * that is wider in this font than Mermaid measured), with a margin. Nonsense sizes are left out.
 */
export function frameOf(viewBox: Box, drawn?: Box): Box {
  const boxes = [viewBox, drawn].filter((b): b is Box => !!b && [b.x, b.y, b.width, b.height].every(Number.isFinite) && b.width > 0 && b.height > 0);
  if (!boxes.length) return { x: 0, y: 0, width: 300, height: 150 };
  const left = Math.min(...boxes.map((b) => b.x)) - MARGIN;
  const top = Math.min(...boxes.map((b) => b.y)) - MARGIN;
  const right = Math.max(...boxes.map((b) => b.x + b.width)) + MARGIN;
  const bottom = Math.max(...boxes.map((b) => b.y + b.height)) + MARGIN;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The colour behind an element: the first one under it that is not see-through. */
function backgroundOf(el: HTMLElement): string {
  for (let at: HTMLElement | null = el; at; at = at.parentElement) {
    const color = getComputedStyle(at).backgroundColor;
    if (color && color !== 'transparent' && !/^rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return getComputedStyle(document.body).getPropertyValue('--vscode-editor-background').trim() || '#ffffff';
}

/** The drawing as a file of its own: its real size written in, and the text styles it took from the chat. */
function standalone(svg: SVGSVGElement): { text: string; frame: Box } {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  // Drawn once more out of sight, at its own size: the one in the chat is scaled down, or hidden behind its code.
  const stage = document.createElement('div');
  stage.setAttribute('aria-hidden', 'true');
  stage.style.cssText = 'position:fixed;left:0;top:0;width:0;height:0;overflow:hidden;visibility:hidden;contain:strict';
  stage.append(copy);
  document.body.append(stage);
  try {
    const vb = copy.viewBox.baseVal;
    let drawn: Box | undefined;
    try {
      drawn = copy.getBBox();
    } catch {
      // Nothing measurable in it: Mermaid's own frame is used.
    }
    const frame = frameOf(vb && vb.width > 0 ? vb : { x: 0, y: 0, width: Number(copy.getAttribute('width')) || 0, height: Number(copy.getAttribute('height')) || 0 }, drawn);
    const look = getComputedStyle(copy);
// Added to its own style, which holds the colours Mermaid chose. Nothing outside the drawing is inherited once it is an image.
    const { color, fontFamily, fontSize, lineHeight } = look;
    Object.assign(copy.style, { color, fontFamily, fontSize, lineHeight, maxWidth: 'none' });
    copy.setAttribute('viewBox', `${frame.x} ${frame.y} ${frame.width} ${frame.height}`);
    copy.setAttribute('width', String(frame.width));
    copy.setAttribute('height', String(frame.height));
    copy.setAttribute('preserveAspectRatio', 'xMidYMid meet');
    return { text: new XMLSerializer().serializeToString(copy), frame };
  } finally {
    stage.remove();
  }
}

function load(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    const late = setTimeout(() => reject(new Error('the diagram took too long to draw')), GIVE_UP_MS);
    img.onload = () => (clearTimeout(late), resolve(img));
    img.onerror = () => (clearTimeout(late), reject(new Error('the diagram could not be drawn')));
    img.src = src;
  });
}

/** A drawing of the chat as an SVG file: with its size, and the text styles it took from the chat. */
export const standaloneSvg = (svg: SVGSVGElement): string => standalone(svg).text;

/** The PNG of a drawing, over the background of the chat at `over`. Throws when it cannot be painted. */
export async function svgPng(svg: SVGSVGElement, over: HTMLElement): Promise<Blob> {
  return paint(standalone(svg), backgroundOf(over));
}

/** The PNG of an SVG that is text already (a chart, which draws its own background). */
export async function svgTextPng(text: string): Promise<Blob> {
  const svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement as unknown as SVGSVGElement;
  const { width, height } = svg.viewBox.baseVal;
  return paint({ text, frame: { x: 0, y: 0, width: width || Number(svg.getAttribute('width')) || 800, height: height || Number(svg.getAttribute('height')) || 400 } }, '#ffffff');
}

async function paint({ text, frame }: { text: string; frame: Box }, background: string): Promise<Blob> {
  const img = await load(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(text)}`);
  const size = pictureSize(frame.width, frame.height);
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const g = canvas.getContext('2d');
  if (!g) throw new Error('there is no canvas');
  g.fillStyle = background;
  g.fillRect(0, 0, size.width, size.height);
  g.drawImage(img, 0, 0, size.width, size.height);
  const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
  // Gives the memory back now rather than when the canvas is collected.
  canvas.width = canvas.height = 0;
  if (!blob) throw new Error('the picture could not be made');
  return blob;
}
