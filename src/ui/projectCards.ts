import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import { projectFiles, scanCommands, shortFileList, staleLines } from '../core/projectScan';
import { runShell } from '../core/shell';
import type { ShellHandle } from '../core/shell';
import type { KeyValueStore } from '../core/usageLedger';
import { PLACES_SYSTEM, cardForAgent, checkable, parseCard, parsePlaces, placesRequest } from '../shared/projectCard';
import type { CardLine, ProjectCard, ProjectCardView } from '../shared/projectCard';
import { formatStepMs } from '../shared/steps';
import type { Attachment, ModelRef, TokenUsage } from '../shared/types';

const KEY = 'projectCard';
/** Pressed all the same, from a chat that was drawn before: never without an answer. */
const NO_FOLDER = 'Open a folder first: the card is kept for each project.';
const NOT_TRUSTED = 'Trust this folder first: the card is written from its files.';
const CHECK_MS = 10 * 60_000;

export interface ProjectCardHost {
  log: Logger;
  state: KeyValueStore;
  cwd(): string | undefined;
  trusted(): boolean;
  enabled(): boolean;
  view(): ProjectCardView;
  show(view: ProjectCardView): void;
  open(): void;
  /** The engine, session and low-cost model that name the places; undefined when none can be asked. */
  model(): Promise<{ engine: Engine; sessionId: string; model: ModelRef; done(): Promise<void> } | undefined>;
  recordUsage(engine: Engine, sessionId: string, model: ModelRef, usage: TokenUsage): void;
  confirm(message: string, action: string): Promise<boolean>;
  shellPath(): string | undefined;
  /** The environment for the check commands, without the user's secrets. */
  env(): NodeJS.ProcessEnv;
  storageDir: string | undefined;
}

/** The project card: written once, checked by running it, sent with each new chat's first message. */
export class ProjectCards {
  private running: ShellHandle | undefined;
  private abort: AbortController | undefined;

  constructor(private readonly c: ProjectCardHost) {}

  initial(): ProjectCardView {
    const kept = this.c.state.get<ProjectCard>(KEY);
    if (!kept || !Array.isArray(kept.lines)) return { card: undefined };
    return { card: { ...kept, lines: kept.lines.map((l) => (l.check === 'running' ? { ...l, check: undefined } : l)) } };
  }

  dispose(): void {
    this.stop();
  }

  stop(): void {
    this.abort?.abort();
    this.running?.stop();
  }

  private async keep(card: ProjectCard | undefined, more: Partial<ProjectCardView> = {}): Promise<void> {
    this.c.show({ card, ...more });
    await this.c.state.update(KEY, card);
  }

  async open(): Promise<void> {
    this.c.open();
    await this.refresh();
  }

  /** Look whether the lines are still true, without running anything. */
  private async refresh(): Promise<void> {
    const root = this.c.cwd();
    const { card, busy } = this.c.view();
    if (!root || !card || busy) return;
    const lines = await staleLines(root, card);
    if (this.c.view().card === card && lines.some((l, i) => l !== card.lines[i])) await this.keep({ ...card, lines });
  }

  /** For the first message of a new chat. */
  async attachment(): Promise<Attachment | undefined> {
    if (!this.c.enabled() || !this.c.view().card) return undefined;
    await this.refresh();
    const text = cardForAgent(this.c.view().card);
    return text ? { id: newId('att'), kind: 'selection', name: 'Project card', mime: 'text/plain', text, size: text.length } : undefined;
  }

  async write(): Promise<void> {
    const root = this.c.cwd();
    const was = this.c.view().card;
    if (this.c.view().busy) return;
    if (!root || !this.c.trusted()) return this.c.show({ card: was, error: root ? NOT_TRUSTED : NO_FOLDER });
    this.c.show({ card: was, busy: 'writing' });
    const abort = (this.abort = new AbortController());
    let error: string | undefined;
    const name = path.basename(root) || root; // a whole drive has no name of its own
    const [commands, files] = await Promise.all([scanCommands(root), projectFiles(root)]);
    let places: CardLine[] = [];
    const ask = files.length ? await this.c.model().catch(() => undefined) : undefined;
    if (ask) {
      try {
        const readme = files.find((f) => /^readme(\.\w+)?$/i.test(f));
        const list = shortFileList(files);
        const text = placesRequest(name, list, readme ? await fs.readFile(path.join(root, readme), 'utf8').catch(() => '') : '');
        const answer = await ask.engine.suggestTitle!(ask.sessionId, { model: ask.model, text: `${PLACES_SYSTEM}\n\n${text}`, system: PLACES_SYSTEM, maxTokens: 1500, apart: true }, abort.signal);
        if (answer?.usage) this.c.recordUsage(ask.engine, ask.sessionId, answer.model ?? ask.model, answer.usage);
        places = parsePlaces(answer?.text ?? '', files);
        if (!places.length && !abort.signal.aborted) error = 'The model named no folders. Add them yourself with Edit.';
      } catch (err) {
        if (!abort.signal.aborted) error = `What lives where could not be asked: ${withoutStack(errorMessage(err))}`;
      } finally {
        await ask.done().catch(() => undefined);
      }
    } else error = 'Pick a model first to have the folders described, or add them yourself with Edit.';
    if (abort.signal.aborted) return this.c.show({ card: was });
    const lines = [...commands, ...places];
    if (!lines.length) return this.c.show({ card: was, error: error ?? 'Nothing was found to put on a card.' });
    await this.keep({ name, lines }, error ? { error } : {});
  }

  async save(text: string): Promise<void> {
    const root = this.c.cwd();
    const card = this.c.view().card ?? { name: root ? path.basename(root) || root : 'Project', lines: [] };
    await this.keep(parseCard(text, card));
    await this.refresh();
  }

  async remove(): Promise<void> {
    this.stop();
    await this.keep(undefined);
  }

  /** Run the commands that end by themselves, one after the other, after the user has seen them. */
  async check(): Promise<void> {
    const root = this.c.cwd();
    const start = this.c.view().card;
    if (!start || this.c.view().busy) return;
    if (!root || !this.c.trusted()) return this.c.show({ card: start, error: root ? NOT_TRUSTED : NO_FOLDER });
    const lines = await staleLines(root, start);
    const todo = lines.filter((l) => checkable(l) && l.check !== 'gone');
    if (!todo.length) return this.keep({ ...start, lines });
    if (!(await this.c.confirm(`Run ${todo.length === 1 ? 'this command' : 'these commands'} now to see whether the card is right?\n\n${todo.map((l) => l.value).join('\n')}`, 'Run'))) return;
    const abort = (this.abort = new AbortController());
    let card: ProjectCard = { ...start, lines };
    const put = (value: string, patch: Partial<CardLine>) => {
      card = { ...card, lines: card.lines.map((l) => (l.value === value ? { ...l, ...patch } : l)) };
      this.c.show({ card, busy: 'checking' });
    };
    for (const l of todo) {
      if (abort.signal.aborted) break;
      put(l.value, { check: 'running', said: undefined });
      const at = Date.now();
      const run = (this.running = runShell({ command: l.value, cwd: root, shell: this.c.shellPath(), env: this.c.env(), onOutput: () => undefined, ...(this.c.storageDir ? { logDir: path.join(this.c.storageDir, 'card-checks') } : {}) }));
      const timer = setTimeout(() => run.stop(), CHECK_MS);
      const r = await run.done.catch((err) => ({ code: -1, stopped: false, output: errorMessage(err) }));
      clearTimeout(timer);
      if (abort.signal.aborted) put(l.value, { check: undefined, said: undefined });
      else put(l.value, r.stopped ? { check: 'failed', said: 'took longer than 10 min' } : r.code === 0 ? { check: 'works', said: formatStepMs(Date.now() - at) } : { check: 'failed', said: `exit ${r.code ?? '?'}` });
    }
    this.running = undefined;
    await this.keep({ ...card, checkedAt: Date.now() });
  }
}
