import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeNotes, claudeReadsNotes, noteFolders, readClaudeNote } from '../../src/core/claudeNotes';

const note = (type: string, body: string, more = '') => `---\nname: n\ndescription: "the short form"\n${more}type: ${type}\n---\n\n${body}\n`;

describe('one note', () => {
  it('is its first paragraph, without the reasons', () => {
    expect(readClaudeNote('a.md', note('feedback', 'Tests use a **real** database, see [[db]].\n\n**Why:** mocks hid a bug.'), 5)).toEqual({ id: 'a.md', kind: 'feedback', text: 'Tests use a real database, see db.', at: 5 });
    expect(readClaudeNote('a.md', note('feedback', 'Answer first.\n**How to apply:** always', 'modified: 2026-12-11T10:00:00Z\n'), 5)).toMatchObject({ text: 'Answer first.', at: Date.parse('2026-12-11T10:00:00Z') });
    expect(readClaudeNote('a.md', '---\r\nname: n\r\ndescription: d\r\nmetadata:\r\n  type: user\r\n---\r\n\r\nWorks on Windows.\r\n', 5)).toMatchObject({ kind: 'user', text: 'Works on Windows.' });
  });
  it('is its description when the text is too long, and nothing without a kind', () => {
    expect(readClaudeNote('a.md', note('project', 'x '.repeat(400)), 5)?.text).toBe('the short form');
    for (const bad of ['', 'no front matter', note('gossip', 'x'), '---\ntype: feedback\n---\n', '---\ntype: feedback\nunclosed']) expect(readClaudeNote('a.md', bad, 5), bad).toBeUndefined();
  });
});

describe('where the notes are', () => {
  let home: string;
  let env: NodeJS.ProcessEnv;
  const project = () => path.join(home, 'my app');
  const put = (dir: string, name: string, text: string) => {
    mkdirSync(dir, { recursive: true });
    writeFileSync(path.join(dir, name), text);
  };
  const settings = (s: object) => put(path.join(home, '.claude'), 'settings.json', JSON.stringify(s));
  beforeEach(() => {
    home = realpathSync.native(mkdtempSync(path.join(os.tmpdir(), 'oh-notes-')));
    env = { HOME: home, USERPROFILE: home, PATH: process.env.PATH };
    mkdirSync(project());
  });
  afterEach(() => rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 }));

  it('finds them, in order, and passes over what is no note', async () => {
    const [dir] = await noteFolders(project(), env);
    expect(dir).toBe(path.join(home, '.claude', 'projects', project().replace(/[^a-zA-Z0-9]/g, '-'), 'memory'));
    expect(await claudeNotes(project(), env)).toEqual([]);
    put(dir, 'MEMORY.md', '- [a](a.md)');
    put(dir, 'a.md', note('project', 'Ships in May.'));
    put(dir, 'b.md', note('feedback', 'Answer first.'));
    put(dir, 'broken.md', '\u0000\u0001');
    put(dir, 'huge.md', note('feedback', 'x'.repeat(70_000)));
    mkdirSync(path.join(dir, 'folder.md'));
    expect((await claudeNotes(project(), env)).map((n) => n.id)).toEqual(['b.md', 'a.md']);
  });
  it('shares them between the worktrees and folders of a repository', async () => {
    const git = (...a: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...a], { cwd: project(), stdio: 'pipe' });
    git('init', '-q');
    git('commit', '-q', '--allow-empty', '-m', 'x');
    git('worktree', 'add', '-q', path.join(home, 'tree'));
    mkdirSync(path.join(project(), 'packages'));
    const main = await noteFolders(project(), env);
    expect(await noteFolders(path.join(home, 'tree'), env)).toEqual(main);
    expect(await noteFolders(path.join(project(), 'packages'), env)).toEqual(main);
  });
  it('follows the user’s own settings, and never a project’s', async () => {
    put(path.join(project(), '.claude'), 'settings.json', JSON.stringify({ autoMemoryDirectory: '/etc' }));
    expect((await noteFolders(project(), env))[0]).toContain('projects');
    settings({ autoMemoryDirectory: '~/notes' });
    expect(await noteFolders(project(), env)).toEqual([path.join(home, 'notes')]);
    settings({ autoMemoryDirectory: 'relative' });
    expect(await noteFolders(project(), env)).toEqual([]);
    settings({});
    const moved = { ...env, CLAUDE_CONFIG_DIR: path.join(home, 'c') };
    expect((await noteFolders(project(), moved))[0]).toContain(path.join(home, 'c', 'projects'));
    expect(await noteFolders(project(), { ...moved, CLAUDE_CODE_PROJECT_DIR_NAME: 'mine' })).toEqual([path.join(home, 'c', 'projects', 'mine', 'memory')]);
  });
  it('knows when Claude Code does not read them', async () => {
    expect(await claudeReadsNotes(env)).toBe(true);
    expect(await claudeReadsNotes({ ...env, CLAUDE_CODE_DISABLE_AUTO_MEMORY: '1' })).toBe(false);
    settings({ autoMemoryEnabled: false });
    expect(await claudeReadsNotes(env)).toBe(false);
  });
});
