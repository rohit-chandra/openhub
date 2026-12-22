import type { Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { inspectRuntime, loadLocalModel, readMachine, unloadLocalModel } from '../core/localRuntimes';
import type { RuntimeAddress } from '../core/localRuntimes';
import { presetById, resolveProvider, secretKeyFor } from '../engines/direct/presets';
import type { ProviderConfig } from '../engines/direct/presets';
import { LOCAL_RUNTIME_IDS, LOCAL_RUNTIME_NAMES, localKey } from '../shared/localModels';
import type { LocalModelsAction, LocalModelsView, LocalRuntimeId } from '../shared/localModels';
import { hostOfUrl, isLocalHost } from '../shared/secretScan';
import type { ModelRef } from '../shared/types';

export interface LocalModelsHost {
  log: Logger;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  secret(key: string): Promise<string | undefined>;
  env(): NodeJS.ProcessEnv;
  remote(): string | undefined;
  view(): LocalModelsView;
  set(patch: Partial<LocalModelsView>): void;
  openPanel(): void;
  closePanel(): void;
  openExternal(url: string): Promise<void>;
  /** Switch the chat to this model of the Direct BYOK engine. `added`: its provider is new in the settings. */
  useModel(model: ModelRef, added: boolean): Promise<void>;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

const SITES: Record<LocalRuntimeId, string> = { ollama: 'https://ollama.com/download', lmstudio: 'https://lmstudio.ai/download' };

/** The "Local models" sheet: what Ollama and LM Studio have, load and unload, and use one in the chat. */
export class LocalModels {
  private run = 0;

  constructor(private readonly c: LocalModelsHost) {}

  private providers(): ProviderConfig[] {
    const list = this.c.config<ProviderConfig[]>('providers', []);
    return Array.isArray(list) ? list : [];
  }

  private async address(id: LocalRuntimeId): Promise<RuntimeAddress> {
    const own = this.providers().find((p) => p.id === id);
    return { baseUrl: own ? resolveProvider(own).baseUrl : presetById(id)!.baseUrl, apiKey: await this.c.secret(secretKeyFor(id)) };
  }

  async handle(a: LocalModelsAction): Promise<void> {
    switch (a.kind) {
      case 'open':
        this.c.openPanel();
        return this.refresh();
      case 'refresh':
        return this.refresh();
      case 'site':
        return this.c.openExternal(SITES[a.runtime]);
      case 'use':
        return this.use(a.runtime, a.id, a.context);
      case 'unload':
        return this.work(a.runtime, a.id, async (at) => {
          await unloadLocalModel(a.runtime, at, a.id);
          await this.refresh();
        }, 'unload');
    }
  }

  async refresh(): Promise<void> {
    const run = ++this.run;
    this.c.set({ state: this.c.view().models.length || this.c.view().runtimes.length ? 'ready' : 'checking', error: undefined, remote: this.c.remote() });
    const at = await Promise.all(LOCAL_RUNTIME_IDS.map((id) => this.address(id)));
    const [machine, ...found] = await Promise.all([readMachine(this.c.env()).catch(() => undefined), ...LOCAL_RUNTIME_IDS.map((id, i) => inspectRuntime(id, at[i], this.c.env()))]);
    if (run !== this.run) return;
    const chosen = this.c.config<Record<string, number>>('localModels.contextLength', {}) ?? {};
    const here = at.every((x) => isLocalHost(hostOfUrl(x.baseUrl)));
    this.c.set({ state: 'ready', machine: here ? machine : undefined, runtimes: found.map((f) => f.runtime), models: found.flatMap((f) => f.models.map((m) => ({ ...m, context: chosen[localKey(m)] }))) });
  }

  private async work(runtime: LocalRuntimeId, id: string, fn: (at: RuntimeAddress) => Promise<void>, what: 'load' | 'unload'): Promise<void> {
    if (this.c.view().busy) return;
    this.c.set({ busy: localKey({ runtime, id }), error: undefined });
    try {
      await fn(await this.address(runtime));
    } catch (err) {
      this.c.log.warn(`Local models: ${errorMessage(err)}`);
      const why = err instanceof Error && err.name === 'TimeoutError' ? 'it took too long' : errorMessage(err).replace(/\.$/, '');
      this.c.set({ error: `${LOCAL_RUNTIME_NAMES[runtime]} could not ${what} ${id}: ${why}.` });
    } finally {
      this.c.set({ busy: undefined });
    }
  }

  private async use(runtime: LocalRuntimeId, id: string, context: number | undefined): Promise<void> {
    await this.work(runtime, id, async (at) => {
      if (context) {
        const chosen = this.c.config<Record<string, number>>('localModels.contextLength', {}) ?? {};
        const key = localKey({ runtime, id });
        if (chosen[key] !== context) await this.c.updateConfig('localModels.contextLength', { ...chosen, [key]: context });
      }
      await loadLocalModel(runtime, at, id, context);
      const providers = this.providers();
      const added = !providers.some((p) => p.id === runtime);
      const preset = presetById(runtime)!;
      if (added) await this.c.updateConfig('providers', [...providers, { id: preset.id, name: preset.name, type: preset.type, baseUrl: preset.baseUrl }]);
      await this.c.useModel({ providerId: runtime, modelId: id }, added);
      this.c.closePanel();
      this.c.notify('info', `Using ${id} on ${LOCAL_RUNTIME_NAMES[runtime]}.`);
      void this.refresh();
    }, 'load');
  }
}
