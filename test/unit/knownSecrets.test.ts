import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { KnownSecrets, envFileValues } from '../../src/core/knownSecrets';
import { checkText } from '../../src/shared/secretCheck';

const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
const project = (files: Record<string, string>) => {
  const dir = mkdtempSync(path.join(os.tmpdir(), 'oh-env-'));
  dirs.push(dir);
  for (const [f, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(dir, f)), { recursive: true });
    writeFileSync(path.join(dir, f), text);
  }
  return dir;
};
const finds = (dir: string, text: string, env: NodeJS.ProcessEnv = {}) => checkText(text, { known: new KnownSecrets(env).read([dir]) }).map((m) => m.value);

describe('secrets this computer holds', () => {
  it('reads .env files as they are written', () => {
    expect(envFileValues('# note\nA=one\nexport B="two words" # why\r\nC=\'th#ree\'\nD=four # why\nE=\n not a line\nF=a=b')).toEqual([['A', 'one'], ['B', 'two words'], ['C', 'th#ree'], ['D', 'four'], ['E', ''], ['F', 'a=b']]);
  });
  it('finds a value of any .env file in the project, also in a folder below', () => {
    const dir = project({ '.env': 'DB_PASSWORD=blue-kitchen-door\nPORT=3000\n', 'apps/web/.env.local': 'WEB_SECRET="old oak 77"\n', 'node_modules/x/.env': 'X_TOKEN=never-look-here\n' });
    expect(finds(dir, 'try blue-kitchen-door and old oak 77 and never-look-here on port 3000')).toEqual(['blue-kitchen-door', 'old oak 77']);
  });
  it('leaves settings, words, addresses and examples alone', () => {
    const dir = project({ '.env': 'NODE_ENV=development\nAPI_URL=https://api.example.org/v1\nLOG_DIR=/var/log/app\nAUTH=enabled\nTOKEN=changeme\nSECRET_KEY=your-secret-key\nHOST=localhost:3000\nREGION=us-east-1a\n', '.env.example': 'APP_KEY=blue-kitchen-door\n' });
    expect(finds(dir, 'development on https://api.example.org/v1 with /var/log/app is enabled, changeme and your-secret-key at localhost:3000 in us-east-1a, blue-kitchen-door')).toEqual([]);
  });
  it('the environment: only what its name says is a secret; read again when a file changes; no value kept', () => {
    const dir = project({ '.env': 'A_TOKEN=blue-kitchen-door\n' });
    const known = new KnownSecrets({ MY_API_TOKEN: 'red-garden-gate', EDITOR: 'some-long-editor-name', HOME: '/home/me' });
    const first = known.read([dir]);
    expect(checkText('red-garden-gate, some-long-editor-name', { known: first }).map((m) => m.value)).toEqual(['red-garden-gate']);
    expect(known.read([dir])).toBe(first);
    writeFileSync(path.join(dir, '.env'), 'A_TOKEN=green-attic-stairs\n');
    const next = known.read([dir]);
    expect(checkText('green-attic-stairs or blue-kitchen-door', { known: next }).map((m) => m.value)).toEqual(['green-attic-stairs']);
    expect(JSON.stringify({ ...known, env: undefined })).not.toMatch(/attic|garden|kitchen/);
  });
});
