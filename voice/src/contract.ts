// The contract between OpenHub and OpenHub Voice.
//
// OpenHub runs where the workspace is (it may be in WSL, over SSH or in a container); this
// add-on always runs on the user's own machine, next to the microphone. Extension exports do not
// cross between the two extension hosts, commands do, so everything here is a command argument or
// a command result: plain JSON, no class instances, no functions. A command never throws across
// that boundary: a failure is `{ ok: false, error: { code, message } }`.
//
// Pure module: no vscode, no Node APIs. OpenHub's side of the same contract is documented in
// voice/README.md ("For OpenHub: the contract").

/**
 * Every model the add-on can load. `nemotron-en` is an older model (0.1.x): it still loads and
 * downloads for OpenHub versions that ask for it, but status marks it `legacy` and OpenHub 0.35 and
 * later no longer offer it.
 */
export const MODEL_IDS = ['nemotron-en', 'nemotron-multi', 'xasr-zh-en', 'moonshine-en'] as const;
export type ModelId = (typeof MODEL_IDS)[number];

export type MicState = 'unknown' | 'ok' | 'denied' | 'none';

export interface Licence {
  name: string;
  url: string;
  notice?: string;
}

export interface ModelStatus {
  id: ModelId;
  name: string;
  languages: string[];
  sizeBytes: number;
  installed: boolean;
  licence: Licence;
  /** No longer offered: kept so that a copy already downloaded still works, and can be removed. */
  legacy?: boolean;
}

/** How hard dictation may make the computer work. */
export const LEVELS = ['eco', 'balanced', 'performance'] as const;
export type Level = (typeof LEVELS)[number];

/**
 * What the add-on measured on this computer: how many seconds of work a Nemotron model needed for
 * each second of speech, and the lighter model it now starts with because of that (none when it
 * keeps up). Kept until `forgetSpeed` ("Measure again").
 */
export interface SpeedNote {
  model: ModelId;
  /** Seconds of work per second of speech, measured 3 to 15 s into a recording. */
  workPerSecond: number;
  threads: number;
  /** The level the measurement was taken at. */
  level: Level;
  /** The model it moved to, when it moved. */
  movedTo?: ModelId;
  at: string;
}

export interface Status {
  version: string;
  platform: string;
  arch: string;
  supported: boolean;
  mic: MicState;
  models: ModelStatus[];
  /** 0.2.0 and later: what was measured on this computer, newest first (one per model and thread count). */
  speed?: SpeedNote[];
  /** 0.2.1 and later: `openhubVoice.warm` is there. */
  warm?: true;
}

export type ErrorCode =
  | 'bad_args'
  | 'unknown_model'
  | 'not_installed'
  | 'language'
  | 'busy'
  | 'no_session'
  | 'no_openhub'
  | 'unsupported'
  | 'mic'
  | 'download'
  | 'internal';

export interface Failure {
  ok: false;
  error: { code: ErrorCode; message: string };
}
export type Result<T extends object = object> = ({ ok: true } & T) | Failure;

export const fail = (code: ErrorCode, message: string): Failure => ({ ok: false, error: { code, message } });

export interface ByokConfig {
  baseUrl: string;
  model: string;
  apiKey: string;
  headers?: Record<string, string>;
}

export interface StartArgs {
  sessionId: string;
  source: 'local' | 'byok';
  model?: ModelId;
  language?: string;
  hotwords?: string[];
  useHotwords?: boolean;
  byok?: ByokConfig;
  /** 0.1.x: switch to the light model when the computer can't keep up. Used only when `level` is not given. */
  autoFallback?: boolean;
  /** 0.2.0 and later. An add-on older than that ignores it. */
  level?: Level;
}

export interface StopArgs {
  sessionId: string;
  cancel: boolean;
  reason?: 'user' | 'hidden';
}

export type StopReason = 'user' | 'cancel' | 'silence' | 'limit' | 'hidden' | 'error' | 'mic';

/** What the add-on sends to OpenHub's `openhub.voiceEvent` command, one object per call. */
export type VoiceEvent =
  | { sessionId: string; type: 'level'; value: number }
  | { sessionId: string; type: 'partial'; text: string }
  | { sessionId: string; type: 'final'; text: string }
  /** `cause` (0.2.2): the network, when the request with the user's own key could not get through. */
  | { sessionId: string; type: 'stopped'; reason: StopReason; message?: string; cause?: 'proxy' | 'certificate' }
  /**
   * 0.2.1 and later. `loading`: the microphone is open and the speech model is still being loaded;
   * what is said is kept and becomes text once it is `ready`. Not sent when the model was loaded
   * already. OpenHub versions that do not know it ignore it.
   */
  | { sessionId: string; type: 'model'; state: 'loading' | 'ready' }
  /** Sent once when the add-on starts, so OpenHub sees it at once after an install. OpenHub 0.31.0 ignores it. */
  | { type: 'ready'; version: string }
  | { type: 'download'; id: ModelId; received: number; total: number; done?: boolean; error?: string; /** 0.2.2: what a fix can be offered for. */ cause?: 'proxy' | 'certificate' }
  /**
   * The add-on moved to a lighter model (0.1.x: always `moonshine-en`). `remembered`: at the start
   * of the recording, because of an earlier measurement on this computer; nothing to announce then.
   */
  | { sessionId: string; type: 'fallback'; to: ModelId; why: string; from?: ModelId; remembered?: boolean };

/** The command OpenHub registers to receive events. */
export const OPENHUB_EVENT_COMMAND = 'openhub.voiceEvent';

/** Limits on one recording. */
export const LIMITS = {
  /** Stop by itself after this long without a recognised word. */
  silenceMs: 60_000,
  /** Stop by itself after this long in total. */
  totalMs: 10 * 60_000,
  /** At most this many level events per second (Balanced and Performance; Eco sends 10). */
  levelsPerSecond: 15,
};

// ---------------------------------------------------------------------------------------------
// Argument validation. Arguments come from another extension: check every field, keep only the
// ones we know, and say exactly which one is wrong.

/** `openhubVoice.warm`: which model to load. The same fields as a local recording, without `sessionId`. */
export type WarmArgs = Omit<StartArgs, 'sessionId' | 'byok'>;
/** `ready`: loaded. `busy`: a recording took over, or is running. `failed`: it could not be loaded; the next recording says why. */
export type WarmState = 'ready' | 'busy' | 'failed';

type Parsed<T> = { ok: true; value: T } | Failure;

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const isStr = (v: unknown, max = 512): v is string => typeof v === 'string' && v.length > 0 && v.length <= max;

export const isModelId = (v: unknown): v is ModelId => typeof v === 'string' && (MODEL_IDS as readonly string[]).includes(v);

/** `auto`, or a language code such as `de`, `pt-BR`, `zh-CN`, `haw-US`. */
export const isLanguage = (v: unknown): v is string => typeof v === 'string' && (v === 'auto' || /^[a-zA-Z]{2,3}([-_][a-zA-Z]{2,4})?$/.test(v));

export function parseModelArgs(raw: unknown): Parsed<{ id: ModelId }> {
  if (!isObj(raw)) return fail('bad_args', 'Expected an object such as { id: "nemotron-en" }.');
  if (!isModelId(raw.id)) return fail('unknown_model', `Unknown model id ${JSON.stringify(raw.id)}. Known: ${MODEL_IDS.join(', ')}.`);
  return { ok: true, value: { id: raw.id } };
}

const MAX_HOTWORDS = 100;

export function parseStartArgs(raw: unknown): Parsed<StartArgs> {
  if (!isObj(raw)) return fail('bad_args', 'Expected an object with sessionId and source.');
  if (!isStr(raw.sessionId, 200)) return fail('bad_args', 'sessionId must be a non-empty string (at most 200 characters).');
  if (raw.source !== 'local' && raw.source !== 'byok') return fail('bad_args', 'source must be "local" or "byok".');
  const out: StartArgs = { sessionId: raw.sessionId, source: raw.source };
  if (raw.model !== undefined) {
    if (!isModelId(raw.model)) return fail('unknown_model', `Unknown model id ${JSON.stringify(raw.model)}. Known: ${MODEL_IDS.join(', ')}.`);
    out.model = raw.model;
  }
  if (raw.language !== undefined) {
    if (!isLanguage(raw.language)) return fail('language', 'language must be "auto" or a language code such as "de" or "pt-BR".');
    out.language = raw.language;
  }
  if (raw.hotwords !== undefined) {
    if (!Array.isArray(raw.hotwords) || !raw.hotwords.every((w) => typeof w === 'string')) return fail('bad_args', 'hotwords must be an array of strings.');
    out.hotwords = (raw.hotwords as string[])
      .map((w) => w.trim())
      .filter((w) => w.length > 0 && w.length <= 64)
      .slice(0, MAX_HOTWORDS);
  }
  if (raw.useHotwords !== undefined) {
    if (typeof raw.useHotwords !== 'boolean') return fail('bad_args', 'useHotwords must be true or false.');
    out.useHotwords = raw.useHotwords;
  }
  if (raw.level !== undefined) {
    if (!(LEVELS as readonly unknown[]).includes(raw.level)) return fail('bad_args', `level must be one of ${LEVELS.join(', ')}.`);
    out.level = raw.level as Level;
  }
  if (raw.autoFallback !== undefined) {
    if (typeof raw.autoFallback !== 'boolean') return fail('bad_args', 'autoFallback must be true or false.');
    out.autoFallback = raw.autoFallback;
  }
  if (raw.source === 'byok') {
    const b = raw.byok;
    if (!isObj(b)) return fail('bad_args', 'source "byok" needs byok: { baseUrl, model, apiKey }.');
    if (!isStr(b.baseUrl, 2048)) return fail('bad_args', 'byok.baseUrl must be a URL.');
    let url: URL;
    try {
      url = new URL(b.baseUrl);
    } catch {
      return fail('bad_args', 'byok.baseUrl is not a valid URL.');
    }
    if (url.protocol !== 'https:' && url.protocol !== 'http:') return fail('bad_args', 'byok.baseUrl must start with https:// or http://.');
    if (!isStr(b.model, 200)) return fail('bad_args', 'byok.model must be a non-empty string.');
    if (typeof b.apiKey !== 'string' || b.apiKey.length > 8192) return fail('bad_args', 'byok.apiKey must be a string.');
    const headers: Record<string, string> = {};
    if (b.headers !== undefined) {
      if (!isObj(b.headers)) return fail('bad_args', 'byok.headers must be an object of strings.');
      for (const [k, v] of Object.entries(b.headers)) {
        if (typeof v !== 'string' || !/^[A-Za-z0-9!#$%&'*+.^_`|~-]+$/.test(k) || /[\r\n]/.test(v)) return fail('bad_args', `byok.headers.${k} is not a valid header.`);
        headers[k] = v;
      }
    }
    out.byok = { baseUrl: b.baseUrl, model: b.model, apiKey: b.apiKey, ...(b.headers !== undefined ? { headers } : {}) };
  } else if (raw.byok !== undefined) {
    return fail('bad_args', 'byok is only for source "byok".');
  }
  return { ok: true, value: out };
}

export function parseWarmArgs(raw: unknown): Parsed<WarmArgs> {
  if (!isObj(raw)) return fail('bad_args', 'Expected an object with source "local".');
  if (raw.source !== 'local') return fail('bad_args', 'Only a model on this computer can be loaded ahead: source must be "local".');
  const p = parseStartArgs({ ...raw, sessionId: 'warm' });
  if (!p.ok) return p;
  const { sessionId: _s, ...value } = p.value;
  return { ok: true, value };
}

export function parseStopArgs(raw: unknown): Parsed<StopArgs> {
  if (!isObj(raw)) return fail('bad_args', 'Expected an object with sessionId and cancel.');
  if (!isStr(raw.sessionId, 200)) return fail('bad_args', 'sessionId must be a non-empty string.');
  if (typeof raw.cancel !== 'boolean') return fail('bad_args', 'cancel must be true or false.');
  if (raw.reason !== undefined && raw.reason !== 'user' && raw.reason !== 'hidden') return fail('bad_args', 'reason must be "user" or "hidden".');
  return { ok: true, value: { sessionId: raw.sessionId, cancel: raw.cancel, ...(raw.reason ? { reason: raw.reason } : {}) } };
}

/** Turns anything thrown into a Failure, so a command never throws across the boundary. */
export function toFailure(e: unknown, code: ErrorCode = 'internal'): Failure {
  const message = e instanceof Error ? e.message : String(e);
  return fail(code, message || 'Something went wrong in OpenHub Voice.');
}
