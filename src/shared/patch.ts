import type { ViewState } from './protocol';
import type { Attachment } from './types';

/** An attachment the other side has already: only its id is sent. */
interface Kept {
  id: string;
  kept: true;
}
const isKept = (a: Attachment | Kept): a is Kept => (a as Kept).kept === true;

/** Lists that are read again often and seldom change. */
const LISTS = ['providers', 'agents', 'commands', 'mcp', 'recentModels'] as const;

/** A patch without the lists that say the same as before. */
export function onlyChanged(state: ViewState, patch: Partial<ViewState>): Partial<ViewState> {
  let out = patch;
  for (const key of LISTS) {
    const next = patch[key];
    if (next === undefined) continue;
    const before = state[key];
    // Long lists are only compared as text when they have the same length: most changes show there.
    if (next !== before && (next.length !== before?.length || JSON.stringify(next) !== JSON.stringify(before))) continue;
    if (out === patch) out = { ...patch };
    delete out[key];
  }
  return out;
}

/**
 * The patch as it goes to the chat view, without the large things the view has already: the setup
 * catalog, and the content of attachments that were there before. `applyPatch` puts them back.
 */
export function slimPatch(before: ViewState, patch: Partial<ViewState>): Partial<ViewState> {
  let out = patch;
  const setup = patch.agentSetup;
  if (setup?.catalog && setup.catalog === before.agentSetup.catalog) {
    const { catalog: _same, ...rest } = setup;
    out = { ...out, agentSetup: rest };
  }
  if (patch.attachments?.some((a) => before.attachments.includes(a))) {
    out = { ...out, attachments: patch.attachments.map((a): Attachment | Kept => (before.attachments.includes(a) ? { id: a.id, kept: true } : a)) as Attachment[] };
  }
  return out;
}

/** The view's state with a patch from the host applied (`slimPatch`). */
export function applyPatch(state: ViewState, patch: Partial<ViewState>): ViewState {
  const next = { ...state, ...patch };
  if (patch.agentSetup && !patch.agentSetup.catalog && state.agentSetup?.catalog) next.agentSetup = { ...patch.agentSetup, catalog: state.agentSetup.catalog };
  if (patch.attachments?.some(isKept)) next.attachments = patch.attachments.flatMap((a) => (isKept(a) ? state.attachments.filter((x) => x.id === a.id) : [a]));
  return next;
}
