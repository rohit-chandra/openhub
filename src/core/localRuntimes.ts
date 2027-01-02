import * as os from 'node:os';
import * as path from 'node:path';
import { promises as fs } from 'node:fs';
import { hostOfUrl, isLocalHost } from '../shared/secretScan';
import { bytesPerToken } from '../shared/localModels';
import type { LocalModel, LocalRuntime, LocalRuntimeId, Machine } from '../shared/localModels';
import { findExecutable, runCapture } from './process';

/**
 * Talks to Ollama and LM Studio about the models themselves (which there are, load, unload). Chats go
 * through the Direct BYOK engine. Only the address the user has for the runtime is contacted.
 */
export interface RuntimeAddress {
  /** With or without the `/v1` of its OpenAI-compatible side. */
  baseUrl: string;
  apiKey?: string;
}

const QUICK_MS = 2500;
/** Loading a large model from a slow disk takes minutes. */
const LOAD_MS = 10 * 60_000;

/** The runtime's own API: its address without the `/v1` of the OpenAI-compatible one. */
export const nativeBase = (baseUrl: string): string => baseUrl.trim().replace(/\/+$/, '').replace(/\/v1$/, '');

async function ask<T>(at: RuntimeAddress, route: string, body?: unknown, timeoutMs = QUICK_MS): Promise<T> {
  const res = await fetch(`${nativeBase(at.baseUrl)}${route}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...(body === undefined ? {} : { 'content-type': 'application/json' }), ...(at.apiKey ? { authorization: `Bearer ${at.apiKey}` } : {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const text = await res.text();
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    json = undefined;
  }
  if (!res.ok) {
    const e = (json as { error?: { message?: string } | string } | undefined)?.error;
    throw new RuntimeError((typeof e === 'string' ? e : e?.message) || `it answered HTTP ${res.status}`, res.status);
  }
  return json as T;
}

export class RuntimeError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

const str = (v: unknown): string | undefined => (typeof v === 'string' && v ? v : undefined);
const pos = (v: unknown): number | undefined => (typeof v === 'number' && v > 0 ? v : undefined);

interface Show {
  capabilities?: string[];
  model_info?: Record<string, unknown>;
}
/** What `/api/show` said, by the model's digest: it only changes with the model. */
const shown = new Map<string, Show>();

async function ollamaModels(at: RuntimeAddress, only?: string): Promise<LocalModel[]> {
  const [tags, ps] = await Promise.all([ask<{ models?: Record<string, unknown>[] }>(at, '/api/tags'), ask<{ models?: Record<string, unknown>[] }>(at, '/api/ps').catch(() => ({ models: [] }))]);
  const running = new Map((ps.models ?? []).map((m) => [str(m.name) ?? str(m.model) ?? '', m]));
  // Cloud models are listed too, without weights on this computer.
  const list = (tags.models ?? []).filter((m) => !m.remote_host && !m.remote_model && (!only || [only, `${only}:latest`].includes(str(m.name) ?? str(m.model) ?? '')));
  const models = await Promise.all(
    list.map(async (m): Promise<LocalModel | undefined> => {
      const id = str(m.name) ?? str(m.model);
      if (!id) return undefined;
      const key = `${id}@${str(m.digest) ?? ''}`;
      let show = shown.get(key);
      if (!show) {
        show = await ask<Show>(at, '/api/show', { model: id }, 5000).catch(() => undefined);
        if (show) shown.set(key, show);
      }
      if (show?.capabilities && !show.capabilities.includes('completion')) return undefined;
      const info = show?.model_info;
      const now = running.get(id);
      return {
        runtime: 'ollama',
        id,
        sizeBytes: pos(m.size) ?? 0,
        maxContext: pos(info?.[`${String(info?.['general.architecture'])}.context_length`]),
        tools: show?.capabilities?.includes('tools'),
        bytesPerToken: bytesPerToken(info),
        loaded: !!now,
        loadedContext: pos(now?.context_length),
      };
    }),
  );
  return models.filter((m): m is LocalModel => !!m);
}

interface LmModel {
  type?: string;
  key?: string;
  id?: string;
  size_bytes?: number;
  max_context_length?: number;
  capabilities?: { trained_for_tool_use?: boolean };
  loaded_instances?: { id?: string; config?: { context_length?: number } }[];
}
const lmModels = async (at: RuntimeAddress): Promise<LmModel[]> => {
  const r = await ask<{ models?: LmModel[]; data?: LmModel[] }>(at, '/api/v1/models');
  return r.models ?? r.data ?? [];
};
async function lmStudioModels(at: RuntimeAddress): Promise<LocalModel[]> {
  return (await lmModels(at)).flatMap((m): LocalModel[] => {
    const id = m.key ?? m.id;
    if (!id || (m.type && m.type !== 'llm' && m.type !== 'vlm')) return [];
    const now = m.loaded_instances?.[0];
    return [{ runtime: 'lmstudio', id, sizeBytes: pos(m.size_bytes) ?? 0, maxContext: pos(m.max_context_length), tools: m.capabilities?.trained_for_tool_use, loaded: !!now, loadedContext: pos(now?.config?.context_length) }];
  });
}

async function installed(id: LocalRuntimeId, env: NodeJS.ProcessEnv, home: string): Promise<boolean> {
  if (await findExecutable(id === 'ollama' ? 'ollama' : 'lms', undefined, env, home)) return true;
  const places = id === 'ollama' ? ['/Applications/Ollama.app', path.join(home, 'AppData', 'Local', 'Programs', 'Ollama')] : [path.join(home, '.lmstudio'), '/Applications/LM Studio.app', path.join(home, 'AppData', 'Local', 'Programs', 'LM Studio')];
  for (const p of places) if (await fs.stat(p).then(() => true, () => false)) return true;
  return false;
}

/** One runtime and the models it has, or `only` that one. Never throws. */
export async function inspectRuntime(id: LocalRuntimeId, at: RuntimeAddress, env: NodeJS.ProcessEnv = process.env, home = os.homedir(), only?: string): Promise<{ runtime: LocalRuntime; models: LocalModel[] }> {
  try {
    const models = await (id === 'ollama' ? ollamaModels(at, only) : lmStudioModels(at).then((l) => l.filter((m) => !only || m.id === only)));
    return { runtime: { id, state: 'running' }, models: models.sort((a, b) => Number(b.loaded) - Number(a.loaded) || a.sizeBytes - b.sizeBytes) };
  } catch (err) {
    if (err instanceof RuntimeError) {
      const problem = err.status === 401 || err.status === 403 ? 'It wants an API key. Add it under Providers' : err.status === 404 && id === 'lmstudio' ? 'Update LM Studio to 0.4 or later to see its models here' : `Its models could not be read: ${err.message.slice(0, 160)}`;
      return { runtime: { id, state: 'running', problem }, models: [] };
    }
    const local = isLocalHost(hostOfUrl(at.baseUrl));
    return { runtime: { id, state: !local || (await installed(id, env, home)) ? 'stopped' : 'missing' }, models: [] };
  }
}

/** Load a model with a context of `context` tokens, unless it is loaded with exactly that. */
export async function loadLocalModel(id: LocalRuntimeId, at: RuntimeAddress, model: string, context: number | undefined): Promise<void> {
  if (id === 'ollama') {
    // An empty request loads the model; Ollama loads it again by itself when the context differs.
    await ask(at, '/api/generate', { model, stream: false, ...(context ? { options: { num_ctx: context } } : {}) }, LOAD_MS);
    return;
  }
  const now = (await lmModels(at)).find((m) => (m.key ?? m.id) === model)?.loaded_instances ?? [];
  if (now.length && (!context || now.some((i) => i.config?.context_length === context))) return;
  for (const i of now) if (i.id) await ask(at, '/api/v1/models/unload', { instance_id: i.id }, 60_000);
  await ask(at, '/api/v1/models/load', { model, ...(context ? { context_length: context } : {}) }, LOAD_MS);
}

export async function unloadLocalModel(id: LocalRuntimeId, at: RuntimeAddress, model: string): Promise<void> {
  if (id === 'ollama') {
    await ask(at, '/api/generate', { model, stream: false, keep_alive: 0 }, 60_000);
    return;
  }
  const now = (await lmModels(at)).find((m) => (m.key ?? m.id) === model)?.loaded_instances ?? [];
  for (const i of now) if (i.id) await ask(at, '/api/v1/models/unload', { instance_id: i.id }, 60_000);
}

let machine: Promise<Machine> | undefined;
/** The computer's memory and graphics card. Read once; only NVIDIA cards and Apple silicon can be told. */
export function readMachine(env: NodeJS.ProcessEnv = process.env): Promise<Machine> {
  machine ??= (async (): Promise<Machine> => {
    const memoryBytes = os.totalmem();
    if (process.platform === 'darwin' && process.arch === 'arm64') return { memoryBytes, unified: true };
    const exe = await findExecutable('nvidia-smi', undefined, env).catch(() => undefined);
    if (!exe) return { memoryBytes };
    const r = await runCapture(exe, ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'], { env, timeoutMs: 5000 });
    return { memoryBytes, ...parseNvidia(r.stdout) };
  })();
  return machine;
}

/** The largest card `nvidia-smi` lists: "NVIDIA GeForce RTX 4070, 12282" (MiB). */
export function parseNvidia(out: string): Pick<Machine, 'gpu'> {
  const cards = out.split(/\r?\n/).flatMap((line) => {
    const m = /^(.+),\s*(\d+)\s*$/.exec(line.trim());
    return m ? [{ name: m[1].replace(/^NVIDIA\s+(GeForce\s+)?/i, '').trim(), memoryBytes: Number(m[2]) * 1024 ** 2 }] : [];
  });
  const gpu = cards.sort((a, b) => b.memoryBytes - a.memoryBytes)[0];
  return gpu ? { gpu } : {};
}
