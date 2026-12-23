import type { ModelInfo } from '../shared/types';
import table from './modelDates.json';

/**
 * The day each model came out, from models.dev, by which the model picker sorts (see
 * `src/shared/modelOrder.ts`). The list ships with the extension and is refreshed with the prices
 * (`npm run prices`, weekly on GitHub); nothing is downloaded at run time.
 */
const DATES = (table as { dates: Record<string, string> }).dates;

/** A model's own name in an id: `anthropic/claude-opus-5.6`, `us.anthropic.claude-opus-5-6-v1:0` and `claude-opus-5-6` are one model. */
export function dateKey(id: string): string {
  const own = id.toLowerCase().split('/').pop()!.replace(/:.*$/, '');
  return own.replace(/^(?:[a-z]{2,6}\.)?[a-z]+\.(?=[a-z])/, '').replace(/\./g, '-');
}

export function releaseDate(id: string): string | undefined {
  const key = dateKey(id);
  // As it is, then without what providers add: a speed or a channel, a date stamp, a cloud's revision.
  for (const k of [key, key.replace(/-v\d+$/, ''), key.replace(/(?:-v\d+)?$/, '').replace(/-20\d{6}(?:-v\d+)?$/, ''), key.replace(/-(?:fast|ultrafast|latest|free|preview)$/, '')]) if (Object.hasOwn(DATES, k)) return DATES[k];
  return undefined;
}

/** The models with the day each came out, where it is known. What the engine says itself is kept. */
export function withReleaseDates<T extends ModelInfo>(models: readonly T[]): T[] {
  return models.map((m) => {
    if (m.releasedAt) return m;
    const releasedAt = releaseDate(m.resolvedId ?? m.modelId);
    return releasedAt ? { ...m, releasedAt } : m;
  });
}
