import { describe, expect, it } from 'vitest';
import { DESIGN_LANG, MAX_BOARDS, applyDesignUpdate, backToBox, collectDesigns, designBuildPrompt, designChangePrompt, designPage, designPrompt, designUpdate, drawable, slug, splitDesigns, wantsDesign, withDesignInstructions } from '../../src/shared/design';
import type { DesignView } from '../../src/shared/design';
import { DESIGN_MARKER, previewPrompt, splitPreviewPrompt } from '../../src/shared/htmlPreview';
import { promptText } from '../../src/shared/rewind';
import type { ChatMessage } from '../../src/shared/types';

const F = '```';
const block = (attrs: string, html: string) => `${F}${DESIGN_LANG} ${attrs}\n${html}\n${F}`;
const reply = (id: string, text: string, done = true): ChatMessage => ({ id, sessionId: 's', role: 'assistant', createdAt: 1, ...(done ? { completedAt: 2 } : {}), parts: [{ id: `${id}p`, type: 'text', text }] });

describe('design blocks in a reply', () => {
  it('reads words, details and markup', () => {
    const t = splitDesigns(`Two ideas.\n\n${block('title="Sign in" id="A" of="2" name="plain" width="390" height="700"', '<div>a</div>')}\n\n${block("title='Sign in' id=B name=“big picture”", '<div>b</div>')}\n\nPick one.`);
    expect(t.before).toBe('Two ideas.\n\n');
    expect(t.after).toBe('Pick one.');
    expect(t.blocks).toEqual([
      { title: 'Sign in', id: 'A', name: 'plain', of: 2, width: 390, height: 700, html: '<div>a</div>\n', open: false },
      { title: 'Sign in', id: 'B', name: 'big picture', width: 390, height: 760, html: '<div>b</div>\n', open: false },
    ]);
  });

  it('at every length of a growing reply, never shows the fence or half its line', () => {
    const text = `Here.\n\n${block('title="Sign in" id="A"', '<div>\n<p>a</p>\n</div>')}\nDone.`;
    let html = '';
    for (let i = 0; i <= text.length; i++) {
      const t = splitDesigns(text.slice(0, i), true);
      expect(t.before + t.after, String(i)).not.toMatch(/`|openhub|title=/);
      const now = t.blocks[0]?.html ?? '';
      // A closing fence that is half there may show for a moment in the markup; `drawable` holds nothing of it back, so it must not stay.
      if (!/`+$/.test(now) && !/`+$/.test(html)) expect(now.startsWith(html.trimEnd())).toBe(true);
      html = now;
    }
    expect(html).toBe('<div>\n<p>a</p>\n</div>\n');
  });

  it('leaves ordinary code alone', () => {
    const text = `Run it:\n\n${F}bash\nnpm test\n${F}\nand \`openhub-design\` is a word.`;
    expect(splitDesigns(text, true)).toEqual({ before: text, blocks: [], after: '' });
    expect(splitDesigns(`${F}openhub-designs\nx\n${F}`).blocks).toEqual([]);
  });

  it('keeps sizes and counts in bounds', () => {
    const [b] = splitDesigns(block('width="99999" height="-3" of="500"', 'x')).blocks;
    expect([b.width, b.height, b.of]).toEqual([1920, 760, MAX_BOARDS]);
  });
});

describe('the designs of a conversation', () => {
  it('a later block with the same title and id takes the earlier one\'s place', () => {
    const docs = collectDesigns([reply('1', `${block('title="Home" id="A"', 'one')}\n${block('title="Home" id="B" name="b"', 'two')}`), reply('2', block('title="home!" id="B"', 'three')), reply('3', block('title="Other"', 'x'))], false);
    expect(docs.map((d) => [d.key, d.of, d.boards.map((b) => `${b.id}:${b.name}:${b.html.trim()}`)])).toEqual([
      ['home', 2, ['A::one', 'B:b:three']],
      ['other', 1, ['A::x']],
    ]);
  });

  it('knows what is being drawn, and what was cut off', () => {
    const text = `${block('title="Home" id="A" of="3"', 'one')}\n${F}${DESIGN_LANG} title="Home" id="B"\n<div>`;
    const live = collectDesigns([reply('1', text, false)], true)[0];
    expect([live.of, live.boards.map((b) => [b.drawing, b.cut])]).toEqual([3, [[false, undefined], [true, undefined]]]);
    const stopped = collectDesigns([reply('1', text, true)], false)[0];
    expect([stopped.of, stopped.boards.map((b) => [b.drawing, b.cut])]).toEqual([2, [[false, undefined], [false, true]]]);
  });
});

describe('what is drawn of an unfinished design', () => {
  const html = '<style>a{color:red}</style><p class="x">Beds &amp; more</p><!-- c --><b>\u{1F600}!</b>';
  it('never half a tag, entity, style, comment or character', () => {
    let last = 0;
    for (let n = 0; n <= html.length; n++) {
      const cut = drawable(html, n);
      const part = html.slice(0, cut);
      expect(cut).toBeLessThanOrEqual(n);
      expect(cut, 'it only grows').toBeGreaterThanOrEqual(last);
      last = cut;
      expect(part.replace(/<style>[^]*?<\/style>|<!--[^]*?-->|<[^<>]*>/g, ''), String(n)).not.toMatch(/[<>]|&(?!amp;)|color|[\ud800-\udbff]$/);
    }
    expect(last).toBe(html.length);
  });
});

describe('what the canvas is sent', () => {
  const view = (html: string, over: Partial<DesignView> = {}): DesignView => ({ engine: 'codex', sessionId: 's', sessionTitle: '', docs: [{ key: 'a', title: 'A', of: 1, boards: [{ id: 'A', name: '', width: 1, height: 1, html, drawing: true }] }], busy: true, editsFiles: true, engineName: 'Codex', ...over });
  it('only the new characters while one is drawn, everything when more changed', () => {
    const a = view('<p>');
    const b = view('<p>Hi');
    const u = designUpdate(a, b)!;
    expect(u).toEqual({ type: 'designText', key: 'a', id: 'A', at: 3, text: 'Hi' });
    expect(applyDesignUpdate(a, u)).toEqual(b);
    expect(designUpdate(b, view('<p>Hi'))).toBeUndefined();
    expect(designUpdate(b, view('<p>Hi there', { busy: false }))?.type).toBe('designs');
    // One that does not fit (a piece was missed) changes nothing.
    expect(applyDesignUpdate(b, { type: 'designText', key: 'a', id: 'A', at: 99, text: 'x' })).toEqual(b);
  });
});

describe('asking for designs', () => {
  it.each(['Mock up a settings screen', 'can you create mocks-ups for this', 'create mocks for these before proceeding', 'show me a wireframe of the start page', 'Design a landing page for my bakery', 'give me three design options for the header', 'suggest a few layouts for the dashboard', 'can you design a new login screen'])('yes: %s', (m) => expect(wantsDesign(m)).toBe(true));
  it.each(['Mock the API in the unit tests', 'use a mock server', 'create mocks for the payment service', 'explain the design patterns here', 'Design a database schema for orders', 'fix the layout bug in the header', 'implement the mock-up from Figma', 'refactor design.ts', 'show me the design system docs', 'What does `mockup` do?', 'hello'])('no: %s', (m) => expect(wantsDesign(m)).toBe(false));

  it('adds the instructions once, and never shows them', () => {
    const sent = withDesignInstructions('Mock up a settings screen');
    expect(sent).toContain(DESIGN_MARKER);
    expect(withDesignInstructions(sent)).toBe(sent);
    expect(splitPreviewPrompt(sent)).toEqual({ text: 'Mock up a settings screen', preview: false });
    expect(promptText({ ...reply('u', sent), role: 'user' })).toBe('Mock up a settings screen');
    expect(designPrompt('  x ')).toMatch(/^x\n\n<!--/);
  });

  it('goes back into the message box as the user would type it', () => {
    const doc = { title: 'Home' };
    const board = { id: 'B', name: 'b', width: 390, height: 760 };
    expect(backToBox(designPrompt('a home screen'))).toBe('/design a home screen');
    expect(backToBox(previewPrompt('a chart'))).toBe('/preview a chart');
    expect(backToBox(designChangePrompt(doc, board, 'bigger', 'button "Go"', '<button>'))).toBe('Design B, button "Go":\nbigger');
    expect(backToBox(designBuildPrompt(doc, board, 'x.html'))).toBe('Build design B of "Home"');
    expect(backToBox('plain')).toBe('plain');
  });

  it('a change keeps the title and the id, whatever the title holds', () => {
    const doc = { title: 'The "new" home' };
    const text = designChangePrompt(doc, { id: 'B', name: 'a "b"', width: 390, height: 760 }, 'bigger');
    const line = /opening line: (.*?)\. It takes/.exec(text)![1];
    const [b] = splitDesigns(block(line, 'x')).blocks;
    expect([slug(b.title!), b.id]).toEqual([slug(doc.title), 'B']);
  });

  it('a page of its own, with the title escaped', () => {
    expect(designPage({ title: '<b>&' }, { id: 'A', name: '', width: 1, height: 1, html: '<p>x</p>', drawing: false })).toContain('<title>&lt;b>&amp;: A</title>');
  });
});
