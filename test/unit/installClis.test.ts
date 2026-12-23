import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
// @ts-expect-error plain ESM script without types
import { candidates } from '../../scripts/install-clis.mjs';

const SCRIPT = path.resolve('scripts/install-clis.mjs');

describe('the versions CI tries', () => {
  it('starts with the newest release and goes back through full releases only', () => {
    expect(candidates(['0.9.0', '0.179.0', '0.180.0', '0.180.0-win32-x64', '0.181.0-alpha.1', '0.10.0', '0.178.1'], '0.180.0')).toEqual(['0.180.0', '0.179.0', '0.178.1']);
    expect(candidates(['1.0.0', '2.0.0'], '1.0.0'), 'nothing newer than what `latest` names').toEqual(['1.0.0']);
  });
});

/** The real npm against a registry on this computer, in the states a release goes through while it is being published. */
describe('installing the CLIs under test', () => {
  let root: string;
  let server: http.Server;
  let registry: string;
  /** Per package: its versions, and those whose file is not there yet. */
  const packages: Record<string, { files: Record<string, Buffer>; manifests: Record<string, object>; missing: string[] }> = {};

  const publish = (name: string, version: string, program: string, missing = false) => {
    const dir = path.join(root, `${name}-${version}`, 'package');
    mkdirSync(dir, { recursive: true });
    const manifest = { name, version, bin: { [name]: 'cli.js' } };
    writeFileSync(path.join(dir, 'package.json'), JSON.stringify(manifest));
    writeFileSync(path.join(dir, 'cli.js'), `#!/usr/bin/env node\n${program}\n`);
    // `tar` comes with Windows too. A relative name: GNU tar takes "C:" for another computer.
    execFileSync('tar', ['-czf', 'package.tgz', 'package'], { cwd: path.dirname(dir) });
    const p = (packages[name] ??= { files: {}, manifests: {}, missing: [] });
    p.files[version] = readFileSync(path.join(path.dirname(dir), 'package.tgz'));
    p.manifests[version] = manifest;
    if (missing) p.missing.push(version);
  };

  beforeAll(async () => {
    root = mkdtempSync(path.join(os.tmpdir(), 'openhub-registry-'));
    server = http.createServer((req, res) => {
      const [, name, version] = /^\/([\w-]+)(?:\/([\d.]+)\.tgz)?$/.exec(req.url ?? '') ?? [];
      const p = packages[name];
      if (!p || (version && p.missing.includes(version))) return void res.writeHead(404).end('{}');
      if (version) return void res.end(p.files[version]);
      const versions = Object.fromEntries(Object.entries(p.manifests).map(([v, m]) => [v, { ...m, dist: { tarball: `${registry}/${name}/${v}.tgz`, shasum: createHash('sha1').update(p.files[v]).digest('hex') } }]));
      res.setHeader('content-type', 'application/json').end(JSON.stringify({ name, 'dist-tags': { latest: Object.keys(p.files).at(-1) }, versions }));
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    registry = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const works = (v: string) => `console.log('${v}')`;
    publish('fine-cli', '1.0.0', works('1.0.0'));
    publish('fine-cli', '1.1.0', works('1.1.0'));
    publish('half-cli', '1.0.0', works('1.0.0'));
    publish('half-cli', '1.1.0', works('1.1.0'), true);
    publish('hollow-cli', '1.0.0', works('1.0.0'));
    publish('hollow-cli', '1.1.0', `console.error('Missing optional dependency for this platform'); process.exit(1)`);
    publish('broken-cli', '1.0.0', 'process.exit(1)');
  });
  afterAll(async () => {
    await new Promise((r) => server.close(r));
    rmSync(root, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 });
  });

  const install = (name: string) =>
    new Promise<{ code: number | null; out: string }>((done) => {
      const env = { ...process.env, npm_config_registry: registry, npm_config_cache: path.join(root, 'cache'), npm_config_update_notifier: 'false', NO_PROXY: '127.0.0.1', no_proxy: '127.0.0.1' };
      const child = spawn(process.execPath, [SCRIPT, '--prefix', path.join(root, 'in stalled', name), `${name}=${name}`], { env });
      let out = '';
      child.stdout.on('data', (d) => (out += d));
      child.stderr.on('data', (d) => (out += d));
      child.on('close', (code) => done({ code, out }));
    });

  it('takes the newest release, without a warning', async () => {
    const r = await install('fine-cli');
    expect(r, r.out).toMatchObject({ code: 0 });
    expect(r.out).toContain('fine-cli 1.1.0: 1.1.0');
    expect(r.out).not.toContain('::warning::');
  }, 120_000);

  it.each([['half-cli', 'its file cannot be downloaded yet'], ['hollow-cli', 'the program for this platform is missing']])('%s: goes back one release when %s, and says so', async (name) => {
    const r = await install(name);
    expect(r, r.out).toMatchObject({ code: 0 });
    expect(r.out).toContain(`${name} 1.0.0: 1.0.0`);
    expect(r.out).toContain(`::warning::${name} 1.1.0 cannot be installed yet. The tests run with 1.0.0.`);
  }, 120_000);

  it('fails when no release works', async () => {
    const r = await install('broken-cli');
    expect(r.code, r.out).toBe(1);
    expect(r.out).toContain('::error::None of these versions of broken-cli works here: 1.0.0.');
  }, 120_000);
});
