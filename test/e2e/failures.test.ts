import { mkdtempSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { afterAll, afterEach, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { certificateVariable } from '../../src/shared/failure';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import type { Mock } from '../helpers/backgroundRigs';
import { MemoryStore } from '../helpers/context';
import { EVERY_ENGINE } from '../helpers/everyEngine';
import { FakeHost } from '../helpers/fakeHost';
import { testCertificate } from '../helpers/testCertificate';
import { removeDir } from '../helpers/removeDir.mjs';

/**
 * What the chat says when a reply fails for a reason the user can do something about, with each
 * engine's real CLI. The model's server answers as OpenAI and Anthropic do, or sends the CLI on to
 * an https server whose certificate comes from an authority nobody trusts, as a company proxy does.
 */
const tls = testCertificate();
/** The authority as a file, because the variables name one. */
const caDir = mkdtempSync(path.join(os.tmpdir(), 'ochub-ca-'));
const caFile = path.join(caDir, 'ca.pem');
writeFileSync(caFile, tls.ca);
afterAll(() => removeDir(caDir));
type Way = 'model' | 'access' | 'certificate';
const closers: (() => Promise<unknown> | void)[] = [];
afterEach(async () => {
  for (const c of closers.splice(0).reverse()) await c();
}, 60_000);

const listen = async (s: http.Server | https.Server): Promise<number> => {
  await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
  closers.push(() => (s.closeAllConnections(), void s.close()));
  return (s.address() as AddressInfo).port;
};

async function chatWith(e: (typeof EVERY_ENGINE)[number], way: Way, env: NodeJS.ProcessEnv = {}) {
  let reached = 0;
  const securePort = await listen(https.createServer({ key: tls.key, cert: tls.cert }, (_req, res) => (reached++, res.writeHead(400, { 'content-type': 'application/json' }).end('{"error":{"message":"reached","type":"invalid_request_error"}}'))));
  const port = await listen(
    http.createServer((req, res) => {
      req.resume();
      if (req.method !== 'POST') return void res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: e.id === 'grok' ? [{ id: 'mock-small', object: 'model' }] : [] }));
      if (way === 'certificate') return void res.writeHead(307, { location: `https://127.0.0.1:${securePort}${req.url}` }).end();
      const [status, openai, type, anthropic] = way === 'model' ? ([404, 'The model `gpt-9` does not exist or you do not have access to it.', 'not_found_error', 'model: claude-x-9'] as const) : ([403, 'Project `proj_1` does not have access to model `gpt-9`', 'permission_error', 'Your API key does not have permission to use the specified resource.'] as const);
      const body = /messages/.test(req.url!) ? { type: 'error', error: { type, message: anthropic } } : { error: { message: openai, type: 'invalid_request_error', param: null, code: 'model_not_found' } };
      res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify(body));
    }),
  );
  // The variables are there before the CLI starts, as when VS Code was started with them.
  const before = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  const r = await e.make(undefined as unknown as Mock, port).finally(() => {
    for (const [k, v] of Object.entries(before)) if (v === undefined) delete process.env[k]; else process.env[k] = v;
  });
  closers.push(() => r.close());
  // The rigs keep this computer's own CODEX_ variables out, and with them the one tested here.
  if (r.ctx.env) Object.assign(r.ctx.env, env);
  Object.assign(r.ctx.settings, { defaultEngine: e.id });
  const host = new FakeHost(r.ctx);
  const chat = new ChatController(new Map<EngineId, Engine>([[e.id, r.engine]]), new UsageLedger(new MemoryStore()), host);
  closers.push(() => chat.dispose());
  await chat.handleMessage({ type: 'ready' });
  await chat.activate();
  await chat.handleMessage({ type: 'setModel', model: r.model });
  await host.until((v) => !v.loading && !!v.model, 60_000, 'a model');
  await chat.handleMessage({ type: 'send', text: 'hello' });
  const texts = () => host.view!.messages.filter((m) => m.role === 'assistant').flatMap((m) => m.parts).flatMap((p) => (p.type === 'text' || p.type === 'notice' ? [p.text] : []));
  const error = async () => {
    await host.until((v) => v.activity === 'idle' && v.messages.some((m) => m.error), 90_000, 'the reply to fail');
    return host.view!.messages.map((m) => m.error).filter(Boolean).pop()!;
  };
  return { host, chat, texts, error, reached: () => reached };
}

for (const e of EVERY_ENGINE)
  describe.skipIf(!e.bin)(`a reply that fails says why: ${e.name}`, () => {
    it.each<Way>(['model', 'access'])('the account cannot use the model (%s)', async (way) => {
      const t = await chatWith(e, way);
      const said = await t.error();
      if (e.id === 'claude-code') expect(said).toMatch(way === 'model' ? /issue with the selected model .* may not have access to it/ : /does not have permission/);
      else {
        expect(said).toMatch(/^You cannot use this model here\. .*Choose another model\. \(.*gpt-9.*\)$/);
        expect(said).not.toMatch(/API key for this provider|\.\./);
      }
      // Once: the error, not the same words as an answer above it.
      expect(t.texts().join('\n')).not.toMatch(/issue with the selected model|permission|gpt-9/);
    }, 150_000);

    it('the certificate is not trusted', async () => {
      const t = await chatWith(e, 'certificate');
      if (e.id === 'codex') {
        // Codex never gives up by itself, and names no cause.
        await t.host.until((v) => v.activity === 'retry' && /^Codex: Reconnecting/.test(v.activityDetail ?? ''), 60_000, 'the state "retry"');
        await t.host.until(() => t.texts().some((x) => x.includes('CODEX_CA_CERTIFICATE')), 90_000, 'the reason');
        await t.chat.handleMessage({ type: 'abort' });
        await t.host.until((v) => v.activity === 'idle', 30_000, 'the stop');
        expect(t.texts().filter((x) => x.includes('CODEX_CA_CERTIFICATE'))).toHaveLength(1);
      } else {
        const said = await t.error();
        expect(said).toMatch(e.id === 'claude-code' ? /certificate verification failed/ : /^This computer does not trust the certificate/);
        expect(said).toContain('NODE_EXTRA_CA_CERTS');
        // Advice for a program OpenHub does not use.
        expect(said).not.toContain('opencode service');
        expect(t.texts().join('\n')).not.toContain('certificate');
      }
      expect(t.reached()).toBe(0);
    }, 200_000);

    // OpenHub itself is the program that connects for Direct BYOK, and Node reads the variable only when it starts.
    it.skipIf(e.id === 'direct')('the advice works: with the variable it names, the server is reached', async () => {
      const t = await chatWith(e, 'certificate', { [certificateVariable(e.id)]: caFile });
      await t.host.until(() => t.reached() > 0, 90_000, 'the server to be reached');
    }, 150_000);
  });
