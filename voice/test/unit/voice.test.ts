// The recording logic with a scripted stand-in for the engine process (the real one is driven
// in voice/test/e2e).
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { ModelId, VoiceEvent } from '../../src/contract';
import type { EngineLike } from '../../src/engineProcess';
import type { FromChild, ToChild } from '../../src/engine/protocol';
import { INSTALLED_MARKER, VAD_ASSET } from '../../src/models';
import { ModelStore } from '../../src/store';
import { Voice } from '../../src/voice';

class FakeEngine implements EngineLike {
  sent: ToChild[] = [];
  private l: ((m: FromChild) => void)[] = [];
  private x: ((d: string) => void)[] = [];
  /** How the "child" answers each message. */
  reply: (m: ToChild) => FromChild[] = (m) => {
    if (m.t === 'start') return [{ t: 'loaded', rid: m.rid, model: m.model?.id ?? 'vad', ms: 1 }, { t: 'started', rid: m.rid, source: 'fake', sampleRate: 48000 }];
    if (m.t === 'warm') return [{ t: 'warmed', rid: m.rid, model: m.model.id, ms: 1 }];
    if (m.t === 'stop') return [{ t: 'flushed', rid: m.rid, cancelled: m.cancel, segments: 0 }];
    if (m.t === 'probe') return [{ t: 'probeResult', mic: 'ok', source: 'fake' }];
    if (m.t === 'test') return [{ t: 'testResult', ok: true, mic: 'ok', peakLevel: 0.42 }];
    return [];
  };
  running = false;
  disposed = 0;
  async ensure() {
    this.running = true;
  }
  send(m: ToChild) {
    this.sent.push(m);
    for (const r of this.reply(m)) setTimeout(() => this.emit(r), 1);
  }
  emit(m: FromChild) {
    for (const f of this.l) f(m);
  }
  crash(detail: string) {
    for (const f of this.x) f(detail);
  }
  onMessage(fn: (m: FromChild) => void) {
    this.l.push(fn);
  }
  onExit(fn: (d: string) => void) {
    this.x.push(fn);
  }
  idles: (number | undefined)[] = [];
  idle(ms?: number) {
    this.idles.push(ms);
  }
  busy() {}
  dispose() {
    this.running = false;
    this.disposed++;
  }
}

function setup(installed: ModelId[], opts: { loadAfterStopMs?: number; flushMs?: number; vad?: boolean; openhub?: boolean; limits?: { silenceMs?: number; totalMs?: number }; transcribe?: (wav: Buffer) => Promise<string> } = {}) {
  const root = mkdtempSync(path.join(os.tmpdir(), 'ohv-voice-'));
  for (const id of installed) {
    mkdirSync(path.join(root, 'models', id), { recursive: true });
    writeFileSync(path.join(root, 'models', id, INSTALLED_MARKER), '{}');
    writeFileSync(path.join(root, 'models', id, 'tokens.txt'), '▁Open 1\nHub 2\n');
  }
  if (opts.vad !== false) {
    mkdirSync(path.join(root, 'models'), { recursive: true });
    writeFileSync(path.join(root, 'models', VAD_ASSET.file), '');
  }
  const engine = new FakeEngine();
  const events: VoiceEvent[] = [];
  const store = new ModelStore({ root, extractScript: '', onEvent: () => undefined });
  const voice = new Voice({
    version: '9.9.9',
    root,
    store,
    engine,
    supported: true,
    hasOpenHub: async () => opts.openhub !== false,
    emit: (e) => events.push(e),
    limits: opts.limits,
    loadAfterStopMs: opts.loadAfterStopMs,
    flushMs: opts.flushMs,
    transcribe: opts.transcribe ? (_c, wav) => (opts.transcribe as (w: Buffer) => Promise<string>)(wav) : undefined,
  });
  const rid = () => (engine.sent.filter((m) => m.t === 'start').at(-1) as { rid: number }).rid;
  return { root, engine, events, voice, rid };
}
const tick = (ms = 10) => new Promise((r) => setTimeout(r, ms));

describe('starting a recording', () => {
  it('refuses when OpenHub is not there, before touching the microphone', async () => {
    const { voice, engine } = setup(['nemotron-en'], { openhub: false });
    const r = await voice.start({ sessionId: 's', source: 'local' });
    expect(r).toMatchObject({ ok: false, error: { code: 'no_openhub' } });
    expect(engine.sent).toEqual([]);
  });
  it('needs a model', async () => {
    const { voice } = setup([]);
    expect(await voice.start({ sessionId: 's', source: 'local' })).toMatchObject({ ok: false, error: { code: 'not_installed' } });
    expect(await voice.start({ sessionId: 's', source: 'local', language: 'de' })).toMatchObject({ ok: false, error: { code: 'not_installed', message: expect.stringMatching(/multilingual/) } });
  });
  it('picks the model from the language, and refuses a language the model cannot do', async () => {
    const { voice, engine } = setup(['nemotron-en', 'nemotron-multi']);
    expect(await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-en', language: 'fr' })).toMatchObject({ ok: false, error: { code: 'language' } });
    expect(await voice.start({ sessionId: 's', source: 'local', language: 'fr' })).toEqual({ ok: true });
    const start = engine.sent.find((m) => m.t === 'start') as Extract<ToChild, { t: 'start' }>;
    expect(start.model?.id).toBe('nemotron-multi');
    expect(start.language).toBe('fr');
    expect(start.model?.perStreamLanguage).toBe(true);
  });
  it('one recording at a time', async () => {
    const { voice } = setup(['nemotron-en']);
    expect(await voice.start({ sessionId: 'a', source: 'local' })).toEqual({ ok: true });
    expect(await voice.start({ sessionId: 'b', source: 'local' })).toMatchObject({ ok: false, error: { code: 'busy' } });
    expect(await voice.test()).toMatchObject({ ok: false, error: { code: 'busy' } });
    expect(await voice.stop({ sessionId: 'b', cancel: false })).toMatchObject({ ok: false, error: { code: 'no_session' } });
  });
  it('a microphone that does not open is a failed start, not an event', async () => {
    const { voice, engine, events } = setup(['nemotron-en']);
    engine.reply = (m) => (m.t === 'start' ? [{ t: 'startFailed', rid: m.rid, code: 'denied', message: 'Permission denied' }] : []);
    expect(await voice.start({ sessionId: 's', source: 'local' })).toEqual({ ok: false, error: { code: 'mic', message: 'Permission denied' } });
    expect(events).toEqual([]);
    expect((await voice.status()).mic).toBe('denied');
  });
  it('writes hotwords in the model\'s tokens only when asked', async () => {
    const { voice, engine } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local', hotwords: ['OpenHub'] });
    expect((engine.sent[0] as { hotwordsFile?: string }).hotwordsFile).toBeUndefined();
    await voice.stop({ sessionId: 's', cancel: true });
    await voice.start({ sessionId: 's', source: 'local', hotwords: ['OpenHub'], useHotwords: true });
    expect((engine.sent.filter((m) => m.t === 'start')[1] as { hotwordsFile?: string }).hotwordsFile).toMatch(/hotwords[/\\]nemotron-en-[0-9a-f]{16}\.txt$/);
  });
  it('status lists the models and the mic', async () => {
    const { voice } = setup(['moonshine-en']);
    const s = await voice.status();
    expect(s).toMatchObject({ version: '9.9.9', supported: true, mic: 'ok', platform: process.platform, arch: process.arch });
    expect(s.models.map((m) => [m.id, m.installed])).toEqual([
      ['nemotron-en', false],
      ['nemotron-multi', false],
      ['xasr-zh-en', false],
      ['moonshine-en', true],
    ]);
    expect(JSON.parse(JSON.stringify(s))).toEqual(s);
  });
});

describe('during a recording', () => {
  it('passes levels and partials on, and finals as the whole text so far', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local' });
    engine.emit({ t: 'level', rid: rid(), value: 0.3 });
    engine.emit({ t: 'partial', rid: rid(), text: 'hello' });
    engine.emit({ t: 'partial', rid: rid(), text: 'hello' }); // unchanged: not sent again
    engine.emit({ t: 'final', rid: rid(), text: 'Hello world.' });
    engine.emit({ t: 'partial', rid: rid(), text: 'and' });
    engine.emit({ t: 'final', rid: rid(), text: 'And more.' });
    engine.emit({ t: 'final', rid: 999, text: 'from an older recording' });
    await voice.stop({ sessionId: 's', cancel: false });
    expect(events).toEqual([
      { sessionId: 's', type: 'level', value: 0.3 },
      { sessionId: 's', type: 'partial', text: 'hello' },
      { sessionId: 's', type: 'final', text: 'Hello world.' },
      { sessionId: 's', type: 'partial', text: 'and' },
      { sessionId: 's', type: 'final', text: 'Hello world. And more.' },
      { sessionId: 's', type: 'partial', text: '' },
      { sessionId: 's', type: 'stopped', reason: 'user' },
    ]);
  });
  it('stop with reason hidden', async () => {
    const { voice, events } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local' });
    await voice.stop({ sessionId: 's', cancel: false, reason: 'hidden' });
    expect(events.at(-1)).toEqual({ sessionId: 's', type: 'stopped', reason: 'hidden' });
  });
  it('cancel tells the engine to throw the audio away', async () => {
    const { voice, engine, events } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local' });
    await voice.stop({ sessionId: 's', cancel: true });
    expect(engine.sent.at(-1)).toMatchObject({ t: 'stop', cancel: true });
    expect(events.at(-1)).toEqual({ sessionId: 's', type: 'stopped', reason: 'cancel' });
  });
  it('stops by itself after the silence limit, and words push the limit back', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-en'], { limits: { silenceMs: 600 } });
    await voice.start({ sessionId: 's', source: 'local' });
    await tick(350);
    engine.emit({ t: 'partial', rid: rid(), text: 'still talking' });
    await tick(350);
    expect(events.some((e) => e.type === 'stopped')).toBe(false);
    await vi.waitFor(() => expect(events.some((e) => e.type === 'stopped')).toBe(true), { timeout: 10_000, interval: 20 });
    expect(events.at(-1)).toMatchObject({ type: 'stopped', reason: 'silence' });
  });
  it('stops at the total limit', async () => {
    const { voice, events } = setup(['nemotron-en'], { limits: { totalMs: 60 } });
    await voice.start({ sessionId: 's', source: 'local' });
    await tick(120);
    expect(events.at(-1)).toMatchObject({ type: 'stopped', reason: 'limit' });
  });
  it('a microphone that fails during the recording', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local' });
    engine.emit({ t: 'micError', rid: rid(), code: 'denied', message: 'Allow the microphone.' });
    await tick(20);
    expect(events.at(-1)).toEqual({ sessionId: 's', type: 'stopped', reason: 'mic', message: 'Allow the microphone.' });
    expect((await voice.status()).mic).toBe('denied');
  });
  it('the engine process dying ends the recording with an error', async () => {
    const { voice, engine, events } = setup(['nemotron-en']);
    await voice.start({ sessionId: 's', source: 'local' });
    engine.crash('SIGABRT');
    await tick(20);
    expect(events.at(-1)).toMatchObject({ type: 'stopped', reason: 'error', message: expect.stringMatching(/stopped unexpectedly \(SIGABRT\)/) });
    expect(voice.active).toBeUndefined();
  });
});

describe('one model per engine process', () => {
  it('the same model reuses the process; another model, other hints or a switch to the light model start a fresh one', async () => {
    const { voice, engine } = setup(['nemotron-en', 'moonshine-en']);
    const once = async (args: Record<string, unknown>) => {
      expect(await voice.start({ sessionId: 's', source: 'local', ...args })).toEqual({ ok: true });
      await voice.stop({ sessionId: 's', cancel: false });
    };
    await once({ model: 'nemotron-en' });
    await once({ model: 'nemotron-en' });
    expect(engine.disposed).toBe(0);
    await once({ model: 'moonshine-en' });
    expect(engine.disposed).toBe(1);
    await once({ model: 'nemotron-en' });
    expect(engine.disposed).toBe(2);
    // Hints make another recogniser too (the branch name is part of them).
    await once({ model: 'nemotron-en', useHotwords: true, hotwords: ['OpenHub'] });
    expect(engine.disposed).toBe(3);
    await once({ model: 'nemotron-en', useHotwords: true, hotwords: ['OpenHub'] });
    expect(engine.disposed).toBe(3);
  });

  it('after a switch to the light model, the next recording starts with only one model loaded', async () => {
    const { voice, engine, rid } = setup(['nemotron-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-en', autoFallback: true });
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 4, decodeSec: 4.4 });
    expect(engine.sent.some((m) => m.t === 'switch')).toBe(true);
    await voice.stop({ sessionId: 's', cancel: false });
    expect(engine.disposed).toBe(0);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-en' });
    expect(engine.disposed).toBe(1);
  });

  it('a process that ended by itself (idle, crash) is simply started again', async () => {
    const { voice, engine } = setup(['nemotron-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-en' });
    await voice.stop({ sessionId: 's', cancel: false });
    engine.running = false; // the idle timer ended it
    await voice.start({ sessionId: 's', source: 'local', model: 'moonshine-en' });
    expect(engine.disposed).toBe(0);
  });
});

describe('falling back to the light model', () => {
  it('switches when Nemotron needs more than 0.9 s per second of audio, once', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', autoFallback: true });
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 2, decodeSec: 3 });
    expect(engine.sent.some((m) => m.t === 'switch')).toBe(false); // too early to tell
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 3, decodeSec: 3.3 });
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 4, decodeSec: 4.4 });
    expect(engine.sent.filter((m) => m.t === 'switch')).toEqual([{ t: 'switch', rid: rid(), model: expect.objectContaining({ id: 'moonshine-en', kind: 'offline-moonshine' }) }]);
    expect(events.filter((e) => e.type === 'fallback')).toEqual([{ sessionId: 's', type: 'fallback', from: 'nemotron-en', to: 'moonshine-en', why: expect.stringMatching(/1\.10 s of work/) }]);
  });
  it('keeps the model when it is fast enough, when not asked, or when Moonshine is not downloaded', async () => {
    for (const [installed, auto, speedRatio] of [
      [['nemotron-en', 'moonshine-en'], true, 0.5],
      [['nemotron-en', 'moonshine-en'], false, 2],
      [['nemotron-en'], true, 2],
    ] as [ModelId[], boolean, number][]) {
      const { voice, engine, events, rid } = setup(installed);
      await voice.start({ sessionId: 's', source: 'local', autoFallback: auto });
      engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 4, decodeSec: 4 * speedRatio });
      expect(engine.sent.some((m) => m.t === 'switch')).toBe(false);
      expect(events.some((e) => e.type === 'fallback')).toBe(false);
    }
  });
});

describe('BYOK', () => {
  const byok = { baseUrl: 'https://example.invalid/v1', model: 'whisper-1', apiKey: 'k' };
  it('one request per segment, text appended in the order spoken even when answers come out of order', async () => {
    const { voice, engine, events, rid } = setup([], {
      transcribe: async (wav) => {
        const n = wav.readUInt8(0);
        await tick(n === 0 ? 60 : 5);
        return `part ${n}`;
      },
    });
    expect(await voice.start({ sessionId: 's', source: 'byok', byok })).toEqual({ ok: true });
    expect(engine.sent[0]).toMatchObject({ t: 'start', mode: 'byok', model: undefined, vadPath: expect.stringContaining('silero_vad.onnx') });
    engine.emit({ t: 'segment', rid: rid(), seq: 0, wav: Buffer.from([0]), startSec: 0 });
    engine.emit({ t: 'segment', rid: rid(), seq: 1, wav: Buffer.from([1]), startSec: 2 });
    await tick(20);
    expect(events.filter((e) => e.type === 'final')).toEqual([]); // part 1 waits for part 0
    await voice.stop({ sessionId: 's', cancel: false });
    expect(events.filter((e) => e.type !== 'level')).toEqual([
      { sessionId: 's', type: 'final', text: 'part 0' },
      { sessionId: 's', type: 'final', text: 'part 0 part 1' },
      { sessionId: 's', type: 'stopped', reason: 'user' },
    ]);
  });
  it('without the pause detector (and no way to fetch it) BYOK refuses to start', async () => {
    const { voice, engine } = setup([], { vad: false });
    const r = await voice.start({ sessionId: 's', source: 'byok', byok });
    expect(r).toMatchObject({ ok: false, error: { code: 'not_installed' } });
    expect(engine.sent).toEqual([]);
  });
  it('a failed request ends the recording with its message', async () => {
    const { voice, engine, events, rid } = setup([], { transcribe: async () => Promise.reject(new Error('example.invalid refused the key (HTTP 401).')) });
    await voice.start({ sessionId: 's', source: 'byok', byok });
    engine.emit({ t: 'segment', rid: rid(), seq: 0, wav: Buffer.from([0]), startSec: 0 });
    await tick(30);
    expect(events.at(-1)).toEqual({ sessionId: 's', type: 'stopped', reason: 'error', message: 'example.invalid refused the key (HTTP 401).' });
  });
});

describe('levels', () => {
  const starts = (engine: { sent: ToChild[] }) => engine.sent.filter((m): m is Extract<ToChild, { t: 'start' }> => m.t === 'start');
  const measure = async (engine: { emit(m: FromChild): void }, rid: () => number, ratio: number) => {
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-multi', audioSec: 4, decodeSec: 4 * ratio });
    await tick();
  };

  it('Eco: one thread, 10 levels a second, unloaded after 30 s; Balanced: 2 threads, 15 a second, 60 s', async () => {
    const { voice, engine } = setup(['nemotron-multi']);
    await voice.start({ sessionId: 's', source: 'local', level: 'eco' });
    expect(starts(engine)[0]).toMatchObject({ threads: 1, levelsPerSecond: 10 });
    await voice.stop({ sessionId: 's', cancel: false });
    expect(engine.idles.at(-1)).toBe(30_000);
    await voice.start({ sessionId: 's', source: 'local', level: 'balanced' });
    expect(starts(engine)[1]).toMatchObject({ threads: Math.min(2, Math.max(1, os.cpus().length)), levelsPerSecond: 15 });
    await voice.stop({ sessionId: 's', cancel: false });
    expect(engine.idles.at(-1)).toBe(60_000);
  });

  it('Eco moves Nemotron to X-ASR above 0.5 s of work per second, remembers it, and the next recording starts with X-ASR', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-multi', 'xasr-zh-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-multi', level: 'eco', language: 'en' });
    await measure(engine, rid, 0.6);
    expect(engine.sent.filter((m) => m.t === 'switch')).toEqual([{ t: 'switch', rid: rid(), model: expect.objectContaining({ id: 'xasr-zh-en', online: expect.objectContaining({ featureDim: 80 }) }) }]);
    expect(events.filter((e) => e.type === 'fallback')).toEqual([{ sessionId: 's', type: 'fallback', from: 'nemotron-multi', to: 'xasr-zh-en', why: expect.stringMatching(/0\.60 s of work .*more than Eco allows/) }]);
    await voice.stop({ sessionId: 's', cancel: false });
    expect((await voice.status()).speed?.[0]).toMatchObject({ model: 'nemotron-multi', workPerSecond: 0.6, threads: 1, level: 'eco', movedTo: 'xasr-zh-en' });

    await voice.start({ sessionId: 't', source: 'local', model: 'nemotron-multi', level: 'eco', language: 'en' });
    expect(starts(engine).at(-1)?.model?.id).toBe('xasr-zh-en');
    expect(events.filter((e) => e.type === 'fallback').at(-1)).toMatchObject({ sessionId: 't', from: 'nemotron-multi', to: 'xasr-zh-en', remembered: true });
    await measure(engine, rid, 0.6);
    expect(engine.sent.filter((m) => m.t === 'switch').length).toBe(1); // nothing more to decide
    await voice.stop({ sessionId: 't', cancel: false });

    // The same measurement does not count for Balanced, which runs on 2 threads and allows up to 0.9 s.
    await voice.start({ sessionId: 'u', source: 'local', model: 'nemotron-multi', level: 'balanced', language: 'en' });
    expect(starts(engine).at(-1)?.model?.id).toBe('nemotron-multi');
    await voice.stop({ sessionId: 'u', cancel: false });

    expect(await voice.forgetSpeed()).toEqual({ ok: true });
    expect((await voice.status()).speed).toBeUndefined();
    await voice.start({ sessionId: 'v', source: 'local', model: 'nemotron-multi', level: 'eco', language: 'en' });
    expect(starts(engine).at(-1)?.model?.id).toBe('nemotron-multi');
  });

  it('Balanced keeps a model that keeps up, and notes how much work it needed', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-multi', 'xasr-zh-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-multi', level: 'balanced' });
    await measure(engine, rid, 0.43);
    expect(engine.sent.some((m) => m.t === 'switch')).toBe(false);
    expect(events.some((e) => e.type === 'fallback')).toBe(false);
    await voice.stop({ sessionId: 's', cancel: false });
    const speed = (await voice.status()).speed?.[0];
    expect(speed).toMatchObject({ model: 'nemotron-multi', workPerSecond: 0.43, level: 'balanced' });
    expect(speed?.movedTo).toBeUndefined();
  });

  it('Performance never moves and measures nothing', async () => {
    const { voice, engine, rid } = setup(['nemotron-multi', 'xasr-zh-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-multi', level: 'performance' });
    await measure(engine, rid, 3);
    expect(engine.sent.some((m) => m.t === 'switch')).toBe(false);
    await voice.stop({ sessionId: 's', cancel: false });
    expect((await voice.status()).speed).toBeUndefined();
    expect(engine.idles.at(-1)).toBe(180_000);
  });

  it('a language X-ASR and Moonshine do not know stays on Nemotron', async () => {
    const { voice, engine, rid } = setup(['nemotron-multi', 'xasr-zh-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-multi', level: 'eco', language: 'de' });
    await measure(engine, rid, 0.8);
    expect(engine.sent.some((m) => m.t === 'switch')).toBe(false);
  });

  it('OpenHub before levels (no level, autoFallback) gets the 0.1.x behaviour: Moonshine only, nothing remembered', async () => {
    const { voice, engine, events, rid } = setup(['nemotron-en', 'xasr-zh-en', 'moonshine-en']);
    await voice.start({ sessionId: 's', source: 'local', model: 'nemotron-en', autoFallback: true });
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-en', audioSec: 4, decodeSec: 4.4 });
    await tick();
    expect(events.filter((e) => e.type === 'fallback')).toEqual([expect.objectContaining({ to: 'moonshine-en' })]);
    await voice.stop({ sessionId: 's', cancel: false });
    expect((await voice.status()).speed).toBeUndefined();
    expect(starts(engine)[0]).toMatchObject({ levelsPerSecond: 15 });
    expect(engine.idles.at(-1)).toBeUndefined();
  });

  it('refuses an unknown level', async () => {
    const { voice } = setup(['nemotron-multi']);
    expect(await voice.start({ sessionId: 's', source: 'local', level: 'turbo' })).toMatchObject({ ok: false, error: { code: 'bad_args' } });
  });

  it('status marks the older English Nemotron as legacy', async () => {
    const { voice } = setup(['nemotron-en']);
    const models = (await voice.status()).models;
    expect(models.find((m) => m.id === 'nemotron-en')).toMatchObject({ installed: true, legacy: true });
    expect(models.filter((m) => m.legacy).length).toBe(1);
  });
});

describe('loading the model ahead, and recording while it loads', () => {
  const local = { source: 'local', model: 'nemotron-multi', level: 'balanced', language: 'en' };
  const kinds = (engine: { sent: ToChild[] }) => engine.sent.map((m) => m.t);
  /** An engine whose model takes until `load()` to be there; stopping waits for it, like the real one. */
  const slow = (engine: FakeEngine) => {
    const waiting: (() => void)[] = [];
    let loaded = false;
    engine.reply = (m) => {
      if (m.t === 'warm') {
        if (loaded) return [{ t: 'warmed', rid: m.rid, model: m.model.id, ms: 0 }];
        waiting.push(() => engine.emit({ t: 'warmed', rid: m.rid, model: m.model.id, ms: 4000 }));
      }
      if (m.t === 'start') {
        if (!loaded) waiting.push(() => engine.emit({ t: 'loaded', rid: m.rid, model: 'nemotron-multi', ms: 4000 }));
        return [...(loaded ? [{ t: 'loaded', rid: m.rid, model: 'nemotron-multi', ms: 0 } as const] : []), { t: 'started', rid: m.rid, source: 'fake', sampleRate: 48000 }];
      }
      if (m.t === 'stop') {
        const done = () => engine.emit({ t: 'flushed', rid: m.rid, cancelled: m.cancel, segments: 0 });
        if (loaded || m.cancel) return [{ t: 'flushed', rid: m.rid, cancelled: m.cancel, segments: 0 }];
        waiting.push(() => (engine.emit({ t: 'final', rid: m.rid, text: 'Every word.' }), done()));
      }
      return [];
    };
    return () => {
      loaded = true;
      for (const w of waiting.splice(0)) w();
    };
  };

  it('says it can, loads only the model (never the microphone), and lets it go after 20 s unused', async () => {
    const { voice, engine, events } = setup(['nemotron-multi']);
    expect((await voice.status()).warm).toBe(true);
    engine.sent = [];
    expect(await voice.warm(local)).toEqual({ ok: true, state: 'ready' });
    expect(kinds(engine)).toEqual(['warm']);
    expect(engine.idles.at(-1)).toBe(20_000);
    expect(events).toEqual([]);
    expect(voice.active).toBeUndefined();
  });

  it('the recording after it uses the same process and model, and is not announced as loading', async () => {
    const { voice, engine, events } = setup(['nemotron-multi']);
    await voice.warm({ ...local, useHotwords: true, hotwords: ['OpenHub'] });
    await voice.start({ ...local, sessionId: 's', useHotwords: true, hotwords: ['OpenHub'] });
    const warm = engine.sent.find((m) => m.t === 'warm') as Extract<ToChild, { t: 'warm' }>;
    const start = engine.sent.find((m) => m.t === 'start') as Extract<ToChild, { t: 'start' }>;
    expect(start).toMatchObject({ model: warm.model, threads: warm.threads, provider: warm.provider, hotwordsFile: warm.hotwordsFile });
    expect(engine.disposed).toBe(0);
    expect(events).toEqual([]);
  });

  it('loads the lighter model when a recording would start with it', async () => {
    const { voice, engine, rid } = setup(['nemotron-multi', 'xasr-zh-en']);
    await voice.start({ ...local, sessionId: 's' });
    engine.emit({ t: 'speed', rid: rid(), model: 'nemotron-multi', audioSec: 4, decodeSec: 6 });
    await tick();
    await voice.stop({ sessionId: 's', cancel: false });
    await voice.warm(local);
    expect((engine.sent.at(-1) as { model: { id: string } }).model.id).toBe('xasr-zh-en');
    expect(engine.disposed).toBe(1); // both were loaded after the switch
  });

  it('does not shorten the time a model has left after a recording, nor load it again', async () => {
    const { voice, engine } = setup(['xasr-zh-en']);
    await voice.start({ sessionId: 's', source: 'local', level: 'balanced', language: 'en' });
    await voice.stop({ sessionId: 's', cancel: false });
    await voice.warm({ source: 'local', level: 'balanced', language: 'en' });
    expect(engine.sent.some((m) => m.t === 'warm')).toBe(false);
    expect(engine.idles.at(-1)).toBeGreaterThan(290_000);
  });

  it('does nothing during a recording, and refuses anything but a local model that is there', async () => {
    const { voice, engine } = setup(['nemotron-multi']);
    expect(await voice.warm({ source: 'byok' })).toMatchObject({ ok: false, error: { code: 'bad_args' } });
    expect(await voice.warm({ source: 'local', model: 'xasr-zh-en' })).toMatchObject({ ok: false, error: { code: 'not_installed' } });
    await voice.start({ ...local, sessionId: 's' });
    expect(await voice.warm(local)).toEqual({ ok: true, state: 'busy' });
    expect(engine.sent.some((m) => m.t === 'warm')).toBe(false);
  });

  it('a load that fails or crashes is not tried again by pointing; a recording tries, and works', async () => {
    const { voice, engine, events } = setup(['nemotron-multi']);
    const usual = engine.reply;
    engine.reply = (m) => (m.t === 'warm' ? [{ t: 'warmFailed', rid: m.rid, message: 'no memory' }] : usual(m));
    expect(await voice.warm(local)).toEqual({ ok: true, state: 'failed' });
    expect(await voice.warm(local)).toEqual({ ok: true, state: 'failed' });
    expect(engine.sent.filter((m) => m.t === 'warm')).toHaveLength(1);
    expect(events).toEqual([]);
    expect(await voice.start({ ...local, sessionId: 's' })).toEqual({ ok: true });
    await voice.stop({ sessionId: 's', cancel: true });

    const b = setup(['nemotron-multi']);
    b.engine.reply = () => [];
    const w = b.voice.warm(local);
    await expect.poll(() => b.engine.sent.some((m) => m.t === 'warm')).toBe(true); // it is loading now
    b.engine.crash('SIGABRT');
    expect(await w).toEqual({ ok: true, state: 'failed' });
    expect(b.events).toEqual([]);
  });

  it('clicked while it loads: recording starts at once, says so, and says when the model is ready', async () => {
    const { voice, engine, events } = setup(['nemotron-multi']);
    const load = slow(engine);
    const w = voice.warm(local);
    await tick();
    expect(await voice.start({ ...local, sessionId: 's' })).toEqual({ ok: true });
    expect(await w).toEqual({ ok: true, state: 'busy' });
    expect(engine.disposed).toBe(0);
    expect(events).toEqual([{ sessionId: 's', type: 'model', state: 'loading' }]);
    load();
    expect(events.at(-1)).toEqual({ sessionId: 's', type: 'model', state: 'ready' });
  });

  it('stopped while the model still loads: waits for it and keeps the words, also when stopped twice', async () => {
    const { voice, engine, events } = setup(['nemotron-multi'], { flushMs: 20, loadAfterStopMs: 2000 });
    const load = slow(engine);
    await voice.start({ ...local, sessionId: 's' });
    const stops = [voice.stop({ sessionId: 's', cancel: false }), voice.stop({ sessionId: 's', cancel: false })];
    await tick(60); // longer than a loaded engine may be silent
    expect(events.some((e) => e.type === 'stopped')).toBe(false);
    load();
    await Promise.all(stops);
    expect(events.filter((e) => e.type === 'final' || e.type === 'stopped')).toEqual([
      { sessionId: 's', type: 'final', text: 'Every word.' },
      { sessionId: 's', type: 'stopped', reason: 'user' },
    ]);
  });

  it('cancelled after that stop: ends at once and nothing heard later is sent', async () => {
    const { voice, engine, events } = setup(['nemotron-multi'], { loadAfterStopMs: 5000 });
    const load = slow(engine);
    await voice.start({ ...local, sessionId: 's' });
    const stop = voice.stop({ sessionId: 's', cancel: false });
    await voice.stop({ sessionId: 's', cancel: true });
    await stop;
    load();
    expect(events.filter((e) => e.type !== 'model')).toEqual([{ sessionId: 's', type: 'stopped', reason: 'cancel' }]);
  });

  it('a model that never loads: the recording ends and says the words are lost', async () => {
    const { voice, engine, events } = setup(['nemotron-multi'], { loadAfterStopMs: 30 });
    slow(engine);
    await voice.start({ ...local, sessionId: 's' });
    await voice.stop({ sessionId: 's', cancel: false });
    expect(events.at(-1)).toMatchObject({ type: 'stopped', reason: 'error', message: expect.stringMatching(/did not load in time/) });
  });

  it('the silence limit counts from when the model is loaded', async () => {
    const { voice, engine, events } = setup(['nemotron-multi'], { limits: { silenceMs: 60 } });
    const load = slow(engine);
    await voice.start({ ...local, sessionId: 's' });
    await tick(120);
    expect(events.some((e) => e.type === 'stopped')).toBe(false);
    load();
    await tick(120);
    expect(events.at(-1)).toMatchObject({ type: 'stopped', reason: 'silence' });
  });

  it('stopped while the engine still starts: the microphone is never opened', async () => {
    const { voice, engine } = setup(['nemotron-multi']);
    let up!: () => void;
    engine.ensure = async () => {
      await new Promise<void>((r) => (up = r));
      engine.running = true;
    };
    const start = voice.start({ ...local, sessionId: 's' });
    await tick();
    await voice.stop({ sessionId: 's', cancel: false });
    up();
    expect(await start).toEqual({ ok: true });
    expect(engine.sent.some((m) => m.t === 'start')).toBe(false);
  });

  it('X-ASR stays loaded longer than Nemotron, except in Eco', async () => {
    for (const [model, level, ms] of [
      ['xasr-zh-en', 'eco', 30_000],
      ['xasr-zh-en', 'balanced', 300_000],
      ['xasr-zh-en', 'performance', 600_000],
      ['nemotron-multi', 'balanced', 60_000],
      ['nemotron-multi', 'performance', 180_000],
    ] as const) {
      const { voice, engine } = setup([model]);
      await voice.start({ sessionId: 's', source: 'local', model, level, language: 'en' });
      await voice.stop({ sessionId: 's', cancel: false });
      expect(engine.idles.at(-1), `${model} ${level}`).toBe(ms);
    }
  });
});
