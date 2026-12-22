import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, describe, expect, it } from 'vitest';
import { isAnthropicHost, maxOutputTokens, modelOutputLimit } from '../../src/engines/direct/anthropicRequest';
import { streamAnthropic } from '../../src/engines/direct/wire';
import type { ChatRequest, WireMessage } from '../../src/engines/direct/wire';

type Body = { max_tokens: number; system?: unknown; tools?: { cache_control?: unknown }[]; messages: { role: string; content: { cache_control?: unknown }[] }[] };
const none = { onText: () => undefined, onReasoning: () => undefined };

describe('max_tokens', () => {
  it('knows what each family of models writes at most, whatever the form of the id', () => {
    const limits: [string, number | undefined][] = [
      ['claude-3-opus-20240229', 4096],
      ['claude-3-haiku-20240307', 4096],
      ['claude-3-5-sonnet-20241022', 8192],
      ['claude-3-7-sonnet-20250219', 64_000],
      ['claude-opus-4-20250514', 32_000],
      ['claude-opus-4-1-20250805', 32_000],
      ['claude-sonnet-4-20250514', 64_000],
      ['claude-sonnet-4-5-20250929', 64_000],
      ['claude-opus-4-5', 64_000],
      ['claude-opus-4-6', 128_000],
      ['anthropic.claude-haiku-5-5', 128_000],
      ['claude-opus-5', 128_000],
      ['claude-mock', undefined],
      ['deepseek-chat', undefined],
    ];
    for (const [id, limit] of limits) expect(modelOutputLimit(id), id).toBe(limit);
  });

  it('asks for more than 8,192 where the model allows it, and never for more than it takes', () => {
    const at = 'https://api.anthropic.com';
    expect(maxOutputTokens(at, 'claude-sonnet-5-6', undefined)).toBe(32_000);
    expect(maxOutputTokens(at, 'claude-sonnet-5-6', 'max')).toBe(64_000);
    expect(maxOutputTokens(at, 'claude-opus-4-1', 'max')).toBe(32_000);
    expect(maxOutputTokens(at, 'claude-3-opus-20240229', 'high')).toBe(4096);
    expect(maxOutputTokens(at, 'some-model', undefined)).toBe(8192);
  });

  it('tells Anthropic from other addresses', () => {
    expect(isAnthropicHost('https://api.anthropic.com/v1')).toBe(true);
    expect(isAnthropicHost('https://anthropic.com.evil.example')).toBe(false);
    expect(isAnthropicHost('http://127.0.0.1:4000')).toBe(false);
    expect(isAnthropicHost('not a url')).toBe(false);
  });
});

describe('streamAnthropic: cache marks and repairs', () => {
  let close: (() => void) | undefined;
  afterEach(() => close?.());

  /** An endpoint that refuses with the given messages first, then answers. */
  async function endpoint(refusals: string[]) {
    const bodies: Body[] = [];
    const server = createServer((req, res) => {
      let raw = '';
      req.on('data', (d) => (raw += d));
      req.on('end', () => {
        bodies.push(JSON.parse(raw) as Body);
        const refusal = refusals.shift();
        if (refusal) return res.writeHead(400, { 'content-type': 'application/json' }).end(JSON.stringify({ type: 'error', error: { type: 'invalid_request_error', message: refusal } }));
        res.writeHead(200, { 'content-type': 'text/event-stream' });
        for (const e of [
          { type: 'message_start', message: { usage: { input_tokens: 7, cache_read_input_tokens: 900, cache_creation_input_tokens: 40, output_tokens: 1 } } },
          { type: 'content_block_delta', index: 0, delta: { type: 'text_delta', text: 'ok' } },
          { type: 'message_delta', delta: { stop_reason: 'end_turn' }, usage: { output_tokens: 5 } },
        ])
          res.write(`data: ${JSON.stringify(e)}\n\n`);
        res.end();
      });
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    close = () => server.close();
    return { bodies, baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}` };
  }

  const long: WireMessage[] = [
    { role: 'user', blocks: [{ type: 'text', text: 'one' }] },
    { role: 'assistant', blocks: [{ type: 'tool_call', id: 'c1', name: 't', args: '{}' }] },
    { role: 'user', blocks: [{ type: 'tool_result', id: 'c1', name: 't', text: 'r' }] },
    { role: 'assistant', blocks: [{ type: 'text', text: 'two' }] },
    { role: 'user', blocks: [{ type: 'text', text: 'three' }] },
  ];
  const tools = ['a', 'b'].map((name) => ({ name, description: '', inputSchema: {} }));
  const request = (baseUrl: string, more: Partial<ChatRequest> = {}): ChatRequest => ({ baseUrl, model: 'claude-sonnet-5-6', system: 'be brief', messages: long, tools, cache: true, ...more });
  const marks = (b: Body) => (JSON.stringify(b).match(/cache_control/g) ?? []).length;

  it('marks the tools, the system prompt and the last two user turns, and keeps the token buckets apart', async () => {
    const { bodies, baseUrl } = await endpoint([]);
    const r = await streamAnthropic(request(baseUrl), none);
    const b = bodies[0];
    expect(marks(b)).toBe(4);
    expect(b.tools!.map((t) => !!t.cache_control)).toEqual([false, true]);
    expect(b.system).toEqual([{ type: 'text', text: 'be brief', cache_control: { type: 'ephemeral' } }]);
    expect(b.messages.map((m) => !!m.content[m.content.length - 1].cache_control)).toEqual([false, false, true, false, true]);
    expect(r.usage).toMatchObject({ input: 7, cacheRead: 900, cacheWrite: 40, output: 5 });
  });

  it('sends the plain request without `cache`', async () => {
    const { bodies, baseUrl } = await endpoint([]);
    await streamAnthropic(request(baseUrl, { cache: undefined }), none);
    expect(marks(bodies[0])).toBe(0);
    expect(bodies[0].system).toBe('be brief');
  });

  it('sends it again once without the marks when they are refused, and remembers', async () => {
    const { bodies, baseUrl } = await endpoint(['tools.1.cache_control: Extra inputs are not permitted']);
    expect((await streamAnthropic(request(baseUrl), none)).text).toBe('ok');
    await streamAnthropic(request(baseUrl), none);
    expect(bodies.map(marks)).toEqual([4, 0, 0]);
    expect(bodies[1].system).toBe('be brief');
  });

  it('takes the limit the API names, once, and remembers it', async () => {
    const { bodies, baseUrl } = await endpoint(['max_tokens: 32000 > 16000, which is the maximum allowed number of output tokens for claude-sonnet-5-6']);
    await streamAnthropic(request(baseUrl), none);
    await streamAnthropic(request(baseUrl), none);
    expect(bodies.map((b) => b.max_tokens)).toEqual([32_000, 16_000, 16_000]);
  });

  it('keeps less room for the answer before it gives up on a conversation that still fits', async () => {
    const { bodies, baseUrl } = await endpoint(['input length and `max_tokens` exceed context limit: 180000 + 32000 > 200000, decrease input length or `max_tokens` and try again']);
    await streamAnthropic(request(baseUrl), none);
    expect(bodies.map((b) => b.max_tokens)).toEqual([32_000, 20_000]);
  });

  it('gives any other refusal, or a second one of the same kind, to the caller', async () => {
    // A gateway gets one more try without the marks, in case it refused them in words of its own.
    const a = await endpoint(['messages: something else', 'messages: something else']);
    await expect(streamAnthropic(request(a.baseUrl), none)).rejects.toThrow(/\(400\): messages: something else/);
    expect(a.bodies).toHaveLength(2);
    expect(JSON.stringify(a.bodies[1])).not.toContain('cache_control');
    close?.();
    const b = await endpoint(['max_tokens is not valid', 'max_tokens is not valid', 'max_tokens is not valid']);
    await expect(streamAnthropic(request(b.baseUrl), none)).rejects.toThrow(/max_tokens is not valid/);
    expect(b.bodies.map((x) => x.max_tokens)).toEqual([32_000, 8192, 8192]);
  });
});
