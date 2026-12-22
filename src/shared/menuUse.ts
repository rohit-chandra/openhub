/**
 * "You use these most", the first section of the "/" menu: how often each row was used, kept by
 * the host for all windows. Only the rows' ids and a number each; nothing about what was written.
 * Pure; no `vscode`, no Node.
 */

export type MenuUse = Record<string, number>;

/** Where the host keeps the counts (global state). */
export const MENU_USE_KEY = 'menu.use';
/** How many rows the section holds. */
export const MOST_USED = 3;
/** Rows shown before there are counts, and first among rows used equally often. */
const USUAL = ['history', 'changes', 'prompt-size'];
/** The rows that count. Switches that are clicked through (Agent Smith's) and warnings do not. */
export const COUNTED = [...USUAL, 'attach', 'mention', 'bookmarks', 'export', 'new', 'engine', 'model', 'backup', 'agent', 'agentSetup', 'mcp', 'providers', 'notifications', 'dictation', 'secrets', 'commands', 'goal', 'awake', 'git-attribution', 'protected', 'environment', 'usage', 'doctor', 'feedback'];
/** Past this all counts are halved, so new habits show and the numbers stay small. */
const MOST = 100;

/** Counts from storage, checked: known rows with a sensible number. */
export function menuUse(raw: unknown): MenuUse {
  const out: MenuUse = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const id of COUNTED) {
    const n = (raw as Record<string, unknown>)[id];
    if (typeof n === 'number' && Number.isFinite(n) && n >= 1) out[id] = Math.min(MOST, Math.floor(n));
  }
  return out;
}

/** The counts with one more use of `id`; the same object when that row is not counted. */
export function countUse(use: MenuUse, id: string): MenuUse {
  if (!COUNTED.includes(id)) return use;
  const next = { ...use, [id]: (use[id] ?? 0) + 1 };
  if (next[id] <= MOST) return next;
  return Object.fromEntries(Object.entries(next).flatMap(([k, n]) => (n >= 2 ? [[k, Math.floor(n / 2)]] : [])));
}

/** The rows used most among those the menu has now, most used first. */
export function mostUsed(use: MenuUse, available: readonly string[]): string[] {
  return COUNTED.filter((id) => available.includes(id))
    .map((id, at) => ({ id, at, n: use[id] ?? 0 }))
    .sort((a, b) => b.n - a.n || a.at - b.at)
    .slice(0, MOST_USED)
    .map((x) => x.id);
}
