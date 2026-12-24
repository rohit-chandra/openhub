/** The most a pasted or dropped file may hold. */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;
/** The longest side a picture is sent with. Models scale larger ones down themselves, after charging for them. */
const MAX_SIDE = 2000;
/** GIFs may move and SVGs have no pixels: both stay as they are. */
const RASTER = /^image\/(png|jpe?g|webp|bmp|avif|x-icon|vnd\.microsoft\.icon)$/;
/** The formats models take; any other one the browser can draw becomes a PNG. */
const TAKEN = /^image\/(png|jpe?g|webp)$/;

/** The size a picture is drawn at: the longest side at most `max`, the shape kept. */
export function fitWithin(width: number, height: number, max = MAX_SIDE): { width: number; height: number } {
  const scale = Math.min(1, max / Math.max(width, height, 1));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

const encode = (canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> => new Promise((resolve) => canvas.toBlob(resolve, type, quality));

/** A smaller copy of a picture that is very large in pixels or bytes; the file itself when it is fine, or cannot be read. */
export async function shrinkImage(file: File): Promise<File> {
  if (!RASTER.test(file.type)) return file;
  let bitmap: ImageBitmap | undefined;
  try {
    bitmap = await createImageBitmap(file);
    const size = fitWithin(bitmap.width, bitmap.height);
    if (size.width === bitmap.width && file.size <= MAX_ATTACHMENT_BYTES && TAKEN.test(file.type)) return file;
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, size.width, size.height);
    const jpeg = /jpe?g/.test(file.type);
    let blob = await encode(canvas, jpeg ? 'image/jpeg' : 'image/png', 0.9);
    if (blob && blob.size > MAX_ATTACHMENT_BYTES && !jpeg) {
      // A photo saved as PNG: JPEG has no transparency, so what is clear becomes white.
      ctx.globalCompositeOperation = 'destination-over';
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
      blob = await encode(canvas, 'image/jpeg', 0.9);
    }
    if (!blob || (TAKEN.test(file.type) && blob.size >= file.size && file.size <= MAX_ATTACHMENT_BYTES && size.width === bitmap.width)) return file;
    const name = blob.type === file.type || !file.name ? file.name : file.name.replace(/\.[^.]+$/, '') + (blob.type === 'image/jpeg' ? '.jpg' : '.png');
    return new File([blob], name, { type: blob.type });
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}
