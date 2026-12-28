import { describe, expect, it } from 'vitest';
import { releaseDate, withReleaseDates } from '../../src/core/modelDates';
import prices from '../../src/core/prices.json';
import { isEdition, isNew, modelVersion, newerModel, newestFirst, newestModel, shortList } from '../../src/shared/modelOrder';

const models = (...ids: string[]) => ids.map((modelId) => ({ modelId, name: modelId }));
const order = (...ids: string[]) => newestFirst(models(...ids)).map((m) => m.modelId);

describe('modelVersion', () => {
  it('reads the version from ids of every naming style', () => {
    const v = (modelId: string, resolvedId?: string) => modelVersion({ modelId, resolvedId, name: modelId });
    expect(v('claude-opus-5-5')).toMatchObject({ line: 'claude', version: [5, 5], tier: 0, date: 0 });
    expect(v('claude-sonnet-4-5-20250929')).toMatchObject({ line: 'claude', version: [4, 5], tier: 1, date: 20250929 });
    expect(v('claude-3-5-haiku-20241022')).toMatchObject({ version: [3, 5], tier: 2, date: 20241022 });
    expect(v('claude-sonnet-4')).toMatchObject({ version: [4] });
    expect(v('claude-opus-4.1')).toMatchObject({ version: [4, 1] });
    expect(v('gpt-5.5')).toMatchObject({ line: 'gpt', version: [5, 5], tier: 1 });
    expect(v('gpt-5.5-mini')).toMatchObject({ version: [5, 5], tier: 2 });
    expect(v('gpt-5-nano')).toMatchObject({ version: [5], tier: 3 });
    expect(v('gpt-4o')).toMatchObject({ line: 'gpt', version: [4] });
    expect(v('gpt-4o-2024-08-06')).toMatchObject({ version: [4], date: 20240806 });
    expect(v('gpt-4-0125-preview')).toMatchObject({ version: [4] });
    expect(v('gpt-4-32k')).toMatchObject({ version: [4] });
    expect(v('gpt-4.1-2025-04-14')).toMatchObject({ version: [4, 1], date: 20250414 });
    expect(v('o3')).toMatchObject({ line: 'o', version: [3] });
    expect(v('o4-mini')).toMatchObject({ line: 'o', version: [4], tier: 2 });
    expect(v('gemini-2.5-flash-lite')).toMatchObject({ line: 'gemini', version: [2, 5], tier: 3 });
    expect(v('gemini-2.0-flash-001')).toMatchObject({ version: [2, 0], tier: 2 });
    expect(v('gemini-3-pro-preview')).toMatchObject({ version: [3], tier: 0 });
    expect(v('grok-4.7')).toMatchObject({ line: 'grok', version: [4, 7] });
    expect(v('llama3.3:70b')).toMatchObject({ line: 'llama', version: [3, 3] });
    expect(v('llama-3.1-70b-versatile')).toMatchObject({ version: [3, 1] });
    expect(v('qwen2.5-coder:32b')).toMatchObject({ line: 'qwen', version: [2, 5] });
    expect(v('mistral-7b-instruct')).toMatchObject({ line: 'mistral', version: [] });
    expect(v('gpt-oss-120b')).toMatchObject({ version: [] });
    expect(v('kimi-k2')).toMatchObject({ line: 'kimi', version: [2] });
    expect(v('deepseek-r1')).toMatchObject({ version: [1] });
    expect(v('big-pickle')).toMatchObject({ line: 'big', version: [] });
    // Prefixes of routers and clouds are not part of the model's name.
    expect(v('anthropic/claude-sonnet-4.5')).toMatchObject({ line: 'claude', version: [4, 5] });
    expect(v('us.anthropic.claude-3-5-sonnet-20241022-v2:0')).toMatchObject({ line: 'claude', version: [3, 5], date: 20241022 });
    expect(v('accounts/fireworks/models/llama-v3p1-70b-instruct').line).toBe('llama');
    // An alias is read through the model it stands for.
    expect(v('opus', 'claude-opus-5-5')).toMatchObject({ line: 'claude', version: [5, 5], tier: 0 });
    expect(v('sonnet')).toMatchObject({ line: 'sonnet', version: [] });
  });
});

describe('newestFirst', () => {
  it('one maker: newest version first, larger before smaller within a version', () => {
    expect(order('claude-haiku-4-5', 'claude-opus-4-1', 'claude-opus-5-5', 'claude-sonnet-4-5', 'claude-sonnet-5-5', 'claude-3-5-sonnet-20241022', 'claude-haiku-5-5', 'claude-opus-5', 'claude-3-haiku-20240307')).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'claude-haiku-5-5',
      'claude-opus-5',
      'claude-sonnet-4-5',
      'claude-haiku-4-5',
      'claude-opus-4-1',
      'claude-3-5-sonnet-20241022',
      'claude-3-haiku-20240307',
    ]);
    expect(order('gpt-4.1', 'gpt-4o', 'gpt-5', 'gpt-5-mini', 'gpt-5.5', 'gpt-5.5-mini', 'gpt-5.5-pro', 'gpt-5-nano', 'gpt-3.5-turbo', 'gpt-4.1-mini')).toEqual(['gpt-5.5-pro', 'gpt-5.5', 'gpt-5.5-mini', 'gpt-5', 'gpt-5-mini', 'gpt-5-nano', 'gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-3.5-turbo']);
    expect(order('gemini-2.5-flash', 'gemini-3.8-flash', 'gemini-2.5-pro', 'gemini-3.8-pro', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-001')).toEqual(['gemini-3.8-pro', 'gemini-3.8-flash', 'gemini-2.5-pro', 'gemini-2.5-flash', 'gemini-2.5-flash-lite', 'gemini-2.0-flash-001']);
    // 10 is newer than 9: numbers, not text.
    expect(order('grok-9', 'grok-10', 'grok-4.7', 'grok-4.10')).toEqual(['grok-10', 'grok-9', 'grok-4.10', 'grok-4.7']);
  });

  it('several makers under one provider: the newest of every line first, then the one before it of each', () => {
    expect(order('claude-sonnet-4-5', 'gemini-2.5-pro', 'gpt-5', 'claude-sonnet-5-5', 'gpt-5.5', 'gemini-3.8-pro', 'grok-4.7', 'gpt-4.1', 'claude-opus-5-5', 'o3', 'o4-mini')).toEqual([
      'claude-opus-5-5',
      'claude-sonnet-5-5',
      'gemini-3.8-pro',
      'gpt-5.5',
      'grok-4.7',
      'o4-mini',
      'claude-sonnet-4-5',
      'gemini-2.5-pro',
      'gpt-5',
      'o3',
      'gpt-4.1',
    ]);
  });

  it('a newer snapshot of the same version comes first, and names without a version or a day come last, modes after them', () => {
    expect(order('gpt-4o-2024-05-13', 'gpt-4o-2024-08-06', 'gpt-4o')).toEqual(['gpt-4o', 'gpt-4o-2024-08-06', 'gpt-4o-2024-05-13']);
    expect(order('claude-opus-4-1', 'big-pickle', 'claude-opus-5-5', 'default')).toEqual(['claude-opus-5-5', 'claude-opus-4-1', 'big-pickle', 'default']);
  });

  it('Claude Code aliases sort by the model they stand for; the default is a way to choose, and stands last', () => {
    const list = [
      { modelId: 'claude-opus-5', name: 'Opus 5' },
      { modelId: 'haiku', resolvedId: 'claude-haiku-5-5', name: 'Haiku' },
      { modelId: 'default', name: 'Default (recommended)' },
      { modelId: 'claude-sonnet-4-5', name: 'Sonnet 4.5' },
      { modelId: 'opus', resolvedId: 'claude-opus-5-5', name: 'Opus' },
      { modelId: 'sonnet', resolvedId: 'claude-sonnet-5-5', name: 'Sonnet' },
    ];
    expect(newestFirst(list).map((m) => m.modelId)).toEqual(['opus', 'sonnet', 'haiku', 'claude-opus-5', 'claude-sonnet-4-5', 'default']);
  });

  it('does not change the list it was given, keeps every model, and is stable', () => {
    const input = models('b-1', 'a-1', 'a-2', 'zeta', 'alpha');
    const copy = [...input];
    const out = newestFirst(input);
    expect(input).toEqual(copy);
    expect(out).toHaveLength(5);
    expect(new Set(out)).toEqual(new Set(input));
    expect(newestFirst(out)).toEqual(out);
    expect(newestFirst([])).toEqual([]);
  });
});

describe('newestModel', () => {
  const m = (modelId: string, releasedAt?: string) => ({ modelId, name: modelId, ...(releasedAt ? { releasedAt } : {}) });
  it('is the one that came out last, whatever the order, and no mode or edition of it', () => {
    expect(newestModel([m('big-pickle', '2025-10-01'), m('default'), m('claude-opus-5-5', '2026-09-01'), m('claude-opus-5-6-fast', '2026-12-10'), m('claude-opus-5-6', '2026-12-10')])?.modelId).toBe('claude-opus-5-6');
    expect(newestModel([m('big-pickle'), m('gpt-6.1'), m('gpt-6.3')])?.modelId).toBe('gpt-6.3');
  });
  it('is what there is when there is only that', () => {
    expect(newestModel([m('default')])?.modelId).toBe('default');
    expect(newestModel([])).toBeUndefined();
  });
});

describe('shortList', () => {
  const m = (providerId: string, modelId: string) => ({ providerId, modelId, name: modelId });
  const ids = (l: { newest: { modelId: string }[]; recent: { modelId: string }[] }) => [l.newest.map((x) => x.modelId), l.recent.map((x) => x.modelId)];
  const claude = { models: newestFirst([m('cc', 'claude-opus-4-8'), m('cc', 'claude-opus-5-5'), m('cc', 'claude-opus-5-6'), m('cc', 'claude-sonnet-5-5'), m('cc', 'claude-sonnet-5-6'), m('cc', 'claude-haiku-5-5'), m('cc', 'claude-fable-5-2')]) };

  it('one provider: the newest of every family on top, the model in use below when there is a newer one', () => {
    expect(ids(shortList([claude], m('cc', 'claude-opus-5-5')))).toEqual([['claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5', 'claude-fable-5-2'], ['claude-opus-5-5']]);
    expect(ids(shortList([claude], m('cc', 'claude-opus-5-6')))[1]).toEqual([]);
  });
  it('reads a family through aliases, dates and prefixes', () => {
    const list = { models: newestFirst([{ providerId: 'cc', modelId: 'opus', resolvedId: 'claude-opus-5-6', name: 'Opus' }, m('cc', 'us.anthropic.claude-opus-5-5'), m('cc', 'claude-opus-4-1-20250805'), m('cc', 'anthropic/claude-haiku-4.5')]) };
    expect(ids(shortList([list], undefined))[0]).toEqual(['opus', 'anthropic/claude-haiku-4.5']);
  });
  it('several providers: the newest of each in turn, and a model two of them have is one row', () => {
    const providers = [{ models: [m('a', 'claude-opus-5-6'), m('a', 'claude-sonnet-5-6')] }, { models: [m('b', 'gpt-6.3-astra'), m('b', 'claude-sonnet-5.6'), m('b', 'gpt-6.2-sol')] }, { models: [m('c', 'grok-4.7')] }];
    expect(ids(shortList(providers, m('b', 'gpt-6.2-sol')))).toEqual([['claude-opus-5-6', 'gpt-6.3-astra', 'grok-4.7', 'claude-sonnet-5-6'], ['gpt-6.2-sol']]);
  });
  it('keeps to its limits, repeats nothing and forgets models that are gone', () => {
    expect(ids(shortList([claude], m('cc', 'claude-opus-4-8'), [m('cc', 'claude-opus-4-8'), m('cc', 'gone'), m('cc', 'claude-opus-5-5'), m('cc', 'claude-sonnet-5-5')]))[1]).toEqual(['claude-opus-4-8', 'claude-opus-5-5']);
    expect(shortList([], m('a', 'x'))).toEqual({ newest: [], recent: [] });
  });
});

describe('isNew', () => {
  const now = Date.parse('2026-12-23T15:00:00Z');
  const m = (modelId: string, releasedAt?: string) => ({ providerId: 'p', modelId, name: modelId, releasedAt });
  const used = [m('claude-opus-5-5'), m('gpt-6.2')];
  it('tags what came out in the last 30 days, until it was picked, whatever the user used before', () => {
    const list = [m('claude-opus-5-6', '2026-12-21'), m('gemini-helium', '2026-12-18'), m('claude-fable-5-2', '2026-11-09'), m('gpt-6.3-astra', '2026-12-11'), m('edge', '2026-11-24'), m('old', '2026-11-23')];
    expect(list.filter((x) => isNew(x, used, now)).map((x) => x.modelId)).toEqual(['claude-opus-5-6', 'gemini-helium', 'gpt-6.3-astra', 'edge']);
    expect(isNew(list[0], [...used, list[0]], now)).toBe(false);
    expect(isNew(list[0], [], now)).toBe(true);
  });
  it('without a known day, goes by what the user used of its line; a mode is never new', () => {
    expect(['claude-opus-5-6', 'claude-haiku-5-5', 'claude-opus-4-8', 'gpt-6.3-astra', 'grok-9', 'default'].filter((x) => isNew(m(x), used, now))).toEqual(['claude-opus-5-6', 'gpt-6.3-astra']);
    expect(isNew(m('default', '2026-12-21'), [], now)).toBe(false);
  });
});

describe('real model lists', () => {
  const top = (list: { providerId: string; modelId: string; name: string; resolvedId?: string }[]) => shortList([{ models: newestFirst(withReleaseDates(list)) }], undefined).newest.map((x) => x.modelId);
  const of = (providerId: string, ids: string[]) => ids.map((modelId) => ({ providerId, modelId, name: modelId }));

  it('Claude Code: "Default" runs the newest Opus and does not take its place (what Claude Code 2.1.357 reports)', () => {
    const cc = [
      { modelId: 'default', resolvedId: 'claude-opus-5-6', name: 'Default (Opus 5.6)' },
      { modelId: 'opus', resolvedId: 'claude-opus-5-6', name: 'Opus 5.6' },
      { modelId: 'fable', resolvedId: 'claude-fable-5-2', name: 'Fable 5.2' },
      { modelId: 'sonnet', resolvedId: 'claude-sonnet-5-6', name: 'Sonnet 5.6' },
      { modelId: 'haiku', resolvedId: 'claude-haiku-5-5', name: 'Haiku 5.5' },
      { modelId: 'opusplan', name: 'Opus Plan Mode' },
      { modelId: 'claude-opus-5-5', name: 'Opus 5.5' },
      { modelId: 'claude-opus-5', name: 'Opus 5' },
    ].map((x) => ({ providerId: 'claude-code', ...x }));
    expect(top(cc)).toEqual(['opus', 'sonnet', 'fable', 'haiku']);
    expect(newestFirst(withReleaseDates(cc)).slice(-2).map((x) => x.modelId)).toEqual(['default', 'opusplan']);
    // The one in use shows even when it is a mode.
    expect(shortList([{ models: newestFirst(withReleaseDates(cc)) }], { providerId: 'claude-code', modelId: 'default' }).recent.map((x) => x.modelId)).toEqual(['default']);
  });
  it('Codex, as its app-server lists them', () => {
    expect(top(of('codex', ['gpt-6.1-sol', 'gpt-5.5', 'gpt-6-astra', 'gpt-6.3-astra', 'gpt-6.2-sol', 'gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6-luna']))[0]).toBe('gpt-6.3-astra');
  });
  it('Copilot names its models with dots; opencode and routers with a prefix', () => {
    expect(top(of('copilot', ['gpt-6.3-astra', 'claude-opus-5.5', 'claude-sonnet-5.6', 'claude-opus-5.6'])).slice(0, 2)).toEqual(['claude-opus-5.6', 'claude-sonnet-5.6']);
    expect(releaseDate('anthropic/claude-opus-5.6')).toBe(releaseDate('claude-opus-5-6'));
    expect(releaseDate('us.anthropic.claude-haiku-4-5-20251001-v1:0')).toBe(releaseDate('claude-haiku-4-5'));
    expect(releaseDate('no-such-model')).toBeUndefined();
  });
  it('every provider of the price table: the first model is the one that came out last, and none without a day stands above a dated one', () => {
    for (const [provider, models] of Object.entries((prices as { prices: Record<string, object> }).prices)) {
      const sorted = newestFirst(withReleaseDates(of(provider, Object.keys(models))));
      const days = sorted.map((x) => (x as { releasedAt?: string }).releasedAt ?? '');
      const known = days.filter(Boolean);
      expect(known, provider).toEqual([...known].sort().reverse());
      expect(days[0], provider).toBe([...known].sort().at(-1));
    }
  });
  it('a model nobody knows yet stands right above the version before it', () => {
    const list = withReleaseDates(of('p', ['claude-opus-5-6', 'claude-opus-5-5', 'claude-opus-5-9', 'claude-opus-7', 'claude-sonnet-5-5']));
    expect(newestFirst(list).map((x) => x.modelId).slice(0, 3)).toEqual(['claude-opus-7', 'claude-opus-5-9', 'claude-opus-5-6']);
    // Read as text, 4.20 is above 4.7; by the day it came out it is not.
    expect(newestFirst(withReleaseDates(of('xai', ['grok-4.20-0309-reasoning', 'grok-4.7', 'grok-4.6'])))[0].modelId).toBe('grok-4.7');
  });
  it('editions of a listed model stay under More models; a new version or another size is not an edition', () => {
    const all = of('p', ['claude-opus-5', 'claude-opus-5-6', 'claude-opus-5-fast', 'gpt-6.3-astra', 'gpt-6.3-astra-healthcare', 'gpt-5.5', 'gpt-5.5-mini', 'gpt-5.5-pro']);
    expect(all.filter((x) => isEdition(x, all)).map((x) => x.modelId)).toEqual(['claude-opus-5-fast', 'gpt-6.3-astra-healthcare']);
  });
});

describe('newerModel', () => {
  const m = (modelId: string, x: object = {}) => ({ providerId: 'p', modelId, name: modelId, ...x });
  const newer = (current: ReturnType<typeof m>, ...ids: string[]) => newerModel(current, [current, ...ids.map((i) => m(i))])?.modelId;
  it('is the newest version of the same family, size and edition', () => {
    expect(newer(m('claude-opus-5-5'), 'claude-opus-5-6', 'claude-opus-5-6-fast', 'claude-sonnet-6', 'claude-opus-4-8')).toBe('claude-opus-5-6');
    expect(newer(m('claude-opus-4-8'), 'claude-opus-5-5', 'claude-opus-5-6')).toBe('claude-opus-5-6');
    expect(newer(m('claude-opus-5-5-fast'), 'claude-opus-5-6', 'claude-opus-5-6-fast')).toBe('claude-opus-5-6-fast');
    expect(newer(m('gpt-6.2-astra'), 'gpt-6.3-astra', 'gpt-6.4-sol')).toBe('gpt-6.3-astra');
    expect(newer(m('gpt-5.4-mini'), 'gpt-5.5', 'gpt-5.6-pro')).toBeUndefined();
    expect(newer(m('anthropic/claude-opus-5.5'), 'anthropic/claude-opus-5.6')).toBe('anthropic/claude-opus-5.6');
    // A local model's tag is its size: a larger one is another model.
    expect(newer(m('llama3.1:8b'), 'llama3.2:8b', 'llama3.3:70b')).toBe('llama3.2:8b');
  });
  it('is nothing for the newest, a dated copy, a mode, a name without a version, or another provider', () => {
    expect(newer(m('claude-opus-5-6'), 'claude-opus-5-5', 'claude-opus-5-6-20261201')).toBeUndefined();
    expect(newer(m('default', { resolvedId: 'claude-opus-5-5' }), 'claude-opus-5-6')).toBeUndefined();
    expect(newer(m('opus', { resolvedId: 'claude-opus-5-6' }), 'claude-opus-5-6')).toBeUndefined();
    expect(newer(m('mistral-large-latest'), 'mistral-large-2512')).toBeUndefined();
    expect(newerModel(m('claude-opus-5-5'), [{ ...m('claude-opus-5-6'), providerId: 'other' }])).toBeUndefined();
  });
  it('does not take a higher number that came out earlier for newer', () => {
    expect(newerModel(m('grok-4.7', { releasedAt: '2026-09-01' }), [m('grok-4.20', { releasedAt: '2026-03-01' })])).toBeUndefined();
    expect(newerModel(m('grok-4.6', { releasedAt: '2026-07-01' }), [m('grok-4.7', { releasedAt: '2026-09-01' })])?.modelId).toBe('grok-4.7');
  });
});
