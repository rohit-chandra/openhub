import { MAX_UPLOAD_BYTES, fileSize } from '../../src/shared/fileTypes';
import type { UploadedFile } from '../../src/shared/protocol';
import { shrinkImage } from './shrinkImage';
import { send, store } from './store';

/**
 * Files on their way into the chat: from the computer's own file window, a drop or a paste. Their
 * content goes to the extension, which may run on another machine (WSL, SSH, a container) where
 * the path they have here means nothing.
 */

/**
 * The file window of the computer the user sits at. VS Code's own dialog is asked for only when
 * the browser would refuse this one (no click or key just now): in a WSL or SSH window it shows
 * the remote machine and not the user's Downloads.
 */
export function chooseFiles(): void {
  if (navigator.userActivation && !navigator.userActivation.isActive) return send({ type: 'pickFiles' });
  document.querySelector('input.file-window')?.remove();
  const input = document.createElement('input');
  input.type = 'file';
  input.multiple = true;
  input.hidden = true;
  input.className = 'file-window';
  input.addEventListener('change', () => {
    void uploadFiles([...(input.files ?? [])]);
    input.remove();
  });
  document.body.append(input);
  input.click();
}

/** One file as content; undefined, with a word to the user, when it cannot be read. */
export async function readUpload(original: File): Promise<UploadedFile | undefined> {
  const problem = (text: string) => (send({ type: 'attachProblem', text }), undefined);
  const name = original.name || (original.type.startsWith('image/') ? `pasted-${Date.now()}.${original.type.split('/')[1] ?? 'png'}` : 'pasted.txt');
  if (original.size > MAX_UPLOAD_BYTES) return problem(`${name} is larger than ${fileSize(MAX_UPLOAD_BYTES)} and was not attached. Put it in the project and mention it with @ instead.`);
  const file = original.type.startsWith('image/') ? await shrinkImage(original) : original;
  try {
    return { name: file === original ? name : file.name || name, data: await file.arrayBuffer() };
  } catch {
    // What a browser calls a file can be a folder, or gone since.
    return problem(`${name} could not be read. A folder can be dropped from the Explorer, or mentioned with @.`);
  }
}

/** One message for each file: a large one does not hold back the others. */
export async function uploadFiles(files: File[]): Promise<void> {
  for (const f of files) {
    const read = await readUpload(f);
    if (read) send({ type: 'addFiles', files: [read] });
  }
}

/**
 * What a drag from VS Code's Explorer or editor tabs names: paths, `file://` URIs, and in a
 * window connected to WSL, SSH or a container `vscode-remote://` URIs. The host works out
 * which of them it can read (`droppedPath`), so nothing is filtered here.
 */
export function droppedPaths(dt: DataTransfer): string[] {
  const out = new Set<string>();
  for (const type of ['resourceurls', 'codefiles']) {
    try {
      for (const v of JSON.parse(dt.getData(type) || '[]') as unknown[]) if (typeof v === 'string' && v) out.add(v);
    } catch {
      /* not JSON */
    }
  }
  for (const line of (dt.getData('text/uri-list') || '').split(/\r?\n/)) if (/^(file|vscode-remote):\/\//i.test(line.trim())) out.add(line.trim());
  return [...out];
}

/** Read what a drop holds right away: it is empty once the event is over. */
export function attachDrop(dt: DataTransfer): void {
  const paths = droppedPaths(dt);
  const files = [...dt.files];
  if (!paths.length) return void uploadFiles(files);
  // Paths first; the content is for those the extension's machine cannot read.
  void Promise.all(files.map(readUpload)).then((read) => {
    const content = read.filter((f): f is UploadedFile => !!f);
    send({ type: 'addPaths', paths, ...(content.length ? { files: content } : {}) });
  });
}

/* ------------------------------------------------------- opening one to see it */

/** An attached file to look at: `id` while it waits in the message box, else what the sent message says of it. */
export interface PreviewTarget {
  id?: string;
  name: string;
  path?: string;
}

type Listener = (t: PreviewTarget) => void;
let listener: Listener | undefined;

/** The preview over the message box (see `FilePreview.tsx`). */
export function onPreview(l: Listener): () => void {
  listener = l;
  return () => listener === l && (listener = undefined);
}

export function openPreview(t: PreviewTarget): void {
  if (listener) return listener(t);
  // A session that is only read has no message box, and no preview: the editor shows the file.
  if (t.path) send({ type: 'openFile', path: t.path });
}

export const previewKey = (t: PreviewTarget): string => t.id ?? `${store.state.sessionId}\n${t.path ?? t.name}`;
