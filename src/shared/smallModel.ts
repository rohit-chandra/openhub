import { newestFirst } from './modelOrder';
import type { EngineId, ModelInfo, ModelRef } from './types';

/**
 * The low-cost model for OpenHub's own small requests: a chat's name, and the automatic reviewer.
 * The user approved these choices per engine. Always a model the engine lists itself; with none
 * that fits, the chat's own model does it. Pure; no `vscode`, no Node.
 */
interface Family {
  /** Taken first when it is listed. */
  first: RegExp;
  /** Otherwise the newest of these. */
  any: RegExp;
}
const HAIKU: Family = { first: /haiku-?(5[.-]5)/i, any: /haiku/i };
const LUNA: Family = { first: /gpt-6-luna$/i, any: /luna$/i };
const FLASH_LITE: Family = { first: /gemini-3[.-]1-flash-lite/i, any: /gemini.*flash-lite/i };
const DEEPSEEK: Family = { first: /deepseek-flash$/i, any: /deepseek.*flash(?!.*exp)/i };

/** Which maker's small model goes with the provider in use. */
function families(engine: EngineId, provider: string): Family[] {
  if (engine === 'claude-code') return [HAIKU];
  if (engine === 'codex') return [LUNA];
  if (engine === 'vscode-lm') return [LUNA, HAIKU];
  const p = provider.toLowerCase();
  if (/ollama|lm-?studio|llama\.?cpp|local/.test(p)) return [];
  if (/copilot/.test(p)) return [LUNA, HAIKU];
  if (/anthropic|claude/.test(p)) return [HAIKU];
  if (/openai|chatgpt/.test(p)) return [LUNA];
  if (/google|gemini|vertex/.test(p)) return [FLASH_LITE];
  if (/deepseek/.test(p)) return [DEEPSEEK];
  // opencode's own service sells several makers' models.
  if (engine === 'opencode' && /^(opencode|zen)/.test(p)) return [HAIKU, LUNA, FLASH_LITE, DEEPSEEK];
  return [];
}

/** The low-cost model to use beside `current`, or undefined to stay with the chat's own. */
export function smallModel(engine: EngineId, current: ModelRef | undefined, models: readonly ModelInfo[]): ModelRef | undefined {
  if (!current) return undefined;
  const same = models.filter((m) => m.providerId === current.providerId);
  const id = (m: ModelInfo) => m.resolvedId ?? m.modelId;
  for (const f of families(engine, current.providerId)) {
    const hit = same.find((m) => f.first.test(id(m)) || f.first.test(m.modelId)) ?? newestFirst(same.filter((m) => f.any.test(id(m)) || f.any.test(m.modelId)))[0];
    if (hit) return { providerId: hit.providerId, modelId: hit.modelId };
  }
  return undefined;
}
