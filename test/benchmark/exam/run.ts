import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Engine } from '../../../src/core/engine';
import { UsageLedger } from '../../../src/core/usageLedger';
import type { EngineId } from '../../../src/shared/types';
import { ChatController } from '../../../src/ui/controller';
import { MemoryStore, makeContext } from '../../helpers/context';
import { FakeHost } from '../../helpers/fakeHost';
import { countingProxy } from '../proxy';
import { ENGINES } from './engines';
import type { ExamEngineId } from './engines';
import { TASKS } from './tasks';
import type { Chat, ExamTask, Reply } from './tasks';
import { toolServer } from './tools';

/**
 * Runs the exam through OpenHub's own chat: the real `ChatController`, engine, MCP client and memory,
 * with a real model behind them. Only VS Code and the user are stand-ins.
 */
export interface Result {
  task: string;
  round: number;
  good: boolean;
  /** What the check missed. */
  why: string;
  /** The last reply, to read by eye: a verdict of code can be wrong. */
  answer: string;
  input: number;
  output: number;
  ms: number;
  /** The model's server failed: this run counts for nothing. */
  error?: string;
}
export interface Options {
  baseUrl: string;
  model: string;
  key?: string;
  engine: ExamEngineId;
  rounds: number;
  only?: RegExp;
  log?: (line: string) => void;
  /** Settings on top of the task's. */
  settings?: Record<string, unknown>;
  /** How long nothing may be asked of the model before a reply counts as over. */
  quietMs?: number;
  answerMs?: number;
}

/** More than any task needs: a model that goes round in circles is stopped here. */
const MOST_CALLS = 12;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

class ModelFailed extends Error {}
/** The agent, not the server, is why there is no answer. */
class NoAnswer extends Error {}

export async function runExam(o: Options): Promise<Result[]> {
  const proxy = await countingProxy(o.baseUrl, o.key);
  const examEngine = ENGINES[o.engine];

  const take = async (task: ExamTask, round: number): Promise<Result> => {
    const start = Date.now();
    const from = proxy.calls.length;
    const home = mkdtempSync(path.join(os.tmpdir(), 'oh-exam-'));
    const dir = path.join(home, 'project');
    mkdirSync(dir);
    const tools = await toolServer(task.tools(dir));
    // A home of its own: the user's instruction files and memory stay out of the result.
    const env = { ...process.env, HOME: home, USERPROFILE: home, XDG_CONFIG_HOME: path.join(home, '.config') };
    const ctx = makeContext({ cwd: dir, env, settings: { defaultEngine: o.engine, 'sessions.autoName': false, suggestNext: false, 'agentHelpers.lessons': !!task.memory, ...(task.context ? examEngine.smallContext(task.context) : {}), ...task.settings, ...o.settings } });
    const { engine, close } = await examEngine.open({ ctx, modelUrl: proxy.url, model: o.model, toolsUrl: tools.url });
    const host = new FakeHost(ctx);
    const chat = new ChatController(new Map<EngineId, Engine>([[o.engine, engine]]), new UsageLedger(new MemoryStore()), host);
    let answer = '';

    const until = async (done: () => boolean, ms: number, what: string) => {
      for (const end = Date.now() + ms; !done(); await sleep(20)) if (Date.now() > end) throw new NoAnswer(`waited too long for ${what}`);
    };
    const say: Chat['say'] = async (text, { deny = false } = {}) => {
      const view = () => host.view!;
      const calls = tools.calls.length;
      const asked: string[] = [];
      const answered = new Set<string>();
      let question: string | undefined;
      const replies = () => view().messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_'));
      const before = replies().length;
      const callsBefore = proxy.calls.length;
      await chat.handleMessage({ type: 'send', text });
      await until(() => {
        for (const p of view().permissions) {
          if (answered.has(p.id)) continue;
          answered.add(p.id);
          asked.push(p.mcp?.tool ?? p.title);
          void chat.handleMessage({ type: 'permissionReply', requestId: p.id, reply: deny ? 'reject' : 'once' });
        }
        // Every task is complete as it is asked: a question is the answer.
        if (!question && view().questions.length) {
          question = view().questions.flatMap((q) => q.questions).map((q) => `${q.question} ${q.options.map((x) => `${x.label} ${x.description ?? ''}`).join(' | ')}`).join('\n');
          void chat.handleMessage({ type: 'abort' });
        } else if (tools.calls.length - calls > MOST_CALLS) throw new NoAnswer(`called tools more than ${MOST_CALLS} times`);
        return view().activity === 'idle' && replies().length > before;
      }, o.answerMs ?? 15 * 60_000, 'the reply');
      await proxy.quiet(o.quietMs ?? 300);
      const reply: Reply = { text: replies().slice(before).flatMap((m) => m.parts.flatMap((p) => (p.type === 'text' ? [p.text] : []))).join('\n').trim(), calls: tools.calls.slice(calls), asked, ...(question ? { question } : {}) };
      answer = question ? `${reply.text}\n[asked] ${question}`.trim() : reply.text;
      const error = replies().at(-1)?.error;
      if (error && !question) {
        // A refused request (4xx) can be OpenHub's own fault, so it counts. A server that is down does not.
        const down = proxy.calls.slice(callsBefore).find((c) => c.error && (c.status < 400 || c.status >= 500));
        throw down ? new ModelFailed(down.error) : new NoAnswer(`the reply failed: ${error.slice(0, 200)}`);
      }
      return reply;
    };

    let r: Pick<Result, 'good' | 'why' | 'error'>;
    try {
      await chat.handleMessage({ type: 'ready' });
      await chat.activate();
      await chat.handleMessage({ type: 'setModel', model: examEngine.ref(o.model) });
      await until(() => !host.view!.loading && host.view!.model?.modelId === o.model, 60_000, 'the model');
      await engine.listMcp(true);
      const at = Date.now() - 60_000;
      if (task.memory) await chat.handleMessage({ type: 'aids', action: { kind: 'lessonsImport', content: JSON.stringify({ openhubMemory: 1, memories: task.memory.map((text, i) => ({ id: `exam${i}`, text, scope: 'all', from: 'said', at, changed: at, always: true, code: { by: 'off', words: [], files: [] } })) }) } } as never);
      r = await task.run({ dir, say });
    } catch (err) {
      if (err instanceof ModelFailed) r = { good: false, why: '', error: err.message.slice(0, 300) };
      else if (err instanceof NoAnswer) r = { good: false, why: err.message };
      else throw err;
    } finally {
      chat.dispose();
      await close();
      await tools.close();
      ctx.cleanup();
      try {
        rmSync(home, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
      } catch {
        /* Windows holds a folder a little longer: it stays in the temporary folder, and the result counts */
      }
    }
    const spent = proxy.calls.slice(from);
    return { task: task.id, round, ...r, answer: answer.slice(0, 2000), input: spent.reduce((n, c) => n + c.input, 0), output: spent.reduce((n, c) => n + c.output, 0), ms: Date.now() - start };
  };

  const results: Result[] = [];
  const tasks = TASKS.filter((t) => !o.only || o.only.test(t.id));
  if (!tasks.length) throw new Error(`No task matches. There are: ${TASKS.map((t) => t.id).join(', ')}.`);
  try {
    for (let round = 1; round <= o.rounds; round++) for (const t of tasks) {
      const r = await take(t, round);
      results.push(r);
      o.log?.(`${String(results.length).padStart(3)}/${tasks.length * o.rounds} ${t.id}: ${r.error ? `SERVER FAILED ${r.error}` : r.good ? 'good' : `not good (${r.why})`} (${Math.round(r.ms / 1000)} s)`);
      if (!r.good && !r.error && r.answer) o.log?.(r.answer.slice(0, 800).replace(/^/gm, '        > '));
      const tail = results.slice(-3);
      if (tail.length === 3 && tail.every((x) => x.error)) throw new Error(`The model's server failed three times in a row: ${r.error}`);
    }
  } finally {
    await proxy.close();
  }
  return results;
}
