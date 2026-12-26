/**
 * OpenHub's own tools for agents, served to every engine: Claude Code, Codex and opencode through
 * the local tool server (`src/vault/server.ts`), Direct BYOK and Copilot in this process. The
 * descriptions go out with every chat, so they are short. Pure; no `vscode`, no Node.
 */
export const CODE_SEARCH_TOOL = 'openhub_code_search';
export const RENAME_TOOL = 'openhub_rename';
export const LOOK_TOOL = 'openhub_look_at_app';
export const APP_TOOL = 'openhub_app';

export const AGENT_TOOLS = [
  {
    name: CODE_SEARCH_TOOL,
    description: "Ask the editor's language server where a symbol is defined or used. More exact than a text search and cheaper than reading files. Lines count from 1.",
    inputSchema: {
      type: 'object',
      properties: {
        find: { type: 'string', enum: ['definition', 'uses'] },
        symbol: { type: 'string' },
        file: { type: 'string', description: 'A file that contains the symbol, if known' },
        line: { type: 'integer', description: 'Its line in that file, if known' },
      },
      required: ['find', 'symbol'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: RENAME_TOOL,
    description: 'Rename a symbol everywhere in the project with the editor\'s language server, and save the files. Prefer this over editing each use.',
    inputSchema: {
      type: 'object',
      properties: {
        symbol: { type: 'string' },
        new_name: { type: 'string' },
        file: { type: 'string', description: 'A file that contains the symbol' },
        line: { type: 'integer', description: 'Its line in that file, if known' },
      },
      required: ['symbol', 'new_name', 'file'],
    },
  },
  {
    name: LOOK_TOOL,
    description: 'Open the running web app in a separate browser window without the user\'s sign-ins, and get a picture, the browser errors and where the elements are. Use it after changing how a page looks or works. The app must be running already; local addresses only.',
    inputSchema: {
      type: 'object',
      properties: {
        url: { type: 'string', description: 'For example http://localhost:5173/login' },
        width: { type: 'integer', description: 'Window width, 1280 by default; 390 for a phone' },
        height: { type: 'integer' },
      },
      required: ['url'],
    },
    annotations: { readOnlyHint: true },
  },
  {
    name: APP_TOOL,
    description: 'OpenHub, the chat app the user is in: find or set its settings (also "model" and "effort"), open a panel, remember a rule for later chats, forget one. Only when the user asks for it. The user confirms what matters.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['find', 'set', 'open', 'remember', 'forget'] },
        what: { type: 'string', description: 'Setting, panel, or the rule in plain words' },
        value: { type: 'string', description: 'For set: the new value' },
      },
      required: ['action'],
    },
  },
] as const;

export type AgentTool = (typeof AGENT_TOOLS)[number]['name'];
export const isAgentTool = (name: string): name is AgentTool => AGENT_TOOLS.some((t) => t.name === name);

/** The tool's own name, whatever the engine puts before it. */
export function agentToolOf(tool: string): AgentTool | undefined {
  return AGENT_TOOLS.find((t) => tool.endsWith(t.name))?.name;
}
