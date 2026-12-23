import type { ModelInfo } from './types';

/**
 * Newest models first. People nearly always want a provider's latest model, so within one
 * provider the list starts with the newest version of every model line (Claude, GPT, Gemini, …),
 * followed by the version before it of each line, and so on down to the oldest.
 *
 * Nothing here knows any model by name: the version is read from the model's id, so a model
 * released tomorrow sorts itself.
 */

export interface ModelVersion {
  /** The model line: the leading word of the id (`claude`, `gpt`, `gemini`, `o`, `llama`). */
  line: string;
  /** Version numbers, most significant first; empty when the id has none (`big-pickle`, an alias such as `default`). */
  version: number[];
  /** A dated snapshot (`-20251101`, `-2025-08-07`) as yyyymmdd, else 0. */
  date: number;
  /** Size within a version: 0 for the largest (opus, pro, max), 3 for the smallest (nano, lite). */
  tier: number;
}

const TIERS: [RegExp, number][] = [
  [/(^|[^a-z])(nano|lite|tiny|micro|instant)([^a-z]|$)/, 3],
  [/(^|[^a-z])(haiku|mini|small|flash|fast|spark)([^a-z]|$)/, 2],
  [/(^|[^a-z])(opus|ultra|max|pro|large|heavy|plus|fable|mythos|xl)([^a-z]|$)/, 0],
];

/** Aliases that stand for "whatever is current": always on top. */
const CURRENT = new Set(['default', 'auto', 'latest']);

export function modelVersion(model: Pick<ModelInfo, 'modelId' | 'resolvedId' | 'name'>): ModelVersion {
  let id = (model.resolvedId ?? model.modelId).toLowerCase();
  // A router's or a cloud's prefix (`anthropic/claude-…`, `us.anthropic.claude-…`) and an Ollama tag or revision (`:70b`, `:0`).
  id = id.slice(id.lastIndexOf('/') + 1).replace(/:.*$/, '');
  id = id.replace(/^(?:[a-z]{2}\.)?[a-z]+\.(?=[a-z])/, '');
  if (!/[a-z]/.test(id)) id = model.name.toLowerCase();

  let date = 0;
  id = id.replace(/(^|[-_@.])(20\d{2})[-_]?(0[1-9]|1[0-2])[-_]?(0[1-9]|[12]\d|3[01])(?=$|[-_.])/, (_m, pre: string, y: string, mo: string, d: string) => {
    date = Number(y) * 10_000 + Number(mo) * 100 + Number(d);
    return pre;
  });

  const line = /^[a-z]+/.exec(id)?.[0] ?? id;

  // The first number in the id that reads as a version: one or two digits, optionally followed by
  // more of them (`4.1`, `3-5`, `1.5.2`). Sizes are not versions: `70b`, `32k`, `1m`, and neither
  // are longer runs of digits (`-001`, `-0125`, `120b`).
  const version: number[] = [];
  const size = '(?![0-9])(?![bkm](?![a-z]))';
  const m = new RegExp(`(?<![0-9.])(\\d{1,2})${size}(?:[.](\\d{1,2})${size}|[-_](\\d{1,2})(?![0-9a-z.]))?(?:[.](\\d{1,2})${size})?`).exec(id);
  if (m) for (const part of [m[1], m[2] ?? m[3], m[4]]) if (part !== undefined) version.push(Number(part));

  let tier = 1;
  let found = false;
  for (const [re, t] of TIERS) {
    if (!re.test(id)) continue;
    // "flash-lite", "pro-mini": the smaller word decides.
    tier = found ? Math.max(tier, t) : t;
    found = true;
  }
  if (/(^|[^a-z])sonnet([^a-z]|$)/.test(id)) tier = 1;
  return { line, version, date, tier };
}

function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** The models of one provider, newest first. Returns a new array; equal models keep the order they came in. */
export function newestFirst<T extends Pick<ModelInfo, 'modelId' | 'resolvedId' | 'name'>>(models: readonly T[]): T[] {
  const parsed = models.map((model, index) => ({ model, index, v: modelVersion(model), current: CURRENT.has(model.modelId.toLowerCase()) }));
  // How many newer versions each model's line has: 0 for the newest version of its line.
  const versions = new Map<string, number[][]>();
  for (const p of parsed) {
    if (p.v.version.length === 0) continue;
    const list = versions.get(p.v.line) ?? [];
    if (!list.some((x) => compareVersions(x, p.v.version) === 0)) list.push(p.v.version);
    versions.set(p.v.line, list);
  }
  for (const list of versions.values()) list.sort((a, b) => compareVersions(b, a));
  const age = (p: (typeof parsed)[number]) => (p.v.version.length === 0 ? 0 : versions.get(p.v.line)!.findIndex((x) => compareVersions(x, p.v.version) === 0));
  const ages = new Map(parsed.map((p) => [p, age(p)]));
  return parsed
    .sort(
      (a, b) =>
        Number(b.current) - Number(a.current) ||
        ages.get(a)! - ages.get(b)! ||
        a.v.line.localeCompare(b.v.line) ||
        // An alias of a line (no version of its own) before the line's numbered models.
        Number(a.v.version.length > 0) - Number(b.v.version.length > 0) ||
        a.v.tier - b.v.tier ||
        // The undated name is the current one; dated snapshots follow, newest first.
        (b.v.date || 99_999_999) - (a.v.date || 99_999_999) ||
        a.model.name.localeCompare(b.model.name, undefined, { numeric: true }) ||
        a.index - b.index,
    )
    .map((p) => p.model);
}

type Ref = { providerId: string; modelId: string };
const refKey = (m: Ref) => `${m.providerId}\n${m.modelId}`;

/** A model line and its size: `claude-opus` for every Opus, whatever its version, date or provider's prefix. */
function family(model: Pick<ModelInfo, 'modelId' | 'resolvedId' | 'name'>): string {
  const id = (model.resolvedId ?? model.modelId).toLowerCase();
  return (
    id
      .slice(id.lastIndexOf('/') + 1)
      .replace(/:.*$/, '')
      .replace(/^(?:[a-z]{2}\.)?[a-z]+\.(?=[a-z])/, '')
      .split(/[-_.\s]+/)
      .filter((w) => !/^v?\d+$/.test(w) && w !== 'latest')
      .join('-') || id
  );
}

/**
 * The few models the picker shows before "More models". `newest`: the newest model of every
 * family of one provider (Opus, Sonnet, Haiku), or with several providers the newest of each in
 * turn; every provider's list is newest first already. `recent`: the one in use and the ones
 * picked lately, where they are not among those.
 */
export function shortList<T extends Pick<ModelInfo, 'providerId' | 'modelId' | 'resolvedId' | 'name'>>(providers: readonly { models: readonly T[] }[], current: Ref | undefined, recent: readonly Ref[] = [], max = { newest: 4, recent: 2 }): { newest: T[]; recent: T[] } {
  const lists = providers.filter((p) => p.models.length > 0);
  const all = lists.flatMap((p) => p.models);
  const newest: T[] = [];
  const seen = new Set<string>();
  const families = new Set<string>();
  // Each provider's next model of a family that is not shown yet.
  const queues = lists.map((p) => {
    const mine = new Set<string>();
    return p.models.filter((m) => {
      const f = family(m);
      if (mine.has(f)) return false;
      mine.add(f);
      return true;
    });
  });
  for (let rank = 0; newest.length < max.newest && queues.some((q) => q.length > rank); rank++) {
    for (const q of queues) {
      const m = q[rank];
      // The same model from a second provider (Anthropic and Copilot) is one row here.
      if (!m || newest.length >= max.newest || (rank > 0 && families.has(family(m)))) continue;
      families.add(family(m));
      seen.add(refKey(m));
      newest.push(m);
    }
  }
  const used: T[] = [];
  for (const ref of [current, ...recent]) {
    const m = ref && all.find((x) => refKey(x) === refKey(ref));
    if (!m || seen.has(refKey(m)) || used.length >= max.recent) continue;
    seen.add(refKey(m));
    used.push(m);
  }
  return { newest, recent: used };
}

/** Whether a model is newer than every model of its line the user has used, and was not used yet: it gets a NEW tag. */
export function isNewer<T extends Pick<ModelInfo, 'providerId' | 'modelId' | 'resolvedId' | 'name'>>(model: T, used: readonly T[]): boolean {
  if (used.some((u) => refKey(u) === refKey(model))) return false;
  const v = modelVersion(model);
  const mine = used.map((u) => modelVersion(u)).filter((u) => u.line === v.line && u.version.length > 0);
  return v.version.length > 0 && mine.length > 0 && mine.every((u) => compareVersions(v.version, u.version) > 0);
}
