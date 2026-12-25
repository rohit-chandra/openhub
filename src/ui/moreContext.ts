import { errorMessage } from '../core/engine';
import type { GithubAccess } from '../core/github';
import { GithubError, listGithubItems, originRepo, readGithubItem } from '../core/github';
import { newId } from '../core/ids';
import { githubContext, githubLabel, parseGithubInput, terminalContext, terminalSelectionContext } from '../shared/context';
import type { Attachment } from '../shared/types';
import type { ControllerHost } from './controller';

/** What adding terminal and GitHub context needs from the chat. */
export interface MoreContextHost {
  host: ControllerHost;
  attachments(): Attachment[];
  add(attachment: Attachment): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  /** Put text back into the message box (a pasted link that could not be read). */
  insertText(text: string): void;
  /** Tests: no `gh`, or a fake `fetch`. */
  github?: Partial<Pick<GithubAccess, 'gh' | 'fetch'>>;
}

/**
 * The + menu's Terminal output and GitHub issue or PR items: each reads
 * its source and adds an attachment that carries the text, shown as a chip. See
 * `src/shared/context.ts` for the labels and the text the agent gets.
 */
export class MoreContext {
  constructor(private readonly c: MoreContextHost) {}

  async add(kind: 'terminal' | 'github', url?: string): Promise<void> {
    return kind === 'terminal' ? this.terminal() : this.github(url);
  }

  private push(a: Omit<Attachment, 'id'>): void {
    // The same text twice is one chip.
    if (this.c.attachments().some((x) => x.context === a.context && x.name === a.name && x.text === a.text)) return;
    this.c.add({ ...a, id: newId('att') });
  }

  /** What is selected in the terminal, else its last command with the output. */
  async terminal(): Promise<void> {
    const selected = await this.c.host.terminalSelection();
    if (selected.text?.trim()) {
      const terminal = selected.terminal ?? 'terminal';
      const ctx = terminalSelectionContext(selected.text, terminal);
      return this.push({ kind: 'selection', context: 'terminal', name: `Terminal selection (${terminal})`, label: ctx.label, mime: 'text/plain', text: ctx.text, size: ctx.text.length });
    }
    const { run, problem } = this.c.host.terminalOutput();
    if (!run) return this.c.notify('info', problem ?? 'No command has finished in the active terminal yet.');
    const ctx = terminalContext(run);
    this.push({ kind: 'selection', context: 'terminal', name: `Terminal: ${run.command.length > 60 ? `${run.command.slice(0, 59)}…` : run.command}`, label: ctx.label, mime: 'text/plain', text: ctx.text, size: ctx.text.length });
  }

  private access(ask: boolean): GithubAccess {
    return {
      cwd: this.c.host.cwd(),
      token: (create) => this.c.host.githubToken(create),
      confirm: (message, action) => (ask ? this.c.host.confirm(message, action) : Promise.resolve(false)),
      ...this.c.github,
    };
  }

  /** A pasted link, or (from the menu) a link, `#12` or a pick from the project's open issues and pull requests. */
  async github(url?: string): Promise<void> {
    const origin = await originRepo(this.c.host.cwd()).catch(() => undefined);
    let input = url;
    if (input === undefined) {
      // The project's open issues and pull requests, when GitHub can be read without asking anyone.
      const listed = origin ? await listGithubItems(origin, this.access(false)).catch(() => undefined) : undefined;
      if (listed?.length) {
        const PASTE = -1;
        const picked = await this.c.host.pick<number>(
          [{ label: '$(link) Paste a link…', description: 'An issue or pull request of any repository', value: PASTE }, ...listed.map((i) => ({ label: `#${i.number} ${i.title}`, description: i.pull ? 'Pull request' : 'Issue', value: i.number }))],
          { title: 'OpenHub: Add a GitHub issue or pull request', placeholder: `Open in ${origin!.owner}/${origin!.repo}, or paste a link` },
        );
        if (picked === undefined) return;
        input = picked === PASTE ? undefined : String(picked);
      }
      input ??= await this.c.host.input({ title: 'OpenHub: Add a GitHub issue or pull request', prompt: origin ? `A link, or a number of ${origin.owner}/${origin.repo} (#12)` : 'A link to an issue or pull request', placeholder: 'https://github.com/owner/repo/issues/12' });
      if (!input?.trim()) return;
    }
    const ref = parseGithubInput(input, origin);
    if (!ref) {
      this.c.notify('warn', origin ? 'That is not a GitHub issue or pull request. Paste a link like https://github.com/owner/repo/issues/12, or a number like #12.' : 'That is not a GitHub issue or pull request. Paste a link like https://github.com/owner/repo/issues/12.');
      if (url) this.c.insertText(url);
      return;
    }
    try {
      const item = await readGithubItem(ref, this.access(true));
      const text = githubContext(item);
      this.push({ kind: 'selection', context: 'github', name: `${ref.owner}/${ref.repo}#${ref.number}`, label: githubLabel(item), mime: 'text/markdown', text, size: text.length });
    } catch (err) {
      this.c.notify('warn', err instanceof GithubError ? err.message : `Could not read #${ref.number} from GitHub: ${errorMessage(err)}`);
      // A pasted link is not lost: it goes back into the box as text.
      if (url) this.c.insertText(url);
    }
  }
}
