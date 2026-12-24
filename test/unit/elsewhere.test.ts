import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { openClaudes, parseOpenClaude, processes } from '../../src/engines/cli/claudeOpen';
import type { ProcessCheck } from '../../src/engines/cli/claudeOpen';
import { copiedLine, copyTitle, elsewhereCard, elsewhereLine, elsewhereTag, elsewhereWait, lasted } from '../../src/shared/elsewhere';

const NOW = 1_800_000_000_000;

describe('what the card says', () => {
  const held = { sessionId: 's', state: 'held' } as const;
  const none = { draft: false, waiting: false };
  it('Codex: sends later only when there is something to send, and says when a message waits', () => {
    expect(elsewhereCard('codex', held, { draft: true, waiting: false }, NOW)).toMatchObject({ title: 'Not sent: open in a terminal', later: 'Send when free' });
    expect(elsewhereCard('codex', held, none, NOW)).toEqual({ title: 'Open in a terminal', note: 'Codex lets one side use a session at a time.', text: expect.any(String) });
    expect(elsewhereCard('codex', held, { draft: false, waiting: true }, NOW)).toEqual({ title: 'Waiting for the terminal', note: 'Your message goes out by itself.', text: expect.any(String) });
    expect(elsewhereCard('codex', held, { draft: true, waiting: true }, NOW).later).toBe('Send when free');
  });
  it('Claude Code, open and idle: how long, and what happens when both go on', () => {
    const card = elsewhereCard('claude-code', { sessionId: 's', state: 'open', since: NOW - 12 * 60_000, by: 'terminal' }, none, NOW);
    expect(card).toEqual({ title: 'Also open in a terminal', note: 'Going on in both splits the chat.', text: "Claude Code has this session open in a terminal, idle for 12 min. The terminal won't see what you write here, and going on in both splits the conversation.", here: 'Continue here' });
  });
  it('Claude Code, working: the buttons that send need something to send', () => {
    const busy = { sessionId: 's', state: 'busy', since: NOW - 40_000 } as const;
    expect(elsewhereCard('claude-code', busy, { draft: true, waiting: false }, NOW)).toEqual({ title: 'Working in a terminal', note: 'Both can change the same files.', text: 'Claude Code has been replying to this session in a terminal for 40 s. Two agents at once can change the same files.', later: 'Send when done', here: 'Send now' });
    expect(elsewhereCard('claude-code', busy, none, NOW)).not.toHaveProperty('later');
    expect(elsewhereCard('claude-code', busy, { draft: false, waiting: true }, NOW)).toMatchObject({ title: 'Waiting for the terminal', here: 'Send now' });
  });
  it('names the program when it is not a terminal', () => {
    const at = (by: 'desktop' | 'extension' | 'other') => ({ sessionId: 's', state: 'busy', by }) as const;
    expect(elsewhereTag(at('desktop'))).toBe('Working in the Claude desktop app');
    expect(elsewhereTag({ ...at('extension'), state: 'open' })).toBe("Open in Anthropic's Claude Code extension");
    expect(elsewhereWait(at('other'))).toBe('goes when the other program is done');
    expect(elsewhereLine({ sessionId: 's', state: 'busy' })).toBe('A terminal is working in this session');
    expect(copiedLine('desktop')).toBe('Copied here. The desktop app keeps the original.');
    expect(copiedLine(undefined)).toBe('Copied here. The terminal keeps the original.');
  });
  it('names a copy once, however often it is copied', () => {
    expect(copyTitle('Fix the login')).toBe('Fix the login (copy)');
    expect(copyTitle('Fix the login (copy)')).toBe('Fix the login (copy)');
    expect(copyTitle('Fix the login (fork)')).toBe('Fix the login (copy)');
  });
  it('says a time in one unit', () => {
    expect([200, 40_000, 59_400, 60_000, 12 * 60_000, 59.6 * 60_000, 3 * 3_600_000].map(lasted)).toEqual(['1 s', '40 s', '59 s', '1 min', '12 min', '1 h', '3 h']);
  });
});

describe("Claude Code's own list of what is open", () => {
  const dirs: string[] = [];
  afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));
  const NS = 'pid:[4026531836]';
  const entry = (pid: number, more: Record<string, unknown> = {}) => ({ pid, sessionId: `session-${pid}`, cwd: '/p', startedAt: 1, procStart: '6958', kind: 'interactive', entrypoint: 'cli', pidDomain: `linux:abc:${NS}`, status: 'idle', statusUpdatedAt: 5, ...more });
  const home = (files: Record<string, unknown>) => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'openhub-open-'));
    dirs.push(dir);
    mkdirSync(path.join(dir, 'sessions'));
    for (const [name, body] of Object.entries(files)) writeFileSync(path.join(dir, 'sessions', name), typeof body === 'string' ? body : JSON.stringify(body));
    return dir;
  };
  const check = (more: Partial<ProcessCheck> = {}): ProcessCheck => ({ platform: 'linux', alive: () => true, startOf: async () => '6958', namespace: async () => NS, ...more });

  it('reads who has what open, and whether it works', async () => {
    const dir = home({ '1.json': entry(1), '2.json': entry(2, { status: 'busy', entrypoint: 'claude-vscode' }), '3.json': entry(3, { entrypoint: 'claude-desktop' }), '4.json': entry(4, { entrypoint: 'sdk-cli' }), '5.json': entry(5, { entrypoint: 'something-new' }) });
    expect((await openClaudes(dir, new Set(), check())).map((x) => [x.cliId, x.busy, x.by, x.since])).toEqual([
      ['session-1', false, 'terminal', 5],
      ['session-2', true, 'extension', 5],
      ['session-3', false, 'desktop', 5],
      ['session-4', false, undefined, 5],
      ['session-5', false, 'other', 5],
    ]);
  });
  it('leaves out our own processes, dead ones, reused numbers and other machines', async () => {
    const dir = home({ '1.json': entry(1), '2.json': entry(2), '3.json': entry(3), '4.json': entry(4, { pidDomain: 'linux:abc:pid:[99]' }), '5.json': entry(5) });
    const found = await openClaudes(dir, new Set([1]), check({ alive: (pid) => pid !== 2, startOf: async (pid) => (pid === 3 ? '7000' : '6958') }));
    expect(found.map((x) => x.pid)).toEqual([5]);
  });
  it('never fails on what it finds, and does not open the keys', async () => {
    const dir = home({ '1.json': '{"pid": 1, "sess', '2.json': '[]', '3.json': 'null', '4.json': { pid: 'x', sessionId: 'a' }, '6.0a0b.key': 'secret', 'notes.txt': 'x', '7.json': entry(7) });
    expect((await openClaudes(dir, new Set(), check())).map((x) => x.pid)).toEqual([7]);
    expect(await openClaudes(path.join(dir, 'nowhere'), new Set(), check())).toEqual([]);
    expect(parseOpenClaude('')).toBeUndefined();
  });
  it('off Linux it goes by whether the process runs', async () => {
    const dir = home({ '1.json': entry(1, { pidDomain: 'win32:abc', procStart: '2026-12-23T13:15:00Z' }) });
    expect(await openClaudes(dir, new Set(), check({ platform: 'win32', namespace: async () => undefined, startOf: async () => undefined }))).toHaveLength(1);
  });
  it('knows this very process, on every system', async () => {
    expect(processes.alive(process.pid)).toBe(true);
    if (process.platform === 'linux') expect(await processes.startOf(process.pid)).toMatch(/^\d+$/);
  });
});
