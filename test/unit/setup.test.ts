import { describe, expect, it } from 'vitest';
import { FREE_MODELS, INSTALL_COMMANDS, setupNeed } from '../../src/shared/setup';
import type { SetupFacts } from '../../src/shared/setup';
import type { AuthStatus, EngineId, EngineStatus, ProviderInfo } from '../../src/shared/types';

const model = { providerId: 'p', modelId: 'm', name: 'M' } as ProviderInfo['models'][number];
const provider = (id: string, signIn?: string, models = [model]) => ({ id, name: id, models, signIn }) as ProviderInfo;
const facts = (engine: EngineId, status: Partial<EngineStatus>, more: Partial<SetupFacts> = {}): SetupFacts => ({ engine, status: { engine, state: 'ready', ...status } as EngineStatus, auth: undefined, providers: [], modelList: { state: 'ready' } as SetupFacts['modelList'], setup: {}, ...more });
const auth = (engine: EngineId, a: Partial<AuthStatus>) => ({ engine, mode: 'subscription', ...a }) as AuthStatus;

describe('what stands between the user and the first message', () => {
  it.each(['claude-code', 'codex', 'opencode'] as const)('%s: the exact install command when its CLI is missing', (engine) => {
    expect(setupNeed(facts(engine, { state: 'unavailable', missing: 'cli' }))).toEqual({ kind: 'install', engine, command: INSTALL_COMMANDS[engine] });
    expect(setupNeed(facts(engine, { state: 'unavailable', missing: 'cli' }, { setup: { installing: engine } }))).toEqual({ kind: 'installing', engine });
  });
  it('waits only for the engine that is being installed', () => {
    expect(setupNeed(facts('codex', { state: 'unavailable', missing: 'cli' }, { setup: { installing: 'claude-code' } }))?.kind).toBe('install');
  });
  it('a wrong path setting is not something to install', () => {
    expect(setupNeed(facts('codex', { state: 'unavailable', missing: 'path' }))).toEqual({ kind: 'path', engine: 'codex', setting: 'opencodeHub.codex.path' });
  });
  it("keeps the engine's own words when it is there but fails", () => {
    expect(setupNeed(facts('codex', { state: 'unavailable', detail: 'Codex exited (code 1)' }))).toEqual({ kind: 'failed', engine: 'codex', detail: 'Codex exited (code 1)' });
  });
  it('asks for a provider, or for VS Code’s own sign-in, where there is no CLI', () => {
    expect(setupNeed(facts('direct', { state: 'unavailable' }))?.kind).toBe('provider');
    expect(setupNeed(facts('vscode-lm', { state: 'unavailable' }))?.kind).toBe('copilot');
  });
  it('sign-in: the command, the wait, an API key that is missing, and one that is billed by surprise', () => {
    const of = (a: Partial<AuthStatus>) => setupNeed(facts('codex', {}, { auth: auth('codex', a), setup: { loginCommand: 'codex login' } }));
    expect(of({ signedIn: false })).toEqual({ kind: 'signIn', engine: 'codex', command: 'codex login' });
    expect(of({ signedIn: false, pending: true })?.kind).toBe('pending');
    expect(of({ signedIn: false, mode: 'apiKey' })?.kind).toBe('key');
    expect(of({ signedIn: true, billing: 'apiKey' })?.kind).toBe('billing');
    expect(of({ signedIn: true, billing: 'subscription' })).toBeUndefined();
    expect(of({ signedIn: undefined })).toBeUndefined();
  });
  it('does not show one engine what another engine is missing', () => {
    expect(setupNeed(facts('opencode', {}, { auth: auth('codex', { signedIn: false }), providers: [provider('anthropic', 'API key')] }))).toBeUndefined();
  });
  it('opencode: no model at all, only the free ones, or one of the user’s own', () => {
    const of = (providers: ProviderInfo[], state = 'ready') => setupNeed(facts('opencode', {}, { providers, modelList: { state } as SetupFacts['modelList'] }))?.kind;
    expect(of([])).toBe('opencode');
    expect(of([provider('opencode', undefined, [])])).toBe('opencode');
    expect(of([provider('opencode', FREE_MODELS)])).toBe('free');
    expect(of([provider('opencode', FREE_MODELS), provider('ollama')])).toBeUndefined();
    // The list is still on its way: nothing is said too early.
    expect(of([], 'loading')).toBeUndefined();
  });
});
