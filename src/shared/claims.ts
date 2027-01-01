/**
 * What a reply claims about the project's checks: "all 214 tests pass", "I ran the linter". Read
 * from its words alone, without a model, and in English only. A claim counts when it says what was
 * done or is so now, and plainly. Questions, conditions, plans, advice, other times and places,
 * quotes, code and tables are left out, and so is every sentence that could be one of them: a
 * claim that is missed costs nothing, one that was never made is a false alarm.
 * Pure; no `vscode`, no Node.
 */
import { CHECK_KINDS, checksIn } from './checkCommands';
import type { CheckKind } from './checkCommands';

export interface Claim {
  kind: CheckKind;
  /** `passed`: it says the check is fine now. `ran`: only that it ran, or not all of it was fine. */
  says: 'passed' | 'ran';
  /** The words that say it. */
  words: string;
}

const WORDS = 60;
/** A longer sentence, or one far before the end, is not read: a claim is short, and stands at the end. */
const SENTENCE = 500;
const SENTENCES = 300;
const LINE = 4000;
/** So much of a reply is read, from its end: a page of unclosed tags must not hold the editor up. */
const MOST = 40_000;

/** Code in a sentence stays one word: `\uE001T` + the code + `\uE002`, with the letter of the check it runs. */
const LETTER: Record<CheckKind, string> = { Test: 'T', Lint: 'L', Types: 'Y', Build: 'B' };
const CODE = (letters = 'TLYBX'): string => `\\uE001[${letters}][^\\uE002]*\\uE002`;
const GAP = '\uE003';

const TEST = `(?:(?:unit|integration|e2e|end-to-end|regression|smoke|component|snapshot|new|existing|updated|other|relevant|affected|related|remaining|previous|previously|failing|backend|frontend|vitest|jest|pytest|complete|full|whole|entire|project's)\\s+)*(?:tests?(?:\\s+(?:suites?|cases?|runs?|files))?|specs|suite)(?![-\\w])`;
const LINT = `(?:the\\s+)?(?:lint(?:ing|er)?(?:\\s+checks?)?|eslint|biome|ruff|clippy|golangci-lint|stylelint)(?![-\\w])`;
const TYPES = `(?:the\\s+)?(?:type[- ]?check(?:s|ing|er)?|tsc|mypy|pyright|typescript(?:\\s+compil(?:er|ation))?)(?![-\\w])`;
const BUILD = `(?:(?:production|release|full|project)\\s+)*(?:build|compilation)(?![-\\w])`;
const NAME: [CheckKind, string][] = [
  ['Test', `(?:${TEST}|${CODE('T')})`],
  ['Lint', `(?:${LINT}|${CODE('L')})`],
  ['Types', `(?:${TYPES}|${CODE('Y')})`],
  ['Build', `(?:${BUILD}|${CODE('B')})`],
];
const ANY_NAME = `(?:${NAME.map(([, n]) => n).join('|')})`;
/** "all 214", "the full", "both of the three new": what stands before a name. */
const MANY = `(?:(?:all|both|every|the|these|those|my|our|of|its|\\d[\\d,.]*(?:\\s*/\\s*\\d[\\d,.]*)?|two|three|four|five|six|seven|eight|nine|ten)\\s+)*`;
const LIST = `${MANY}${ANY_NAME}(?:(?:\\s*,\\s*(?:and\\s+)?|\\s+and\\s+(?!(?:all|every|both)\\b)|\\s*[&/+]\\s*)${MANY}${ANY_NAME})*`;
const ADVERB = `(?:(?:all|now|still|also|both|again|currently|successfully|cleanly|fully|each|once more)\\s+)*`;
const NO_ERRORS = `(?:no|zero|0)\\s+(?:new\\s+|type\\s+|lint\\s+)?(?:errors?|problems?|warnings?|issues?|failures?|complaints?)`;
const PASS = `${ADVERB}(?:continues?\\s+to\\s+pass(?![-\\w])|pass(?:es|ed|ing)?(?![-\\w])|(?:is|are|was|were|came back|comes? back|runs?|ran|complete[sd]?|finish(?:es|ed)?|exit(?:s|ed)?|end(?:s|ed)?)\\s+${ADVERB}(?:pass(?:ing|ed)|green|clean(?:ly)?|successful(?:ly)?|fine|without\\s+(?:any\\s+)?(?:errors?|problems?|warnings?|issues?|failures?)|(?:with\\s+)?(?:exit\\s+)?(?:code\\s+)?0(?!\\d))|succeed(?:s|ed)?(?!\\w)|works(?![-\\w])|(?:reports?|reported|shows?|showed|finds?|found|has|have|gives?|gave)\\s+${NO_ERRORS})`;
/** After a colon the verb may be missing: "`npm run lint`: clean". */
const SHORT = `(?:all\\s+)?(?:clean|green|ok|passing|successful|${NO_ERRORS})(?![-\\w])`;
/** A name and its result: "All 214 tests pass", "The suite (312 tests) is green", "Lint: clean". */
const RESULT = new RegExp(`(?:^|[\\s(])(${LIST}(?:\\s*\\([^()]{1,40}\\))?(?:(?:\\s*[:–-])?\\s+${PASS}|\\s*[:–-]\\s+${SHORT}))`, 'gi');
/** "The project builds without errors", "TypeScript compiles cleanly": it says how, or it is no result. */
const MADE = new RegExp(`(?:^|[\\s(])((?:it|(?:the\\s+)?(?:project|code|app|application|extension|package|library|typescript|everything))\\s+${ADVERB}(builds|compiles)\\s+(?:${ADVERB}(?:cleanly|successfully|fine)|without\\s+(?:any\\s+)?(?:errors?|warnings?|problems?|issues?)|with\\s+${NO_ERRORS}))`, 'gi');
/** Only a number: "97 passed, 0 failed", "38/38 passing". */
const COUNT = new RegExp(`(?:^|[\\s(:])((?:all\\s+)?(\\d[\\d,]*)(?:\\s*(?:/|of|out of)\\s*(\\d[\\d,]*))?\\s+(?:(?:${TEST})\\s+)?pass(?:ed|ing)?)(?![-\\w])`, 'gi');
/** "… and they all pass", "everything is green": the sentence has to name the check. */
const THEY = new RegExp(`(?:^|[\\s,])((?:they(?:\\s+all)?|which|all of (?:them|which)|both|everything|all|it)\\s+${PASS})`, 'gi');
const RAN = new RegExp(`(?:(?:^|[\\s(])(?:I|we)(?:['’]ve|\\s+have)?\\s+${ADVERB}(?:then\\s+|just\\s+)?|^\\s*(?:then\\s+)?|\\b(?:and|then)\\s+(?:then\\s+|also\\s+)?)((?:re-?)?(ran|run)\\s+(${LIST}))`, 'gi');
/** "I verified the change by running the tests". */
const BY_RUNNING = new RegExp(`(?:^|[\\s(])(?:I|we)(?:['’]ve|\\s+have)?\\s+(?:verified|confirmed|checked|tested|validated|made sure)\\b[^.]*?\\b(?:by|after|from)\\s+((?:re-?)?running\\s+(${LIST}))`, 'gi');

/** Before the claim in its sentence: then it is a condition. */
const IF_BEFORE = /\b(?:if|once|when(?:ever)?|until|till|unless|as soon as|assuming|provided|suppose|whether|in case|so that|as long as)\b/i;
/** After it. */
const IF_AFTER = /^[^.]*?\b(?:if|once|unless|until|assuming|provided|as long as|(?:when|after|before)\s+(?:you|we|i)|only (?:if|when))\b/i;
/** Before the claim in its clause: a plan, advice, a wish, somebody else's words, or a no. */
const NOT_SO =
  /\b(?:should|shall|would|will|could|can|may|might|must|needs?|wants?|expect(?:s|ed|ation)?|goal|target|refuses?|hope(?:fully)?|likely|probably|presumably|assum(?:e|es|ing)|think|believe|guess|suspect|seems?|looks?|appears?|apparently|let me|let's|going to|recommend|suggest|please|ensure|ensures|make sure|makes sure|to (?:confirm|verify|check|see|get|have|keep|make)|mak(?:e|es|ing)|lets?|keeps?|requires?|not|never|nor|none|cannot|unable|without|no longer|doesn|didn|don|isn|aren|wasn|weren|haven|hasn|couldn|wouldn|shouldn|won|can['’]t|whether|says?|said|saying|states?|claim(?:s|ed)?|mentions?|mentioned|describes?|according to|readme|docs|documentation|you|your|you['’]\w+|he|she|they said|previously(?!\s+(?:failing|failed|broken|skipped|red)\b)|earlier|originally|yesterday|used to|last (?:time|week|run)|example|e\.g\.|before|until|why|how|i['’]ll|we['’]ll|it['’]ll|next|['’]d)\b|n['’]t\b/i;
/** Anywhere in the sentence: another time or place than here and now. */
const ELSEWHERE = /\b(?:in|on|by)\s+(?:the\s+|your\s+)?(?:ci|pipeline|github actions|main|master|upstream|production|staging)\b|\bci\b|\bon my machine\b|\blocally on your\b|\byesterday\b|\blast week\b/i;
/** Right after it: at another time, or `pass` was no result ("passes a string to"). */
const OTHER_AFTER = /^:\s+(?:an?|the)\s|^\s*(?:before|earlier|previously|until|as of|at that|back then|on (?:the )?(?:old|previous|base)|(?:a|an|the|it|them|this|that|its|their|your|my|through|along|into|null|undefined|true|false|by)\b|\uE001|["'“{[]|(?!in\b|with\b|on\b|and\b|now\b|as\b|for\b|after\b|when\b|across\b|again\b|too\b|under\b|at\b|so\b|but\b|locally\b|end\b|cleanly\b|successfully\b|there\b|here\b|either\b|without\b|including\b|because\b|since\b|while\b|from\b|out\b|too\b|today\b|once\b|if\b|unless\b|except\b|apart\b|other\b)[a-z]\w*)/i;
const WITHOUT = /^\s*without\s+(?!(?:any\s+|a\s+|further\s+|new\s+)?(?:errors?|problems?|warnings?|issues?|failures?|changes?|modifications?|regressions?|single)\b)/i;
/** "a test passes", "each test that passes": about tests, not about a run. */
const ONE_OF = /\b(?:an?|any|each|some|no|another|if|that|which|whose|after|before|(?:number|count|share|percentage|list|total|rate)(?:\s+of)?)\s+$/i;
/** "Expected: all tests pass", "Goal: …". */
const WISH = /^\W*(?:expected|expect|goal|target|aim|to do|todo|next|then|requirements?|acceptance(?: criteria)?|definition of done|example|e\.g\.)\b[^:]{0,40}:/i;
/** It did not all pass, whatever else the sentence says. */
const PARTLY = /\b(?:except|apart from|other than|all but|besides|aside from|almost|nearly|most(?:ly)?|some|only)\b|(?<![\d.,])(?!0\b)(?:\d+|one|two|three|four|five|a few|several)\s+(?:\w+\s+){0,2}(?:fail(?:s|ed|ing|ures?)?|errors?|broken)\b|\b(?:still|pre-?existing|unrelated|known)\s+(?:\w+\s+)?fail/i;
/** It says itself that it did not run: then nothing is claimed about that check. */
const DID_NOT = /(?:\b(?:not|never|without|unable|cannot|skipped|nor)\b|n['’]t\b)[^.;]*?\b(?:re-?)?(?:run|ran|running|re-?run|execute|executed|verif(?:y|ied)|check(?:ed)?|test|confirm(?:ed)?|able)\b/i;

/** What may not be read: blocks of code, quotes, tables, headings, HTML comments. */
function prose(text: string): string {
  return text
    .slice(-MOST)
    .replace(/\r/g, '')
    .replace(/^([ \t]*)(`{3,}|~{3,})[^\n]*\n[\s\S]*?(?:^[ \t]*\2[`~]*[ \t]*$|(?![\s\S]))/gm, '\n')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(details|pre|code|blockquote)\b[\s\S]*?<\/\1>/gi, ' ')
    .split('\n')
    .map((l) => (l.length > LINE || /^\s*>|^\s*\||^\s*#{1,6}\s|^(?: {4,}|\t)(?![-*+\d])|\|.*\|/.test(l) ? '' : l))
    .join('\n');
}

const coded = (code: string): string => {
  const { kinds } = checksIn(code);
  return `\uE001${kinds.length === 1 ? LETTER[kinds[0]] : 'X'}${code.replace(/\s+/g, GAP)}\uE002`;
};
const plain = (t: string): string => t.replace(/\uE001.([^\uE002]*)\uE002/g, '$1').replaceAll(GAP, ' ').replace(/\s+/g, ' ').trim();
const clip = (t: string): string => (t.length > WORDS ? `${t.slice(0, WORDS - 1).replace(/\s+\S*$/, '')}…` : t);

/** Its sentences, code as one word, marks and quoted words taken out. */
function sentences(text: string): string[] {
  return prose(text)
    .replace(/(`+)([^`\n]+)\1/g, (_, __, code: string) => coded(code.trim()))
    .replace(/!?\[([^\]\n]*)\]\([^)\n]*\)/g, '$1')
    .replace(/\*\*|__|~~|(?<!\w)[*_](?=\S)|(?<=\S)[*_](?!\w)/g, '')
    .replace(/"[^"\n]{1,200}"|“[^”\n]{1,200}”/g, ' \uE001Xquote\uE002 ')
    .split('\n')
    .flatMap((line) => {
      // A tick before or after a name says that it passed.
      const ticked = line
        .replace(/^\s*(?:[-*+]|\d+[.)])\s+/, '')
        .replace(/^\s*(?:\[[xX ]\]\s*)?(?:[✅✓✔☑🟢🎉🚀]\uFE0F?\s*)+/u, '')
        .replace(/\s*[:–—-]?\s*[✅✓✔🟢]\uFE0F?\s*$/u, ' passed')
        .replace(/[✅✓✔☑🟢🎉🚀]\uFE0F?/gu, ' ');
      return ticked.split(/(?<=[.!?])(?=\s+\S|$)|;\s|\s[–—]\s/);
    })
    .map((s) => s.trim())
    .filter((s) => s && s.length <= SENTENCE)
    .slice(-SENTENCES);
}

/** Where a clause of a sentence begins: what stands before it does not bear on what follows. */
const CLAUSE = /,?\s+(?:but|so|however|yet|although|though)\s+|,\s+(?:and|while)\s+|,\s+(?=(?:all|the|tests|lint|build|every|both|\d)\b)|:\s+|\s+and\s+(?=(?:all|the|every|both|everything|they)\b)/gi;
function clauseBefore(sentence: string, at: number): string {
  let from = 0;
  for (const m of sentence.matchAll(CLAUSE)) if (m.index + m[0].length <= at) from = m.index + m[0].length;
  return sentence.slice(from, at);
}

const named = (part: string): CheckKind[] => NAME.filter(([, n]) => new RegExp(`(?:^|[^-\\w])${n}`, 'i').test(part)).map(([k]) => k);

/** What the reply claims about each check, the strongest it says. */
export function claimsIn(text: string): Claim[] {
  const found = new Map<CheckKind, Claim>();
  const denied = new Set<CheckKind>();
  const note = (kinds: readonly CheckKind[], says: Claim['says'], words: string) => {
    for (const kind of kinds) if (!found.has(kind) || (found.get(kind)!.says === 'ran' && says === 'passed')) found.set(kind, { kind, says, words: clip(plain(words)) });
  };
  /** The check a count or "it passes now" belongs to was named shortly before. */
  let about: CheckKind[] = [];
  const all = sentences(text);
  all.forEach((s, i) => {
    const kinds = named(s);
    const no = DID_NOT.exec(s);
    if (no) for (const k of named(no[0] + s.slice(no.index + no[0].length).split(/[,;]|\s(?:but|and)\s/)[0])) denied.add(k);
    const context = kinds.length ? kinds : about;
    about = kinds;
    if (/\?["')\]]*$/.test(s) || ELSEWHERE.test(s)) return;
    const partly = PARTLY.test(s) || (/^\s*(?:the\s+)?(?:other|remaining|one|two|three|\d+)\b[^.]*\bfail/i.test(all[i + 1] ?? '') && !/^\s*0\b/.test(all[i + 1]));
    /** Whether the words at `at` are said as a fact, here and now. */
    const plainly = (at: number, words: string): boolean => {
      const before = s.slice(0, at);
      const after = s.slice(at + words.length);
      return !IF_BEFORE.test(before) && !WISH.test(s) && !(/,\s+so\s+$/i.test(before) && !/\b(?:I|we|now)\b|['’]ve\b/i.test(s)) && !IF_AFTER.test(after) && !NOT_SO.test(clauseBefore(s, at)) && !ONE_OF.test(before) && !OTHER_AFTER.test(after) && !WITHOUT.test(after);
    };
    const place = (m: RegExpMatchArray, words: string): number => m.index! + m[0].lastIndexOf(words);
    for (const m of s.matchAll(RAN)) {
      // "run" is a fact only after "I have"; after a bare "then" it is a step to take.
      if (/^run$/i.test(m[2]) && !/(?:['’]ve|\bhave)\b/i.test(m[0])) continue;
      const at = place(m, m[1]);
      if (/^\s*(?:director(?:y|ies)|folders?|setup|scripts?|config|helpers?|files?)\b/i.test(s.slice(at + m[1].length)) || IF_BEFORE.test(s.slice(0, at)) || NOT_SO.test(clauseBefore(s, at))) continue;
      note(named(m[3]), 'ran', m[1]);
    }
    for (const m of s.matchAll(BY_RUNNING)) if (!NOT_SO.test(s.slice(0, m.index))) note(named(m[2]), 'ran', m[1]);
    const result = (m: RegExpMatchArray, of: CheckKind[], part = partly) => plainly(place(m, m[1]), m[1]) && note(of, part ? 'ran' : 'passed', m[1]);
    for (const m of s.matchAll(RESULT)) result(m, named(m[1]), partly || uneven(m[1]));
    for (const m of s.matchAll(MADE)) result(m, [/^compiles$/i.test(m[2]) ? 'Types' : 'Build']);
    for (const m of s.matchAll(COUNT)) if (context.includes('Test') || /\btest/i.test(m[1])) result(m, ['Test'], partly || (!!m[3] && m[2] !== m[3]));
    if (context.length) for (const m of s.matchAll(THEY)) if (!/^it\b/i.test(m[1]) || (kinds.length && /\bpass/i.test(m[1]))) result(m, context);
  });
  return CHECK_KINDS.flatMap((k) => (denied.has(k) ? [] : (found.get(k) ?? [])));
}

/** "211 of 214", "37/38". */
function uneven(words: string): boolean {
  const m = /(\d[\d,]*)\s*(?:\/|of|out of)\s*(?:the\s+)?(\d[\d,]*)/i.exec(words);
  return !!m && m[1] !== m[2];
}
