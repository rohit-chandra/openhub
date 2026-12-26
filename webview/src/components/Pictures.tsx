import { useEffect, useRef, useState } from 'preact/hooks';
import type { ChatMessage, ToolImage } from '../../../src/shared/types';
import { IconCheck, IconCopy, IconDownload } from '../icons';
import { copyMenu, imagePng } from '../pictureMenu';
import { send, store } from '../store';
import '../styles/table.css';

/** Pictures under one turn; a longer row would push the answer away. The rest are in the steps they came from. */
const MAX_SHOWN = 8;

/** The pictures the tools of these replies returned, each once, in the order they came. */
export function picturesOf(replies: ChatMessage[]): ToolImage[] | undefined {
  let out: ToolImage[] | undefined;
  for (const m of replies) for (const p of m.parts) if (p.type === 'tool' && p.images) for (const i of p.images) if (!out?.some((x) => x.id === i.id)) (out ??= []).push(i);
  return out;
}

/** Bytes already asked for. `null`: the host does not have the picture any more. */
const loaded = new Map<string, string | null>();
const MAX_LOADED = 40;

function usePicture(id: string): string | null | undefined {
  const [url, setUrl] = useState(() => loaded.get(id));
  useEffect(() => {
    if (loaded.has(id)) return setUrl(loaded.get(id));
    const off = store.onHostMessage((m) => {
      if (m.type !== 'toolImage' || m.id !== id) return;
      const found = m.dataUrl && /^data:image\/(?:png|jpeg|gif|webp);base64,/.test(m.dataUrl) ? m.dataUrl : null;
      if (loaded.size >= MAX_LOADED) loaded.delete(loaded.keys().next().value!);
      loaded.set(id, found);
      setUrl(found);
      off();
    });
    send({ type: 'toolImage', id });
    return off;
  }, [id]);
  return url;
}

function Picture({ image, n, of }: { image: ToolImage; n: number; of: number }) {
  const url = usePicture(image.id);
  const [open, setOpen] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (open) dialog.current?.showModal();
  }, [open]);
  const name = of > 1 ? `Picture ${n} of ${of}` : 'Picture';
  if (url === null) return <p class="picture-gone">{name} is not kept on this computer any more.</p>;
  if (!url) return <div class="picture-wait" aria-label={`Loading ${name.toLowerCase()}`} />;
  const attach = () => {
    setOpen(false);
    send({ type: 'addAttachment', attachment: { id: `att_${Date.now().toString(36)}${n}`, kind: 'image', name: `picture.${image.id.split('.')[1]}`, mime: image.mime, dataUrl: url, size: image.bytes } });
  };
  const copy = (e: Event) => copyMenu(e.currentTarget as HTMLElement, { name: 'picture', png: () => imagePng(url) });
  const download = () => send({ type: 'saveImage', id: image.id });
  return (
    <span class="picture-box">
      <span class="picture-actions">
        <button type="button" class="icon-btn two-icons" title="Copy this picture" aria-label={`Copy ${name.toLowerCase()}`} onClick={copy}>
          <IconCopy size={13} />
          <IconCheck size={13} />
        </button>
        <button type="button" class="icon-btn" title="Download this picture" aria-label={`Download ${name.toLowerCase()}`} onClick={download}>
          <IconDownload size={13} />
        </button>
      </span>
      <button type="button" class="picture" title="Open at full size" aria-label={`${name} from this reply. Open at full size`} onClick={() => setOpen(true)}>
        <img src={url} alt={`${name} returned by a tool or the engine`} />
      </button>
      {open && (
        <dialog
          ref={dialog}
          class="picture-full"
          aria-label={name}
          onClose={() => setOpen(false)}
          // The chat has its own Escape: here it only closes the picture.
          onKeyDown={(e) => e.key === 'Escape' && e.stopPropagation()}
          onClick={(e) => e.target === e.currentTarget && setOpen(false)}
        >
          <div class="picture-scroll">
            <img src={url} alt={`${name} at full size`} />
          </div>
          <div class="visual-bar">
            <button type="button" class="btn small quiet" onClick={copy}>
              Copy
            </button>
            <button type="button" class="btn small quiet" onClick={download}>
              Download
            </button>
            {store.state.capabilities.images && (
              <button type="button" class="btn small quiet" onClick={attach}>
                Attach to message
              </button>
            )}
            <button type="button" class="btn small visual-right" onClick={() => setOpen(false)}>
              Close
            </button>
          </div>
        </dialog>
      )}
    </span>
  );
}

/** Pictures that a tool or the engine returned in this turn, under its answer. */
export function Pictures({ images }: { images: ToolImage[] }) {
  const shown = images.slice(0, MAX_SHOWN);
  return (
    <div class="pictures">
      {shown.map((i, n) => (
        <Picture key={i.id} image={i} n={n + 1} of={images.length} />
      ))}
      {images.length > shown.length && <p class="picture-gone">{images.length - shown.length} more were returned.</p>}
    </div>
  );
}
