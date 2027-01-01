import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { Engine } from '../../src/core/engine';
import { SkillVersions } from '../../src/core/skillVersions';
import { NO_LEARN, deniedPiece, didRequest, parseDidRule, parseSkillLine, readDid, rewrittenPiece, similar, skillDiff, skillLineRequest, thirdTime, undonePiece, usualEffort, usualModel, withDid, withSkillLine } from '../../src/shared/learning';
import type { EffortPick, LearnState } from '../../src/shared/learning';
import { commandOfRule } from '../../src/shared/ruleCheck';
import { declinedWord } from '../../src/shared/steps';
import type { ChatMessage, ModelInfo } from '../../src/shared/types';
import { Learning } from '../../src/ui/learning';
import type { LearningHost } from '../../src/ui/learning';
import { NoticeMemory } from '../../src/ui/noticeMemory';
import { MemoryStore } from '../helpers/context';

const now = Date.now();
const diff = (file: string, ...lines: string[]) => {
  const old = lines.filter((l) => l[0] !== '+').length;
  const fresh = lines.filter((l) => l[0] !== '-').length;
  return `diff --git a/${file} b/${file}\n--- a/${file}\n+++ b/${file}\n@@ -1,${old} +1,${fresh} @@\n${lines.join('\n')}\n`;
};
const newFile = (file: string, ...lines: string[]) => `diff --git a/${file} b/${file}\nnew file mode 100644\n--- /dev/null\n+++ b/${file}\n@@ -0,0 +1,${lines.length} @@\n${lines.map((l) => `+${l}`).join('\n')}\n`;
const COMMENTS = [diff('src/cart.ts', ' let sum = 0;', '+// loop over the items', '+sum *= 1.08;'), diff('src/user.ts', ' x();', '+  // return the user'), diff('lib/tax.tsx', '-a', '+/* add the tax to the total */', '+b')];

describe('what the user undid', () => {
  it('is alike by the kind of change, whatever its words', () => {
    const [a, b, c] = COMMENTS.map((d, i) => undonePiece(d, `direct:${i}`, now + i)!);
    expect(a).toMatchObject({ kind: 'undid', of: 'ts', shapes: ['comments'], line: '// loop over the items' });
    expect(similar(a, b) && similar(b, c)).toBe(true);
    expect(similar(a, undonePiece(diff('src/a.ts', '+export const wide = columns * 2;'), 'x', now)!)).toBe(false);
    expect(similar(a, undonePiece(diff('src/a.py', '+# loop over the items'), 'x', now)!), 'another kind of file').toBe(false);
  });
  it('knows other kinds, and code with the same words', () => {
    expect(undonePiece(newFile('docs/SUMMARY.md', '# Summary'), 'x', now)).toMatchObject({ shapes: ['new document'], line: 'docs/SUMMARY.md' });
    expect(undonePiece(diff('package.json', ' {', '+    "lodash": "^4.17.0",'), 'x', now)!.shapes).toEqual(['dependency']);
    expect(undonePiece(diff('a.ts', '+console.log(items);'), 'x', now)!.shapes).toEqual(['logging']);
    const retry = (n: string) => undonePiece(diff(`${n}.ts`, `+const ${n} = retryWithBackoff(fetchOrder, maxAttempts, backoffDelay);`), n, now)!;
    expect(similar(retry('first'), retry('second'))).toBe(true);
    expect(undonePiece(diff('a.css', '+#main { color: red }'), 'x', now)!.shapes, 'a selector is no comment').toEqual([]);
  });
  it('is nothing when only the layout changed, or lines went', () => {
    expect(undonePiece(diff('a.ts', '-if (a) b();', '+  if (a)  b();'), 'x', now)).toBeUndefined();
    expect(undonePiece(diff('a.ts', '-old();'), 'x', now)).toBeUndefined();
    expect(undonePiece('', 'x', now)).toBeUndefined();
  });
  it('counts once per chat, for 30 days, and is asked about at the third chat', () => {
    const piece = (chat: string, at = now) => ({ ...undonePiece(COMMENTS[0], chat, at)!, at });
    let list = withDid([], piece('direct:1'));
    list = withDid(list, piece('direct:1'));
    expect(list).toHaveLength(1);
    expect(thirdTime(list, piece('direct:2'))).toBeUndefined();
    list = withDid(list, piece('direct:2'));
    expect(thirdTime(list, piece('direct:3'))!.map((d) => d.chat)).toEqual(['direct:1', 'direct:2', 'direct:3']);
    expect(readDid([...list, piece('direct:9', now - 31 * 86_400_000), { kind: 'undid' }, null], now)).toHaveLength(2);
    expect(readDid('x', now)).toEqual([]);
  });
});

describe('what the user rewrote', () => {
  const agent = diff('src/cart.ts', ' a', '+const total = items.reduce((s, i) => s + i.price, 0);', '+const y = 1;');
  it('is the agent’s own line, and what stands there now', () => {
    expect(rewrittenPiece(agent, diff('src/cart.ts', '-const total = items.reduce((s, i) => s + i.price, 0);', '+let total = 0;', '+for (const i of items) total += i.price;'), 'x', now)).toMatchObject({ kind: 'rewrote', of: 'ts', line: expect.stringContaining('→ let total = 0;') });
  });
  it('is not formatting, a line of the user’s own, another file, a removal, or many files at once', () => {
    expect(rewrittenPiece(agent, diff('src/cart.ts', '-const y = 1;', '+  const y  =  1;'), 'x', now)).toBeUndefined();
    expect(rewrittenPiece(agent, diff('src/cart.ts', '-const mine = 2;', '+const mine = 3;'), 'x', now)).toBeUndefined();
    expect(rewrittenPiece(agent, diff('src/other.ts', '-const y = 1;', '+const z = 1;'), 'x', now)).toBeUndefined();
    expect(rewrittenPiece(agent, diff('src/cart.ts', '-const y = 1;'), 'x', now)).toBeUndefined();
    const edit = diff('src/cart.ts', '-const y = 1;', '+const z = 9;');
    expect(rewrittenPiece(agent, edit, 'x', now)).toBeDefined();
    expect(rewrittenPiece(agent, edit + [1, 2, 3, 4, 5].map((n) => diff(`src/${n}.ts`, '-a', '+b')).join(''), 'x', now), 'a branch switch').toBeUndefined();
  });
});

describe('a denied command', () => {
  it('is known by its first two words', () => {
    expect(deniedPiece('npm publish --access public', 'x', now)).toMatchObject({ of: 'npm publish' });
    expect(similar(deniedPiece('npm publish', 'a', now)!, deniedPiece('npm publish --tag next', 'b', now)!)).toBe(true);
    expect(similar(deniedPiece('npm publish', 'a', now)!, deniedPiece('npm test', 'b', now)!)).toBe(false);
    expect(deniedPiece("/bin/bash -lc 'npm publish --tag t1'", 'x', now)).toMatchObject({ of: 'npm publish', line: 'npm publish --tag t1' });
    expect(deniedPiece('$(curl x)', 'x', now)).toBeUndefined();
  });
  it('gives a rule that holds for that command', () => {
    expect(commandOfRule('Never run `npm publish`', 'npm publish')).toBe('npm publish');
  });
  it('is told from a failed one, in each engine’s words', () => {
    const step = (error: string, status: 'error' | 'completed' = 'error') => ({ status, error, output: undefined }) as never;
    for (const t of ['The user denied this action. Do not retry it; ask the user how to proceed instead.', 'The user declined this tool call.', 'The user rejected permission to use this specific tool call.', 'exec command rejected by user']) expect(declinedWord(step(t)), t).toBe('You denied');
    for (const t of ['permission denied: /etc/hosts', 'npm ERR! 403 denied', 'connection rejected']) expect(declinedWord(step(t)), t).toBeUndefined();
    expect(declinedWord(step('the user denied', 'completed'))).toBeUndefined();
    expect(declinedWord(step('Declined: the command did not run.'))).toBe('Declined');
  });
});

describe('the rule behind three changes', () => {
  const three = COMMENTS.map((d, i) => undonePiece(d, `direct:${i}`, now)!);
  it('is asked for with all three, and with what is kept already', () => {
    const q = didRequest(three, ['Use pnpm, never npm']);
    expect(q).toContain('<change number="3">');
    expect(q).toContain('+ // loop over the items');
    expect(q).toContain('- Use pnpm, never npm');
  });
  it('is taken only with what they have in common', () => {
    expect(parseDidRule('Sure: {"common": "comments that repeat the code", "rule": "- No comments that repeat the code"}')).toBe('No comments that repeat the code');
    for (const a of ['{"common": "", "rule": "Write less"}', '{"common": "x", "rule": ""}', 'none', `{"common": "x", "rule": "${'word '.repeat(40)}"}`]) expect(parseDidRule(a), a).toBeUndefined();
  });
});

describe('a line for a skill', () => {
  const STEPS = '1. Raise the version\n2. Tag and push\n   with the tag alone\n3. Say what shipped';
  it('goes to its place, and the numbers move on', () => {
    const next = withSkillLine(STEPS, { line: 'Run pnpm test', after: 1 });
    expect(next).toBe('1. Raise the version\n2. Run pnpm test\n3. Tag and push\n   with the tag alone\n4. Say what shipped');
    expect(skillDiff(STEPS, next, 'Run pnpm test')).toEqual([{ sign: ' ', text: '1. Raise the version' }, { sign: '+', text: '2. Run pnpm test' }, { sign: ' ', text: '3. Tag and push' }]);
    expect(withSkillLine(STEPS, { line: 'New', after: 2 }).split('\n')[3], 'not between a step and its second line').toBe('3. New');
    expect(withSkillLine(STEPS, { line: 'First', after: 0 }).split('\n').slice(0, 2)).toEqual(['1. First', '2. Raise the version']);
  });
  it('takes the form of the list that is there, and leaves another list alone', () => {
    expect(withSkillLine('- a\n- b', { line: 'c', after: 2 })).toBe('- a\n- b\n- c');
    expect(withSkillLine('Just text.', { line: 'More.', after: 1 })).toBe('Just text.\nMore.');
    expect(withSkillLine('1. a\n2. b\n\nThen\n1. x', { line: 'n', after: 1 })).toBe('1. a\n2. n\n3. b\n\nThen\n1. x');
  });
  it('is taken only when the model says the skill lacks it, and it is not there', () => {
    expect(parseSkillLine('{"lacks": true, "line": "2. Run pnpm test", "after": 1}', STEPS)).toEqual({ line: 'Run pnpm test', after: 1 });
    expect(parseSkillLine('{"lacks": true, "line": "x y", "after": 99}', STEPS)!.after).toBe(4);
    for (const a of ['{"lacks": false, "line": "Run it"}', '{"lacks": true, "line": ""}', '{"lacks": true, "line": "Tag and push"}', 'no']) expect(parseSkillLine(a, STEPS), a).toBeUndefined();
    expect(skillLineRequest(STEPS, 'You forgot the tests')).toContain('2| 2. Tag and push');
  });
  it('keeps ten versions outside the skill, one edited by hand too', async () => {
    const dir = mkdtempSync(path.join(os.tmpdir(), 'oh-versions-'));
    try {
      const v = new SkillVersions(dir);
      const s = (steps: string) => ({ when: 'w', steps });
      await v.add('own:ship', s('1'), s('2'), 'Second');
      expect((await v.list('own:ship')).map((x) => x.what)).toEqual(['First version', 'Second']);
      await v.add('own:ship', s('2 by hand'), s('3'), 'Third');
      expect((await v.list('own:ship')).map((x) => [x.what, x.steps])).toEqual([['First version', '1'], ['Second', '2'], ['Edited by hand', '2 by hand'], ['Third', '3']]);
      for (let i = 4; i < 16; i++) await v.add('own:ship', s(String(i - 1)), s(String(i)), `v${i}`);
      expect(await v.list('own:ship')).toHaveLength(10);
      await v.add('own:shipping', s('15'), s('16'), 'Renamed', 'own:ship');
      expect(await v.list('own:ship')).toEqual([]);
      expect((await v.list('own:shipping')).at(-1)!.what).toBe('Renamed');
      await v.remove('own:shipping');
      expect(readdirSync(path.join(dir, 'skill-versions'))).toEqual([]);
      expect(await new SkillVersions(undefined).list('x')).toEqual([]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('what is usual', () => {
  const picks = (job: string, ...efforts: string[]): EffortPick[] => efforts.map((effort) => ({ job, effort }));
  const H = (n: number) => Array.from({ length: n }, () => 'high');
  it('is the effort of 8 of the last 10, and not of 7', () => {
    expect(usualEffort([...picks('docs', 'low'), ...picks('review', 'low', 'medium', ...H(8))], 'review')).toEqual({ effort: 'high', times: 8, of: 10 });
    expect(usualEffort([...picks('docs', 'low'), ...picks('review', 'low', 'low', 'medium', ...H(7))], 'review')).toBeUndefined();
    expect(usualEffort(picks('review', ...H(7)), 'review'), 'too few').toBeUndefined();
  });
  it('says nothing when every kind of work gets the same, or the model’s own default', () => {
    expect(usualEffort([...picks('docs', 'high', 'high'), ...picks('review', ...H(10))], 'review')).toBeUndefined();
    expect(usualEffort([...picks('docs', 'low'), ...picks('review', ...Array.from({ length: 10 }, () => ''))], 'review')).toBeUndefined();
  });
  it('is the model of most messages, with its effort, when it can be picked', () => {
    const O = { providerId: 'a', modelId: 'opus' };
    const S = { providerId: 'a', modelId: 'sonnet' };
    const use = [S, { ...O, effort: 'medium' }, { ...O, effort: 'medium' }, { ...O, effort: 'high' }, S];
    expect(usualModel(use, [S, O])).toEqual({ ...O, effort: 'medium' });
    expect(usualModel(use, [S]), 'gone from the list').toBeUndefined();
    expect(usualModel([O, O], [O]), 'too few').toBeUndefined();
    expect(usualModel([O, O, O, S, S, S], [O, S]), 'no clear one').toBeUndefined();
  });
});

describe('Learning', () => {
  const model: ModelInfo = { providerId: 'p', modelId: 'm', name: 'M', efforts: [{ id: 'low' }, { id: 'medium' }, { id: 'high' }] };
  function rig(answer?: string) {
    let view: LearnState = NO_LEARN;
    const offers: unknown[] = [];
    const questions: string[] = [];
    const at = { sessionId: 's1', effort: 'high' as string | undefined, on: true, answer };
    const engine = { suggestTitle: async (_s: string, q: { text: string }) => (questions.push(q.text), { text: at.answer ?? '' }) } as unknown as Engine;
    const state = new MemoryStore();
    const shared = new MemoryStore();
    const c: LearningHost = {
      log: { debug() {}, info() {}, warn() {}, error() {} },
      state,
      shared,
      memory: new NoticeMemory(shared),
      enabled: () => at.on,
      view: () => view,
      show: (p) => void (view = { ...view, ...p }),
      open: () => ({ engine: 'direct', sessionId: at.sessionId, busy: false, model, info: model, effort: at.effort }),
      masked: async (t) => t.replace(/hunter2/g, '[SECRET]'),
      model: async () => (at.answer === undefined ? undefined : { engine, sessionId: at.sessionId, model }),
      recordUsage: () => undefined,
      rules: () => [],
      offer: async (o) => void offers.push(o),
      say: async () => undefined,
      reasonGiven: () => undefined,
      setup: { textOf: async () => undefined, saveOwn: async () => Promise.reject(new Error('no')) },
      versions: new SkillVersions(undefined),
      tests: { tidy: async () => undefined, shown: undefined } as unknown as LearningHost['tests'],
      own: () => [],
      editSkill: async () => undefined,
      skillsChanged: async () => undefined,
      remember: async () => undefined,
    };
    return { l: new Learning(c), at, offers, questions, state, shared, view: () => view };
  }
  const undo3 = async (r: ReturnType<typeof rig>) => {
    for (const [i, d] of COMMENTS.entries()) {
      r.at.sessionId = `s${i}`;
      await r.l.undone(d);
    }
  };

  it('asks at the third similar undo, and only then', async () => {
    const r = rig('{"common": "comments", "rule": "No comments that repeat the code"}');
    await undo3(r);
    expect(r.questions).toHaveLength(1);
    expect(r.offers).toEqual([{ text: 'No comments that repeat the code', from: 'undid', did: { title: 'You undid this 3 times.', asks: [{ day: 'Today', text: '// loop over the items' }, { day: 'Today', text: '// return the user' }, { day: 'Today', text: '/* add the tax to the total */' }] } }]);
    await r.l.undone(COMMENTS[0]);
    expect(r.questions, 'answered: it starts over').toHaveLength(1);
  });
  it('offers nothing when the model sees no rule, and asks again later when nobody could be asked', async () => {
    const none = rig('{"common": "", "rule": ""}');
    await undo3(none);
    expect([none.questions.length, none.offers.length]).toEqual([1, 0]);
    const nobody = rig(undefined);
    await undo3(nobody);
    nobody.at.answer = '{"common": "comments", "rule": "Fewer comments"}';
    nobody.at.sessionId = 's7';
    await nobody.l.undone(COMMENTS[1]);
    expect(nobody.offers).toHaveLength(1);
  });
  it('keeps nothing with a secret in it, nothing while it is off, and forgets a deleted chat', async () => {
    const r = rig('{}');
    await r.l.undone(diff('a.ts', '+const pw = "hunter2";'));
    expect(r.state.get('learn.did')).toBeUndefined();
    r.at.on = false;
    await r.l.undone(COMMENTS[0]);
    expect(r.state.get('learn.did')).toBeUndefined();
    r.at.on = true;
    await r.l.undone(COMMENTS[0]);
    expect(r.state.get('learn.did')).toHaveLength(1);
    await r.l.forgetSession('direct', 's1');
    expect(r.state.get('learn.did')).toEqual([]);
  });
  it('offers to stop a command that was denied in three chats, without a model', async () => {
    const r = rig(undefined);
    for (const s of ['a', 'b', 'c']) {
      r.at.sessionId = s;
      await r.l.denied('direct', s, 'npm publish --access public');
      expect(r.view().denied).toMatchObject({ sessionId: s, command: 'npm publish --access public' });
    }
    expect(r.offers).toMatchObject([{ text: 'Never run `npm publish`', never: 'npm publish', stop: true, from: 'denied' }]);
  });

  const ask = async (r: ReturnType<typeof rig>, text: string, effort: string | undefined) => {
    r.at.effort = effort;
    const used = await r.l.sending('direct', 's1', text, true);
    r.l.offerHabit('direct', 's1');
    return used;
  };
  it('offers a usual effort at the eighth time, uses it after "Always", and never over one set by hand', async () => {
    const r = rig();
    await ask(r, 'Write the documentation for the cart', 'low');
    for (let i = 0; i < 7; i++) await ask(r, 'Review my changes on this branch', 'high');
    expect(r.view().habit).toBeUndefined();
    await ask(r, 'Review the diff', 'high');
    expect(r.view().habit).toMatchObject({ job: 'review', title: 'High effort for reviews: 8 of your last 8' });
    await r.l.handle({ kind: 'habitYes' });
    expect(r.view().habits).toMatchObject([{ text: 'High effort for reviews' }]);
    expect(await ask(r, 'Review my changes', 'low')).toBe('high');
    expect(r.view().used?.text).toBe('High effort, as usual for reviews');
    r.l.effortByHand();
    expect(await ask(r, 'Review my changes', 'low'), 'set by hand').toBeUndefined();
    expect(await ask(r, 'Review my changes', 'low'), 'only for that message').toBe('high');
    expect(await ask(r, 'Fix the header', 'low'), 'other work').toBeUndefined();
    await r.l.handle({ kind: 'habitStop', job: 'review' });
    expect(await ask(r, 'Review my changes', 'low')).toBeUndefined();
    for (let i = 0; i < 10; i++) await ask(r, 'Review my changes', 'high');
    expect(r.view().habit, 'stopped once is not offered again').toBeUndefined();
  });
  it('knows the model the user works with, per engine', async () => {
    const r = rig();
    for (let i = 0; i < 3; i++) await ask(r, 'Hello', 'medium');
    expect(r.l.usualModel('direct', [model])).toEqual({ providerId: 'p', modelId: 'm', effort: 'medium' });
    expect(r.l.usualModel('codex', [model])).toBeUndefined();
    r.at.on = false;
    expect(r.l.usualModel('direct', [model])).toBeUndefined();
  });
  it('asks nothing after a message that has nothing to do with an own skill', async () => {
    const r = rig('{"lacks": true, "line": "x", "after": 1}');
    const m = (id: string, role: 'user' | 'assistant', text: string) => ({ id, sessionId: 's1', role, createdAt: 0, parts: [{ id: `${id}p`, type: 'text', text }] }) as ChatMessage;
    expect(await r.l.turnEnded('direct', 's1', [m('1', 'user', 'Use the code-review skill.'), m('2', 'assistant', 'ok'), m('3', 'user', 'You forgot the tests')], 2)).toBe(false);
    expect(r.questions).toEqual([]);
  });
});
