import net from 'node:net';
import { describe, expect, it } from 'vitest';
import { getVscode, reason } from '../helpers/getVscode.mjs';

/** The error Node really gives when a name has two addresses and neither answers. */
const noAnswer = async () => {
  const server = net.createServer();
  const port = await new Promise<number>((r) => server.listen(0, '127.0.0.1', () => r((server.address() as net.AddressInfo).port)));
  await new Promise((r) => server.close(r));
  return new Promise<Error>((resolve) => {
    // Not 127.0.0.2: a Mac does not have it, and waits instead of refusing.
    const both = [{ address: '127.0.0.1', family: 4 }, { address: '::1', family: 6 }];
    net.connect({ host: 'update.example', port, autoSelectFamily: true, lookup: ((_h: string, _o: object, done: (e: null, a: typeof both) => void) => done(null, both)) as never }).on('error', resolve);
  });
};

describe('getting VS Code for the integration tests', () => {
  it('names the reason of an error that has no message', async () => {
    const err = await noAnswer();
    expect(err.message, 'what the job printed before').toBe('');
    expect(reason(err)).toMatch(/connect ECONNREFUSED 127\.0\.0\.1:\d+; connect E[A-Z]+ ::1:\d+/);
    expect(reason(new TypeError('fetch failed', { cause: Object.assign(new Error('getaddrinfo EAI_AGAIN x'), { code: 'EAI_AGAIN' }) }))).toBe('fetch failed; getaddrinfo EAI_AGAIN x');
    expect(reason(undefined)).toBe('no reason given');
  });

  it('tries again until the server answers, and says why each time', async () => {
    const err = await noAnswer();
    const said: string[] = [];
    let asked = 0;
    const get = async (v: string) => {
      if (++asked < 3) throw err;
      return `/vscode-${v}/code`;
    };
    expect(await getVscode('1.98.2', { waits: [0, 0, 0], get, log: (l) => said.push(l) })).toBe('/vscode-1.98.2/code');
    expect(asked).toBe(3);
    expect(said).toHaveLength(2);
    expect(said[0]).toMatch(/^Could not get VS Code 1\.98\.2: connect ECONNREFUSED .* Trying again in 0 s \(1 of 3\)\.$/);
  });

  it('gives up after the last try, with the reason and what to do', async () => {
    const err = await noAnswer();
    let asked = 0;
    await expect(getVscode('stable', { waits: [0, 0], get: async () => (asked++, Promise.reject(err)), log: () => undefined })).rejects.toThrow(/in 3 tries: connect ECONNREFUSED .*No test has run\..*run the job again/);
    expect(asked).toBe(3);
  });

  it('does not ask again for a version that does not exist', async () => {
    let asked = 0;
    await expect(getVscode('9.9.9', { get: async () => (asked++, Promise.reject(new Error('Invalid version 9.9.9'))) })).rejects.toThrow('There is no VS Code 9.9.9 to download.');
    expect(asked).toBe(1);
  });
});
