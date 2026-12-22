import { mkdtempSync, promises as fs, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { claudeSessions, claudeProjectDir, codexSessions, heads, readClaudeSession, readCodexSession } from '../../src/engines/cli/cliHistory';

let home: string;
let store: string;
let opens = 0;
const realOpen = fs.open;
beforeEach(() => {
  home = mkdtempSync(path.join(os.tmpdir(), 'ochub-heads-'));
  store = path.join(home, 'storage');
  heads.clear();
  heads.use(store);
  opens = 0;
  (fs as { open: typeof fs.open }).open = ((...a: Parameters<typeof fs.open>) => ((opens += String(a[0]).endsWith('.jsonl') ? 1 : 0), realOpen(...a))) as typeof fs.open;
});
afterEach(async () => {
  (fs as { open: typeof fs.open }).open = realOpen;
  await heads.flush();
  heads.clear();
  rmSync(home, { recursive: true, force: true });
});

const cwd = '/work/app';
const env = () => ({ CLAUDE_CONFIG_DIR: path.join(home, 'claude'), CODEX_HOME: path.join(home, 'codex') }) as NodeJS.ProcessEnv;
const claudeLine = (text: string, extra = {}) => JSON.stringify({ type: 'user', uuid: `u${text.slice(0, 8)}`, cwd, timestamp: '2026-12-01T10:00:00Z', message: { role: 'user', content: text }, ...extra });
const codexFile = (id: string, text: string, instructions = '') =>
  [
    { timestamp: '2026-12-01T10:00:00Z', type: 'session_meta', payload: { id, cwd, timestamp: '2026-12-01T10:00:00Z', base_instructions: instructions } },
    { timestamp: '2026-12-01T10:00:01Z', type: 'response_item', payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text }] } },
  ]
    .map((x) => JSON.stringify(x))
    .join('\n') + '\n';

async function claude(name: string, body: string): Promise<string> {
  const file = path.join(home, 'claude', 'projects', claudeProjectDir(cwd), `${name}.jsonl`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
  return file;
}
async function codex(name: string, body: string): Promise<string> {
  const file = path.join(home, 'codex', 'sessions', '2026', '12', '01', `rollout-2026-12-01T10-00-00-${name}.jsonl`);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, body);
  return file;
}
/** The next window: nothing in memory, the same folder. */
const nextWindow = async () => {
  await heads.flush();
  heads.clear();
  heads.use(store);
  opens = 0;
};

describe('the heads of the CLIs\' conversation files', () => {
  it('are read once, also between windows, and again only when a file changed', async () => {
    await claude('c1', claudeLine('first task') + '\n');
    const two = await codex('x1', codexFile('x1', 'codex task'));
    await codex('x2', codexFile('x2', 'other task'));
    expect((await claudeSessions(env(), cwd)).map((s) => s.title)).toEqual(['first task']);
    expect((await codexSessions(env(), cwd)).map((s) => s.title).sort()).toEqual(['codex task', 'other task']);
    expect(opens).toBe(3);

    await nextWindow();
    expect((await claudeSessions(env(), cwd)).map((s) => s.title)).toEqual(['first task']);
    expect((await codexSessions(env(), cwd)).map((s) => s.cliId).sort()).toEqual(['x1', 'x2']);
    expect(opens).toBe(0);

    // Replaced by another conversation of the same size: the time tells it.
    await fs.writeFile(two, codexFile('x9', 'CODEX TASK'));
    await fs.utimes(two, new Date(), new Date(Date.now() + 5000));
    expect((await codexSessions(env(), cwd)).map((s) => s.cliId).sort()).toEqual(['x2', 'x9']);
    expect(opens).toBe(1);
  });

  it('forget files that are gone, and never write a title with a secret in it', async () => {
    const secret = `ghp_${'a1B2c3D4e5F6g7H8i9J0'.repeat(2).slice(0, 36)}`;
    const gone = await claude('c1', claudeLine('to delete') + '\n');
    await claude('c2', claudeLine(`use ${secret}`) + '\n');
    await claudeSessions(env(), cwd);
    await fs.rm(gone);
    expect(await claudeSessions(env(), cwd)).toHaveLength(1);
    await heads.flush();
    const saved = await fs.readFile(path.join(store, 'cli-history.json'), 'utf8');
    expect(saved).not.toContain(secret);
    expect(saved).not.toContain('to delete');
  });

  it('find what stands after the first piece: long instructions, a title given late', async () => {
    await codex('big', codexFile('big', 'after long instructions', 'é'.repeat(60_000)));
    await claude('late', [claudeLine('typed'), ...Array.from({ length: 200 }, (_, i) => claudeLine(`more ${i} ${'x'.repeat(500)}`)), JSON.stringify({ type: 'custom-title', customTitle: 'Named later' })].join('\n') + '\n');
    expect((await codexSessions(env(), cwd))[0]).toMatchObject({ cliId: 'big', title: 'after long instructions' });
    expect((await claudeSessions(env(), cwd))[0].title).toBe('Named later');
  });
});

describe('reading a long transcript in pieces', () => {
  it('gives the same conversation and place as reading it whole, across pieces and without a cut-off last line', async () => {
    const answer = (i: number) => JSON.stringify({ type: 'assistant', uuid: `a${i}`, timestamp: '2026-12-01T10:00:00Z', message: { role: 'assistant', model: 'claude-sonnet-5-5', content: [{ type: 'text', text: `réponse ${i} ${'ü€'.repeat(20_000)}` }] } });
    const whole = Array.from({ length: 40 }, (_, i) => `${claudeLine(`question ${i}`)}\n${answer(i)}\n`).join('');
    const file = await claude('long', whole + claudeLine('still being writ').slice(0, -5));
    const read = await readClaudeSession(file, 's');
    expect(read.size).toBe(Buffer.byteLength(whole));
    expect(read.messages).toHaveLength(80);
    expect(read.messages[79].parts[0]).toMatchObject({ text: `réponse 39 ${'ü€'.repeat(20_000)}` });
    // Only what came after.
    await fs.writeFile(file, `${whole}${claudeLine('one more')}\n`);
    expect((await readClaudeSession(file, 's', read.size)).messages.map((m) => m.parts[0])).toMatchObject([{ text: 'one more' }]);
  });

  it('lets the editor work in between', async () => {
    const line = JSON.stringify({ timestamp: '2026-12-01T10:00:00Z', type: 'response_item', payload: { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: 'word '.repeat(4000) }] } });
    const file = await codex('huge', codexFile('huge', 'go') + `${line}\n`.repeat(1000));
    let turns = 0;
    let reading = true;
    const tick = () => reading && (turns++, setImmediate(tick));
    setImmediate(tick);
    const read = await readCodexSession(file, 's');
    reading = false;
    expect(read.messages).toHaveLength(2);
    // 20 MB in pieces of 1 MB: at least one turn of the event loop per piece.
    expect(turns).toBeGreaterThan(15);
  });
});
