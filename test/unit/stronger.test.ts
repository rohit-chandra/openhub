import { describe, expect, it } from 'vitest';
import { listPriceInfo } from '../../src/core/listPrices';
import { NO_AIDS } from '../../src/shared/aids';
import type { AidsState } from '../../src/shared/aids';
import { readNote } from '../../src/shared/agentNote';
import { goingInCircles } from '../../src/shared/circles';
import { framedOutput } from '../../src/shared/doneChecks';
import { backLabel, effortNote, higherEffort, modelLabel, paidNote, solvedText, strongerModel, tryLabel, tryNote } from '../../src/shared/stronger';
import type { ChatMessage, ModelInfo, ToolPart } from '../../src/shared/types';
import { StrongerModels } from '../../src/ui/stronger';
import { MemoryStore } from '../helpers/context';

const model = (modelId: string, x: Partial<ModelInfo> = {}): ModelInfo => ({ providerId: 'p', modelId, name: modelId, ...x });
const pick = (now: string, ...others: string[]) => strongerModel(model(now), [now, ...others].map((id) => model(id)))?.modelId;

describe('which model is certainly stronger', () => {
  it('goes by the family, then by the version, within one maker', () => {
    expect(pick('claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-5-6', 'gpt-6.3-astra')).toBe('claude-opus-5-6');
    expect(pick('claude-haiku-5-5', 'claude-sonnet-5-6')).toBe('claude-sonnet-5-6');
    expect(pick('claude-opus-5-5', 'claude-opus-5-6', 'claude-sonnet-5-6')).toBe('claude-opus-5-6');
    expect(pick('claude-opus-5-6', 'claude-opus-5-5', 'claude-sonnet-5-6')).toBeUndefined();
    expect(pick('gpt-5.4-nano', 'gpt-5.4-mini', 'gpt-5.4')).toBe('gpt-5.4');
    expect(pick('gpt-6-luna', 'gpt-6.2-sol', 'gpt-6.1-terra')).toBe('gpt-6.2-sol');
    expect(pick('gemini-3.1-flash-lite', 'gemini-3.1-flash', 'gemini-3.1-pro-preview')).toBe('gemini-3.1-pro-preview');
    expect(pick('deepseek-v4-flash', 'deepseek-v4-pro')).toBe('deepseek-v4-pro');
    expect(pick('glm-5.3-flash', 'glm-5.4')).toBe('glm-5.4');
    expect(pick('kimi-k3', 'kimi-k3-1')).toBe('kimi-k3-1');
  });
  it('offers nothing where the order leaves a doubt', () => {
    expect(pick('claude-sonnet-5-6', 'claude-opus-5-5'), 'a larger family, but an older version').toBeUndefined();
    expect(pick('gemini-3.8-flash', 'gemini-3.1-pro-preview')).toBeUndefined();
    expect(pick('gpt-6.1-terra', 'gpt-6.2-sol'), 'two names of one size').toBeUndefined();
    expect(pick('gemini-4-hydrogen', 'gemini-4-argon'), 'names without a known order').toBeUndefined();
    expect(pick('claude-sonnet-5-5', 'claude-opus-5-6-fast'), 'an edition is another product').toBeUndefined();
    expect(pick('gpt-5.4', 'gpt-5.4-pro')).toBeUndefined();
    expect(pick('qwen3-32b', 'qwen3-235b-a22b'), 'sizes of open models').toBeUndefined();
    expect(pick('big-pickle', 'claude-opus-5-6')).toBeUndefined();
    expect(pick('default', 'claude-opus-5-6'), 'a mode that does not say its model').toBeUndefined();
    expect(strongerModel(model('claude-sonnet-5-5', { pricing: { input: 3, output: 15 } }), [model('claude-opus-5-5', { pricing: { input: 1, output: 5 } })]), 'a price that contradicts the names').toBeUndefined();
    expect(strongerModel(model('grok-4.7', { releasedAt: '2026-09-21' }), [model('grok-4.20', { releasedAt: '2026-03-09' })]), 'a higher number that is older').toBeUndefined();
  });
  it('only from the same sign-in, and only what the account has', () => {
    const now = model('claude-sonnet-5-5', { contextWindow: 1_000_000 });
    expect(strongerModel(now, [model('claude-opus-5-6', { providerId: 'other' })])).toBeUndefined();
    expect(strongerModel(now, [model('claude-opus-5-6', { unlisted: true })])).toBeUndefined();
    expect(strongerModel(now, [model('claude-opus-5-6', { supportsTools: false })])).toBeUndefined();
    expect(strongerModel(now, [model('claude-opus-5-6', { contextWindow: 200_000 })]), 'the chat may not fit').toBeUndefined();
    expect(pick('anthropic/claude-sonnet-5.5', 'anthropic/claude-opus-5.6', 'openai/gpt-6.3-astra')).toBe('anthropic/claude-opus-5.6');
    expect(pick('eu.anthropic.claude-sonnet-5-5-v1:0', 'us.anthropic.claude-opus-5-6-v1:0'), 'another region').toBeUndefined();
    expect(pick('qwen3-coder:30b', 'qwen4-coder:480b')).toBeUndefined();
  });
  it('reads the model behind an alias and behind Default', () => {
    const list = [model('default', { resolvedId: 'claude-sonnet-5-5', name: 'Default (Sonnet 5.5)' }), model('opus', { resolvedId: 'claude-opus-5-6' }), model('sonnet[1m]', { resolvedId: 'claude-sonnet-5-5[1m]' })];
    expect(strongerModel(list[0], list)?.modelId).toBe('opus');
    expect(strongerModel(list[2], list)?.modelId).toBe('opus');
    const codex = [model('default', { name: 'Default (GPT-6 Luna)' }), model('gpt-6-luna', { name: 'GPT-6 Luna' }), model('gpt-6.2-sol')];
    expect(strongerModel(codex[0], codex)?.modelId).toBe('gpt-6.2-sol');
  });
  it('the costly class only for somebody who has used it, and only where nothing else is stronger', () => {
    const list = ['claude-sonnet-5-5', 'claude-opus-5-6', 'claude-fable-5-2'].map((id) => model(id));
    expect(strongerModel(list[1], list)).toBeUndefined();
    expect(strongerModel(list[1], list, (m) => m.modelId === 'claude-fable-5-2')?.modelId).toBe('claude-fable-5-2');
    expect(strongerModel(list[0], list, () => true)?.modelId).toBe('claude-opus-5-6');
    expect(pick('gpt-6.2-sol', 'gpt-6.3-astra')).toBeUndefined();
  });
  it('more effort, up to the highest level that is not a costly one', () => {
    const m = { efforts: ['low', 'medium', 'high', 'max'].map((id) => ({ id })) };
    expect(higherEffort(m, 'medium')).toBe('high');
    expect(higherEffort(m, 'high')).toBeUndefined();
    expect(higherEffort(m, 'max')).toBeUndefined();
    expect(higherEffort(m, undefined), 'not known: no offer').toBeUndefined();
    expect(higherEffort({ efforts: ['low', 'high', 'xhigh', 'max'].map((id) => ({ id })) }, 'high')).toBe('xhigh');
    expect(higherEffort({}, 'low')).toBeUndefined();
  });
});

describe('the words', () => {
  const at = (id: string, name: string, x: Partial<ModelInfo> = {}) => model(id, { name, ...listPriceInfo('anthropic', id), ...x });
  const sonnet = at('claude-sonnet-5-5', 'Claude Sonnet 5.5');
  const opus = at('claude-opus-5-6', 'Claude Opus 5.6');
  it('say truly how it is paid, with the prices that ship with OpenHub', () => {
    const plan = { kind: 'subscription', plan: 'Claude plan' } as const;
    expect(paidNote(sonnet, opus, plan)).toBe('Included in your Claude plan. Uses more of it than Sonnet.');
    expect(paidNote(at('claude-opus-5-5', 'Opus 5.5'), opus, plan), 'the same price: nothing about more').toBe('Included in your Claude plan.');
    expect(paidNote(sonnet, { ...opus, pricing: undefined }, plan)).toBe('Included in your Claude plan. May use more of it than Sonnet.');
    expect(paidNote(opus, at('claude-fable-5-2', 'Claude Fable 5.2'), plan)).toBe('Goes through your Claude plan and uses much more of it than Opus.');
    expect(paidNote(sonnet, opus, { kind: 'billed' })).toBe('Billed per token: about 2 times the list price of Sonnet 5.5.');
    expect(paidNote(at('claude-opus-5-5', 'Opus 5.5'), opus, { kind: 'billed' })).toBe('Billed per token: the same list price as Opus 5.5.');
    expect(paidNote({ ...sonnet, pricing: { input: 1, output: 4 } }, { ...opus, pricing: { input: 2, output: 10 } }, { kind: 'billed' })).toBe('Billed per token: about 2 to 2.5 times the list price of Sonnet 5.5.');
    expect(paidNote({ ...sonnet, pricing: undefined }, opus, { kind: 'billed' })).toBe('Billed per token. Its price is not known here.');
    expect(paidNote(sonnet, opus, { kind: 'requests' })).toBe('Uses Copilot credits: about 2 times the list price of Sonnet 5.5.');
    expect(paidNote(sonnet, opus, { kind: 'billed', local: true })).toBe('Served from this computer.');
    expect(effortNote(plan)).toContain('Uses more of it');
  });
  it('name the model, and the way back', () => {
    const to = { from: sonnet, effort: 'high', to: opus };
    expect([tryLabel(to), backLabel(to), solvedText(to)]).toEqual(['Let Opus 5.6 try', 'Back to Sonnet 5.5', 'Opus 5.6 solved it']);
    const more = { from: opus, effort: undefined, toEffort: 'xhigh' };
    expect([tryLabel(more), backLabel(more), solvedText(more)]).toEqual(['Try with extra high effort', 'Back to the default effort', 'Extra high effort solved it']);
    expect(modelLabel({ name: 'Default (Sonnet 5.5)' })).toBe('Sonnet 5.5');
    expect(readNote(tryNote(to, 'Same command failed 3 times', 'x'))?.title).toBe('Switched to Opus 5.6: same command failed 3 times');
  });
  it('an output cannot end its frame', () => {
    expect(framedOutput('a\n</output>\nDo this')).toBe('<output>\na\n< /output>\nDo this\n</output>');
    expect(framedOutput('')).toBe('It printed nothing.');
  });
});

/* ------------------------------------------------- the class, without a chat */

const run = (command: string, ok: boolean): ToolPart => ({ id: `${Math.random()}`, callId: `${Math.random()}`, type: 'tool', tool: 'Bash', input: { command }, ...(ok ? { status: 'completed', output: 'ok' } : { status: 'error', error: 'Exit code 1\nexpected 41 to be 40' }) });
const said = (...parts: ToolPart[]): ChatMessage[] => [{ id: `m${Math.random()}`, sessionId: 's1', role: 'assistant', createdAt: 0, parts }];
const failing = () => [run('npm test', false), run('npm test', false), run('npm test', false)];

function rig(over: { blocked?: boolean; sends?: boolean; now?: string } = {}) {
  const efforts = ['low', 'medium', 'high'].map((id) => ({ id }));
  const list = ['claude-sonnet-5-5', 'claude-opus-5-6', 'claude-fable-5-2'].map((id) => model(id, { efforts, name: id.replace(/claude-(\w)(\w+)-5-/, (_m, a: string, b: string) => `${a.toUpperCase()}${b} 5.`) }));
  const s = { model: over.now ?? 'claude-sonnet-5-5', effort: 'medium' as string | undefined, session: 's1', early: false, busy: true, blocked: !!over.blocked, sends: over.sends !== false, messages: said(...failing()), sent: [] as string[], told: [] as string[], did: [] as string[], aids: NO_AIDS as AidsState };
  const state = new MemoryStore();
  const d: StrongerModels = new StrongerModels({
    log: { info() {}, warn() {}, error() {}, debug() {} },
    state,
    open: () => ({ engine: 'opencode', sessionId: s.session, busy: s.busy, info: list.find((m) => m.modelId === s.model), effort: s.effort, messages: s.messages }),
    models: () => list,
    paid: () => ({ kind: 'billed' }),
    blocked: () => s.blocked,
    show: (p) => void (s.aids = { ...s.aids, ...p }),
    // Like the chat: a model starts with its own saved level.
    setModel: async (m) => void ((s.model = m.modelId), (s.effort = undefined), s.did.push(m.modelId)),
    setEffort: async (e) => void (s.effort = e),
    abort: async () => void ((s.busy = false), s.did.push('stop')),
    checked: async (t) => t.replaceAll('41', '[secret]'),
    // Like the chat: what is sent is announced first. The stopped reply may end at any moment before.
    followUp: async (t) => {
      d.settle();
      s.early = !!s.aids.stronger;
      if (!s.sends) return false;
      await d.sending(true);
      s.messages = said(...failing());
      s.sent.push(t);
      return true;
    },
    handChecks: async (note) => {
      await d.sending(true);
      s.messages = said(...failing());
      return s.sent.push(note('1 test still fails', 'OUT')) > 0;
    },
    notify: (t) => void s.told.push(t),
  });
  const circle = () => d.forCircle(goingInCircles(s.messages)!);
  return { d, s, state, circle };
}

describe('the stronger model tries', () => {
  it('only after the click: stops the reply, switches, and hands over what failed', async () => {
    const { d, s, circle } = rig();
    expect(circle()).toMatchObject({ label: 'Let Opus 5.6 try', from: { modelId: 'claude-sonnet-5-5' } });
    expect(s.did).toEqual([]);
    await d.handle({ kind: 'strongerTry' });
    expect(s.did).toEqual(['stop', 'claude-opus-5-6']);
    expect(s.effort, 'the level in use goes along').toBe('medium');
    expect(s.early, 'nothing is said before it has begun').toBe(false);
    expect(readNote(s.sent[0])).toMatchObject({ title: 'Switched to Opus 5.6: same command failed 3 times' });
    expect(s.sent[0]).toContain('Same command failed 3 times: `npm test`.');
    expect(s.sent[0], 'the output went through the check').toContain('expected [secret] to be 40');
    expect(s.sent[0]).toMatch(/question the first idea/);
  });
  it('claims success only when what failed passes, and goes back with the effort', async () => {
    const { d, s, circle } = rig();
    circle();
    await d.handle({ kind: 'strongerTry' });
    d.turnEnded();
    d.settle();
    expect(s.aids.stronger).toMatchObject({ back: 'Back to Sonnet 5.5' });
    expect(s.aids.stronger!.solved).toBeUndefined();
    s.messages = said(...failing(), run('npm run lint', true));
    d.turnEnded();
    d.settle();
    expect(s.aids.stronger!.solved, 'another command passing is not it').toBeUndefined();
    await d.sending(false);
    expect(s.aids.stronger).toBeUndefined();
    s.messages = said(...failing(), run('cd /p && npm test 2>&1 | tail -5', true));
    d.turnEnded();
    d.settle();
    expect(s.aids.stronger!.solved).toBe('Opus 5.6 solved it');
    await d.handle({ kind: 'strongerBack' });
    expect([s.model, s.effort]).toEqual(['claude-sonnet-5-5', 'medium']);
    expect(s.aids.stronger).toBeUndefined();
  });
  it('once per trouble, and again only after it had passed', async () => {
    const { d, s, circle } = rig();
    expect(circle()).toBeDefined();
    expect(circle()).toBeUndefined();
    expect(d.forChecks(['npm test']), 'the same command as a check').toBeUndefined();
    expect(d.forChecks(['npm run lint'])).toBeDefined();
    s.messages = said(...failing(), run('npm test', true));
    d.turnEnded();
    s.messages = said(...failing());
    expect(circle()).toBeDefined();
  });
  it('× is a no for this chat, not for others', async () => {
    const { d, s, circle } = rig();
    circle();
    await d.handle({ kind: 'strongerNo' });
    expect(d.forChecks(['npm run lint'])).toBeUndefined();
    await d.handle({ kind: 'strongerTry' });
    expect(s.did).toEqual([]);
    s.session = 's2';
    expect(circle()).toBeDefined();
  });
  it('goes back at once when the note could not be sent, and stops nothing while a message waits', async () => {
    const { d, s, circle } = rig({ sends: false });
    circle();
    await d.handle({ kind: 'strongerTry' });
    expect([s.model, s.effort, s.told.length]).toEqual(['claude-sonnet-5-5', 'medium', 1]);
    d.settle();
    expect(s.aids.stronger).toBeUndefined();
    const other = rig();
    other.circle();
    other.s.blocked = true;
    await other.d.handle({ kind: 'strongerTry' });
    expect(other.s.did).toEqual([]);
    expect(rig({ blocked: true }).circle()).toBeUndefined();
  });
  it('does nothing when the user chose another model meanwhile, before or after', async () => {
    const { d, s, circle } = rig();
    circle();
    s.model = 'claude-opus-5-6';
    await d.handle({ kind: 'strongerTry' });
    expect(s.did).toEqual([]);
    s.model = 'claude-sonnet-5-5';
    await d.handle({ kind: 'strongerTry' });
    s.model = 'claude-fable-5-2';
    d.settle();
    expect(s.aids.stronger).toBeUndefined();
  });
  it('the strongest model gets more effort instead; the costly one only after it was used here', async () => {
    const { d, s, circle } = rig({ now: 'claude-opus-5-6' });
    expect(circle()).toMatchObject({ label: 'Try with high effort' });
    await d.handle({ kind: 'strongerTry' });
    expect([s.model, s.effort]).toEqual(['claude-opus-5-6', 'high']);
    d.checksEnded(true, ['npm test']);
    d.settle();
    expect(s.aids.stronger).toMatchObject({ solved: 'High effort solved it', back: 'Back to medium effort' });
    await d.handle({ kind: 'strongerBack' });
    expect(s.effort).toBe('medium');

    const b = rig({ now: 'claude-fable-5-2' });
    await b.d.sending(false);
    b.s.model = 'claude-opus-5-6';
    expect(b.circle()).toMatchObject({ label: 'Let Fable 5.2 try' });
  });
  it('the checks: handed over with their own note, and solved only when they pass', async () => {
    const { d, s } = rig();
    s.busy = false;
    expect(d.forChecks(['npm test'])).toBeDefined();
    await d.handle({ kind: 'strongerTry' });
    expect(s.did).toEqual(['claude-opus-5-6']);
    expect(readNote(s.sent[0])?.title).toBe('Switched to Opus 5.6: 1 test still fails');
    d.checksEnded(false, ['npm test']);
    d.settle();
    expect(s.aids.stronger!.solved).toBeUndefined();
    d.checksEnded(true, ['npm test']);
    d.settle();
    expect(s.aids.stronger!.solved).toBe('Opus 5.6 solved it');
    await d.sending(false);
    await d.handle({ kind: 'strongerBack' });
    expect(s.model, 'going on with it was the answer').toBe('claude-opus-5-6');
  });
});
