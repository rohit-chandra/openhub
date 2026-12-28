import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SKILL = path.resolve('skills/pr-showcase');
const read = (f: string) => readFileSync(path.join(SKILL, f), 'utf8').replace(/\r/g, '');
const python = ['python3', 'python'].find((p) => spawnSync(p, ['-c', 'import sys; sys.exit(sys.version_info < (3, 9))']).status === 0);
const pillow = !!python && spawnSync(python, ['-c', 'import PIL']).status === 0;

/** OpenHub's own skill, as users install it. */
describe('the pr-showcase skill', () => {
  it('has a name, a short description, and files for everything it points to', () => {
    const md = read('SKILL.md');
    expect(md).toMatch(/^---\nname: pr-showcase\n/);
    expect(/\ndescription: (.*)\n/.exec(md)![1].length).toBeLessThan(400);
    const files = readdirSync(SKILL, { recursive: true }).map((f) => String(f).replaceAll('\\', '/'));
    for (const [, f] of md.matchAll(/`?((?:scripts|references)\/[\w-]+\.\w+)/g)) expect(files, f).toContain(f);
  });

  it('keeps the credits and the licence notices of the skills it is made of', () => {
    expect(read('SKILL.md')).toMatch(/author: Rohit Chandra\n.*Matt Pocock.*Dex Horthy.*Cristian Crețu/);
    for (const line of ['Copyright (c) 2026 Rohit Chandra', 'Copyright (c) 2026 Matt Pocock', 'Copyright (c) 2026 Cristian Crețu']) expect(read('LICENSE')).toContain(line);
    expect(read('LICENSE').match(/Permission is hereby granted/g)).toHaveLength(2);
    expect(read('scripts/web-frames.mjs')).toContain('Cristian Crețu');
  });

  describe.skipIf(!python)('its script', () => {
    let dir: string;
    const run = (...args: string[]) => {
      const r = spawnSync(python!, ['-B', path.join(SKILL, 'scripts/shots.py'), ...args], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      return { status: r.status, out: r.stdout + r.stderr };
    };
    const GOOD = 'The total wrapped under the button at 320 px. It now stays on one line.\n\n![The cart before and after](./cart.png)\n\n**Merge risk: low** · two-way door\n';
    const check = (body: string) => {
      writeFileSync(path.join(dir, 'body.md'), body);
      return run('check', 'body.md');
    };
    beforeAll(() => {
      dir = mkdtempSync(path.join(tmpdir(), 'pr-showcase-'));
      writeFileSync(path.join(dir, 'cart.png'), 'x');
    });
    afterAll(() => rmSync(dir, { recursive: true, force: true }));

    it('passes a good body, also with a picture in a code block', () => {
      expect(check(`${GOOD}\n\`\`\`md\n![](./example.png) <what>\n\`\`\`\n`)).toEqual({ status: 0, out: expect.stringMatching(/^ok/) });
    });

    it.each([
      ['a picture that is not there', GOOD.replace('cart.png', 'gone.png'), /file is missing: \.\/gone\.png/],
      ['no alt text', GOOD.replace('The cart before and after', ''), /no alt text/],
      ['no word on the risk', GOOD.replace(/\*\*Merge.*/, ''), /how risky/],
      ['a heading in place of the opening', `## Summary\n${GOOD}`, /does not open with a sentence/],
      ['text of the template', `${GOOD}\n<One sentence>\n`, /template/],
      ['a table without its line of dashes', `${GOOD}\n| Check | Result |\n| Unit tests | 12 passed |\n`, /no line of dashes/],
      ['an open code block', `${GOOD}\n\`\`\`\nx\n`, /not closed/],
    ])('stops at %s', (_what, body, says) => {
      const r = check(body);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(says);
    });

    it('has a hint for numbers that are not aligned right, and none for a table laid out as the skill says', () => {
      expect(check(`${GOOD}\n| | ms |\n|:--|:--|\n| Before | 2,983 |\n| After | 206 |\n`)).toEqual({ status: 0, out: expect.stringMatching(/align column 2 right/) });
      const tables = read('references/tables.md').replace(/!\[([^\]]*)\]\([^)]*\)/g, '![$1](./cart.png)');
      expect(check(`${GOOD}\n${tables.slice(tables.indexOf('## Checks'))}`)).toEqual({ status: 0, out: 'ok\n'.replace('\n', process.platform === 'win32' ? '\r\n' : '\n') });
    });

    it.skipIf(!pillow)('draws numbers as bars, and refuses what is not a number', () => {
      expect(run('numbers', '-o', 'n.png', '--title', 'Speed', '--row', 'First words|2,983|206|ms', '--row', 'Nothing yet|0|12').out).toMatch(/^n\.png: 1800x/);
      expect(run('numbers', '-o', 'n.png', '--row', 'First words|fast|206').status).not.toBe(0);
    });

    const FLOW = { title: 'A message', columns: [['chat'], ['host', 'gate'], ['engine']], nodes: { gate: 'Secret check | new here' }, new: ['gate'], steps: [['chat', 'host', 'sends the text'], ['host', 'gate', 'a key in it?'], ['gate', 'host', 'no'], ['host', 'engine', 'sends it on'], ['engine', 'chat', 'the reply']] };
    const flow = (spec: object) => {
      writeFileSync(path.join(dir, 'flow.json'), JSON.stringify(spec));
      const r = spawnSync(python!, ['-B', path.join(SKILL, 'scripts/flow.py'), 'flow.json', '-o', 'flow.gif', '--still', 'flow.png'], { cwd: dir, encoding: 'utf8', env: { ...process.env, PYTHONIOENCODING: 'utf-8' } });
      return { status: r.status, out: r.stdout + r.stderr };
    };
    it.skipIf(!pillow)('draws an animated diagram whose lines go round the boxes', () => {
      expect(flow(FLOW)).toEqual({ status: 0, out: expect.stringMatching(/^flow\.gif: 1000x\d+, .* 50 frames[\s\S]*flow\.png/) });
      const row = flow({ columns: [['a'], ['b'], ['c'], ['d']], steps: [['a', 'd', 'past two'], ['d', 'a', 'and back']] });
      expect(row).toEqual({ status: 0, out: expect.not.stringContaining('crosses') });
      // The example in the skill's own guide works as it is written.
      expect(flow(JSON.parse(/```json\n([\s\S]*?)```/.exec(read('references/diagrams.md'))![1])).status).toBe(0);
    }, 30_000);

    it.skipIf(!pillow).each([
      ['a box that is nowhere', { ...FLOW, steps: [['chat', 'moon', 'x']] }, /"moon" is not in the columns/],
      ['a step from a box to itself', { ...FLOW, steps: [['chat', 'chat', 'x']] }, /between two boxes/],
      ['words that do not fit', { ...FLOW, steps: [['chat', 'host', 'word '.repeat(60)]] }, /too long/],
      ['no steps', { columns: [['a']] }, /needs "columns" and "steps"/],
    ])('says what is wrong with a diagram: %s', (_what, spec, says) => {
      const r = flow(spec);
      expect(r.status).toBe(1);
      expect(r.out).toMatch(says);
      expect(r.out).not.toContain('Traceback');
    });

    it.skipIf(!pillow)('makes a GIF of one side, for something new', () => {
      spawnSync(python!, ['-c', "import os\nfrom PIL import Image\nos.makedirs('new')\nfor i in range(5): Image.new('RGB', (200, 100), (i * 50, 0, 0)).save(f'new/{i:04d}.png')"], { cwd: dir });
      expect(run('gif', 'new', '-o', 'new.gif').out).toMatch(/^new\.gif: .* 5 frames/);
    });

    it.skipIf(!pillow)('puts two folders of frames into one GIF at the right speed, and says when nothing changed', () => {
      const made = spawnSync(python!, ['-c', "import os\nfrom PIL import Image\nfor d in 'ab':\n  os.makedirs(d)\n  for i in range(12):\n    x = Image.new('RGB', (200, 100), 'white')\n    if d == 'b': x.paste((0, 0, 200), (i * 10, 20, i * 10 + 30, 60))\n    x.save(f'{d}/{i:04d}.png')"], { cwd: dir });
      expect(made.status).toBe(0);
      expect(run('pair', 'a', 'b', '-o', 'x.gif', '--fps', '60', '--hold', '0').out).toMatch(/differs most in frame \d+/);
      const total = spawnSync(python!, ['-c', "from PIL import Image\ng = Image.open('x.gif'); t = 0\nfor i in range(g.n_frames): g.seek(i); t += g.info['duration']\nprint(t)"], { cwd: dir, encoding: 'utf8' });
      expect(total.stdout.trim()).toBe('200');
      expect(run('pair', 'a/0000.png', 'a/0001.png', '-o', 'same.png').out).toMatch(/look the same/);
    });
  });
});
