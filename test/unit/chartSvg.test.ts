import { describe, expect, it } from 'vitest';
import { axisLabels, chartFileName, chartPart, chartRange, chartSvg, linePath, pieRows } from '../../src/shared/chartSvg';
import { parseChart } from '../../src/shared/visuals';
import type { ChartSpec } from '../../src/shared/visuals';

const spec = (over: object = {}) => parseChart(JSON.stringify({ type: 'line', title: 'Load & "more"', unit: 'ms', labels: ['a', 'b', 'c', 'd'], series: [{ name: 'x', values: [1, null, 3, 4] }, { name: 'y', values: [10, 20, 30, 40] }], ...over })) as ChartSpec;
const ink = { text: '#fff', muted: '#999', border: '#444', background: '#000', series: ['#1', '#2', '#3', '#4', '#5', '#6', '#7', '#8'] };

describe('the part of a chart on screen', () => {
  it('keeps every series its own colour when others are hidden', () => {
    const p = chartPart(spec(), 1, 2, new Set([0]));
    expect(p.keys).toEqual([1]);
    expect(p.spec).toMatchObject({ labels: ['b', 'c'], series: [{ name: 'y', values: [20, 30] }] });
    expect(chartSvg(p.spec, p.keys, 'line', ink)).toContain('stroke="#2"');
  });
  it('starts bars at zero and lets a line far from it breathe', () => {
    const far = spec({ series: [{ name: 'x', values: [990, 995, 1000, 1001] }] });
    expect(chartRange(far, false)).toEqual([990, 1001]);
    expect(chartRange(far, true)).toEqual([0, 1001]);
    expect(chartRange(spec({ series: [{ name: 'x', values: [-5, 3, null, null] }] }), true)).toEqual([-5, 3]);
    expect(chartRange({ ...far, series: [{ name: 'x', values: [null] }] }, false)).toEqual([0, 1]);
  });
  it('names as many labels as fit', () => {
    const days = Array.from({ length: 31 }, (_, i) => `Dec ${i + 1}`);
    expect(axisLabels(days, 2000)).toHaveLength(31);
    const few = axisLabels(days, 260);
    expect(few[0]).toBe(0);
    expect(few.length).toBeLessThanOrEqual(5);
    expect(axisLabels(['only'], 10)).toEqual([0]);
    expect(axisLabels([], 10)).toEqual([]);
  });
});

describe('a chart as a picture', () => {
  it('leaves a gap where a number is missing', () => expect(linePath([1, null, 3, 4], (i) => i, (v) => v)).toBe('M0 1M2 3L3 4'));
  it('is one SVG without markup from the model', () => {
    for (const type of ['line', 'bar', 'pie'] as const) {
      const s = spec({ type, title: '<script>x</script>', note: 'a & b', labels: ['<b>', '"q"', 'c', '\u0000d'], ...(type === 'pie' ? { series: [{ name: 'x', values: [1, 2, 3, 0] }] } : {}) });
      const svg = chartSvg(s, [0, 1], type, ink);
      expect(svg).toMatch(/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
      expect(svg).not.toMatch(/<script|<b>|NaN|undefined|Infinity/);
      expect(svg).not.toContain('\u0000');
      expect(svg).toContain('&#60;script&#62;');
    }
  });
  it('folds many shares into Other', () => {
    const rows = pieRows(spec({ type: 'pie', labels: Array.from({ length: 12 }, (_, i) => `s${i}`), series: [{ name: 'x', values: Array(12).fill(1) }] }));
    expect(rows).toHaveLength(8);
    expect(rows[7]).toEqual({ label: 'Other (5)', value: 5 });
  });
  it('gets a file name from its title', () => {
    expect(chartFileName('Response time / route: v2')).toBe('response-time-route-v2');
    expect(chartFileName('../../etc')).toBe('etc');
    expect(chartFileName(undefined)).toBe('chart');
  });
});
