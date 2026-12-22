/**
 * "What is slowing my replies": what an engine sends before the first word of a new chat. The
 * types, and the arithmetic of what is known, estimated and not known. Pure; no `vscode`, no Node.
 */
import type { EngineId } from './types';

/** What is turned off for one project and engine. Kept by OpenHub; no config file of the user's is changed. */
export interface ProjectOff {
  /** MCP servers, by name. */
  mcp: string[];
  /** The installed skills are not listed to the agent. */
  skills: boolean;
}
export const NOTHING_OFF: ProjectOff = { mcp: [], skills: false };

/** When a switch takes effect: with the next message, or in the next new chat. */
export type SwitchTiming = 'next' | 'new';

/** What an engine really lets OpenHub turn off for a project (`Engine.projectSwitches`). */
export interface ProjectSwitches {
  mcp?: SwitchTiming;
  skills?: SwitchTiming;
  /** Why something cannot be turned off here, in a sentence. */
  why?: string;
}

export type PromptPartKind = 'mcp' | 'file' | 'skills' | 'engine';

export interface PromptPart {
  /** `mcp:github`, `file:/work/AGENTS.md`, `skills`, `engine`. */
  id: string;
  kind: PromptPartKind;
  name: string;
  /** "61 tools", "this project", "names only". */
  detail?: string;
  /** About how many tokens it adds; undefined when that is not known. */
  tokens?: number;
  /** A sentence on how the size came about, or why it is not known. */
  note?: string;
  /** Turned off for this project now. */
  off?: boolean;
  /** There is a switch, and when it takes effect. Absent: OpenHub cannot turn it off for this engine. */
  timing?: SwitchTiming;
  /** A file to open. */
  path?: string;
}

/** The size of the first request of a chat, as the provider counted it. */
export interface FirstRequest {
  /** Tokens the model read, without the user's own message (which is an estimate, so this is "about"). */
  tokens: number;
  at: number;
  /** What was off when it was sent. */
  off: ProjectOff;
  model?: string;
}

export interface PromptSizeView {
  engine: EngineId;
  parts: PromptPart[];
  /** Reading files, or asking the servers for their tools. */
  busy?: 'files' | 'servers';
  /** MCP servers whose size is not known yet and can be asked for. */
  measurable: string[];
  first?: FirstRequest;
  /** Why some things have no switch. */
  why?: string;
}

/** Above this a first request is offered for a look: several times what an engine needs by itself. */
export const LARGE_FIRST_REQUEST = 50_000;

/** `github` of `mcp:github`. */
export const partName = (id: string): string => id.slice(id.indexOf(':') + 1);

/** Tokens of everything that is on and known, and whether something that is on is not known. */
export function sumParts(parts: readonly PromptPart[]): { tokens: number; unknown: number } {
  const on = parts.filter((p) => !p.off);
  return { tokens: on.reduce((n, p) => n + (p.tokens ?? 0), 0), unknown: on.filter((p) => p.tokens === undefined).length };
}

/**
 * The engine's own part (its instructions and tools): no engine says it, so it is what is left of
 * the last first request once everything known is taken off. Undefined without such a request,
 * and when something that was in it is not known, or the estimates add up to more than it held.
 */
export function engineTokens(parts: readonly PromptPart[], first: FirstRequest | undefined): number | undefined {
  if (!first) return undefined;
  let rest = first.tokens;
  for (const p of parts) {
    if (p.kind === 'engine') continue;
    if (p.kind === 'mcp' && first.off.mcp.includes(p.name)) continue;
    if (p.kind === 'skills' && first.off.skills) continue;
    if (p.tokens === undefined) return undefined;
    rest -= p.tokens;
  }
  return rest > 0 ? rest : undefined;
}

/** `118k`, `2.4k`, `350`: sizes here are estimates, so they are never shown to the token. */
export function shortTokens(n: number): string {
  if (n >= 10_000) return `${Math.round(n / 1000)}k`;
  if (n >= 1000) return `${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return String(Math.round(n));
}

export function projectOff(raw: unknown): ProjectOff {
  const r = (raw && typeof raw === 'object' ? raw : {}) as { mcp?: unknown; skills?: unknown };
  return { mcp: Array.isArray(r.mcp) ? [...new Set(r.mcp.filter((x): x is string => typeof x === 'string' && !!x))].sort() : [], skills: r.skills === true };
}
