import { X509Certificate } from 'node:crypto';
import https from 'node:https';
import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { testCertificate } from '../helpers/testCertificate';

const { ca, cert, key } = testCertificate();
let server: https.Server | undefined;
afterEach(() => void server?.close());

const get = (options: https.RequestOptions) =>
  new Promise<string>((resolve, reject) => {
    https.get({ ...options, agent: false }, (res) => res.setEncoding('utf8').on('data', resolve)).on('error', (e: NodeJS.ErrnoException) => reject(new Error(e.code)));
  });

it('a real connection takes it with its authority, and refuses it without', async () => {
  server = https.createServer({ key, cert }, (_req, res) => res.end('hello'));
  await new Promise<void>((r) => server!.listen(0, '127.0.0.1', r));
  const { port } = server.address() as AddressInfo;
  await expect(get({ host: '127.0.0.1', port, ca })).resolves.toBe('hello');
  // What a company proxy does to a computer that was not told about it.
  await expect(get({ host: '127.0.0.1', port })).rejects.toThrow('UNABLE_TO_VERIFY_LEAF_SIGNATURE');
  // Signed by an authority of the same name with another key.
  await expect(get({ host: '127.0.0.1', port, ca: testCertificate().ca })).rejects.toThrow(/SIGNATURE|CERT/);
});

it('is valid now, for this computer only', () => {
  const c = new X509Certificate(cert);
  expect(c.checkIP('127.0.0.1')).toBe('127.0.0.1');
  expect(c.checkIP('127.0.0.2')).toBeUndefined();
  expect(Date.parse(c.validFrom)).toBeLessThan(Date.now());
  expect(Date.parse(c.validTo)).toBeGreaterThan(Date.now());
  expect(new X509Certificate(ca).ca).toBe(true);
  expect(c.ca).toBe(false);
});
