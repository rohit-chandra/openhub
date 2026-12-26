import type { EditPreview } from './types';

/** The two sides of an edit that has not been made yet. `partly`: only the lines around it, where the file has changed since. */
export interface EditSides {
  before: string;
  after: string;
  partly?: boolean;
}

interface Hunk {
  at: number;
  before: string[];
  after: string[];
}

function hunksOf(diff: string): Hunk[] {
  const out: Hunk[] = [];
  let h: Hunk | undefined;
  for (const line of diff.split('\n')) {
    const head = /^@@ -(\d+)(?:,(\d+))? \+\d+(?:,\d+)? @@/.exec(line);
    if (head) {
      // A hunk without old lines (`-0,0`, `-7,0`) goes in after the line it names.
      out.push((h = { at: head[2] === '0' ? Number(head[1]) : Number(head[1]) - 1, before: [], after: [] }));
      continue;
    }
    if (!h || line.startsWith('\\')) continue;
    // A new file of a diff that holds several.
    if (/^(diff --git |Index: )/.test(line)) h = undefined;
    else if (line.startsWith('-')) h.before.push(line.slice(1));
    else if (line.startsWith('+')) h.after.push(line.slice(1));
    else if (line.startsWith(' ')) {
      h.before.push(line.slice(1));
      h.after.push(line.slice(1));
    }
  }
  return out;
}

const sameAt = (lines: string[], at: number, want: string[]) => want.every((w, i) => lines[at + i] === w);

/** What a file is now and what it would be after `edit`. `current` is undefined for a file that does not exist. */
export function editSides(edit: EditPreview, current: string | undefined): EditSides {
  if (edit.content !== undefined) return { before: current ?? '', after: edit.content };
  const eol = current?.includes('\r\n') ? '\r\n' : '\n';
  const text = (current ?? '').replace(/\r\n/g, '\n');
  if (edit.replace) {
    let after = text;
    let found = true;
    for (const { from, to, all } of edit.replace) {
      const a = from.replace(/\r\n/g, '\n');
      const b = to.replace(/\r\n/g, '\n');
      if (a === '') after = after === '' ? b : after;
      else if (!after.includes(a)) found = false;
      else after = all ? after.split(a).join(b) : after.replace(a, () => b);
    }
    if (found) return { before: current ?? '', after: after.replace(/\n/g, eol) };
    return { before: edit.replace.map((r) => r.from).join('\n\n'), after: edit.replace.map((r) => r.to).join('\n\n'), partly: true };
  }
  const hunks = hunksOf(edit.diff ?? '');
  const lines = text.split('\n');
  let moved = 0;
  let fits = true;
  for (const h of hunks) {
    const at = h.at + moved;
    if (!sameAt(lines, at, h.before)) {
      fits = false;
      break;
    }
    lines.splice(at, h.before.length, ...h.after);
    moved += h.after.length - h.before.length;
  }
  if (fits) return { before: current ?? '', after: lines.join(eol) };
  return { before: hunks.map((h) => h.before.join('\n')).join('\n\n'), after: hunks.map((h) => h.after.join('\n')).join('\n\n'), partly: true };
}
