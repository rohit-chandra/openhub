import type { ModelListState } from './modelList';
import { ENGINE_LABELS } from './types';
import type { AuthStatus, EngineId, EngineStatus, ProviderInfo } from './types';

/** The npm command that installs an engine's CLI; the other engines have none. */
export const INSTALL_COMMANDS: Partial<Record<EngineId, string>> = {
  'claude-code': 'npm install -g @anthropic-ai/claude-code',
  codex: 'npm install -g @openai/codex',
  grok: 'npm install -g @xai-official/grok',
  opencode: 'npm install -g @opencode/cli',
};

/** The setting that names a CLI's path. */
export const PATH_SETTINGS: Partial<Record<EngineId, string>> = {
  'claude-code': 'opencodeHub.claudeCode.path',
  codex: 'opencodeHub.codex.path',
  grok: 'opencodeHub.grok.path',
  opencode: 'opencodeHub.opencode.path',
};

/** What the host knows for the card: the exact sign-in command, and the engine whose CLI is being installed. */
export interface SetupState {
  loginCommand?: string;
  installing?: EngineId;
}

/** What stands between the user and the first message, for the small card (`webview/src/components/Setup.tsx`). */
export type SetupNeed =
  | { kind: 'install'; engine: EngineId; command: string }
  | { kind: 'installing'; engine: EngineId }
  /** The path in the settings leads to no file: installing would not help. */
  | { kind: 'path'; engine: EngineId; setting: string }
  /** It is there but did not start, in the engine's own words. */
  | { kind: 'failed'; engine: EngineId; detail: string }
  | { kind: 'signIn'; engine: EngineId; command?: string }
  | { kind: 'pending'; engine: EngineId }
  /** API-key mode without a key. */
  | { kind: 'key'; engine: EngineId }
  /** Subscription mode, but the CLI bills an API key. */
  | { kind: 'billing'; engine: EngineId }
  | { kind: 'copilot'; engine: EngineId }
  | { kind: 'provider'; engine: EngineId }
  /** opencode without any model. */
  | { kind: 'opencode'; engine: EngineId; command?: string }
  /** opencode with only the models that need no sign-in. */
  | { kind: 'free'; engine: EngineId };

/** `ProviderInfo.signIn` of the opencode provider while nobody is signed in to it. */
export const FREE_MODELS = 'Free models, no sign-in';

export interface SetupFacts {
  engine: EngineId;
  status: EngineStatus | undefined;
  auth: AuthStatus | undefined;
  providers: readonly ProviderInfo[];
  modelList: ModelListState;
  setup: SetupState;
}

export function setupNeed(f: SetupFacts): SetupNeed | undefined {
  const { engine, status, setup } = f;
  if (status?.state === 'unavailable') {
    const command = INSTALL_COMMANDS[engine];
    if (status.missing && command) {
      if (setup.installing === engine) return { kind: 'installing', engine };
      return status.missing === 'path' ? { kind: 'path', engine, setting: PATH_SETTINGS[engine]! } : { kind: 'install', engine, command };
    }
    if (engine === 'direct') return { kind: 'provider', engine };
    if (engine === 'vscode-lm') return { kind: 'copilot', engine };
    return { kind: 'failed', engine, detail: status.detail ?? `${ENGINE_LABELS[engine]} did not start.` };
  }
  const a = f.auth?.engine === engine ? f.auth : undefined;
  if (a?.pending) return { kind: 'pending', engine };
  if (a?.signedIn === false) return a.mode === 'apiKey' ? { kind: 'key', engine } : { kind: 'signIn', engine, command: setup.loginCommand };
  if (a?.mode === 'subscription' && a.signedIn && a.billing === 'apiKey') return { kind: 'billing', engine };
  if (engine === 'opencode' && status?.state === 'ready' && f.modelList.state === 'ready') {
    const usable = f.providers.filter((p) => p.models.length > 0);
    if (!usable.length) return { kind: 'opencode', engine, command: setup.loginCommand };
    if (usable.every((p) => p.signIn === FREE_MODELS)) return { kind: 'free', engine };
  }
  return undefined;
}
