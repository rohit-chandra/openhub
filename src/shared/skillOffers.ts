/**
 * Skill suggestions: a checked skill of the catalog that fits what was asked, or a task asked for
 * three times that can become a skill of the user's own. The view state, the actions, and writing
 * a skill's files. Pure; no `vscode`, no Node.
 */
import type { EngineId } from './types';

interface At {
  engine: EngineId;
  sessionId: string;
}
export interface FitsOffer extends At {
  kind: 'fits';
  id: string;
  name: string;
  publisher: string;
  description: string;
  /** What it needs on this computer ("gh CLI (signed in)"). */
  needs: string[];
  /** Skills that are added with it. */
  also: string[];
}
export interface RepeatOffer extends At {
  kind: 'repeat';
  key: string;
  asks: { at: number; text: string }[];
}
export type SkillOffer = FitsOffer | RepeatOffer;

/** The notice's name; the one offer a day goes by it. */
export const offerLabel = (o: SkillOffer): string => (o.kind === 'fits' ? `Suggested skill: ${o.name}` : 'A task you repeat');
/** How a message that uses a skill begins. */
export const usesSkill = (name: string): string => `Use the ${name} skill`;

export interface TaskView {
  key: string;
  title: string;
  times: number;
  last: number;
  /** A checked skill that does it and is not installed. */
  skill?: { id: string; name: string };
}

export interface OwnSkillView {
  id: string;
  name: string;
  all: boolean;
  /** How often it was asked for by name. */
  used: number;
  /** Its last versions, the newest first; the first one is what counts now. */
  versions?: { at: number; what: string }[];
}

export interface SkillDraft {
  /** Changes when the sheet has to take over what is here. */
  nonce: number;
  busy?: boolean;
  name: string;
  when: string;
  steps: string;
  auto: boolean;
  all: boolean;
  /** From how many requests it was written; 0: by hand. */
  from: number;
  model?: string;
  tokens?: number;
  /** An own skill that is being changed. */
  was?: string;
  /** OpenCode 1 is installed: it lists every skill in every chat. */
  listed?: boolean;
  error?: string;
}

export interface SkillsState {
  offer: SkillOffer | undefined;
  installing: boolean;
  /** Just installed or saved, until the next message. */
  done: (At & { id: string; name: string; all: boolean; own: boolean; also?: string[] }) | undefined;
  tasks: TaskView[];
  own: OwnSkillView[];
  draft: SkillDraft | undefined;
  error?: string;
}

export const NO_SKILLS: SkillsState = { offer: undefined, installing: false, done: undefined, tasks: [], own: [], draft: undefined };

export type SkillsAction =
  | { kind: 'skillInstall'; id: string; all: boolean }
  /** Ask for the same thing again, now with the skill. */
  | { kind: 'skillUse' }
  | { kind: 'skillUndo' }
  /** ×: not today. */
  | { kind: 'skillLater' }
  | { kind: 'skillNever' }
  | { kind: 'skillRead'; id: string }
  | { kind: 'skillDone' }
  /** `key`: from a repeated task; without one, an empty sheet. */
  | { kind: 'skillDraft'; key?: string }
  | { kind: 'skillEdit'; id: string }
  | { kind: 'skillSave'; name: string; when: string; steps: string; auto: boolean; all: boolean }
  | { kind: 'skillCancel' }
  | { kind: 'skillRemove'; id: string }
  | { kind: 'taskForget'; key: string }
  | { kind: 'tasksForget' };

export const OWN_PREFIX = 'own:';
export const isOwnSkill = (id: string): boolean => id.startsWith(OWN_PREFIX);

export const NAME_CHARS = 40;
export const WHEN_CHARS = 300;
export const STEPS_CHARS = 8000;

/** "Release version!" → "release-version": a folder and a command. */
export function skillSlug(name: string): string {
  return name
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, NAME_CHARS)
    .replace(/-+$/, '');
}

export interface SkillText {
  name: string;
  when: string;
  steps: string;
  /** The agent may use it by itself. */
  auto: boolean;
}

/**
 * The files of an own skill. "When I ask" is written twice, because the engines read it in
 * different places: Claude Code and OpenCode 2 in SKILL.md, Codex in `agents/openai.yaml`.
 * `was`: the SKILL.md this one takes the place of.
 */
export function skillFilesOf(s: SkillText, was = ''): { path: string; text: string }[] {
  const when = s.when.replace(/\s+/g, ' ').replace(/"/g, "'").replace(/\\/g, '/').trim();
  const head = ['---', `name: ${s.name}`, `description: "${when}"`, ...(s.auto ? [] : ['disable-model-invocation: true']), ...otherHead(was), '---'];
  return [
    { path: 'SKILL.md', text: `${head.join('\n')}\n\n${s.steps.trim()}\n` },
    ...(s.auto ? [] : [{ path: 'agents/openai.yaml', text: 'policy:\n  allow_implicit_invocation: false\n' }]),
  ];
}

/** What the user added to the front matter by hand stays when the skill is changed here. */
function otherHead(md: string): string[] {
  const head = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---/.exec(md)?.[1] ?? '';
  let keep = false;
  return head.split(/\r?\n/).filter((l) => {
    const key = /^([\w-]+):/.exec(l)?.[1];
    if (key) keep = !['name', 'description', 'disable-model-invocation'].includes(key);
    return keep && !!l.trim();
  });
}

/** Back from the file, for the editor: also after the user changed it by hand. */
export function readSkillText(md: string, name: string, when: string): SkillText {
  const m = /^\uFEFF?---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(md);
  return { name, when, steps: (m ? m[2] : md).trim(), auto: !/^disable-model-invocation:\s*true\s*$/m.test(m?.[1] ?? '') };
}

/* ------------------------------------------------------------ the draft */

export const DRAFT_SYSTEM = 'You write short instructions for a coding agent from what a user asked for several times. Answer with the JSON you are asked for and nothing else.';

export function draftRequest(input: { asks: readonly string[]; commands: readonly string[]; corrections: readonly string[] }): string {
  const list = (tag: string, items: readonly string[]) => (items.length ? `<${tag}>\n${items.map((x) => `- ${x.replace(/\s+/g, ' ').trim()}`).join('\n')}\n</${tag}>` : '');
  return [
    'A user asked a coding agent for the same task several times. Write the task down as a skill: the steps an agent follows the next time.',
    'Use only what is below. Leave out what was different each time (file names, numbers, versions) or say that the agent finds it out or asks. Put in what the user corrected. Do not make up commands, tools or rules. 3 to 8 steps, each one plain sentence, in the language of the requests.',
    'Answer with only this JSON: {"name": "release-version", "when": "Use when the user asks to release a new version.", "steps": ["Ask whether it is a patch or a minor release, unless the user said so.", "..."]}. The name is two or three lowercase words with hyphens. No names of people, passwords or addresses.',
    list('requests', input.asks),
    list('commands_that_worked', input.commands),
    list('corrections', input.corrections),
  ]
    .filter(Boolean)
    .join('\n\n');
}

/** Steps that reach other people or cannot be undone. */
const RISKY = /\b(?:push(?:es)?|publish(?:es)?|deploy(?:s)?|delete(?:s)?|drop(?:s)?|force|merge(?:s)? (?:it|the pr|the pull request|to main|into main)|send(?:s)?|post(?:s)?|rm -rf|reset --hard)\b/i;
const ASKED = /\b(?:ask|asks|asking|confirm|approv\w+|only after|unless the user|do not|don't|never)\b/i;

/** A step that pushes, publishes or deletes waits for the user, whatever the model wrote. */
export const withAsking = (step: string): string => (RISKY.test(step) && !ASKED.test(step) ? `${step.replace(/[.\s]*$/, '')}. Ask the user first.` : step);

export function parseDraft(answer: string): Pick<SkillText, 'name' | 'when' | 'steps'> | undefined {
  const m = /\{[\s\S]*\}/.exec(answer);
  if (!m) return undefined;
  try {
    const d = JSON.parse(m[0]) as { name?: unknown; when?: unknown; steps?: unknown };
    const steps = (Array.isArray(d.steps) ? d.steps : []).filter((s): s is string => typeof s === 'string' && !!s.trim()).slice(0, 12);
    const name = typeof d.name === 'string' ? skillSlug(d.name) : '';
    const when = typeof d.when === 'string' ? d.when.replace(/\s+/g, ' ').trim().slice(0, WHEN_CHARS) : '';
    if (!steps.length || !name || !when) return undefined;
    return { name, when, steps: steps.map((s, i) => `${i + 1}. ${withAsking(s.replace(/\s+/g, ' ').replace(/^\s*(?:\d+[.)]|[-*])\s+/, '').trim())}`).join('\n').slice(0, STEPS_CHARS) };
  } catch {
    return undefined;
  }
}

/** Sent beside a message that asks for a skill: every engine then has it, also in a chat that began before it was installed. */
export function skillForAgent(name: string, folder: string, md: string): string {
  return `The user asked for the skill "${name}". Follow it for this message. Its other files, if any, are in ${folder}.\n\n${md}`;
}
