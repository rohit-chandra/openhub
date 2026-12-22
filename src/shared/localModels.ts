/**
 * Models that run on the user's computer with Ollama or LM Studio: what is there, what fits, and how
 * much context to load a model with. Pure; no `vscode`, no Node.
 */
export type LocalRuntimeId = 'ollama' | 'lmstudio';
export const LOCAL_RUNTIME_IDS: LocalRuntimeId[] = ['ollama', 'lmstudio'];
export const LOCAL_RUNTIME_NAMES: Record<LocalRuntimeId, string> = { ollama: 'Ollama', lmstudio: 'LM Studio' };

export interface LocalRuntime {
  id: LocalRuntimeId;
  state: 'running' | 'stopped' | 'missing';
  /** Why its models could not be read although it runs. */
  problem?: string;
}

export interface LocalModel {
  runtime: LocalRuntimeId;
  id: string;
  sizeBytes: number;
  /** The longest context the model was made for. */
  maxContext?: number;
  /** Whether it can use tools, when the runtime says. */
  tools?: boolean;
  loaded: boolean;
  /** The context it is loaded with now. */
  loadedContext?: number;
  /** The context the user chose (`opencodeHub.localModels.contextLength`). */
  context?: number;
  /** Bytes of memory each token of context takes, worked out from the model's shape; unknown for LM Studio. */
  bytesPerToken?: number;
}

export interface Machine {
  memoryBytes: number;
  /** Undefined when it could not be read. */
  gpu?: { name: string; memoryBytes: number };
  /** Apple silicon: the graphics part uses the computer's own memory. */
  unified?: boolean;
}

export interface LocalModelsView {
  state: 'idle' | 'checking' | 'ready';
  /** Undefined when a runtime's address is another computer. */
  machine: Machine | undefined;
  runtimes: LocalRuntime[];
  models: LocalModel[];
  /** The model that is being loaded or unloaded, as `runtime/id`. */
  busy: string | undefined;
  error: string | undefined;
  /** OpenHub runs in WSL, over SSH or in a container: "this computer" is that one. */
  remote: string | undefined;
}
export const NO_LOCAL_MODELS: LocalModelsView = { state: 'idle', machine: undefined, runtimes: [], models: [], busy: undefined, error: undefined, remote: undefined };

export type LocalModelsAction =
  | { kind: 'open' }
  | { kind: 'refresh' }
  | { kind: 'use'; runtime: LocalRuntimeId; id: string; context?: number }
  | { kind: 'unload'; runtime: LocalRuntimeId; id: string }
  | { kind: 'site'; runtime: LocalRuntimeId };

export const localKey = (m: Pick<LocalModel, 'runtime' | 'id'>): string => `${m.runtime}/${m.id}`;

/** What a runtime needs besides the model and its context (measured values differ; this errs on the safe side). */
const OVERHEAD = 600_000_000;
/** Left for the system and other programs. */
const KEEP_FREE = 0.8;

export const contextBytes = (m: Pick<LocalModel, 'bytesPerToken'>, tokens: number): number | undefined => (m.bytesPerToken ? m.bytesPerToken * tokens : undefined);

export type Fit = 'fits' | 'slow' | 'no' | 'unknown';

/**
 * Whether a model fits with a context of `tokens`. `slow`: it fits the computer's memory but not
 * the graphics card's, so part of it (or all, without a card) runs on the processor.
 */
export function fitOf(m: Pick<LocalModel, 'sizeBytes' | 'bytesPerToken'>, tokens: number, machine: Machine | undefined): Fit {
  if (!machine || !(m.sizeBytes > 0)) return 'unknown';
  const need = m.sizeBytes + (contextBytes(m, tokens) ?? 0) + OVERHEAD;
  if (machine.unified) return need <= machine.memoryBytes * 0.7 ? 'fits' : need <= machine.memoryBytes * KEEP_FREE ? 'slow' : 'no';
  if (machine.gpu && need <= machine.gpu.memoryBytes) return 'fits';
  return need <= machine.memoryBytes * KEEP_FREE + (machine.gpu?.memoryBytes ?? 0) * 0.9 ? 'slow' : 'no';
}

export const FIT_LABEL: Record<Fit, string> = { fits: 'Fits', slow: 'Fits, slower', no: 'Too big', unknown: '' };

/** Coding agents send long prompts: below this they forget the start of the work. */
export const GOOD_CONTEXT = 32_768;
const STOPS = [4096, 8192, 16_384, 32_768, 65_536, 131_072, 262_144];

/** The stops of the context slider: up to what the model was made for, which is always the last one. */
export function contextStops(max: number | undefined): number[] {
  const limit = max && max > 0 ? max : 131_072;
  const list = STOPS.filter((s) => s < limit);
  return [...list, limit];
}

/** The context to show for a model: chosen, loaded, or a sensible start. Always one of its stops. */
export function contextOf(m: Pick<LocalModel, 'context' | 'loadedContext' | 'maxContext'>): number {
  const stops = contextStops(m.maxContext);
  const wanted = m.context ?? m.loadedContext ?? GOOD_CONTEXT;
  return stops.reduce((best, s) => (Math.abs(s - wanted) < Math.abs(best - wanted) ? s : best), stops[0]);
}

/** "19 GB", "4.7 GB", "820 MB". */
export function gb(bytes: number): string {
  const n = bytes / 1e9;
  return n >= 10 ? `${Math.round(n)} GB` : n >= 1 ? `${Number(n.toFixed(1))} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
/** Memory chips are counted in 1,024s: a "32 GB" computer reports a little under 32 GiB. */
export const gib = (bytes: number): string => `${Math.max(1, Math.round(bytes / 1024 ** 3))} GB`;
/** "32K", "256K", "1M". */
export const contextLabel = (tokens: number): string => (tokens >= 1_000_000 ? `${Number((tokens / 1_048_576).toFixed(1))}M` : `${Math.round(tokens / 1024)}K`);

/**
 * Bytes each token of context takes, from what Ollama's `/api/show` says about a model: a key and
 * a value of 16 bits for every layer and every key/value head.
 */
export function bytesPerToken(info: Record<string, unknown> | undefined): number | undefined {
  if (!info) return undefined;
  const arch = String(info['general.architecture'] ?? '');
  const num = (key: string) => {
    const v = info[`${arch}.${key}`];
    return typeof v === 'number' && v > 0 ? v : undefined;
  };
  const layers = num('block_count');
  const heads = num('attention.head_count');
  const kvHeads = num('attention.head_count_kv') ?? heads;
  const width = num('embedding_length');
  const size = num('attention.key_length') ?? (width && heads ? width / heads : undefined);
  return layers && kvHeads && size ? 2 * 2 * layers * kvHeads * size : undefined;
}
