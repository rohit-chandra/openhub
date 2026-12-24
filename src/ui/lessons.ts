import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import { LessonStore, projectScopes } from '../core/lessonStore';
import { instructionFiles } from '../core/promptSources';
import type { KeyValueStore } from '../core/usageLedger';
import { readNote } from '../shared/agentNote';
import { withoutMixLine } from '../shared/effortMix';
import { LESSONS_SENT, LESSON_SYSTEM, cleanLesson, fixLesson, isOldLesson, lessonKey, lessonRequest, lessonsForAgent, maybeLesson, parseLesson, plainFixes, saysIt, withLessons } from '../shared/lessons';
import type { Lesson, LessonOffer, LessonsAction, LessonsState } from '../shared/lessons';
import type { Attachment, ChatMessage, EngineId, ModelRef, TokenUsage } from '../shared/types';

/** What this window's project keeps on this computer only: fixes seen once, and lessons turned down. */
const FIXES_KEY = 'lessons.fixes';
const NO_KEY = 'lessons.declined';
const SYNC = 'lessons.sync';
const MAX_FIXES = 40;
const MAX_NO = 60;
const SETTLED_MS = 30_000;

export interface LessonsHost {
  log: Logger;
  /** This project's, and every window's. */
  state: KeyValueStore;
  shared: KeyValueStore;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  syncKeys(keys: string[]): void;
  cwd(): string | undefined;
  env(): NodeJS.ProcessEnv;
  enabled(): boolean;
  view(): LessonsState;
  show(patch: Partial<LessonsState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean };
  /** The low-cost model that is asked whether a correction holds for later; undefined when none can be, or the budget is used up. */
  model(): Promise<{ engine: Engine; sessionId: string; model: ModelRef } | undefined>;
  recordUsage(engine: Engine, sessionId: string, model: ModelRef, usage: TokenUsage): void;
  /** The text with every secret taken out. */
  masked(text: string): Promise<string>;
  confirm(message: string, action: string): Promise<boolean>;
}

const SECRET = 'That looks like it holds a secret. Lessons go to every engine, so leave it out.';
const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');

/** Lessons: offered, kept, listed and sent (see `src/shared/lessons.ts`). */
export class Lessons {
  private readonly store: LessonStore;
  private scopes: { cwd: string; scope: Promise<string> } | undefined;
  /** User messages that were looked at. */
  private readonly read = new Set<string>();
  private abort = new AbortController();
  /** The user writes on while a model is asked: the offer waits for the next pause. */
  private waiting: LessonOffer | undefined;

  constructor(private readonly c: LessonsHost) {
    this.store = new LessonStore(c.shared, () => this.syncOn(), (keys) => c.syncKeys(keys));
  }

  private syncOn(): boolean {
    return this.c.config<boolean>(SYNC, false) === true;
  }

  /** At the start, and when the setting changed. */
  async start(): Promise<void> {
    await this.store.start();
    await this.refresh();
  }

  dispose(): void {
    this.abort.abort();
  }

  private async scope(fresh = false): Promise<string> {
    const cwd = this.c.cwd() ?? '';
    if (!cwd) return 'f:none';
    if (fresh || this.scopes?.cwd !== cwd) {
      const scope = projectScopes(cwd).then(async (s) => {
        await this.store.adopt(s.folder, s.scope);
        return s.scope;
      });
      this.scopes = { cwd, scope };
      // What failed once may work the next time.
      scope.catch(() => (this.scopes = undefined));
    }
    return this.scopes!.scope;
  }

  /** The list as storage has it now. `fresh`: the folder may have got a remote meanwhile. */
  async refresh(fresh = false): Promise<void> {
    const scope = await this.scope(fresh);
    const now = Date.now();
    this.c.show({ list: this.store.list(scope).map((l) => ({ id: l.id, text: l.text, all: l.scope === 'all', from: l.from, at: l.at, ...(isOldLesson(l, now) ? { old: true } : {}) })), others: this.store.others(scope), sync: this.syncOn() });
  }

  /* ------------------------------------------------------------- sending */

  /** For the first message of a new chat: without what the engine reads in the project's own files. */
  async attachment(engine: EngineId): Promise<Attachment | undefined> {
    if (!this.c.enabled()) return undefined;
    await this.refresh();
    let texts = this.c.view().list.map((l) => l.text);
    if (!texts.length) return undefined;
    const files = await this.instructions(engine).catch(() => '');
    texts = texts.filter((t) => !saysIt(files, t)).slice(0, LESSONS_SENT);
    if (!texts.length) return undefined;
    const text = lessonsForAgent(texts);
    return { id: newId('att'), kind: 'selection', name: texts.length === 1 ? '1 lesson' : `${texts.length} lessons`, mime: 'text/plain', text, size: text.length };
  }

  private async instructions(engine: EngineId): Promise<string> {
    const out: string[] = [];
    const add = async (file: string, chars?: number): Promise<string> => {
      // OpenCode 2 sees a change only some seconds later: until then a lesson goes twice rather than not at all.
      if (Date.now() - (await fs.stat(file)).mtimeMs < SETTLED_MS) return '';
      const text = (await fs.readFile(file, 'utf8')).slice(0, chars);
      out.push(text);
      return text;
    };
    for (const f of await instructionFiles(engine, this.c.cwd(), this.c.env())) {
      const text = await add(f.path, f.chars);
      // Claude Code reads AGENTS.md only where its own file points to it.
      if (engine === 'claude-code' && /(?:^|\s)@(?:\.\/)?AGENTS\.md\b/m.test(text)) await add(path.join(path.dirname(f.path), 'AGENTS.md')).catch(() => undefined);
    }
    return out.join('\n');
  }

  /* ------------------------------------------------------------ learning */

  /** The user sent a message: what was offered before it is over. */
  sending(): void {
    if (this.c.view().offer || this.c.view().saved) this.c.show({ offer: undefined, saved: undefined });
  }

  /** A reply ended: was the agent corrected, or the same failure fixed the same way again? */
  async turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], start: number): Promise<void> {
    if (!this.c.enabled() || start < 0) return;
    if (this.waiting?.sessionId === sessionId && this.waiting.engine === engine) return this.offer(this.waiting);
    const turn = messages.slice(start);
    const repeated = await this.repeated(turn, messages[start].id);
    // From the turn's end: the last correction is the one that counts.
    for (let i = messages.length - 1; i >= start; i--) {
      const m = messages[i];
      if (m.role !== 'user' || m.id.startsWith('local_') || m.shell || this.read.has(m.id)) continue;
      this.read.add(m.id);
      const text = withoutMixLine(textOf(m));
      const before = messages.slice(0, i).reverse().find((x) => x.role === 'assistant' && textOf(x).trim());
      const worked = messages.slice(0, i).some((x) => x.role === 'assistant');
      if (readNote(text) || !maybeLesson(text, worked)) continue;
      const lesson = await this.ask(text, before ? textOf(before) : '');
      if (lesson) return this.offer({ engine, sessionId, text: lesson, from: 'said' });
      break;
    }
    if (repeated) await this.offer({ engine, sessionId, ...repeated, from: 'fixed' });
  }

  private async ask(message: string, before: string): Promise<string | undefined> {
    const signal = this.abort.signal;
    try {
      const m = await this.c.model();
      if (!m?.engine.suggestTitle || signal.aborted) return undefined;
      const text = lessonRequest({ message, before, kept: this.c.view().list.map((l) => l.text) });
      const answer = await m.engine.suggestTitle(m.sessionId, { model: m.model, text: `${LESSON_SYSTEM}\n\n${text}`, system: LESSON_SYSTEM, maxTokens: 1500, apart: true }, signal);
      if (answer?.usage) this.c.recordUsage(m.engine, m.sessionId, answer.model ?? m.model, answer.usage);
      return signal.aborted ? undefined : parseLesson(answer?.text ?? '');
    } catch (err) {
      if (!signal.aborted) this.c.log.warn(`Lessons: ${withoutStack(errorMessage(err))}`);
      return undefined;
    }
  }

  /** The fixes of this turn, remembered; the first one that was also made in an earlier turn. */
  private async repeated(turn: readonly ChatMessage[], turnId: string): Promise<{ text: string; before: number } | undefined> {
    const fixes = plainFixes(turn);
    if (!fixes.length) return undefined;
    const kept = this.c.state.get<{ fix: string; at: number; turn: string }[]>(FIXES_KEY);
    let list = Array.isArray(kept) ? kept : [];
    let found: { text: string; before: number } | undefined;
    for (const f of fixes) {
      const text = fixLesson(f);
      if ((await this.c.masked(text)) !== text) continue;
      const was = list.find((x) => x.fix === text);
      if (was?.turn === turnId) continue;
      if (was) found ??= { text, before: was.at };
      list = [...list.filter((x) => x !== was), { fix: text, at: Date.now(), turn: turnId }].slice(-MAX_FIXES);
    }
    await this.c.state.update(FIXES_KEY, list);
    return found;
  }

  private async offer(o: LessonOffer): Promise<void> {
    this.waiting = undefined;
    await this.refresh();
    const k = lessonKey(o.text);
    if (!k || this.c.view().list.some((l) => lessonKey(l.text) === k) || this.declined().includes(k) || (await this.c.masked(o.text)) !== o.text) return;
    const now = this.c.open();
    if (now.engine !== o.engine || now.sessionId !== o.sessionId) return;
    if (now.busy) this.waiting = o;
    else this.c.show({ offer: o, saved: undefined });
  }

  private declined(): string[] {
    const v = this.c.state.get<string[]>(NO_KEY);
    return Array.isArray(v) ? v : [];
  }

  /* ------------------------------------------------------------ the user */

  async handle(a: LessonsAction): Promise<void> {
    this.c.show({ error: undefined });
    try {
      await this.act(a);
    } catch (err) {
      this.c.show({ error: `Not saved: ${withoutStack(errorMessage(err))}` });
    }
  }

  private async act(a: LessonsAction): Promise<void> {
    const v = this.c.view();
    switch (a.kind) {
      case 'lessonSave': {
        if (!v.offer) return;
        const { engine, sessionId, from } = v.offer;
        const id = await this.keep(a.text, a.all, from);
        if (id) this.c.show({ offer: undefined, saved: { engine, sessionId, id, all: a.all === true } });
        return;
      }
      case 'lessonNo':
        if (v.offer) await this.c.state.update(NO_KEY, [...this.declined(), lessonKey(v.offer.text)].slice(-MAX_NO));
        return this.c.show({ offer: undefined });
      case 'lessonUndo':
        if (v.saved) await this.store.remove(v.saved.id);
        this.c.show({ saved: undefined });
        return this.refresh();
      case 'lessonAdd':
        return void (await this.keep(a.text, a.all, 'own'));
      case 'lessonEdit': {
        const was = v.list.find((l) => l.id === a.id);
        if (was) await this.keep(a.text, a.all, was.from, was);
        return;
      }
      case 'lessonKeep': {
        const was = v.list.find((l) => l.id === a.id);
        if (was) await this.keep(was.text, was.all, was.from, was);
        return;
      }
      case 'lessonRemove':
        await this.store.remove(String(a.id));
        return this.refresh();
      case 'lessonsClear': {
        const n = v.list.length + v.others;
        if (!n || !(await this.c.confirm(`Remove ${n === 1 ? 'the lesson' : `all ${n} lessons`}, of every project${v.sync ? ' and on your other computers' : ''}? This cannot be undone.`, 'Remove'))) return;
        await this.store.clear();
        this.c.show({ saved: undefined, share: undefined });
        return this.refresh();
      }
      case 'lessonsSync':
        await this.c.updateConfig(SYNC, a.on === true);
        return this.start();
      case 'lessonsShare':
        return this.share();
      case 'lessonsShareWrite':
        return this.share(true);
      case 'lessonsShareClose':
        return this.c.show({ share: undefined });
    }
  }

  private async keep(raw: string, all: boolean, from: Lesson['from'], was?: { id: string; at: number }): Promise<string | undefined> {
    const text = cleanLesson(String(raw ?? ''));
    if (!text) return undefined;
    if ((await this.c.masked(text)) !== text) {
      this.c.show({ error: SECRET });
      return undefined;
    }
    const scope = all === true ? 'all' : await this.scope();
    const same = this.c.view().list.find((l) => l.id !== was?.id && l.all === (all === true) && lessonKey(l.text) === lessonKey(text));
    const now = Date.now();
    if (same && was) await this.store.remove(was.id);
    const id = same?.id ?? was?.id ?? newId('les');
    await this.store.put({ id, text, scope, from, at: same?.at ?? was?.at ?? now, changed: now });
    await this.refresh();
    return id;
  }

  /** AGENTS.md: first what would be added, then the file itself. Nothing is committed. */
  private async share(write = false): Promise<void> {
    const cwd = this.c.cwd();
    if (!cwd) return this.c.show({ error: 'Open a folder first: AGENTS.md belongs to a project.' });
    const file = path.join(cwd, 'AGENTS.md');
    const was = await fs.readFile(file, 'utf8').catch((err: NodeJS.ErrnoException) => {
      if (err.code === 'ENOENT') return undefined;
      throw err;
    });
    const next = withLessons(was, this.c.view().list.filter((l) => !l.all).map((l) => l.text));
    if (!write) return this.c.show({ share: { add: next.added, exists: was !== undefined } });
    if (next.added.length) await fs.writeFile(file, next.content, 'utf8');
    this.c.show({ share: { add: [], exists: true, done: next.added.length } });
  }
}
