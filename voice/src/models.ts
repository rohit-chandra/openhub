// The speech models OpenHub Voice can download, and how each one is loaded.
//
// Pure module (only node:path). Every file comes from the `asr-models` release of
// github.com/k2-fsa/sherpa-onnx; nothing is redistributed by OpenHub. Sizes and SHA-256 were
// taken from the files downloaded from that release on 2026-12-18; a download that does not match
// both is thrown away.

import * as path from 'node:path';
import type { Level, Licence, ModelId } from './contract';

export const ASSET_BASE_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models';

export interface Asset {
  file: string;
  sizeBytes: number;
  sha256: string;
}

export type ModelKind = 'online-transducer' | 'offline-moonshine';

export interface ModelSpec {
  id: ModelId;
  name: string;
  kind: ModelKind;
  archive: Asset;
  /** The folder the archive unpacks to (its single top-level folder). */
  folder: string;
  /** Files that must exist after unpacking (relative to the model folder). */
  files: string[];
  languages: string[];
  /** Feed this much silence before the speech of every recording. */
  leadSilenceSec: number;
  /** Whether the stream takes a `language` option. */
  perStreamLanguage: boolean;
  supportsHotwords: boolean;
  licence: Licence;
  /** A streaming (transducer) model's feature size and file names. */
  online?: OnlineFiles;
  /** No longer offered; still loads and downloads for older OpenHub versions. */
  legacy?: boolean;
  /** A Nemotron model: the heavy ones, measured and replaced by a lighter one when the level says so. */
  heavy?: boolean;
}

export interface OnlineFiles {
  featureDim: number;
  encoder: string;
  decoder: string;
  joiner: string;
}

/** Codes the multilingual Nemotron model knows (from the model's own prompt dictionary, one per language). */
export const MULTI_LANGUAGES = [
  'af-ZA', 'am-ET', 'ar', 'ay-BO', 'az-AZ', 'bg', 'bn-IN', 'cs', 'da', 'de', 'el', 'en', 'en-GB', 'es', 'es-ES', 'et', 'fa-IR', 'fi', 'fr', 'fr-CA',
  'gn-PY', 'gu-IN', 'ha-NG', 'haw-US', 'he-IL', 'hi', 'hr', 'hu', 'hy-AM', 'id-ID', 'ig-NG', 'it', 'ja-JP', 'ka-GE', 'km-KH', 'kn-IN', 'ko', 'ku-TR',
  'ky-KG', 'ln-CD', 'lt', 'lv', 'mi-NZ', 'ml-IN', 'mr-IN', 'ms-MY', 'mt-MT', 'nah-MX', 'nb', 'ne-NP', 'nl', 'nn', 'no', 'ny-MW', 'or-KE', 'pl', 'pt',
  'pt-BR', 'qu-PE', 'ro', 'ru', 'rw-RW', 'si-LK', 'sk', 'sl', 'sm-WS', 'so-SO', 'sv', 'sw-KE', 'ta-IN', 'te-IN', 'tg-TJ', 'th-TH', 'to-TO', 'tr', 'uk',
  'ur-PK', 'uz-UZ', 'vi-VN', 'yo-NG', 'zh-CN', 'zh-TW', 'zu-ZA',
];

const TRANSDUCER_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt'];
const NEMOTRON_ONLINE: OnlineFiles = { featureDim: 128, encoder: 'encoder.int8.onnx', decoder: 'decoder.int8.onnx', joiner: 'joiner.int8.onnx' };
const XASR_ONLINE: OnlineFiles = { featureDim: 80, encoder: 'encoder.int8.onnx', decoder: 'decoder.onnx', joiner: 'joiner.int8.onnx' };

export const MODELS: Record<ModelId, ModelSpec> = {
  'nemotron-en': {
    id: 'nemotron-en',
    name: 'Nemotron Speech Streaming (English)',
    kind: 'online-transducer',
    archive: {
      file: 'sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25.tar.bz2',
      sizeBytes: 463_945_051,
      sha256: '78e2b79fcf7271553a74402a76b771b09ea40117a39566a79f52235b23db6358',
    },
    folder: 'sherpa-onnx-nemotron-speech-streaming-en-0.6b-560ms-int8-2026-04-25',
    files: TRANSDUCER_FILES,
    languages: ['en'],
    leadSilenceSec: 0.5,
    perStreamLanguage: false,
    supportsHotwords: true,
    online: NEMOTRON_ONLINE,
    legacy: true,
    heavy: true,
    licence: {
      name: 'NVIDIA Open Model License',
      url: 'https://www.nvidia.com/en-us/agreements/enterprise-software/nvidia-open-model-license/',
      notice: 'Licensed by NVIDIA Corporation under the NVIDIA Open Model License',
    },
  },
  'nemotron-multi': {
    id: 'nemotron-multi',
    name: 'Nemotron 3.5 ASR Streaming (English and about 80 other languages)',
    kind: 'online-transducer',
    archive: {
      file: 'sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11.tar.bz2',
      sizeBytes: 475_271_763,
      sha256: 'c6bf5e0df765f9d5b43bc9e0536d4b4b3e7d40bdf5ecf13e45f134c51c05ae3a',
    },
    folder: 'sherpa-onnx-nemotron-3.5-asr-streaming-0.6b-560ms-int8-2026-06-11',
    files: TRANSDUCER_FILES,
    languages: MULTI_LANGUAGES,
    leadSilenceSec: 0.5,
    perStreamLanguage: true,
    supportsHotwords: true,
    online: NEMOTRON_ONLINE,
    heavy: true,
    licence: { name: 'OpenMDW License Agreement 1.1', url: 'https://github.com/OpenMDW/openmdw' },
  },
  'xasr-zh-en': {
    id: 'xasr-zh-en',
    name: 'X-ASR Streaming Zipformer, 480 ms (English and Chinese)',
    kind: 'online-transducer',
    archive: {
      file: 'sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05.tar.bz2',
      sizeBytes: 133_895_136,
      sha256: 'fa5f63d618e5a01526e275a358bb7772e403f84808a4769fba52cffd8160bf74',
    },
    folder: 'sherpa-onnx-x-asr-480ms-streaming-zipformer-transducer-zh-en-punct-int8-2026-06-05',
    files: ['encoder.int8.onnx', 'decoder.onnx', 'joiner.int8.onnx', 'tokens.txt'],
    languages: ['en', 'zh'],
    leadSilenceSec: 0,
    perStreamLanguage: false,
    supportsHotwords: true,
    online: XASR_ONLINE,
    licence: { name: 'Apache License 2.0', url: 'https://huggingface.co/GilgameshWind/X-ASR-zh-en' },
  },
  'moonshine-en': {
    id: 'moonshine-en',
    name: 'Moonshine Tiny (English, light)',
    kind: 'offline-moonshine',
    archive: {
      file: 'sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27.tar.bz2',
      sizeBytes: 29_858_559,
      sha256: '9ec31b342d8fa3240c3b81b8f82e1cf7e3ac467c93ca5a999b741d5887164f8d',
    },
    folder: 'sherpa-onnx-moonshine-tiny-en-quantized-2026-02-27',
    files: ['encoder_model.ort', 'decoder_model_merged.ort', 'tokens.txt'],
    languages: ['en'],
    leadSilenceSec: 0,
    perStreamLanguage: false,
    supportsHotwords: false,
    licence: { name: 'MIT License', url: 'https://github.com/moonshine-ai/moonshine/blob/main/LICENSE' },
  },
};

/** Silero VAD: finds pauses for Moonshine and BYOK, and lets only speech through to the streaming models. Downloaded with the first model. */
export const VAD_ASSET: Asset = {
  file: 'silero_vad.onnx',
  sizeBytes: 643_854,
  sha256: '9e2449e1087496d8d4caba907f23e0bd3f78d91fa552479bb9c23ac09cbb1fd6',
};
export const VAD_LICENCE: Licence = { name: 'MIT License', url: 'https://github.com/snakers4/silero-vad/blob/master/LICENSE' };

/** Where a model lives inside the add-on's storage folder. */
export const modelDir = (root: string, id: ModelId): string => path.join(root, 'models', id);
export const vadPath = (root: string): string => path.join(root, 'models', VAD_ASSET.file);
/** Written last, after every file was checked: a folder without it is an unfinished install. */
export const INSTALLED_MARKER = '.installed.json';

const isEnglish = (lang: string | undefined) => !lang || lang === 'auto' || /^en([-_]|$)/i.test(lang);

const isChinese = (lang: string | undefined) => !!lang && /^(zh|cmn|yue)([-_]|$)/i.test(lang);

/**
 * Which model to use when OpenHub does not name one: the multilingual Nemotron for any language,
 * else (English) the older English Nemotron, X-ASR or Moonshine; X-ASR for Chinese. Returns
 * undefined when none that fits is installed.
 */
export function chooseModel(language: string | undefined, installed: ReadonlySet<ModelId>): ModelId | undefined {
  const order: ModelId[] = isEnglish(language) ? ['nemotron-multi', 'nemotron-en', 'xasr-zh-en', 'moonshine-en'] : isChinese(language) ? ['nemotron-multi', 'xasr-zh-en'] : ['nemotron-multi'];
  return order.find((id) => installed.has(id));
}

/** A model that knows only some languages refuses the others instead of silently writing nonsense. */
export function languageFits(id: ModelId, language: string | undefined): boolean {
  if (MODELS[id].perStreamLanguage) return true;
  if (id === 'xasr-zh-en') return isEnglish(language) || isChinese(language);
  return isEnglish(language);
}

/**
 * The lighter model a heavy one moves to: X-ASR (it streams words too) when it is downloaded and
 * knows the language, else Moonshine for English. Undefined when neither fits.
 */
export function lighterModel(language: string | undefined, installed: ReadonlySet<ModelId>, hasVad: boolean): ModelId | undefined {
  if (installed.has('xasr-zh-en') && languageFits('xasr-zh-en', language)) return 'xasr-zh-en';
  if (installed.has('moonshine-en') && hasVad && languageFits('moonshine-en', language)) return 'moonshine-en';
  return undefined;
}

/**
 * What each level changes. `moveAbove`: a heavy model that needs more than this many seconds of
 * work for each second of speech is replaced by a lighter one (Infinity: never). Measured on a
 * four-core laptop (i7-7700HQ): Nemotron needs about 0.59 s on 1 thread and 0.43 s on 2.
 */
export const LEVEL_SETTINGS: Record<Level, { threads: (cpus: number) => number; idleMs: number; moveAbove: number; levelsPerSecond: number }> = {
  eco: { threads: () => 1, idleMs: 30_000, moveAbove: 0.5, levelsPerSecond: 10 },
  balanced: { threads: (cpus) => recognitionThreads(cpus), idleMs: 60_000, moveAbove: 0.9, levelsPerSecond: 15 },
  performance: { threads: (cpus) => recognitionThreads(cpus), idleMs: 180_000, moveAbove: Infinity, levelsPerSecond: 15 },
};

/**
 * How long X-ASR stays loaded: about 350 MB, a third of a Nemotron, so keeping it costs little and
 * saves a load. Eco gives the memory back as soon as before.
 */
const XASR_IDLE_MS: Record<Level, number> = { eco: LEVEL_SETTINGS.eco.idleMs, balanced: 5 * 60_000, performance: 10 * 60_000 };

/**
 * How long the engine process stays after a recording with `model`; undefined (the default) for
 * OpenHub versions without levels. `two`: a Nemotron is loaded beside it, after a switch.
 */
export function idleAfter(level: Level | undefined, model: ModelId | undefined, two = false): number | undefined {
  if (!level) return undefined;
  return model === 'xasr-zh-en' && !two ? XASR_IDLE_MS[level] : LEVEL_SETTINGS[level].idleMs;
}

/** A model loaded ahead (the pointer rested on the microphone button) and not used is unloaded after this long. */
export const WARM_IDLE_MS = 20_000;

/**
 * onnxruntime threads: never more than 2. Measured with Nemotron on a four-core laptop
 * (i7-7700HQ): 2 threads needed 0.43 s per second of speech and 4 threads 0.44 s, for about half
 * as much processor time again; 1 thread needed 0.59 s, too close to falling behind when the
 * editor is busy too.
 */
export const recognitionThreads = (cpus: number): number => (cpus <= 1 ? 1 : 2);

/**
 * onnxruntime's worker threads keep a core busy for a while after each piece of work, waiting for
 * the next one ("spinning"). Dictation hands them work for a fraction of every second, so that
 * wait is most of what they do: measured with Nemotron on 2 threads, 1.12 s of CPU for each second
 * of speech with spinning, 0.76 s without, at the same speed. sherpa-onnx reads onnxruntime
 * session options from a file named after the provider (`cpu:<file>`), `SessionConfig.` lines.
 */
export const ORT_CONFIG_FILE = 'onnxruntime.conf';
export const ORT_CONFIG = ['SessionConfig.session.intra_op.allow_spinning=0', 'SessionConfig.session.inter_op.allow_spinning=0', ''].join('\n');
/** The provider string for a model config: with the options file when there is one. */
export const cpuProvider = (configFile?: string): string => (configFile ? `cpu:${configFile}` : 'cpu');

/** The speech gate listens a little more keenly than the pause detector: a missed quiet word is worse than some extra work. */
export const GATE_THRESHOLD = 0.4;

/** The sherpa-onnx `OnlineRecognizer` config for a transducer model (plain object). */
export function onlineConfig(dir: string, threads: number, hotwordsFile?: string, provider = 'cpu', files: OnlineFiles = NEMOTRON_ONLINE): Record<string, unknown> {
  return {
    featConfig: { sampleRate: 16000, featureDim: files.featureDim },
    modelConfig: {
      transducer: {
        encoder: path.join(dir, files.encoder),
        decoder: path.join(dir, files.decoder),
        joiner: path.join(dir, files.joiner),
      },
      tokens: path.join(dir, 'tokens.txt'),
      numThreads: threads,
      provider,
      debug: 0,
    },
    // Hotwords need beam search (measured: about 15% slower), so greedy otherwise.
    decodingMethod: hotwordsFile ? 'modified_beam_search' : 'greedy_search',
    maxActivePaths: 4,
    enableEndpoint: true,
    rule1MinTrailingSilence: 2.4,
    rule2MinTrailingSilence: 1.2,
    rule3MinUtteranceLength: 20,
    ...(hotwordsFile ? { hotwordsFile, hotwordsScore: 1.5 } : {}),
  };
}

export function moonshineConfig(dir: string, threads: number, provider = 'cpu'): Record<string, unknown> {
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      moonshine: { encoder: path.join(dir, 'encoder_model.ort'), mergedDecoder: path.join(dir, 'decoder_model_merged.ort') },
      tokens: path.join(dir, 'tokens.txt'),
      numThreads: threads,
      provider,
      debug: 0,
    },
  };
}

export function vadConfig(model: string, maxSpeechSec = 30, threshold = 0.5): Record<string, unknown> {
  return {
    sileroVad: { model, threshold, minSpeechDuration: 0.25, minSilenceDuration: 0.5, maxSpeechDuration: maxSpeechSec, windowSize: 512 },
    sampleRate: 16000,
    debug: false,
    numThreads: 1,
  };
}

/**
 * Pre-tokenised hotwords. The model bundles ship no BPE vocabulary, so sherpa-onnx cannot split
 * words itself; it accepts lines that are already tokens from tokens.txt. Greedy longest match
 * per word ("▁" marks a word start). A term that cannot be written in the model's tokens is left out.
 */
export function tokeniseHotwords(terms: readonly string[], tokensTxt: string): string[] {
  const vocab = new Set(
    tokensTxt
      .split('\n')
      .map((l) => l.replace(/\s+-?\d+\s*$/, ''))
      .filter(Boolean),
  );
  const lines: string[] = [];
  const seen = new Set<string>();
  for (const term of terms) {
    const toks: string[] = [];
    let ok = true;
    for (const w of term.split(/\s+/).filter(Boolean)) {
      let s = '\u2581' + w;
      while (s.length && ok) {
        let n = s.length;
        while (n > 0 && !vocab.has(s.slice(0, n))) n--;
        if (n === 0) ok = false;
        else {
          toks.push(s.slice(0, n));
          s = s.slice(n);
        }
      }
      if (!ok) break;
    }
    const line = toks.join(' ');
    if (ok && line && !seen.has(line)) {
      seen.add(line);
      lines.push(line);
    }
  }
  return lines;
}
