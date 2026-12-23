import { describe, expect, it } from 'vitest';
import { copyTitle, elsewhereCard } from '../../src/shared/elsewhere';

describe('a session that is open somewhere else', () => {
  const at = { sessionId: 's', state: 'held' } as const;
  it('offers to send later only when there is something to send, and says when a message waits', () => {
    expect(elsewhereCard('codex', at, { draft: true, waiting: false })).toMatchObject({ title: 'Not sent: open in a terminal', later: 'Send when free' });
    expect(elsewhereCard('codex', at, { draft: false, waiting: false })).toEqual({ title: 'Open in a terminal', text: expect.any(String) });
    expect(elsewhereCard('codex', at, { draft: false, waiting: true })).toEqual({ title: 'Waiting for the terminal', text: expect.any(String) });
    expect(elsewhereCard('codex', at, { draft: true, waiting: true }).later).toBe('Send when free');
  });
  it('names a copy once, however often it is copied', () => {
    expect(copyTitle('Fix the login')).toBe('Fix the login (copy)');
    expect(copyTitle('Fix the login (copy)')).toBe('Fix the login (copy)');
    expect(copyTitle('Fix the login (fork)')).toBe('Fix the login (copy)');
  });
});
