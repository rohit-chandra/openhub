// The real engine child process (src/engine/main.ts) with a stand-in recogniser thread that is slow to
// load and counts the audio it is given: nothing said while a model loads may be lost, and loading
// ahead must not open the microphone. The "microphone" is a sound file.
import { fork, type ChildProcess } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { build } from 'esbuild';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { Backlog, encodeWav } from '../../src/audio';
import type { FromChild, ToChild } from '../../src/engine/protocol';

describe('Backlog', () => {
  it('keeps order, never drops, and says when it is full', () => {
    const b = new Backlog(1);
    b.push(Float32Array.of(...new Array<number>(8000).fill(1)), 16000);
    expect(b.full).toBe(false);
    b.push(new Float32Array(24000).fill(2), 48000);
    expect(b.full).toBe(true);
    b.push(new Float32Array(10).fill(3), 16000);
    expect(b.take().map((k) => [k.samples[0], k.samples.length, k.sampleRate])).toEqual([[1, 8000, 16000], [2, 24000, 48000], [3, 10, 16000]]);
    expect(b.full).toBe(false);
    expect(b.take()).toEqual([]);
  });
});

const LOAD_MS = 700;
/** Loads for LOAD_MS, then answers `end` with how much audio it heard and its first and last sample. */
const RECOGNISER = `
const { parentPort } = require('node:worker_threads');
let n = 0, first, last, loaded = false;
const load = () => { if (loaded) return; Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ${LOAD_MS}); loaded = true; };
parentPort.on('message', (m) => {
  if (m.t === 'warm') { load(); parentPort.postMessage({ t: 'warmed', rid: m.rid, model: m.model.id, ms: 0 }); }
  if (m.t === 'begin') { load(); n = 0; first = undefined; parentPort.postMessage({ t: 'loaded', rid: m.rid, model: 'nemotron-multi', ms: 0 }); }
  if (m.t === 'audio') { if (first === undefined) first = m.samples[0]; last = m.samples[m.samples.length - 1]; n += m.samples.length; }
  if (m.t === 'end') {
    if (!m.cancel) parentPort.postMessage({ t: 'final', rid: m.rid, text: JSON.stringify({ n, first, last }) });
    parentPort.postMessage({ t: 'flushed', rid: m.rid, cancelled: m.cancel, segments: 0 });
  }
});`;

describe('the engine process while a model loads', () => {
  let dir: string;
  let child: ChildProcess;
  let got: { m: FromChild; at: number }[];
  const model = { id: 'nemotron-multi', kind: 'online-transducer', dir: '', leadSilenceSec: 0, perStreamLanguage: false } as const;
  const send = (m: ToChild) => child.send(m);
  const until = async (t: FromChild['t'], rid?: number) => {
    for (let i = 0; i < 800; i++) {
      const hit = got.find((g) => g.m.t === t && (rid === undefined || ('rid' in g.m && g.m.rid === rid)));
      if (hit) return hit;
      await new Promise((r) => setTimeout(r, 5));
    }
    throw new Error(`no ${t}; got ${got.map((g) => g.m.t).join(' ')}`);
  };
  const boot = async () => {
    // A list of its own for each process: what an earlier one still had on its way is not this one's.
    const mine: typeof got = (got = []);
    child = fork(path.join(dir, 'engine.js'), [], { serialization: 'advanced', execArgv: [], env: { ...process.env, OPENHUB_VOICE_TEST_WAV: path.join(dir, 'mic.wav') } });
    child.on('message', (m: FromChild) => mine.push({ m, at: Date.now() }));
    await until('ready');
  };

  beforeAll(async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'ohv-backlog-'));
    await build({ entryPoints: [path.resolve(__dirname, '../../src/engine/main.ts')], outfile: path.join(dir, 'engine.js'), bundle: true, platform: 'node', format: 'cjs', external: ['sherpa-onnx-node', 'node-cpal'], logLevel: 'silent' });
    writeFileSync(path.join(dir, 'recognizer.js'), RECOGNISER);
    // A ramp, so the first sample is recognisable.
    writeFileSync(path.join(dir, 'mic.wav'), encodeWav(Float32Array.from({ length: 16000 * 5 }, (_, i) => 0.5 - i / 160000)));
  });
  // Gone before the next test starts, also on a slow machine.
  afterEach(async () => {
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    const gone = new Promise((r) => child.once('exit', r));
    child.kill();
    await gone;
  });
  afterAll(() => rmSync(dir, { recursive: true, force: true }));

  it('records at once and hands over every sample from the first one, in order', async () => {
    await boot();
    send({ t: 'start', rid: 1, mode: 'local', model, threads: 1 });
    const started = await until('started', 1);
    const loaded = await until('loaded', 1);
    expect(started.at).toBeLessThan(loaded.at);
    expect(got.some((g) => g.m.t === 'level' && g.at < loaded.at)).toBe(true);
    await new Promise((r) => setTimeout(r, 300));
    send({ t: 'stop', rid: 1, cancel: false });
    const heard = JSON.parse(((await until('final', 1)).m as { text: string }).text) as { n: number; first: number; last: number };
    expect(heard.first).toBeCloseTo(0.5, 3);
    // The last sample's place on the ramp is the number of samples: nothing is missing in between.
    expect(Math.abs((0.5 - heard.last) * 160000 + 1 - heard.n)).toBeLessThan(12);
    expect(heard.n / 16000).toBeGreaterThan((LOAD_MS / 1000) * 0.6);
  });

  it('stopped before the model is there: the words are still heard', async () => {
    await boot();
    send({ t: 'start', rid: 1, mode: 'local', model, threads: 1 });
    await until('started', 1);
    await new Promise((r) => setTimeout(r, 300));
    send({ t: 'stop', rid: 1, cancel: false });
    const heard = JSON.parse(((await until('final', 1)).m as { text: string }).text) as { n: number; first: number };
    expect(heard.first).toBeCloseTo(0.5, 3);
    expect(heard.n).toBeGreaterThan(16000 * 0.15);
  });

  it('cancelled before the model is there: ends at once, and the next recording gets only its own audio', async () => {
    await boot();
    send({ t: 'start', rid: 1, mode: 'local', model, threads: 1 });
    await until('started', 1);
    send({ t: 'stop', rid: 1, cancel: true });
    await until('flushed', 1);
    expect(got.some((g) => g.m.t === 'loaded')).toBe(false);
    send({ t: 'start', rid: 2, mode: 'local', model, threads: 1 });
    await until('loaded', 2);
    send({ t: 'stop', rid: 2, cancel: false });
    const heard = JSON.parse(((await until('final', 2)).m as { text: string }).text) as { first: number };
    expect(heard.first).toBeCloseTo(0.5, 3);
    expect(got.some((g) => g.m.t === 'final' && g.m.rid === 1)).toBe(false);
  });

  it('loading ahead loads the model and never opens the microphone', async () => {
    await boot();
    send({ t: 'warm', rid: 1, model, threads: 1 });
    await until('warmed', 1);
    await new Promise((r) => setTimeout(r, 200));
    expect(got.map((g) => g.m.t)).toEqual(['ready', 'warmed']);
    send({ t: 'start', rid: 2, mode: 'local', model, threads: 1 });
    const [started, loaded] = [await until('started', 2), await until('loaded', 2)];
    expect(loaded.at - started.at).toBeLessThan(LOAD_MS / 2);
  });
});
