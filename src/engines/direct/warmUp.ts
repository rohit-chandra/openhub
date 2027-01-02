import type { Logger } from '../../core/engine';
import { errorMessage } from '../../core/engine';
import { awakePlatform, onBattery } from '../../core/keepAwake';
import { inspectRuntime, loadLocalModel, readMachine } from '../../core/localRuntimes';
import { fitOf } from '../../shared/localModels';
import type { LocalRuntimeId } from '../../shared/localModels';
import { hostOfUrl, isLocalHost } from '../../shared/secretScan';
import type { ModelRef } from '../../shared/types';

export const LOAD_WHILE_TYPING = 'localModels.loadWhileTyping';

/** What Ollama starts a model with, at the least, when nobody chose a context. */
const SMALLEST_CONTEXT = 4096;

export interface WarmUpHost {
  log: Logger;
  config<T>(key: string, fallback: T): T;
  env(): NodeJS.ProcessEnv;
  /** The model that is being loaded, and undefined when it is done (or failed). */
  loading(model: ModelRef | undefined): void;
  /** Replaced in tests. */
  battery?(): Promise<boolean | undefined>;
  machine?: typeof readMachine;
}

/**
 * Loads a model of the user's own Ollama or LM Studio while the message to it is being written, so
 * that Send does not wait for it. It makes the same request a message leads to, so the model is there
 * with the same context and for as long, and is not loaded a second time. It never fails aloud: when
 * the model cannot be loaded, the message itself says why.
 */
export class LocalWarmUp {
  private readonly running = new Map<string, Promise<void>>();
  /** The load the chat shows: the latest one. */
  private shown = 0;

  constructor(private readonly h: WarmUpHost) {}

  start(runtime: string, at: { baseUrl: string; apiKey?: string }, model: string, context: number | undefined): void {
    if (runtime !== 'ollama' && runtime !== 'lmstudio') return;
    // LM Studio unloads a model that a message loaded after an hour without use, but keeps one that was
    // loaded by request. With a chosen context the message itself makes that request; without one it does not.
    if (runtime === 'lmstudio' && !context) return;
    if (!isLocalHost(hostOfUrl(at.baseUrl)) || !this.h.config<boolean>(LOAD_WHILE_TYPING, true)) return;
    const key = `${runtime}/${model}`;
    if (this.running.has(key)) return;
    const run = this.load(runtime, at, model, context)
      .catch((err) => this.h.log.info(`${key} was not loaded ahead of the message: ${errorMessage(err)}`))
      .finally(() => this.running.delete(key));
    this.running.set(key, run);
  }

  /**
   * Waits for a model that is being loaded. LM Studio would load it a second time for a message that
   * comes before it is there; Ollama lets the message wait by itself.
   */
  async settled(runtime: string, model: string, signal: AbortSignal): Promise<void> {
    const run = this.running.get(`${runtime}/${model}`);
    if (!run || signal.aborted) return;
    await new Promise<void>((resolve) => {
      const done = () => (signal.removeEventListener('abort', done), resolve());
      signal.addEventListener('abort', done);
      void run.then(done);
    });
  }

  private async load(runtime: LocalRuntimeId, at: { baseUrl: string; apiKey?: string }, id: string, context: number | undefined): Promise<void> {
    const env = this.h.env();
    const found = (await inspectRuntime(runtime, at, env, undefined, id)).models[0];
    // Loaded with another context counts as loaded: another program may be using it.
    if (!found || found.loaded) return;
    const machine = await (this.h.machine ?? readMachine)(env).catch(() => undefined);
    if (fitOf(found, context ?? SMALLEST_CONTEXT, machine) === 'no') return this.h.log.info(`${runtime}/${id} is not loaded ahead: it looks too big for this computer.`);
    if (await (this.h.battery ?? (() => onBattery(awakePlatform())))()) return this.h.log.debug(`${runtime}/${id} is not loaded ahead: the computer runs on battery.`);
    const started = Date.now();
    const mine = ++this.shown;
    this.h.loading({ providerId: runtime, modelId: id });
    try {
      await loadLocalModel(runtime, at, id, context);
      this.h.log.info(`Loaded ${runtime}/${id} while the message was being written (${((Date.now() - started) / 1000).toFixed(1)} s).`);
    } finally {
      if (mine === this.shown) this.h.loading(undefined);
    }
  }
}
