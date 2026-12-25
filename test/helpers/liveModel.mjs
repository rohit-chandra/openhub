import http from 'node:http';

/**
 * Stands between an engine and a real model (Ollama): keeps every request, puts the real model's name
 * in it and passes the answer on as it comes. Extras that a small local model does not know (thinking,
 * reasoning effort) are left out.
 */
export function recordingProxy(target, model) {
  const log = [];
  const answers = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    let body = Buffer.concat(chunks);
    const path = req.url.replace(/\?.*/, '');
    if (/count_tokens$/.test(path)) return res.writeHead(200, { 'content-type': 'application/json' }).end('{"input_tokens":1000}');
    if (req.method === 'POST' && body.length) {
      try {
        const json = JSON.parse(body.toString('utf8'));
        log.push({ path, body: json });
        const forModel = { ...json, model };
        for (const extra of ['thinking', 'reasoning', 'reasoning_effort', 'output_config', 'context_management']) delete forModel[extra];
        body = Buffer.from(JSON.stringify(forModel));
      } catch {
        /* not JSON */
      }
    }
    const headers = { ...req.headers, host: new URL(target).host };
    delete headers['content-length'];
    delete headers['content-encoding'];
    const up = http.request(target + req.url, { method: req.method, headers: { ...headers, ...(body.length ? { 'content-length': body.length } : {}) } }, (r) => {
      const entry = { path, status: r.statusCode, text: '' };
      answers.push(entry);
      res.writeHead(r.statusCode, r.headers);
      r.on('data', (d) => (entry.text += d.toString('utf8')));
      r.pipe(res);
    });
    up.on('error', (e) => (res.headersSent || res.writeHead(502), res.end(String(e))));
    res.on('close', () => up.destroy());
    up.end(body);
  });
  server.requestTimeout = 0;
  return {
    log,
    answers,
    listen: () => new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server.address().port))),
    close: () => new Promise((resolve) => (server.closeAllConnections(), server.close(() => resolve()))),
  };
}
