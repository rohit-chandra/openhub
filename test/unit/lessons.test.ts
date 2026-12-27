import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LessonStore, SYNCED_KEY, mergeLessons, projectScopes, remoteName } from '../../src/core/lessonStore';
import { cleanLesson, fixLesson, maybeLesson, parseLesson, plainFixes, withLessons } from '../../src/shared/lessons';
import type { Lesson } from '../../src/shared/lessons';
import type { ChatMessage } from '../../src/shared/types';
import { NO_LESSONS } from '../../src/shared/lessons';
import { Lessons } from '../../src/ui/lessons';
import { MemoryStore } from '../helpers/context';

const run = (command: string, ok = true, output = ''): ChatMessage['parts'][number] => ({ id: command, type: 'tool', tool: 'Bash', callId: command, status: ok ? 'completed' : 'error', input: { command }, ...(ok ? { output } : { error: output || 'exit 1' }) }) as ChatMessage['parts'][number];
const edit = (): ChatMessage['parts'][number] => ({ id: 'e', type: 'tool', tool: 'Edit', callId: 'e', status: 'completed', input: { file_path: 'a.ts' }, output: 'ok' }) as ChatMessage['parts'][number];
const turn = (...parts: ChatMessage['parts']): ChatMessage[] => [{ id: 'a', sessionId: 's', role: 'assistant', createdAt: 0, parts }];

describe('noticing a correction', () => {
  it.each(['No, this project uses pnpm. Never npm, it breaks the lockfile.', "Don't add comments to the code", 'we use tabs here, please fix it', 'That’s wrong. Dates are stored in UTC', 'I told you to run codegen first', 'use fetch instead of axios'])('asks about: %s', (t) => expect(maybeLesson(t, true)).toBe(true));
  it.each(['Not quite. A table has an id column.', 'Not finished yet, functions have type hints', 'Not npm, pnpm'])('asks about: %s', (t) => expect(maybeLesson(t, true)).toBe(true));
  it.each(['Not sure, what do you think?', 'Not bad!', 'Not yet', 'Now add a phone field', 'Thanks, looks good', 'No problem, go on', 'Why does the test fail?', '/compact never', ''])('leaves alone: %s', (t) => expect(maybeLesson(t, true)).toBe(false));
  it('needs an answer to correct, except where the user says it is for later', () => {
    expect(maybeLesson('Never use npm here', false)).toBe(false);
    expect(maybeLesson('From now on, write commit messages in English', false)).toBe(true);
  });
  it('does not read rules out of pasted code', () => expect(maybeLesson('What does this do?\n```\n// never call this\n```', true)).toBe(false));
  it('takes only a lesson out of the model’s answer', () => {
    expect(parseLesson('Sure:\n```json\n{"lesson": " - Use pnpm,\\n never npm "}\n```')?.text).toBe('Use pnpm, never npm');
    for (const none of ['{"lesson": ""}', '{"lesson": 5}', 'none', '{broken']) expect(parseLesson(none)).toBeUndefined();
    expect(cleanLesson('x'.repeat(500))).toHaveLength(300);
  });
});

describe('noticing a repeated fix', () => {
  it('is one command that makes a failed one work', () => {
    const fixes = plainFixes(turn(run('pnpm test 2>&1 | tail -5', false), run('cat package.json'), run('pnpm codegen'), run('pnpm test')));
    expect(fixes).toEqual([{ failed: 'pnpm test', by: 'pnpm codegen' }]);
    expect(fixLesson(fixes[0])).toBe('When pnpm test fails, try pnpm codegen first');
  });
  it('says nothing when it is not clear what helped', () => {
    expect(plainFixes(turn(run('pnpm test', false), edit(), run('pnpm codegen'), run('pnpm test')))).toEqual([]);
    expect(plainFixes(turn(run('pnpm test', false), run('pnpm codegen'), run('pnpm install'), run('pnpm test')))).toEqual([]);
    expect(plainFixes(turn(run('pnpm test', false), run('pnpm test')))).toEqual([]);
    expect(plainFixes(turn(run('pnpm test', false), run('rm -rf x && y'), run('pnpm test')))).toEqual([]);
  });
});

describe('AGENTS.md', () => {
  it('makes the file, adds to it, and adds nothing twice', () => {
    const a = withLessons(undefined, ['Use pnpm, never npm']);
    expect(a.content).toBe('# AGENTS.md\n\n## Lessons\n\n- Use pnpm, never npm\n');
    const b = withLessons(a.content, ['use pnpm, never npm', 'Dates are in UTC']);
    expect(b).toEqual({ content: '# AGENTS.md\n\n## Lessons\n\n- Use pnpm, never npm\n- Dates are in UTC\n', added: ['Dates are in UTC'] });
    expect(withLessons(b.content, ['Dates are in UTC'])).toEqual({ content: b.content, added: [] });
  });
  it('keeps everything else as it is, line ends too', () => {
    const was = '# App\r\n\r\n## Lessons\r\n- One\r\n\r\n## Style\r\nTabs\r\n';
    expect(withLessons(was, ['Two']).content).toBe('# App\r\n\r\n## Lessons\r\n- One\r\n- Two\r\n\r\n## Style\r\nTabs\r\n');
    expect(withLessons('# App\nText without an end', ['Two']).content).toBe('# App\nText without an end\n\n## Lessons\n\n- Two\n');
  });
});

describe('which project a lesson belongs to', () => {
  let dir = '';
  afterEach(() => dir && rmSync(dir, { recursive: true, force: true }));
  it('is the same for every way to write a remote, and never holds its password', () => {
    for (const u of ['git@github.com:Owner/App.git', 'https://github.com/owner/app', `https://me:${'tok3n'}@github.com/Owner/App.git`, 'ssh://git@github.com:22/owner/app.git/']) expect(remoteName(u), u).toBe('github.com/owner/app');
    for (const u of ['/srv/git/app.git', '../app', 'C:\\git\\app', 'file:///srv/app.git', '']) expect(remoteName(u), u).toBeUndefined();
  });
  it('follows the repository to another folder; without a remote it is the folder', async () => {
    dir = mkdtempSync(path.join(os.tmpdir(), 'ochub-scope-'));
    const make = (name: string, remote?: string) => {
      const cwd = path.join(dir, name);
      mkdirSync(path.join(cwd, 'packages', 'web'), { recursive: true });
      execFileSync('git', ['init', '-q'], { cwd });
      if (remote) execFileSync('git', ['remote', 'add', 'origin', remote], { cwd });
      return cwd;
    };
    const [win, wsl, own] = [make('win', 'https://github.com/o/app.git'), make('wsl', 'git@github.com:o/app.git'), make('own')];
    const scope = async (cwd: string) => (await projectScopes(cwd)).scope;
    expect(await scope(win)).toBe(await scope(wsl));
    expect(await scope(path.join(win, 'packages', 'web'))).not.toBe(await scope(win));
    expect(await scope(path.join(win, 'packages', 'web'))).toBe(await scope(path.join(wsl, 'packages', 'web')));
    expect(await scope(own)).toMatch(/^f:/);
  });
});

describe('keeping lessons', () => {
  const les = (id: string, text: string, over: Partial<Lesson> = {}): Lesson => ({ id, text, scope: 'p:1', from: 'said', at: 1, changed: 1, ...over });
  /** A computer with its own VS Code state, and Settings Sync that hands over the value as VS Code does: whole. */
  const computer = (sync = true) => {
    const state = new MemoryStore();
    let keys: string[] = [];
    const store = new LessonStore(state, () => sync, (k) => (keys = k));
    return { state, store, keys: () => keys, texts: (scope = 'p:1') => store.list(scope).map((l) => l.text) };
  };
  const carry = async (from: ReturnType<typeof computer>, to: ReturnType<typeof computer>) => {
    to.state.update(SYNCED_KEY, from.state.get(SYNCED_KEY));
    await to.store.start();
  };
  const now = Date.now();

  it('loses nothing when two computers change the list at the same time', async () => {
    const [a, b] = [computer(), computer()];
    await a.store.start();
    expect(a.keys()).toEqual([SYNCED_KEY]);
    await a.store.put(les('1', 'One', { at: now, changed: now }));
    await carry(a, b);
    expect(b.texts()).toEqual(['One']);
    await a.store.put(les('2', 'From a', { at: now + 1, changed: now + 1 }));
    await b.store.put(les('3', 'From b', { at: now + 2, changed: now + 2 }));
    // Settings Sync keeps one of the two values.
    await carry(a, b);
    expect(b.texts()).toEqual(['From b', 'From a', 'One']);
    await carry(b, a);
    expect(a.texts()).toEqual(['From b', 'From a', 'One']);
  });
  it('removes on both, restores on both, and once erased the text is gone from storage', async () => {
    const [a, b] = [computer(), computer()];
    await a.store.put(les('1', 'One', { at: now, changed: now }));
    await carry(a, b);
    await b.store.remove('1');
    await carry(b, a);
    expect(a.texts()).toEqual([]);
    expect(a.store.removed('p:1').map((l) => l.text)).toEqual(['One']);
    await a.store.restore('1');
    expect(a.texts()).toEqual(['One']);
    await a.store.erase('1');
    expect([a.texts(), a.store.removed('p:1')]).toEqual([[], []]);
    await carry(a, b);
    expect([b.texts(), b.store.removed('p:1')]).toEqual([[], []]);
    expect(JSON.stringify([...a.state.data])).not.toContain('One');
  });
  it('syncs nothing by default, and takes the copy back when switched off', async () => {
    const off = computer(false);
    await off.store.start();
    await off.store.put(les('1', 'One', { changed: now }));
    expect(off.state.get(SYNCED_KEY)).toBeUndefined();
    expect(off.keys()).toEqual([]);
    off.state.update(SYNCED_KEY, [les('9', 'Old')]);
    await off.store.start();
    expect(off.state.get(SYNCED_KEY)).toBeUndefined();
    expect(off.texts()).toEqual(['One']);
  });
  it('keeps a folder without a remote on this computer, and its lessons when it gets one', async () => {
    const a = computer();
    await a.store.put(les('1', 'Here', { scope: 'f:x', changed: now }));
    expect(JSON.stringify(a.state.get(SYNCED_KEY))).not.toContain('Here');
    await a.store.adopt('f:x', 'p:1');
    expect(a.texts()).toEqual(['Here']);
    expect(JSON.stringify(a.state.get(SYNCED_KEY))).toContain('Here');
  });
  it('shows the project’s lessons first, one text once, and drops what is not a lesson', () => {
    const a = computer(false);
    a.state.update('lessons.v1', [les('1', 'Everywhere', { scope: 'all' }), les('2', 'Mine'), les('3', 'everywhere!'), les('4', 'Other', { scope: 'p:2' }), null, { id: 5 }, { ...les('6', ''), text: { a: 1 } }]);
    expect(a.texts()).toEqual(['everywhere!', 'Mine']);
    expect(a.store.others('p:1')).toBe(1);
  });
  it('keeps every change when several are made at once', async () => {
    // A state that is written a moment later, as VS Code's is.
    const data = new Map<string, unknown>();
    const slow = { get: <T>(k: string) => data.get(k) as T | undefined, update: async (k: string, v: unknown) => (await new Promise((r) => setTimeout(r, 5)), void data.set(k, v)) };
    const store = new LessonStore(slow, () => false, () => undefined);
    await store.put(les('1', 'One'));
    await Promise.all([store.put(les('2', 'Two')), store.patch('1', { when: 'one' }), store.put(les('3', 'Three')), store.remove('2')]);
    expect(store.list('p:1').map((l) => [l.text, l.when]).sort()).toEqual([['One', 'one'], ['Three', undefined]]);
    expect(store.removed('p:1').map((l) => l.text)).toEqual(['Two']);
  });
  it('the later change wins', () => {
    const old = les('1', 'Old', { changed: now - 5 });
    expect(mergeLessons([les('1', 'New', { changed: now })], [old]).map((l) => l.text)).toEqual(['New']);
    expect(mergeLessons([old], [{ ...old, text: '', gone: true }])[0].gone).toBe(true);
    expect(mergeLessons([{ ...old, gone: true, changed: 1 }], [])).toEqual([]);
  });
});

describe('the same fix twice', () => {
  it('is offered the second time, not in the same turn, and without a model', async () => {
    let view = { ...NO_LESSONS };
    const state = new MemoryStore();
    const lessons = new Lessons({
      log: { debug() {}, info() {}, warn() {}, error() {} },
      state,
      shared: new MemoryStore(),
      config: (_k, f) => f,
      updateConfig: async () => undefined,
      syncKeys: () => undefined,
      cwd: () => undefined,
      env: () => ({}),
      enabled: () => true,
      view: () => view,
      show: (p) => void (view = { ...view, ...p }),
      open: () => ({ engine: 'direct', sessionId: 's', busy: false, messages: [] }),
      model: async () => {
        throw new Error('no model is asked');
      },
      recordUsage: () => undefined,
      masked: async (t) => t,
      confirm: async () => true,
      memoryDir: undefined,
      patch: async () => undefined,
      changed: () => [],
      tell: async () => false,
      followUp: async () => false,
      notify: () => undefined,
      saveText: async () => undefined,
      rulesChanged: () => undefined,
    });
    const messages = (id: string): ChatMessage[] => [{ id, sessionId: 's', role: 'user', createdAt: 0, parts: [{ id: 't', type: 'text', text: 'Run the tests' }] }, ...turn(run('pnpm test', false), run('pnpm codegen'), run('pnpm test'))];
    await lessons.turnEnded('direct', 's', messages('u1'), 0);
    await lessons.turnEnded('direct', 's', messages('u1'), 0);
    expect(view.offer).toBeUndefined();
    await lessons.turnEnded('direct', 's', messages('u2'), 0);
    expect(view.offer).toMatchObject({ text: 'When pnpm test fails, try pnpm codegen first', from: 'fixed', before: expect.any(Number) });
  });
});
