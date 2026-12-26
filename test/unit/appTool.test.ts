import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { SETTING_LEVELS, labelOf, levelOf, moreCareful, readValue, settingsOf } from '../../src/shared/appSettings';
import type { AppView, SettingInfos } from '../../src/shared/appSettings';
import type { LessonView } from '../../src/shared/lessons';
import { AppTool } from '../../src/ui/appTool';
import type { Lessons } from '../../src/ui/lessons';

const infos: SettingInfos = settingsOf(JSON.parse(readFileSync('package.json', 'utf8')));
const keys = Object.keys(infos);

describe('what an agent may change', () => {
  it('knows every setting there is, and none that is not', () => {
    // A new setting has to be thought about: does it touch safety, money or data?
    const unknown = keys.filter((k) => !Object.keys(SETTING_LEVELS).some((s) => k === s || k.startsWith(s.endsWith('.') ? s : `${s}.`)));
    expect(unknown).toEqual([]);
    const left = Object.keys(SETTING_LEVELS).filter((s) => !keys.some((k) => k === s || k.startsWith(s.endsWith('.') ? s : `${s}.`)));
    expect(left).toEqual([]);
    expect(levelOf('somethingNew')).toBe('open');
  });
  it('asks about every safeguard, and never hands over keys, addresses or programs', () => {
    for (const k of ['secrets.check', 'secrets.checkOutput', 'secrets.ignore', 'approvals', 'claudeCode.permissionMode', 'codex.sandbox', 'environment.clean', 'protectedFiles.enabled', 'protectedFiles.patterns', 'commandGuard.enabled', 'git.secretCheckBeforePush', 'budget.monthly', 'sessions.keepDays', 'systemPrompt', 'goal.check', 'lessons.sync', 'agentHelpers.checkWork']) expect(levelOf(k), k).toBe('ask');
    for (const k of ['providers', 'mcp.servers', 'opencode.path', 'opencode.serverUrl', 'opencode.serverPassword', 'claudeCode.path', 'codex.path', 'agentTools.chromePath', 'dictation.byok.baseUrl']) expect(levelOf(k), k).toBe('open');
    for (const k of ['notifications.sound', 'avatar.moves', 'agentHelpers.circles', 'chat.zoom', 'defaultEngine']) expect(levelOf(k), k).toBe('now');
    expect([moreCareful('approvals', 'auto', 'ask'), moreCareful('approvals', 'ask', 'auto'), moreCareful('codex.sandbox', 'danger-full-access', 'workspace-write'), moreCareful('budget.monthly', 1, 2)]).toEqual([true, false, true, false]);
  });
  it('takes only values a setting can have', () => {
    expect(readValue('notifications.sound', infos['notifications.sound'], 'On')).toBe(true);
    expect(readValue('avatar.moves', infos['avatar.moves'], 'SUBTLE')).toBe('subtle');
    expect(readValue('budget.warnAt', infos['budget.warnAt'], '[50, 90]')).toEqual([50, 90]);
    expect(readValue('claudeCode.models', infos['claudeCode.models'], 'a, b')).toEqual(['a', 'b']);
    for (const [k, v] of [['notifications.sound', 'loud'], ['avatar.moves', 'wild'], ['chat.zoom', 'big'], ['chat.zoom', ''], ['chat.zoom', '900'], ['budget.warnAt', 'x'], ['mcp.servers', '{}']]) expect(() => readValue(k, infos[k], v), `${k}=${v}`).toThrow();
    expect([labelOf('notifications.sound'), labelOf('codex.sandbox')]).toEqual(['Notifications: sound', 'Codex: sandbox']);
  });
});

describe('asking the agent', () => {
  const mem = (id: string, text: string): LessonView => ({ id, text, all: false, from: 'said', at: 1, always: true });
  function setup(values: Record<string, unknown> = {}) {
    let view: AppView = {};
    const written: [string, unknown][] = [];
    const s = { list: [mem('1', 'Use pnpm, never npm'), mem('2', 'Dates are stored in UTC')], forgotten: [] as string[], opened: [] as string[], written, values, asks: 0 };
    const lessons = { refresh: async () => undefined, find: (w: string) => (w ? s.list.filter((l) => l.text.toLowerCase().includes(w.toLowerCase())) : s.list), forget: async (ids: string[]) => void s.forgotten.push(...ids), remember: async () => 'offered' } as unknown as Lessons;
    const tool = new AppTool({
      log: { info: () => undefined, warn: () => undefined, error: () => undefined } as never,
      lessons: () => lessons,
      settings: () => infos,
      config: (k, f) => (k in values ? (values[k] as typeof f) : f),
      updateConfig: async (k, v) => {
        written.push([k, v]);
        if (v === undefined) delete values[k];
        else values[k] = v;
      },
      setApprovals: async (m) => void (values.approvals = m),
      view: () => view,
      show: (v) => void (view = v),
      open: () => ({ engine: 'codex', sessionId: 's' }),
      masked: async (t) => t.replace(/sk-\w+/, '[secret]'),
      chat: { model: () => 'Sonnet', setModel: async (n) => n, effort: () => 'High', setEffort: async (l) => l },
      openPanel: (n) => void s.opened.push(n),
      openSetting: (k) => void s.opened.push(k),
      attention: () => void s.asks++,
    });
    const stop = new AbortController();
    const call = (action: string, what?: string, value?: string) => tool.call({ engine: 'codex' }, { action, what, value }, stop.signal);
    const click = async (yes: boolean) => {
      await expect.poll(() => view.ask).toBeTruthy();
      await tool.handle({ kind: yes ? 'appYes' : 'appNo', id: view.ask!.id });
    };
    return { ...s, s, tool, call, click, stop, view: () => view };
  }

  it('changes small things at once, together with one Undo', async () => {
    const s = setup({ 'avatar.moves': 'subtle' });
    expect((await s.call('set', 'notification sound', 'on')).isError).toBe(false);
    await s.call('set', 'avatar.moves', 'off');
    await s.call('set', 'opencodeHub.avatar.moves', 'all');
    expect(s.values).toEqual({ 'notifications.sound': true, 'avatar.moves': 'all' });
    expect(s.view().done?.changes.map((c) => [c.label, c.from, c.to])).toEqual([['Notifications: sound', false, true], ['Avatar: moves', 'subtle', 'all']]);
    await s.tool.handle({ kind: 'appUndo' });
    // Back to how it was: a default is a default again, not a written value.
    expect(s.values).toEqual({ 'avatar.moves': 'subtle' });
    expect(s.asks).toBe(0);
  });
  it('waits for a click before it lowers a safeguard, and takes no as the last word of that reply', async () => {
    const s = setup();
    const asked = s.call('set', 'approvals', 'auto');
    await expect.poll(() => s.view().ask?.title).toBe('Turn on Auto mode?');
    expect(s.values).toEqual({});
    await s.click(false);
    expect(await asked).toMatchObject({ isError: true, text: expect.stringMatching(/did not allow/) });
    // A second try in the same reply gets no card at all.
    expect((await s.call('set', 'secrets.check', 'false')).isError).toBe(true);
    expect([s.view().ask, s.values]).toEqual([undefined, {}]);
    s.tool.sending();
    const again = s.call('set', 'approvals', 'auto');
    await s.click(true);
    expect([(await again).isError, s.values]).toEqual([false, { approvals: 'auto' }]);
    // Back to the careful one needs no question.
    expect((await s.call('set', 'approvals', 'ask')).isError).toBe(false);
  });
  it('never takes a key, and shows where the user types it', async () => {
    const s = setup();
    for (const [w, v] of [['api key', 'sk-abc'], ['providers', '[]']]) expect(await s.call('set', w, v)).toMatchObject({ isError: true, text: expect.stringMatching(/Only the user/) });
    expect(s.view().place).toMatchObject({ text: 'Only you can type a key', label: 'Open API keys' });
    await s.tool.handle({ kind: 'appOpen' });
    expect(s.opened).toEqual(['providers']);
    expect((await s.call('set', 'worktrees.folder', 'sk-abc123')).text).toMatch(/looks like a secret/);
    expect(s.values).toEqual({});
  });
  it('does not tell an agent what an address or server entry holds', async () => {
    const s = setup({ 'opencode.serverPassword': 'hunter2', 'mcp.servers': { a: { env: { TOKEN: 'hunter2' } } } });
    const all = (await Promise.all(['server password', 'mcp servers', 'opencode server'].map((w) => s.call('find', w)))).map((r) => r.text).join('\n');
    expect(all).toContain('opencode.serverPassword = set [only the user]');
    expect(all).not.toContain('hunter2');
  });
  it('asks which one is meant instead of guessing', async () => {
    const s = setup();
    const r = await s.call('set', 'notifications', 'off');
    expect([r.isError, s.values]).toEqual([true, {}]);
    expect(r.text).toMatch(/exact name[\s\S]*notifications\.sound/);
    expect((await s.call('set', 'quantum flux', 'on')).text).toMatch(/no setting/);
  });
  it('forgets only after a click, and stops waiting with the reply', async () => {
    const s = setup();
    const one = s.call('forget', 'pnpm');
    await expect.poll(() => s.view().ask?.title).toBe('Forget: Use pnpm, never npm?');
    expect(s.forgotten).toEqual([]);
    await s.click(true);
    expect([(await one).isError, s.forgotten]).toEqual([false, ['1']]);
    const all = s.call('forget', 'everything');
    await expect.poll(() => s.view().ask?.title).toBe('Forget all 2 memories that count here?');
    s.stop.abort();
    expect([(await all).text, s.view().ask, s.forgotten]).toEqual(['Stopped.', undefined, ['1']]);
  });
  it('changes the model and the effort of the chat', async () => {
    const s = setup();
    await s.call('set', 'model', 'Opus');
    await s.call('set', 'effort', 'Low');
    expect(s.view().done?.changes.map((c) => [c.key, c.from, c.to])).toEqual([['model', 'Sonnet', 'Opus'], ['effort', 'High', 'Low']]);
  });
});
