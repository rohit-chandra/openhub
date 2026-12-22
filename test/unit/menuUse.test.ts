import { describe, expect, it } from 'vitest';
import { COUNTED, countUse, menuUse, mostUsed } from '../../src/shared/menuUse';

describe('the rows of the "/" menu used most', () => {
  it('starts with the usual three', () => {
    expect(mostUsed({}, COUNTED)).toEqual(['history', 'changes', 'prompt-size']);
  });

  it('puts the most used first, fills up with the usual ones, and skips a row the menu does not have', () => {
    expect(mostUsed({ doctor: 1, usage: 4 }, COUNTED)).toEqual(['usage', 'doctor', 'history']);
    expect(mostUsed({ agent: 9, usage: 4 }, COUNTED.filter((id) => id !== 'agent'))).toEqual(['usage', 'history', 'changes']);
    expect(mostUsed({ feedback: 2, attach: 2 }, COUNTED)).toEqual(['attach', 'feedback', 'history']);
  });

  it('counts known rows only, and halves all counts before they grow big', () => {
    const none = {};
    expect(countUse(none, 'avatar')).toBe(none);
    expect(countUse(none, '__proto__')).toBe(none);
    expect(countUse({ usage: 1 }, 'usage')).toEqual({ usage: 2 });
    expect(countUse({ usage: 100, doctor: 1, new: 30 }, 'usage')).toEqual({ usage: 50, new: 15 });
  });

  it('reads storage with care', () => {
    expect(menuUse({ usage: 3.7, history: 'many', gone: 5, doctor: -1, new: 1e9 })).toEqual({ usage: 3, new: 100 });
    expect(menuUse('x')).toEqual({});
  });
});
