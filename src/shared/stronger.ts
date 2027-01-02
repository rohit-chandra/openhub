/**
 * "A stronger model when the agent is stuck": which model of the same provider is certainly stronger
 * than the one in use, how trying it is paid for, and what it is told. Only what a maker's own family
 * order says counts; where that leaves a doubt there is no answer. Pure; no `vscode`, no Node.
 */
import { noteText } from './agentNote';
import { effortLabel, isCostlyEffort } from './effort';
import { compareVersions, isMode, modelVersion, newestFirst } from './modelOrder';
import { shortModelName } from './modelSource';
import type { BillingKind } from './spend';
import type { EngineId, ModelInfo, ModelRef } from './types';

/** On the card of the trouble: what its main button does, and how that is paid for. */
export interface StrongerOffer {
  /** The model it is for: with another one chosen meanwhile the card is as it always was. */
  from: ModelRef;
  /** "Let Opus 5.6 try" */
  label: string;
  note: string;
}

/** Under a reply of the stronger model: whether it solved the trouble, and the way back. */
export interface StrongerView {
  engine: EngineId;
  sessionId: string;
  /** What was switched to: gone when the user chose something else themselves. */
  on: ModelRef & { effort?: string };
  /** "Opus 5.6 solved it", only when what failed passes now. */
  solved?: string;
  /** "Back to Sonnet 5.5" */
  back: string;
}

export type StrongerAction = { kind: 'strongerTry' } | { kind: 'strongerBack' } | { kind: 'strongerNo' };

/* ---------------------------------------------------------------- order */

/**
 * Each maker's order, the larger number the stronger model. Two names of one number are not compared.
 * `''` is a model without a family name. A maker that is not here goes by the size words alone.
 */
const FAMILIES: Record<string, Record<string, number>> = {
  claude: { haiku: 1, sonnet: 2, opus: 3, fable: 4, mythos: 4 },
  gpt: { nano: 0, mini: 1, luna: 1, '': 2, terra: 2, sol: 2, astra: 3 },
};
const SIZES: Record<string, number> = { nano: 0, lite: 0, 'flash-lite': 0, mini: 1, flash: 1, '': 2, pro: 2 };
/** They cost several times as much as the family below: only for somebody who has used one in this project. */
const COSTLY = /(?:^|-)(?:fable|mythos|astra)(?:-|$)/;
/** Said about a model's state, not about what it can do. */
const ASIDE = /^(?:preview|latest)$/;

interface Place {
  /** Who serves it under which name (`anthropic/`), and who made it. */
  maker: string;
  family: string;
  rank: number | undefined;
  version: number[];
}

function place(m: Pick<ModelInfo, 'modelId' | 'resolvedId' | 'name'>): Place {
  const id = (m.resolvedId ?? m.modelId).toLowerCase();
  const tag = /:.*$/.exec(id)?.[0] ?? '';
  const bare = id.replace(/:.*$/, '').replace(/\[[^\]]*\]$/, '');
  const at = bare.lastIndexOf('/') + 1;
  const cloud = /^(?:[a-z]{2}\.)?[a-z]+\.(?=[a-z])/.exec(bare.slice(at))?.[0] ?? '';
  const { line, version } = modelVersion({ modelId: bare, name: m.name });
  const family = bare
    .slice(at + cloud.length)
    .split(/[-_.\s]+/)
    // The version, alone or with a letter (`v4`, `k3`), a date, and the maker's word with or without it (`qwen3`).
    .filter((w, i) => !/^[a-z]?\d+$/.test(w) && !ASIDE.test(w) && !(i === 0 && w.replace(/\d+$/, '') === line))
    .join('-');
  return { maker: `${bare.slice(0, at)}${cloud}${line}${tag}`, family, rank: (FAMILIES[line] ?? SIZES)[family], version };
}

const costly = (m: Pick<ModelInfo, 'modelId' | 'resolvedId'>): boolean => COSTLY.test((m.resolvedId ?? m.modelId).toLowerCase().replace(/[^a-z0-9]+/g, '-'));
export const isCostlyModel = costly;

/** The model that runs: Codex's "Default (GPT-6.2 Sol)" names it, and the list has it by that name. */
function behindMode(m: ModelInfo, models: readonly ModelInfo[]): ModelInfo | undefined {
  if (!isMode(m) || m.resolvedId) return m;
  return models.find((x) => x.providerId === m.providerId && !isMode(x) && m.name === `Default (${x.name})`);
}

/**
 * The strongest model of the user's own list that is certainly stronger than `current`, from the
 * same provider and maker: a higher family that is not an older version, or a newer version of the
 * same family. `used`: whether the user has worked with a model of the costly class in this project.
 */
export function strongerModel(current: ModelInfo, models: readonly ModelInfo[], used: (m: ModelInfo) => boolean = () => false): ModelInfo | undefined {
  const real = behindMode(current, models);
  if (!real) return undefined;
  const mine = place(real);
  if (!mine.version.length) return undefined;
  const found = models.flatMap((m) => {
    if (m.providerId !== current.providerId || isMode(m) || m.unlisted || m.supportsTools === false) return [];
    // What was said so far may not fit into it.
    if (m.contextWindow && current.contextWindow && m.contextWindow < current.contextWindow) return [];
    const p = place(m);
    if (p.maker !== mine.maker || !p.version.length) return [];
    const newer = compareVersions(p.version, mine.version);
    if (p.family === mine.family) return newer > 0 && !(m.releasedAt && current.releasedAt && m.releasedAt < current.releasedAt) && (!costly(m) || costly(current) || used(m)) ? [{ m, p }] : [];
    if (p.rank === undefined || mine.rank === undefined || p.rank <= mine.rank) return [];
    // The costly class counts its versions by itself: there the same generation is enough.
    if (costly(m) ? !used(m) || p.version[0] < mine.version[0] : newer < 0) return [];
    // A list price below the smaller model's contradicts the names.
    if (m.pricing && current.pricing && m.pricing.output < current.pricing.output) return [];
    return [{ m, p }];
  });
  // The costly class only where nothing else is stronger.
  const plain = found.filter((f) => !costly(f.m));
  const among = plain.length ? plain : found;
  const top = Math.max(...among.map((f) => f.p.rank ?? 0));
  const best = among.filter((f) => (f.p.rank ?? 0) === top).sort((a, b) => compareVersions(b.p.version, a.p.version));
  return newestFirst(best.filter((f) => compareVersions(f.p.version, best[0].p.version) === 0).map((f) => f.m))[0];
}

/** The highest level that is not one of the costly ones, when the one in use is certainly below it. `now`: the chosen level, or the model's own. */
export function higherEffort(model: Pick<ModelInfo, 'efforts'>, now: string | undefined): string | undefined {
  const levels = (model.efforts ?? []).map((e) => e.id).filter((e) => !isCostlyEffort(e));
  const top = levels.at(-1);
  const at = now === undefined ? -1 : levels.indexOf(now);
  return at >= 0 && at < levels.length - 1 ? top : undefined;
}

/* ---------------------------------------------------------------- words */

/** "Opus 5.6"; "Default (Sonnet 5.5)" is Sonnet 5.5. */
export const modelLabel = (m: Pick<ModelInfo, 'name'>): string => shortModelName(/^Default \(([^)]*\d)\)$/.exec(m.name)?.[1] ?? m.name);
const effortName = (e: string): string => `${effortLabel(e).toLowerCase()} effort`;
const sentence = (t: string): string => t[0].toUpperCase() + t.slice(1);

export interface Paid {
  kind: BillingKind;
  /** "Claude plan" */
  plan?: string;
  /** The provider runs on this computer. */
  local?: boolean;
}

const times = (n: number): string => String(Number(n.toFixed(n < 10 ? 1 : 0)));

/** How the stronger model's price compares: "about 2 times the list price of Sonnet 5.5". */
function factor(from: ModelInfo, to: ModelInfo): { text: string; n: number } | undefined {
  const [a, b] = [from.pricing, to.pricing];
  if (!a || !b || !(a.input > 0) || !(a.output > 0)) return undefined;
  const [lo, hi] = [b.input / a.input, b.output / a.output].sort((x, y) => x - y);
  const name = modelLabel(from);
  if (times(lo) === '1' && times(hi) === '1') return { n: 1, text: `the same list price as ${name}` };
  return { n: hi, text: `about ${times(lo) === times(hi) ? times(hi) : `${times(lo)} to ${times(hi)}`} times the list price of ${name}` };
}

/** How trying it is paid for, in true words. */
export function paidNote(from: ModelInfo, to: ModelInfo, paid: Paid): string {
  if (paid.local) return 'Served from this computer.';
  const f = factor(from, to);
  if (paid.kind === 'requests') return f ? `Uses Copilot credits: ${f.text}.` : 'Uses Copilot credits.';
  if (paid.kind === 'billed') return f ? `Billed per token: ${f.text}.` : 'Billed per token. Its price is not known here.';
  const plan = paid.plan ?? 'plan';
  // "than Sonnet", but "than Opus 5.5" for Opus 5.6.
  const short = (m: ModelInfo) => modelLabel(m).replace(/\s+[\d.]+$/, '');
  const than = short(from) === short(to) ? modelLabel(from) : short(from);
  // Whether a plan includes the costly class is not for OpenHub to say.
  if (isCostlyModel(to)) return `Goes through your ${plan} and uses much more of it than ${than}.`;
  const more = !f ? ` May use more of it than ${than}.` : f.n > 1 ? ` Uses more of it than ${than}.` : '';
  return `Included in your ${plan}.${more}`;
}

export function effortNote(paid: Paid): string {
  if (paid.local) return 'Served from this computer. It thinks longer.';
  if (paid.kind === 'requests') return 'Uses more Copilot credits: it thinks longer.';
  return paid.kind === 'billed' ? 'Billed per token. It thinks longer, so it uses more.' : `Included in your ${paid.plan ?? 'plan'}. Uses more of it, because it thinks longer.`;
}

/** What is tried: another model, or the same one with more effort. */
export interface Try {
  from: ModelInfo;
  /** The chosen level before; undefined: the model's own. */
  effort: string | undefined;
  to?: ModelInfo;
  toEffort?: string;
}

export const tryLabel = (t: Try): string => (t.to ? `Let ${modelLabel(t.to)} try` : `Try with ${effortName(t.toEffort!)}`);
export const backLabel = (t: Try): string => `Back to ${t.to ? modelLabel(t.from) : t.effort ? effortName(t.effort) : 'the default effort'}`;
export const solvedText = (t: Try): string => `${t.to ? modelLabel(t.to) : sentence(effortName(t.toEffort!))} solved it`;

/* --------------------------------------------------------------- the note */

const QUESTION_IT =
  'Before another fix, question the first idea: say in two or three sentences what was assumed, what the results show, and which other causes are possible. Check the most likely one by reading or measuring, then fix the cause. Do not switch off, delete or loosen a test or a rule to make it pass.';

/** `what`: what failed and how often, with the end of its output. */
export function tryNote(t: Try, title: string, what: string): string {
  const who = t.to ? `You are ${modelLabel(t.to)} and take over in this chat from ${modelLabel(t.from)}, which did not get further.` : 'You did not get further with this, so you now have more effort to think.';
  return noteText(`${t.to ? `Switched to ${modelLabel(t.to)}` : sentence(effortName(t.toEffort!))}: ${title[0].toLowerCase()}${title.slice(1)}`, [who, what, QUESTION_IT].join('\n\n'));
}
