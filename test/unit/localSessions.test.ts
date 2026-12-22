import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, promises as fs, rmSync, statSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LocalSessionStore } from '../../src/core/localSessions';
import type { StoredSession } from '../../src/core/localSessions';

const dirs: string[] = [];
const tmp = () => {
  const d = mkdtempSync(path.join(os.tmpdir(), 'ochub-store-'));
  dirs.push(d);
  return d;
};
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

const session = (id: string, updatedAt = Date.now(), text = 'hello'): StoredSession => ({
  info: { id, engine: 'claude-code', title: `Session ${id}`, createdAt: updatedAt, updatedAt },
  messages: [{ id: `m_${id}`, sessionId: id, role: 'user', createdAt: updatedAt, parts: [{ id: `p_${id}`, type: 'text', text }] }],
  meta: { claudeSessionId: `cli_${id}` },
});

describe('local session store', () => {
  it('keeps sessions across restarts, per workspace', async () => {
    const dir = tmp();
    const a = new LocalSessionStore(dir, 'claude-code', '/work/a');
    await a.put(session('s1'));
    await a.put(session('s2'));
    await new LocalSessionStore(dir, 'claude-code', '/work/b').put(session('s3'));

    // A fresh store, as after VS Code restarts.
    const again = new LocalSessionStore(dir, 'claude-code', '/work/a');
    expect((await again.list()).map((s) => s.id).sort()).toEqual(['s1', 's2']);
    expect(await again.get('s1')).toMatchObject({ meta: { claudeSessionId: 'cli_s1' }, messages: [{ id: 'm_s1' }] });
    expect(await again.get('s3')).toBeUndefined();
  });

  it('lists from a small index and loads conversations only when opened, keeping a few in memory', async () => {
    const dir = tmp();
    const store = new LocalSessionStore(dir, 'claude-code', '');
    for (let i = 0; i < 30; i++) await store.put(session(`s${i}`, Date.now() - i * 1000, 'x'.repeat(10_000)));

    const fresh = new LocalSessionStore(dir, 'claude-code', '');
    expect(await fresh.list()).toHaveLength(30);
    expect(fresh.loadedCount).toBe(0);
    for (let i = 0; i < 30; i++) expect((await fresh.get(`s${i}`))?.messages).toHaveLength(1);
    expect(fresh.loadedCount).toBeLessThanOrEqual(8);
    const index = await fs.readFile(path.join(dir, 'sessions', 'claude-code', 'index.json'), 'utf8');
    expect(index.length).toBeLessThan(30 * 400);
    expect(index).not.toContain('xxxxxxxx');
  });

  it('never drops a session that a running turn is writing to', async () => {
    const store = new LocalSessionStore(tmp(), 'claude-code', '');
    await store.put(session('busy'));
    const busy = (await store.get('busy'))!;
    store.pin('busy');
    for (let i = 0; i < 20; i++) await store.put(session(`s${i}`));
    busy.messages.push({ id: 'late', sessionId: 'busy', role: 'assistant', createdAt: Date.now(), parts: [] });
    await store.persist('busy');
    store.unpin('busy');
    const fresh = new LocalSessionStore(store['storageDir'] as string, 'claude-code', '');
    expect((await fresh.get('busy'))?.messages.map((m) => m.id)).toEqual(['m_busy', 'late']);
  });

  it('deletes sessions unused for longer than keepDays (30 by default), and keeps all with 0', async () => {
    const dir = tmp();
    const day = 86_400_000;
    const writer = new LocalSessionStore(dir, 'codex', '', 0);
    await writer.put(session('new', Date.now() - 2 * day));
    await writer.put(session('old', Date.now() - 31 * day));
    expect((await new LocalSessionStore(dir, 'codex', '', 0).list()).map((s) => s.id).sort()).toEqual(['new', 'old']);
    expect((await new LocalSessionStore(dir, 'codex', '').list()).map((s) => s.id)).toEqual(['new']);
    await expect(fs.stat(path.join(dir, 'sessions', 'codex', 'old.json'))).rejects.toThrow();
  });

  it('reads sessions saved by older versions (no index yet)', async () => {
    const dir = tmp();
    const folder = path.join(dir, 'sessions', 'direct');
    await fs.mkdir(folder, { recursive: true });
    await fs.writeFile(path.join(folder, 'legacy.json'), JSON.stringify({ scope: '', ...session('legacy') }));
    const store = new LocalSessionStore(dir, 'direct', '');
    expect((await store.list()).map((s) => s.id)).toEqual(['legacy']);
    expect((await store.get('legacy'))?.messages).toHaveLength(1);
  });

  it.skipIf(process.platform === 'win32')('writes files only the user can read', async () => {
    const dir = tmp();
    const store = new LocalSessionStore(dir, 'claude-code', '');
    await store.put(session('private'));
    expect(statSync(path.join(dir, 'sessions', 'claude-code', 'private.json')).mode & 0o777).toBe(0o600);
    expect(statSync(path.join(dir, 'sessions', 'claude-code', 'index.json')).mode & 0o077).toBe(0);
  });
});

describe('saving while a reply runs', () => {
  const file = (dir: string, name: string) => path.join(dir, 'sessions', 'direct', name);
  const msg = (id: string, text: string): StoredSession['messages'][number] => ({ id, sessionId: 's', role: 'assistant', createdAt: 1, parts: [{ id: `p${id}`, type: 'text', text }] });
  const long = (n: number): StoredSession => ({ info: { id: 's', engine: 'direct', title: 'Long "one"', createdAt: 1, updatedAt: Date.now() }, messages: Array.from({ length: n }, (_, i) => msg(`m${i}`, `é ${i} ${'x'.repeat(50)}`)), meta: { wire: Array.from({ length: n }, (_, i) => ({ role: 'user', i })), empty: undefined } });

  /** A store in the middle of a reply that has written `text` so far. */
  async function running(dir: string, n: number, text = 'partial') {
    const store = new LocalSessionStore(dir, 'direct', '/w');
    await store.put(long(n));
    const s = (await store.get('s'))!;
    store.beginTurn('s');
    store.pin('s');
    s.messages.push(msg('q', 'question'), msg('a', text));
    (s.meta.wire as unknown[]).push({ role: 'user', i: 'q' });
    s.meta.ref = 'kept';
    await store.autosave('s', n);
    return { store, s };
  }

  it('writes only what the reply added, and nothing when nothing changed', async () => {
    const dir = tmp();
    const { store, s } = await running(dir, 300);
    const whole = await fs.readFile(file(dir, 's.json'), 'utf8');
    expect(whole).not.toContain('question');
    const journal = await fs.readFile(file(dir, 's.journal'), 'utf8');
    expect(journal.length).toBeLessThan(1000);
    const at = [statSync(file(dir, 's.journal')).ino, statSync(file(dir, 'index.json')).ino];
    await store.autosave('s', 300);
    expect([statSync(file(dir, 's.journal')).ino, statSync(file(dir, 'index.json')).ino]).toEqual(at);
    // The end of the reply: one whole file again, and no journal.
    (s.messages.at(-1)!.parts[0] as { text: string }).text = 'done';
    store.endTurn('s');
    await store.persist('s');
    await expect(fs.stat(file(dir, 's.journal'))).rejects.toThrow();
    expect(JSON.parse(await fs.readFile(file(dir, 's.json'), 'utf8'))).toMatchObject({ scope: '/w', info: { title: 'Long "one"' }, meta: { ref: 'kept' } });
  });

  it.each([1, 300])('loses nothing when the window goes away in the middle (%i messages before)', async (n) => {
    const dir = tmp();
    const { s } = await running(dir, n);
    const next = new LocalSessionStore(dir, 'direct', '/w');
    const back = (await next.get('s'))!;
    expect(back.messages).toEqual(s.messages);
    expect(back.meta).toEqual(JSON.parse(JSON.stringify(s.meta)));
    expect(await new LocalSessionStore(dir, 'direct', '/other').peek('s')).toHaveLength(n + 2);
    // The next reply saves it all, and survives another crash.
    next.beginTurn('s');
    next.pin('s');
    back.messages.push(msg('q2', 'again'));
    await next.autosave('s', n + 2);
    back.messages.push(msg('a2', 'more'));
    await next.autosave('s', n + 2);
    expect((await new LocalSessionStore(dir, 'direct', '/w').get('s'))!.messages.map((m) => m.id).slice(-4)).toEqual(['q', 'a', 'q2', 'a2']);
  });

  it('never puts an outdated journal over a newer file', async () => {
    const dir = tmp();
    const { store, s } = await running(dir, 3);
    const stale = await fs.readFile(file(dir, 's.journal'), 'utf8');
    (s.messages.at(-1)!.parts[0] as { text: string }).text = 'the whole answer';
    store.endTurn('s');
    await store.persist('s');
    // As if the window had gone away between writing the file and removing the journal.
    await fs.writeFile(file(dir, 's.journal'), stale);
    const back = (await new LocalSessionStore(dir, 'direct', '/w').get('s'))!;
    expect(back.messages.at(-1)!.parts[0]).toMatchObject({ text: 'the whole answer' });
    // Nor a damaged one.
    await fs.writeFile(file(dir, 's.journal'), stale.slice(0, 40));
    expect((await new LocalSessionStore(dir, 'direct', '/w').get('s'))!.messages).toHaveLength(5);
  });

  it('writes the whole session when another window has written it since, or older messages were put right', async () => {
    const dir = tmp();
    const { store, s } = await running(dir, 3);
    store.endTurn('s');
    await store.persist('s');
    const other = new LocalSessionStore(dir, 'direct', '/w');
    await other.get('s');
    await other.persist('s');
    store.beginTurn('s');
    s.messages.push(msg('late', 'mine'));
    await store.autosave('s', 5);
    await store.flush();
    await store.autosave('s', 5);
    expect((await new LocalSessionStore(dir, 'direct', '/w').get('s'))!.messages.at(-1)!.id).toBe('late');

    (s.messages[0].parts[0] as { text: string }).text = 'repaired';
    s.meta.costPerTurn = true;
    await store.autosave('s', 5);
    expect((await new LocalSessionStore(dir, 'direct', '/w').get('s'))!.messages[0].parts[0]).toMatchObject({ text: 'repaired' });
  });

  it('reads a file of an earlier version, and saves a reply on top of it', async () => {
    const dir = tmp();
    await fs.mkdir(path.dirname(file(dir, 's.json')), { recursive: true });
    await fs.writeFile(file(dir, 's.json'), JSON.stringify({ scope: '/w', ...long(50) }));
    const store = new LocalSessionStore(dir, 'direct', '/w');
    const s = (await store.get('s'))!;
    store.beginTurn('s');
    store.pin('s');
    s.messages.push(msg('q', 'new'));
    await store.autosave('s', 50);
    s.messages.push(msg('a', 'newer'));
    await store.autosave('s', 50);
    expect((await fs.readdir(path.dirname(file(dir, 'x')))).sort()).toEqual(['index.json', 's.journal', 's.json']);
    expect((await new LocalSessionStore(dir, 'direct', '/w').get('s'))!.messages).toHaveLength(52);
  });

  it('removes the journal with its session', async () => {
    const dir = tmp();
    const { store } = await running(dir, 3);
    await store.delete('s');
    expect(await fs.readdir(path.dirname(file(dir, 'x')))).toEqual(['index.json']);
  });
});
