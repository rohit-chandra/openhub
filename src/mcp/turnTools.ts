import type { McpTool } from './manager';

/** A server that is switched on but gave no tools to this reply. */
export interface MissingServer {
  name: string;
  /** Still starting; otherwise it failed. */
  starting: boolean;
  error?: string;
}

/**
 * The MCP tools one reply works with. It starts with those of the servers that were ready, and
 * takes in the others' as they come up, between two requests of the reply. Tools are only ever
 * added: one that goes away in the middle answers "not connected" when it is called.
 */
export class TurnTools {
  private byName: Map<string, McpTool>;
  private waiting: Set<string>;

  constructor(
    tools: McpTool[],
    private readonly now: () => McpTool[],
    readonly missing: MissingServer[],
  ) {
    this.byName = new Map(tools.map((t) => [t.name, t]));
    this.waiting = new Set(missing.map((m) => m.name));
  }

  get list(): McpTool[] {
    return [...this.byName.values()];
  }

  get(name: string): McpTool | undefined {
    return this.byName.get(name);
  }

  /** Take in the tools of the servers this reply went on without. Returns the servers that are here now. */
  refresh(): string[] {
    if (this.waiting.size === 0) return [];
    const came = new Set<string>();
    for (const t of this.now()) {
      if (!this.waiting.has(t.server) || t.builtin) continue;
      this.byName.set(t.name, t);
      came.add(t.server);
    }
    for (const name of came) this.waiting.delete(name);
    return [...came];
  }
}

/**
 * Which missing servers a conversation has been told about, so a server that stays broken is one
 * notice per conversation and not one per message. A server that worked again and fails later is
 * told again.
 */
export class MissingNotices {
  private told = new Map<string, Map<string, boolean>>();

  /** What to say with this reply, or undefined when there is nothing new. */
  text(sessionId: string, missing: MissingServer[]): string | undefined {
    const before = this.told.get(sessionId) ?? new Map<string, boolean>();
    this.told.set(sessionId, new Map(missing.map((m) => [m.name, m.starting])));
    const fresh = missing.filter((m) => before.get(m.name) !== m.starting);
    const starting = fresh.filter((m) => m.starting).map((m) => m.name);
    const failed = fresh.filter((m) => !m.starting);
    const lines: string[] = [];
    if (starting.length) lines.push(`${named(starting)} still starting, so this reply begins without ${starting.length === 1 ? 'its' : 'their'} tools. They are added as soon as ${starting.length === 1 ? 'it is' : 'the servers are'} ready.`);
    if (failed.length) lines.push(`${named(failed.map((m) => m.name))} not available, so ${failed.length === 1 ? 'its' : 'their'} tools are missing here${failed.length === 1 && failed[0].error ? ` (${failed[0].error})` : ''}. See /mcp.`);
    return lines.length ? lines.join(' ') : undefined;
  }
}

function named(names: string[]): string {
  const quoted = names.map((n) => `"${n}"`);
  const list = quoted.length > 1 ? `${quoted.slice(0, -1).join(', ')} and ${quoted[quoted.length - 1]}` : quoted[0];
  return names.length === 1 ? `The MCP server ${list} is` : `The MCP servers ${list} are`;
}
