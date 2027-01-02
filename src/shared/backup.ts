/** "Carry on when a plan runs out": the backup model and the card that offers it. Pure; no `vscode`, no Node. */
import type { BillingKind } from './spend';
import type { EngineId, ModelRef } from './types';

export interface BackupTarget {
  engine: EngineId;
  model: ModelRef;
  name: string;
}

export interface BackupCard {
  id: string;
  /** The conversation that stopped; after `moved`, the one it goes on in. */
  engine: EngineId;
  sessionId: string;
  kind: 'limit' | 'outage';
  title: string;
  status: 'offer' | 'moving' | 'waiting' | 'moved';
  resetAt?: number;
  target?: BackupTarget;
  /** How the backup is paid for: `checking` until its engine has said, `unknown` when it does not. */
  billing?: BillingKind | 'checking' | 'unknown';
  /** After `moved`: the conversation it came from. */
  from?: { engine: EngineId; sessionId: string; name: string };
}

/** `opencodeHub.backup.model` as it comes from the settings; undefined when it is empty or not usable. */
export function backupTarget(raw: unknown, engines: readonly EngineId[]): BackupTarget | undefined {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const text = (k: string) => (typeof r[k] === 'string' && (r[k] as string).trim() ? (r[k] as string).trim() : undefined);
  const engine = engines.find((e) => e === r.engine);
  const provider = text('provider');
  const model = text('model');
  if (!engine || !provider || !model) return undefined;
  return { engine, model: { providerId: provider, modelId: model }, name: text('name') ?? model };
}

/** The line under the card's buttons: how the backup is paid for. */
export function billingLine(target: BackupTarget, billing: BackupCard['billing']): string {
  switch (billing) {
    case 'billed':
      return `Billed per token to your API key or credits, not to a plan`;
    case 'requests':
      return 'Counts against your GitHub Copilot plan';
    case 'subscription':
      return target.engine === 'codex' ? 'Included in your ChatGPT plan' : target.engine === 'claude-code' ? 'Included in your Claude plan' : target.engine === 'grok' ? 'Included in your Grok plan' : 'Included in the plan you signed in with';
    case 'unknown':
      return 'OpenHub could not tell how this model is billed';
    default:
      return 'Checking how it is billed…';
  }
}
