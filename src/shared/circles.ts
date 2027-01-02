import { stepCommand, stepKind, stepTarget } from './steps';
import type { ChatMessage, ToolPart } from './types';

/**
 * Notices an agent that goes in circles: the same command failing again and again, or one file
 * edited over and over while commands keep failing. It only reads the steps the engine reported.
 * Pure; no `vscode`, no Node.
 */
export interface Circle {
  /** The same trouble keeps its key, so it is told once. */
  key: string;
  title: string;
  detail: string;
  /** The command that failed last, and what it printed. */
  command?: string;
  output?: string;
}

const SAME_FAILURES = 3;
const SAME_FILE_EDITS = 6;

/** Whether a finished command failed, by what the engine says or what the output ends with. */
export function commandFailed(p: ToolPart): boolean {
  if (p.status === 'error') return !/declined|not allowed|denied|rejected|interrupted|aborted|rule stopped this/i.test(p.error ?? '');
  if (p.status !== 'completed') return false;
  if (p.exitCode !== undefined) return p.exitCode !== 0;
  const out = p.output ?? '';
  const code = /(?:^|\n)\s*(?:exit(?:ed)?(?: with)?(?: code)?|<exit_code>|process exited with code)[:\s]*(\d+)/i.exec(out.slice(0, 300)) ?? /(?:exit(?:ed)?(?: with)?(?: code)?|<exit_code>|command exited with code)[:\s]*(\d+)[^\n]*\s*$/i.exec(out.slice(-300));
  return !!code && Number(code[1]) !== 0;
}

/** Codex names a command with the shell it runs in: `/bin/bash -lc 'npm test'`, `"C:\\…\\pwsh.exe" -Command 'npm test'`. */
export function withoutShell(c: string): string {
  const m = /^(?:"[^"]*"|\S+?)(?<=[\\/]?(?:(?:ba|z|da|k)?sh|pwsh|powershell)(?:\.exe)?"?)(?: -No\w+)* (?:-l?c|-Command) (['"]?)([^]+)\1$/i.exec(c.trim());
  return m && (!m[1] || !m[2].includes(m[1])) ? m[2] : c;
}

export const sameCommand = (c: string): string =>
  withoutShell(c)
    .replace(/^\s*cd\s+[^&;]+(?:&&|;)\s*/, '')
    .replace(/\s*2>&1/g, '')
    .replace(/\s*\|\s*(?:tail|head|grep|cat)\b.*$/s, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Commands that look rather than do: they fail for harmless reasons (nothing found). */
export const LOOKING = /^(?:grep|rg|ls|cat|find|which|where|test|\[|head|tail|sed -n|git (?:status|diff|log|show|grep))\b/;

const clip = (t: string, n: number): string => (t.length > n ? `${t.slice(0, n - 1)}…` : t);

/** The trouble in the turn's steps, latest first; undefined when there is none. `folder` shortens paths. */
export function goingInCircles(turn: readonly ChatMessage[], folder?: string): Circle | undefined {
  const steps = turn.flatMap((m) => m.parts.filter((p): p is ToolPart => p.type === 'tool' && !p.sub && !p.parentCallId));
  const failures = new Map<string, number>();
  let edits = new Map<string, number>();
  let failedBetween = 0;
  let found: Circle | undefined;
  let last: Pick<Circle, 'command' | 'output'> = {};
  for (const p of steps) {
    const kind = stepKind(p.tool);
    if (kind === 'run') {
      const command = sameCommand(stepCommand(p.input) ?? p.title ?? '');
      if (!command || LOOKING.test(command)) continue;
      if (commandFailed(p)) {
        const n = (failures.get(command) ?? 0) + 1;
        failures.set(command, n);
        failedBetween++;
        last = { command, output: p.output || p.error };
        if (n >= SAME_FAILURES) found = { key: `run:${command}`, title: `Same command failed ${n} times`, detail: clip(command, 120) };
      } else if (p.status === 'completed') {
        // It works now: what went before is behind it.
        failures.delete(command);
        if (found?.key === `run:${command}`) found = undefined;
        edits = new Map();
        failedBetween = 0;
      }
    } else if (kind === 'edit' && p.status === 'completed') {
      const file = stepTarget(p, 'edit', folder).text;
      if (!file) continue;
      const n = (edits.get(file) ?? 0) + 1;
      edits.set(file, n);
      if (n >= SAME_FILE_EDITS && failedBetween >= 2 && !found) found = { key: `edit:${file}`, title: `Same file edited ${n} times`, detail: clip(file, 120) };
    }
  }
  return found && { ...found, ...last };
}

export const CIRCLES_ADVICE = 'Stop repeating this. Before another fix, question your first idea: say in two or three sentences what you assumed, what the results show, and which other causes are possible. Check the most likely one by reading or measuring, then go on. If you need something only the user knows, ask.';

export const DISCUSS_MESSAGE = 'Stop here and do not change any files yet. Tell me briefly: what you tried, what each attempt showed, what you now think the cause is, and two different ways forward. Then wait for my answer.';
