/** What the start screen calls the user: what they said, else a first name found on this computer. Pure. */

export interface YourNameView {
  /** The name in the greeting; undefined: a greeting without one. */
  name?: string;
  /** Not asked yet: the start screen asks once. */
  ask: boolean;
}

export const NAME_MAX = 30;

/** Words of accounts, machines and examples, not of people. */
const NOBODY = new Set('root admin administrator user username guest owner me you your name unknown none null undefined test tester testing example demo dev devs developer developers development team support info mail office it ops devops build builder ci bot robot runner jenkins actions github gitlab bitbucket git docker container node vscode codespace codespaces ubuntu debian fedora windows linux mac macbook laptop desktop pc computer localhost claude codex copilot opencode openhub openai anthropic chatgpt agent assistant ai company inc llc ltd gmbh corp'.split(' '));
const TITLES = /^(?:mr|mrs|ms|mx|miss|dr|prof|sir|herr|frau)\.?$/i;
const upper = (s: string): string => s.charAt(0).toLocaleUpperCase() + s.slice(1);

/**
 * The first name in a name from an account or from git, or undefined when it does not look like a
 * person's: a greeting without a name is better than "Good evening, rchandra92".
 */
export function firstNameOf(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  let text = raw.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (!text || text.length > 80) return undefined;
  // "Chandra, Rohit"
  const comma = /^([^,]+), ?([^,]+)$/.exec(text);
  if (comma) text = `${comma[2]} ${comma[1]}`;
  if (!/^[\p{L}\p{M}'’. -]+$/u.test(text)) return undefined;
  const words = text.split(' ').filter((w) => !TITLES.test(w));
  const first = words[0];
  if (!first || words.some((w) => w.split('-').some((x) => NOBODY.has(x.toLowerCase())))) return undefined;
  // An initial, a login with dots, or too long for a title.
  if (!/^\p{L}[\p{L}\p{M}'’-]*$/u.test(first) || [...first].length > 16) return undefined;
  const cased = first.toLowerCase() !== first.toUpperCase();
  if (!cased) return first;
  if ([...first].length < 2) return undefined;
  const low = first === first.toLowerCase(), high = first === first.toUpperCase();
  // One word in one case is a login or initials; with a last name beside it, it is only how they type.
  if (words.length === 1 && (low || high)) return undefined;
  if (high) return [...first].length < 3 ? undefined : first.toLowerCase().split('-').map(upper).join('-');
  return low ? upper(first) : first;
}

/** What the user typed, kept as it is: one line, not too long for a title. Empty: no name. */
export function typedName(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return [...raw.replace(/[\p{Cc}\p{Cf}\s]+/gu, ' ').trim()].slice(0, NAME_MAX).join('').trim();
}

/** "Good evening" with the name. Words about the weather stay without one. */
export function withName(text: string, name: string | undefined): string {
  if (!name) return text;
  if (text === 'Happy New Year!') return `Happy New Year, ${name}!`;
  if (text === 'Hello, night owl') return `Hello, ${name}`;
  return text.startsWith('Good ') ? `${text}, ${name}` : text;
}
