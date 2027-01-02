import { compareVersions, family, isEdition, isMode, modelVersion } from '../shared/modelOrder';
import type { ModelInfo, ProviderInfo } from '../shared/types';
import type { KeyValueStore } from './usageLedger';

/**
 * The day OpenHub first saw a model that nobody gives a date for. The catalogue of release dates
 * ships with the extension, so a model that came out since is not in it: one with a higher version
 * sorts itself (`modelOrder.ts`), but the first of a new line ("nova-1") would stand at the bottom.
 * Such a model turning up in a list that was known before is new, from that day on.
 *
 * Only ids without a date are kept, for the user, on this computer.
 */
const KEY = 'modelsSeen';
/** More unknown ones at once are another plan or another catalogue, not news. */
const MAX_NEWS = 5;
/** `''`: it was there when the list was seen for the first time. */
type Seen = Record<string, Record<string, string>>;

export function withFirstSeen(engine: string, providers: readonly ProviderInfo[], store: KeyValueStore | undefined, now = Date.now()): ProviderInfo[] {
  if (!store) return [...providers];
  const seen = { ...(store.get<Seen>(KEY) ?? {}) };
  let changed = false;
  const d = new Date(now);
  const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const out = providers.map((p) => {
    // A model the user downloaded or typed in is new to this computer, not to the world.
    // And a list with nothing but "Default" is what an engine shows before it has asked.
    if (p.local || p.models.every(isMode)) return p;
    const key = `${engine}/${p.id}`;
    const known = seen[key];
    const unknown = p.models.filter((m) => counts(m, engine) && known?.[m.modelId] === undefined);
    if (!known || unknown.length) {
      const day = known && unknown.length <= MAX_NEWS ? today : '';
      seen[key] = { ...known, ...Object.fromEntries(unknown.map((m) => [m.modelId, day])) };
      changed = true;
    }
    const days = seen[key];
    return { ...p, models: p.models.map((m) => (counts(m, engine) && days[m.modelId] && ahead(m, p.models) ? { ...m, firstSeenAt: days[m.modelId] } : m)) };
  });
  if (changed) void store.update(KEY, seen);
  return out;
}

/** Who shows a model this way: one nobody dates, that is no way to choose ("Default"), no name the user typed and no bare alias ("opus") of an older Claude Code. */
const counts = (m: ModelInfo, engine: string): boolean => !m.releasedAt && !m.own && !isMode(m) && !(engine === 'claude-code' && !m.resolvedId && !m.modelId.includes('-'));

/** The highest of its family, or the first of one. An old version, or another edition of a model that is listed, was only added late. */
function ahead(m: ModelInfo, all: readonly ModelInfo[]): boolean {
  if (isEdition(m, all)) return false;
  const v = modelVersion(m).version;
  return all.filter((o) => o !== m && !isMode(o) && family(o) === family(m)).every((o) => {
    const d = compareVersions(v, modelVersion(o).version);
    return o.releasedAt ? d > 0 : d >= 0;
  });
}
