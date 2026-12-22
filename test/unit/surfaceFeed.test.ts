import { mkdtempSync, rmSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { UsageLedger } from '../../src/core/usageLedger';
import { applyPatch, onlyChanged, slimPatch } from '../../src/shared/patch';
import type { HostToWebview, ViewState } from '../../src/shared/protocol';
import type { EngineId } from '../../src/shared/types';
import { ChatController } from '../../src/ui/controller';
import { SurfaceFeed } from '../../src/ui/surfaceFeed';
import { MemoryStore, makeContext } from '../helpers/context';
import { FakeHost } from '../helpers/fakeHost';
import { SlowEngine } from '../helpers/slowEngine';

const undo: (() => void)[] = [];
afterEach(() => undo.splice(0).reverse().forEach((f) => f()));

const delta: HostToWebview = { type: 'event', event: { type: 'part.delta', sessionId: 's', messageId: 'm', partId: 'p', delta: 'word' } };
const messages: HostToWebview = { type: 'patch', patch: { messages: [], activity: 'idle' } };

describe('what each place that shows the chat is sent', () => {
  it('a hidden chat gets no words, the rest at once, and the whole state when it is shown again', () => {
    const feed = new SurfaceFeed<object>();
    const side = {};
    const tab = {};
    feed.add(side, 'chat');
    feed.add(tab, 'chat');
    expect(feed.route(side, delta)).toBe(delta);
    expect(feed.setVisible(side, false)).toBe(false);
    expect(feed.route(side, delta)).toBeUndefined();
    expect(feed.route(tab, delta)).toBe(delta);
    expect(feed.route(side, messages)).toEqual({ type: 'patch', patch: { activity: 'idle' } });
    expect(feed.route(side, { type: 'focusInput' })).toEqual({ type: 'focusInput' });
    expect(feed.setVisible(side, true)).toBe(true);
    expect(feed.route(side, delta)).toBe(delta);
    // Nothing missed: nothing to send again.
    feed.setVisible(side, false);
    expect(feed.setVisible(side, true)).toBe(false);
  });

  it('the plan\'s tab gets the plan, never the conversation', () => {
    const feed = new SurfaceFeed<object>();
    const plan = {};
    feed.add(plan, 'plan');
    expect(feed.route(plan, delta)).toBeUndefined();
    expect(feed.route(plan, { type: 'patch', patch: { messages: [] } })).toBeUndefined();
    expect(feed.route(plan, { type: 'patch', patch: { plan: undefined } })).toBeDefined();
    const state = { messages: [{ id: 'm' }], plan: { text: 'x' } } as unknown as ViewState;
    expect(feed.route(plan, { type: 'state', state })).toMatchObject({ state: { messages: [], plan: { text: 'x' } } });
  });
});

describe('patches without what the view has already', () => {
  const image = { id: 'a', kind: 'image' as const, name: 'a.png', mime: 'image/png', dataUrl: 'data:image/png;base64,AAAA' };
  const catalog = [{ id: 'x' }];
  const state = { attachments: [image], agentSetup: { offer: false, catalog }, providers: [{ id: 'p', models: [] }], agents: [], commands: [], mcp: [], recentModels: [] } as unknown as ViewState;

  it('unchanged model lists are not sent; changed ones are', () => {
    expect(onlyChanged(state, { providers: [{ id: 'p', models: [] }] as never, loading: false })).toEqual({ loading: false });
    expect(onlyChanged(state, { providers: [{ id: 'q', models: [] }] as never })).toHaveProperty('providers');
    expect(onlyChanged(state, { providers: [] })).toEqual({ providers: [] });
  });

  it('the setup catalog and attachments that were there travel once, and arrive whole', () => {
    const b = { ...image, id: 'b' };
    const patch = { attachments: [b, image], agentSetup: { offer: true, catalog } } as unknown as Partial<ViewState>;
    const wire = JSON.parse(JSON.stringify(slimPatch(state, patch))) as Partial<ViewState>;
    expect(JSON.stringify(wire)).not.toContain('"x"');
    expect(JSON.stringify(wire).match(/base64/g)).toHaveLength(1);
    expect(applyPatch(state, wire)).toMatchObject({ attachments: [b, image], agentSetup: { offer: true, catalog } });
    // Taken off: gone on the other side too.
    expect(applyPatch(state, slimPatch(state, { attachments: [] })).attachments).toEqual([]);
  });
});

describe('a running ! command', () => {
  it('sends its card, not the whole conversation, and the view shows the same', async () => {
    const cwd = mkdtempSync(path.join(os.tmpdir(), 'ochub-shell-'));
    undo.push(() => rmSync(cwd, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
    const ctx = makeContext({ cwd, settings: { defaultEngine: 'direct', 'sessions.autoName': false, suggestNext: false } });
    undo.push(() => ctx.cleanup());
    const host = new FakeHost(ctx);
    const engine = new SlowEngine(ctx, 'direct', false);
    const controller = new ChatController(new Map<EngineId, SlowEngine>([['direct', engine]]), new UsageLedger(new MemoryStore()), host);
    undo.push(() => controller.dispose());
    await controller.handleMessage({ type: 'ready' });
    await controller.activate();
    await controller.handleMessage({ type: 'send', text: 'hi' });
    await host.until((v) => v.activity === 'idle' && v.messages.length === 2, 10_000, 'reply');
    const from = host.posted.length;
    await controller.handleMessage({ type: 'send', text: `!node -e "let i=0;const t=setInterval(()=>{console.log('line',++i);if(i===5)clearInterval(t)},250)"` });
    const v = await host.until((x) => x.messages.at(-1)?.shell?.status === 'done', 20_000, 'the command');
    expect(v.messages.at(-1)!.shell!.preview.map((l) => l.text)).toContain('line 5');
    const lists = host.posted.slice(from).filter((m) => m.type === 'patch' && 'messages' in m.patch);
    // One adds the card; its updates are events.
    expect(lists).toHaveLength(1);
    expect(host.view!.messages).toEqual(controller.viewState.messages);
  });
});
