import { mkdtempSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { buildSync } from 'esbuild';
import type { PushCheckProgram } from '../../src/core/gitHooks';

let built: PushCheckProgram | undefined;

/**
 * `dist/prePush.js` as `scripts/build.mjs` bundles it, built into a temporary folder so the tests
 * need no `npm run build`. Run by the Node that runs the tests.
 */
export function prePushProgram(): PushCheckProgram {
  if (built) return built;
  const dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-prepush-'));
  const script = path.join(dir, 'prePush.js');
  buildSync({ entryPoints: [path.resolve(__dirname, '../../src/core/prePush.ts')], outfile: script, bundle: true, platform: 'node', format: 'cjs', target: 'node18', logLevel: 'silent' });
  built = { script, node: process.execPath };
  return built;
}
