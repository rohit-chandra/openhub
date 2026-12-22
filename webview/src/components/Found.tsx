import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { RESULTS_PREVIEW, fileRead, isFileSearch, pageFetched, resultsLine, searchResults } from '../../../src/shared/searchResults';
import type { FileRead, SearchResults } from '../../../src/shared/searchResults';
import { shortPath } from '../../../src/shared/steps';
import type { StepKind } from '../../../src/shared/steps';
import type { ToolPart } from '../../../src/shared/types';
import { send, store } from '../store';
import '../styles/found.css';

export type Found = { search: SearchResults } | { read: FileRead } | { page: string };

/** What an opened step can show as links; undefined when its output is not recognised for certain. */
export function foundIn(part: ToolPart, kind: StepKind): Found | undefined {
  if (kind === 'search' || (kind === 'mcp' && isFileSearch(part.tool))) {
    const search = searchResults(part);
    return search && { search };
  }
  if (kind === 'read') {
    const read = fileRead(part);
    return read && { read };
  }
  if (kind === 'web') {
    const page = pageFetched(part);
    return page ? { page } : undefined;
  }
  return undefined;
}

/** A tool's path as one the editor can open: a session in a worktree writes its paths from there. */
function fullPath(path: string): string {
  const { engine, sessionId, worktrees } = store.state;
  if (/^([\\/~]|[A-Za-z]:[\\/])/.test(path)) return path;
  const own = worktrees.list.find((w) => w.engine === engine && w.sessionId === sessionId)?.path;
  return own ? `${own.replace(/[\\/]+$/, '')}/${path.replace(/^\.\//, '')}` : path;
}

function FileLink({ path, line, tip }: { path: string; line?: number; tip?: string }) {
  const place = line ? `${path}:${line}` : path;
  return (
    <button
      type="button"
      class="found-link"
      title={tip ? `${place}\n${tip.length > 300 ? `${tip.slice(0, 299)}…` : tip}` : place}
      onClick={(e) => send({ type: 'openFile', path: `${fullPath(path)}${line ? `#L${line}` : ''}`, ...(e.ctrlKey || e.metaKey ? { to: 'side' as const } : {}) })}
    >
      {shortPath(path, store.state.folder)}
    </button>
  );
}

/**
 * An opened search, read or fetch: each thing it found is a link to the place itself. The tool's
 * input and output stay one click away under Raw (`children`).
 */
export function FoundView({ found, children }: { found: Found; children: () => ComponentChildren }) {
  const [raw, setRaw] = useState(false);
  const [all, setAll] = useState(false);
  const hits = 'search' in found ? found.search.hits : [];
  const shown = all ? hits : hits.slice(0, RESULTS_PREVIEW);
  return (
    <div class="found">
      {'search' in found && shown.length > 0 && (
        <ul class="found-list">
          {shown.map((h, i) => (
            <li key={i}>
              <FileLink path={h.path} line={h.line} tip={h.text} />
              {h.line !== undefined && <span class="found-line"> line {h.line}</span>}
              {h.count !== undefined && <span class="found-line"> {h.count === 1 ? '1 match' : `${h.count.toLocaleString()} matches`}</span>}
            </li>
          ))}
        </ul>
      )}
      {'read' in found && (
        <div class="found-one">
          <FileLink path={found.read.path} line={found.read.from} />
          {found.read.from !== undefined && <span class="found-line"> {found.read.to === found.read.from ? `line ${found.read.from}` : `lines ${found.read.from} to ${found.read.to}`}</span>}
        </div>
      )}
      {'page' in found && (
        <div class="found-one">
          <button type="button" class="found-link" title="Open in your browser" onClick={() => send({ type: 'openExternal', url: found.page })}>
            {found.page}
          </button>
        </div>
      )}
      <div class="found-foot">
        {'search' in found && <span>{resultsLine(found.search)}</span>}
        {hits.length > shown.length && (
          <button type="button" class="found-more" onClick={() => setAll(true)}>
            Show all
          </button>
        )}
        <button type="button" class="found-raw" aria-expanded={raw} title="The tool's input and output as they are" onClick={() => setRaw(!raw)}>
          Raw
        </button>
      </div>
      {raw && children()}
    </div>
  );
}
