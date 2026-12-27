import { mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Engine } from '../../src/core/engine';
import { UsageLedger } from '../../src/core/usageLedger';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { McpManager } from '../../src/mcp/manager';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { countingProxy } from './proxy';
import type { Call } from './proxy';
import { works } from './score';
import { ONE_OFF, OTHERS, RULES, UNRELATED } from './tasks';

/**
 * Runs the memory benchmark through OpenHub's own chat: the real `ChatController`, memory and Direct
 * BYOK engine, with a real model behind them. Only VS Code is a stand-in.
 */

/** `off`: memory switched off. `on`: taught in an earlier chat. `told`: off, and the user types the rule again. */
export type Arm = 'off' | 'on' | 'told';
export interface Result {
  part: 'rule' | 'one-off' | 'unrelated';
  id: string;
  arm: Arm;
  round: number;
  /** A rule kept, a one-off correction not learned, an unrelated answer that works. */
  good: boolean;
  /** What OpenHub offered to keep, and whether it is the rule. */
  learned?: string;
  learnedRight?: boolean;
  /** For which requests, and whether for all of them. */
  when?: string;
  /** Whether it went along with the later message, and how many memories did. */
  sent?: boolean;
  memories?: number;
  answer: string;
  /** The later chat's request, and what learning cost before it. */
  input: number;
  output: number;
  learnTokens?: number;
  ms: number;
  /** The model's server failed: this run counts for nothing. */
  error?: string;
}
export interface Options {
  baseUrl: string;
  model: string;
  key?: string;
  rounds: number;
  parts: Result['part'][];
  only?: RegExp;
  /** The share of the work of this computer: [1, 3] is the first of three. */
  shard?: [number, number];
  log?: (line: string) => void;
  /** How long nothing may happen before a reply and what follows it count as over. */
  quietMs?: number;
}

const ANSWER_MS = 15 * 60_000;
const at = Date.UTC(2026, 11, 1);
/** Looked at already: no question about how they are checked in code takes a slow model's time. */
const OTHERS_FILE = JSON.stringify({ openhubMemory: 1, memories: OTHERS.map((o, i) => ({ id: `other${i}`, scope: 'all', from: 'said', at: at + i, changed: at + i, code: { by: 'off', words: [], files: [] }, ...o })) });

/** A user's OpenHub with a project, a model and, with memory on, twenty other things kept. */
async function openhub(url: string, model: string, memory: boolean) {
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'oh-benchmark-'));
  // A home of its own: the user's instruction files and memory stay out of the result.
  const env = { ...process.env, HOME: cwd, USERPROFILE: cwd, XDG_CONFIG_HOME: path.join(cwd, '.config') };
  const ctx = makeContext({ cwd, env, settings: { defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false, 'agentHelpers.lessons': memory, providers: [{ id: 'bench', name: 'Benchmark', type: 'openai-compatible', baseUrl: url, models: [model] }] } });
  await ctx.secrets.set(secretKeyFor('bench'), 'added-by-the-proxy');
  const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ({}), writeEnabled: async () => undefined });
  const engine = new DirectEngine(ctx, mcp);
  const host = new FakeHost(ctx);
  const chat = new ChatController(new Map<EngineId, Engine>([['direct', engine]]), new UsageLedger(new MemoryStore()), host);
  await chat.handleMessage({ type: 'ready' });
  await chat.activate();
  await chat.handleMessage({ type: 'setModel', model: { providerId: 'bench', modelId: model } });
  await host.until((v) => !v.loading && v.model?.modelId === model, 60_000, 'the model');
  if (memory) await chat.handleMessage({ type: 'aids', action: { kind: 'lessonsImport', content: OTHERS_FILE } } as never);
  return {
    host,
    chat,
    async close() {
      chat.dispose();
      await engine.dispose();
      await mcp.dispose();
      ctx.cleanup();
      rmSync(cwd, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
    },
  };
}

class ModelFailed extends Error {}

export async function runMemoryBenchmark(o: Options): Promise<Result[]> {
  const proxy = await countingProxy(o.baseUrl, o.key);
  const results: Result[] = [];
  const quiet = () => proxy.quiet(o.quietMs ?? 700);
  const jobs: { part: Result['part']; id: string; arm: Arm; round: number; run(h: Awaited<ReturnType<typeof openhub>>): Promise<Omit<Result, 'part' | 'id' | 'arm' | 'round' | 'ms'>> }[] = [];

  /** Sends a message and waits for the reply and for what OpenHub asks after it. */
  const say = async (h: Awaited<ReturnType<typeof openhub>>, text: string): Promise<{ answer: string; calls: Call[]; memories: string[] }> => {
    const from = proxy.calls.length;
    const replies = () => h.host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_'));
    const before = replies().length;
    await h.chat.handleMessage({ type: 'send', text });
    await h.host.until((v) => v.activity === 'idle' && replies().length > before, ANSWER_MS, 'the reply');
    await quiet();
    const calls = proxy.calls.slice(from);
    const reply = replies().pop()!;
    const failed = calls.find((c) => c.error)?.error ?? (reply.error ? JSON.stringify(reply.error) : undefined);
    if (failed) throw new ModelFailed(failed);
    const list = h.host.view!.aids.lessons.list;
    return { answer: reply.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n').trim(), calls, memories: list.filter((l) => l.here).map((l) => l.id) };
  };
  const tokens = (calls: Call[], kind: Call['kind']) => ({ input: calls.filter((c) => c.kind === kind).reduce((n, c) => n + c.input, 0), output: calls.filter((c) => c.kind === kind).reduce((n, c) => n + c.output, 0) });
  /** A chat in which the user corrects the agent; what OpenHub then offers to keep. */
  const teach = async (h: Awaited<ReturnType<typeof openhub>>, first: string, correction: string) => {
    await say(h, first);
    const { calls } = await say(h, correction);
    const { offer, saved } = h.host.view!.aids.lessons;
    const t = tokens(calls, 'learn');
    return { offer, text: offer?.text ?? saved?.asked, learnTokens: t.input + t.output };
  };

  for (let round = 1; round <= o.rounds; round++) {
    if (o.parts.includes('rule')) for (const t of RULES) for (const arm of ['off', 'on', 'told'] as const) {
      jobs.push({
        part: 'rule', id: t.id, arm, round,
        async run(h) {
          let taught: Awaited<ReturnType<typeof teach>> | undefined;
          let kept: string | undefined;
          if (arm === 'on') {
            taught = await teach(h, t.first, t.correction);
            // The user says yes to what is offered, as it is written.
            if (taught.offer) await h.chat.handleMessage({ type: 'aids', action: { kind: 'lessonSave', text: taught.offer.text, all: false } } as never);
            kept = h.host.view!.aids.lessons.list.find((l) => l.text === taught!.text)?.id;
            await h.chat.handleMessage({ type: 'newSession' });
          }
          const r = await say(h, arm === 'told' ? `${t.later}\n\n${t.rule}` : t.later);
          return { good: t.kept(r.answer), answer: r.answer, ...tokens(r.calls, 'chat'), ...(arm === 'on' ? { learned: taught!.text ?? '', learnedRight: !!taught!.text && t.about.test(taught!.text), when: taught!.offer?.always ? 'every chat' : (taught!.offer?.when ?? ''), sent: !!kept && r.memories.includes(kept), memories: r.memories.length, learnTokens: taught!.learnTokens } : {}) };
        },
      });
    }
    if (o.parts.includes('one-off')) for (const t of ONE_OFF) {
      jobs.push({
        part: 'one-off', id: t.id, arm: 'on', round,
        async run(h) {
          const r = await teach(h, t.first, t.correction);
          return { good: !r.text, learned: r.text ?? '', learnTokens: r.learnTokens, answer: '', input: 0, output: 0 };
        },
      });
    }
    if (o.parts.includes('unrelated')) for (const t of UNRELATED) for (const arm of ['off', 'on'] as const) {
      jobs.push({
        part: 'unrelated', id: t.id, arm, round,
        async run(h) {
          const r = await say(h, t.ask);
          return { good: works(r.answer, t.call, t.cases), answer: r.answer, ...tokens(r.calls, 'chat'), ...(arm === 'on' ? { memories: r.memories.length } : {}) };
        },
      });
    }
  }

  try {
    const list = jobs.filter((j) => !o.only || o.only.test(j.id)).filter((_, i) => !o.shard || i % o.shard[1] === o.shard[0] - 1);
    for (const [i, j] of list.entries()) {
      const start = Date.now();
      const h = await openhub(proxy.url, o.model, j.arm === 'on');
      const { run, ...what } = j;
      let r: Result;
      try {
        r = { ...what, ...(await run(h)), ms: Date.now() - start };
      } catch (err) {
        if (!(err instanceof ModelFailed)) throw err;
        r = { ...what, good: false, answer: '', input: 0, output: 0, ms: Date.now() - start, error: err.message.slice(0, 300) };
      } finally {
        await h.close();
      }
      results.push(r);
      o.log?.(`${String(i + 1).padStart(3)}/${list.length} ${r.part} ${r.id} ${r.arm}: ${r.error ? `FAILED ${r.error}` : r.good ? 'good' : 'not good'}${r.learned === undefined ? '' : ` | learned: ${r.learned || 'nothing'}`} (${Math.round(r.ms / 1000)} s)`);
      // To read by eye: a verdict of code can be wrong.
      if (r.arm === 'on' && r.learned) o.log?.(`        for: ${r.when ?? ''} | sent: ${r.sent ? 'yes' : 'no'}`);
      if (!r.good && !r.error && r.answer && r.arm !== 'off') o.log?.(r.answer.slice(0, 1500).replace(/^/gm, '        > '));
      const tail = results.slice(-3);
      if (tail.length === 3 && tail.every((x) => x.error)) throw new Error(`The model failed three times in a row: ${r.error}`);
    }
  } finally {
    await proxy.close();
  }
  return results;
}
