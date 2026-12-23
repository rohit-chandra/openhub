import { readFileSync } from 'node:fs';
import nspell from 'nspell';
import { describe, expect, it } from 'vitest';
import { bestFixes, isRight, looksEnglish, wordsToCheck } from '../../src/shared/spelling';

/** The dictionary the worker has. */
const dir = 'node_modules/dictionary-en/index';
const spell = nspell(readFileSync(`${dir}.aff`, 'utf8'), readFileSync(`${dir}.dic`, 'utf8'));
const has = (w: string) => spell.correct(w);
const words = (t: string) => wordsToCheck(t).map((w) => w.text);
const wrong = (t: string) => words(t).filter((w) => !isRight(w, has));
/** What the message box marks. */
const marked = (t: string) => (looksEnglish(words(t).length, wrong(t).length) ? wrong(t) : []);

describe('what is checked', () => {
  it('prose only: no code, paths, addresses, mentions, commands, names or options', () => {
    expect(words('run `npm tset` in src/ui/contrller.ts, see https://exmaple.com/abuot and @docs/raedme.md or mail bob@exmaple.com')).toEqual(['run', 'see', 'and', 'mail']);
    expect(words('/reveiw the chnages')).toEqual(['the', 'chnages']);
    expect(words('use --dry-rnu and fooBar, foo_bar, foo.bar, foo(), $HOEM, #isue and API for OpenHub')).toEqual(['use', 'and', 'and', 'for']);
    expect(words('```\nsoem code\n```\nthen fix it')).toEqual(['then', 'fix']);
    expect(words('ask Manoghna about it. Teh second')).toEqual(['ask', 'about', 'Teh', 'second']);
  });
  it('finds each word where it stands', () => {
    const t = 'add the tickcts, the tickcts!';
    for (const w of wordsToCheck(t)) expect(t.slice(w.start, w.end)).toBe(w.text);
    expect(wordsToCheck(t).filter((w) => w.text === 'tickcts').map((w) => w.start)).toEqual([8, 21]);
  });
});

describe('what is right', () => {
  it('British and American, chat words and the words of this work', () => {
    const fine = "colour favourite behaviour organise organisation analyse centre travelled cancelling modelling defence catalogue grey towards whilst greyish don't it's user's servers' config webhooks refactored timestamps btw asap monday english postgres async localhost linter repo's the auth middleware";
    expect(wrong(fine)).toEqual([]);
  });
  it('marks the slips people make', () => {
    const slips = 'tickcts descripton teh recieve definately seperate occured enviroment wich becuase functoin alot dont thier untill refactr databse authetication implment paramter respone libary sucessfully commited';
    expect(slips.split(' ').filter((w) => isRight(w, has))).toEqual([]);
  });
  it('is quiet in other languages, and where nearly every word is unknown', () => {
    expect(marked('kannst du bitte die Rechnung noch einmal prüfen und den Fehler beheben')).toEqual([]);
    expect(marked('puedes revisar la factura otra vez y corregir el error por favor')).toEqual([]);
    expect(marked('meeru e file ni okkasari chudandi mariyu sari cheyandi')).toEqual([]);
    expect(marked('請修正這個錯誤 and run tests')).toEqual([]);
    expect(marked('can you add all the tickcts with ticket descripton and links')).toEqual(['tickcts', 'descripton']);
  });
  it('leaves nearly every word of real technical writing alone', () => {
    // This project's own documents: 40,000 words about engines, webviews and sandboxes. Real slips would be few.
    let checked = 0;
    const bad: string[] = [];
    for (const f of ['README.md', 'CHANGELOG.md', 'docs/GUIDE.md', 'docs/ARCHITECTURE.md', 'CONTRIBUTING.md']) {
      for (const line of readFileSync(f, 'utf8').replace(/```[\s\S]*?```/g, '').split('\n')) {
        const w = words(line.replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/<[^>]*>/g, ' ').replace(/^>\s?/, ''));
        checked += w.length;
        bad.push(...w.filter((x) => !isRight(x, has)));
      }
    }
    const counts = Object.entries(bad.reduce<Record<string, number>>((n, w) => ({ ...n, [w.toLowerCase()]: (n[w.toLowerCase()] ?? 0) + 1 }), {})).sort((a, b) => b[1] - a[1]);
    expect(checked).toBeGreaterThan(20_000);
    expect(bad.length / checked, counts.slice(0, 40).map(([w, n]) => `${w} ${n}`).join(', ')).toBeLessThan(0.002);
  });
});

describe('the fixes offered', () => {
  const first = (w: string) => bestFixes(w, spell.suggest(w.toLowerCase()), has)[0];
  it.each([
    ['teh', 'the'], ['Teh', 'The'], ['tickcts', 'tickets'], ['descripton', 'description'], ['recieve', 'receive'], ['wich', 'which'], ['thier', 'their'], ['dont', "don't"], ['alot', 'a lot'], ['functoin', 'function'], ['definately', 'definitely'],
    ['databse', 'database'], ['enviroment', 'environment'], ['implment', 'implement'], ['paramter', 'parameter'], ['webhok', 'webhook'], ['respone', 'response'], ['commited', 'committed'], ['libary', 'library'], ['authetication', 'authentication'], ['refactr', 'refactor'], ['fucntion', 'function'], ['chnages', 'changes'],
  ])('%s → %s', (w, fix) => expect(first(w)).toBe(fix));
  it('at most four, none of them a name for a common word, and none for noise', () => {
    for (const w of ['tickcts', 'wrk', 'serach', 'tset']) {
      const f = bestFixes(w, spell.suggest(w), has);
      expect(f.length).toBeLessThanOrEqual(4);
      expect(f.filter((x) => /^[A-Z]/.test(x)), `${w}: ${f.join(', ')}`).toEqual([]);
    }
    expect(bestFixes('qwxzptk', spell.suggest('qwxzptk'), has)).toEqual([]);
  });
});
