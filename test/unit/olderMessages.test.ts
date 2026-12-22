import { describe, expect, it } from 'vitest';
import { GROUP, groupRows, openingGroup } from '../../webview/src/olderMessages';
import type { Group } from '../../webview/src/olderMessages';

const rows = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => [{ id: `m${from + i}` }]);
const spans = (groups: Group<{ id: string }[]>[]) => groups.map((g) => [g.key, g.rows[0][0].id, g.rows.length]);

describe('groups of messages', () => {
  it('keeps every group whose rows did not change', () => {
    const all = rows(0, 100);
    const a = groupRows(all, []);
    expect(spans(a)).toEqual([[0, 'm0', 40], [1, 'm40', 40], [2, 'm80', 20]]);
    const b = groupRows([...all.slice(0, 99), [{ id: 'm99' }]], a);
    expect(b[0]).toBe(a[0]);
    expect(b[1]).toBe(a[1]);
    expect(b[2]).not.toBe(a[2]);
  });

  it('puts older rows in groups of their own, so those on the page keep theirs', () => {
    const page = rows(50, 100);
    const a = groupRows(page, []);
    const b = groupRows([...rows(0, 50), ...page], a);
    expect(spans(b)).toEqual([[-2, 'm0', 10], [-1, 'm10', 40], [0, 'm50', 40], [1, 'm90', 10]]);
    expect(b[2]).toBe(a[0]);
    expect(b[3]).toBe(a[1]);
  });

  it('opens with the last group, or two when the last is short', () => {
    expect(openingGroup(groupRows(rows(0, 3 * GROUP), []))).toBe(2);
    expect(openingGroup(groupRows(rows(0, 3 * GROUP + 5), []))).toBe(2);
    expect(openingGroup(groupRows(rows(0, 4), []))).toBe(0);
    expect(openingGroup([])).toBe(0);
  });
});
