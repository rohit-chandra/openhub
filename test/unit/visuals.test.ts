import { describe, expect, it } from 'vitest';
import { VISUAL_MARKER, previewPrompt, splitPreviewPrompt } from '../../src/shared/htmlPreview';
import { promptText } from '../../src/shared/rewind';
import { cleanMessageText, isWeakTitle } from '../../src/shared/sessionTitle';
import { chartNumber, isChartLang, isLiveLang, niceTicks, parseChart, visualInstructions, wantsVisual, withVisualInstructions } from '../../src/shared/visuals';

describe('when the model is told about visuals', () => {
  it.each([
    'Show me how a planetary gear works in 3D',
    'Draw how a hash ring spreads keys when I add servers',
    'Make a hero image for the docs: a lighthouse at dusk',
    'Chart time to first text, native against OpenHub',
    'visualize the sorting algorithm',
    'can you give me an interactive simulation of a pendulum?',
    'explain TCP slow start with an animation',
    'plot these numbers: 1, 4, 9',
    'I want a pie chart of disk use',
    'The live visual in your last reply did not work: x is not a function. Please fix it.',
  ])('yes: %s', (m) => expect(wantsVisual(m)).toBe(true));
  it.each([
    'Fix the failing test in src/auth.ts',
    'hi',
    'rename the graph module',
    'add a chart component to src/components/Dashboard.tsx',
    'why does the dependency graph have a cycle?',
    'commit and push',
    'Explain this function',
    'the drawer does not close',
    'Update the image tag in the dockerfile',
    'what does `draw a chart` do in this script?',
  ])('no: %s', (m) => expect(wantsVisual(m)).toBe(false));

  it('adds nothing to other messages, and hides what it adds', () => {
    expect(withVisualInstructions('Fix the tests', true)).toBe('Fix the tests');
    const sent = withVisualInstructions('Draw me a pendulum', true);
    expect(sent.startsWith(`Draw me a pendulum\n\n${VISUAL_MARKER}\n`)).toBe(true);
    expect(sent).toContain('`openhub-visual`');
    expect(sent).toContain('never claim to have made an image');
    expect(splitPreviewPrompt(sent)).toEqual({ text: 'Draw me a pendulum', preview: false });
    expect(withVisualInstructions(sent, true)).toBe(sent);
    expect(withVisualInstructions(previewPrompt('draw me a chart'), true)).toBe(previewPrompt('draw me a chart'));
    expect(cleanMessageText(sent)).toBe('Draw me a pendulum');
    expect(isWeakTitle('Draw me a pendulum', sent)).toBe(true);
    expect(promptText({ id: 'u', sessionId: 's', role: 'user', createdAt: 0, parts: [{ id: 'p', type: 'text', text: sent }] })).toBe('Draw me a pendulum');
  });
  it('does not offer to run code when live visuals are off', () => {
    expect(visualInstructions(false)).not.toContain('openhub-visual');
    expect(visualInstructions(false)).toContain('openhub-chart');
  });
  it('knows its languages', () => {
    expect(isLiveLang('openhub-visual')).toBe(true);
    expect(isLiveLang('html')).toBe(false);
    expect(isChartLang('OpenHub-Chart x')).toBe(true);
  });
});

describe('chart data', () => {
  const bad = (v: unknown) => (parseChart(typeof v === 'string' ? v : JSON.stringify(v)) as { error: string }).error;
  it('reads a chart, with gaps where numbers are missing', () => {
    expect(parseChart(JSON.stringify({ type: 'line', title: 'T', unit: 'ms', labels: ['a', 2, 'c'], series: [{ name: 'x', values: [1, '2.5', 'n/a'] }, { data: [3] }] }))).toEqual({
      type: 'line', title: 'T', unit: 'ms', note: undefined, labels: ['a', '2', 'c'],
      series: [{ name: 'x', values: [1, 2.5, null] }, { name: 'Series 2', values: [3, null, null] }],
    });
    expect(parseChart('{"type":"donut","data":[{"label":"a","value":1}]}')).toMatchObject({ type: 'pie', labels: ['a'], series: [{ values: [1] }] });
  });
  it('says what is wrong', () => {
    expect(bad('{type:bar}')).toMatch(/not valid JSON/);
    expect(bad([])).toMatch(/not a chart/);
    expect(bad(null)).toMatch(/not a chart/);
    expect(bad({ type: 'radar', labels: ['a'], series: [{ values: [1] }] })).toMatch(/"radar"/);
    expect(bad({ labels: [], series: [] })).toMatch(/no labels/);
    expect(bad({ labels: ['a'], series: [{ values: ['x'] }] })).toMatch(/no numbers/);
    expect(bad({ type: 'pie', labels: ['a', 'b'], series: [{ values: [1, -1] }] })).toMatch(/negative/);
    expect(bad({ type: 'pie', labels: ['a'], series: [{ values: [1] }, { values: [1] }] })).toMatch(/one series/);
    expect(bad({ labels: Array(600).fill('a'), series: [{ values: [1] }] })).toMatch(/too much/);
    expect(bad({ labels: ['a'], series: [{ values: [Infinity] }] })).toMatch(/no numbers/);
  });
  it('makes round ticks and readable numbers', () => {
    expect(niceTicks(0, 344)).toEqual([0, 100, 200, 300, 400]);
    expect(niceTicks(-3, 7)).toEqual([-5, -2.5, 0, 2.5, 5, 7.5]);
    expect(niceTicks(5, 5).length).toBeGreaterThan(1);
    expect(chartNumber(12, '%')).toBe('12%');
    expect(chartNumber(-3, '$')).toBe('-$3');
    expect(chartNumber(null)).toBe('no number');
  });
});
