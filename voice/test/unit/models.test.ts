import { describe, expect, it } from 'vitest';
import { MODEL_IDS } from '../../src/contract';
import { ASSET_BASE_URL, LEVEL_SETTINGS, MODELS, VAD_ASSET, chooseModel, languageFits, lighterModel, onlineConfig, recognitionThreads, tokeniseHotwords } from '../../src/models';

describe('model registry', () => {
  it('has one entry per contract id, each pinned by size and SHA-256', () => {
    expect(Object.keys(MODELS).sort()).toEqual([...MODEL_IDS].sort());
    for (const m of [...Object.values(MODELS).map((x) => x.archive), VAD_ASSET]) {
      expect(m.sizeBytes).toBeGreaterThan(100_000);
      expect(m.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
    for (const m of Object.values(MODELS)) {
      expect(m.archive.file).toBe(`${m.folder}.tar.bz2`);
      expect(m.licence.url).toMatch(/^https:\/\//);
      expect(m.languages.length).toBeGreaterThan(0);
    }
    expect(ASSET_BASE_URL).toBe('https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models');
  });

  it('carries NVIDIA\'s required notice on the English Nemotron model', () => {
    expect(MODELS['nemotron-en'].licence).toEqual({
      name: 'NVIDIA Open Model License',
      url: 'https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/',
      notice: 'Licensed by NVIDIA Corporation under the NVIDIA Open Model License',
    });
    expect(MODELS['nemotron-multi'].licence.name).toMatch(/OpenMDW/);
    expect(MODELS['moonshine-en'].licence.name).toBe('MIT License');
    expect(MODELS['xasr-zh-en'].licence.name).toBe('Apache License 2.0');
  });

  it('the sizes the spike measured', () => {
    expect(MODELS['nemotron-en'].archive.sizeBytes).toBe(463_945_051);
    expect(MODELS['nemotron-multi'].archive.sizeBytes).toBe(475_271_763);
    expect(MODELS['moonshine-en'].archive.sizeBytes).toBe(29_858_559);
    expect(MODELS['xasr-zh-en'].archive.sizeBytes).toBe(133_895_136);
    expect(VAD_ASSET.sizeBytes).toBe(643_854);
  });
});

describe('choosing a model', () => {
  const all = new Set(MODEL_IDS);
  it('English goes to the multilingual Nemotron, then the older English one, X-ASR, Moonshine', () => {
    expect(chooseModel(undefined, all)).toBe('nemotron-multi');
    expect(chooseModel('en-GB', new Set(['moonshine-en', 'nemotron-en'] as const))).toBe('nemotron-en');
    expect(chooseModel('en-GB', new Set(['moonshine-en', 'xasr-zh-en'] as const))).toBe('xasr-zh-en');
    expect(chooseModel('en', new Set(['moonshine-en'] as const))).toBe('moonshine-en');
    expect(chooseModel('auto', new Set(['nemotron-multi'] as const))).toBe('nemotron-multi');
    expect(chooseModel('en', new Set())).toBeUndefined();
  });
  it('Chinese: the multilingual Nemotron, else X-ASR', () => {
    expect(chooseModel('zh-CN', new Set(['xasr-zh-en', 'moonshine-en'] as const))).toBe('xasr-zh-en');
    expect(chooseModel('zh-CN', all)).toBe('nemotron-multi');
    expect(languageFits('xasr-zh-en', 'zh-TW')).toBe(true);
    expect(languageFits('xasr-zh-en', 'de')).toBe(false);
  });
  it('the lighter model: X-ASR when it fits, else Moonshine for English (with the pause detector)', () => {
    expect(lighterModel('en', all, true)).toBe('xasr-zh-en');
    expect(lighterModel('en', new Set(['moonshine-en'] as const), true)).toBe('moonshine-en');
    expect(lighterModel('en', new Set(['moonshine-en'] as const), false)).toBeUndefined();
    expect(lighterModel('zh', new Set(['moonshine-en'] as const), true)).toBeUndefined();
    expect(lighterModel('de', all, true)).toBeUndefined();
  });
  it('levels: Eco on one thread and quick to move, Performance never moves', () => {
    expect(LEVEL_SETTINGS.eco).toMatchObject({ idleMs: 30_000, moveAbove: 0.5, levelsPerSecond: 10 });
    expect(LEVEL_SETTINGS.eco.threads(8)).toBe(1);
    expect(LEVEL_SETTINGS.balanced).toMatchObject({ idleMs: 60_000, moveAbove: 0.9, levelsPerSecond: 15 });
    expect(LEVEL_SETTINGS.balanced.threads(8)).toBe(2);
    expect(LEVEL_SETTINGS.performance).toMatchObject({ idleMs: 180_000, moveAbove: Infinity });
    expect(LEVEL_SETTINGS.performance.threads(8)).toBe(2);
  });
  it('each streaming model loads with its own feature size and files', () => {
    expect(onlineConfig('/m', 1, undefined, 'cpu', MODELS['xasr-zh-en'].online)).toMatchObject({ featConfig: { featureDim: 80 }, modelConfig: { transducer: { encoder: expect.stringMatching(/encoder\.int8\.onnx$/), decoder: expect.stringMatching(/decoder\.onnx$/) } } });
    expect(onlineConfig('/m', 1, undefined, 'cpu', MODELS['nemotron-multi'].online)).toMatchObject({ featConfig: { featureDim: 128 }, modelConfig: { transducer: { decoder: expect.stringMatching(/decoder\.int8\.onnx$/) } } });
    expect(MODELS['nemotron-en'].legacy).toBe(true);
    expect(Object.values(MODELS).filter((m) => !m.legacy).map((m) => m.id)).toEqual(['nemotron-multi', 'xasr-zh-en', 'moonshine-en']);
  });
  it('other languages need the multilingual model', () => {
    expect(chooseModel('de', all)).toBe('nemotron-multi');
    expect(chooseModel('de', new Set(['nemotron-en'] as const))).toBeUndefined();
  });
  it('English-only models refuse other languages', () => {
    expect(languageFits('nemotron-en', 'de')).toBe(false);
    expect(languageFits('moonshine-en', 'en-US')).toBe(true);
    expect(languageFits('nemotron-multi', 'ja-JP')).toBe(true);
  });
  it('threads: 2 on two cores, never more than 4', () => {
    expect(recognitionThreads(1)).toBe(1);
    expect(recognitionThreads(2)).toBe(2);
    expect(recognitionThreads(8)).toBe(2);
    expect(recognitionThreads(64)).toBe(2);
  });
  it('hotwords switch decoding to beam search', () => {
    expect(onlineConfig('/m', 2).decodingMethod).toBe('greedy_search');
    expect(onlineConfig('/m', 2, '/h.txt')).toMatchObject({ decodingMethod: 'modified_beam_search', hotwordsFile: '/h.txt' });
  });
});

describe('hotwords', () => {
  const tokens = ['<blk> 0', '▁Open 1', 'Hub 2', '▁main 3', '▁m 4', 'a 5', 'in 6', '▁Type 7', 'Script 8', '▁J 9', 'SON 10'].join('\n');
  it('writes each term in the model\'s own tokens, longest match first', () => {
    expect(tokeniseHotwords(['OpenHub', 'main', 'TypeScript JSON'], tokens)).toEqual(['▁Open Hub', '▁main', '▁Type Script ▁J SON']);
  });
  it('leaves out terms it cannot spell, and duplicates', () => {
    expect(tokeniseHotwords(['zzz', 'main', 'main'], tokens)).toEqual(['▁main']);
  });
});
