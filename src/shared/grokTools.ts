/**
 * Grok's tool calls and results in the chat's own words, for the engine and for the check of what
 * agents read. The shapes are those of Grok 1.0.122. Pure: no `vscode`, no Node.
 */
export const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});
export const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
export const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);

/** Grok's tools by the names the chat, the command guard and the secret check know. */
const TOOLS: Record<string, string> = { run_terminal_command: 'bash', read_file: 'read', search_replace: 'edit', list_dir: 'list', spawn_subagent: 'agent', todo_write: 'todowrite' };

/** A tool call's name and input as OpenHub names them. A call to an MCP server is the server's tool, not Grok's `use_tool`. */
export function grokTool(name: string, rawInput: unknown): { tool: string; input: Record<string, unknown> } {
  const { variant: _variant, ...input } = obj(rawInput);
  if (name === 'use_tool') {
    const full = str(input.tool_name);
    const at = full?.indexOf('__') ?? -1;
    if (full) return { tool: at > 0 ? `mcp__${full.slice(0, at)}__${full.slice(at + 2)}` : full, input: obj(input.tool_input) };
  }
  if (name === 'read_file' && str(input.target_file)) return { tool: 'read', input: { file_path: input.target_file, ...input } };
  return { tool: TOOLS[name] ?? name, input };
}

/** What a tool gave back, as text. */
export function grokOutput(content: unknown, rawOutput: unknown): string {
  const raw = obj(rawOutput);
  const text = (Array.isArray(content) ? content : []).map((c) => str(obj(obj(c).content).text) ?? '').filter(Boolean).join('\n');
  if (text) return text;
  if (raw.type === 'MCP') {
    const out = obj(raw.output);
    const v = Object.values(out)[0];
    return typeof v === 'string' ? v : v === undefined ? '' : JSON.stringify(v, null, 2);
  }
  return str(raw.output_for_prompt) ?? str(raw.text) ?? str(raw.message) ?? '';
}

/** A result as the model reads it, for the secret check: the same text, in one string. */
export function grokResultText(response: unknown): unknown {
  const r = obj(response);
  const file = obj(r.FileContent);
  return str(r.output_for_prompt) ?? str(file.content) ?? str(r.text) ?? withoutBytes(response);
}
/** The bytes of an output stand beside its text: they would say what the text no longer does. */
function withoutBytes(v: unknown): unknown {
  if (Array.isArray(v)) return v.length > 3 && v.every((x) => typeof x === 'number') ? [] : v.map(withoutBytes);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, withoutBytes(x)]));
  return v;
}
