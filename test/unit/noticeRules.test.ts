import { describe, expect, it } from 'vitest';
import { closeNotice, dayOf, mayOffer, stillClosed } from '../../src/shared/noticeRules';
import { NoticeMemory } from '../../src/ui/noticeMemory';
import { MemoryStore } from '../helpers/context';

describe('how often a notice comes', () => {
  it('closed once: not that day. Closed twice: never', () => {
    const once = closeNotice(undefined, 'cache', '2026-12-24');
    expect(stillClosed(once, 'cache', '2026-12-24')).toBe(true);
    expect(stillClosed(once, 'cache', '2026-12-25')).toBe(false);
    expect(stillClosed(once, 'tests', '2026-12-24')).toBe(false);
    const twice = closeNotice(once, 'cache', '2026-12-25');
    expect(stillClosed(twice, 'cache', '2027-06-01')).toBe(true);
    let many = twice;
    for (let i = 0; i < 150; i++) many = closeNotice(many, `n${i}`, '2026-12-26');
    expect(Object.keys(many).length).toBe(100);
  });

  it('one offer a day', () => {
    expect(mayOffer({}, 'dictation')).toBe(true);
    const v = { offer: { key: 'dictation', day: '2026-12-24' } };
    expect(mayOffer(v, 'dictation', '2026-12-24')).toBe(true);
    expect(mayOffer(v, 'lesson', '2026-12-24')).toBe(false);
    expect(mayOffer(v, 'lesson', '2026-12-25')).toBe(true);
  });

  it('is kept over a restart', () => {
    const store = new MemoryStore();
    new NoticeMemory(store).close('env:codex:1');
    new NoticeMemory(store).offered('dictation');
    const after = new NoticeMemory(store);
    expect([after.closed('env:codex:1'), after.closed('env:codex:2')]).toEqual([true, false]);
    expect(after.view()).toEqual({ offer: { key: 'dictation', day: dayOf() } });
  });
});
