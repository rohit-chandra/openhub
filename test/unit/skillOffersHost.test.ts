import { describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { closeNotice, dayOf } from '../../src/shared/noticeRules';
import { NO_SKILLS } from '../../src/shared/skillOffers';
import type { SkillsState } from '../../src/shared/skillOffers';
import type { ChatMessage } from '../../src/shared/types';
import { NoticeMemory } from '../../src/ui/noticeMemory';
import { SkillVersions } from '../../src/core/skillVersions';
import { SkillOffers } from '../../src/ui/skillOffers';
import type { SkillOffersHost } from '../../src/ui/skillOffers';
import { CATALOG } from '../../src/core/harnessCatalog';
import { MemoryStore } from '../helpers/context';

/** When an offer comes and when it must not, with the shipped catalog and a model that answers from here. */
function rig(over: { answer?: string | null; names?: string[]; jobs?: string[]; programs?: string[] } = {}) {
  let view: SkillsState = NO_SKILLS;
  let session = 's1';
  let busy = false;
  const questions: string[] = [];
  const chats = new Map<string, ChatMessage[]>();
  const state = new MemoryStore();
  const shared = new MemoryStore();
  const engine = {
    id: 'direct',
    status: () => ({ engine: 'direct', state: 'ready' }),
    getMessages: async (id: string) => chats.get(id) ?? [],
    suggestTitle: async (_s: string, q: { text: string }) => (questions.push(q.text), { text: over.answer ?? '' }),
  } as unknown as Engine;
  const c: SkillOffersHost = {
    log: { debug() {}, info() {}, warn() {}, error() {} },
    state,
    shared,
    memory: new NoticeMemory(shared),
    setup: {
      entries: () => CATALOG.entries,
      entryOf: (id) => CATALOG.entries.find((e) => e.id === id),
      present: async () => ({ ids: new Set(), names: new Set(over.names), jobs: new Set(over.jobs) }),
      has: async (p) => (over.programs ?? []).includes(p),
      installOne: async () => undefined,
      own: async () => [],
      textOf: async () => undefined,
      saveOwn: async () => Promise.reject(new Error('not here')),
      removeSkill: async () => true,
      engines: async () => [],
      handle: async () => undefined,
    },
    versions: new SkillVersions(undefined),
    enabled: () => true,
    view: () => view,
    show: (p) => void (view = { ...view, ...p }),
    open: () => ({ engine: 'direct', sessionId: session, busy }),
    engine: () => engine,
    model: async () => (over.answer === null ? undefined : { engine, sessionId: session, model: { providerId: 'p', modelId: 'm' } }),
    recordUsage: () => undefined,
    masked: async (t) => t.replace(/hunter2\w*/g, '[SECRET]'),
    confirm: async () => true,
    send: async () => undefined,
    openPanel: () => undefined,
    commandsChanged: () => undefined,
  };
  const skills = new SkillOffers(c);
  let n = 0;
  const turn = async (text: string, to = session) => {
    session = to;
    skills.sending();
    const m: ChatMessage[] = [...(chats.get(to) ?? []), { id: `u${++n}`, sessionId: to, role: 'user', createdAt: n, parts: [{ id: `p${n}`, type: 'text', text }] }];
    const at = m.length - 1;
    chats.set(to, m);
    await skills.turnEnded('direct', to, m, at);
    return view.offer;
  };
  return { skills, turn, questions, state, shared, view: () => view, setBusy: (b: boolean) => (busy = b), again: () => new SkillOffers(c) };
}
const YES = '{"fits": true}';
const ASK = 'review my changes before I push';
const TASK = 'bump the version, update the changelog and push';

describe('a checked skill for what was asked', () => {
  it('says what comes with it', async () => {
    expect(await rig({ answer: YES }).turn(ASK)).toMatchObject({ kind: 'fits', id: 'mp-code-review', publisher: 'Matt Pocock', also: ['setup-matt-pocock-skills'] });
  });

  it('is not offered when a skill for that job is there, whoever installed it', async () => {
    for (const over of [{ names: ['code-review'] }, { jobs: ['code-review'] }]) {
      const r = rig({ answer: YES, ...over });
      expect(await r.turn(ASK)).toBeUndefined();
      expect(r.questions).toHaveLength(0);
    }
  });

  it('is not offered when it needs a program this computer does not have', async () => {
    expect(await rig({ answer: YES }).turn('fix the failing checks on this pull request')).toBeUndefined();
    expect(await rig({ answer: YES, programs: ['gh', 'python3'] }).turn('fix the failing checks on this pull request')).toMatchObject({ id: 'openai-gh-fix-ci' });
  });

  it('× is for today, twice for good; Never suggest is for good and for the whole job', async () => {
    const r = rig({ answer: YES });
    await r.turn(ASK);
    await r.skills.handle({ kind: 'skillLater' });
    expect(r.view().offer).toBeUndefined();
    expect(await r.turn(ASK, 's2')).toBeUndefined();
    const yesterday = dayOf(Date.now() - 86_400_000);
    r.shared.update('notices.closed', closeNotice(undefined, 'skill:mp-code-review', yesterday));
    expect(await r.turn(ASK, 's3')).toBeTruthy();
    await r.skills.handle({ kind: 'skillLater' });
    r.shared.update('notices.closed', { 'skill:mp-code-review': { n: 2, day: yesterday } });
    expect(await r.turn(ASK, 's4')).toBeUndefined();

    const f = rig({ answer: YES });
    await f.turn('write a commit message for the staged changes');
    expect(f.view().offer).toMatchObject({ id: 'noodle-commit' });
    await f.skills.handle({ kind: 'skillNever' });
    expect(await f.turn('write a commit message for the staged changes', 's2')).toBeUndefined();
  });

  it('asks no model once the day had another offer', async () => {
    const r = rig({ answer: YES });
    r.shared.update('notices.offer', { key: 'remember-this-for-later-chats', day: dayOf() });
    expect(await r.turn(ASK)).toBeUndefined();
    expect(r.questions).toHaveLength(0);
  });

  it('waits for a second chat with the same job when no model can be asked', async () => {
    const r = rig({ answer: null });
    expect(await r.turn(ASK)).toBeUndefined();
    expect(await r.turn(ASK)).toBeUndefined();
    expect(await r.turn('do a code review of the last 3 commits', 's2')).toMatchObject({ id: 'mp-code-review' });
  });

  it('waits while the user already writes on, and does not follow into another chat', async () => {
    const r = rig({ answer: YES });
    r.setBusy(true);
    expect(await r.turn(ASK)).toBeUndefined();
    r.setBusy(false);
    expect(await r.turn('thanks')).toMatchObject({ id: 'mp-code-review' });
  });

  it('asks about a skill, not about what OpenHub or a skill itself said', async () => {
    const r = rig({ answer: YES });
    for (const t of ['[OpenHub] Review\n\nreview my changes', 'Use the code-review skill for this: review my changes', '/review my changes']) expect(await r.turn(t)).toBeUndefined();
    expect(r.questions).toHaveLength(0);
  });
});

describe('a task asked for the third time', () => {
  const three = async (r: ReturnType<typeof rig>, text = TASK) => {
    await r.turn(text, 'a');
    await r.turn(text, 'b');
    return r.turn(text, 'c');
  };

  it('keeps words, a day and the chat, not the message', async () => {
    const r = rig();
    await r.turn(`${TASK} for src/billing/refund.ts and #412`, 'a');
    const kept = JSON.stringify(r.state.get('skills.asked'));
    expect(kept).toContain('changelog');
    for (const gone of ['refund', '#412', TASK]) expect(kept).not.toContain(gone);
  });

  it('keeps nothing of a request with a secret in it', async () => {
    const r = rig();
    await r.turn('deploy the staging server with password hunter2abc and verify the health page', 'a');
    expect(r.state.get('skills.asked')).toBeUndefined();
  });

  it('is offered once per task after Never, also after VS Code started again', async () => {
    const r = rig();
    expect(await three(r)).toMatchObject({ kind: 'repeat', asks: [{ text: TASK }, { text: TASK }, { text: TASK }] });
    await r.skills.handle({ kind: 'skillNever' });
    expect(await r.turn(TASK, 'd')).toBeUndefined();
    expect(JSON.stringify(r.state.get('skills.quiet'))).toContain('"never":true');
  });

  it('forgets a deleted chat, one task, or everything', async () => {
    const r = rig();
    await r.turn(TASK, 'a');
    await r.turn(TASK, 'b');
    await r.skills.forgetSession('direct', 'a');
    expect(await r.turn(TASK, 'c'), 'the deleted chat no longer counts').toBeUndefined();
    await r.skills.refresh();
    expect(r.view().tasks).toMatchObject([{ title: TASK, times: 2 }]);
    await r.skills.handle({ kind: 'taskForget', key: r.view().tasks[0].key });
    expect(r.view().tasks).toEqual([]);
    await three(r);
    await r.skills.handle({ kind: 'tasksForget' });
    expect([...r.state.data.keys()].filter((k) => r.state.get(k) !== undefined)).toEqual([]);
  });

  it('opens an empty-handed draft with the requests when no model answers, and says so', async () => {
    const r = rig({ answer: 'I cannot do that.' });
    const o = await three(r);
    await r.skills.handle({ kind: 'skillDraft', key: o?.kind === 'repeat' ? o.key : '' });
    expect(r.view().draft).toMatchObject({ name: '', steps: `1. ${TASK}`, error: expect.stringContaining('write the steps yourself') });
    await r.skills.handle({ kind: 'skillSave', name: 'x', when: 'y', steps: 'log in with hunter2abc', auto: false, all: false });
    expect(r.view().draft?.error).toContain('holds a secret');
    await r.skills.handle({ kind: 'skillSave', name: 'x', when: 'y', steps: 'z', auto: false, all: false });
    expect(r.view().draft).toMatchObject({ busy: false, error: 'not here', steps: 'z' });
  });
});
