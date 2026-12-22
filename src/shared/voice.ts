/**
 * Dictation. VS Code webviews cannot use the microphone, and OpenHub runs on the workspace side
 * (in WSL or over SSH there is no microphone there), so recording and speech-to-text live in a
 * separate extension, OpenHub Voice (`rohit-chandra.openhub-voice`, `extensionKind: ui`). OpenHub
 * only offers it and talks to it through commands, which cross the local/remote boundary.
 *
 * This file holds the contract both sides keep (mirror it in the add-on), the view state of the
 * chat, and the pure parts: merging heard text into the message box, the messages for each way a
 * recording ends, the shortcut's tap and hold, and the ribbon's geometry. Pure: no `vscode`, no Node.
 */

/* ------------------------------------------------------------------ contract */

export const VOICE_EXTENSION_ID = 'rohit-chandra.openhub-voice';
export const VOICE_MARKETPLACE_URL = 'https://marketplace.visualstudio.com/items?itemName=rohit-chandra.openhub-voice';

/** Commands the add-on registers. Each returns JSON; a failure is `{ ok: false, error: { code, message } }`. */
export const VOICE_COMMANDS = {
  status: 'openhubVoice.status',
  downloadModel: 'openhubVoice.downloadModel',
  cancelDownload: 'openhubVoice.cancelDownload',
  removeModel: 'openhubVoice.removeModel',
  start: 'openhubVoice.start',
  stop: 'openhubVoice.stop',
  test: 'openhubVoice.test',
  /** OpenHub Voice 0.2.0 and later: forget what was measured on this computer ("Measure again"). */
  forgetSpeed: 'openhubVoice.forgetSpeed',
  /** OpenHub Voice 0.2.1 and later (`status.warm`): load the model, without the microphone. Answers once it is loaded. */
  warm: 'openhubVoice.warm',
} as const;
export type VoiceCommand = keyof typeof VOICE_COMMANDS;

/** The command OpenHub registers; the add-on calls it with one `VoiceEvent`. */
export const VOICE_EVENT_COMMAND = 'openhub.voiceEvent';

export type VoiceModelId = 'nemotron-en' | 'nemotron-multi' | 'xasr-zh-en' | 'moonshine-en';
/** The models the settings offer, most accurate first. */
export const VOICE_MODEL_IDS: VoiceModelId[] = ['nemotron-multi', 'xasr-zh-en', 'moonshine-en'];
/** The older English model (OpenHub Voice 0.1.x): still used while it is the only Nemotron on the computer, and offered for removal. */
export const LEGACY_MODEL_ID: VoiceModelId = 'nemotron-en';
const ALL_MODEL_IDS: VoiceModelId[] = [...VOICE_MODEL_IDS, LEGACY_MODEL_ID];
export type MicState = 'unknown' | 'ok' | 'denied' | 'none';

export interface VoiceLicence {
  name: string;
  url: string;
  /** A line the licence asks to show (an attribution). */
  notice?: string;
}

export interface VoiceModel {
  id: VoiceModelId;
  name: string;
  /** BCP 47 codes, or `['*']` for a model that detects the language. */
  languages: string[];
  sizeBytes: number;
  installed: boolean;
  licence: VoiceLicence;
  /** No longer offered (OpenHub Voice 0.2.0 and later say so). */
  legacy?: boolean;
}

/** How hard dictation may make the computer work. */
export type DictationLevel = 'eco' | 'balanced' | 'performance';
export const DICTATION_LEVELS: DictationLevel[] = ['eco', 'balanced', 'performance'];

/** OpenHub Voice 0.2.0 and later: what it measured on this computer. */
export interface VoiceSpeedNote {
  model: VoiceModelId | string;
  /** Seconds of work per second of speech. */
  workPerSecond: number;
  threads: number;
  level: DictationLevel;
  /** The lighter model it moved to, when it moved. */
  movedTo?: VoiceModelId | string;
  at: string;
}

/** `openhubVoice.status()`. */
export interface VoiceStatus {
  version: string;
  /** The add-on's machine (the user's own computer, also in remote windows): `win32`, `darwin`, `linux`. */
  platform: string;
  arch: string;
  /** Whether this machine can run the models on it at all. */
  supported: boolean;
  mic: MicState;
  models: VoiceModel[];
  /** OpenHub Voice 0.2.0 and later: measurements, newest first. */
  speed?: VoiceSpeedNote[];
  /** OpenHub Voice 0.2.1 and later: the `warm` command is there. */
  warm?: boolean;
}

export interface VoiceByok {
  baseUrl: string;
  model: string;
  /** In memory, for this one recording. Never written anywhere by either side. */
  apiKey: string;
  headers?: Record<string, string>;
}

/** `openhubVoice.start(args)`. */
export interface VoiceStartArgs {
  sessionId: string;
  source: 'local' | 'byok';
  model?: VoiceModelId;
  /** BCP 47, or `auto`. */
  language?: string;
  hotwords?: string[];
  useHotwords?: boolean;
  byok?: VoiceByok;
  /** For OpenHub Voice 0.1.x, which knows no levels. */
  autoFallback?: boolean;
  /** OpenHub Voice 0.2.0 and later. */
  level?: DictationLevel;
}

/** `openhubVoice.warm(args)`: what the next recording on this computer would ask for. */
export type VoiceWarmArgs = Omit<VoiceStartArgs, 'sessionId' | 'byok'>;

export type StopRequestReason = 'user' | 'hidden';
/** `openhubVoice.stop(args)`. */
export interface VoiceStopArgs {
  sessionId: string;
  cancel: boolean;
  reason?: StopRequestReason;
}

/** `openhubVoice.test()`: a short recording; `peakLevel` 0..1. `message`: what to tell the user ("very quiet", a permission hint). */
export interface VoiceTestResult {
  ok: boolean;
  mic: MicState;
  peakLevel: number;
  message?: string;
}

/**
 * The add-on's error codes. `not_installed` is about a speech model; `language` is an English-only
 * model asked for another language; `no_openhub` means the add-on cannot see `openhub.voiceEvent`.
 */
export type VoiceErrorCode = 'bad_args' | 'unknown_model' | 'not_installed' | 'language' | 'busy' | 'no_session' | 'no_openhub' | 'unsupported' | 'mic' | 'download' | 'internal';
/** OpenHub's own code, never sent by the add-on: its command is not there (not installed, or turned off). */
export const NO_ADDON = 'no_addon';
/** VS Code's error for a command nobody registered ("command 'x' not found"), as opposed to one that failed. */
export const isMissingCommand = (message: string): boolean => /not found|command .* not/i.test(message);
export interface VoiceError {
  code: VoiceErrorCode | typeof NO_ADDON;
  message: string;
}
export type VoiceResult<T> = ({ ok: true } & T) | { ok: false; error: VoiceError };

/** OpenHub Voice 0.2.2 and later: a network problem that VS Code's proxy settings may solve. */
export type NetCause = 'proxy' | 'certificate';
const PROXY_FIX: DictationLine['fix'] = { kind: 'proxySettings', label: 'Open proxy settings' };
export const isNetCause = (v: unknown): v is NetCause => v === 'proxy' || v === 'certificate';

/** The line for a model that could not be downloaded. */
export function downloadFailedLine(error: string, cause?: unknown): DictationLine {
  return { level: 'error', text: `The speech model could not be downloaded. ${error.replace(/\.$/, '')}.`, fix: isNetCause(cause) ? PROXY_FIX : { kind: 'settings', label: 'Try again in Dictation settings' } };
}

export type StopReason = 'user' | 'cancel' | 'silence' | 'limit' | 'hidden' | 'error' | 'mic';

/** What the add-on tells OpenHub through `openhub.voiceEvent`. */
export type VoiceEvent =
  /** Microphone level 0..1, at most 15 a second. */
  | { sessionId: string; type: 'level'; value: number }
  /** The current, unfinished phrase only; '' once it is final. */
  | { sessionId: string; type: 'partial'; text: string }
  /** Everything final since the start: each one begins with the one before. */
  | { sessionId: string; type: 'final'; text: string }
  | { sessionId: string; type: 'stopped'; reason: StopReason; message?: string; cause?: NetCause }
  /** OpenHub Voice 0.2.1 and later: the microphone records while the model is still loading, then the model is there. */
  | { sessionId: string; type: 'model'; state: 'loading' | 'ready' }
  /** The add-on has started (0.1.1 and later): at VS Code's start, or right after it was installed. */
  | { type: 'ready'; version: string }
  /** Download progress; `done` once it is there (at once when it already was), `error` (with `received: 0`) when it failed. */
  | { type: 'download'; id: VoiceModelId; received: number; total: number; done?: boolean; error?: string; cause?: NetCause }
  /**
   * The add-on moved to a lighter model, 3 to 15 s into a recording, or (`remembered`, 0.2.0) at its
   * start because of an earlier measurement on this computer. 0.1.x only ever moves to Moonshine.
   */
  | { sessionId: string; type: 'fallback'; to: VoiceModelId | string; why: string; from?: VoiceModelId | string; remembered?: boolean };

/** Whether a value the add-on sent is a `VoiceEvent` OpenHub knows. */
export function isVoiceEvent(v: unknown): v is VoiceEvent {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  switch (e.type) {
    case 'level':
      return typeof e.sessionId === 'string' && typeof e.value === 'number';
    case 'partial':
    case 'final':
      return typeof e.sessionId === 'string' && typeof e.text === 'string';
    case 'stopped':
      return typeof e.sessionId === 'string' && typeof e.reason === 'string';
    case 'model':
      return typeof e.sessionId === 'string' && (e.state === 'loading' || e.state === 'ready');
    case 'ready':
      return typeof e.version === 'string';
    case 'download':
      return typeof e.id === 'string' && typeof e.received === 'number' && typeof e.total === 'number';
    case 'fallback':
      return typeof e.sessionId === 'string' && typeof e.to === 'string';
    default:
      return false;
  }
}

/* -------------------------------------------------------------- the models */

/**
 * What OpenHub says about each model before the add-on has told it more. Sizes as the add-on
 * ships them. `languages`: `all`, or the language families it knows.
 */
export const MODEL_INFO: Record<VoiceModelId, { name: string; note: string; sizeBytes: number; languages: 'all' | ('en' | 'zh')[]; legacy?: boolean }> = {
  'nemotron-multi': { name: 'Nemotron · all languages', note: 'Most accurate. English and about 80 other languages, words appear as you speak. About 1 GB of memory.', sizeBytes: 475_000_000, languages: 'all' },
  'xasr-zh-en': { name: 'X-ASR · balanced', note: 'English and Chinese, words appear as you speak. About 350 MB of memory.', sizeBytes: 134_000_000, languages: ['en', 'zh'] },
  'moonshine-en': { name: 'Moonshine · light', note: 'English. Smallest and fastest, for older laptops. About 200 MB of memory.', sizeBytes: 30_000_000, languages: ['en'] },
  'nemotron-en': { name: 'Nemotron · English', note: 'The older English model.', sizeBytes: 464_000_000, languages: ['en'], legacy: true },
};

export function isModelId(v: unknown): v is VoiceModelId {
  return typeof v === 'string' && (ALL_MODEL_IDS as string[]).includes(v);
}

/** "464 MB", "30 MB", "1.2 GB". */
export function sizeLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  if (bytes >= 1_000_000_000) return `${(bytes / 1_000_000_000).toFixed(1)} GB`;
  return `${Math.max(1, Math.round(bytes / 1_000_000))} MB`;
}

/* ------------------------------------------------------------ settings */

export type DictationSource = 'local' | 'byok';
export type WhenStopped = 'keep' | 'send';
export type ByokProvider = 'openai' | 'groq' | 'custom';

export const BYOK_PROVIDERS: Record<ByokProvider, { name: string; baseUrl: string; model: string }> = {
  openai: { name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini-transcribe' },
  groq: { name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', model: 'whisper-large-v3-turbo' },
  custom: { name: 'Custom endpoint', baseUrl: '', model: '' },
};

export interface DictationSettings {
  showButton: boolean;
  source: DictationSource;
  model: VoiceModelId;
  /** '' = the same as VS Code; else a BCP 47 code, or `auto`. */
  language: string;
  whenStopped: WhenStopped;
  /** Processor use: Eco, Balanced or Performance. */
  level: DictationLevel;
  useHotwords: boolean;
  byok: { provider: ByokProvider; baseUrl: string; model: string };
}

export const DEFAULT_DICTATION_SETTINGS: DictationSettings = {
  showButton: true,
  source: 'local',
  model: 'nemotron-multi',
  language: '',
  whenStopped: 'keep',
  level: 'balanced',
  useHotwords: false,
  byok: { provider: 'openai', baseUrl: '', model: '' },
};

/** Settings as read from VS Code, with anything unknown set back to its default. */
export function dictationSettings(read: <T>(key: string, fallback: T) => T): DictationSettings {
  const d = DEFAULT_DICTATION_SETTINGS;
  const provider = read<string>('dictation.byok.provider', d.byok.provider);
  const model = read<string>('dictation.model', d.model);
  return {
    showButton: read<boolean>('dictation.showButton', d.showButton) !== false,
    source: read<string>('dictation.source', d.source) === 'byok' ? 'byok' : 'local',
    model: isModelId(model) ? model : d.model,
    language: String(read<string>('dictation.language', d.language) ?? '').trim(),
    whenStopped: read<string>('dictation.whenStopped', d.whenStopped) === 'send' ? 'send' : 'keep',
    level: dictationLevel(read<string>('dictation.level', d.level)),
    useHotwords: read<boolean>('dictation.useHotwords', d.useHotwords) === true,
    byok: {
      provider: provider === 'groq' || provider === 'custom' ? provider : 'openai',
      baseUrl: String(read<string>('dictation.byok.baseUrl', '') ?? '').trim(),
      model: String(read<string>('dictation.byok.model', '') ?? '').trim(),
    },
  };
}

export function dictationLevel(v: unknown): DictationLevel {
  return DICTATION_LEVELS.includes(v as DictationLevel) ? (v as DictationLevel) : 'balanced';
}

/** The endpoint and model a recording with the user's key uses. */
export function byokTarget(s: DictationSettings['byok']): { baseUrl: string; model: string } {
  const p = BYOK_PROVIDERS[s.provider];
  return { baseUrl: (s.baseUrl || p.baseUrl).replace(/\/+$/, ''), model: s.model || p.model };
}

/** The language a recording asks for: the setting, else VS Code's speech language, else its display language. */
export function dictationLanguage(setting: string, speechLanguage: string | undefined, displayLanguage: string | undefined): string {
  if (setting) return setting;
  const speech = (speechLanguage ?? '').trim();
  if (speech && speech !== 'auto') return speech;
  return (displayLanguage ?? '').trim() || 'en';
}

/** Whether a language is English (so an English model can hear it). */
export function isEnglish(lang: string): boolean {
  return /^en(\b|-|_|$)/i.test(lang.trim());
}

export function isChinese(lang: string): boolean {
  return /^(zh|cmn|yue)(\b|-|_|$)/i.test(lang.trim());
}

/** Whether a model understands a language (`auto`: only a model that detects it). */
export function modelKnows(id: VoiceModelId, language: string): boolean {
  const l = MODEL_INFO[id].languages;
  if (l === 'all') return true;
  if (language === 'auto') return false;
  return (l.includes('en') && isEnglish(language)) || (l.includes('zh') && isChinese(language));
}

/**
 * Which model a recording on this computer uses: the one chosen, or Nemotron · all languages when
 * the chosen one does not know the language. The older English Nemotron (chosen before 0.35, or
 * the only Nemotron downloaded) stands in for Nemotron · all languages in English until that is
 * downloaded, so nobody has to download 475 MB to keep dictating.
 */
export function modelFor(chosen: VoiceModelId, language: string, installed?: (id: VoiceModelId) => boolean): VoiceModelId {
  let id: VoiceModelId = chosen === LEGACY_MODEL_ID ? 'nemotron-multi' : chosen;
  if (!modelKnows(id, language)) id = 'nemotron-multi';
  if (id === 'nemotron-multi' && installed && !installed('nemotron-multi') && installed(LEGACY_MODEL_ID) && modelKnows(LEGACY_MODEL_ID, language)) return LEGACY_MODEL_ID;
  return id;
}

/** "Nemotron", "X-ASR", "Moonshine": the family name, for lines about switching. */
export function modelShortName(id: string): string {
  return isModelId(id) ? MODEL_INFO[id].name.split(' · ')[0] : id;
}

/**
 * The line under Processor use: what this computer does at this level, from the add-on's
 * measurements (0.2.0). `measured` says whether "Measure again" makes sense.
 */
export function speedLine(status: VoiceStatus | undefined, level: DictationLevel, model: VoiceModelId): { text: string; measured: boolean } {
  const name = MODEL_INFO[model].name;
  if (level === 'performance') return { text: `On this computer: ${name}, on every recording.`, measured: false };
  if (model !== 'nemotron-multi' && model !== LEGACY_MODEL_ID) return { text: `On this computer: ${name}. Only Nemotron is ever replaced by a lighter model.`, measured: false };
  if (!status) return { text: '', measured: false };
  if (!status.speed) return { text: `${modelShortName(model)} is measured during your first recording here.`, measured: false };
  const note = status.speed.find((n) => n.model === model && n.level === level);
  if (!note) return { text: `${modelShortName(model)} is measured during your next recording here.`, measured: true };
  const work = `${note.workPerSecond.toFixed(2)} s of work for each second of speech`;
  if (note.movedTo) return { text: `On this computer: ${isModelId(note.movedTo) ? MODEL_INFO[note.movedTo].name : note.movedTo}, because ${modelShortName(model)} needed ${work}.`, measured: true };
  return { text: `On this computer: ${name} keeps up (${work}).`, measured: true };
}

/* ------------------------------------------------------------ view state */

export type AddonState = 'unknown' | 'absent' | 'installing' | 'present' | 'failed';

/** One line in the message box after a recording ended by itself or failed. */
export interface DictationLine {
  level: 'info' | 'warn' | 'error';
  text: string;
  /** The words after the text that do something ("Click the mic to go on." is only words). */
  hint?: string;
  fix?: { kind: 'micSettings' | 'settings' | 'marketplace' | 'proxySettings'; label: string };
}

export interface DictationView {
  addon: AddonState;
  /** Why the install failed. */
  addonError: string | undefined;
  settings: DictationSettings;
  /** From the add-on's status; empty until it answers. */
  status: VoiceStatus | undefined;
  /** Show "Talk instead of typing" on the welcome screen. */
  welcome: boolean;
  /** The card over the message box: the add-on is missing, or the speech model is. */
  card: 'addon' | 'model' | undefined;
  /** A model being downloaded. */
  download: { id: VoiceModelId; received: number; total: number } | undefined;
  /** A recording in progress (from Start until the add-on says it stopped). */
  recording:
    | {
        sessionId: string;
        startedAt: number;
        source: DictationSource;
        model?: VoiceModelId;
        /** The speech model is still loading; what is said is kept. */
        loading?: boolean;
        /** Stop was asked for; the last words are still coming. */
        finishing?: boolean;
      }
    | undefined;
  /** The speech model is being loaded because the pointer rests on the mic. Nothing records. */
  warming?: boolean;
  line: DictationLine | undefined;
  /** "Test with a short recording". */
  test: { running: true } | { running: false; ok: boolean; mic: MicState; peak: number; error?: string; message?: string } | undefined;
  /** A key for the chosen provider is saved: OpenHub's own for that provider, or one for dictation. */
  key: { saved: boolean; shared: boolean };
  /** The language "Same as VS Code" means here. */
  vscodeLanguage: string;
  shortcut: string;
}

export const DICTATION_SHORTCUT = 'Ctrl+Shift+Space';

export const NO_DICTATION: DictationView = {
  addon: 'unknown',
  addonError: undefined,
  settings: DEFAULT_DICTATION_SETTINGS,
  status: undefined,
  welcome: false,
  card: undefined,
  download: undefined,
  recording: undefined,
  line: undefined,
  test: undefined,
  key: { saved: false, shared: false },
  vscodeLanguage: 'en',
  shortcut: DICTATION_SHORTCUT,
};

/** What the webview asks for. */
export type DictationAction =
  /** The mic button or the shortcut: start (or offer what is missing), or stop when recording. */
  | { kind: 'mic' }
  /** The pointer rests on the mic: load the speech model, nothing else. */
  | { kind: 'warm' }
  | { kind: 'stop'; cancel: boolean }
  /** The welcome line and the add-on card. */
  | { kind: 'offer'; answer: 'show' | 'install' | 'marketplace' | 'later' | 'never' | 'close' }
  /** The speech model card. */
  | { kind: 'model'; answer: 'download' | 'byok' | 'later' }
  | { kind: 'download'; id: VoiceModelId }
  | { kind: 'cancelDownload' }
  | { kind: 'removeModel'; id: VoiceModelId }
  /** Forget what was measured on this computer. */
  | { kind: 'measureAgain' }
  | { kind: 'set'; settings: Partial<Omit<DictationSettings, 'byok'>> & { byok?: Partial<DictationSettings['byok']> } }
  /** Add or replace the key for the chosen provider (a VS Code password box). */
  | { kind: 'key' }
  | { kind: 'test' }
  | { kind: 'uninstall' }
  | { kind: 'keybindings' }
  | { kind: 'fix' }
  | { kind: 'dismissLine' }
  /** The settings sheet opened: ask the add-on again. */
  | { kind: 'refresh' };

/* ------------------------------------------------- the text in the message box */

/**
 * A recording's text in the message box. The box's text is split at the cursor when the
 * recording starts; what is heard goes between the two halves, so the draft is kept around it.
 */
export interface DictationDraft {
  sessionId: string;
  /** The box as it was, for Esc. */
  original: string;
  before: string;
  after: string;
  /** Final text heard since the start. */
  final: string;
  /** Words of the current phrase that may still change. */
  interim: string;
}

export function startDraft(sessionId: string, text: string, caret: number = text.length): DictationDraft {
  const at = Math.max(0, Math.min(text.length, Number.isFinite(caret) ? caret : text.length));
  return { sessionId, original: text, before: text.slice(0, at), after: text.slice(at), final: '', interim: '' };
}

/** Partial and final text merged into the draft; other events leave it as it is. */
export function applyVoiceText(d: DictationDraft, e: VoiceEvent): DictationDraft {
  if (!('sessionId' in e) || e.sessionId !== d.sessionId) return d;
  if (e.type === 'partial') return { ...d, interim: e.text.replace(/\s+/g, ' ').trim() };
  if (e.type === 'final') {
    const final = e.text.replace(/\s+/g, ' ').trim();
    // Append-only: a final that drops words already final is a slip of the add-on; keep what was heard.
    return { ...d, final: final.length >= d.final.length || !d.final.startsWith(final) ? final : d.final, interim: '' };
  }
  return d;
}

const NO_SPACE_BEFORE = /^[\s.,;:!?)\]}'"’”]/;

/** The heard words with a space where the draft needs one around them. */
function spoken(d: DictationDraft, withInterim: boolean): { lead: string; words: string; interim: string; tail: string } {
  const words = d.final;
  const interim = withInterim ? d.interim : '';
  const all = [words, interim].filter(Boolean).join(' ');
  if (!all) return { lead: '', words: '', interim: '', tail: '' };
  const lead = d.before && !/\s$/.test(d.before) ? ' ' : '';
  const tail = d.after && !NO_SPACE_BEFORE.test(d.after) ? ' ' : '';
  return { lead, words, interim: words && interim ? ` ${interim}` : interim, tail };
}

/**
 * The box's text while recording: `text`, with the grey part (`interimStart`..`interimEnd`)
 * and where the cursor goes (after the final words, before the grey ones).
 */
export function draftView(d: DictationDraft): { text: string; caret: number; interimStart: number; interimEnd: number } {
  const p = spoken(d, true);
  const head = d.before + p.lead + p.words;
  const text = head + p.interim + p.tail + d.after;
  return { text, caret: head.length, interimStart: head.length, interimEnd: head.length + p.interim.length };
}

/** The box's text once the recording is over: words still in the air are kept as heard. */
export function finishDraft(d: DictationDraft): { text: string; caret: number; heard: string } {
  const folded = { ...d, final: [d.final, d.interim].filter(Boolean).join(' '), interim: '' };
  const p = spoken(folded, false);
  const head = d.before + p.lead + p.words;
  return { text: head + p.tail + d.after, caret: head.length, heard: folded.final };
}

/** Esc: the box exactly as it was before the recording. */
export function cancelDraft(d: DictationDraft): string {
  return d.original;
}

export function wordCount(text: string): number {
  return text.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
}

/** "Send it" sends only a message of three words or more; a cough or a "yes" stays in the box. */
export const AUTO_SEND_WORDS = 3;
export function shouldAutoSend(when: WhenStopped, reason: StopReason, heard: string): boolean {
  return when === 'send' && reason === 'user' && wordCount(heard) >= AUTO_SEND_WORDS;
}

/* -------------------------------------------------- how a recording ended */

/** Where the system's microphone permission is set; undefined where there is no one place (Linux). */
export function micSettingsUrl(platform: string | undefined): string | undefined {
  if (platform === 'win32') return 'ms-settings:privacy-microphone';
  if (platform === 'darwin') return 'x-apple.systempreferences:com.apple.preference.security?Privacy_Microphone';
  return undefined;
}

const GO_ON = 'Click the mic to go on.';

/**
 * The line for a microphone problem. Only the add-on's status says whether VS Code is not allowed
 * (`denied`) or there is no microphone (`none`). Anything else (a driver glitch, a device that went
 * away mid-sentence) is said as it is, with the add-on's own words: before v0.31.1 every one of them
 * read "not allowed", even right after the microphone had worked.
 */
function micLine(mic: MicState | undefined, platform: string | undefined, message: string | undefined, during: boolean): DictationLine {
  if (mic !== 'denied' && mic !== 'none') {
    const msg = message?.trim().replace(/\.$/, '');
    if (during) return { level: 'error', text: `${msg || 'The microphone stopped'}. Your text is kept.`, hint: GO_ON };
    return { level: 'error', text: `${msg || 'Could not open the microphone'}. Check that it is not muted or held by another app.`, hint: GO_ON };
  }
  if (mic === 'none') return { level: 'error', text: 'No microphone found. Plug one in, or choose one in the system’s sound settings.', hint: GO_ON };
  const url = micSettingsUrl(platform);
  if (url) return { level: 'error', text: 'VS Code is not allowed to use the microphone.', fix: { kind: 'micSettings', label: 'Open the system’s microphone settings' } };
  return { level: 'error', text: 'VS Code could not use the microphone. Check that it is not muted or held by another app (for example in PulseAudio or PipeWire settings).', hint: GO_ON };
}

/** The line for an error the add-on returned. `mic` is what the add-on's status says of the microphone. */
export function errorLine(error: VoiceError, platform: string | undefined, mic?: MicState): DictationLine {
  const msg = error.message?.trim().replace(/\.$/, '');
  switch (error.code) {
    case 'mic':
      return micLine(mic, platform, error.message, false);
    case 'not_installed':
      return { level: 'error', text: 'The speech model is not on this computer yet.', fix: { kind: 'settings', label: 'Get it in Dictation settings' } };
    case 'language':
      return { level: 'error', text: 'This model only knows English: pick Nemotron · 40 languages for another language.', fix: { kind: 'settings', label: 'Dictation settings' } };
    case 'busy':
      return { level: 'warn', text: 'Another recording or a microphone test is running. Stop it first, then click the mic.' };
    case 'unsupported':
      return { level: 'error', text: `Speech models can’t run on this computer${msg ? ` (${msg})` : ''}. Use your own key instead.`, fix: { kind: 'settings', label: 'Dictation settings' } };
    case 'no_openhub':
      return { level: 'error', text: 'OpenHub Voice cannot reach OpenHub in this window. Reload the window, then click the mic.' };
    case 'download':
      return { level: 'error', text: `Could not get the speech model${msg ? `: ${msg}` : ''}.`, fix: { kind: 'settings', label: 'Try again in Dictation settings' } };
    case NO_ADDON:
      return { level: 'error', text: 'OpenHub Voice is not installed or is turned off.', fix: { kind: 'marketplace', label: 'See it on the Marketplace' } };
    default:
      return { level: 'error', text: `Dictation stopped${msg ? `: ${msg}` : ''}. Your text is kept.`, hint: GO_ON };
  }
}

/** The line after a recording ended without the user stopping it; undefined when there is nothing to say. */
export function stoppedLine(reason: StopReason, message: string | undefined, mic: MicState | undefined, platform: string | undefined, cause?: unknown): DictationLine | undefined {
  switch (reason) {
    case 'silence':
      return { level: 'warn', text: 'Dictation stopped after 1 minute with no words. Your text is kept.', hint: GO_ON };
    case 'limit':
      return { level: 'warn', text: 'Dictation stopped after 10 minutes, the most one recording takes. Your text is kept.', hint: GO_ON };
    case 'hidden':
      return { level: 'warn', text: 'Dictation stopped because the chat was hidden. Your text is kept.', hint: GO_ON };
    case 'mic':
      return micLine(mic, platform, message, true);
    case 'error':
      return { ...errorLine({ code: 'internal', message: message ?? '' }, platform, mic), ...(isNetCause(cause) ? { hint: undefined, fix: PROXY_FIX } : {}) };
    default:
      return undefined;
  }
}

/** The quiet line after the add-on moved to a lighter model by itself, the first time. */
export function fallbackLine(to: VoiceModelId, from: string | undefined, level: DictationLevel): DictationLine {
  const was = modelShortName(from ?? 'nemotron-multi');
  const why = level === 'eco' ? `${was} kept this computer’s processor busy.` : `${was} couldn’t keep up on this computer.`;
  return { level: 'info', text: `Using ${MODEL_INFO[to].name}: ${why} Dictation starts with it here from now on.`, fix: { kind: 'settings', label: 'Dictation settings' } };
}

/** What the box says while the speech model loads during a recording; undefined when there is nothing to say. */
export function loadingText(r: DictationView['recording']): string | undefined {
  if (!r?.loading) return undefined;
  return r.finishing ? 'Turning what you said into text' : 'Getting ready, already recording';
}

/* ------------------------------------------------------ the shortcut */

/** Held this long, the shortcut is push-to-talk: letting go stops. Shorter is a tap: start, or stop. */
export const HOLD_MS = 350;

export interface Gesture {
  /** When the key went down, while it is held. */
  down: number | undefined;
  /** This press started a recording (so letting go after a hold stops it). */
  started: boolean;
}
export const NO_GESTURE: Gesture = { down: undefined, started: false };

/** The key went down (auto-repeat is ignored by the caller). */
export function gestureDown(g: Gesture, recording: boolean, now: number): { gesture: Gesture; action: 'start' | 'stop' | 'none' } {
  if (g.down !== undefined) return { gesture: g, action: 'none' };
  if (recording) return { gesture: { down: now, started: false }, action: 'stop' };
  return { gesture: { down: now, started: true }, action: 'start' };
}

/** The key came up: after a hold of a press that started a recording, stop it. */
export function gestureUp(g: Gesture, now: number): { gesture: Gesture; action: 'stop' | 'none' } {
  if (g.down === undefined) return { gesture: NO_GESTURE, action: 'none' };
  const held = now - g.down >= HOLD_MS;
  return { gesture: NO_GESTURE, action: g.started && held ? 'stop' : 'none' };
}

/** Whether a key event is the dictation shortcut (Ctrl+Shift+Space on every system). */
export function isDictationKey(e: { key: string; code?: string; ctrlKey: boolean; shiftKey: boolean; altKey: boolean; metaKey: boolean }): boolean {
  return e.ctrlKey && e.shiftKey && !e.altKey && !e.metaKey && (e.code === 'Space' || e.key === ' ');
}

/* ------------------------------------------------------ the aurora ribbon */

export const RIBBON_W = 104;
export const RIBBON_H = 26;

/**
 * One band of the ribbon: a closed shape mirrored around a gently drifting centre line. Its
 * thickness follows a travelling sine raised to 1.6 and fades to nothing at both ends. `t` is
 * seconds, `amp` the smoothed level. The clamps keep `Math.pow` away from negative numbers, which
 * give NaN and break the path.
 */
export function lens(t: number, amp: number, f: number, sp: number, sh: number, th: number): string {
  const W = RIBBON_W;
  const H = RIBBON_H;
  const a = Number.isFinite(amp) ? Math.max(0, amp) : 0;
  const tt = Number.isFinite(t) ? t : 0;
  const pts: [number, number, number][] = [];
  for (let x = 0; x <= W; x += 2) {
    const e = Math.pow(Math.max(0, Math.sin((Math.PI * x) / W)), 1.5);
    const c = H / 2 + Math.sin(x * 0.05 + tt * 0.8 + sh) * H * 0.04;
    const k = Math.max(0, 0.5 + 0.5 * Math.sin(x * f + tt * sp + sh));
    pts.push([x, c, (0.06 + a * th * Math.pow(k, 1.6)) * e * H * 0.46 + 0.2]);
  }
  let d = '';
  pts.forEach(([x, c, w], i) => (d += `${i ? 'L' : 'M'}${x} ${(c - w).toFixed(2)}`));
  for (let i = pts.length - 1; i >= 0; i--) {
    const [x, c, w] = pts[i];
    d += `L${x} ${(c + w).toFixed(2)}`;
  }
  return `${d}Z`;
}

/**
 * The download's ribbon: a sine wave `amp` px high around `y`, one period every `period` px, `width`
 * px long (whole periods, so sliding it left by one period loops without a seam). Drawn once; CSS
 * moves it, so a download costs no script per frame.
 */
export function downloadWave(width: number, period: number, amp: number, y: number): string {
  const half = period / 2;
  const n = Math.max(2, Math.ceil(width / half));
  let d = `M0 ${y} q${half / 2} ${-amp} ${half} 0`;
  for (let i = 1; i < n; i++) d += ` t${half} 0`;
  return d;
}

/** The lowest the ribbon goes: in a pause it is a calm thread, not nothing. */
export const RIBBON_MIN = 0.1;
/** The ribbon's level as it is held still for people who turn on reduce motion. */
export const RIBBON_STILL = 0.45;

/** The four paths of the ribbon at time `t` (seconds) and level `amp`: the glow, then three bands back to front. */
export function ribbonPaths(t: number, amp: number): { glow: string; back: string; middle: string; front: string } {
  const a = Math.max(RIBBON_MIN, Number.isFinite(amp) ? amp : 0);
  return {
    glow: lens(t, a, 0.12, 2.6, 0, 1.6),
    back: lens(t, a * 0.7, 0.21, 3.4, 4.0, 0.6),
    middle: lens(t, a * 0.85, 0.17, -2.0, 2.1, 0.8),
    front: lens(t, a, 0.12, 2.6, 0, 1),
  };
}

/** One frame of smoothing toward the microphone's level. */
export function smoothLevel(current: number, level: number): number {
  const target = Number.isFinite(level) ? Math.max(0, Math.min(1, level)) : 0;
  const now = Number.isFinite(current) ? current : 0;
  return now + (target - now) * 0.12;
}

/** "0:04", "1:30", "10:00". */
export function clockLabel(ms: number): string {
  const secs = Math.max(0, Math.floor((Number.isFinite(ms) ? ms : 0) / 1000));
  return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`;
}

/** Project and branch names as hints for the speech model ("openhub", "claude/dictation-ui" → "dictation", "ui"). */
export function hotwordsFrom(folder: string | undefined, branch: string | undefined): string[] {
  const out = new Set<string>();
  const add = (w: string) => {
    const clean = w.trim();
    if (clean.length >= 3 && clean.length <= 40 && !/^(main|master|head|claude|feature|fix|feat|bugfix|release|dev|develop)$/i.test(clean)) out.add(clean);
  };
  const name = folder?.split(/[\\/]/).filter(Boolean).pop();
  if (name) {
    add(name);
    for (const part of name.split(/[-_.\s]+/)) add(part);
  }
  if (branch) for (const part of branch.split(/[/\-_.\s]+/)) add(part);
  return [...out].slice(0, 20);
}
