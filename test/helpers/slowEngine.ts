import type { Engine, EngineContext } from '../../src/core/engine';
import { LocalEngine } from '../../src/core/localEngine';
import type { Turn } from '../../src/core/localEngine';
import type { EngineCapabilities, EngineId, ProviderInfo } from '../../src/shared/types';

const caps: EngineCapabilities = { agents: false, fork: true, forkAt: true, rewind: false, checkpointed: false, share: false, undo: false, compact: false, images: true, mcpToggle: false, permissions: false, providerAuth: false, remoteSessions: false, steer: false };

/** An engine with OpenHub's real session store that becomes ready when the test says so, and answers "echo: …". */
export class SlowEngine extends LocalEngine implements Engine {
  readonly id: EngineId;
  readonly capabilities = caps;
  /** What reached the model, in order. */
  readonly prompts: { sessionId: string; text: string }[] = [];
  available = true;
  private open!: () => void;
  private gate: Promise<void>;

  constructor(ctx: EngineContext, id: EngineId = 'direct', slow = true) {
    super(ctx, id);
    this.id = id;
    this.gate = new Promise((r) => (this.open = r));
    if (!slow) this.open();
  }

  /** The program behind the engine is up. */
  ready(): void {
    this.open();
  }

  protected async checkAvailability(): Promise<{ ok: boolean; detail?: string }> {
    await this.gate;
    return this.available ? { ok: true } : { ok: false, detail: 'It is not installed.' };
  }

  async listProviders(): Promise<ProviderInfo[]> {
    return [{ id: 'p', name: 'P', connected: true, models: [{ providerId: 'p', modelId: 'm', name: 'M', supportsImages: true, supportsTools: true }] }];
  }

  protected async runTurn(turn: Turn): Promise<void> {
    this.prompts.push({ sessionId: turn.session.info.id, text: turn.input.text });
    turn.assistant.text(`echo: ${turn.input.text}`);
  }
}
