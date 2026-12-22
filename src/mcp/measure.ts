import type { Logger } from '../core/engine';
import { roughTokens } from '../shared/shell';
import { McpManager } from './manager';
import type { McpServerConfig, McpTool } from './manager';

/** How large a server's tools are in a request, about. */
export interface ServerSize {
  tools: number;
  /** Every tool with its description and parameters. */
  full: number;
  /** The tools' names and what the server says about itself: all Claude Code sends until a tool is needed. */
  names: number;
}

/** The size of tools as an engine sends them: name, description and parameters, as JSON. */
export function toolsSize(server: string, tools: readonly McpTool[], instructions = ''): ServerSize {
  return {
    tools: tools.length,
    full: roughTokens(JSON.stringify(tools.map((t) => ({ name: t.name, description: t.description, input_schema: t.inputSchema })))),
    names: roughTokens(tools.map((t) => `mcp__${server}__${t.tool}`).join('\n') + instructions),
  };
}

/**
 * Start each server the way its engine would, ask for its tools, and stop it again. No tool is
 * called. Servers that do not start (or want a sign-in) are in `failed`, with the reason.
 */
export async function measureServers(
  configs: Record<string, McpServerConfig>,
  host: { log: Logger; cwd(): string | undefined; cleanEnv?(env: Record<string, string>, explicit: string[]): NodeJS.ProcessEnv },
): Promise<{ sizes: Record<string, ServerSize>; failed: Record<string, string> }> {
  const manager = new McpManager({ ...host, readConfig: () => Object.fromEntries(Object.entries(configs).map(([k, v]) => [k, { ...v, enabled: true }])), writeEnabled: async () => undefined });
  const sizes: Record<string, ServerSize> = {};
  const failed: Record<string, string> = {};
  try {
    await manager.sync();
    const tools = manager.connectedTools();
    for (const s of manager.list()) {
      if (s.status === 'connected') sizes[s.name] = toolsSize(s.name, tools.filter((t) => t.server === s.name), manager.instructionsOf(s.name));
      else failed[s.name] = s.error ?? 'It could not be reached.';
    }
  } finally {
    await manager.dispose();
  }
  return { sizes, failed };
}
