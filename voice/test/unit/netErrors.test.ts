import { describe, expect, it } from 'vitest';
import { connectionProblem, statusProblem } from '../../src/netErrors';

describe('network problems in words', () => {
  it('a certificate that is not trusted points at the network and the proxy settings', () => {
    for (const c of ['SELF_SIGNED_CERT_IN_CHAIN', 'UNABLE_TO_GET_ISSUER_CERT_LOCALLY', 'UNABLE_TO_VERIFY_LEAF_SIGNATURE', 'DEPTH_ZERO_SELF_SIGNED_CERT', 'CERT_HAS_EXPIRED']) {
      const p = connectionProblem(c, 'github.com')!;
      expect(p.cause).toBe('certificate');
      expect(p.text).toContain('Ask your IT team to allow github.com');
    }
  });
  it('tells a refused, a blocked and an unknown address apart', () => {
    expect(connectionProblem('ENOTFOUND', 'x.example')).toMatchObject({ cause: 'proxy', text: expect.stringContaining('could not be found') });
    expect(connectionProblem('ECONNRESET', 'x.example')).toMatchObject({ cause: 'proxy', text: expect.stringContaining('cut off') });
    expect(connectionProblem('ECONNREFUSED', 'localhost:8000')?.cause).toBeUndefined();
    expect(connectionProblem('EWEIRD', 'x')).toBeUndefined();
  });
  it('tells a used-up plan from a busy moment', () => {
    expect(statusProblem(429, 'api.groq.com', '{"error":{"message":"You exceeded your current quota"}}')!.text).toContain('reached its limit');
    expect(statusProblem(429, 'api.groq.com', 'rate limit')!.text).toContain('Wait a minute');
    expect(statusProblem(503, 'api.groq.com')!.text).toContain('HTTP 503');
    expect(statusProblem(407, 'github.com')!.cause).toBe('proxy');
    expect([200, 400, 404, 500].map((s) => statusProblem(s, 'x'))).toEqual([undefined, undefined, undefined, undefined]);
  });
});
