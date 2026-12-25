/**
 * Everyday jobs a checked skill of the catalog exists for, and how people ask for them. Matching a
 * message with the skills' own descriptions speaks up on every second message; short phrases for a
 * request ("review my changes", "write tests for …") on fewer than one in a hundred. Some
 * of those are still wrong, so a low-cost model is asked before anything is offered.
 * Pure; no `vscode`, no Node.
 */
import type { CatalogEntry } from './agentSetup';

/** `a`, then `b` at most `n` words later. */
const near = (a: string, b: string, n = 5): RegExp => new RegExp(`\\b(?:${a})\\b(?:[^\\w.!?]+(?!to\\b)[\\w'./-]+){0,${n}}?[^\\w.!?]+(?:${b})\\b`, 'i');
const MAKE = 'write|add|create|make|generate|draft|prepare|open|raise|submit|do|give me|build|need|draw|update';

export interface SkillJob {
  id: string;
  /** Catalog entries that do it, the first choice first. */
  skills: string[];
  asks: RegExp[];
}

/** In this order: "fix the failing checks on my PR" is about CI, not about a pull request. */
export const SKILL_JOBS: SkillJob[] = [
  { id: 'ci', skills: ['openai-gh-fix-ci'], asks: [near('fix|debug|failing|fails?|failed|red|broken', 'ci|github actions?|pr checks?|checks on|pipeline|workflow run'), near('ci|github actions?|pipeline|checks', 'red|failing|fails?|failed|broken', 4)] },
  { id: 'comments', skills: ['openai-gh-address-comments'], asks: [near('address|fix|resolve|handle|go through', "review(?:er)?(?:'s)? comments?|pr comments?|review feedback")] },
  { id: 'conflicts', skills: ['cursor-fix-merge-conflicts'], asks: [near('fix|resolve|solve', '(?:merge |rebase )?conflicts?', 4)] },
  { id: 'security', skills: ['sentry-security-review'], asks: [near('check|review|audit|scan|find|any', 'security (?:holes?|issues?|problems?|bugs?|flaws?|risks?)|vulnerabilit(?:y|ies)|sql injection|xss|owasp', 6), /\bsecurity (?:review|audit|check)\b/i] },
  { id: 'pr', skills: ['mp-pr'], asks: [near(MAKE, '(?:pr|pull request)(?: (?:description|body|summary|text|title))', 4), near('open|create|raise|submit|make', 'pr|pull request', 2)] },
  { id: 'commit', skills: ['noodle-commit', 'ac-git-commit'], asks: [near(MAKE, 'commit messages?', 5), /^(?:please )?commit (?:this|these|it|my|the|all)\b/i] },
  { id: 'review', skills: ['mp-code-review', 'addy-code-review-and-quality'], asks: [near('review|critique', '(?:changes?|diff|branch|pr|pull request|code|commits?)', 3), /\bcode review\b/i, near('look at|go over|check', 'my changes|this branch|my branch|the diff|this pr|pr #?\\d+', 2)] },
  { id: 'e2e', skills: ['anthropic-webapp-testing', 'ac-playwright-generate-test'], asks: [near(MAKE, '(?:e2e|end.to.end|playwright) (?:tests?|specs?)', 5)] },
  { id: 'tdd', skills: ['mp-tdd', 'addy-test-driven-development'], asks: [/\b(?:tdd|test[- ]first|test[- ]driven)\b/i, /\bfailing test (?:first|before)\b/i] },
  { id: 'tests', skills: ['mp-tdd', 'addy-test-driven-development'], asks: [near('write|add|create|generate', '(?:unit |integration |missing |more |regression )?tests', 4), near('write|add|create', '(?:unit |integration |regression )test', 2), /\b(?:increase|raise|improve|add|get) (?:the )?test coverage\b/i] },
  { id: 'diagram', skills: ['mermaid-diagrams', 'archify'], asks: [near(`${MAKE}|visuali[sz]e|show`, '(?:architecture|sequence|flow|class|er|mermaid|state|data.flow) ?(?:diagram|chart)|diagram|flowchart'), near('visuali[sz]e', 'services?|architecture|flow|modules?|components?')] },
  { id: 'sql', skills: ['ac-sql-optimization'], asks: [near('optimi[sz]e|speed up|slow|tune', 'sql|query|queries'), near('sql|query|queries', 'slow|faster|takes? \\d+', 5)] },
  { id: 'perf', skills: ['addy-performance-optimization'], asks: [near('profile|speed up', 'app|page|job|build|startup|load|import|function|site', 4), near('slow(?:ly)?', 'make it faster', 6)] },
  { id: 'spec', skills: ['ac-prd'], asks: [near(MAKE, 'prd|requirements doc(?:ument)?|(?:feature |product |technical )?spec(?:ification)?'), /\b(?:into|as) an? (?:prd|spec)\b/i] },
  { id: 'tickets', skills: ['mp-to-tickets'], asks: [near('break|split|turn', 'tickets|issues|stories', 8)] },
  { id: 'docs', skills: ['addy-documentation-and-adrs'], asks: [near('write|create|generate|improve', 'documentation|docs|adr', 4)] },
  { id: 'docker', skills: ['ac-multi-stage-dockerfile'], asks: [near(`${MAKE}|optimi[sz]e`, 'dockerfile')] },
  { id: 'xlsx', skills: ['anthropic-xlsx'], asks: [near(`${MAKE}|edit|fill`, 'excel(?: file| sheet| report)?|spreadsheet')] },
  { id: 'docx', skills: ['anthropic-docx'], asks: [near(`${MAKE}|edit|fill`, 'word doc(?:ument)?|docx')] },
  { id: 'pptx', skills: ['anthropic-pptx'], asks: [near(`${MAKE}|edit`, 'slides|slide deck|pptx|powerpoint', 4)] },
  { id: 'pdf', skills: ['anthropic-pdf'], asks: [near('merge|split|fill|extract', '(?:pdf|pdfs|pdf files?)', 4)] },
  { id: 'mcp', skills: ['anthropic-mcp-builder'], asks: [near('write|create|make|build', 'mcp server', 3)] },
  { id: 'frontend', skills: ['anthropic-frontend-design'], asks: [near('design|redesign|build|create', 'landing page|homepage|home page', 4)] },
  { id: 'a11y', skills: ['addy-accessibility-engineering'], asks: [/\b(?:accessibility|a11y|wcag) (?:problems?|issues?|audit|check|review)\b/i] },
  { id: 'meeting', skills: ['ac-meeting-minutes'], asks: [near('summari[sz]e|write|minutes of', 'meeting(?: minutes| notes| transcript)?', 4)] },
  { id: 'refactor', skills: ['ac-refactor', 'addy-code-simplification'], asks: [near('refactor|simplify|clean up', 'this|the|my|class|function|code|file|module|component', 2)] },
  { id: 'debug', skills: ['mp-diagnosing-bugs', 'superpowers-systematic-debugging'], asks: [/\b(?:find|figure out|track down) (?:the root cause|why|what(?:'s| is) (?:wrong|causing))\b/i, /^(?:please )?debug\b/i] },
];

/** Longer than this it was pasted, or it is a whole assignment. */
const MAX_ASK = 400;
const PASTED = /[{};=<>]{2}|^\s*(?:at |File "|[+-]\s|\/\/|#include|import |from \S+ import)|[;{}]\s*$|^\s{4}/;

/** What the user typed: without code blocks and lines that were pasted. */
export function typedWords(text: string): string {
  return text
    .replace(/```[\s\S]*?(?:```|$)/g, '\n')
    .split('\n')
    .filter((l) => l.length < MAX_ASK && !PASTED.test(l))
    .join('\n')
    .trim();
}

/** A question about how something is done does not ask for it to be done. */
const QUESTION = /^(?:how|what(?!'s wrong)|why|is it|is this|is that|can i|can we|does|do (?:we|you|i)|should|which|when|where|who|explain)\b/i;

/** The job a message asks for, by its phrases alone. */
export function jobOf(text: string): SkillJob | undefined {
  const t = typedWords(text);
  if (!t || t.length > MAX_ASK || t.startsWith('/')) return undefined;
  const asks = t
    .split(/(?<=[.!?\n])\s+/)
    .slice(0, 3)
    .filter((s) => !QUESTION.test(s))
    .join(' ');
  return asks ? SKILL_JOBS.find((j) => j.asks.some((r) => r.test(asks))) : undefined;
}

export const FITS_SYSTEM = 'You decide whether a ready-made skill fits what a user asked a coding agent. Answer with the JSON you are asked for and nothing else.';

export function fitsRequest(message: string, e: Pick<CatalogEntry, 'name' | 'description'>): string {
  return [
    'A skill is a set of instructions a coding agent follows for one kind of task. Would the skill below have been used for the message below, for the main thing the user asked for?',
    'It does not fit when the words only look alike, when the message asks about something else, or when it is a small part of another task. When unsure, it does not fit.',
    'Answer with only this JSON: {"fits": true} or {"fits": false}.',
    `<skill>\n${e.name}: ${e.description}\n</skill>`,
    `<message>\n${typedWords(message).slice(0, MAX_ASK)}\n</message>`,
  ].join('\n\n');
}

export function parseFits(answer: string): boolean {
  return /\{\s*"fits"\s*:\s*true\s*\}/.test(answer);
}
