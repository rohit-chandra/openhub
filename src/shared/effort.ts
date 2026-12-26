import type { EffortLevel, ModelInfo } from './types';

/** Lightest first. Engines name their levels differently; anything not listed here sorts last, in the order given. */
const ORDER = ['none', 'off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra', 'persistent'];

const LABELS: Record<string, string> = {
  none: 'Off',
  off: 'Off',
  minimal: 'Minimal',
  low: 'Low',
  medium: 'Medium',
  high: 'High',
  xhigh: 'Extra high',
  max: 'Max',
  ultra: 'Ultra',
  persistent: 'Persistent',
};

const HINTS: Record<string, string> = {
  none: 'No extra thinking',
  off: 'No extra thinking',
  minimal: 'Fastest, very little thinking',
  low: 'Fast answers with lighter thinking',
  medium: 'Balances speed and depth',
  high: 'More thorough, slower',
  xhigh: 'Deeper thinking for complex problems',
  max: 'Deepest thinking, for the hardest problems',
  ultra: 'Deepest thinking, for the hardest problems',
  persistent: 'Keeps working until the task is done and checked',
};

/** Levels that use a plan's limits (or tokens) much faster than the others. */
const COSTLY = new Set(['max', 'ultra', 'persistent']);

export function effortLabel(id: string): string {
  return LABELS[id.toLowerCase()] ?? id.charAt(0).toUpperCase() + id.slice(1);
}

const SHORT: Record<string, string> = { none: 'Off', off: 'Off', minimal: 'Min', medium: 'Med', xhigh: 'XHigh', persistent: 'Pers.' };

/** A label of at most five letters, for where space is tight. */
export function effortShortLabel(id: string): string {
  return SHORT[id.toLowerCase()] ?? effortLabel(id).slice(0, 5);
}

export function effortHint(level: EffortLevel): string {
  return level.description ?? HINTS[level.id.toLowerCase()] ?? '';
}

export function isCostlyEffort(id: string): boolean {
  return COSTLY.has(id.toLowerCase());
}

/** Engine-reported level names as a clean list: valid ids only, no duplicates, lightest first. */
export function toEffortLevels(levels: readonly (string | EffortLevel)[] | undefined): EffortLevel[] | undefined {
  const seen = new Set<string>();
  const out: EffortLevel[] = [];
  for (const raw of levels ?? []) {
    const level = typeof raw === 'string' ? { id: raw } : raw;
    if (!level || typeof level.id !== 'string' || !/^[A-Za-z0-9_-]{1,24}$/.test(level.id) || seen.has(level.id)) continue;
    seen.add(level.id);
    out.push(level.description ? { id: level.id, description: String(level.description) } : { id: level.id });
  }
  if (out.length === 0) return undefined;
  const rank = (id: string) => {
    const i = ORDER.indexOf(id.toLowerCase());
    return i < 0 ? ORDER.length : i;
  };
  return out.map((level, i) => ({ level, i })).sort((a, b) => rank(a.level.id) - rank(b.level.id) || a.i - b.i).map((x) => x.level);
}

/** The level to send for a model: the wanted one when the model has it, otherwise none (the model's default). */
export function resolveEffort(wanted: string | undefined, model: Pick<ModelInfo, 'efforts'> | undefined): string | undefined {
  return wanted && model?.efforts?.some((e) => e.id === wanted) ? wanted : undefined;
}

/** Levels chosen per model, by `provider/model`; `null`: the user went back to that model's own default. */
export type SavedEfforts = Record<string, string | null>;

/** What a level is saved under. An alias (`opus`) counts as the version it runs, so a new version starts afresh. */
export const effortKey = (model: Pick<ModelInfo, 'providerId' | 'modelId' | 'resolvedId'>): string => `${model.providerId}/${model.resolvedId ?? model.modelId}`;

/**
 * The level saved for a model. `legacy` is the one level per engine kept before v0.38.0: it still
 * counts for models without a level of their own, except Claude 5.6. Those start at Medium, and a
 * level saved before they existed was chosen for an earlier version (Claude Code does the same).
 */
export function savedEffort(saved: SavedEfforts | undefined, legacy: string | undefined, model: Pick<ModelInfo, 'providerId' | 'modelId' | 'resolvedId' | 'efforts'> | undefined): string | undefined {
  if (!model) return undefined;
  const key = effortKey(model);
  const own = saved?.[key];
  const wanted = own === undefined ? (/claude-(?:opus|sonnet)-5[-.]6/.test(key) ? undefined : legacy) : (own ?? undefined);
  return resolveEffort(wanted, model);
}

/** Find a level by what the user typed: its id or its label, any case ("extra high", "xhigh"). */
export function matchEffort(text: string, efforts: readonly EffortLevel[] | undefined): EffortLevel | undefined {
  const t = text.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (!t) return undefined;
  return efforts?.find((e) => e.id.toLowerCase().replace(/[\s_-]+/g, '') === t || effortLabel(e.id).toLowerCase().replace(/[\s_-]+/g, '') === t);
}
