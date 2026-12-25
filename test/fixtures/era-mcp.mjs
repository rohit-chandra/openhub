#!/usr/bin/env node
// An MCP server that starts slowly and speaks both protocols, as Serena 2.1 does (Python SDK 2.2): the
// first question decides which one a connection has, and `initialize` is refused once `server/discover`
// was answered. OpenCode 2 asks `server/discover` first and falls back to `initialize` on the same
// connection when the answer takes long, so both wait here together. Messages as logged from Serena.
import readline from 'node:readline';

const held = [];
let up = false, era;
const send = (m) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const TOOLS = [{ name: 'echo', description: 'Echo', inputSchema: { type: 'object', properties: {} } }];
const NEW = { cacheScope: 'private', resultType: 'complete', ttlMs: 0, _meta: { 'io.modelcontextprotocol/serverInfo': { name: 'era', version: '1' } } };
function on(m) {
  if (m.id === undefined) return;
  era ??= m.method === 'initialize' ? 'old' : 'new';
  if (m.method === 'server/discover') return send({ id: m.id, result: { ...NEW, capabilities: { tools: {} }, supportedVersions: ['2026-07-28'] } });
  if (m.method === 'initialize') return era === 'old' ? send({ id: m.id, result: { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'era', version: '1' } } }) : send({ id: m.id, error: { code: -32022, message: 'connection is serving the 2026-07-28 protocol; the initialize handshake is not accepted', data: { supported: ['2026-07-28'], requested: m.params.protocolVersion } } });
  if (m.method === 'tools/list') return send({ id: m.id, result: { ...(era === 'new' ? NEW : {}), tools: TOOLS } });
  if (m.method === 'ping') return send({ id: m.id, result: {} });
  send({ id: m.id, error: { code: -32601, message: 'Method not found' } });
}
readline.createInterface({ input: process.stdin }).on('line', (l) => (up ? on(JSON.parse(l)) : held.push(l))).on('close', () => process.exit());
setTimeout(() => ((up = true), held.splice(0).forEach((l) => on(JSON.parse(l)))), Number(process.argv[2] ?? 0));
