import { describe, expect, it } from 'vitest';
import { Refused, TICK, inlineSafe, instrument, isThreeUrl, riskyPattern } from '../../webview/src/visual/instrument';

/**
 * Runs guarded code with a guard that gives up after `limit` calls, as the real one does after a
 * second, and goes on refusing. Resolves to 'stopped' when it had to.
 */
async function run(source: string, limit = 5000): Promise<{ how: string; ticks: number; log: unknown[] }> {
  const { code } = instrument(source);
  const HALT = { halt: true };
  const log: unknown[] = [];
  let ticks = 0;
  let stopped = false;
  const tick = () => {
    if (stopped || ++ticks > limit) {
      stopped = true;
      throw HALT;
    }
  };
  try {
    await new Function(TICK, 'log', `return (async function(){${code}\n})()`)(tick, (v: unknown) => log.push(v));
    return { how: stopped ? 'stopped' : 'finished', ticks, log };
  } catch (err) {
    return { how: err === HALT ? 'stopped' : String(err), ticks, log };
  }
}

describe('the loop guard', () => {
  it.each([
    ['while', 'while (true) {}'],
    ['while without a body', 'while (true);'],
    ['for', 'for (;;) {}'],
    ['for without a body', 'for (;;);'],
    ['do', 'do {} while (true)'],
    ['do without braces', 'let i = 0; do i++; while (true)'],
    ['a single statement as body', 'let i = 0; for (;;) i++;'],
    ['work in the test only', 'let i = 0; while (i++ >= 0);'],
    ['nested, with labels', 'outer: for (;;) { for (;;) { continue outer; } }'],
    ['for of a generator', 'function* g() { while (true) yield 1; } for (const x of g()) {}'],
    ['spread of a generator', 'function* g() { for (;;) yield 1; } [...g()];'],
    ['a hand-made iterator', 'const it = { [Symbol.iterator]() { return this; }, next() { return { done: false }; } }; for (const x of it);'],
    ['a catch around it', 'while (true) { try { while (true) {} } catch {} }'],
    ['a finally that goes on', 'outer: for (;;) { try { for (;;) {} } finally { continue outer; } }'],
    ['recursion that swallows overflows', 'const f = () => { try { f(); } catch { f(); } }; f();'],
    ['arrows without braces', 'const f = (n) => n ? g(n) : g(n), g = (n) => f(n); for (;;) { try { f(1) } catch {} }'],
    ['methods, getters and classes', 'class A { get x() { return this.x; } m() { try { return this.x; } catch { return this.m(); } } } new A().m();'],
    ['an endless chain of promises', 'async function f() { await 0; return f(); } await f();'],
    ['await in a loop', 'for (;;) await 0;'],
    ['callbacks of built-ins', 'const a = [1]; a.forEach((x) => a.push(x)); const s = new Set([1]); s.forEach((x) => { s.delete(x); s.add(x); });'],
    ['a function in a default value', 'const f = (a = (() => { for (;;) {} })()) => a; f();'],
    ['inside a template', '`${(() => { while (1); })()}`;'],
    ['escaped keywords and odd spacing', 'for\n(\n;;\n)\n/* { */ // }\n{ /* ; */ }'],
  ])('stops %s', async (_name, source) => {
    expect((await run(source)).how).toBe('stopped');
  });

  it('leaves the meaning of ordinary code alone', async () => {
    const source = `
      'use strict';
      const add = (a, b) => a + b, make = (x) => ({ x }), nest = (a) => (b) => a * b, pair = (a) => (a, [a, a]);
      function strict() { 'use strict'; return this === undefined; }
      let total = 0;
      for (let i = 0; i < 5; i++) if (i % 2) continue; else total += i;
      for (const k in { a: 1, b: 2 }) total += k.length;
      let n = 3; while (n) n--; do n++; while (n < 4)
      if (total) for (const x of [1, 2]) total += x; else total = -1;
      class A { static s = 1; #p = 2; get p() { return this.#p; } static { A.s++; } constructor() { this.q = add(1, 1); } }
      class B extends A { constructor() { super(); this.r = 1; } }
      function* g() { yield 1; yield* [2, 3]; }
      const { x: { y = 7 } = {} } = {};
      log([total, n, add(1, 2), make(4).x, nest(2)(3), pair(1).length, strict(), A.s, new B().p, new B().q, [...g()].length, y, await (async () => 9)()]);
      log(\`\${[1, 2].map((v) => v * 2)}\`);
      log(/<\\/script>/.test('</script>') && '<!-- x -->');
    `;
    const out = await run(source);
    expect(out.how).toBe('finished');
    expect(out.log).toEqual([[11, 4, 3, 4, 6, 2, true, 2, 2, 2, 3, 7, 9], '2,4', '<!-- x -->']);
  });

  it('keeps lines where they were', () => {
    const source = "import * as THREE from 'three';\nimport {\n  Vector3 as V,\n} from 'three';\nfor (;;) {\n  x();\n}";
    expect(instrument(source).code.split('\n')).toHaveLength(source.split('\n').length);
  });

  it.each([
    ['eval', 'eval("while(1);")', /builds more code/],
    ['new Function', 'new Function("while(1);")()', /builds more code/],
    ['Function called', 'Function("while(1);")()', /builds more code/],
    ['with', 'with (Math) { floor(1) }', /"with"/],
    ['import()', 'import("https://x.example/a.js")', /loads more code/],
    ['import.meta', 'console.log(import.meta.url)', /where it was loaded from/],
    ['another module', 'import _ from "lodash"; _.map([]);', /"lodash", which is not available/],
    ['three.js parts that are not built in', 'import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";', /not available/],
    ['exports', 'export const a = 1;', /exports something/],
    ['BigInt', 'const a = 2n ** 100000000n;', /BigInt/],
    ['the guard by name', '__ohTick = () => {}; while (true) {}', /keeps for itself/],
    ['the guard, spelled with escapes', '__\\u006fhTick = 0;', /keeps for itself/],
    ['a parameter that hides the guard', '((__ohTick) => { while (true) {} })(() => {})', /keeps for itself/],
    ['a pattern that can hang', '/(a+)+$/.test("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa!")', /could hang/],
    ['code that does not parse', 'for (let i = 0; i < 3; i++ { }', /cannot be read/],
    ['an attempt to close the wrapper', '}); while (true) {} (function(){', /cannot be read/],
    ['too much code', 'x;'.repeat(300_000), /too long/],
    ['nesting without end', `${'['.repeat(3000)}${']'.repeat(3000)}`, /nested too deeply/],
  ])('refuses %s', (_name, source, why) => {
    expect(() => instrument(source)).toThrow(Refused);
    expect(() => instrument(source)).toThrow(why);
  });

  it('nothing in the code can end the script element it is put in', () => {
    const { code } = instrument('const a = "</script><script>while(1);</script>", b = "<!--<script>";');
    expect(code).not.toMatch(/<\/script|<!--/i);
    expect(new Function(`${code.replaceAll(`${TICK}();`, '')}; return a + b;`)()).toBe('</script><script>while(1);</script><!--<script>');
    expect(inlineSafe('a\r\nb\rc')).toBe('a\nb\nc');
  });

  it('turns imports of three.js into the built-in one', () => {
    const { code, three } = instrument("import * as THREE from 'three';\nimport T, { Vector3 as V, Mesh } from 'https://unpkg.com/three@0.160.0/build/three.module.js';\nimport { OrbitControls } from 'three/addons/controls/OrbitControls.js';\nout(new V(), Mesh, OrbitControls, T);");
    expect(three).toBe(true);
    const seen: unknown[] = [];
    class Vector3 {}
    new Function('THREE', 'out', code)({ Vector3, Mesh: 1, OrbitControls: 2 }, (...a: unknown[]) => seen.push(...a));
    expect(seen.slice(1, 3)).toEqual([1, 2]);
    expect(seen[0]).toBeInstanceOf(Vector3);
    expect(instrument('let a = 1;').three).toBe(false);
    expect(instrument('new THREE.Scene()').three).toBe(true);
    expect(isThreeUrl('https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js')).toBe(true);
    expect(isThreeUrl('https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js')).toBe(true);
    expect(isThreeUrl('https://d3js.org/d3.v7.min.js')).toBe(false);
  });

  it('knows patterns that can take for ever', () => {
    for (const p of ['(a+)+', '(a*)*b', '((ab)*)+', '(\\w+\\s?)*$', '(?:x{2,})+', '([a-z]+)*']) expect(riskyPattern(p), p).toBe(true);
    for (const p of ['a+b*', '(abc)+', '\\((a+)\\)', '[(a+)]+', '(a+)?', '(a|b)*', '(\\d{1,2})+', '^#[0-9a-f]{6}$', '(a+){2}']) expect(riskyPattern(p), p).toBe(false);
  });
});
