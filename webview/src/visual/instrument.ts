import { parse } from 'acorn';

/**
 * Makes model-written JavaScript interruptible.
 *
 * A sealed frame shares its thread with the chat: `while (true) {}` in it freezes the chat for
 * good, and nothing outside can stop it. So before any of it runs, the code is parsed and a call
 * to the guard is put at the start of every loop's body and of every function. The guard looks at
 * the clock and throws once one uninterrupted stretch of work has taken too long; from then on
 * every guard call throws, so a `catch` around the loop does not bring it back (see `prelude.ts`).
 *
 * Code that cannot be read, or that asks for something the guard cannot watch, is refused with a
 * reason in plain words. Positions are edited rather than the code printed again, so line numbers
 * in errors stay close to the model's own. Pure: no DOM.
 */

/** The guard's name inside the code. Code that mentions it (in any spelling) is refused. */
export const TICK = '__ohTick';
export const MAX_SOURCE = 400_000;

export interface Instrumented {
  code: string;
  /** Uses three.js: the global `THREE`, or an import of it. */
  three: boolean;
}

/** Why a visual is not run, in words the user reads. */
export class Refused extends Error {}

interface Node {
  type: string;
  start: number;
  end: number;
  [key: string]: unknown;
}

const LOOPS = new Set(['ForStatement', 'ForInStatement', 'ForOfStatement', 'WhileStatement', 'DoWhileStatement']);
const FUNCTIONS = new Set(['FunctionDeclaration', 'FunctionExpression', 'ArrowFunctionExpression']);
const THREE_EXTRAS = /(?:^|\/)(OrbitControls|RoundedBoxGeometry)(?:\.module)?(?:\.min)?(?:\.js)?(?:$|\?)/;
const THREE_MODULE = /^three$|(?:^|\/)three(?:@[\w.-]+)?(?:$|\?|\/(?:build\/)?three(?:\.module|\.core)?(?:\.min)?(?:\.js)?(?:$|\?)|\/\+esm$|\/r?\d+\/three(?:\.module)?(?:\.min)?\.js$)/;

export const isThreeUrl = (url: string): boolean => THREE_MODULE.test(url) || /\/three(?:\.module)?(?:\.min)?\.js(?:$|\?)/.test(url) || THREE_EXTRAS.test(url);

/**
 * A pattern that can take for ever on a short text: something repeated without an end inside
 * something repeated without an end, as in `(a+)+`. The engine that matches it cannot be
 * interrupted. Self-contained: the prelude carries a copy for patterns made at run time.
 */
export function riskyPattern(source: string): boolean {
  const groups: boolean[] = [];
  let top = false;
  let inClass = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i];
    if (c === '\\') {
      i++;
      continue;
    }
    if (inClass) {
      if (c === ']') inClass = false;
      continue;
    }
    if (c === '[') inClass = true;
    else if (c === '(') {
      groups.push(top);
      top = false;
    } else {
      const closed = c === ')';
      const inner = top;
      if (closed) top = groups.pop() ?? false;
      const at = closed ? i + 1 : i;
      const endless = source[at] === '*' || source[at] === '+' || (source[at] === '{' && /^\{\d*,\d*\}/.test(source.slice(at, at + 24)) && !/^\{\d*,\d{1,2}\}/.test(source.slice(at, at + 24)));
      if (closed && endless && inner) return true;
      if (endless || (closed && inner)) top = true;
    }
  }
  return false;
}

/** Neither the end of a script element nor the start of an HTML comment may appear in an inline script. */
export const inlineSafe = (code: string): string => code.replace(/\r\n?/g, '\n').replace(/<(?=\/script|!--)/gi, '\\x3C');

export function instrument(source: string, options: { handler?: boolean } = {}): Instrumented {
  if (source.length > MAX_SOURCE) throw new Refused('Its code is too long to check.');
  const code = inlineSafe(source);
  // Neither `eval` nor strings of code can run in the frame (its content security policy); here it is only about saying so early.
  let ast: Node;
  try {
    ast = parse(code, { ecmaVersion: 'latest', sourceType: 'script', allowAwaitOutsideFunction: true, allowReturnOutsideFunction: true, allowImportExportEverywhere: true, allowHashBang: false }) as unknown as Node;
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    if (/stack/i.test(m)) throw new Refused('Its code is nested too deeply to check.');
    throw new Refused(`Its code has a mistake and cannot be read: ${m}.`);
  }

  // Insertions by position. At one position: what closes goes first (innermost first), then what opens (outermost first).
  const inserts: { at: number; open: boolean; depth: number; text: string }[] = [];
  const cuts: { from: number; to: number }[] = [];
  const head: string[] = [];
  let three = false;

  const wrap = (from: number, to: number, before: string, after: string, depth: number) => {
    inserts.push({ at: from, open: true, depth, text: before }, { at: to, open: false, depth, text: after });
  };

  const guardBody = (body: Node, depth: number, isFunction: boolean) => {
    if (body.type !== 'BlockStatement') return isFunction ? wrap(body.start, body.end, `(${TICK}(),`, ')', depth) : wrap(body.start, body.end, `{${TICK}();`, '}', depth);
    let at = body.start + 1;
    // "use strict" only counts as the first thing in a function.
    if (isFunction) for (const s of body.body as Node[]) if (typeof s.directive === 'string') at = s.end;
    inserts.push({ at, open: true, depth, text: `;${TICK}();` });
  };

  const importOf = (node: Node) => {
    const from = String((node.source as Node).value);
    const extra = THREE_EXTRAS.exec(from);
    if (!THREE_MODULE.test(from) && !extra) throw new Refused(`It needs "${from.slice(0, 80)}", which is not available: live visuals have no network and only three.js built in.`);
    three = true;
    const names: string[] = [];
    for (const s of node.specifiers as Node[]) {
      const local = (s.local as Node).name as string;
      if (s.type === 'ImportSpecifier') {
        const imported = s.imported as Node;
        names.push(`${JSON.stringify(imported.name ?? imported.value)}:${local}`);
      } else if (local !== 'THREE') head.push(`const ${local}=THREE;`);
    }
    if (names.length) head.push(`const {${names.join(',')}}=THREE;`);
    cuts.push({ from: node.start, to: node.end });
  };

  const walk = (node: Node, depth: number): void => {
    if (depth > 2000) throw new Refused('Its code is nested too deeply to check.');
    switch (node.type) {
      case 'Identifier':
        if (/^__oh/.test(node.name as string)) throw new Refused('Its code uses a name OpenHub keeps for itself.');
        if (node.name === 'THREE') three = true;
        break;
      case 'Literal':
        if (node.bigint !== undefined) throw new Refused('Its code uses very large whole numbers (BigInt), which cannot be interrupted.');
        if (node.regex && riskyPattern((node.regex as { pattern: string }).pattern)) throw new Refused('Its code searches text with a pattern that could hang the chat.');
        break;
      case 'WithStatement':
        throw new Refused('Its code uses "with", which cannot be checked.');
      case 'ImportExpression':
        throw new Refused('Its code loads more code while it runs, which is not available.');
      case 'MetaProperty':
        if ((node.meta as Node).name === 'import') throw new Refused('Its code asks where it was loaded from, which is not available.');
        break;
      case 'ImportDeclaration':
        if (options.handler) throw new Refused('Its code cannot be read.');
        return importOf(node);
      case 'ExportNamedDeclaration':
      case 'ExportDefaultDeclaration':
      case 'ExportAllDeclaration':
        throw new Refused('Its code exports something, so it is part of a program and not a drawing.');
      case 'CallExpression':
      case 'NewExpression': {
        const callee = node.callee as Node;
        if (callee.type === 'Identifier' && (callee.name === 'eval' || callee.name === 'Function')) throw new Refused('Its code builds more code from text, which cannot be checked.');
        break;
      }
    }
    if (LOOPS.has(node.type)) guardBody(node.body as Node, depth, false);
    if (FUNCTIONS.has(node.type)) guardBody(node.body as Node, depth, true);
    for (const key of Object.keys(node)) {
      const value = node[key];
      if (Array.isArray(value)) {
        for (const v of value) if (v && typeof (v as Node).type === 'string') walk(v as Node, depth + 1);
      } else if (value && typeof value === 'object' && typeof (value as Node).type === 'string') walk(value as Node, depth + 1);
    }
  };
  try {
    walk(ast, 0);
  } catch (err) {
    if (err instanceof RangeError) throw new Refused('Its code is nested too deeply to check.');
    throw err;
  }

  inserts.sort((a, b) => a.at - b.at || Number(a.open) - Number(b.open) || (a.open ? a.depth - b.depth : b.depth - a.depth));
  cuts.sort((a, b) => a.from - b.from);
  let out = '';
  let pos = 0;
  let i = 0;
  for (const cut of [...cuts, { from: code.length, to: code.length }]) {
    for (; i < inserts.length && inserts[i].at <= cut.from; i++) {
      out += code.slice(pos, inserts[i].at) + inserts[i].text;
      pos = inserts[i].at;
    }
    // Lines stay where they were.
    out += code.slice(pos, cut.from) + code.slice(cut.from, cut.to).replace(/[^\n]/g, '');
    pos = cut.to;
  }
  return { code: head.join('') + out, three };
}
