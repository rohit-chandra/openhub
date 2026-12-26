import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { UsageLedger } from '../../src/core/usageLedger';
import { OpencodeEngine } from '../../src/engines/opencode/engine';
import { ChatController } from '../../src/ui/controller';
import type { Mock } from '../helpers/backgroundRigs';
import { MemoryStore, findBin, makeContext } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { makeOpencodeV2Project } from '../helpers/opencodeProject';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/** OpenCode 2.6.7 can ask Claude for the titles of its thinking only (`thinking.display: "titles"`): what the chat gets from the real CLI. */
const bin = process.env.OPENCODE2_BIN ? await findBin('opencode2', 'OPENCODE2_BIN') : undefined;

describe.skipIf(!bin)('thinking titles with OpenCode 2 (real CLI)', () => {
  let mock: Mock;
  let project: ReturnType<typeof makeOpencodeV2Project>;
  let ctx: TestContext;
  let engine: OpencodeEngine;
  let host: FakeHost;
  let chat: ChatController;
  beforeAll(async () => {
    mock = createMockLlm() as Mock;
    const port = await mock.listen();
    project = makeOpencodeV2Project(port);
    const file = path.join(project.dir, 'opencode.json');
    const own = JSON.parse(readFileSync(file, 'utf8')) as { providers: object };
    writeFileSync(file, JSON.stringify({ ...own, model: 'claude/claude-opus-5-6', providers: { ...own.providers, claude: { name: 'Claude', package: '@opencode/ai/providers/anthropic', settings: { baseURL: `http://127.0.0.1:${port}/v1`, apiKey: 'sk-mock', thinking: { type: 'adaptive', display: 'titles' } }, models: { 'claude-opus-5-6': { name: 'Claude Opus 5.6' } } } } }));
    ctx = makeContext({ cwd: project.dir, env: project.env, settings: { 'opencode.path': bin, defaultEngine: 'opencode' } });
    engine = new OpencodeEngine(ctx);
    host = new FakeHost(ctx);
    chat = new ChatController(new Map([['opencode', engine]]), new UsageLedger(new MemoryStore()), host);
    await chat.handleMessage({ type: 'ready' });
    await chat.activate();
    await chat.handleMessage({ type: 'setModel', model: { providerId: 'claude', modelId: 'claude-opus-5-6' } });
    await host.until((v) => !v.loading && v.model?.modelId === 'claude-opus-5-6', 60_000, 'the model');
  }, 120_000);
  afterAll(async () => {
    chat?.dispose();
    await engine?.dispose();
    await mock?.close();
    project?.cleanup();
    ctx?.cleanup();
  }, 60_000);

  const thoughts = () => host.view!.messages.flatMap((m) => m.parts).filter((p) => p.type === 'reasoning').map((p) => p.text);

  it('are one thought, a line for each title, while they arrive and after the chat was opened again', async () => {
    await chat.handleMessage({ type: 'send', text: 'Where does the limit go? [[think]]' });
    await host.until((v) => v.activity === 'idle' && v.messages.some((m) => m.role === 'assistant' && m.completedAt), 90_000, 'the reply');
    const asked = mock.log.map((l) => l.body as { thinking?: { display?: string } }).find((b) => b.thinking);
    expect(asked?.thinking?.display).toBe('titles');
    const lines = ['Reading the refund rules.', 'Comparing the two limits.', 'Choosing where the check goes.'];
    expect(thoughts().map((t) => t.trim().split('\n'))).toEqual([lines]);
    const id = host.view!.sessionId!;
    await chat.newSession();
    await chat.openSession(id);
    await host.until((v) => v.messages.length > 0, 30_000, 'the chat');
    expect(thoughts().map((t) => t.trim().split('\n'))).toEqual([lines]);
  }, 150_000);
});
