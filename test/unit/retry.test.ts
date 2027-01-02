import { describe, expect, it } from 'vitest';
import { MAX_RETRIES, ProviderError, isDropped, retryAfterRefusal, waitBefore } from '../../src/engines/direct/retry';
import { toolInput } from '../../src/engines/direct/toolArgs';

const h = (o: Record<string, string> = {}) => new Headers(o);

describe('asking a busy provider again', () => {
  it('waits as long as it says, in every way it can say it', () => {
    const now = Date.parse('2027-01-01T12:00:00Z');
    expect(retryAfterRefusal(429, h({ 'retry-after': '7' }), '', now)).toBe(7000);
    expect(retryAfterRefusal(503, h({ 'retry-after': 'Fri, 01 Jan 2027 12:00:12 GMT' }), '', now)).toBe(12_000);
    expect(retryAfterRefusal(429, h({ 'retry-after-ms': '250', 'retry-after': '9' }), '', now)).toBe(250);
    expect(retryAfterRefusal(429, h(), '{"error":{"details":[{"retryDelay":"13s"}]}}', now)).toBe(13_000);
    expect(retryAfterRefusal(429, h(), 'Please try again in 1.5s.', now)).toBe(1500);
    expect(retryAfterRefusal(429, h(), 'You exceeded your current quota. Please retry in 12.5s.', now)).toBe(12_500);
    expect(retryAfterRefusal(529, h(), 'Overloaded', now)).toBe(0);
  });

  it('does not wait for a limit that lasts, or for an error that stays', () => {
    expect(retryAfterRefusal(429, h({ 'retry-after': '3600' }), '')).toBeUndefined();
    for (const body of ['insufficient_quota', 'You have reached your weekly limit', 'You have hit your usage limit. Try again in 3 hours.', 'usage limit reached', 'You exceeded your current quota.', 'Too many requests, retry in 5 minutes', 'Quota exceeded: GenerateRequestsPerDayPerProject']) expect(retryAfterRefusal(429, h(), body), body).toBeUndefined();
    for (const status of [400, 401, 402, 403, 404, 413, 422, 500]) expect(retryAfterRefusal(status, h({ 'retry-after': '1' }), ''), String(status)).toBeUndefined();
  });

  it('two tries more, the second later than the first', () => {
    const busy = new ProviderError('x', 503, 0);
    expect(waitBefore(busy, 0, 0.5)).toBe(1000);
    expect(waitBefore(busy, 1, 0.5)).toBe(3000);
    expect(waitBefore(busy, MAX_RETRIES, 0.5)).toBeUndefined();
    expect(waitBefore(new ProviderError('x', 429, 9000), 0, 0.5)).toBe(9000);
    expect(waitBefore(new ProviderError('x', 400, undefined), 0)).toBeUndefined();
    expect(waitBefore(new Error('anything else'), 0)).toBeUndefined();
  });

  it('tells a connection that dropped from an address where nothing answers', () => {
    const fetchFailed = (code: string) => Object.assign(new TypeError('fetch failed'), { cause: Object.assign(new Error(code), { code }) });
    for (const code of ['ECONNRESET', 'UND_ERR_SOCKET', 'ETIMEDOUT']) expect(isDropped(fetchFailed(code)), code).toBe(true);
    for (const code of ['ECONNREFUSED', 'ENOTFOUND', 'CERT_HAS_EXPIRED']) expect(isDropped(fetchFailed(code)), code).toBe(false);
    expect(isDropped(new TypeError('terminated'))).toBe(true);
    expect(isDropped(undefined)).toBe(false);
  });
});

describe('the input of a tool call', () => {
  it('is an object, or there is none', () => {
    expect(toolInput('{"a": 1}')).toEqual({ a: 1 });
    expect(toolInput('"{\\"a\\": 1}"')).toEqual({ a: 1 });
    for (const none of ['', '  ', '{}', 'null']) expect(toolInput(none), none).toEqual({});
    for (const broken of ['{"a": 1', '{"a": 1}{"a": 2}', '[1]', '5', 'true', '"text"', 'a=1']) expect(toolInput(broken), broken).toBeUndefined();
  });
});
