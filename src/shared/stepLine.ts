import { APP_TOOL, agentToolOf } from './agentTools';
import { shortPath, stepCommand, stepKind, stepLabel, stepTarget } from './steps';
import type { StepKind } from './steps';
import { testRunner } from './testRuns';
import type { StepWords } from './turnStatus';
import type { Part, ToolPart } from './types';

/**
 * The step a reply is taking right now, in plain words, for the line above the message box:
 * "Running tests", "Editing login.test.ts, 2 changes", "Reading files, 6 files so far".
 *
 * It says what the engine reported and counts what has happened. It never guesses how much is
 * left, so there is no percentage and no bar.
 *
 * This file must stay free of `vscode` and Node imports.
 */

const INSTALL = /(^|\s)((npm|pnpm|yarn|bun)\s+(i|ci|install|add)|(pip3?|uv|poetry|cargo|gem|brew|apt|apt-get|dnf|composer|bundle)\s+(pip\s+)?(install|add|sync))(\s|$)|(^|\s)(go\s+(get|mod\s+download)|dotnet\s+restore)(\s|$)/;
const BUILD = /(^|\s)((npm|pnpm|yarn|bun)\s+(run\s+)?build(:\S+)?|(cargo|go|dotnet|docker|swift)\s+build|(make|ninja|msbuild)|cmake\s+--build|vite\s+build)(\s|$)/;

/** The turn's calls of this kind, this one included, by the main agent alone. */
const callsOf = (turn: readonly Part[], kind: StepKind): ToolPart[] => turn.filter((p): p is ToolPart => p.type === 'tool' && !p.sub && !p.parentCallId && stepKind(p.tool) === kind);

const oneLine = (text: string, max = 60): string => {
  const line = text.replace(/\s+/g, ' ').trim();
  return line.length > max ? `${line.slice(0, max - 1)}…` : line;
};
const fileName = (path: string): string => shortPath(path).split('/').pop() || path;

export function stepLine(part: ToolPart, turn: readonly Part[], folder?: string): StepWords {
  if (part.sub) return { text: 'Running an agent', detail: oneLine(part.sub.description || part.title || part.sub.type || '') || undefined };
  const kind = stepKind(part.tool);
  const target = stepTarget(part, kind, folder);
  switch (kind) {
    case 'run': {
      const command = stepCommand(part.input) ?? target.text;
      if (!command) return { text: `Running ${stepLabel(part.tool)}` };
      const text = testRunner(command) ? 'Running tests' : INSTALL.test(command) ? 'Installing packages' : BUILD.test(command) ? 'Building' : 'Running';
      return { text, code: oneLine(command) };
    }
    case 'edit': {
      if (!target.text) return { text: 'Editing' };
      const changes = callsOf(turn, 'edit').filter((p) => stepTarget(p, 'edit', folder).full === target.full && p.status !== 'error').length;
      return { text: 'Editing', code: fileName(target.full), detail: changes > 1 ? `${changes} changes` : undefined };
    }
    case 'read': {
      const files = new Set(callsOf(turn, 'read').map((p) => stepTarget(p, 'read', folder).full)).size;
      if (files > 1) return { text: 'Reading files', detail: `${files} files so far` };
      return target.text ? { text: 'Reading', code: fileName(target.full) } : { text: 'Reading files' };
    }
    case 'search':
      return { text: 'Searching the project', code: target.text ? oneLine(target.text, 40) : undefined };
    case 'web':
      if (agentToolOf(part.tool)) return { text: 'Looking at your app', code: target.text ? oneLine(target.text, 40) : undefined };
      if (/openhub_request$/.test(part.tool)) return { text: 'Using a saved secret', code: target.text ? oneLine(target.text, 40) : undefined };
      return /search/i.test(part.tool) ? { text: 'Searching the web' } : { text: 'Reading a web page', code: target.text ? oneLine(target.text, 40) : undefined };
    case 'todo':
      return { text: 'Updating the to-do list' };
    default:
      if (agentToolOf(part.tool) === APP_TOOL) return { text: 'Asking OpenHub' };
      return { text: `Running ${stepLabel(part.tool)}` };
  }
}
