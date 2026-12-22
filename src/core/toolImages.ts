import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, unlinkSync, utimesSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import type { ToolImage } from '../shared/types';

/** Bytes of one picture; a larger one is left out, and the step says so in its output. */
export const MAX_TOOL_IMAGE_BYTES = 8 * 1024 * 1024;
/** Pictures kept of one tool call. */
export const MAX_TOOL_IMAGES = 8;
const MAX_FOLDER_BYTES = 300 * 1024 * 1024;
const KEEP_MS = 60 * 86_400_000;

const EXT: Record<ToolImage['mime'], string> = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp' };
const ID = /^[0-9a-f]{40}\.(png|jpg|gif|webp)$/;

/** What the bytes are, whatever the tool called them. Only pictures a browser draws and that cannot hold a script. */
export function sniffImage(buf: Uint8Array): ToolImage['mime'] | undefined {
  const at = (i: number, ...bytes: number[]) => bytes.every((b, k) => buf[i + k] === b);
  if (at(0, 0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a)) return 'image/png';
  if (at(0, 0xff, 0xd8, 0xff)) return 'image/jpeg';
  if (at(0, 0x47, 0x49, 0x46, 0x38)) return 'image/gif';
  if (at(0, 0x52, 0x49, 0x46, 0x46) && at(8, 0x57, 0x45, 0x42, 0x50)) return 'image/webp';
  return undefined;
}

/**
 * The pictures tools and engines returned, each in a file of its own named after its content.
 *
 * A message holds only a picture's id, type and size (`ToolPart.images`): pictures are large, and
 * messages travel to the chat view and into the saved sessions again and again. The chat view
 * asks for the bytes of the ones it shows (`toolImage`). Nothing is ever fetched: only bytes that
 * came with a tool's result, or a file on this computer that the engine wrote itself, get in.
 *
 * One store for the whole extension: the engines' mapping functions are plain functions without a
 * context, and the names are content hashes, so there is nothing to mix up.
 */
export class ToolImages {
  private dir: string | undefined;

  /** Where the pictures are kept. Old ones are removed: they are a convenience, not a record. */
  configure(storageDir: string | undefined): void {
    this.dir = storageDir ? path.join(storageDir, 'tool-images') : undefined;
    this.prune();
  }

  keep(bytes: Uint8Array): ToolImage | undefined {
    const mime = sniffImage(bytes);
    if (!this.dir || !mime || bytes.length > MAX_TOOL_IMAGE_BYTES) return undefined;
    const id = `${createHash('sha256').update(bytes).digest('hex').slice(0, 40)}.${EXT[mime]}`;
    const file = path.join(this.dir, id);
    try {
      if (existsSync(file)) utimesSync(file, new Date(), new Date());
      else {
        mkdirSync(this.dir, { recursive: true });
        writeFileSync(file, bytes, { mode: 0o600 });
      }
      return { id, mime, bytes: bytes.length };
    } catch {
      return undefined;
    }
  }

  /** A picture as base64 or as a `data:` URL. A web address is not a picture we have: it is left alone. */
  keepBase64(data: unknown): ToolImage | undefined {
    if (typeof data !== 'string' || data.length > MAX_TOOL_IMAGE_BYTES * 1.4) return undefined;
    const m = /^data:image\/[\w.+-]+;base64,/i.exec(data);
    if (!m && /^[a-z][\w+.-]*:/i.test(data)) return undefined;
    return this.keep(Buffer.from(m ? data.slice(m[0].length) : data, 'base64'));
  }

  /** The pictures among the content blocks of a tool's result, in any of the shapes the engines use. */
  fromContent(content: unknown): ToolImage[] | undefined {
    if (!Array.isArray(content)) return undefined;
    const out: ToolImage[] = [];
    for (const b of content as Record<string, unknown>[]) {
      if (out.length >= MAX_TOOL_IMAGES || !b || typeof b !== 'object') continue;
      const source = b.source as { type?: string; data?: unknown } | undefined;
      const resource = b.resource as { blob?: unknown; mimeType?: string } | undefined;
      // MCP: {type:'image', data}. Anthropic: {type:'image', source:{type:'base64', data}}. An MCP resource: {resource:{blob}}. opencode: {url|uri:'data:…'}.
      const data = b.type === 'image' ? (b.data ?? (source?.type === 'base64' ? source.data : undefined)) : resource?.mimeType?.startsWith('image/') ? resource.blob : [b.url, b.uri].find((u) => typeof u === 'string' && /^data:image\//i.test(u));
      const kept = this.keepBase64(data);
      if (kept && !out.some((i) => i.id === kept.id)) out.push(kept);
    }
    return out.length ? out : undefined;
  }

  /** A picture's bytes; undefined when it is not kept (any more). */
  read(id: unknown): Buffer | undefined {
    if (!this.dir || typeof id !== 'string' || !ID.test(id)) return undefined;
    try {
      return readFileSync(path.join(this.dir, id));
    } catch {
      return undefined;
    }
  }

  dataUrl(id: unknown): string | undefined {
    const bytes = this.read(id);
    const mime = bytes && sniffImage(bytes);
    return mime ? `data:${mime};base64,${bytes.toString('base64')}` : undefined;
  }

  private prune(): void {
    if (!this.dir) return;
    try {
      const files = readdirSync(this.dir)
        .filter((f) => ID.test(f))
        .map((f) => ({ f: path.join(this.dir!, f), st: statSync(path.join(this.dir!, f)) }))
        .sort((a, b) => b.st.mtimeMs - a.st.mtimeMs);
      let total = 0;
      for (const { f, st } of files) if ((total += st.size) > MAX_FOLDER_BYTES || Date.now() - st.mtimeMs > KEEP_MS) unlinkSync(f);
    } catch {
      /* no folder yet, or a file in use: next time */
    }
  }
}

export const toolImages = new ToolImages();

/**
 * The pictures Codex made in a turn. `codex exec` does not report them; Codex writes each one to
 * `$CODEX_HOME/generated_images/<thread>/`, so the files that appeared there since the turn began
 * are the ones it made.
 */
export function codexGeneratedImages(codexHome: string, threadId: string | undefined, since: number): ToolImage[] {
  if (!threadId || !/^[\w-]+$/.test(threadId)) return [];
  const dir = path.join(codexHome, 'generated_images', threadId);
  try {
    return readdirSync(dir)
      .filter((f) => /\.(png|jpe?g|webp|gif)$/i.test(f))
      .map((f) => ({ f: path.join(dir, f), st: statSync(path.join(dir, f)) }))
      .filter(({ st }) => st.isFile() && st.mtimeMs >= since && st.size <= MAX_TOOL_IMAGE_BYTES)
      .sort((a, b) => a.st.mtimeMs - b.st.mtimeMs)
      .slice(0, MAX_TOOL_IMAGES)
      .map(({ f }) => toolImages.keep(readFileSync(f)))
      .filter((i): i is ToolImage => !!i);
  } catch {
    return [];
  }
}
