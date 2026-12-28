import { describe, expect, it } from 'vitest';
import { listPriceInfo } from '../../src/core/listPrices';
import { moreModels } from '../../src/engines/cli/claudeCode';
import type { ModelInfo } from '../../src/shared/types';
import { newerNote } from '../../src/ui/newerModel';

const model = (name: string, x: Partial<ModelInfo> = {}): ModelInfo => ({ providerId: 'p', modelId: name, name, ...x });
const levels = [{ id: 'low' }, { id: 'medium' }];

describe('what the card says about a newer model', () => {
  it('the effort and the price, with the prices that ship with OpenHub', () => {
    const at = (id: string) => ({ efforts: levels, ...listPriceInfo('anthropic', id) });
    expect(newerNote(model('Claude Opus 5.5', at('claude-opus-5-5')), model('Claude Opus 5.6', at('claude-opus-5-6')), 'medium')).toMatch(/^Your medium effort stays\. Same price: \$[\d.]+ in, \$[\d.]+ out per million tokens\.$/);
  });
  it('a price that changed, an effort it does not have, and an account that does not list it', () => {
    const note = newerNote(model('Claude Opus 5.5', { pricing: { input: 4, output: 20 } }), model('Claude Opus 5.6', { pricing: { input: 0.5, output: 25 }, efforts: levels, unlisted: true }), 'max');
    expect(note).toBe('It has no max effort and starts at its own default. Price: $0.5 in, $25 out per million tokens (Opus 5.5: $4 and $20). Your account does not list it yet, so it may not answer.');
  });
  it('no price where none is known, or where credits are billed', () => {
    expect(newerNote(model('A 1'), model('A 2'), undefined)).toBe('');
    expect(newerNote(model('A 1'), model('A 2', { pricing: { input: 1, output: 2 }, credits: true }), undefined)).toBe('');
  });
});

describe('Claude Code: the newest model has a name of its own', () => {
  const catalogue = [
    { id: 'claude-opus-5-6', family: 'opus', major: 5, minor: 6, name: 'Opus 5.6' },
    { id: 'claude-opus-5-5', family: 'opus', major: 5, minor: 5, name: 'Opus 5.5' },
  ];
  it('also when the account reports it only as Default', () => {
    const more = moreModels([model('default', { resolvedId: 'claude-opus-5-6' })], true, catalogue);
    expect(more.find((m) => m.modelId === 'claude-opus-5-6')).toMatchObject({ name: 'Opus 5.6', description: 'Newest Opus' });
    expect(more.find((m) => m.modelId === 'claude-opus-5-6')).not.toHaveProperty('unlisted');
    expect(more.find((m) => m.modelId === 'claude-opus-5-5')).toMatchObject({ unlisted: true });
  });
  it('and not twice when it is in the list', () => {
    expect(moreModels([model('opus', { resolvedId: 'claude-opus-5-6' })], true, catalogue).filter((m) => m.modelId === 'claude-opus-5-6')).toEqual([]);
  });
});
