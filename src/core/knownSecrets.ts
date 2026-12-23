import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { isPlaceholder } from '../shared/secretScan';
import { hashValues, surprise } from '../shared/secretCheck';
import type { HashedValues } from '../shared/secretCheck';
import { secretKind } from './cleanEnv';

const SKIP = /^(?:node_modules|dist|build|out|target|vendor|coverage|\..+)$/;
const EXAMPLE = /\.(?:example|sample|template|dist|defaults?|schema)$/i;
const MAX_FILES = 40;
const MAX_FOLDERS = 400;
const MAX_VALUES = 500;

/** Whether a variable's value is worth looking for in a message: long enough, and not a word that messages have anyway. */
function counts(name: string, value: string): boolean {
  if (value.length < 6 || value.length > 1000 || value.includes('\n') || isPlaceholder(value)) return false;
  if (/^(?:https?:\/\/[^@]*|\/.*|\.{1,2}\/.*|[A-Za-z]:\\.*|[\d.:]+|localhost.*)$/.test(value) && !(secretKind(name) && /^\d{6,}$/.test(value))) return false;
  if (secretKind(name)) return !(/^[a-z]+$/i.test(value) && value.length < 12);
  // Another name (`STRIPE`, `DSN`): only a value that looks made by a computer.
  return value.length >= 16 && /\d/.test(value) && !/\s/.test(value) && surprise(value) >= 4.4;
}

/** The values of a `.env` file, without their quotes and comments. */
export function envFileValues(text: string): [string, string][] {
  const out: [string, string][] = [];
  for (const line of text.split(/\r?\n/)) {
    const m = /^\s*(?:export\s+)?([A-Za-z_][\w.-]*)\s*=\s*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([^"'\s#][^#]*?)?)(?:\s+#.*)?\s*$/.exec(line);
    if (m) out.push([m[1], (m[2] ?? m[3] ?? m[4] ?? '').trim()]);
  }
  return out;
}

/**
 * The secrets this computer holds in the project's `.env*` files and in the environment, for the
 * check of a message ("exactly this value"). The values are read, hashed with a salt made for this
 * window, and dropped: nothing keeps them, and nothing here is written or logged.
 */
export class KnownSecrets {
  private readonly salt = randomBytes(16).toString('hex');
  private stamp = '';
  private last: HashedValues = { salt: this.salt, hashes: [], len: [], tags: [] };

  constructor(private readonly env: NodeJS.ProcessEnv = process.env) {}

  /** Read again what changed. The same object as before when nothing did. */
  read(folders: readonly string[]): HashedValues {
    const files = folders.flatMap((f) => this.envFiles(f)).slice(0, MAX_FILES);
    const stamp = files.map(([f, s]) => `${f}:${s}`).join('|');
    if (stamp === this.stamp && this.last.hashes.length + files.length > 0) return this.last;
    const values = new Set<string>();
    for (const [name, value] of Object.entries(this.env)) if (value && secretKind(name) && counts(name, value)) values.add(value);
    for (const [file] of files) {
      try {
        for (const [name, value] of envFileValues(readFileSync(file, 'utf8'))) if (counts(name, value)) values.add(value);
      } catch {
        /* gone or not readable: nothing to look for */
      }
    }
    this.stamp = stamp;
    this.last = hashValues(this.salt, [...values].slice(0, MAX_VALUES));
    return this.last;
  }

  /** `.env*` in the folder and three levels below it, with what changes when they do. */
  private envFiles(root: string): [string, string][] {
    const out: [string, string][] = [];
    let folders = 0;
    let level = existsSync(root) ? [root] : [];
    for (let depth = 0; depth < 4 && level.length; depth++) {
      const next: string[] = [];
      for (const dir of level) {
        if (++folders > MAX_FOLDERS) return out;
        try {
          for (const e of readdirSync(dir, { withFileTypes: true })) {
            if (e.isDirectory()) {
              if (!SKIP.test(e.name)) next.push(path.join(dir, e.name));
            } else if (/^\.env(?:\..+)?$|^.+\.env$/.test(e.name) && !EXAMPLE.test(e.name)) {
              const file = path.join(dir, e.name);
              const s = statSync(file);
              if (s.isFile() && s.size < 200_000) out.push([file, `${s.mtimeMs}/${s.size}`]);
            }
          }
        } catch {
          /* no right to read this folder */
        }
      }
      level = next;
    }
    return out;
  }
}
