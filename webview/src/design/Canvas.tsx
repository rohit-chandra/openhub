import { Spoken } from '../components/Say';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { applyDesignUpdate, drawingNow } from '../../../src/shared/design';
import type { DesignAction, DesignBoard, DesignDoc, DesignUpdate, DesignView } from '../../../src/shared/design';
import { IconClose, IconCopy } from '../icons';
import { send } from '../store';
import { DesignFrame } from './Frame';
import type { FromDesign } from './inside';
import '../styles/design.css';

const act = (action: DesignAction) => send({ type: 'designAction', action });

const GAP = 56;
/** Room above a board for its name and buttons, and above a row for its title. */
const HEAD = 44;
const TITLE = 40;
const ZOOM = { min: 0.1, max: 4 };

interface Placed {
  doc: DesignDoc;
  x: number;
  y: number;
  w: number;
  h: number;
  boards: { board?: DesignBoard; id: string; x: number; w: number; h: number }[];
}

/** Every request is a row of its own; frames that are promised but not written yet have their place already. */
function layout(docs: readonly DesignDoc[], tall: Record<string, number>): Placed[] {
  let y = 0;
  return docs.map((doc) => {
    let x = 0;
    const like = doc.boards.at(-1);
    const n = Math.max(doc.of, doc.boards.length);
    const boards = Array.from({ length: n }, (_, i) => {
      const board = doc.boards[i];
      const w = board?.width ?? like?.width ?? 390;
      // A design can turn out taller than its model said.
      const h = Math.max(board?.height ?? like?.height ?? 760, board ? (tall[`${doc.key}|${board.id}`] ?? 0) : 0);
      const p = { board, id: board?.id ?? 'ABCDEFGHIJKL'[i], x, w, h };
      x += w + GAP;
      return p;
    });
    const h = TITLE + HEAD + Math.max(0, ...boards.map((b) => b.h));
    const placed = { doc, x: 0, y, w: Math.max(0, x - GAP), h, boards };
    y += h + GAP * 2;
    return placed;
  });
}

const logged = new Set<string>();

interface Camera {
  x: number;
  y: number;
  z: number;
}

interface Comment {
  key: string;
  id: string;
  part?: string;
  code?: string;
  /** Where on the screen. */
  x: number;
  y: number;
}

/** The design canvas's editor tab. */
export function DesignCanvas() {
  const [view, setView] = useState<DesignView | undefined>(undefined);
  const [cam, setCam] = useState<Camera>({ x: 40, y: 40, z: 1 });
  const [glide, setGlide] = useState(false);
  const [comment, setComment] = useState<Comment>();
  const [tall, setTall] = useState<Record<string, number>>({});
  const [note, setNote] = useState('');
  const stage = useRef<HTMLDivElement>(null);
  const moved = useRef(false);

  // A layout effect, so it listens before main.tsx posts `ready`.
  useLayoutEffect(() => {
    const on = (e: MessageEvent) => {
      const m = e.data as DesignUpdate | undefined;
      if (e.origin === 'null' || (m?.type !== 'designs' && m?.type !== 'designText')) return;
      setView((v) => applyDesignUpdate(v, m));
    };
    window.addEventListener('message', on);
    return () => window.removeEventListener('message', on);
  }, []);

  const rows = view ? layout(view.docs, tall) : [];
  const focus = view?.focus;
  const row = rows.find((r) => r.doc.key === focus?.key) ?? rows.at(-1);

  const fit = useCallback(
    (smooth: boolean) => {
      const box = stage.current?.getBoundingClientRect();
      if (!box?.width || !row) return;
      const pad = 36;
      const z = Math.max(ZOOM.min, Math.min(1, (box.width - pad * 2) / row.w, (box.height - pad * 2) / row.h));
      setGlide(smooth);
      // Titles keep their size, so far out they need more room above the frames than the row has.
      const above = Math.max(0, 70 - (TITLE + HEAD) * z);
      setCam({ z, x: Math.max(pad, (box.width - row.w * z) / 2), y: Math.max(pad / 2 + above, (box.height - row.h * z) / 2) - row.y * z });
    },
    [row?.doc.key, row?.w, row?.h, row?.y],
  );
  // Everything is in view until the user moves the canvas; then it stays where they put it.
  const first = useRef(true);
  useLayoutEffect(() => {
    if (!row || moved.current) return;
    fit(!first.current);
    first.current = false;
  }, [fit]);
  useLayoutEffect(() => {
    if (!focus) return;
    moved.current = false;
    fit(!first.current);
  }, [focus?.n]);
  useEffect(() => {
    if (!stage.current) return;
    const o = new ResizeObserver(() => !moved.current && fit(false));
    o.observe(stage.current);
    return () => o.disconnect();
  }, [fit]);

  const pan = (dx: number, dy: number) => {
    moved.current = true;
    setGlide(false);
    setComment(undefined);
    setCam((c) => ({ ...c, x: c.x + dx, y: c.y + dy }));
  };
  const zoomAt = (factor: number, x?: number, y?: number, smooth = false) => {
    moved.current = true;
    setGlide(smooth);
    setComment(undefined);
    const box = stage.current!.getBoundingClientRect();
    const px = x ?? box.width / 2;
    const py = y ?? box.height / 2;
    setCam((c) => {
      const z = Math.max(ZOOM.min, Math.min(ZOOM.max, c.z * factor));
      return { z, x: px - ((px - c.x) * z) / c.z, y: py - ((py - c.y) * z) / c.z };
    });
  };
  const wheel = (dx: number, dy: number, zoom: boolean, x: number, y: number) => (zoom ? zoomAt(Math.exp(-Math.max(-60, Math.min(60, dy)) / 180), x, y) : pan(-dx, -dy));
  const wheelRef = useRef(wheel);
  wheelRef.current = wheel;
  useEffect(() => {
    const el = stage.current;
    if (!el) return;
    const on = (e: WheelEvent) => {
      if ((e.target as Element).closest?.('.design-comment')) return;
      e.preventDefault();
      const box = el.getBoundingClientRect();
      const unit = e.deltaMode === 1 ? 16 : 1;
      wheelRef.current(e.deltaX * unit, e.deltaY * unit, e.ctrlKey || e.metaKey, e.clientX - box.left, e.clientY - box.top);
    };
    el.addEventListener('wheel', on, { passive: false });
    return () => el.removeEventListener('wheel', on);
  }, [!!view]);

  const key = (k: string): boolean => {
    if (k === 'Escape') setComment(undefined);
    else if (k === '+' || k === '=') zoomAt(1.25, undefined, undefined, true);
    else if (k === '-') zoomAt(0.8, undefined, undefined, true);
    else if (k === '0') {
      moved.current = false;
      fit(true);
    } else if (k === 'ArrowLeft') pan(60, 0);
    else if (k === 'ArrowRight') pan(-60, 0);
    else if (k === 'ArrowUp') pan(0, 60);
    else if (k === 'ArrowDown') pan(0, -60);
    else return false;
    return true;
  };

  const drag = (e: PointerEvent) => {
    if ((e.button !== 0 && e.button !== 1) || (e.target as Element).closest('button, .design-comment')) return;
    const el = stage.current!;
    let x = e.clientX;
    let y = e.clientY;
    el.setPointerCapture(e.pointerId);
    el.classList.add('dragging');
    const move = (m: PointerEvent) => {
      if (m.clientX === x && m.clientY === y) return;
      pan(m.clientX - x, m.clientY - y);
      x = m.clientX;
      y = m.clientY;
    };
    const up = () => {
      el.classList.remove('dragging');
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
  };

  const tell = (text: string) => {
    setNote(text);
    setTimeout(() => setNote((n) => (n === text ? '' : n)), 6000);
  };

  if (!view) return <div class="design-canvas empty">Waiting for the designs…</div>;
  const now = drawingNow(view.docs);
  const count = view.docs.reduce((n, d) => n + d.boards.length, 0);
  const status = now ? `Drawing ${now.board.id}${now.doc.of > 1 ? `, ${now.index + 1} of ${now.doc.of}` : ''}` : note || `${count} ${count === 1 ? 'design' : 'designs'}`;
  const sentNote = view.busy ? 'Waits until the reply is finished' : 'Sent to the chat';

  return (
    <div
      class={`design-canvas ${view.accent ? 'branded' : ''}`}
      style={view.accent ? { '--oh-provider': view.accent } : undefined}
      onKeyDown={(e) => {
        if ((e.target as Element).closest('textarea') || e.ctrlKey || e.metaKey || e.altKey) return;
        if (key(e.key)) e.preventDefault();
      }}
    >
      <div class="design-bar">
        <Spoken as="span" class="design-status" wait={400}>
          {now && <span class="spinner" />}
          {status}
        </Spoken>
        {view.busy && !view.away && (
          <button type="button" class="btn small" onClick={() => act({ kind: 'stop' })}>
            Stop
          </button>
        )}
        <span class="design-hint">{!view.away && count > 0 && !now ? 'Click a part of a design to change it' : ''}</span>
        <button type="button" class="btn small quiet" aria-label="Zoom out" title="Zoom out (−)" onClick={() => zoomAt(0.8, undefined, undefined, true)}>
          −
        </button>
        <span class="design-zoom">{Math.round(cam.z * 100)}%</span>
        <button type="button" class="btn small quiet" aria-label="Zoom in" title="Zoom in (+)" onClick={() => zoomAt(1.25, undefined, undefined, true)}>
          +
        </button>
        <button
          type="button"
          class="btn small quiet"
          title="Show everything (0)"
          onClick={() => {
            moved.current = false;
            fit(true);
          }}
        >
          Fit
        </button>
      </div>
      {view.away && (
        <div class="design-away">
          <span>
            These designs belong to another conversation{view.sessionTitle ? `, "${view.sessionTitle}"` : ''}. Open it to change or build them.
          </span>
          <button type="button" class="btn small" onClick={() => act({ kind: 'goto' })}>
            Open it
          </button>
        </div>
      )}
      <div class="design-stage" ref={stage} tabIndex={0} role="group" aria-label="Design canvas. Arrow keys move it, plus and minus zoom, 0 shows everything." onPointerDown={drag}>
        <div class={`design-plane ${glide ? 'glide' : ''}`} style={{ transform: `translate(${cam.x}px, ${cam.y}px) scale(${cam.z})` }}>
          {rows.map((r) => (
            <section key={r.doc.key} class="design-row" style={{ top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px` }} aria-label={r.doc.title}>
              <h2 class="design-title" dir="auto" style={{ width: `${r.w * cam.z}px`, bottom: `calc(100% - ${TITLE + HEAD - 6 - 34 / cam.z}px)`, transform: `scale(${1 / cam.z})` }}>
                {r.doc.title}
              </h2>
              {r.boards.map((p) => (
                <Board
                  key={p.id}
                  placed={p}
                  z={cam.z}
                  view={view}
                  next={!p.board && !!now}
                  onEvent={(e, box) => {
                    if (e.t === 'wheel') wheel(e.dx, e.dy, e.zoom, box.x + e.x * cam.z, box.y + e.y * cam.z);
                    else if (e.t === 'key') key(e.key);
                    else if (e.t === 'pick' && typeof e.part === 'string' && typeof e.code === 'string') setComment({ key: r.doc.key, id: p.id, part: e.part, code: e.code, x: box.x + Number(e.x) * cam.z, y: box.y + Number(e.y) * cam.z + 6 });
                  }}
                  onComment={(x, y) => setComment({ key: r.doc.key, id: p.id, x, y })}
                  onBuild={() => {
                    act({ kind: 'build', key: r.doc.key, id: p.id });
                    tell(sentNote);
                  }}
                  onCopy={() => {
                    act({ kind: 'copy', key: r.doc.key, id: p.id });
                    tell(`Copied design ${p.id} as an HTML page`);
                  }}
                  onTall={(h) => {
                    // For the log: that the design reached the screen, and how large.
                    if (p.board && !p.board.drawing && !logged.has(`${r.doc.key}|${p.id}`)) {
                      logged.add(`${r.doc.key}|${p.id}`);
                      send({ type: 'log', level: 'info', message: `Design ${p.id} drawn, ${p.w} x ${h}` });
                    }
                    setTall((t) => (t[`${r.doc.key}|${p.id}`] === h ? t : { ...t, [`${r.doc.key}|${p.id}`]: h }));
                  }}
                  stage={stage}
                />
              ))}
            </section>
          ))}
        </div>
        {!count && !now && <div class="design-none">There are no designs in this conversation. Ask for some with /design.</div>}
        {comment && (
          <CommentBox
            key={`${comment.key}|${comment.id}|${comment.part}|${comment.x}|${comment.y}`}
            comment={comment}
            stage={stage}
            onClose={() => {
              setComment(undefined);
              stage.current?.focus();
            }}
            onSend={(text) => {
              act({ kind: 'comment', key: comment.key, id: comment.id, text, ...(comment.part ? { part: comment.part, code: comment.code } : {}) });
              setComment(undefined);
              stage.current?.focus();
              tell(sentNote);
            }}
          />
        )}
      </div>
    </div>
  );
}

interface BoardProps {
  placed: Placed['boards'][number];
  z: number;
  view: DesignView;
  next: boolean;
  stage: { current: HTMLDivElement | null };
  onEvent(e: FromDesign, box: { x: number; y: number }): void;
  onComment(x: number, y: number): void;
  onBuild(): void;
  onCopy(): void;
  onTall(height: number): void;
}

function Board({ placed, z, view, next, stage, onEvent, onComment, onBuild, onCopy, onTall }: BoardProps) {
  const { board, id, x, w, h } = placed;
  const body = useRef<HTMLDivElement>(null);
  const where = () => {
    const a = body.current!.getBoundingClientRect();
    const b = stage.current!.getBoundingClientRect();
    return { x: a.left - b.left, y: a.top - b.top };
  };
  const ready = !!board && !board.drawing;
  const name = board?.name ? `${id}: ${board.name}` : id;
  return (
    <div class={`design-board ${board?.drawing ? 'drawing' : ''} ${board ? '' : 'waiting'}`} data-id={id} style={{ left: `${x}px`, width: `${w}px` }}>
      {/* Drawn at its own size whatever the zoom, so it can always be read. */}
      <div class={`design-board-head ${w * z < 250 ? 'tight' : ''}`} style={{ width: `${w * z}px`, transform: `scale(${1 / z})` }}>
        <span class="design-board-name" title={name}>
          {name}
        </span>
        {board?.drawing && (
          <span class="design-board-state">
            <span class="spinner" /> drawing
          </span>
        )}
        {next && <span class="design-board-state">next</span>}
        {board?.cut && <span class="design-board-state">stopped early</span>}
        {ready && (
          <span class="design-board-actions">
            <button type="button" class="icon-btn" aria-label={`Copy design ${id} as HTML`} title="Copy as an HTML page" onClick={onCopy}>
              <IconCopy size={13} />
            </button>
            {!view.away && (
              <>
                <button
                  type="button"
                  class="btn small quiet"
                  title={`Say what to change in design ${id}`}
                  onClick={() => {
                    const p = where();
                    onComment(p.x, p.y + 6);
                  }}
                >
                  Change
                </button>
                {!board.cut && (
                  <button type="button" class="btn small primary" title={view.editsFiles ? `${view.engineName} builds design ${id} in your project` : `${view.engineName} cannot change files: the finished code comes in the chat`} onClick={onBuild}>
                    {view.editsFiles ? 'Build this' : 'Get the code'}
                  </button>
                )}
              </>
            )}
          </span>
        )}
      </div>
      <div ref={body} class="design-board-body" style={{ minHeight: `${h}px` }}>
        {board && <DesignFrame html={board.html} drawing={board.drawing} width={w} height={board.height} onTall={onTall} title={`Design ${name}`} pick={ready && !view.away} onEvent={(e) => onEvent(e, where())} />}
      </div>
    </div>
  );
}

function CommentBox({ comment, stage, onClose, onSend }: { comment: Comment; stage: { current: HTMLDivElement | null }; onClose(): void; onSend(text: string): void }) {
  const [text, setText] = useState('');
  const box = useRef<HTMLFormElement>(null);
  const [at, setAt] = useState({ x: comment.x, y: comment.y });
  useLayoutEffect(() => {
    const s = stage.current!;
    const b = box.current!;
    setAt({ x: Math.max(8, Math.min(comment.x, s.clientWidth - b.offsetWidth - 8)), y: Math.max(8, Math.min(comment.y, s.clientHeight - b.offsetHeight - 8)) });
    b.querySelector('textarea')!.focus();
  }, []);
  const go = () => text.trim() && onSend(text.trim());
  return (
    <form
      ref={box}
      class="design-comment"
      style={{ left: `${at.x}px`, top: `${at.y}px` }}
      onSubmit={(e) => {
        e.preventDefault();
        go();
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') onClose();
        else if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
          e.preventDefault();
          go();
        }
      }}
    >
      <div class="design-comment-head">
        <span>
          Design {comment.id}
          {comment.part ? `, ${comment.part}` : ''}
        </span>
        <button type="button" class="icon-btn" aria-label="Close" onClick={onClose}>
          <IconClose size={12} />
        </button>
      </div>
      <textarea rows={2} dir="auto" value={text} aria-label="What to change" placeholder="What should change?" onInput={(e) => setText((e.target as HTMLTextAreaElement).value)} />
      <div class="design-comment-foot">
        <button type="submit" class="btn small primary" disabled={!text.trim()}>
          Send
        </button>
      </div>
    </form>
  );
}
