import { generateKeyPairSync, randomBytes, sign, type KeyObject } from 'node:crypto';

/**
 * A certificate for 127.0.0.1 and the authority that signed it, made when a test asks for them: a
 * key in the repository, however useless, is what secret scanners stop pull requests for. Node can
 * make keys and sign but not write certificates, so this writes the few fields TLS needs (RFC 5280).
 */
export interface TestCertificate {
  /** The authority's certificate, which nobody trusts until a test says so. */
  ca: string;
  cert: string;
  key: string;
}

const der = (tag: number, ...parts: Buffer[]): Buffer => {
  const body = Buffer.concat(parts);
  const n = body.length;
  const size = n < 0x80 ? [n] : n < 0x100 ? [0x81, n] : [0x82, n >> 8, n & 0xff];
  return Buffer.concat([Buffer.from([tag, ...size]), body]);
};
const seq = (...parts: Buffer[]) => der(0x30, ...parts);
const oid = (hex: string) => der(0x06, Buffer.from(hex, 'hex'));
const bits = (b: Buffer, unused = 0) => der(0x03, Buffer.from([unused]), b);
const yes = der(0x01, Buffer.from([0xff]));

const ECDSA_SHA256 = seq(oid('2a8648ce3d040302'));
const name = (cn: string) => seq(der(0x31, seq(oid('550403'), der(0x0c, Buffer.from(cn)))));
const time = (d: Date) => der(0x17, Buffer.from(d.toISOString().replace(/^\d\d|[-:T]|\.\d+/g, '')));
const extension = (id: string, value: Buffer, critical = false) => seq(oid(id), ...(critical ? [yes] : []), der(0x04, value));
const pem = (label: string, b: Buffer) => `-----BEGIN ${label}-----\n${b.toString('base64').replace(/.{64}(?=.)/g, '$&\n')}\n-----END ${label}-----\n`;

const DAY = 86_400_000;

function certificate(subject: string, publicKey: KeyObject, issuer: string, issuerKey: KeyObject, extensions: Buffer[]): string {
  // Positive and without a leading zero byte, as the format wants it.
  const serial = randomBytes(16);
  serial[0] = (serial[0] & 0x7f) | 0x40;
  const body = seq(
    der(0xa0, der(0x02, Buffer.from([2]))), // version 3
    der(0x02, serial),
    ECDSA_SHA256,
    name(issuer),
    // From yesterday, for a computer whose clock is a little behind.
    seq(time(new Date(Date.now() - DAY)), time(new Date(Date.now() + 30 * DAY))),
    name(subject),
    publicKey.export({ type: 'spki', format: 'der' }),
    der(0xa3, seq(...extensions)),
  );
  return pem('CERTIFICATE', seq(body, ECDSA_SHA256, bits(sign('sha256', body, issuerKey))));
}

export function testCertificate(): TestCertificate {
  const authority = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const server = generateKeyPairSync('ec', { namedCurve: 'P-256' });
  const CA = 'OpenHub test CA';
  return {
    ca: certificate(CA, authority.publicKey, CA, authority.privateKey, [
      extension('551d13', seq(yes), true), // may sign certificates
      extension('551d0f', bits(Buffer.from([0x06]), 1), true), // and does nothing else
    ]),
    cert: certificate('127.0.0.1', server.publicKey, CA, authority.privateKey, [
      extension('551d11', seq(der(0x87, Buffer.from([127, 0, 0, 1])))), // the address it is for
      extension('551d25', seq(oid('2b06010505070301'))), // a server
    ]),
    key: server.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(),
  };
}
