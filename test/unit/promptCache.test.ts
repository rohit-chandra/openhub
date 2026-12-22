import { describe, expect, it } from 'vitest';
import { cacheLooksOff, cacheOffCost, cacheOffKey, claudeSwitchesFor, endsIn, isOn, keepsOn, keptOpencodeProviders, sendsCacheKey, signInEndsSoon } from '../../src/shared/promptCache';
import { markOpenRouter, openRouterCacheKind } from '../../src/engines/direct/openRouterCache';
import { parseClaudeAuthStatus, timeOf } from '../../src/engines/cli/auth';
import { effortKey, savedEffort } from '../../src/shared/effort';
import type { ChatMessage, TokenUsage } from '../../src/shared/types';
import { fitWithin } from '../../webview/src/shrinkImage';

describe('switches that turn prompt caching off', () => {
  it('count for the model they name, or for every model', () => {
    const on = ['DISABLE_PROMPT_CACHING_OPUS'];
    expect(claudeSwitchesFor(on, 'claude-opus-5-6')).toEqual(on);
    expect(claudeSwitchesFor(on, 'opus')).toEqual(on);
    expect(claudeSwitchesFor(on, 'claude-sonnet-5-6')).toEqual([]);
    expect(claudeSwitchesFor(['DISABLE_PROMPT_CACHING'], undefined)).toEqual(['DISABLE_PROMPT_CACHING']);
  });
  it('are on only for the values Claude Code takes as yes', () => {
    expect(['1', 'true', 'YES', 'on', true, 1].map(isOn)).not.toContain(false);
    expect(['0', 'false', '', undefined, null, 'no'].map(isOn)).not.toContain(true);
  });
  it('say what it costs: money with a key, limits with a plan', () => {
    const c = { model: 'Opus 5.6', price: { input: 4, cacheRead: 0.2 }, plan: false };
    expect(cacheOffCost(c)).toBe('Every step pays full price for the whole conversation again. On Opus 5.6 that is $4.00 per million tokens instead of $0.20.');
    expect(cacheOffCost({ ...c, plan: true })).toMatch(/plan's limits run out much faster/);
    expect(cacheOffCost({ ...c, price: undefined })).not.toContain('$');
    expect(cacheOffCost({ ...c, model: 'Haiku 5.5', price: { input: 0.1, cacheRead: 0.01 } })).toContain('$0.10 per million tokens instead of $0.01');
  });
  it('are remembered by what is off, whatever the order', () => {
    expect(cacheOffKey({ engine: 'claude-code', where: 'x', names: ['b', 'a'] })).toBe(cacheOffKey({ engine: 'claude-code', where: 'x', names: ['a', 'b'] }));
  });
});

describe('caching that looks off in what was billed', () => {
  const model = { providerId: 'p', modelId: 'm' };
  const reply = (i: number, usage: Partial<TokenUsage> = {}, extra: Partial<ChatMessage> = {}): ChatMessage => ({
    id: `a${i}`, sessionId: 's', role: 'assistant', parts: [], model, createdAt: i * 60_000, completedAt: i * 60_000 + 10_000,
    usage: { input: 50_000, output: 10, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0, ...usage }, ...extra,
  });
  const three = (change: (i: number) => ChatMessage) => [0, 1, 2].map(change);
  it('takes three long replies right after each other on one model, with nothing read or written', () => {
    expect(cacheLooksOff(three((i) => reply(i)), model)).toBe(true);
    expect(cacheLooksOff([reply(0, { cacheRead: 40_000 }), ...three((i) => reply(i + 1))], model)).toBe(true);
    expect(cacheLooksOff([reply(0), reply(1)], model)).toBe(false);
  });
  it.each<[string, (i: number) => ChatMessage]>([
    ['one of them read the cache', (i) => reply(i, i === 1 ? { cacheRead: 1000 } : {})],
    ['one of them wrote to it', (i) => reply(i, i === 0 ? { cacheWrite: 50_000 } : {})],
    ['a prompt was short', (i) => reply(i, i === 0 ? { input: 5000 } : {})],
    ['counts are estimates', (i) => reply(i, { estimated: true })],
    ['a long pause let the cache expire', (i) => reply(i, {}, { createdAt: i * 600_000, completedAt: i * 600_000 + 1000 })],
    ['the model changed in between', (i) => reply(i, {}, i === 2 ? { model: { providerId: 'p', modelId: 'other' } } : {})],
    ['a reply failed', (i) => reply(i, {}, i === 2 ? { error: 'x' } : {})],
    ['no usage came', (i) => reply(i, {}, i === 2 ? { usage: undefined } : {})],
  ])('says nothing when %s', (_why, change) => expect(cacheLooksOff(three(change), model)).toBe(false));
  it('is about the model in use, also behind an alias', () => {
    const all = three((i) => reply(i));
    expect(cacheLooksOff(all, { providerId: 'p', modelId: 'next' })).toBe(false);
    expect(cacheLooksOff(all, { providerId: 'other', modelId: 'default' })).toBe(false);
    expect(cacheLooksOff(all, { providerId: 'p', modelId: 'alias', resolvedId: 'm' })).toBe(true);
    expect(cacheLooksOff(all, { providerId: 'p', modelId: 'default' })).toBe(true);
  });
});

describe('where caching stays on', () => {
  it('is read per engine and provider, and a broken setting counts as empty', () => {
    const list = ['claude-code', 'opencode/openai', 'opencode/my/gw', 'direct/x', 3];
    expect(keepsOn(list, 'claude-code')).toBe(true);
    expect(keepsOn(list, 'opencode')).toBe(false);
    expect(keptOpencodeProviders(list)).toEqual(['openai', 'my/gw']);
    for (const bad of [undefined, null, 'claude-code', {}]) expect([keepsOn(bad, 'claude-code'), keptOpencodeProviders(bad)]).toEqual([false, []]);
  });
  it("counts opencode's switch only where it takes something away", () => {
    expect([sendsCacheKey('aisdk:@ai-sdk/openai', 'x'), sendsCacheKey('@ai-sdk/azure', 'x'), sendsCacheKey(undefined, 'openai')]).toEqual([true, true, true]);
    expect([sendsCacheKey('@ai-sdk/anthropic', 'openai'), sendsCacheKey('@ai-sdk/openai-compatible', 'gw'), sendsCacheKey(undefined, 'anthropic')]).toEqual([false, false, false]);
  });
});

describe('prompt caching through OpenRouter', () => {
  const at = 'https://openrouter.ai/api/v1';
  it('is asked for only where the model needs it', () => {
    expect(openRouterCacheKind(at, 'anthropic/claude-opus-5-6')).toBe('claude');
    expect(openRouterCacheKind(at, 'anthropic/claude-sonnet-5-6:beta')).toBe('claude');
    expect(openRouterCacheKind(at, 'qwen/qwen3-coder-plus')).toBe('blocks');
    for (const m of ['openai/gpt-6.3', 'qwen/qwen3.5-plus-02-15', 'google/gemini-3-pro', 'x-ai/grok-5']) expect(openRouterCacheKind(at, m)).toBeUndefined();
    expect(openRouterCacheKind('https://openrouter.ai.evil.example/v1', 'anthropic/claude-opus-5-6')).toBeUndefined();
  });
  it('marks what repeats, and can take every mark off again', () => {
    const body = () => ({ messages: [{ role: 'system', content: 'rules' }, { role: 'user', content: 'one' }, { role: 'assistant', content: 'a' }, { role: 'user', content: [{ type: 'text', text: 'two' }, { type: 'image_url', image_url: {} }] }] }) as Record<string, unknown>;
    for (const kind of ['claude', 'blocks'] as const) {
      const b = body();
      const undo = markOpenRouter(b, kind);
      expect((JSON.stringify(b).match(/cache_control/g) ?? []).length).toBe(kind === 'claude' ? 2 : 3);
      undo();
      expect(b).toEqual(body());
    }
  });
});

describe('a sign-in that ends soon', () => {
  const now = new Date(2026, 11, 21, 22, 0).getTime();
  const at = (d: number, h: number) => new Date(2026, 11, d, h, 10).getTime();
  it('is said in the last three days, unless put off', () => {
    expect(signInEndsSoon(at(23, 16), undefined, now)).toBe(true);
    expect(signInEndsSoon(at(25, 16), undefined, now)).toBe(false);
    expect(signInEndsSoon(at(21, 16), undefined, now)).toBe(false);
    expect(signInEndsSoon(undefined, undefined, now)).toBe(false);
    expect(signInEndsSoon(at(23, 16), now + 1000, now)).toBe(false);
    expect(signInEndsSoon(at(23, 16), now - 1000, now)).toBe(true);
  });
  it('counts days on the calendar', () => {
    expect(endsIn(at(23, 16), now)).toBe('in 2 days');
    expect(endsIn(at(22, 1), now)).toBe('tomorrow');
    expect(endsIn(at(21, 23), now)).toBe('in 1 hour');
    expect(endsIn(now + 5 * 60_000, now)).toBe('in 5 minutes');
  });
  it('reads the date in any form the CLI may write it', () => {
    const iso = '2026-12-23T21:10:00.000Z';
    const ms = Date.parse(iso);
    for (const v of [iso, ms, ms / 1000, String(ms)]) expect(timeOf(v)).toBe(ms);
    for (const v of [null, undefined, '', 'soon', 0, -5, 12, {}]) expect(timeOf(v)).toBeUndefined();
    const status = (more: object) => parseClaudeAuthStatus(JSON.stringify({ loggedIn: true, authMethod: 'claude.ai', apiProvider: 'firstParty', loginExpiresAt: iso, ...more }));
    expect(status({}).expiresAt).toBe(ms);
    expect(status({ loginExpiresAt: null })).not.toHaveProperty('expiresAt');
    expect(status({ authMethod: 'console' })).not.toHaveProperty('expiresAt');
  });
});

describe('effort is remembered per model', () => {
  const efforts = ['low', 'medium', 'high'].map((id) => ({ id }));
  const m = (modelId: string, resolvedId?: string) => ({ providerId: 'claude-code', modelId, resolvedId, efforts });
  it('an old level per engine still counts, but not for Claude 5.6', () => {
    expect(savedEffort(undefined, 'high', m('claude-opus-5-5'))).toBe('high');
    expect(savedEffort(undefined, 'high', m('claude-opus-5-6'))).toBeUndefined();
    expect(savedEffort(undefined, 'high', m('opus', 'claude-opus-5-6'))).toBeUndefined();
    expect(savedEffort(undefined, 'high', { ...m('claude-sonnet-5.6') })).toBeUndefined();
  });
  it("a model's own level wins, and so does going back to its default", () => {
    const saved = { [effortKey(m('opus', 'claude-opus-5-6'))]: 'low', 'claude-code/claude-opus-5-5': null };
    expect(savedEffort(saved, 'high', m('claude-opus-5-6'))).toBe('low');
    expect(savedEffort(saved, 'high', m('claude-opus-5-5'))).toBeUndefined();
    expect(savedEffort({ 'claude-code/x': 'ultra' }, undefined, m('x'))).toBeUndefined();
  });
});

describe('large pictures', () => {
  it('are scaled to 2000 px on the longest side, in shape', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 2000, height: 1500 });
    expect(fitWithin(1000, 8000)).toEqual({ width: 250, height: 2000 });
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
    expect(fitWithin(9000, 1)).toEqual({ width: 2000, height: 1 });
  });
});
