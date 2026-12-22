// The add-on's behaviour behind the commands: one recording at a time, its limits, BYOK
// requests, the fallback to the light model, and the events OpenHub receives. No vscode import:
// extension.ts passes in the storage folder, the engine process and the event sink, so this is
// driven directly by the tests.

import { createHash } from 'node:crypto';
import { existsSync, promises as fsp, readFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { joinText, shouldFallBack } from './audio';
import { ByokError, transcribe as byokTranscribe } from './byok';
import {
  LIMITS,
  fail,
  parseStartArgs,
  parseStopArgs,
  parseWarmArgs,
  toFailure,
  type ByokConfig,
  type Failure,
  type MicState,
  type ModelId,
  type Level,
  type Result,
  type SpeedNote,
  type StartArgs,
  type Status,
  type StopReason,
  type VoiceEvent,
  type WarmArgs,
  type WarmState,
} from './contract';
import type { EngineLike } from './engineProcess';
import type { FromChild, ModelLoad } from './engine/protocol';
import { LEVEL_SETTINGS, MODELS, ORT_CONFIG, ORT_CONFIG_FILE, WARM_IDLE_MS, chooseModel, cpuProvider, idleAfter, languageFits, lighterModel, modelDir, recognitionThreads, tokeniseHotwords, vadPath } from './models';
import type { ModelStore } from './store';

export interface VoiceOptions {
  version: string;
  root: string;
  store: ModelStore;
  engine: EngineLike;
  emit: (e: VoiceEvent) => void;
  /** Whether OpenHub's event command exists right now. */
  hasOpenHub: () => Promise<boolean>;
  /** Whether this build carries the native libraries for this platform. */
  supported: boolean;
  /** Fetches silero_vad.onnx when BYOK is used before any local model was downloaded. */
  ensureVad?: () => Promise<void>;
  transcribe?: (cfg: ByokConfig, wav: Buffer, opts: { language?: string; signal?: AbortSignal }) => Promise<string>;
  limits?: Partial<typeof LIMITS>;
  startTimeoutMs?: number;
  /** A model still loading when the recording stops gets this long to finish, so its words are not lost. */
  loadAfterStopMs?: number;
  /** Once loaded, the engine counts as stuck after this long without a sign of life. */
  flushMs?: number;
}

/** The model a recording on this computer uses, and how it is loaded. */
interface Plan {
  ok: true;
  model: ModelId;
  load: ModelLoad;
  hotwordsFile?: string;
  threads: number;
  moveAbove: number;
  /** Started with a lighter model because of an earlier measurement on this computer. */
  remembered?: { from: ModelId; note: SpeedNote };
  key: string;
}

/** A model being loaded ahead of a recording. */
interface Warming {
  rid: number;
  key: string;
  usedOptions: boolean;
  done: Promise<WarmState>;
  settle: (s: WarmState) => void;
}

/** Loading ahead gives up its hold on the engine process after this long. */
const WARM_LOAD_MS = 60_000;

interface Session {
  sessionId: string;
  rid: number;
  args: StartArgs;
  model?: ModelId;
  finalText: string;
  partial: string;
  /** Why a request with the user's own key failed, when a fix can be offered. */
  cause?: ByokError['reason'];
  startedAt: number;
  stopping: boolean;
  silenceTimer?: NodeJS.Timeout;
  totalTimer?: NodeJS.Timeout;
  fallbackDecided: boolean;
  /** The level OpenHub asked for; undefined from OpenHub versions before levels (0.1.x behaviour). */
  level?: Level;
  threads: number;
  /** A heavy model that needs more work than this per second of speech moves to a lighter one. */
  moveAbove: number;
  /** The engine answered `loaded`: the model (and the options file) were accepted. */
  loaded: boolean;
  usedOptions: boolean;
  byok?: { cfg: ByokConfig; abort: AbortController; next: number; results: Map<number, string | Error>; pending: Set<Promise<void>> };
  flushed?: () => void;
  /** While stopping: the engine is still at work. */
  alive?: () => void;
  /** Answered with undefined when the recording ends before the microphone opened. */
  started?: (m: FromChild | undefined) => void;
  /** Settled once the recording is over: a second stop waits for the same end. */
  ending?: Promise<void>;
  cancelled: boolean;
  /** The engine died while the last words were being worked out. */
  failure?: string;
  /** `model: loading` was sent. */
  saidLoading: boolean;
}

export class Voice {
  private session: Session | undefined;
  private rid = 0;
  private mic: MicState = 'unknown';
  private testing = false;
  private waiters: ((m: FromChild) => void)[] = [];
  private readonly limits: typeof LIMITS;
  /** The engine ended while loading a model with the options file: the next recordings go without it. */
  private optionsBroken = false;
  /**
   * What the engine process has loaded: one recogniser (model and hints), or the pause detector for
   * BYOK, plus whether a switch to the light model loaded a second one. A recording that needs
   * anything else gets a fresh process: each Nemotron holds about 1 GB, and hints with a new branch
   * name used to load another one beside it.
   */
  private loaded: { key: string; extra: boolean; ready: boolean; since: number } | undefined;
  /** How long the engine process stays after a recording: the last recording's level and model decide. */
  private idleMs: number | undefined;
  /** When the engine process will be ended, for a warm-up that must not shorten it. */
  private idleUntil = 0;
  private warming: Warming | undefined;
  /** Loading ahead failed: only a recording tries again, and says what is wrong. */
  private warmBlocked = false;

  constructor(private readonly o: VoiceOptions) {
    this.limits = { ...LIMITS, ...o.limits };
    o.engine.onMessage((m) => this.onChild(m));
    o.engine.onExit((detail) => {
      const s = this.session;
      const w = this.warming;
      this.loaded = undefined;
      if (w) {
        if (w.usedOptions) this.optionsBroken = true;
        this.warmBlocked = true;
        w.settle('failed');
      }
      if (s && s.usedOptions && !s.loaded) this.optionsBroken = true;
      if (s) void this.end(s, 'error', false, `The speech engine stopped unexpectedly (${detail}).`, true);
    });
  }

  get active(): string | undefined {
    return this.session?.sessionId;
  }

  async status(): Promise<Status> {
    if (this.mic === 'unknown' && this.o.supported && !this.session && !this.testing) {
      try {
        const r = await this.ask({ t: 'probe' }, 'probeResult', 5000);
        if (r.t === 'probeResult' && r.mic !== 'unknown') this.mic = r.mic;
      } catch {
        /* stays unknown */
      }
      if (!this.session) this.rest();
    }
    await this.saving;
    const speed = this.speedNotes();
    return { version: this.o.version, platform: process.platform, arch: process.arch, supported: this.o.supported, mic: this.mic, models: this.o.store.list(), warm: true, ...(speed.length ? { speed } : {}) };
  }

  /** "Measure again": forget what was measured on this computer; the next recording measures afresh. */
  async forgetSpeed(): Promise<Result> {
    await this.saving;
    await fsp.rm(this.speedFile(), { force: true });
    return { ok: true };
  }

  async test(): Promise<{ ok: boolean; mic: MicState; peakLevel: number; message?: string } | Failure> {
    if (!this.o.supported) return fail('unsupported', `OpenHub Voice has no microphone support for ${process.platform}-${process.arch} in this build.`);
    if (this.session || this.testing) return fail('busy', 'A recording is running. Stop it first.');
    this.testing = true;
    this.o.engine.busy();
    try {
      const r = await this.ask({ t: 'test', seconds: 3 }, 'testResult', 15000);
      if (r.t !== 'testResult') return fail('internal', 'Unexpected answer from the speech engine.');
      if (r.mic !== 'unknown') this.mic = r.mic;
      return { ok: r.ok, mic: r.mic, peakLevel: r.peakLevel, ...(r.message ? { message: r.message } : {}) };
    } catch (e) {
      return toFailure(e);
    } finally {
      this.testing = false;
      this.rest();
    }
  }

  async start(raw: unknown): Promise<Result> {
    const p = parseStartArgs(raw);
    if (!p.ok) return p;
    const args = p.value;
    if (!this.o.supported) return fail('unsupported', `OpenHub Voice has no microphone support for ${process.platform}-${process.arch} in this build.`);
    if (this.session) return fail('busy', this.session.sessionId === args.sessionId ? 'This session is already recording.' : 'Another chat is recording. Stop it first.');
    if (this.testing) return fail('busy', 'The microphone test is running.');
    if (!(await this.o.hasOpenHub())) return fail('no_openhub', 'OpenHub is not running, so there is nowhere to send the text.');

    const lv = args.level ? LEVEL_SETTINGS[args.level] : undefined;
    let plan: Plan | undefined;
    if (args.source === 'local') {
      const r = await this.plan(args);
      if (!r.ok) return r;
      plan = r;
    } else if (!this.o.store.hasVad()) {
      try {
        await this.o.ensureVad?.();
      } catch (e) {
        return fail('download', `The pause detector that dictation with your own key needs could not be fetched. ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!this.o.store.hasVad()) return fail('not_installed', 'The pause detector (silero_vad.onnx) is missing.');
    }
    if (this.session) return fail('busy', 'Another chat is recording. Stop it first.');

    const model = plan?.model;
    const threads = plan?.threads ?? threadsFor(args.level);
    const rid = ++this.rid;
    const s: Session = { sessionId: args.sessionId, rid, args, model, finalText: '', partial: '', startedAt: Date.now(), stopping: false, fallbackDecided: args.source === 'byok' || !model || !MODELS[model].heavy || !plan || plan.moveAbove === Infinity || !!plan.remembered, level: args.level, threads, moveAbove: plan?.moveAbove ?? Infinity, loaded: false, usedOptions: false, cancelled: false, saidLoading: false };
    if (args.source === 'byok' && args.byok) s.byok = { cfg: args.byok, abort: new AbortController(), next: 0, results: new Map(), pending: new Set() };
    this.session = s;
    this.warming?.settle('busy'); // the model it loads is this recording's, or is dropped below
    this.o.engine.busy();
    const key = plan?.key ?? 'byok';
    this.keepOnly(key);
    try {
      await this.o.engine.ensure();
    } catch (e) {
      this.clear(s);
      return toFailure(e, 'internal');
    }
    const options = await this.optionsFile();
    // Stopped while the engine started: the microphone is not opened any more.
    if (s.stopping) return { ok: true };
    s.usedOptions = !!options;
    this.loaded ??= { key, extra: false, ready: false, since: rid };
    try {
      const answer = await new Promise<FromChild | undefined>((resolve, reject) => {
        s.started = resolve;
        const t = setTimeout(() => reject(new Error('The microphone did not open within 10 seconds.')), this.o.startTimeoutMs ?? 10_000);
        t.unref?.();
        this.o.engine.send({ t: 'start', rid, mode: args.source, model: plan?.load, language: args.language, hotwordsFile: plan?.hotwordsFile, vadPath: this.o.store.hasVad() ? vadPath(this.o.root) : undefined, threads, provider: cpuProvider(options), levelsPerSecond: lv?.levelsPerSecond ?? 15 });
      });
      s.started = undefined;
      if (!answer || s.stopping) return { ok: true };
      if (answer.t === 'startFailed') {
        this.mic = answer.code === 'mic' ? this.mic : answer.code;
        this.clear(s);
        this.o.engine.send({ t: 'stop', rid, cancel: true });
        return fail('mic', answer.message);
      }
      this.mic = 'ok';
    } catch (e) {
      this.clear(s);
      this.o.engine.send({ t: 'stop', rid, cancel: true });
      return toFailure(e, 'mic');
    }
    if (plan && !s.loaded && !this.loaded?.ready) {
      s.saidLoading = true;
      this.emit({ sessionId: s.sessionId, type: 'model', state: 'loading' });
    }
    const remembered = plan?.remembered;
    if (remembered && model) this.emit({ sessionId: s.sessionId, type: 'fallback', from: remembered.from, to: model, remembered: true, why: `${MODELS[remembered.from].name} needed ${remembered.note.workPerSecond.toFixed(2)} s of work for each second of speech on this computer.` });
    // Without a model there are no words yet: the silence limit counts from when it is loaded.
    if (s.loaded) this.armSilence(s);
    s.totalTimer = setTimeout(() => void this.end(s, 'limit', false, `Stopped after ${Math.round(this.limits.totalMs / 60000)} minutes, the longest one recording can be.`), this.limits.totalMs);
    return { ok: true };
  }

  /**
   * Loads the model the next recording would use, and nothing else: the microphone stays closed.
   * Answers once it is loaded. A model nobody then uses is unloaded after `WARM_IDLE_MS`; one kept
   * from a recording keeps the time it had left when that is longer.
   */
  async warm(raw: unknown): Promise<Result<{ state: WarmState }>> {
    const p = parseWarmArgs(raw);
    if (!p.ok) return p;
    if (!this.o.supported) return fail('unsupported', `OpenHub Voice has no microphone support for ${process.platform}-${process.arch} in this build.`);
    const plan = await this.plan(p.value);
    if (!plan.ok) return plan;
    if (this.session || this.testing) return { ok: true, state: 'busy' };
    this.keepOnly(plan.key);
    if (this.loaded?.ready) {
      this.idleFor(Math.max(this.idleUntil - Date.now(), WARM_IDLE_MS));
      return { ok: true, state: 'ready' };
    }
    if (this.warmBlocked) return { ok: true, state: 'failed' };
    if (this.warming?.key === plan.key) return { ok: true, state: await this.warming.done };
    this.warming?.settle('busy');

    let resolve!: (s: WarmState) => void;
    const done = new Promise<WarmState>((r) => (resolve = r));
    const cap = setTimeout(() => w.settle('failed'), WARM_LOAD_MS);
    cap.unref?.();
    const w: Warming = {
      rid: ++this.rid,
      key: plan.key,
      usedOptions: false,
      done,
      settle: (state) => {
        clearTimeout(cap);
        if (this.warming === w) this.warming = undefined;
        resolve(state);
      },
    };
    this.warming = w;
    this.idleFor(WARM_LOAD_MS);
    try {
      await this.o.engine.ensure();
    } catch (e) {
      this.warmBlocked = true;
      w.settle('failed');
      return toFailure(e, 'internal');
    }
    const options = await this.optionsFile();
    // A recording, or another model, came first.
    if (this.warming !== w) return { ok: true, state: 'busy' };
    w.usedOptions = !!options;
    this.loaded ??= { key: plan.key, extra: false, ready: false, since: w.rid };
    this.o.engine.send({ t: 'warm', rid: w.rid, model: plan.load, hotwordsFile: plan.hotwordsFile, threads: plan.threads, provider: cpuProvider(options) });
    return { ok: true, state: await done };
  }

  /** Ends the engine process now, and with it whatever model is loaded. */
  unload(): void {
    this.o.engine.dispose();
    this.loaded = undefined;
    this.warmBlocked = false;
    this.warming?.settle('busy');
  }

  async stop(raw: unknown): Promise<Result> {
    const p = parseStopArgs(raw);
    if (!p.ok) return p;
    const s = this.session;
    if (!s || s.sessionId !== p.value.sessionId) return fail('no_session', 'This session is not recording.');
    await this.end(s, p.value.cancel ? 'cancel' : (p.value.reason ?? 'user'), p.value.cancel);
    return { ok: true };
  }

  dispose(): void {
    const s = this.session;
    if (s) void this.end(s, 'hidden', true);
  }

  // -------------------------------------------------------------------------------------------

  /** Which model a recording on this computer uses: a recording and loading ahead must agree. */
  private async plan(args: WarmArgs): Promise<Plan | Failure> {
    const installed = this.o.store.installed();
    const threads = threadsFor(args.level);
    const moveAbove = args.level ? LEVEL_SETTINGS[args.level].moveAbove : args.autoFallback ? 0.9 : Infinity;
    let remembered: Plan['remembered'];
    let model = args.model ?? chooseModel(args.language, installed);
    if (!model) return fail('not_installed', args.language && args.language !== 'auto' && !/^(en|zh)/i.test(args.language) ? 'Download the multilingual model to dictate in this language.' : 'Download a speech model first.');
    if (!installed.has(model)) return fail('not_installed', `${MODELS[model].name} is not downloaded yet.`);
    if (!languageFits(model, args.language)) return fail('language', `${MODELS[model].name} does not understand ${args.language}. Choose Nemotron (all languages) for it.`);
    if (MODELS[model].heavy && args.level && moveAbove < Infinity) {
      await this.saving;
      const note = this.speedNotes().find((n) => n.model === model && n.threads === threads);
      const light = note && note.workPerSecond > moveAbove ? lighterModel(args.language, installed, this.o.store.hasVad()) : undefined;
      if (note && light) {
        remembered = { from: model, note };
        model = light;
      }
    }
    if (MODELS[model].kind === 'offline-moonshine' && !this.o.store.hasVad()) return fail('not_installed', 'The pause detector (silero_vad.onnx) is missing. Remove the model and download it again.');
    const hotwordsFile = args.useHotwords && args.hotwords?.length && MODELS[model].supportsHotwords ? await this.hotwordsFile(model, args.hotwords) : undefined;
    // The thread count is part of a loaded model: another level would load a second copy.
    return { ok: true, model, load: this.modelLoad(model), hotwordsFile, threads, moveAbove, remembered, key: `${model}|${threads}|${hotwordsFile ?? ''}` };
  }

  /** The engine process holds one model: anything other than `key` ends it. */
  private keepOnly(key: string): void {
    if (!this.o.engine.running) this.loaded = undefined;
    else if (this.loaded && (this.loaded.key !== key || this.loaded.extra)) {
      this.o.engine.dispose();
      this.loaded = undefined;
    }
  }

  private idleFor(ms: number | undefined): void {
    this.idleUntil = Date.now() + (ms ?? 60_000);
    this.o.engine.idle(ms);
  }

  /** After a look at the microphone: a loaded model keeps the time it had left. */
  private rest(): void {
    if (this.loaded && this.o.engine.running) this.idleFor(Math.max(this.idleUntil - Date.now(), 1000));
    else this.idleFor(this.idleMs);
  }

  private modelLoad(id: ModelId): ModelLoad {
    const m = MODELS[id];
    return { id, kind: m.kind, dir: modelDir(this.o.root, id), leadSilenceSec: m.leadSilenceSec, perStreamLanguage: m.perStreamLanguage, ...(m.online ? { online: m.online } : {}) };
  }

  private async hotwordsFile(model: ModelId, words: string[]): Promise<string | undefined> {
    const tokens = path.join(modelDir(this.o.root, model), 'tokens.txt');
    if (!existsSync(tokens)) return undefined;
    const lines = tokeniseHotwords(words, readFileSync(tokens, 'utf8'));
    if (!lines.length) return undefined;
    const body = `${lines.join('\n')}\n`;
    const dir = path.join(this.o.root, 'hotwords');
    await fsp.mkdir(dir, { recursive: true });
    const file = path.join(dir, `${model}-${createHash('sha256').update(body).digest('hex').slice(0, 16)}.txt`);
    if (!existsSync(file)) await fsp.writeFile(file, body);
    return file;
  }

  /**
   * The onnxruntime options file (no thread spinning), written once into the storage folder.
   * sherpa-onnx ends the process when it cannot read the file it was given, so it is only named
   * when it is there, and never again after the engine ended while loading with it.
   */
  private async optionsFile(): Promise<string | undefined> {
    if (this.optionsBroken) return undefined;
    const file = path.join(this.o.root, ORT_CONFIG_FILE);
    try {
      if (!existsSync(file) || readFileSync(file, 'utf8') !== ORT_CONFIG) {
        await fsp.mkdir(this.o.root, { recursive: true });
        await fsp.writeFile(file, ORT_CONFIG);
      }
      return file;
    } catch {
      return undefined;
    }
  }

  private ask(msg: Parameters<EngineLike['send']>[0], answer: FromChild['t'], timeoutMs: number): Promise<FromChild> {
    return this.o.engine.ensure().then(
      () =>
        new Promise<FromChild>((resolve, reject) => {
          const w = (m: FromChild) => {
            if (m.t !== answer) return;
            clearTimeout(t);
            this.waiters = this.waiters.filter((x) => x !== w);
            resolve(m);
          };
          const t = setTimeout(() => {
            this.waiters = this.waiters.filter((x) => x !== w);
            reject(new Error('The speech engine did not answer.'));
          }, timeoutMs);
          this.waiters.push(w);
          this.o.engine.send(msg);
        }),
    );
  }

  private emit(e: VoiceEvent): void {
    try {
      this.o.emit(e);
    } catch {
      /* the sink never throws back into the engine */
    }
  }

  private armSilence(s: Session): void {
    if (s.silenceTimer) clearTimeout(s.silenceTimer);
    if (s.stopping) return;
    s.silenceTimer = setTimeout(() => void this.end(s, 'silence', false, `Stopped after ${Math.round(this.limits.silenceMs / 1000)} seconds without words.`), this.limits.silenceMs);
  }

  private onChild(m: FromChild): void {
    for (const w of [...this.waiters]) w(m);
    if ((m.t === 'loaded' || m.t === 'warmed') && this.loaded && m.rid >= this.loaded.since) {
      this.loaded.ready = true;
      this.warmBlocked = false;
    }
    const w = this.warming;
    if (w && (m.t === 'warmed' || m.t === 'warmFailed') && m.rid === w.rid) {
      if (m.t === 'warmFailed') this.warmBlocked = true;
      w.settle(m.t === 'warmed' ? 'ready' : 'failed');
      if (!this.testing) this.idleFor(WARM_IDLE_MS);
      return;
    }
    const s = this.session;
    if (!s || !('rid' in m) || m.rid !== s.rid) return;
    s.alive?.();
    switch (m.t) {
      case 'started':
      case 'startFailed':
        s.started?.(m);
        return;
      case 'level':
        if (!s.stopping) this.emit({ sessionId: s.sessionId, type: 'level', value: m.value });
        return;
      case 'partial':
        if (m.text !== s.partial && !s.cancelled) {
          s.partial = m.text;
          if (m.text) this.armSilence(s);
          this.emit({ sessionId: s.sessionId, type: 'partial', text: m.text });
        }
        return;
      case 'final':
        this.appendFinal(s, m.text);
        return;
      case 'segment':
        this.sendSegment(s, m.seq, m.wav);
        return;
      case 'loaded':
        if (s.loaded) return; // a switch to the light model
        s.loaded = true;
        if (s.saidLoading) this.emit({ sessionId: s.sessionId, type: 'model', state: 'ready' });
        // Not before the microphone is open: `start` arms it then.
        if (!s.started) this.armSilence(s);
        return;
      case 'backlogFull':
        void this.end(s, 'error', false, 'The speech model did not finish loading within 2 minutes, so the recording stopped.');
        return;
      case 'speed':
        this.checkSpeed(s, m.audioSec, m.decodeSec);
        return;
      case 'micError':
        if (m.code !== 'mic') this.mic = m.code;
        void this.end(s, 'mic', false, m.message);
        return;
      case 'error':
        void this.end(s, 'error', true, m.message);
        return;
      case 'flushed':
        s.flushed?.();
        return;
      default:
        return;
    }
  }

  private appendFinal(s: Session, piece: string): void {
    const text = piece.trim();
    if (!text || s.cancelled) return;
    s.finalText = joinText(s.finalText, text);
    this.armSilence(s);
    this.emit({ sessionId: s.sessionId, type: 'final', text: s.finalText });
  }

  private checkSpeed(s: Session, audioSec: number, decodeSec: number): void {
    if (s.fallbackDecided || s.stopping || !s.model) return;
    const d = shouldFallBack({ audioSec, decodeSec }, s.moveAbove);
    if (d === 'wait') return;
    s.fallbackDecided = true;
    const from = s.model;
    const work = decodeSec / audioSec;
    // OpenHub before levels knows only Moonshine as the light model.
    const to = d !== 'switch' ? undefined : s.level ? lighterModel(s.args.language, this.o.store.installed(), this.o.store.hasVad()) : this.o.store.isInstalled('moonshine-en') && this.o.store.hasVad() ? 'moonshine-en' : undefined;
    if (s.level) this.saving = this.saveSpeed({ model: from, workPerSecond: Math.round(work * 100) / 100, threads: s.threads, level: s.level, ...(to ? { movedTo: to } : {}), at: new Date().toISOString() });
    if (!to) return;
    s.model = to;
    if (this.loaded) this.loaded.extra = true;
    this.o.engine.send({ t: 'switch', rid: s.rid, model: this.modelLoad(to) });
    const why = `${MODELS[from].name} needed ${work.toFixed(2)} s of work for each second of speech on this computer, ${s.level === 'eco' ? 'more than Eco allows' : 'too slow to keep up'}, so ${MODELS[to].name} took over.`;
    this.emit({ sessionId: s.sessionId, type: 'fallback', from, to, why });
  }

  // -------------------------------------------------------------------------------------------
  // What was measured on this computer, newest first: one note per model and thread count.

  /** The note being written: whoever reads or clears the notes waits for it. */
  private saving: Promise<void> = Promise.resolve();

  private speedFile(): string {
    return path.join(this.o.root, 'speed.json');
  }

  private speedNotes(): SpeedNote[] {
    try {
      const raw = JSON.parse(readFileSync(this.speedFile(), 'utf8')) as { notes?: unknown };
      if (!Array.isArray(raw.notes)) return [];
      return (raw.notes as SpeedNote[]).filter((n) => n && typeof n.model === 'string' && Number.isFinite(n.workPerSecond) && Number.isFinite(n.threads) && n.model in MODELS);
    } catch {
      return [];
    }
  }

  private async saveSpeed(note: SpeedNote): Promise<void> {
    const notes = [note, ...this.speedNotes().filter((n) => !(n.model === note.model && n.threads === note.threads))].slice(0, 8);
    try {
      await fsp.mkdir(this.o.root, { recursive: true });
      await fsp.writeFile(this.speedFile(), `${JSON.stringify({ notes }, null, 2)}\n`);
    } catch {
      /* a note that cannot be written is measured again next time */
    }
  }

  private sendSegment(s: Session, seq: number, wav: Buffer): void {
    const b = s.byok;
    if (!b) return;
    const run = (this.o.transcribe ?? byokTranscribe)(b.cfg, wav, { language: s.args.language, signal: b.abort.signal }).then(
      (text) => void b.results.set(seq, text),
      (e: unknown) => void b.results.set(seq, e instanceof Error ? e : new Error(String(e))),
    );
    const p: Promise<void> = run.then(() => {
      b.pending.delete(p);
      this.drainByok(s);
    });
    b.pending.add(p);
  }

  /** BYOK answers can arrive out of order; text is appended in the order it was spoken. */
  private drainByok(s: Session): void {
    const b = s.byok;
    if (!b) return;
    while (b.results.has(b.next)) {
      const r = b.results.get(b.next) as string | Error;
      b.results.delete(b.next);
      b.next++;
      if (r instanceof Error) {
        if (r instanceof ByokError) s.cause = r.reason;
        if (!s.stopping || !(r instanceof ByokError && r.message === 'Cancelled.')) void this.end(s, 'error', true, r.message);
        return;
      }
      this.appendFinal(s, r);
    }
  }

  private clear(s: Session): void {
    if (s.silenceTimer) clearTimeout(s.silenceTimer);
    if (s.totalTimer) clearTimeout(s.totalTimer);
    if (this.session !== s) return;
    this.session = undefined;
    this.idleMs = idleAfter(s.level, s.model, !!this.loaded?.extra);
    this.idleFor(this.idleMs);
  }

  /** Ends a recording: final text first (unless cancelled), then `stopped`. Asked again, it waits for the same end. */
  private end(s: Session, reason: StopReason, cancel: boolean, message?: string, engineGone = false): Promise<void> {
    if (s.ending) {
      // Cancelled, or the engine died, while the last words were still being worked out: nothing more to wait for.
      if (cancel) s.cancelled = true;
      if (cancel) s.byok?.abort.abort();
      if (engineGone) s.failure = message;
      if (cancel || engineGone) s.flushed?.();
      if (cancel && !engineGone) this.o.engine.send({ t: 'stop', rid: s.rid, cancel: true });
      return s.ending;
    }
    s.stopping = true;
    s.cancelled = cancel;
    s.ending = this.finish(s, reason, message, engineGone);
    return s.ending;
  }

  private async finish(s: Session, reason: StopReason, message: string | undefined, engineGone: boolean): Promise<void> {
    const cancel = s.cancelled;
    if (s.silenceTimer) clearTimeout(s.silenceTimer);
    if (s.totalTimer) clearTimeout(s.totalTimer);
    s.started?.(undefined);
    if (cancel) s.byok?.abort.abort();
    let stuck = false;
    if (!engineGone) {
      await new Promise<void>((resolve) => {
        let t: NodeJS.Timeout | undefined;
        // A model that is still loading gets longer; after that every sign of life (words of a
        // backlog being worked through) starts the wait again.
        s.alive = () => {
          clearTimeout(t);
          t = setTimeout(
            () => {
              stuck = !s.loaded;
              resolve();
            },
            s.loaded || cancel ? (this.o.flushMs ?? 15_000) : (this.o.loadAfterStopMs ?? 60_000),
          );
          t.unref?.();
        };
        s.flushed = () => {
          s.alive = undefined;
          clearTimeout(t);
          resolve();
        };
        s.alive();
        this.o.engine.send({ t: 'stop', rid: s.rid, cancel });
      });
      s.alive = undefined;
    }
    if (s.byok && !s.cancelled) {
      const until = Date.now() + 30_000;
      while (s.byok.pending.size && Date.now() < until) {
        await Promise.race([Promise.all([...s.byok.pending]), new Promise<void>((r) => setTimeout(r, Math.max(1, until - Date.now())).unref?.())]);
      }
      s.byok.abort.abort();
    }
    if (s.partial && !s.cancelled) this.emit({ sessionId: s.sessionId, type: 'partial', text: '' });
    this.clear(s);
    if (s.cancelled && !cancel) reason = 'cancel';
    else if (s.failure && !cancel) {
      reason = 'error';
      message = s.failure;
    } else if (stuck && !cancel) {
      reason = 'error';
      message = 'The speech model did not load in time, so what you said could not be turned into text.';
    }
    this.emit({ sessionId: s.sessionId, type: 'stopped', reason, ...(message ? { message } : {}), ...(reason === 'error' && s.cause ? { cause: s.cause } : {}) });
  }
}

const threadsFor = (level: Level | undefined): number => {
  const cpus = os.cpus().length;
  return level ? LEVEL_SETTINGS[level].threads(cpus) : recognitionThreads(cpus);
};
