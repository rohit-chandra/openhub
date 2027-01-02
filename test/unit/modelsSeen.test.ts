import { describe, expect, it } from 'vitest';
import { withReleaseDates } from '../../src/core/modelDates';
import { withFirstSeen } from '../../src/core/modelsSeen';
import { isNew, newestFirst, shortList } from '../../src/shared/modelOrder';
import { ENGINE_LABELS } from '../../src/shared/types';
import type { EngineId, ProviderInfo } from '../../src/shared/types';
import { MemoryStore } from '../helpers/context';

const DAY = 86_400_000;
const T0 = new Date(2027, 0, 2, 12).getTime();
const provider = (id: string, ids: string[], extra: Partial<ProviderInfo> = {}): ProviderInfo => ({ id, name: id, connected: true, models: withReleaseDates(ids.map((modelId) => ({ providerId: id, modelId, name: modelId }))), ...extra });
/** The picker's list, as the chat makes it. */
const picker = (engine: string, p: ProviderInfo, store: MemoryStore, now: number) => newestFirst(withFirstSeen(engine, [p], store, now)[0].models);
const ids = (models: { modelId: string }[]) => models.map((m) => m.modelId);

/** What each engine's provider offers now, and a model that does not exist yet: the next version, and the first of a line nobody knows. */
const TODAY: Record<EngineId, [string, string[], string[]]> = {
  opencode: ['opencode', ['claude-opus-5-6', 'gpt-6.3', 'gemini-4-pro', 'grok-4.7', 'big-pickle'], ['gpt-7', 'claude-opus-6', 'nova-1', 'gemini-5-pro']],
  'claude-code': ['claude-code', ['default', 'claude-opus-5-6', 'claude-sonnet-5-6', 'claude-haiku-5-5'], ['claude-opus-6', 'claude-saga-1', 'claude-sonnet-5-7']],
  codex: ['codex', ['default', 'gpt-6.3', 'gpt-6-luna', 'gpt-5.5'], ['gpt-6.4', 'gpt-7-codex', 'orion-1']],
  grok: ['grok', ['default', 'grok-4.6', 'grok-4.5'], ['grok-5', 'grok-4.8', 'grokking-1']],
  'vscode-lm': ['copilot', ['claude-sonnet-5.5', 'gpt-6.3', 'gemini-3.1-pro'], ['gpt-6.5', 'claude-opus-6.1', 'comet']],
  direct: ['xai', ['grok-4.20-0309-reasoning', 'grok-4.7', 'grok-4.3'], ['grok-5', 'aurora-2']],
};

describe('models that come out later', () => {
  for (const [engine, [id, now, future]] of Object.entries(TODAY) as [EngineId, [string, string[], string[]]][]) {
    for (const next of future) {
      it(`${ENGINE_LABELS[engine]}: ${next} is first in the list and tagged NEW on the day it turns up`, () => {
        const store = new MemoryStore();
        picker(engine, provider(id, now), store, T0);
        const p = provider(id, [...now, next]);
        const list = picker(engine, p, store, T0 + 40 * DAY);
        expect(ids(list)[0]).toBe(next);
        expect(ids(shortList([{ models: list }], { providerId: id, modelId: now[0] }).newest)).toContain(next);
        expect(isNew(list[0], [], T0 + 41 * DAY)).toBe(true);
        // A month later it is no news any more, and keeps its place.
        const later = picker(engine, p, store, T0 + 80 * DAY);
        expect(ids(later)[0]).toBe(next);
        expect(isNew(later[0], [], T0 + 80 * DAY)).toBe(false);
      });
    }
  }

  it('the first look at a list makes nothing new, nor does a whole other catalogue at once', () => {
    const store = new MemoryStore();
    expect(picker('opencode', provider('zen', ['gpt-6.3', 'mystery', 'other']), store, T0)[0].modelId).toBe('gpt-6.3');
    const many = Array.from({ length: 8 }, (_, i) => `thing-${'abcdefgh'[i]}`);
    expect(picker('opencode', provider('zen', ['gpt-6.3', 'mystery', 'other', ...many]), store, T0 + DAY)[0].modelId).toBe('gpt-6.3');
  });

  it('an old version that is added late stays where its version belongs', () => {
    const store = new MemoryStore();
    picker('codex', provider('codex', ['gpt-6.3']), store, T0);
    expect(ids(picker('codex', provider('codex', ['gpt-6.3', 'gpt-4.05']), store, T0 + DAY))).toEqual(['gpt-6.3', 'gpt-4.05']);
  });

  it('what an engine shows before its list is there counts for nothing, nor do the bare aliases of an older Claude Code', () => {
    const store = new MemoryStore();
    picker('grok', provider('grok', ['default']), store, T0);
    expect(withFirstSeen('grok', [provider('grok', ['default', 'aurora-1', 'grok-9'])], store, T0 + DAY)[0].models.some((m) => m.firstSeenAt)).toBe(false);
    picker('claude-code', provider('claude-code', ['default', 'claude-opus-5-6']), store, T0);
    expect(withFirstSeen('claude-code', [provider('claude-code', ['default', 'opus', 'sonnet', 'claude-opus-5-6'])], store, T0 + DAY)[0].models.some((m) => m.firstSeenAt)).toBe(false);
  });

  it('another edition of a listed model is not news', () => {
    const store = new MemoryStore();
    picker('grok', provider('grok', ['grok-9']), store, T0);
    expect(withFirstSeen('grok', [provider('grok', ['grok-9', 'grok-9-turbo'])], store, T0 + DAY)[0].models.some((m) => m.firstSeenAt)).toBe(false);
  });

  it('leaves models of this computer and ones the user typed in where they were', () => {
    const store = new MemoryStore();
    picker('direct', provider('ollama', ['llama3.3:70b'], { local: true }), store, T0);
    expect(withFirstSeen('direct', [provider('ollama', ['llama3.3:70b', 'mine'], { local: true })], store, T0 + DAY)[0].models.some((m) => m.firstSeenAt)).toBe(false);
    const own = provider('grok', ['grok-4.6']);
    withFirstSeen('grok', [own], store, T0);
    expect(withFirstSeen('grok', [{ ...own, models: [...own.models, { providerId: 'grok', modelId: 'mine', name: 'mine', own: true }] }], store, T0 + DAY)[0].models.some((m) => m.firstSeenAt)).toBe(false);
  });

  it('goes by the real date as soon as the catalogue has one', () => {
    const store = new MemoryStore();
    picker('x', provider('x', ['gpt-5.5']), store, T0);
    picker('x', provider('x', ['gpt-5.5', 'nova-1']), store, T0 + DAY);
    const dated = provider('x', ['gpt-5.5', 'nova-1']);
    dated.models[1].releasedAt = '2024-01-01';
    expect(ids(picker('x', dated, store, T0 + 9 * DAY))).toEqual(['gpt-5.5', 'nova-1']);
  });
});
