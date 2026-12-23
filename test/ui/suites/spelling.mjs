// Spelling in the message box: always on, for every engine, with the page's real security policy.
import { readFileSync } from 'node:fs';

export default async function ({ test, open, sleep, assert, fixtures }) {
  const marks = (t) => t.page.$$eval('.spell-marks mark', (els) => els.map((e) => e.textContent));
  const until = async (t, want) => {
    for (let i = 0; i < 100; i++) {
      if (JSON.stringify(await marks(t)) === JSON.stringify(want)) return;
      await sleep(50);
    }
    assert.deepEqual(await marks(t), want);
  };
  const value = (t) => t.page.$eval('.composer textarea', (e) => e.value);

  await test('spelling: slips are marked where they stand, fixed from the list, and undone like typing', async () => {
    const t = await open('dark', 900, 640);
    await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'idle' } });
    await t.page.focus('.composer textarea');
    await t.page.keyboard.type('can you add all the tickcts i worked on with ticket descripton and links ');
    await until(t, ['tickcts', 'descripton']);
    assert.equal(await t.page.$eval('.composer textarea', (e) => e.getAttribute('spellcheck')), 'false', 'only one checker draws lines');
    // The line is under the word: what the browser finds at its place is the word in the text area.
    const gap = await t.page.evaluate(() => {
      const ta = document.querySelector('.composer textarea');
      const m = document.querySelector('.spell-marks mark').getBoundingClientRect();
      const c = document.createElement('canvas').getContext('2d');
      const cs = getComputedStyle(ta);
      c.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      const at = ta.value.indexOf('tickcts');
      const left = ta.getBoundingClientRect().left + parseFloat(cs.paddingLeft) + parseFloat(cs.borderLeftWidth) + c.measureText(ta.value.slice(0, at)).width;
      return [Math.abs(m.left - left), Math.abs(m.width - c.measureText('tickcts').width)];
    });
    assert.ok(gap[0] < 3 && gap[1] < 2, `the mark is on its word (${gap.map((g) => g.toFixed(1))})`);
    await t.shot('sp-01-marks-dark');
    const spot = (i) => t.page.evaluate((n) => ((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))(document.querySelectorAll('.spell-marks mark')[n].getBoundingClientRect()), i);
    let p = await spot(0);
    await t.page.mouse.click(p.x, p.y);
    await t.page.waitForSelector('.spell-row.fix');
    assert.equal(await t.page.$eval('.spell-row.on span', (e) => e.textContent), 'tickets');
    assert.deepEqual((await t.page.$$eval('.spell-row:not(.fix) span', (els) => els.map((e) => e.textContent))), ['Add to my dictionary', 'Ignore in this message']);
    await t.shot('sp-02-fixes-dark');
    await t.clearPosted();
    await t.page.keyboard.press('Enter');
    assert.match(await value(t), /all the tickets i worked/);
    assert.deepEqual(await t.posted('send'), [], 'Enter took the fix and did not send');
    await until(t, ['descripton']);
    await t.page.keyboard.down('Control');
    await t.page.keyboard.press('z');
    await t.page.keyboard.up('Control');
    assert.match(await value(t), /all the tickcts i worked/);
    await until(t, ['tickcts', 'descripton']);
    // Without the mouse: F7 goes from slip to slip, Escape leaves the list and nothing else.
    await t.page.keyboard.press('Home');
    await t.page.keyboard.press('F7');
    await t.page.keyboard.press('F7');
    await t.page.waitForFunction(() => document.querySelector('.spell-row.fix.on span')?.textContent === 'description');
    await t.page.keyboard.press('Escape');
    assert.equal(await t.page.$('.spell-menu'), null);
    // Enter with no list open sends, slips and all.
    await t.page.keyboard.press('Enter');
    assert.equal((await t.posted('send')).length, 1);
    await until(t, []);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('spelling: the word being typed waits, my words and ignored ones are right, code and commands are left alone', async () => {
    const t = await open('light', 420, 640);
    await t.host({ type: 'state', state: { ...fixtures.conversation, engine: 'codex', activity: 'busy' } });
    await t.page.focus('.composer textarea');
    await t.page.keyboard.type('fix the enviroment');
    await sleep(600);
    assert.deepEqual(await marks(t), [], 'not while it is being typed');
    await until(t, ['enviroment']);
    await t.page.keyboard.type(' of zorblat and frobnix, not `soem code`, see src/contrller.ts ');
    await until(t, ['enviroment', 'zorblat', 'frobnix']);
    const click = async (word, row) => {
      const p = await t.page.evaluate((w) => ((r) => ({ x: r.x + r.width / 2, y: r.y + r.height / 2 }))([...document.querySelectorAll('.spell-marks mark')].find((m) => m.textContent === w).getBoundingClientRect()), word);
      await t.page.mouse.click(p.x, p.y);
      await t.page.waitForSelector('.spell-menu .spell-row');
      const inside = await t.page.evaluate(() => { const m = document.querySelector('.spell-menu').getBoundingClientRect(); return m.left >= 0 && m.right <= window.innerWidth && m.top >= 0; });
      assert.ok(inside, 'the list fits the panel');
      await t.page.evaluate((r) => [...document.querySelectorAll('.spell-row')].find((b) => b.textContent.startsWith(r)).click(), row);
    };
    await click('zorblat', 'Add to my dictionary');
    assert.deepEqual(await t.posted('spellAdd'), [{ type: 'spellAdd', word: 'zorblat' }]);
    await t.host({ type: 'patch', patch: { spellWords: ['zorblat'] } });
    await until(t, ['enviroment', 'frobnix']);
    await click('frobnix', 'Ignore in this message');
    await until(t, ['enviroment']);
    // A shell command is not prose.
    await t.page.$eval('.composer textarea', (el) => { el.focus(); el.select(); });
    await t.page.keyboard.type('!gti statsu chekc ');
    await sleep(700);
    assert.deepEqual(await marks(t), []);
    // Another language: no lines at all.
    await t.page.$eval('.composer textarea', (el) => { el.focus(); el.select(); });
    await t.page.keyboard.type('kannst du bitte die Rechnung noch einmal ansehen ');
    await sleep(700);
    assert.deepEqual(await marks(t), []);
    assert.deepEqual(t.consoleErrors, []);
    await t.page.close();
  });

  await test('spelling: a tall message keeps its lines under the words while it scrolls, and typing stays quick', async () => {
    const t = await open('dark', 420, 560);
    await t.host({ type: 'state', state: { ...fixtures.conversation, activity: 'idle' } });
    await t.page.focus('.composer textarea');
    const long = Array.from({ length: 40 }, (_, i) => `Line ${i} is about the invoice and the ${i % 10 ? 'total' : 'recieved'} amount.`).join('\n');
    await t.page.evaluate((x) => document.execCommand('insertText', false, `${x}\n`), long);
    await until(t, ['recieved', 'recieved', 'recieved', 'recieved']);
    const off = await t.page.evaluate(async () => {
      const ta = document.querySelector('.composer textarea');
      ta.scrollTop = 120;
      await new Promise((r) => requestAnimationFrame(() => setTimeout(r, 30)));
      const lh = parseFloat(getComputedStyle(ta).lineHeight);
      const m = document.querySelectorAll('.spell-marks mark')[1].getBoundingClientRect();
      const line = (m.top + m.height / 2 - ta.getBoundingClientRect().top + ta.scrollTop - parseFloat(getComputedStyle(ta).paddingTop)) / lh;
      return { line, clipped: getComputedStyle(document.querySelector('.spell-marks')).overflow, inside: document.querySelector('.spell-marks').getBoundingClientRect().height <= ta.getBoundingClientRect().height + 1 };
    });
    assert.ok(Math.abs((off.line % 1) - 0.5) < 0.2, `on a line of the text (${off.line})`);
    assert.ok(off.inside && off.clipped === 'hidden');
    const slow = await t.page.evaluate(async () => {
      const ta = document.querySelector('.composer textarea');
      ta.setSelectionRange(ta.value.length, ta.value.length);
      const times = [];
      for (let i = 0; i < 30; i++) {
        const a = performance.now();
        document.execCommand('insertText', false, 'w ');
        await new Promise((r) => setTimeout(r, 0));
        times.push(performance.now() - a);
      }
      return times.sort((x, y) => x - y)[Math.floor(times.length * 0.8)];
    });
    assert.ok(slow < 50, `a key takes ${slow.toFixed(0)} ms`);
    await t.page.close();
  });

  await test('spelling: the page may start the worker, and only that', async () => {
    const csp = /const csp = \[([\s\S]*?)\]\.join/.exec(readFileSync('src/ui/chatView.ts', 'utf8'))[1];
    assert.match(csp, /`worker-src blob:`/);
    assert.match(csp, /`default-src 'none'`/);
    assert.ok(!/connect-src|script-src[^`]*blob/.test(csp));
    const t = await open();
    const works = await t.page.evaluate(async () => {
      const f = document.createElement('iframe');
      f.srcdoc = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-x'; worker-src blob:"><script nonce="x">try { const w = new Worker(URL.createObjectURL(new Blob(["fetch('https://example.com').then(() => postMessage('net'), () => postMessage('blocked'))"]))); w.onmessage = (e) => parent.postMessage({ spell: e.data }, '*'); } catch (e) { parent.postMessage({ spell: String(e) }, '*'); }</script>`;
      const answer = new Promise((r) => window.addEventListener('message', (e) => e.data?.spell && r(e.data.spell)));
      document.body.append(f);
      return Promise.race([answer, new Promise((r) => setTimeout(() => r('nothing'), 5000))]);
    });
    assert.equal(works, 'blocked', 'the worker runs, and has no network');
    await t.page.close();
  });
}
