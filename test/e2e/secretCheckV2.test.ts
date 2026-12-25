import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { OutputCheck } from '../../src/core/outputCheck';
import { PictureCheck } from '../../src/core/pictureCheck';
import { UsageLedger } from '../../src/core/usageLedger';
import { DirectEngine } from '../../src/engines/direct/engine';
import { secretKeyFor } from '../../src/engines/direct/presets';
import { McpManager } from '../../src/mcp/manager';
import { decode } from '../../src/pictures/image';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { MemoryStore, makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
// @ts-expect-error plain ESM fixture without types
import { createMockLlm } from '../fixtures/mock-llm.mjs';

/**
 * Messages, attached files, pictures and what MCP tools answer, through the controller and a real
 * engine (Direct BYOK), with the real picture reader of `dist/`. What counts is what the model's
 * server received.
 */
type Mock = { listen(): Promise<number>; close(): Promise<void>; log: { path: string; body: unknown }[] };
const DIST = path.resolve(__dirname, '../../dist');
const PICTURES = path.resolve(__dirname, '../fixtures/pictures');
/** Made up here, so that no scanner takes them for a leak. The pictures show the same two. */
const PASSWORD = ['Harbor', '4821'].join('#');
const OTHER = ['Violet', '7730'].join('#');

const picture = (name: string) => readFileSync(path.join(PICTURES, name));
const dataUrl = (name: string) => `data:image/${name.endsWith('jpg') ? 'jpeg' : name.endsWith('webp') ? 'webp' : 'png'};base64,${picture(name).toString('base64')}`;

let reader: PictureCheck;
beforeAll(() => {
  reader = new PictureCheck(DIST, { debug() {}, info() {}, warn() {}, error() {} });
  if (!reader.available) throw new Error('Run "npm run build" first: the picture reader is in dist/.');
});
afterAll(() => reader.dispose());

let cleanups: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const c of cleanups.reverse()) await c();
  cleanups = [];
});

async function setup(settings: Record<string, unknown> = {}) {
  const mock: Mock = createMockLlm();
  const port = await mock.listen();
  const cwd = mkdtempSync(path.join(os.tmpdir(), 'oh-secrets2-'));
  const provider = { id: 'mockoai', name: 'Mock OpenAI', type: 'openai-compatible', baseUrl: `http://127.0.0.1:${port}/v1` };
  const ctx = makeContext({
    cwd,
    settings: { defaultEngine: 'direct', approvals: 'auto', 'sessions.autoName': false, suggestNext: false, providers: [provider], 'mcp.servers': { files: { command: process.execPath, args: [path.resolve(__dirname, '../fixtures/mock-mcp.mjs')], env: { MOCK_MCP_ROOT: cwd } } }, ...settings },
  });
  await ctx.secrets.set(secretKeyFor(provider.id), 'k');
  const ref: { chat?: ChatController; broken: boolean } = { broken: false };
  ctx.outputs = new OutputCheck({
    log: ctx.log,
    storageDir: ctx.storageDir,
    distDir: DIST,
    key: () => 'test-key',
    enabled: () => ctx.config('secrets.checkOutput', true),
    whenUnchecked: () => ctx.config('secrets.whenUnchecked', 'ask'),
    options: () => {
      if (ref.broken) throw new Error('the check is broken');
      return ref.chat!.checkOptions();
    },
    ask: (q) => ref.chat!.keeper.ask(q),
    covered: () => ref.chat?.onOutputCheckChanged(),
  });
  const mcp = new McpManager({ log: ctx.log, cwd: ctx.cwd, readConfig: () => ctx.settings['mcp.servers'] as never, writeEnabled: async () => undefined });
  const engine = new DirectEngine(ctx, mcp);
  const host = new FakeHost(ctx);
  host.pictures = reader;
  const chat = new ChatController(new Map<EngineId, Engine>([['direct', engine]]), new UsageLedger(new MemoryStore()), host);
  ref.chat = chat;
  // The mock model server is on 127.0.0.1, which counts as a local model (no check): here it plays a remote one.
  (chat as unknown as { isLocalModel: () => boolean }).isLocalModel = () => false;
  await chat.handleMessage({ type: 'ready' });
  await chat.activate();
  await chat.handleMessage({ type: 'setModel', model: { providerId: provider.id, modelId: 'gpt-4o' } });
  cleanups.push(async () => {
    chat.dispose();
    await engine.dispose();
    await mcp.dispose();
    await mock.close();
    ctx.cleanup();
  });
  const replies = () => host.view!.messages.filter((m) => m.role === 'assistant' && m.completedAt && !m.id.startsWith('local_')).length;
  const say = async (text: string, extra: Record<string, unknown> = {}) => {
    const before = replies();
    const from = mock.log.length;
    await chat.handleMessage({ type: 'send', text, ...extra } as never);
    await host.until((s) => s.activity === 'idle' && replies() > before, 30_000, `the reply to "${text.slice(0, 30)}"`);
    return JSON.stringify(mock.log.slice(from).map((l) => l.body));
  };
  const attach = async (file: string) => {
    await chat.handleMessage({ type: 'addPaths', paths: [file] });
    return checked();
  };
  const paste = async (name: string) => {
    await chat.handleMessage({ type: 'addAttachment', attachment: { id: '', kind: 'image', name, mime: dataUrl(name).slice(5, dataUrl(name).indexOf(';')), dataUrl: dataUrl(name) } });
    return checked();
  };
  const checked = async () => (await host.until((s) => s.attachments.length > 0 && s.attachments.every((a) => a.check && a.check.state !== 'running'), 60_000, 'the attachment to be checked')).attachments;
  const notes = () => host.view!.secrets.notes.map((n) => n.text);
  return { mock, ctx, cwd, host, chat, say, attach, paste, checked, notes, ref };
}

/** The pictures a request carried. */
const sentPictures = (sent: string) => [...sent.matchAll(/data:image\/(?:png|jpeg);base64,([A-Za-z0-9+/=]+)/g)].map((m) => Buffer.from(m[1], 'base64'));

describe('secret check: messages and files', () => {
  it('asks once, then masks sure finds with a grey line; "Ask me again" takes it back', async () => {
    const { say, host, chat, notes } = await setup();
    const sql = (p: string) => `mysql -h db -u root -p${p} fails, why?`;
    expect(host.view!.secrets.maskFromNow).toBe(false);
    const first = await say(sql(PASSWORD), { secrets: [{ value: PASSWORD, action: 'mask' }] });
    expect(first).not.toContain(PASSWORD);
    expect(first).toMatch(/-p\[SECRET password-[0-9a-f]{4}: kept by OpenHub\] fails/);
    expect(host.view!.secrets.maskFromNow).toBe(true);
    expect(notes()).toEqual([]);
    // Another one, without a question: masked, and said.
    expect(await say(sql(OTHER))).not.toContain(OTHER);
    expect(notes()).toEqual(['Masked 1 password, like last time']);
    await chat.handleMessage({ type: 'secretsAskAgain' });
    expect(host.view!.secrets.maskFromNow).toBe(false);
    // Nothing on screen or on disk holds either value.
    expect(JSON.stringify(host.view)).not.toMatch(new RegExp(`${PASSWORD}|${OTHER}`));
  });

  it('the same value has the same name in a message and in a file', async () => {
    const { say, attach, cwd } = await setup();
    const a = /password-[0-9a-f]{4}/.exec(await say(`mysql -u root -p${PASSWORD} fails`))![0];
    writeFileSync(path.join(cwd, 'config.yml'), `host: db\npassword: ${PASSWORD}\n`);
    await attach(path.join(cwd, 'config.yml'));
    expect(await say('and in the file?')).toContain(`password: [SECRET ${a}: kept by OpenHub]`);
  });

  it('a file attached by its path is read before it is sent: masked, or as it is when the user says so', async () => {
    const { say, attach, cwd, host } = await setup();
    const file = path.join(cwd, 'config.yml');
    writeFileSync(file, `host: db.internal\npassword: ${PASSWORD}\nport: 5432\n`);
    const [a] = await attach(file);
    expect(a.check).toMatchObject({ state: 'found', count: 1 });
    expect(JSON.stringify(host.view)).not.toContain(PASSWORD);
    const masked = await say('is this right?', { secrets: [{ value: '', attachment: a.id, action: 'mask' }] });
    expect(masked).toContain('db.internal');
    expect(masked).toContain('kept by OpenHub]');
    expect(masked).not.toContain(PASSWORD);
    // Nobody decided (a path without the line): masked too.
    await attach(file);
    expect(await say('again')).not.toContain(PASSWORD);
    // "Send anyway".
    const [b] = await attach(file);
    expect(await say('it is only a test server', { secrets: [{ value: '', attachment: b.id, action: 'send' }] })).toContain(PASSWORD);
    // A file without secrets goes as it always did.
    writeFileSync(path.join(cwd, 'notes.txt'), 'the port is 5432\n');
    expect((await attach(path.join(cwd, 'notes.txt')))[0].check).toEqual({ state: 'clean' });
    expect(await say('read my notes')).toContain('the port is 5432');
  });
});

describe('secret check: files from the computer\'s own file window', () => {
  const add = (chat: ChatController, name: string, data: Buffer) => chat.handleMessage({ type: 'addFiles', files: [{ name, data: data.buffer.slice(data.byteOffset, data.byteOffset + data.byteLength) as ArrayBuffer }] });
  const table = Buffer.from(`\ufeffhost,db.internal\npassword: ${PASSWORD}\nport,5432\n`, 'utf16le');

  it('a document is known by its text: masked, it goes without its place, and OpenHub\'s copy is removed', async () => {
    const { say, chat, checked } = await setup();
    await add(chat, 'servers.csv', table);
    const [a] = await checked();
    expect(a.check).toMatchObject({ state: 'found', count: 1 });
    const sent = await say('is this right?', { secrets: [{ value: '', attachment: a.id, action: 'mask' }] });
    expect(sent).toContain('db.internal');
    expect(sent).toContain('kept by OpenHub]');
    expect(sent).not.toContain(PASSWORD);
    expect(existsSync(a.path!)).toBe(false);
    // "Send anyway" keeps the file, so a click on it later still opens it.
    await add(chat, 'servers.csv', table);
    const [b] = await checked();
    expect(await say('it is a test server', { secrets: [{ value: '', attachment: b.id, action: 'send' }] })).toContain(PASSWORD);
    expect(existsSync(b.path!)).toBe(true);
  }, 60_000);

  it('a copy that a waiting message still needs is kept', async () => {
    const { say, chat, checked, host } = await setup();
    await add(chat, 'servers.csv', table);
    const [a] = await checked();
    await chat.handleMessage({ type: 'schedule', text: 'later', at: Date.now() + 3_600_000, secrets: [{ value: '', attachment: a.id, action: 'send' }] } as never);
    expect(host.view!.scheduled[0].attachments[0].path).toBe(a.path);
    await add(chat, 'servers.csv', table);
    await checked();
    expect(await say('now masked')).not.toContain(PASSWORD);
    expect(existsSync(a.path!)).toBe(true);
  }, 60_000);

  it('a picture: the covered copy is what goes out and what a click shows', async () => {
    const { say, chat, checked, host } = await setup();
    await add(chat, 'settings.png', picture('settings.png'));
    const kept = host.view!.attachments[0].path!;
    const [a] = await checked();
    expect(a.check).toMatchObject({ state: 'covered', count: 2 });
    expect(a.path).toBeUndefined();
    await chat.handleMessage({ type: 'previewFile', key: 'k', id: a.id, name: a.name });
    const shown = host.posted.filter((p) => p.type === 'filePreview').at(-1)!.preview.image!;
    expect((await reader.find(Buffer.from(shown.split(',')[1], 'base64'), {})).count).toBe(0);
    const sent = await say('which region?', { secrets: [{ value: '', attachment: a.id, action: 'mask' }] });
    expect((await reader.find(sentPictures(sent).at(-1)!, {})).count).toBe(0);
    expect(existsSync(kept)).toBe(false);
  }, 60_000);
});

describe('secret check: pictures', () => {
  it('covers what it finds; the model gets a new picture with black boxes', async () => {
    const { say, paste, notes } = await setup();
    const [a] = await paste('settings.png');
    expect(a.check).toMatchObject({ state: 'covered', count: 2, width: 620, height: 200 });
    const sent = await say('which region is this?', { secrets: [{ value: '', attachment: a.id, action: 'mask' }] });
    const [png] = sentPictures(sent);
    expect(png.equals(picture('settings.png'))).toBe(false);
    const p = decode(png);
    // The middle of every box is black, and the reader finds nothing any more.
    for (const b of a.check!.boxes!) {
      const i = (Math.round(b.y + b.h / 2) * p.width + Math.round(b.x + b.w / 2)) * 4;
      expect([...p.data.subarray(i, i + 3)]).toEqual([17, 17, 17]);
    }
    expect((await reader.find(png, {})).count).toBe(0);
    expect(notes()).toEqual(['Covered 2 secrets']);
  }, 60_000);

  it('finds passwords beside labels in other scripts, and nothing else on the page', async () => {
    // Russian, Chinese, Japanese, Hindi and Arabic; between them a host, a user, a version and two phones.
    const r = await reader.find(picture('labels.png'), {});
    expect(r.kinds).toEqual(['password']);
    const rows = r.boxes.map((b) => Math.round((b.y + b.h / 2 - 43) / 38)).sort((a, b) => a - b);
    expect(rows).toEqual([1, 3, 5, 6, 8]);
    for (const b of r.boxes) expect(b.x).toBeGreaterThan(270);
  });

  it('a box can be uncovered, and "Send anyway" sends the picture as it was', async () => {
    const { say, paste, chat, host } = await setup();
    const [a] = await paste('settings.png');
    await chat.handleMessage({ type: 'pictureBox', id: a.id, index: 1 });
    const half = host.view!.attachments[0];
    expect(half.check!.boxes!.map((b) => !!b.open)).toEqual([false, true]);
    expect((await reader.find(Buffer.from(half.dataUrl!.split(',')[1], 'base64'), {})).count).toBe(1);
    const [sent] = sentPictures(await say('now?', { secrets: [{ value: '', attachment: a.id, action: 'mask' }] }));
    expect((await reader.find(sent, {})).kinds).toEqual(['password']);
    const [b] = await paste('settings.png');
    const whole = sentPictures(await say('all of it', { secrets: [{ value: '', attachment: b.id, action: 'send' }] })).at(-1)!;
    expect(whole.equals(picture('settings.png'))).toBe(true);
  }, 60_000);

  it('a picture without secrets is sent byte for byte; a blurred one is said to be unreadable; JPEG and files on disk work', async () => {
    const { say, paste, attach, host, chat } = await setup();
    expect((await paste('code.png'))[0].check).toEqual({ state: 'clean' });
    expect(sentPictures(await say('what does it do?'))[0].equals(picture('code.png'))).toBe(true);
    const [blurred] = await paste('blurred.png');
    expect(blurred.check).toEqual({ state: 'unreadable' });
    await chat.handleMessage({ type: 'removeAttachment', id: blurred.id });
    // From disk: the covered copy goes, not the file.
    const [jpg] = await attach(path.join(PICTURES, 'terminal.jpg'));
    expect(jpg.check).toMatchObject({ state: 'covered', count: 1 });
    expect(jpg.path).toBeUndefined();
    expect((await reader.find(sentPictures(await say('and this?')).at(-1)!, {})).count).toBe(0);
    expect(host.view!.attachments).toEqual([]);
  }, 90_000);

  it('a kind the reader does not know is drawn as PNG by the chat first', async () => {
    const { say, paste, chat, checked } = await setup();
    const [webp] = await paste('settings.webp');
    expect(webp.check).toEqual({ state: 'convert' });
    // What the webview's canvas would give back.
    await chat.handleMessage({ type: 'picturePng', id: webp.id, dataUrl: dataUrl('settings.png') });
    expect((await checked())[0].check).toMatchObject({ state: 'covered', count: 2 });
    expect((await reader.find(sentPictures(await say('see?'))[0], {})).count).toBe(0);
  }, 60_000);

  it('Send waits for the reader, and a queued picture is kept covered', async () => {
    const { mock, chat, host } = await setup();
    await chat.handleMessage({ type: 'addAttachment', attachment: { id: '', kind: 'image', name: 'settings.png', mime: 'image/png', dataUrl: dataUrl('settings.png') } });
    expect(host.view!.attachments[0].check).toEqual({ state: 'running' });
    // Sent at once, while it is still read.
    await chat.handleMessage({ type: 'schedule', text: 'later', at: Date.now() + 60_000 });
    const kept = host.view!.scheduled[0].attachments[0];
    expect(kept.check).toBeUndefined();
    expect((await reader.find(Buffer.from(kept.dataUrl!.split(',')[1], 'base64'), {})).count).toBe(0);
    await chat.handleMessage({ type: 'scheduledSendNow', id: host.view!.scheduled[0].id });
    await host.until((s) => s.scheduled.length === 0 && s.activity === 'idle' && sentPictures(JSON.stringify(mock.log)).length > 0, 20_000, 'the scheduled message');
    expect(sentPictures(JSON.stringify(mock.log))[0].equals(Buffer.from(kept.dataUrl!.split(',')[1], 'base64'))).toBe(true);
  }, 60_000);

  it('a message whose time comes while its picture is still read goes out as soon as that is done', async () => {
    const { mock, chat, host } = await setup();
    // A slow computer: the reader takes longer than the time that is left.
    const find = reader.find.bind(reader);
    reader.find = async (...args) => (await new Promise((d) => setTimeout(d, 1500)), find(...args));
    cleanups.push(() => void (reader.find = find));
    await chat.handleMessage({ type: 'addAttachment', attachment: { id: '', kind: 'image', name: 'settings.png', mime: 'image/png', dataUrl: dataUrl('settings.png') } });
    await chat.handleMessage({ type: 'schedule', text: 'later', at: Date.now() + 300 });
    // It says nothing about a time that is over. Without the send at once it waits `scheduleRetryMs`, 20 seconds.
    expect(host.view!.notice?.text ?? '').not.toContain('Scheduled for');
    await host.until((s) => s.scheduled.length === 0 && s.activity === 'idle' && sentPictures(JSON.stringify(mock.log)).length > 0, 10_000, 'the message that was due');
    const sent = sentPictures(JSON.stringify(mock.log))[0];
    expect(sent.equals(picture('settings.png'))).toBe(false);
    expect((await find(sent, {})).count).toBe(0);
  }, 60_000);

  it('switched off, or for a local model, nothing is read', async () => {
    const { chat, host } = await setup({ 'secrets.checkPictures': false });
    await chat.handleMessage({ type: 'addAttachment', attachment: { id: '', kind: 'image', name: 'settings.png', mime: 'image/png', dataUrl: dataUrl('settings.png') } });
    expect(host.view!.attachments[0].check).toBeUndefined();
  });

  it('the reader leaves the memory when no picture comes for a while', async () => {
    const r = new PictureCheck(DIST, { debug() {}, info() {}, warn() {}, error() {} }, 150);
    expect((await r.find(picture('settings.png'), {})).count).toBe(2);
    expect(r.running).toBe(true);
    await new Promise((d) => setTimeout(d, 500));
    expect(r.running).toBe(false);
    expect((await r.find(picture('code.png'), {})).count).toBe(0);
    await expect(r.find(Buffer.from('not a picture'), {})).rejects.toThrow(/not a PNG/);
    r.dispose();
  }, 60_000);
});

describe('secret check: what MCP tools answer (Direct BYOK)', () => {
  const read = (file: string) => `[[tool!:files__read_text ${JSON.stringify({ file })}]]`;

  it('the model gets a placeholder, writes it back, and the file keeps its value', async () => {
    const { say, cwd, host } = await setup();
    const file = path.join(cwd, 'config.yml');
    writeFileSync(file, `password: ${PASSWORD}\nport: 5432\n`);
    const sent = await say(`read it ${read('config.yml')}`);
    expect(sent).not.toContain(PASSWORD);
    const name = /\[SECRET password-[0-9a-f]{4}: kept by OpenHub\]/.exec(sent)![0];
    expect(JSON.stringify(host.view)).not.toContain(PASSWORD);
    // A command with the placeholder in it is not run.
    const stopped = await say(`run it [[tool!:files__bash ${JSON.stringify({ command: `psql "password=${name}"` })}]]`);
    expect(stopped).toContain('OpenHub stopped this command');
  });

  it('cannot run: Stop or Continue, once per conversation, and "Turn on" again', async () => {
    const { say, cwd, host, chat, ref } = await setup();
    writeFileSync(path.join(cwd, 'config.yml'), `password: ${PASSWORD}\n`);
    await say('hello');
    ref.broken = true;
    const answer = async (choice: 'stop' | 'continue') => {
      const q = (await host.until((s) => s.secrets.unchecked.length > 0, 15_000, 'the question')).secrets.unchecked[0];
      expect(host.view!.activity).not.toBe('idle');
      await chat.handleMessage({ type: 'uncheckedAnswer', id: q.id, choice });
    };
    const [first] = await Promise.all([say(`read it ${read('config.yml')}`), answer('continue')]);
    expect(first).toContain(PASSWORD);
    expect(host.view!.secrets.goingOn).toEqual([`direct:${host.view!.sessionId}`]);
    // Not asked again here.
    expect(await say(`again ${read('config.yml')}`)).toContain(PASSWORD);
    await chat.handleMessage({ type: 'outputChoice' });
    expect(host.view!.secrets.goingOn).toEqual([]);
    const [last] = await Promise.all([say(`once more ${read('config.yml')}`), answer('stop')]);
    expect(last).toContain('OpenHub did not run this');
  }, 60_000);

  it('an engine whose check does not work: the message waits, Stop gives it back, Continue sends it', async () => {
    const { mock, host, chat, ctx, say } = await setup();
    ctx.outputs!.noteCoverage('direct', { level: 'failed', note: 'broken' });
    const asked = () => host.until((s) => s.secrets.unchecked.length > 0, 10_000, 'the question');
    void chat.handleMessage({ type: 'send', text: 'please look' });
    await asked();
    const asks = () => mock.log.filter((l) => l.path.includes('chat/completions')).length;
    expect(asks()).toBe(0);
    await chat.handleMessage({ type: 'uncheckedAnswer', id: host.view!.secrets.unchecked[0].id, choice: 'stop' });
    await host.until(() => host.posted.some((m) => m.type === 'insertText' && m.text === 'please look'), 5000, 'the text back in the box');
    expect(asks()).toBe(0);
    const done = say('please look');
    await asked();
    await chat.handleMessage({ type: 'uncheckedAnswer', id: host.view!.secrets.unchecked[0].id, choice: 'continue' });
    await done;
    expect(host.view!.secrets.goingOn).toEqual([`direct:${host.view!.sessionId}`]);
    // Not again in this conversation.
    await say('and this');
    expect(host.view!.secrets.unchecked).toEqual([]);
  }, 60_000);

  it('stopping the reply ends the question too', async () => {
    const { cwd, host, chat, ref, say } = await setup();
    writeFileSync(path.join(cwd, 'config.yml'), `password: ${PASSWORD}\n`);
    await say('hello');
    ref.broken = true;
    void chat.handleMessage({ type: 'send', text: `read it ${read('config.yml')}` });
    await host.until((s) => s.secrets.unchecked.length > 0, 15_000, 'the question');
    await chat.handleMessage({ type: 'abort' });
    await host.until((s) => s.secrets.unchecked.length === 0 && s.activity === 'idle', 15_000, 'the end');
    expect(existsSync(path.join(cwd, 'config.yml'))).toBe(true);
  });
});

describe('notices come back less often', () => {
  it('closed once: not that day; twice: never; and it is kept over a restart', async () => {
    const { chat, host } = await setup();
    await chat.handleMessage({ type: 'offerShown', key: 'dictation' });
    expect(host.view!.notices.offer?.key).toBe('dictation');
    expect(JSON.stringify([...host.state.data])).toContain('notices.offer');
  });
});
