import { writeFileSync } from 'node:fs';
import type { ServerResponse } from 'node:http';
import * as path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DirectEngine } from '../../src/engines/direct/engine';
import { forgetFills } from '../../src/engines/direct/kept';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { McpManager } from '../../src/mcp/manager';
import type { McpServerConfig } from '../../src/mcp/manager';
import { makeContext, record } from '../helpers/context';
import type { TestContext } from '../helpers/context';
import { events, lines, pieces, refuse, say, scriptedLlm, toolPiece } from '../helpers/scriptedLlm';

/** What providers do wrong, and what they want back: the real engine and a real MCP server against a provider that plays a script. */
describe('Direct BYOK engine against a provider that stumbles', () => {
  let llm: Awaited<ReturnType<typeof scriptedLlm>>;
  let ctx: TestContext;
  let mcp: McpManager;
  let engine: DirectEngine;

  beforeAll(async () => {
    llm = await scriptedLlm();
    ctx = makeContext({
      cwd: process.cwd(),
      settings: {
        approvals: 'auto',
        providers: [
          { id: 'oai', name: 'Acme', type: 'openai-compatible', baseUrl: `${llm.url}/v1`, models: ['m', 'other'] },
          { id: 'ant', name: 'Mock Anthropic', type: 'anthropic', baseUrl: llm.url, models: ['claude-m'] },
          { id: 'silent', name: 'Silent', type: 'openai-compatible', baseUrl: `${llm.url}/silent/v1`, keyless: true, models: ['m'] },
          { id: 'ollama', name: 'Ollama', type: 'openai-compatible', baseUrl: `${llm.url}/v1`, keyless: true, models: ['local'] },
        ],
        'localModels.contextLength': { 'ollama/local': 4096 },
      },
    });
    writeFileSync(path.join(ctx.dir, 'big.txt'), `FIRST LINE\n${'some output of a long command\n'.repeat(900)}LAST LINE`);
    const servers: Record<string, McpServerConfig> = { mock: { command: process.execPath, args: [path.resolve('test/fixtures/mock-mcp.mjs')], env: { MOCK_MCP_ROOT: ctx.dir }, readOnlyWithoutAsking: true } };
    ctx.settings['mcp.servers'] = servers;
    for (const id of ['oai', 'ant']) await ctx.secrets.set(secretKeyFor(id), 'k');
    mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => servers, writeEnabled: async () => undefined });
    engine = new DirectEngine(ctx, mcp);
    await engine.start();
    engine.onEvent((e) => e.type === 'permission.asked' && void engine.replyPermission(e.request.sessionId, e.request.id, 'once'));
  });
  afterAll(async () => {
    await engine.dispose();
    await mcp.dispose();
    await llm.close();
    ctx.cleanup();
  });
  beforeEach(() => {
    llm.script.length = 0;
    llm.got.length = 0;
    forgetFills();
  });

  const open = async (providerId = 'oai', modelId = 'm') => {
    const session = await engine.createSession();
    const rec = record(engine);
    const send = async (text: string, model = { providerId, modelId }) => {
      await engine.sendPrompt(session.id, { text, attachments: [], model });
      await rec.waitIdle(session.id, 30_000);
      return rec.messages(session.id).at(-1)!;
    };
    return { session, rec, send };
  };
  const tools = (m: { parts: { type: string }[] }) => m.parts.filter((p) => p.type === 'tool') as unknown as { tool: string; status: string; output?: string; error?: string; input: unknown }[];
  const texts = (m: { parts: { type: string }[] }) => (m.parts.filter((p) => p.type === 'text') as unknown as { text: string }[]).map((p) => p.text).join('');

  describe('a tool call that arrives broken', () => {
    it('is not run, and the model sends it again', async () => {
      llm.script.push(pieces([toolPiece('mock__add', '{"a": 2, "b":')], 'tool_calls'), pieces([toolPiece('mock__add', '{"a": 2, "b": 3}')], 'tool_calls'), say('It is 5.'));
      const { send } = await open();
      const reply = await send('add them');
      expect(tools(reply).map((t) => [t.status, t.output ?? t.error])).toEqual([
        ['error', 'Not run: the call arrived incomplete. The model was asked to send it again.'],
        ['completed', '5'],
      ]);
      expect(texts(reply)).toBe('It is 5.');
      expect(reply.error).toBeUndefined();
      // The model was told, and what it is sent back is JSON a provider takes.
      const second = llm.got[1].body.messages;
      expect(second.at(-1)).toMatchObject({ role: 'tool', content: expect.stringContaining('NOT run') });
      expect((second.at(-2)!.tool_calls as { function: { arguments: string } }[])[0].function.arguments).toBe('{}');
    });

    it('is not run either when the connection breaks inside it, or before its first argument', async () => {
      for (const args of ['{"a": 2, "b', '']) {
        llm.script.push(pieces([{ content: 'Let me add. ' }, toolPiece('mock__add', args)], 'tool_calls', false), pieces([toolPiece('mock__add', '{"a": 4, "b": 3}')], 'tool_calls'), say('It is 7.'));
        const { send } = await open();
        const reply = await send('add them');
        expect(tools(reply).map((t) => t.status)).toEqual(['error', 'completed']);
        expect(texts(reply)).toBe('Let me add. It is 7.');
        expect(reply.cutBy).toBeUndefined();
      }
    });

    it('runs the whole calls of the same answer, with a tool that takes nothing', async () => {
      llm.script.push(pieces([toolPiece('mock__add', '{"a": 1, "b": 1}'), toolPiece('mock__add', '[1, 2]', {}, 1), toolPiece('mock__nothing', '', {}, 2)], 'tool_calls'), say('Done.'));
      const { send } = await open();
      const reply = await send('add them');
      expect(tools(reply).map((t) => t.output ?? t.error)).toEqual(['2', expect.stringMatching(/^Not run/), 'Unknown tool "mock__nothing".']);
    });

    it('ends the reply after three in a row', async () => {
      for (let i = 0; i < 5; i++) llm.script.push(pieces([toolPiece('mock__add', '{"a":')], 'tool_calls'));
      const { send } = await open();
      const reply = await send('add them');
      expect(reply.error).toMatch(/incomplete tool calls three times in a row/);
      expect(llm.got).toHaveLength(3);
    });

    it('of Claude and Ollama is treated alike', async () => {
      let n = 0;
      const call = (json: string) => [
        { type: 'message_start', message: { usage: { input_tokens: 5 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'tool_use', id: `toolu_${++n}`, name: 'mock__add', input: {} } },
        { type: 'content_block_delta', index: 0, delta: { type: 'input_json_delta', partial_json: json } },
      ];
      const end = (reason: string) => [{ type: 'message_delta', delta: { stop_reason: reason }, usage: { output_tokens: 3 } }, { type: 'message_stop' }];
      llm.script.push(events(call('{"a": 2,'), false), events([...call('{"a": 2, "b": 2}'), ...end('tool_use')]), events([{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Four.' } }, ...end('end_turn')]));
      const claude = await open('ant', 'claude-m');
      const a = await claude.send('add them');
      expect(tools(a).map((t) => t.output ?? t.status)).toEqual(['error', '4']);
      expect(texts(a)).toBe('Four.');

      const tool = (args: unknown) => ({ message: { tool_calls: [{ function: { name: 'mock__add', arguments: args } }] } });
      llm.script.push(lines([tool('{"a": 1'), { done: true }]), lines([tool({ a: 1, b: 2 }), { done: true }]), lines([{ message: { content: 'Three.' } }, { done: true, done_reason: 'stop' }]));
      const local = await open('ollama', 'local');
      const b = await local.send('add them');
      expect(llm.got.at(-1)!.path).toBe('/api/chat');
      expect(tools(b).map((t) => t.output ?? t.status)).toEqual(['error', '3']);
      expect(b.cutBy).toBeUndefined();
    });
  });

  describe('a reply that is cut off', () => {
    it('says by whom, and a whole one does not', async () => {
      llm.script.push(pieces([{ content: 'The first half' }], 'stop', false), say('and the rest.'));
      const { send } = await open();
      const cut = await send('tell me');
      expect(texts(cut)).toBe('The first half');
      expect(cut).toMatchObject({ cutBy: 'Acme' });
      expect(cut.error).toBeUndefined();
      // What had arrived is part of the conversation the next message goes on from.
      expect((await send('Continue')).cutBy).toBeUndefined();
      expect(llm.got[1].body.messages.slice(-2)).toEqual([{ role: 'assistant', content: 'The first half' }, { role: 'user', content: 'Continue' }]);
    });

    it('is noticed when a gateway closes the line politely, but not at a server that never says it is done', async () => {
      const quiet = (res: ServerResponse) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.end('data: {"choices":[{"index":0,"delta":{"content":"Half"}}]}\n\n');
      };
      llm.script.push(say('whole'), quiet, quiet);
      const known = await open();
      await known.send('a');
      expect((await known.send('b')).cutBy).toBe('Acme');
      const never = await open('silent');
      expect((await never.send('a')).cutBy).toBeUndefined();
    });

    it('is noticed with Claude and Ollama too', async () => {
      llm.script.push(events([{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'Half' } }], false));
      expect((await (await open('ant', 'claude-m')).send('tell me')).cutBy).toBe('Mock Anthropic');
      llm.script.push(lines([{ message: { content: 'Half' } }], false));
      expect((await (await open('ollama', 'local')).send('tell me')).cutBy).toBe('Ollama');
    });

    it('is not said of one the user stopped', async () => {
      llm.script.push((res) => {
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        res.write('data: {"choices":[{"index":0,"delta":{"content":"Half"}}]}\n\n');
      });
      const { session, rec } = await open();
      await engine.sendPrompt(session.id, { text: 'tell me', attachments: [], model: { providerId: 'oai', modelId: 'm' } });
      await expect.poll(() => texts(rec.messages(session.id).at(-1)!)).toBe('Half');
      const idle = rec.waitIdle(session.id);
      await engine.abort(session.id);
      await idle;
      expect(rec.messages(session.id).at(-1)!.cutBy).toBeUndefined();
    });
  });

  describe('a provider that is busy', () => {
    it('is asked again when it says, and the chat says so meanwhile', async () => {
      llm.script.push(refuse(429, 'Rate limit reached', { 'retry-after': '2' }), refuse(529, 'Overloaded'), say('Here I am.'));
      const { session, rec, send } = await open();
      const reply = await send('hello');
      expect(texts(reply)).toBe('Here I am.');
      expect(reply.error).toBeUndefined();
      expect(llm.got).toHaveLength(3);
      expect(llm.got[1].at - llm.got[0].at).toBeGreaterThanOrEqual(1950);
      const said = rec.events.flatMap((e) => (e.type === 'session.status' && e.sessionId === session.id ? [e.detail ?? e.activity] : []));
      expect(said).toEqual(['busy', 'Acme is busy, trying again', 'busy', 'Acme is busy, trying again', 'busy', 'idle']);
      // Each message once: what was refused is not in the conversation twice.
      expect(llm.got[2].body.messages.filter((m) => m.role === 'user')).toHaveLength(1);
    }, 20_000);

    it('is asked twice more at most, and the last answer is the error', async () => {
      for (let i = 0; i < 5; i++) llm.script.push(refuse(503, `down ${i}`, { 'retry-after': '0' }));
      const { send } = await open();
      expect((await send('hello')).error).toMatch(/\(503\): down 2/);
      expect(llm.got).toHaveLength(3);
    }, 20_000);

    it('is not asked again when waiting does not help', async () => {
      for (const answer of [refuse(429, 'You exceeded your current quota (insufficient_quota)'), refuse(429, 'Slow down', { 'retry-after': '3600' }), refuse(401, 'Wrong key'), refuse(500, 'Broken')]) {
        llm.got.length = 0;
        llm.script.push(answer);
        const { send } = await open();
        expect((await send('hello')).error).toBeTruthy();
        expect(llm.got).toHaveLength(1);
      }
    });

    it('a connection that drops before the first word is tried again, one that drops later is not', async () => {
      llm.script.push((res) => void res.destroy(), pieces([], 'stop', false), say('Now.'));
      const { send } = await open();
      expect(texts(await send('hello'))).toBe('Now.');
      expect(llm.got).toHaveLength(3);
    }, 20_000);

    it('stops waiting when the user presses Stop', async () => {
      llm.script.push(refuse(503, 'down', { 'retry-after': '20' }), say('never'));
      const { session, rec } = await open();
      const idle = rec.waitIdle(session.id);
      await engine.sendPrompt(session.id, { text: 'hello', attachments: [], model: { providerId: 'oai', modelId: 'm' } });
      await rec.waitFor('session.status', (e) => e.activity === 'retry');
      const at = Date.now();
      await engine.abort(session.id);
      await idle;
      expect(Date.now() - at).toBeLessThan(2000);
      expect(llm.got).toHaveLength(1);
    });
  });

  describe('what a model wrote for itself', () => {
    it('DeepSeek and Kimi get their thinking back with a tool call, another model does not', async () => {
      llm.script.push(pieces([{ reasoning_content: 'I should ' }, { reasoning_content: 'add.' }, toolPiece('mock__add', '{"a":1,"b":2}')], 'tool_calls'), say('3'), say('ok'), say('ok'));
      const { send } = await open();
      await send('add them');
      const step = (i: number) => llm.got[i].body.messages.find((m) => m.tool_calls)!;
      expect(step(1)).toMatchObject({ role: 'assistant', reasoning_content: 'I should add.' });
      await send('and now?');
      expect(step(2).reasoning_content).toBe('I should add.');
      // A finished answer without tools needs none.
      expect(llm.got[2].body.messages.filter((m) => 'reasoning_content' in m)).toHaveLength(1);
      await send('and now?', { providerId: 'oai', modelId: 'other' });
      expect(step(3)).not.toHaveProperty('reasoning_content');
    });

    it('a model that wants thinking it did not write gets the field empty, and one that refuses it does without', async () => {
      llm.script.push(pieces([toolPiece('mock__add', '{"a":1,"b":2}')], 'tool_calls'), refuse(400, 'The reasoning_content in the thinking mode must be passed back to the API.'), say('3'), say('ok'));
      const a = await open();
      expect(texts(await a.send('add them'))).toBe('3');
      const step = (i: number) => llm.got[i].body.messages.find((m) => m.tool_calls)!;
      expect(step(2).reasoning_content).toBe('');
      await a.send('again');
      expect(llm.got).toHaveLength(4); // learned: not refused first again

      forgetFills();
      llm.got.length = 0;
      llm.script.push(pieces([{ reasoning_content: 'Hm.' }, toolPiece('mock__add', '{"a":1,"b":2}')], 'tool_calls'), refuse(400, 'property reasoning_content is unsupported'), say('3'));
      expect(texts(await (await open()).send('add them'))).toBe('3');
      expect(step(1).reasoning_content).toBe('Hm.');
      expect(step(2)).not.toHaveProperty('reasoning_content');
    });

    it('Gemini gets the signature of each call back, also for several calls of one index', async () => {
      const sign = (s: string) => ({ extra_content: { google: { thought_signature: s } } });
      const two = { tool_calls: [{ index: 0, id: 'g1', type: 'function', function: { name: 'mock__add', arguments: '{"a":1,"b":2}' }, ...sign('SIG-1') }] };
      const three = { tool_calls: [{ index: 0, id: 'g2', type: 'function', function: { name: 'mock__add', arguments: '{"a":5,"b":5}' } }] };
      llm.script.push(pieces([two, three], 'tool_calls'), say('3 and 10'), refuse(400, 'Function call is missing a thought_signature in functionCall parts.'), say('ok'));
      const { send } = await open();
      const reply = await send('add them');
      expect(tools(reply).map((t) => t.output)).toEqual(['3', '10']);
      const calls = (i: number) => llm.got[i].body.messages.find((m) => m.tool_calls)!.tool_calls as Record<string, unknown>[];
      expect(calls(1)[0].extra_content).toEqual(sign('SIG-1').extra_content);
      expect(calls(1)[1]).not.toHaveProperty('extra_content');
      // Another Gemini, which signed nothing here: Google's own value for that, after it asked.
      await send('go on', { providerId: 'oai', modelId: 'other' });
      expect(calls(3)[0].extra_content).toEqual({ google: { thought_signature: 'skip_thought_signature_validator' } });
    });

    it('Claude gets its thinking blocks back as they came, in their order', async () => {
      const thinking = [
        { type: 'message_start', message: { usage: { input_tokens: 5 } } },
        { type: 'content_block_start', index: 0, content_block: { type: 'thinking', thinking: '', signature: '' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'I should ' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'thinking_delta', thinking: 'add.' } },
        { type: 'content_block_delta', index: 0, delta: { type: 'signature_delta', signature: 'SIG' } },
        { type: 'content_block_start', index: 1, content_block: { type: 'redacted_thinking', data: 'XYZ' } },
        { type: 'content_block_start', index: 2, content_block: { type: 'text', text: '' } },
        { type: 'content_block_delta', index: 2, delta: { type: 'text_delta', text: 'Adding.' } },
        { type: 'content_block_start', index: 3, content_block: { type: 'tool_use', id: 'toolu_9', name: 'mock__add', input: {} } },
        { type: 'content_block_delta', index: 3, delta: { type: 'input_json_delta', partial_json: '{"a":1,"b":2}' } },
        { type: 'message_delta', delta: { stop_reason: 'tool_use' }, usage: { output_tokens: 3 } },
        { type: 'message_stop' },
      ];
      const done = events([{ type: 'content_block_start', index: 0, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: '3' } }, { type: 'message_delta', delta: { stop_reason: 'end_turn' } }, { type: 'message_stop' }]);
      llm.script.push(events(thinking), refuse(400, 'messages.1.content.0: Invalid `signature` in `thinking` block'), done);
      const { send } = await open('ant', 'claude-m');
      expect(texts(await send('add them'))).toBe('Adding.3');
      const content = (i: number) => llm.got[i].body.messages.find((m) => m.role === 'assistant')!.content as Record<string, unknown>[];
      expect(content(1).slice(0, 3)).toEqual([{ type: 'thinking', thinking: 'I should add.', signature: 'SIG' }, { type: 'redacted_thinking', data: 'XYZ' }, { type: 'text', text: 'Adding.' }]);
      expect(content(1)[3]).toMatchObject({ type: 'tool_use', id: 'toolu_9', input: { a: 1, b: 2 } });
      // Refused (a signature that is no longer good): once more without, as before.
      expect(content(2).map((b) => b.type)).toEqual(['text', 'tool_use']);
    });
  });

  describe('what a stopped or cut reply leaves behind', () => {
    const roles = (i: number) => llm.got[i].body.messages.slice(1).map((m) => m.role);

    it('a model cut off while it was thinking: no empty answer goes back', async () => {
      llm.script.push(pieces([{ reasoning_content: 'Hm, ' }], 'stop', false), say('Yes.'));
      const { send } = await open();
      expect((await send('well?')).cutBy).toBe('Acme');
      await send('Continue');
      expect(roles(1)).toEqual(['user', 'user']);
    });

    it('Stop while a tool is being asked about: the call gets a result, also in what was saved before', async () => {
      ctx.settings.approvals = 'ask';
      const quiet = new DirectEngine(ctx, mcp);
      await quiet.start();
      const rec = record(quiet);
      const session = await quiet.createSession();
      const model = { providerId: 'oai', modelId: 'm' };
      llm.script.push(pieces([toolPiece('mock__echo', '{"text":"x"}')], 'tool_calls'), say('ok'));
      await quiet.sendPrompt(session.id, { text: 'echo', attachments: [], model });
      await rec.waitFor('permission.asked');
      const idle = rec.waitIdle(session.id);
      await quiet.abort(session.id);
      await idle;
      await quiet.sendPrompt(session.id, { text: 'go on', attachments: [], model });
      await rec.waitIdle(session.id);
      expect(roles(1)).toEqual(['user', 'assistant', 'tool', 'user']);
      expect(llm.got[1].body.messages[3].content).toMatch(/has no result/);
      await quiet.dispose();
      ctx.settings.approvals = 'auto';
    });

    it('two calls without an id of their own run with their own input; one that the length limit cut before its input does not run', async () => {
      const call = (index: number, args: string) => ({ tool_calls: [{ index, id: '', type: 'function', function: { name: 'mock__add', arguments: args } }] });
      llm.script.push(pieces([call(0, '{"a":1,"b":1}'), call(1, '{"a":5,"b":5}')], 'tool_calls'), pieces([toolPiece('mock__add', '')], 'length'), say('ok'));
      const reply = await (await open()).send('add');
      expect(tools(reply).map((t) => t.output ?? t.error)).toEqual(['2', '10', expect.stringMatching(/^Not run/)]);
      const ids = llm.got[1].body.messages.filter((m) => m.role === 'tool').map((m) => m.tool_call_id);
      expect(new Set(ids).size).toBe(2);
    });

    it('Stop while the earlier messages are summarized gives none of them up', async () => {
      const { session, rec, send } = await open();
      const long = 'word '.repeat(600);
      llm.script.push(say('one'), say('two'));
      for (const n of ['one', 'two']) await send(`${n} ${long}`);
      llm.script.push(refuse(400, "This model's maximum context length is 2048 tokens."), (res) => void res.writeHead(200, { 'content-type': 'text/event-stream' }).write(':\n\n'));
      const idle = rec.waitIdle(session.id);
      await engine.sendPrompt(session.id, { text: 'go on', attachments: [], model: { providerId: 'oai', modelId: 'm' } });
      await expect.poll(() => llm.got.length).toBe(4);
      await engine.abort(session.id);
      await idle;
      llm.script.push(say('Still all here.'));
      await send('and now?');
      expect(JSON.stringify(llm.got.at(-1)!.body.messages)).toContain('one word');
    });
  });

  describe('a conversation that outgrows the window', () => {
    const big = (i: number) => pieces([toolPiece('mock__read_text', JSON.stringify({ file: path.join(ctx.dir, 'big.txt') }), {}, i)], 'tool_calls');

    it('shortens earlier outputs, summarizes the beginning, and the model can read an output again', async () => {
      ctx.settings['direct.maxContextTokens'] = 9000;
      try {
        const { session, rec, send } = await open();
        // Each message reads a file of about 6,500 tokens: the second one is over the limit in the middle of its reply.
        llm.script.push(big(0), say('Read it: the goal is to fix the parser.'), big(1), say('**Goal**: fix the parser. Never touch main.ts.'), say('Read it twice.'));
        await send('Fix the parser, never touch main.ts');
        const second = await send('read it again');
        expect(llm.got).toHaveLength(5);
        const [ask, sent] = llm.got.slice(3).map((g) => g.body);
        expect(JSON.stringify(ask.messages)).toContain('You shorten the beginning of a conversation');
        expect(JSON.stringify(ask.messages)).toContain('never touch main.ts');
        expect(ask.tools).toBeUndefined();
        const id = (llm.got[1].body.messages.find((m) => m.role === 'tool') as { tool_call_id: string }).tool_call_id;
        expect(second.parts.find((p) => p.type === 'notice')).toMatchObject({ level: 'info', text: 'Earlier messages were summarized', detail: `**Goal**: fix the parser. Never touch main.ts.\n\n**Long outputs kept**\n- mock__read_text, id "${id}"` });
        expect(texts(second)).toBe('Read it twice.');
        const first = sent.messages.find((m) => m.role === 'user')!;
        expect(first.content).toMatch(/^<earlier_conversation>[\s\S]*Never touch main\.ts[\s\S]*read it again$/);
        // The next request starts with the very same text: the prompt cache goes on working. And an output of the summarized part can be read.
        llm.script.push(pieces([toolPiece('read_earlier_output', JSON.stringify({ id }))], 'tool_calls'), say('Third.'));
        const third = await send('what did it say first?');
        expect(llm.got).toHaveLength(7);
        expect(JSON.stringify(llm.got[5].body.messages).startsWith(JSON.stringify(sent.messages).slice(0, -1))).toBe(true);
        expect(tools(third)[0].output).toMatch(/^FIRST LINE/);
        // On screen and on disk nothing is gone, and a new window goes on from the summary.
        expect(rec.messages(session.id)).toHaveLength(6);
      } finally {
        delete ctx.settings['direct.maxContextTokens'];
      }
    }, 30_000);

    it('in one long reply only its earlier outputs get shorter; the whole one is read on request', async () => {
      ctx.settings['direct.maxContextTokens'] = 22_000;
      try {
        const { send } = await open();
        let id = '';
        llm.script.push(big(0), big(1), big(2), big(3), (res, body) => {
          const results = body.messages.filter((m) => m.role === 'tool') as { content: string; tool_call_id: string }[];
          expect(results.map((r) => r.content.length > 20_000)).toEqual([false, false, true, true]);
          expect(results[0].content).toMatch(/^FIRST LINE[\s\S]*characters left out to save room[\s\S]*LAST LINE$/);
          id = results[0].tool_call_id;
          expect(body.tools!.map((t) => t.function!.name)).toContain('read_earlier_output');
          pieces([toolPiece('read_earlier_output', JSON.stringify({ id, from: 16_000 }))], 'tool_calls')(res, body);
        }, say('Read all.'));
        const reply = await send('read it four times');
        expect(reply.error).toBeUndefined();
        expect(texts(reply)).toBe('Read all.');
        expect(tools(reply).at(-1)).toMatchObject({ tool: 'Read an earlier output', status: 'completed' });
        expect(tools(reply).at(-1)!.output).toMatch(/LAST LINE$/);
        // One turn: there is nothing to summarize.
        expect(reply.parts.some((p) => p.type === 'notice')).toBe(false);
      } finally {
        delete ctx.settings['direct.maxContextTokens'];
      }
    }, 30_000);

    it('after the provider refuses it as too long, room is made and the message goes again; without a summary the oldest are left out', async () => {
      const { send } = await open();
      const long = 'word '.repeat(600);
      llm.script.push(say('one'), say('two'), say('three'));
      for (const n of ['one', 'two', 'three']) await send(`${n} ${long}`);
      llm.got.length = 0;
      const tooLong = refuse(400, "This model's maximum context length is 2048 tokens.");
      llm.script.push(tooLong, say('They counted to three.'), say('Four.'));
      const reply = await send('go on');
      expect(texts(reply)).toBe('Four.');
      expect(JSON.stringify(llm.got[2].body.messages)).toContain('They counted to three.');
      expect(JSON.stringify(llm.got[2].body.messages)).not.toContain('one word');

      const other = await open();
      llm.script.push(say('one'), say('two'), say('three'));
      for (const n of ['one', 'two', 'three']) await other.send(`${n} ${long}`);
      llm.script.push(tooLong, refuse(500, 'no summary today'), say('Four.'));
      const without = await other.send('go on');
      expect(texts(without)).toBe('Four.');
      expect(without.parts[0]).toMatchObject({ type: 'notice', text: expect.stringContaining('oldest messages were left out') });
    }, 30_000);

    it('a second summary goes on from the first', async () => {
      const { send } = await open();
      const long = 'word '.repeat(600);
      const tooLong = refuse(400, "This model's maximum context length is 2048 tokens.");
      llm.script.push(say('a'), say('b'), tooLong, say('SUMMARY ONE'), say('c'), say('d'), say('e'));
      for (const n of ['one', 'two', 'three', 'four', 'five']) await send(`${n} ${long}`);
      llm.got.length = 0;
      llm.script.push(tooLong, say('SUMMARY TWO'), say('done'));
      await send('go on');
      expect(JSON.stringify(llm.got[1].body.messages)).toContain('<earlier_summary>\\nSUMMARY ONE');
      const last = JSON.stringify(llm.got[2].body.messages);
      expect(last).toContain('SUMMARY TWO');
      expect(last).not.toContain('SUMMARY ONE');
    }, 30_000);

    it('a local model is kept inside the length it was loaded with, which it would cut without a word', async () => {
      const { send } = await open('ollama', 'local');
      const answer = (content: string) => lines([{ message: { content } }, { done: true, done_reason: 'stop' }]);
      llm.script.push(answer('one'), answer('two'));
      for (const n of ['one', 'two']) await send(`${n} ${'word '.repeat(1100)}`);
      llm.script.push(answer('They counted.'), answer('three'));
      const reply = await send(`three ${'word '.repeat(300)}`);
      expect(reply.parts.map((p) => (p.type === 'notice' || p.type === 'text' ? p.text : p.type))).toEqual(['Earlier messages were summarized', 'three']);
      // The summary too is asked for with that length: otherwise Ollama would load the model anew.
      expect(llm.got.map((g) => [g.path, (g.body.options as { num_ctx?: number }).num_ctx])).toEqual(Array.from({ length: 4 }, () => ['/api/chat', 4096]));
    }, 30_000);
  });
});
