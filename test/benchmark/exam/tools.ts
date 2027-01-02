import http from 'node:http';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';

/** A tool of a task. Throwing gives the model an error. */
export interface ExamTool {
  name: string;
  description: string;
  /** Its arguments, all of them text and all needed: what each one is. */
  args: Record<string, string>;
  run(args: Record<string, string>): string;
}
export interface ToolCall {
  name: string;
  args: Record<string, string>;
  result: string;
  failed: boolean;
}

/** The task's tools as an MCP server on this computer (streamable HTTP), which every engine can be given by its address. */
export async function toolServer(tools: ExamTool[]): Promise<{ url: string; calls: ToolCall[]; close(): Promise<void> }> {
  const calls: ToolCall[] = [];
  const call = (name: string, raw: Record<string, unknown>) => {
    const tool = tools.find((t) => t.name === name);
    // Numbers come as numbers from some models and as text from others.
    const args = Object.fromEntries(Object.entries(raw).map(([k, v]) => [k, typeof v === 'string' ? v : JSON.stringify(v)]));
    let result: string;
    let failed = false;
    try {
      if (!tool) throw new Error(`There is no tool ${name}.`);
      const missing = Object.keys(tool.args).filter((k) => args[k] === undefined);
      if (missing.length) throw new Error(`Missing: ${missing.join(', ')}.`);
      result = tool.run(args);
    } catch (err) {
      result = err instanceof Error ? err.message : String(err);
      failed = true;
    }
    calls.push({ name, args, result, failed });
    return { content: [{ type: 'text', text: result }], isError: failed };
  };
  const answer = (method: string, params: Record<string, unknown>): unknown => {
    switch (method) {
      case 'initialize':
        return { protocolVersion: params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'exam', version: '1.0.0' } };
      case 'tools/list':
        return { tools: tools.map((t) => ({ name: t.name, description: t.description, inputSchema: { type: 'object', properties: Object.fromEntries(Object.entries(t.args).map(([k, description]) => [k, { type: 'string', description }])), required: Object.keys(t.args) } })) };
      case 'tools/call':
        return call(String(params.name), (params.arguments ?? {}) as Record<string, unknown>);
      case 'ping':
        return {};
      default:
        return undefined;
    }
  };
  const server = http.createServer((req, res) => {
    // No stream of its own and no session to end: the spec allows both.
    if (req.method !== 'POST') return void res.writeHead(405).end();
    let text = '';
    req.on('data', (d) => (text += d));
    req.on('end', () => {
      const m = JSON.parse(text) as { id?: number | string; method: string; params?: Record<string, unknown> };
      if (m.id === undefined) return void res.writeHead(202).end();
      const result = answer(m.method, m.params ?? {});
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: m.id, ...(result === undefined ? { error: { code: -32601, message: 'Method not found' } } : { result }) }));
    });
  });
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  return { url: `http://127.0.0.1:${(server.address() as AddressInfo).port}/mcp`, calls, close: () => new Promise((r) => (server.closeAllConnections(), server.close(() => r()))) };
}
