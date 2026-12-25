import * as fs from 'node:fs';
import type { HashedValues } from '../shared/secretCheck';

/** What the output filter reads when a command starts: written by OpenHub (`OutputCheck.syncState`), one file per window. */
export interface FilterState {
  /** Off: the command runs as if the filter were not there. */
  check: boolean;
  /** The key placeholders are made with. */
  key: string;
  extraPatterns: string[];
  ignore: string[];
  allowed?: HashedValues;
}

/** The variable that names the state file. */
export const FILTER_ENV = 'OPENHUB_OUTPUT_FILTER';

export function readFilterState(file: string | undefined): FilterState | undefined {
  if (!file) return undefined;
  try {
    const s = JSON.parse(fs.readFileSync(file, 'utf8')) as Partial<FilterState>;
    const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
    if (typeof s.key !== 'string') return undefined;
    return { check: s.check !== false, key: s.key, extraPatterns: list(s.extraPatterns), ignore: list(s.ignore), ...(s.allowed ? { allowed: s.allowed } : {}) };
  } catch {
    return undefined;
  }
}
