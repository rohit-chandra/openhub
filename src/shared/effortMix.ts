import type { ModelInfo } from './types';

/**
 * "Think hard, then work fast": a high effort level for the plan and the final check, a lower one
 * for the work in between. Three turns of the same chat, so it works with every engine whose model
 * has effort levels. Pure; no `vscode`, no Node.
 */
export interface MixLevels {
  plan: string;
  build: string;
  check: string;
}
export type MixPhase = 'plan' | 'build' | 'check';

/** The levels for a model, or undefined when it has no high and lower level to switch between. */
export function mixLevels(model: Pick<ModelInfo, 'efforts'> | undefined): MixLevels | undefined {
  const ids = model?.efforts?.map((e) => e.id) ?? [];
  const high = ['xhigh', 'high'].find((x) => ids.includes(x));
  const low = ['medium', 'low'].find((x) => ids.includes(x));
  return high && low ? { plan: high, build: low, check: high } : undefined;
}

export const PLAN_READY = 'Plan ready.';
export const MIX_PLAN_LINE = `First think it through and write a short plan, without changing any files. End with the line "${PLAN_READY}" when it is ready to carry out. If nothing has to be changed, just answer.`;

/** The message as the user wrote it. */
export const withoutMixLine = (text: string): string => text.replace(MIX_PLAN_LINE, '').trimEnd();

/** Whether the reply is a plan to carry out (rather than an answer, or a question to the user). */
export function planIsReady(answer: string): boolean {
  return /(^|\n)[*_`"\s]*plan ready\.?[*_`"\s]*$/i.test(answer.trimEnd());
}

export const MIX_BUILD = { title: 'Plan ready, doing the work', body: 'Carry out the plan now. Follow it; where it turns out to be wrong, adjust it and say so.' };
export const MIX_CHECK = { title: 'Checking the result', body: 'Now check the work against my request and the plan: read what you changed, and run the tests that cover it if there are any. Fix what is wrong or missing. Then sum up in a few sentences what was done.' };
