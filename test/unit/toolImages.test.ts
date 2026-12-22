import { mkdirSync, mkdtempSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_TOOL_IMAGE_BYTES, codexGeneratedImages, sniffImage, toolImages } from '../../src/core/toolImages';
import { UsageLedger } from '../../src/core/usageLedger';
import { mapPart } from '../../src/engines/opencode/mapping';
import type { OcPart } from '../../src/engines/opencode/mapping';
import { mapV2Tool } from '../../src/engines/opencode/mappingV2';
import { ClaudeStreamTranslator } from '../../src/engines/cli/claudeStream';
import { readClaudeSession } from '../../src/engines/cli/cliHistory';
import { CodexStreamTranslator } from '../../src/engines/cli/codexStream';
import type { ToolPart } from '../../src/shared/types';

const PNG = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
let dir: string;
beforeEach(() => {
  dir = mkdtempSync(path.join(os.tmpdir(), 'oh-img-'));
  toolImages.configure(dir);
});
afterEach(() => {
  toolImages.configure(undefined);
  rmSync(dir, { recursive: true, force: true });
});

describe('pictures from tools', () => {
  it('keeps the bytes in a file and hands them out by id', () => {
    const kept = toolImages.fromContent([{ type: 'text', text: 'x' }, { type: 'image', data: PNG, mimeType: 'image/png' }, { type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }]);
    // The same picture twice is one picture.
    expect(kept).toHaveLength(1);
    expect(kept![0]).toMatchObject({ mime: 'image/png', bytes: Buffer.from(PNG, 'base64').length });
    expect(toolImages.dataUrl(kept![0].id)).toBe(`data:image/png;base64,${PNG}`);
  });

  it('takes nothing but pictures, and never a web address', () => {
    const none = (c: unknown) => expect(toolImages.fromContent(c)).toBeUndefined();
    none('text');
    none([{ type: 'image', data: 'https://evil.example/a.png' }]);
    none([{ type: 'image', source: { type: 'url', url: 'https://evil.example/a.png' } }]);
    none([{ type: 'file', url: 'https://evil.example/a.png' }, { type: 'file', uri: 'file:///etc/passwd' }]);
    none([{ type: 'image', data: Buffer.from('<svg onload="x()"/>').toString('base64'), mimeType: 'image/png' }]);
    none([{ type: 'image', data: Buffer.concat([Buffer.from(PNG, 'base64'), Buffer.alloc(MAX_TOOL_IMAGE_BYTES)]).toString('base64') }]);
    none([null, 3, { type: 'image' }]);
    expect(sniffImage(Buffer.from('GIF89a'))).toBe('image/gif');
  });

  it('reads only its own files', () => {
    for (const id of ['../secrets.json', '/etc/passwd', '', undefined, 5, `${'a'.repeat(40)}.png`, `${'a'.repeat(40)}.png/../x`]) expect(toolImages.read(id)).toBeUndefined();
  });

  it('removes old ones', () => {
    const id = toolImages.keepBase64(PNG)!.id;
    const old = new Date(Date.now() - 90 * 86_400_000);
    utimesSync(path.join(dir, 'tool-images', id), old, old);
    toolImages.configure(dir);
    expect(readdirSync(path.join(dir, 'tool-images'))).toEqual([]);
  });

  it('opencode 1 and 2: pictures attached to a finished tool call', () => {
    const part = { id: 'p', sessionID: 's', messageID: 'm', type: 'tool', tool: 'read', state: { status: 'completed', output: 'ok', attachments: [{ mime: 'image/png', url: `data:image/png;base64,${PNG}` }] } } as OcPart;
    expect((mapPart(part) as ToolPart).images).toHaveLength(1);
    expect((mapPart({ ...part, state: { status: 'completed', output: 'ok' } }) as ToolPart).images).toBeUndefined();
    expect(mapV2Tool('m', { id: 't', name: 'read', state: { status: 'completed', content: [{ type: 'file', uri: `data:image/png;base64,${PNG}` }] } }).images).toHaveLength(1);
  });

  it('Claude Code: pictures in a tool result, live and read from its own transcript', async () => {
    const seen: Record<string, unknown>[] = [];
    const sink = { tool: (_: string, p: Record<string, unknown>) => seen.push(p), hasTool: () => true } as unknown as ConstructorParameters<typeof ClaudeStreamTranslator>[0];
    const content = [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'image', source: { type: 'base64', media_type: 'image/png', data: PNG } }] }];
    new ClaudeStreamTranslator(sink).handle({ type: 'user', message: { content } });
    expect(seen.at(-1)).toMatchObject({ status: 'completed', output: '[image]', images: [{ mime: 'image/png' }] });

    const file = path.join(dir, 's.jsonl');
    const line = (type: string, message: unknown) => JSON.stringify({ type, uuid: 'u', timestamp: '2026-12-21T10:00:00Z', message });
    writeFileSync(file, [line('user', { role: 'user', content: 'look' }), line('assistant', { role: 'assistant', content: [{ type: 'tool_use', id: 't', name: 'Read', input: {} }] }), line('user', { role: 'user', content })].join('\n') + '\n');
    const { messages } = await readClaudeSession(file, 's');
    expect((messages[1].parts[0] as ToolPart).images).toHaveLength(1);
  });

  it('Codex: pictures of MCP tools, and the ones it wrote for this thread in this turn', () => {
    const seen: Record<string, unknown>[] = [];
    const sink = { tool: (_: string, p: Record<string, unknown>) => seen.push(p) } as unknown as ConstructorParameters<typeof CodexStreamTranslator>[0];
    new CodexStreamTranslator(sink).handle({ type: 'item.completed', item: { id: 'i', type: 'mcp_tool_call', server: 's', tool: 't', status: 'completed', result: { content: [{ type: 'image', data: PNG }] } } });
    expect(seen[0].images).toHaveLength(1);

    const made = path.join(dir, 'home', 'generated_images', 'thread-1');
    mkdirSync(made, { recursive: true });
    writeFileSync(path.join(made, 'old.png'), Buffer.from(PNG, 'base64'));
    utimesSync(path.join(made, 'old.png'), new Date(1000), new Date(1000));
    const home = path.join(dir, 'home');
    expect(codexGeneratedImages(home, 'thread-1', Date.now() - 5000)).toEqual([]);
    writeFileSync(path.join(made, 'new.png'), Buffer.from(PNG, 'base64'));
    expect(codexGeneratedImages(home, 'thread-1', Date.now() - 5000)).toHaveLength(1);
    expect(codexGeneratedImages(home, 'other', 0)).toEqual([]);
    expect(codexGeneratedImages(home, '../generated_images/thread-1', 0)).toEqual([]);
  });
});

describe("OpenHub's own requests in the ledger", () => {
  const usage = (input: number) => ({ input, output: 1, reasoning: 0, cacheRead: 0, cacheWrite: 0, cost: 0 });
  it('are told apart by their ids, also in totals saved by earlier versions', () => {
    const saved = { version: 1, since: 1, models: {}, days: {}, pruned: [], sessions: { 'codex|s': { t: 'T', at: 1, m: { msg_1: ['codex|codex|x', 100, 5, 0, 0, 0, 0], title_s: ['codex|codex|x', 7, 1, 0, 0, 0, 0] } } } };
    const ledger = new UsageLedger({ get: <T>() => structuredClone(saved) as T, update: () => undefined });
    const model = { providerId: 'codex', modelId: 'x' };
    ledger.record({ engine: 'codex', sessionId: 's', messageId: 'aside_1', model, usage: usage(10) });
    ledger.record({ engine: 'codex', sessionId: 's', messageId: 'next_1', model, usage: usage(20) });
    ledger.record({ engine: 'codex', sessionId: 's', messageId: 'compare_r_a', model, usage: usage(30) });
    ledger.record({ engine: 'codex', sessionId: 's', messageId: 'opinion_1', model, usage: usage(40) });
    const s = ledger.sessionUsage('codex', 's')!;
    expect(s.own).toMatchObject({ names: 1, suggestions: 1, asides: 1, comparisons: 1, opinions: 1, usage: { input: 107, output: 5 } });
    expect(s.usage.input).toBe(207);
    expect(s.messages).toBe(6);
  });
  it('are left out when there are none', () => {
    const ledger = new UsageLedger({ get: () => undefined, update: () => undefined });
    ledger.record({ engine: 'codex', sessionId: 's', messageId: 'msg_1', model: { providerId: 'codex', modelId: 'x' }, usage: usage(1) });
    expect(ledger.sessionUsage('codex', 's')).not.toHaveProperty('own');
  });
});
