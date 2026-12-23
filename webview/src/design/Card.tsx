import { drawable, slug } from '../../../src/shared/design';
import type { DesignBlock } from '../../../src/shared/design';
import { send, store } from '../store';
import { DesignFrame } from './Frame';
import '../styles/design.css';

const LETTERS = 'ABCDEFGHIJKL';
/** The thumbnails' width, px. */
const THUMB = 84;
const MAX_THUMB = 118;

/** What a reply drew on the canvas, in the chat: how far it is, small pictures, and the way there. */
export function DesignCard({ blocks, live }: { blocks: DesignBlock[]; live: boolean }) {
  const title = blocks.find((b) => b.title)?.title ?? 'Design';
  const open = () => send({ type: 'designAction', action: { kind: 'open', key: slug(title) } });
  const at = live ? blocks.findIndex((b) => b.open) : -1;
  const cut = !live && blocks.some((b) => b.open);
  const of = Math.max(blocks.length, live ? (blocks[0].of ?? 0) : 0);
  const engine = store.state.engine;
  const status = at >= 0 ? (of > 1 ? `Drawing ${at + 1} of ${of}` : 'Drawing') : live && blocks.length < of ? `${blocks.length} of ${of} drawn` : cut ? 'Stopped before it was complete' : `${blocks.length} ${blocks.length === 1 ? 'design' : 'designs'}`;
  return (
    <section class="change-card open design-card" aria-label={`Designs: ${title}`}>
      <div class="change-head">
        <span class="design-card-title" dir="auto" title={title}>
          {title}
        </span>
        <span class="design-card-status" role="status">
          {at >= 0 && <span class="spinner" />}
          {status}
        </span>
        <button type="button" class="btn small quiet" onClick={open}>
          Open canvas
        </button>
      </div>
      <div class="design-thumbs">
        {blocks.slice(0, 12).map((b, i) => {
          const id = b.id ?? LETTERS[i];
          const scale = THUMB / b.width;
          return (
            <button key={i} type="button" class="design-thumb" onClick={open} title={`${id}${b.name ? `: ${b.name}` : ''}. Open the canvas`}>
              <span class="design-thumb-pic" style={{ width: `${THUMB}px`, height: `${Math.min(MAX_THUMB, Math.round(b.height * scale))}px` }}>
                {b.open && live ? (
                  <span class="design-thumb-wait">
                    <span class="spinner" />
                  </span>
                ) : (
                  <span class="design-thumb-page" style={{ transform: `scale(${scale})` }}>
                    <DesignFrame html={b.open ? b.html.slice(0, drawable(b.html, b.html.length)) : b.html} drawing={false} width={b.width} height={b.height} title={`Design ${id}`} />
                  </span>
                )}
              </span>
              <span class="design-thumb-name">
                {id}
                {b.name ? `: ${b.name}` : ''}
              </span>
            </button>
          );
        })}
      </div>
      {(engine === 'direct' || engine === 'vscode-lm') && <div class="design-card-note">This engine cannot change files. "Get the code" on the canvas gives you the finished code in the chat.</div>}
    </section>
  );
}
