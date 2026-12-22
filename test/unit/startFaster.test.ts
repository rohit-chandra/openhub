import { mkdtempSync, promises as fs, rmSync } from 'node:fs';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { startOpencodeServer } from '../../src/engines/opencode/server';
import { OpencodeV2 } from '../../src/engines/opencode/v2';
import { makeContext, sleep } from '../helpers/context';

const undo: (() => void | Promise<void>)[] = [];
afterEach(async () => {
  for (const f of undo.splice(0).reverse()) await f();
});

/** A program that answers `--version` and `serve` like opencode does, and writes down how it was run. */
async function fakeOpencode(dir: string): Promise<string> {
  const exe = path.join(dir, 'opencode');
  await fs.writeFile(
    exe,
    `#!${process.execPath}
const fs = require('fs'), http = require('http');
const v = fs.readFileSync(${JSON.stringify(path.join(dir, 'version'))}, 'utf8').trim();
fs.appendFileSync(${JSON.stringify(path.join(dir, 'runs'))}, process.argv[2] + '\\n');
if (process.argv[2] === '--version') { console.log(v); process.exit(0); }
const two = v.startsWith('2'), config = JSON.parse(process.env.OPENCODE_CONFIG_CONTENT || '{}');
if (two !== Array.isArray(config.permissions)) { console.error('bad config'); process.exit(1); }
const s = http.createServer((q, r) => {
  const p = q.url.split('?')[0], ok = two ? p === '/api/info' : p === '/global/health';
  r.writeHead(ok ? 200 : 404, { 'content-type': 'application/json' }); r.end(JSON.stringify(ok ? { version: v } : {}));
}).listen(0, '127.0.0.1', () => console.log('listening on http://127.0.0.1:' + s.address().port));
`,
    { mode: 0o755 },
  );
  return exe;
}

describe.skipIf(process.platform === 'win32')('the opencode version', () => {
  it('is asked once per executable, and again when the file or what it starts changed', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-ver-'));
    undo.push(() => rmSync(dir, { recursive: true, force: true }));
    const exe = await fakeOpencode(dir);
    const ctx = makeContext({ cwd: dir, safety: true, settings: { 'opencode.path': exe, 'git.aiAttribution': 'on' } });
    undo.push(() => ctx.cleanup());
    const runs = async (version: string) => {
      await fs.writeFile(path.join(dir, 'version'), version);
      await fs.writeFile(path.join(dir, 'runs'), '');
      const s = await startOpencodeServer(ctx, dir);
      s.stop();
      expect(s.version).toBe(version);
      return (await fs.readFile(path.join(dir, 'runs'), 'utf8')).trim().split('\n');
    };
    expect(await runs('1.19.6')).toEqual(['--version', 'serve']);
    expect(await runs('1.19.6')).toEqual(['serve']);
    // A shim: the same file starts another version now. It refuses the old rules, so it is asked and started again.
    expect(await runs('2.0.1')).toEqual(['serve', '--version', 'serve']);
    expect(await runs('2.0.1')).toEqual(['serve']);
    // Reinstalled: another modification time.
    await fs.utimes(exe, new Date(), new Date(Date.now() + 10_000));
    expect(await runs('2.0.1')).toEqual(['--version', 'serve']);
  });
});

describe('OpenCode 2 at start', () => {
  /** Its lists fill up in steps: the first model after `modelMs`, another provider every 300 ms until 1.5 s. */
  async function server(modelMs: number): Promise<OpencodeV2> {
    const began = Date.now();
    const s = http.createServer((req, res) => {
      const t = Date.now() - began;
      const steps = Math.min(5, Math.floor(t / 300));
      const p = new URL(req.url!, 'http://x').pathname;
      const providers = Array.from({ length: steps }, (_, i) => `p${i}`);
      const data = p === '/api/model' ? [...(t >= modelMs ? [{ id: 'mine', providerID: 'me' }] : []), ...providers.map((id) => ({ id: 'm', providerID: id }))] : p === '/api/integration' || p === '/api/provider' ? [{ id: 'me' }, ...providers.map((id) => ({ id }))] : undefined;
      res.writeHead(200, { 'content-type': 'application/json' });
      res.end(JSON.stringify(p === '/api/location' ? { directory: '/x' } : { data: data ?? [] }));
    });
    await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
    undo.push(() => new Promise<void>((r) => (s.closeAllConnections(), s.close(() => r()))));
    const log = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined };
    return new OpencodeV2({ baseUrl: `http://127.0.0.1:${(s.address() as AddressInfo).port}` }, true, () => undefined, log);
  }

  it('is ready with the chosen model, and still lists every provider', async () => {
    const v2 = await server(100);
    const at = Date.now();
    await v2.init({ providerId: 'me', modelId: 'mine' });
    expect(Date.now() - at).toBeLessThan(900);
    expect(v2.confirmed).toEqual({ providerId: 'me', modelId: 'mine' });
    expect((await v2.listProviders()).map((p) => p.id).sort()).toEqual(['me', 'p0', 'p1', 'p2', 'p3', 'p4']);
  });

  it('waits for the whole list without a chosen model, or when it is not there', async () => {
    const at = Date.now();
    const v2 = await server(0);
    await v2.init({ providerId: 'me', modelId: 'retired' });
    expect(Date.now() - at).toBeGreaterThan(1500);
    expect(v2.confirmed).toBeUndefined();
    await sleep(0);
  });
});
