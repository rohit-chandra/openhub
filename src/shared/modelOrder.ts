import type { ModelInfo } from './types';

/**
 * Newest models first. People nearly always want a provider's latest model, so a list is sorted by
 * the day each model came out (`ModelInfo.releasedAt`). A model without a known day takes its place
 * by its version: right above the newest dated one of its line that it is newer than. Names alone
 * mislead: `grok-4.20` is older than Grok 4.7, and a preview without a number is not the latest.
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

type Named = Pick<ModelInfo, 'modelId' | 'resolvedId' | 'name' | 'releasedAt' | 'firstSeenAt'>;

/** "Default", "Auto", "Opus Plan Mode": ways to let the engine choose, not models. They stand after the models. */
const MODES = new Set(['default', 'auto', 'latest', 'opusplan']);
export const isMode = (m: Pick<ModelInfo, 'modelId'>): boolean => MODES.has(m.modelId.toLowerCase());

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

export function compareVersions(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

/** The models of one provider, newest first. Returns a new array; equal models keep the order they came in. */
export function newestFirst<T extends Named>(models: readonly T[]): T[] {
  const parsed = models.map((model, index) => ({ model, index, v: modelVersion(model), mode: isMode(model) }));
  const dated = parsed.filter((p) => !p.mode && p.model.releasedAt && p.v.version.length > 0);
  const day = (p: (typeof parsed)[number]): string => {
    if (p.mode) return '';
    const own = p.model.releasedAt ?? p.model.firstSeenAt;
    if (own) return own;
    if (p.v.version.length === 0) return '';
    // No day known: the day of the newest model of its line that is not newer than it.
    let best = '';
    for (const o of dated) if (o.v.line === p.v.line && compareVersions(o.v.version, p.v.version) <= 0 && o.model.releasedAt! > best) best = o.model.releasedAt!;
    return best;
  };
  // Without any day to go by: how many newer versions each model's line has, so that every line's newest come first.
  const versions = new Map<string, number[][]>();
  for (const p of parsed) {
    if (p.v.version.length === 0) continue;
    const list = versions.get(p.v.line) ?? [];
    if (!list.some((x) => compareVersions(x, p.v.version) === 0)) list.push(p.v.version);
    versions.set(p.v.line, list);
  }
  for (const list of versions.values()) list.sort((a, b) => compareVersions(b, a));
  const age = (p: (typeof parsed)[number]) => (p.v.version.length === 0 ? Infinity : versions.get(p.v.line)!.findIndex((x) => compareVersions(x, p.v.version) === 0));
  const keys = new Map(parsed.map((p) => [p, { day: day(p), age: age(p) }]));
  return parsed
    .sort((a, b) => {
      const ka = keys.get(a)!;
      const kb = keys.get(b)!;
      return (
        Number(a.mode) - Number(b.mode) ||
        (a.mode ? a.index - b.index : 0) ||
        (ka.day < kb.day ? 1 : ka.day > kb.day ? -1 : 0) ||
        // Of one day (or of no known day).
        (a.v.line === b.v.line ? compareVersions(b.v.version, a.v.version) : 0) ||
        (ka.age === kb.age ? 0 : ka.age - kb.age) ||
        a.v.line.localeCompare(b.v.line) ||
        a.v.tier - b.v.tier ||
        // The undated name is the current one; dated snapshots follow, newest first.
        (b.v.date || 99_999_999) - (a.v.date || 99_999_999) ||
        a.model.name.localeCompare(b.model.name, undefined, { numeric: true }) ||
        a.index - b.index
      );
    })
    .map((p) => p.model);
}

type Ref = { providerId: string; modelId: string };
const refKey = (m: Ref) => `${m.providerId}\n${m.modelId}`;

/** A model line and its size: `claude-opus` for every Opus, whatever its version, date or provider's prefix. */
export function family(model: Named): string {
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

const plain = (m: Named): string => {
  const id = (m.resolvedId ?? m.modelId).toLowerCase();
  return id.slice(id.lastIndexOf('/') + 1).replace(/:.*$/, '').replace(/\./g, '-');
};
/** What a provider adds to a model's name for another speed, price or audience. A size (`-mini`, `-pro`) is a model of its own. */
const EDITION = /^(?:fast|ultrafast|highspeed|turbo|flex|priority|spot|batch|free|latest|preview|beta|exp|experimental|healthcare|thinking|reasoning|non-reasoning|extended|online)(?:-|$)/;
/** A variant of a model that is in the list itself: it stays under "More models". */
export function isEdition(m: Named, all: readonly Named[]): boolean {
  const id = plain(m);
  return all.some((o) => o !== m && !isMode(o) && id.startsWith(`${plain(o)}-`) && EDITION.test(id.slice(plain(o).length + 1)));
}

/**
 * The few models the picker shows before "More models". `newest`: the newest model of every
 * family of one provider (Opus, Sonnet, Haiku), or with several providers the newest of each in
 * turn; every provider's list is newest first already. Modes ("Default") and editions (`-fast`)
 * are left to "More models". `recent`: the one in use and the ones
 * picked lately, where they are not among those.
 */
export function shortList<T extends Pick<ModelInfo, 'providerId' | 'modelId' | 'resolvedId' | 'name' | 'releasedAt' | 'firstSeenAt'>>(providers: readonly { models: readonly T[] }[], current: Ref | undefined, recent: readonly Ref[] = [], max = { newest: 4, recent: 2 }): { newest: T[]; recent: T[] } {
  const lists = providers.filter((p) => p.models.length > 0);
  const all = lists.flatMap((p) => p.models);
  const newest: T[] = [];
  const seen = new Set<string>();
  const families = new Set<string>();
  // Each provider's next model of a family that is not shown yet.
  const queues = lists.map((p) => {
    const mine = new Set<string>();
    return p.models.filter((m) => {
      if (isMode(m) || isEdition(m, p.models)) return false;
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

/** The model that came out last, for when nothing says which one to use: no mode and no edition of another model, where there is anything else. */
export function newestModel<T extends Named>(models: readonly T[]): T | undefined {
  const sorted = newestFirst(models);
  return sorted.find((m) => !isMode(m) && !isEdition(m, sorted)) ?? sorted[0];
}

/**
 * A newer version of the same model from the same provider (Opus 5.6 for Opus 5.5), the newest there is.
 * Same family, size and edition; a higher version that did not come out earlier. Nothing for a mode
 * ("Default" follows the newest by itself) or for a model whose name has no version.
 */
export function newerModel<T extends Pick<ModelInfo, 'providerId'> & Named>(current: T, models: readonly T[]): T | undefined {
  const mine = modelVersion(current);
  if (isMode(current) || !mine.version.length) return undefined;
  return newestFirst(
    models.filter((m) => {
      if (m.providerId !== current.providerId || isMode(m) || family(m) !== family(current) || tag(m) !== tag(current)) return false;
      const v = modelVersion(m);
      return v.line === mine.line && compareVersions(v.version, mine.version) > 0 && !(m.releasedAt && current.releasedAt && m.releasedAt < current.releasedAt);
    }),
  )[0];
}

/** Ollama's tag, which is mostly the size (`:70b`). */
const tag = (m: Named): string => /:.*$/.exec(m.modelId)?.[0] ?? '';

/** A model whoever serves it: what was said about it counts for every provider. */
export const modelName = (m: Named): string => plain(m);

const NEW_DAYS = 30;

/**
 * Whether a model gets a NEW tag: it came out in the last 30 days and was not picked yet. One
 * whose day is not known gets it when it is newer than every model of its line the user has used.
 */
export function isNew<T extends Pick<ModelInfo, 'providerId'> & Named>(model: T, used: readonly T[], now = Date.now()): boolean {
  if (isMode(model) || used.some((u) => refKey(u) === refKey(model))) return false;
  const day = model.releasedAt ?? model.firstSeenAt;
  if (day) {
    const age = now - Date.parse(`${day}T00:00:00Z`);
    return age < NEW_DAYS * 86_400_000;
  }
  const v = modelVersion(model);
  const mine = used.map((u) => modelVersion(u)).filter((u) => u.line === v.line && u.version.length > 0);
  return v.version.length > 0 && mine.length > 0 && mine.every((u) => compareVersions(v.version, u.version) > 0);
}
