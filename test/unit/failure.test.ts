import { describe, expect, it } from 'vitest';
import { errorMessage } from '../../src/core/engine';
import { cleanEnv } from '../../src/core/cleanEnv';
import { isModelProblem, plainFailure } from '../../src/shared/failure';

describe('why a reply failed, in plain words', () => {
  it('knows a model that cannot be used, in the words of several providers', () => {
    for (const said of [
      'The model `gpt-9` does not exist or you do not have access to it.',
      "The 'gpt-6-pro' model is not supported when using Codex with a ChatGPT account.",
      'Project `proj_1` does not have access to model `gpt-9`',
      'Chat request failed (404): model: claude-x-9.',
      'model: claude-x-9',
      'model "llama9" not found, try pulling it first',
    ]) {
      expect(isModelProblem(said), said).toBe(true);
      expect(plainFailure('opencode', said)).toBe(`You cannot use this model here. Its name may be wrong, or your account or key has no access to it. Choose another model. (${said})`);
    }
  });
  it('leaves everything else as it came', () => {
    for (const said of [
      "This model's maximum context length is 8000 tokens. However, your messages resulted in 9000 tokens.",
      "Unsupported parameter: 'reasoning_effort' is not supported with this model.",
      'Rate limit reached for model gpt-6 on tokens per min.',
      'The file src/model.ts does not exist',
      'The model is overloaded. Try again later. The page was not found',
      'fetch failed: connect ECONNREFUSED 127.0.0.1:11434',
      'Incorrect API key provided',
    ])
      expect(plainFailure('direct', said), said).toBe(said);
  });
  it('tells three certificate problems apart, and names the variable the engine reads', () => {
    expect(plainFailure('opencode', 'self signed certificate in certificate chain')).toContain('NODE_EXTRA_CA_CERTS');
    expect(plainFailure('codex', 'invalid peer certificate: UnknownIssuer')).toContain('CODEX_CA_CERTIFICATE');
    expect(plainFailure('direct', 'fetch failed: certificate has expired (CERT_HAS_EXPIRED)')).toMatch(/has expired\. Check the date/);
    expect(plainFailure('direct', "fetch failed: Hostname/IP does not match certificate's altnames (ERR_TLS_CERT_ALTNAME_INVALID)")).toMatch(/another address/);
    expect(plainFailure('claude-code', 'SELF_SIGNED_CERT')).toBe('SELF_SIGNED_CERT');
    expect(plainFailure('opencode', 'DEPTH_ZERO_SELF_SIGNED_CERT: self signed certificate\n\nSet the CA with `opencode service set env`')).toMatch(/\(DEPTH_ZERO_SELF_SIGNED_CERT: self signed certificate\)$/);
  });
  it('the variables reach the engines: they are not taken for secrets', () => {
    const { env } = cleanEnv({ NODE_EXTRA_CA_CERTS: '/a.pem', CODEX_CA_CERTIFICATE: '/a.pem', SSL_CERT_FILE: '/a.pem' });
    expect(env).toMatchObject({ NODE_EXTRA_CA_CERTS: '/a.pem', CODEX_CA_CERTIFICATE: '/a.pem', SSL_CERT_FILE: '/a.pem' });
  });
  it('says what "fetch failed" hides', () => {
    expect(errorMessage(Object.assign(new TypeError('fetch failed'), { cause: { message: 'unable to verify the first certificate', code: 'UNABLE_TO_VERIFY_LEAF_SIGNATURE' } }))).toBe('fetch failed: unable to verify the first certificate (UNABLE_TO_VERIFY_LEAF_SIGNATURE)');
    expect(errorMessage(Object.assign(new TypeError('fetch failed'), { cause: { message: '', code: 'ECONNREFUSED' } }))).toBe('fetch failed: (ECONNREFUSED)');
    expect(errorMessage(new TypeError('fetch failed'))).toBe('fetch failed');
  });
});
