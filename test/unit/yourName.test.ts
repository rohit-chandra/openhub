import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import * as path from 'node:path';
import { expect, it } from 'vitest';
import { runCapture } from '../../src/core/process';
import { gitUser } from '../../src/core/github';
import { greetingOf } from '../../src/shared/startScene';
import { NAME_MAX, firstNameOf, typedName, withName } from '../../src/shared/yourName';
import { YourName } from '../../src/ui/yourName';
import { ClaudeCodeEngine } from '../../src/engines/cli/claudeCode';
import { MemoryStore, makeContext } from '../helpers/context';

it.each([
  ['Rohit Chandra', 'Rohit'],
  ['Rohit', 'Rohit'],
  ['  rohit   chandra ', 'Rohit'],
  ['ROHIT CHANDRA', 'Rohit'],
  ['Chandra, Rohit', 'Rohit'],
  ['Dr. Ada Lovelace', 'Ada'],
  ['Jean-Luc Picard', 'Jean-Luc'],
  ["D'Arcy Wells", "D'Arcy"],
  ['José García', 'José'],
  ['Żaneta Nowak', 'Żaneta'],
  ['山田太郎', '山田太郎'],
  ['Анна Иванова', 'Анна'],
  ['Al Green', 'Al'],
])('finds the first name in %j', (raw, name) => expect(firstNameOf(raw)).toBe(name));

it.each(['', '   ', 'rchandra92', 'rohit_c', 'rchandra', 'RC', 'rohit.chandra', 'me@example.com', 'dev-team', 'Dev Team', 'Your Name', 'root', 'GitHub Actions', 'Claude', 'R Chandra', 'J. R. Smith', 'Mr', 'Wolfeschlegelsteinhausen Berger', '<b>Ada</b> Byron', 'Ada\u202e Byron', '…', undefined, null, 7, {}])('takes %j for no person', (raw) => expect(firstNameOf(raw)).toBeUndefined());

it('keeps what the user typed, in one line', () => {
  expect(typedName('  Captain\n  Rohit 🚀 ')).toBe('Captain Rohit 🚀');
  expect(typedName('a\u202eb')).toBe('a b');
  expect([...typedName('🚀'.repeat(80))]).toHaveLength(NAME_MAX);
  expect([typedName(''), typedName(undefined), typedName({})]).toEqual(['', '', '']);
});

it('puts the name into the greetings, and not into the weather', () => {
  expect(['Happy New Year!', 'Good evening', 'Hello, night owl', 'Snow day!'].map((t) => withName(t, 'Rohit'))).toEqual(['Happy New Year, Rohit!', 'Good evening, Rohit', 'Hello, Rohit', 'Snow day!']);
  expect(withName('Good evening', undefined)).toBe('Good evening');
  const scene = { day: '2027-01-02', weather: 'snow' as const, storm: false, aurora: false, picked: true };
  expect(greetingOf(new Date(2027, 0, 2, 9).getTime(), scene, 'Rohit')).toMatchObject({ text: 'Happy New Year, Rohit!', hold: 'coffee' });
  expect(greetingOf(new Date(2027, 0, 9, 9).getTime(), scene, 'Rohit').text).toBe('Good morning, Rohit');
});

const make = (found: (string | undefined | Error)[], store = new MemoryStore()) => {
  const asked: number[] = [];
  const you: YourName = new YourName(store, () => found.map((x, i) => async () => (asked.push(i), x instanceof Error ? Promise.reject(x) : x)), () => undefined);
  return { you, asked, store };
};

it('goes by the answer, then the sign-in, then git, then no name', async () => {
  const all = make(['Ada Byron', 'Grace Hopper']);
  expect(all.you.view()).toEqual({ ask: true });
  await all.you.look();
  await all.you.look();
  expect([all.you.view(), all.asked]).toEqual([{ name: 'Ada', ask: true }, [0]]);
  await all.you.save('Countess');
  expect(all.you.view()).toEqual({ name: 'Countess', ask: false });
  // Given once, nothing is looked up again, in this window or the next.
  const next = make(['Ada Byron'], all.store);
  await next.you.look();
  expect([next.you.view(), next.asked]).toEqual([{ name: 'Countess', ask: false }, []]);
  const git = make([undefined, new Error('unreadable'), 'rchandra92', 'Grace Hopper']);
  await git.you.look();
  expect(git.you.view().name).toBe('Grace');
  const none = make([undefined, 'root']);
  await none.you.look();
  expect(none.you.view()).toEqual({ ask: true });
});

it('closed: not asked again, and the found name stays; emptied: no name', async () => {
  const a = make(['Ada Byron']);
  await a.you.look();
  await a.you.skip();
  expect(a.you.view()).toEqual({ name: 'Ada', ask: false });
  await a.you.save('  ');
  await a.you.skip();
  expect(a.you.view()).toEqual({ ask: false });
  const later = make(['Ada Byron'], a.store);
  await later.you.look();
  expect(later.you.view()).toEqual({ ask: false });
});

it("reads git's own name for the folder", async () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'oh-name-'));
  const repo = path.join(dir, 'a repo');
  mkdirSync(repo);
  expect((await runCapture('git', ['init', '-q'], { cwd: repo })).code).toBe(0);
  writeFileSync(path.join(repo, '.git', 'config'), '[user]\n\tname = Żaneta Nowak\n');
  expect(await gitUser(repo)).toBe('Żaneta Nowak');
});

it("reads the name of Claude Code's account from its own file, and takes none when there is none", async () => {
  const ctx = makeContext();
  const dir = path.join(ctx.dir, 'claude');
  mkdirSync(dir);
  ctx.env = { ...process.env, CLAUDE_CONFIG_DIR: dir };
  const engine = new ClaudeCodeEngine(ctx);
  const file = (x: unknown) => writeFileSync(path.join(dir, '.claude.json'), typeof x === 'string' ? x : JSON.stringify(x));
  try {
    expect(await engine.accountPerson()).toBeUndefined();
    file({ oauthAccount: { displayName: 'Rohit', emailAddress: 'someone@example.com', organizationName: 'Acme' }, mcpServers: {} });
    expect(await engine.accountPerson()).toBe('Rohit');
    for (const x of ['{ broken', {}, { oauthAccount: null }, { oauthAccount: { displayName: null, emailAddress: 'someone@example.com' } }]) {
      file(x);
      expect(await engine.accountPerson()).toBeUndefined();
    }
  } finally {
    await engine.dispose?.();
    ctx.cleanup();
  }
});
