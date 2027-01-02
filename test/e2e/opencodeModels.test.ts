import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { findBin, makeContext, sleep } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { makeOpencodeProject } from '../helpers/opencodeProject';

/**
 * A model that comes out while opencode runs. The catalogue is a small one of our own in the place of
 * models.dev; the CLI and its server are the real ones.
 */
const bin = await findBin('opencode', 'OPENCODE_BIN');

describe.skipIf(!bin)('new models in a running opencode (real `opencode serve`)', () => {
  const released: Record<string, string> = { 'gpt-6.3': '2026-12-01' };
  const model = (id: string, release_date: string) => ({ id, name: id, release_date, attachment: false, reasoning: false, temperature: true, tool_call: true, limit: { context: 1000, output: 100 }, cost: { input: 1, output: 1 }, modalities: { input: ['text'], output: ['text'] }, options: {} });
  const catalogue = createServer((_req, res) => {
    res.setHeader('content-type', 'application/json');
    res.end(JSON.stringify({ shop: { id: 'shop', name: 'Shop', env: ['SHOP_ENABLED'], npm: '@ai-sdk/openai-compatible', api: 'http://127.0.0.1:9/v1', models: Object.fromEntries(Object.entries(released).map(([id, day]) => [id, model(id, day)])) } }));
  });
  let engine: OpencodeEngine;
  let ctx: TestContext;
  let project: ReturnType<typeof makeOpencodeProject>;
  const list = async () => (await engine.listProviders()).find((p) => p.id === 'shop')?.models.map((m) => m.modelId).sort() ?? [];
  const server = () => (engine as unknown as { server?: object }).server;

  beforeAll(async () => {
    await new Promise<void>((r) => catalogue.listen(0, '127.0.0.1', r));
    project = makeOpencodeProject(9);
    const { OPENCODE_DISABLE_MODELS_FETCH: _off, ...env } = project.env;
    ctx = makeContext({ cwd: project.dir, env: { ...env, SHOP_ENABLED: 'yes', OPENCODE_MODELS_URL: `http://127.0.0.1:${(catalogue.address() as AddressInfo).port}` }, settings: { 'opencode.path': bin } });
    engine = new OpencodeEngine(ctx);
    await engine.start();
  }, 120_000);
  afterAll(async () => {
    await engine?.dispose();
    await sleep(300);
    catalogue.close();
    project?.cleanup();
    ctx?.cleanup();
  }, 60_000);

  it('a model released since the start is listed after the next look at the models, and nothing restarts without one', async () => {
    expect(await list()).toEqual(['gpt-6.3']);
    const first = server();
    // A moment after the start there is nothing to ask.
    engine.refreshModels();
    engine.modelRecheckMs = 0;
    engine.refreshModels();
    await sleep(6000);
    expect(server()).toBe(first);

    released['gpt-7'] = '2027-01-01';
    engine.refreshModels();
    for (let i = 0; i < 150 && (server() === first || engine.status().state !== 'ready'); i++) await sleep(200);
    expect(await list()).toEqual(['gpt-6.3', 'gpt-7']);

    // Once is enough.
    const second = server();
    engine.refreshModels();
    await sleep(6000);
    expect(server()).toBe(second);
  }, 90_000);
});
