// A remote MCP server behind OAuth 2.1 (discovery, dynamic registration, PKCE), with one tool, `whoami`.
// `GET /authorize` approves at once, so following the sign-in address is what a user does in the browser.
// `end()` ends every sign-in, as a server does after a while: the refresh token is refused too.
import http from 'node:http';
import { createHash, randomUUID } from 'node:crypto';

export function createOauthMcp() {
  const codes = new Map(), tokens = new Set(); const o = { tokens, calls: [], registered: 0, noRefresh: false, end: () => { tokens.clear(); o.noRefresh = true; }, close: () => new Promise((r) => { srv.closeAllConnections(); srv.close(r); }), listen: () => new Promise((r) => srv.listen(0, '127.0.0.1', () => r(`http://127.0.0.1:${srv.address().port}/mcp`))) };
  const srv = http.createServer(async (req, res) => {
    let body = ''; for await (const c of req) body += c;
    const base = `http://127.0.0.1:${srv.address().port}`; const u = new URL(req.url, base);
    const j = (s, b, h = {}) => { res.writeHead(s, { 'content-type': 'application/json', ...h }); res.end(b === undefined ? '' : JSON.stringify(b)); };
    o.calls.push(`${req.method} ${u.pathname}`);
    if (u.pathname.startsWith('/.well-known/oauth-protected-resource')) return j(200, { resource: `${base}/mcp`, authorization_servers: [base] });
    if (u.pathname.startsWith('/.well-known/oauth-authorization-server') || u.pathname.startsWith('/.well-known/openid')) return j(200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/register`, response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'] });
    if (u.pathname === '/register') o.registered++;
    if (u.pathname === '/register') return j(201, { ...JSON.parse(body), client_id: 'client-1' });
    if (u.pathname === '/authorize') { const code = randomUUID(); codes.set(code, u.searchParams.get('code_challenge')); const r = new URL(u.searchParams.get('redirect_uri')); r.searchParams.set('code', code); if (u.searchParams.get('state')) r.searchParams.set('state', u.searchParams.get('state')); r.searchParams.set('iss', base); res.writeHead(302, { location: r.href }); return res.end(); }
    if (u.pathname === '/token') { const f = new URLSearchParams(body); if (f.get('grant_type') === 'authorization_code') { const ch = codes.get(f.get('code')); if (!ch || createHash('sha256').update(f.get('code_verifier') ?? '').digest('base64url') !== ch) return j(400, { error: 'invalid_grant' }); codes.delete(f.get('code')); o.noRefresh = false; } else if (o.noRefresh) return j(400, { error: 'invalid_grant' }); const t = randomUUID(); tokens.add(t); return j(200, { access_token: t, token_type: 'Bearer', expires_in: 3600, refresh_token: 'r1' }); }
    if (u.pathname === '/mcp') {
      const t = (req.headers.authorization ?? '').replace('Bearer ', '');
      if (!tokens.has(t)) return j(401, { error: 'invalid_token' }, { 'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource/mcp"` });
      if (req.method !== 'POST') return j(405, {});
      const m = JSON.parse(body); if (m.id === undefined) { res.writeHead(202); return res.end(); }
      const ok = (result) => j(200, { jsonrpc: '2.0', id: m.id, result });
      if (m.method === 'initialize') return ok({ protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: 'oauth-mcp', version: '1' } });
      if (m.method === 'tools/list') return ok({ tools: [{ name: 'whoami', description: 'Who is signed in', inputSchema: { type: 'object', properties: {} } }] });
      if (m.method === 'tools/call') return ok({ content: [{ type: 'text', text: 'signed-in-user' }] });
      if (m.method === 'ping') return ok({});
      return j(200, { jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
    }
    j(404, {});
  });
  return o;
}
