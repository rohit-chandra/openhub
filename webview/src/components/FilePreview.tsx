import { useEffect, useRef, useState } from 'preact/hooks';
import { fileSize, fileTypeOf } from '../../../src/shared/fileTypes';
import type { FilePreview as Preview, FileType, SheetTable } from '../../../src/shared/fileTypes';
import type { Attachment } from '../../../src/shared/types';
import { onPreview, previewKey } from '../attach';
import type { PreviewTarget } from '../attach';
import { IconArchive, IconClose, IconDocument, IconFile, IconGithub, IconImage, IconMedia, IconSheet, IconSlides, IconTerminal } from '../icons';
import { send, store } from '../store';
import { Markdown } from './Messages';
import '../styles/files.css';
import { IconBeaker, IconBug } from './Workflow';

export function FileIcon({ type, size = 13 }: { type: FileType; size?: number }) {
  if (type === 'sheet') return <IconSheet size={size} />;
  if (type === 'word' || type === 'pdf') return <IconDocument size={size} />;
  if (type === 'slides') return <IconSlides size={size} />;
  if (type === 'media') return <IconMedia size={size} />;
  if (type === 'archive') return <IconArchive size={size} />;
  if (type === 'image') return <IconImage size={size} />;
  return <IconFile size={size} />;
}

/** The icon of an attachment chip: where its content came from, or what kind of file it is. */
export function ChipIcon({ a }: { a: Attachment }) {
  if (a.context === 'terminal') return <IconTerminal size={13} />;
  if (a.context === 'github') return <IconGithub size={13} />;
  if (a.context === 'debug') return <IconBug size={13} />;
  if (a.context === 'tests') return <IconBeaker size={13} />;
  return <FileIcon type={a.fileType ?? (a.kind === 'image' ? 'image' : a.kind === 'file' ? fileTypeOf(a.name) : 'text')} />;
}

function Sheet({ sheet, named }: { sheet: SheetTable; named: boolean }) {
  const width = Math.max(...sheet.rows.map((r) => r.length));
  const [head, ...rows] = sheet.rows;
  const row = (r: string[], Cell: 'th' | 'td') => <tr>{Array.from({ length: width }, (_, i) => <Cell key={i}>{r[i] ?? ''}</Cell>)}</tr>;
  return (
    <>
      {named && <h3 class="file-sheet">{sheet.name}</h3>}
      <div class="file-table" tabIndex={0} role="region" aria-label={`Sheet ${sheet.name}`}>
        <table>
          <thead>{row(head, 'th')}</thead>
          <tbody>{rows.map((r) => row(r, 'td'))}</tbody>
        </table>
      </div>
      {sheet.total && (
        <p class="file-note">
          The first {sheet.rows.length} of {sheet.total.toLocaleString('en-US')} rows.
        </p>
      )}
    </>
  );
}

/**
 * An attached file, opened by a click on its chip: over the message box, in the box of the @ and
 * / lists. Its content and nothing else; ×, Esc or a click elsewhere closes it.
 */
export function FilePreview() {
  const [target, setTarget] = useState<PreviewTarget>();
  const [preview, setPreview] = useState<Preview>();
  const box = useRef<HTMLDivElement>(null);
  /** Where the click was, to give the keyboard back to. */
  const from = useRef<HTMLElement | null>(null);
  const key = target && previewKey(target);

  useEffect(
    () =>
      onPreview((t) => {
        from.current = document.activeElement as HTMLElement | null;
        // A second click on the same file closes it.
        setTarget((now) => (now && previewKey(now) === previewKey(t) ? undefined : t));
      }),
    [],
  );
  useEffect(() => {
    setPreview(undefined);
    if (!target || !key) return;
    const off = store.onHostMessage((m) => m.type === 'filePreview' && m.key === key && setPreview(m.preview));
    send({ type: 'previewFile', key, id: target.id, name: target.name, path: target.path, sessionId: store.state.sessionId });
    const close = () => setTarget(undefined);
    const outside = (e: Event) => {
      const el = e.target as Element | null;
      // The chips handle their own clicks: the one that is open closes, another one opens.
      if (el && !box.current?.contains(el) && !el.closest('[data-file-chip]')) close();
    };
    const esc = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // Esc in the message box also stops a reply: not while it closes this.
      e.preventDefault();
      e.stopPropagation();
      close();
      from.current?.focus();
    };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', esc, true);
    return () => {
      off();
      window.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('keydown', esc, true);
    };
  }, [key]);
  useEffect(() => {
    if (preview) box.current?.focus({ preventScroll: true });
  }, [preview]);

  if (!target || !preview) return null;
  const p = preview;
  return (
    <div class="popup file-preview" role="dialog" aria-label={p.name} tabIndex={-1} ref={box}>
      <div class="file-head">
        <FileIcon type={p.type} />
        {target.path && p.type === 'text' ? (
          <button type="button" class="file-name" title="Open in the editor" onClick={() => (send({ type: 'openFile', path: target.path! }), setTarget(undefined))}>
            {p.name}
          </button>
        ) : (
          <span class="file-name" title={target.path ?? p.name}>
            {p.name}
          </span>
        )}
        {p.size !== undefined && <span class="file-size">{fileSize(p.size)}</span>}
        <button type="button" class="icon-btn" aria-label="Close" title="Close (Esc)" onClick={() => (setTarget(undefined), from.current?.focus())}>
          <IconClose size={12} />
        </button>
      </div>
      {p.image && <img class="file-image" src={p.image} alt={p.name} />}
      {p.sheets?.map((x) => <Sheet key={x.name} sheet={x} named={p.sheets!.length > 1} />)}
      {p.text !== undefined && p.text !== '' && (p.markdown ? <div class="file-words" dir="auto"><Markdown text={p.text} streaming={false} /></div> : <pre class="file-text" dir="auto">{p.text}</pre>)}
      {p.note && <p class="file-note">{p.note}</p>}
    </div>
  );
}
