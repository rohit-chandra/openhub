import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { claudeNotes, claudeReadsNotes } from '../core/claudeNotes';
import type { ClaudeNote } from '../core/claudeNotes';
import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import { LessonStore, projectScopes } from '../core/lessonStore';
import { MemoryFile } from '../core/memoryFile';
import { commandOfCall } from '../core/outputCheck';
import { findExecutable, runCapture } from '../core/process';
import type { ToolCall } from '../core/outputCheck';
import { instructionFiles } from '../core/promptSources';
import type { KeyValueStore } from '../core/usageLedger';
import { noteText, readNote } from '../shared/agentNote';
import { commandFailed } from '../shared/circles';
import { CHECK_SYSTEM, COMMIT_MARK, TOO_MANY, TRY_COMMITS, brokenIn, checkRequest, cleanFiles, forbidden, lineId, parseChecks, plainCheck, splitWords, tryOn } from '../shared/codeCheck';
import type { CodeCheck, CodeHit, CodeRule } from '../shared/codeCheck';
import { withoutMixLine } from '../shared/effortMix';
import { LESSON_SYSTEM, cleanLesson, describeRequest, fixLesson, foundNone, isAlways, isOldLesson, lessonKey, lessonRequest, lessonsForAgent, maybeLesson, parseDescribed, parseLesson, plainFixes, saysIt, toldToRemember, withLessons } from '../shared/lessons';
import type { FoundLesson, Lesson, LessonOffer, LessonView, LessonsAction, LessonsState, NoteView, RuleMet, Signs } from '../shared/lessons';
import { sameMatter, statedRule, trueToMessage, whenWith } from '../shared/lessonCheck';
import { NOTHING, fit, pickMemories, subject, versionOf } from '../shared/memoryPick';
import type { Given } from '../shared/memoryPick';
import { RIGHT_TIMES, STOPPED_RULE, breaks, commandOfRule, fineFor, stoppedText } from '../shared/ruleCheck';
import { jobOf } from '../shared/skillJobs';
import { stepCommand, stepKind } from '../shared/steps';
import type { Attachment, ChatMessage, EngineId, ModelRef, PromptInput, TokenUsage, ToolPart } from '../shared/types';

/** What this window's project keeps on this computer only: fixes seen once, lessons turned down, and what each chat was given. */
const FIXES_KEY = 'lessons.fixes';
const NO_KEY = 'lessons.declined';
const SENT_KEY = 'memory.sent';
const LOOKED_KEY = 'memory.looked';
const NOTES_KEY = 'memory.notesHidden';
const SYNC = 'lessons.sync';
const MAX_FIXES = 40;
const MAX_NO = 60;
const MAX_CHATS = 100;
/** Suggestions nobody answered; past this the oldest goes. */
const MAX_WAITING = 30;
const SETTLED_MS = 30_000;
const WEEK_MS = 7 * 86_400_000;
/** A model is asked this often in one chat because of what happened, without words that say "remember". */
const SIGN_ASKS = 2;
/** More than this is generated code (as in `weakChecks.ts`: the same diff serves both). */
const MAX_DIFF = 2_000_000;
/** The last commits a check is tried on, in characters. */
const MAX_LOG = 12_000_000;
/** Rules a model says "when" for in one request. */
const DESCRIBE = 20;

export interface LessonsHost {
  log: Logger;
  /** This project's, and every window's. */
  state: KeyValueStore;
  shared: KeyValueStore;
  /** Where the second copy is kept; undefined: none. */
  memoryDir: string | undefined;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  syncKeys(keys: string[]): void;
  cwd(): string | undefined;
  env(): NodeJS.ProcessEnv;
  enabled(): boolean;
  view(): LessonsState;
  show(patch: Partial<LessonsState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean; messages: readonly ChatMessage[] };
  /** The diff from before a turn to the end of the last of `through`, without protected files. */
  patch(turnId: string, maxChars: number, through: string[]): Promise<{ diff: string; cut: boolean } | undefined>;
  /** The files the last turns of the open chat changed, the latest turn first. */
  changed(): string[][];
  /** The low-cost model that is asked whether a correction holds for later; undefined when none can be, or the budget is used up. */
  model(): Promise<{ engine: Engine; sessionId: string; model: ModelRef } | undefined>;
  recordUsage(engine: Engine, sessionId: string, model: ModelRef, usage: TokenUsage): void;
  /** The text with every secret taken out. */
  masked(text: string): Promise<string>;
  confirm(message: string, action: string): Promise<boolean>;
  /** A message of OpenHub's own to the working agent; false when it takes none now. */
  tell(text: string): Promise<boolean>;
  /** The same once the reply has ended. */
  followUp(text: string): Promise<boolean>;
  notify(text: string): void;
  saveText(name: string, content: string): Promise<void>;
  /** Whether commands are stopped by a rule has changed: the engines need their hooks. */
  rulesChanged(): void;
}

const SECRET = 'That looks like it holds a secret. Memories go to every engine, so leave it out.';
const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
const slot = (engine: EngineId, sessionId: string): string => `${engine}:${sessionId}`;
const COMPACTED = /^Conversation compacted/;
const cutsIn = (messages: readonly ChatMessage[]): number => messages.reduce((n, m) => n + m.parts.filter((p) => p.type === 'notice' && COMPACTED.test(p.text)).length, 0);

const MAX_NOTES = 400;

/** A note as the list shows it. A rule against it: one that forbids what the note asks for. */
function noteView(n: ClaudeNote, list: readonly LessonView[]): NoteView {
  const not = forbidden(n.text).join(' ').toLowerCase();
  const names = (word: string, t: string) => new RegExp(`(?:^|[^\\w-])${word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(t);
  const against = list.find((l) => {
    const word = l.run?.never ?? commandOfRule(l.text);
    return !!word && names(word, n.text) && !names(word, not);
  });
  return { id: n.id, kind: n.kind, text: n.text, at: n.at, ...(against ? { against: against.text } : {}) };
}

/** The user's memory: noticed, kept, listed, chosen and sent, and its rules about commands held (see `src/shared/lessons.ts`). */
export class Lessons {
  private readonly store: LessonStore;
  private scopes: { cwd: string; scope: Promise<string> } | undefined;
  /** User messages that were looked at. */
  private readonly read = new Set<string>();
  private abort = new AbortController();
  /** The user writes on while a model is asked: the offer waits for the next pause. */
  private waiting: LessonOffer | undefined;
  /** What happened in the open chat since its last message (`Signs`), and how often a model was asked for that alone. */
  private signs: { slot: string; signs: Signs } | undefined;
  private readonly asked = new Map<string, number>();
  /** This project's rules about commands, as `before` needs them: at once. */
  private rules: Lesson[] = [];
  private hadStops = false;
  /** Commands the user lets through one time. */
  private readonly once = new Set<string>();
  /** The rule whose third fix is under way. */
  private askStop: string | undefined;
  /** The same for a rule about code. */
  private askFix: string | undefined;
  /** Tried in this window; a model that cannot say when a rule matters is not asked again. */
  private readonly described = new Set<string>();
  private readonly against = new Map<string, string>();
  /** The user's message whose reply is held against the rules about code, and OpenHub's own turns after it. */
  private run: { slot: string; turnId: string; through: string[]; closed: Set<string>; fixing?: { id: string; hit: CodeHit } } | undefined;
  /** Lines of that reply that broke a rule and wait for an answer. */
  private hits: { id: string; text: string; list: CodeHit[] } | undefined;
  /** Rules whose way of being checked was looked for in this window. */
  private readonly looked = new Set<string>();
  /** The agent was told to remember something and used the tool for it. */
  private viaTool: string | undefined;

  constructor(private readonly c: LessonsHost) {
    this.store = new LessonStore(c.shared, () => this.syncOn(), (keys) => c.syncKeys(keys), c.memoryDir ? new MemoryFile(c.memoryDir) : undefined, (t) => c.log.warn(t));
  }

  private syncOn(): boolean {
    return this.c.config<boolean>(SYNC, false) === true;
  }

  /** At the start, and when the setting changed. */
  async start(): Promise<void> {
    const restored = await this.store.start();
    await this.refresh();
    if (restored) this.c.show({ restored });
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
    const list = this.store.list(scope);
    const given = this.givenHere();
    const view = (l: Lesson): LessonView => {
      const other = this.against.has(l.id) ? list.find((x) => x.id === this.against.get(l.id)) : undefined;
      return {
        id: l.id,
        text: l.text,
        all: l.scope === 'all',
        from: l.from,
        at: l.at,
        always: isAlways(l),
        ...(isOldLesson(l, now) ? { old: true } : {}),
        ...(l.when ? { when: l.when } : {}),
        ...(l.run ? { run: l.run } : {}),
        ...(l.code ? { code: l.code } : {}),
        ...(given.ids.includes(versionOf(l)) ? { here: true } : {}),
        ...(given.skip.includes(l.id) ? { skipped: true } : {}),
        ...(other ? { against: { id: other.id, text: other.text } } : {}),
      };
    };
    this.rules = list.filter((l) => l.run);
    const stops = this.stops();
    const waiting = this.store.waiting(scope);
    const looked = this.c.state.get<number>(LOOKED_KEY) ?? 0;
    this.c.show({
      list: list.map(view),
      waiting: waiting.map(view),
      removed: this.store.removed(scope).map(view),
      nudge: waiting.some((l) => now - l.at > WEEK_MS) && now - looked > WEEK_MS,
      others: this.store.others(scope),
      sync: this.syncOn(),
    });
    if (stops !== this.hadStops) {
      this.hadStops = stops;
      this.c.rulesChanged();
    }
  }

  /** The user opened the list. */
  async look(): Promise<void> {
    if (this.c.view().notes?.added) this.c.show({ notes: undefined });
    await this.refresh(true);
    await this.countNotes();
  }

  /* ------------------------------------------------------------- sending */

  private sentTo(key: string): Given {
    const all = this.c.state.get<Record<string, Given>>(SENT_KEY);
    const g = all && typeof all === 'object' ? all[key] : undefined;
    return g && Array.isArray(g.ids) && Array.isArray(g.skip) ? g : NOTHING;
  }

  private givenHere(): Given {
    const { engine, sessionId } = this.c.open();
    return sessionId ? this.sentTo(slot(engine, sessionId)) : NOTHING;
  }

  private async keepSent(key: string, given: Given): Promise<void> {
    const all = { ...this.c.state.get<Record<string, Given>>(SENT_KEY) };
    // The one used last is at the end: the oldest go first.
    delete all[key];
    all[key] = given;
    await this.c.state.update(SENT_KEY, Object.fromEntries(Object.entries(all).slice(-MAX_CHATS)));
  }

  /** What goes along with a message: see `memoryPick.ts`. Without what the engine reads in the project's own files. */
  async attachment(engine: EngineId, sessionId: string, input: Pick<PromptInput, 'text' | 'attachments'>): Promise<Attachment | undefined> {
    if (!this.c.enabled()) return undefined;
    const scope = await this.scope();
    const key = slot(engine, sessionId);
    const cuts = cutsIn(this.c.open().messages);
    const had = this.sentTo(key);
    // Summarized since: what went before may be gone from the conversation.
    const given = cuts > (had.cuts ?? 0) ? { ...had, ids: [], chars: 0, cuts } : had;
    const about = [input.text, ...input.attachments.map((a) => a.name), ...(this.c.changed()[0] ?? []), jobOf(input.text)?.id ?? ''].join('\n');
    const list = this.store.list(scope);
    const pick = (known?: (t: string) => boolean) => pickMemories(list, about, given, known, (id) => this.store.get(id));
    let p = pick();
    if (p.send.length) {
      const files = await this.instructions(engine).catch(() => '');
      const notes = engine === 'claude-code' ? await this.claudeKnows(list).catch(() => new Set<string>()) : new Set<string>();
      if (files || notes.size) p = pick((t) => notes.has(t) || (!!files && saysIt(files, t)));
    }
    if (p.given !== had && JSON.stringify(p.given) !== JSON.stringify(had)) await this.keepSent(key, p.given);
    await this.refresh();
    if (!p.send.length && !p.over.length) return undefined;
    const text = lessonsForAgent(p.send.map((l) => (p.changed.has(l.id) ? `${l.text} (changed, this replaces the earlier version)` : l.text)), p.over.map((l) => l.text));
    const n = p.send.length || p.over.length;
    return { id: newId('att'), kind: 'selection', name: p.send.length ? `${n} ${n === 1 ? 'memory' : 'memories'}` : `${n} ${n === 1 ? 'memory' : 'memories'} taken back`, mime: 'text/plain', text, size: text.length };
  }

  private async skip(id: string, on: boolean): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    const given = this.sentTo(slot(engine, sessionId));
    await this.keepSent(slot(engine, sessionId), { ...given, skip: [...given.skip.filter((x) => x !== id), ...(on ? [id] : [])] });
    await this.refresh();
  }

  /** This message was about something else: nothing is learned from it here. */
  passOver(messageId: string): void {
    this.read.add(messageId);
  }

  /** A rule found in what the user did, for the open chat. */
  async suggest(o: Pick<LessonOffer, 'text' | 'from' | 'did' | 'never' | 'stop'>): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId || !this.c.enabled()) return;
    await this.refresh();
    if ([...this.c.view().list.map((l) => l.text), ...this.declined()].some((t) => sameMatter(t, o.text))) return;
    // One question at a time: what came first stays, this one waits in the list.
    if (this.c.view().offer) return this.setAside({ engine, sessionId, always: true, ...o });
    await this.offer({ engine, sessionId, always: true, ...o });
  }

  /** A change was taken back, or the like. */
  noteSign(sign: keyof Signs): void {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    const key = slot(engine, sessionId);
    this.signs = { slot: key, signs: { ...(this.signs?.slot === key ? this.signs.signs : {}), [sign]: true } };
  }

  /** Messages of the open chat are gone (summarized, undone): what went with them has to go again. */
  async sentGone(): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId) return;
    const given = this.sentTo(slot(engine, sessionId));
    if (given.ids.length) await this.keepSent(slot(engine, sessionId), { ...given, ids: [], chars: 0 });
  }

  /** A chat went on as a copy: what the user left out stays out. */
  async copied(engine: EngineId, from: string, to: string): Promise<void> {
    const { skip } = this.sentTo(slot(engine, from));
    if (skip.length) await this.keepSent(slot(engine, to), { ...NOTHING, skip });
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

  /** The user sent a message: an offer nobody answered goes to the list of those that wait. */
  sending(): void {
    const { offer, saved, met, restored } = this.c.view();
    if (offer) void this.setAside(offer).catch((err) => this.c.log.warn(`Memory: ${errorMessage(err)}`));
    if (offer || saved || met || restored) this.c.show({ offer: undefined, saved: undefined, met: undefined, restored: undefined });
    this.viaTool = undefined;
    this.run = undefined;
    this.hits = undefined;
  }

  private async setAside(o: LessonOffer): Promise<void> {
    const scope = await this.scope();
    const waiting = this.store.waiting(scope);
    if (waiting.some((l) => lessonKey(l.text) === lessonKey(o.text)) || this.knows(o.text)) return;
    const now = Date.now();
    await this.store.put({ id: newId('les'), text: o.text, scope, from: o.from, at: now, changed: now, wait: true, ...(o.when ? { when: o.when } : {}), ...(o.always !== undefined ? { always: o.always } : {}), ...(o.never ? { run: { never: o.never, ...(o.stop ? { stop: true } : {}) } } : {}) });
    for (const l of waiting.slice(MAX_WAITING - 1)) await this.store.erase(l.id);
    await this.refresh();
  }

  private knows(text: string): boolean {
    const k = lessonKey(text);
    return this.c.view().list.some((l) => lessonKey(l.text) === k);
  }

  /** A reply ended: did it keep to the rules, was the agent corrected, or the same failure fixed the same way again? */
  async turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], start: number, how: { stopped: boolean; changes?: 'files' | 'unknown'; more?: boolean } = { stopped: false }): Promise<void> {
    if (!this.c.enabled() || start < 0) return;
    const key = slot(engine, sessionId);
    const turn = messages.slice(start);
    await this.hold(engine, sessionId, turn);
    if (!how.stopped) await this.holdCode(engine, sessionId, messages[start].id, how).catch((err) => this.c.log.warn(`Rules about code: ${errorMessage(err)}`));
    const signs = this.signs?.slot === key ? this.signs.signs : {};
    this.signs = how.stopped ? { slot: key, signs: { stopped: true } } : undefined;
    // A reply that was stopped is no answer yet: what the user says next is looked at.
    if (how.stopped) return;
    if (this.waiting?.sessionId === sessionId && this.waiting.engine === engine) return this.offer(this.waiting);
    const repeated = await this.repeated(turn, messages[start].id);
    const [now, before] = this.c.changed();
    if (now?.some((f) => before?.includes(f))) signs.again = true;
    // From the turn's end: the last correction is the one that counts.
    for (let i = messages.length - 1; i >= start; i--) {
      const m = messages[i];
      if (m.role !== 'user' || m.id.startsWith('local_') || m.shell || this.read.has(m.id)) continue;
      this.read.add(m.id);
      const text = withoutMixLine(textOf(m));
      const answered = messages.slice(0, i).reverse().find((x) => x.role === 'assistant' && textOf(x).trim());
      const worked = messages.slice(0, i).some((x) => x.role === 'assistant');
      if (readNote(text) || this.viaTool === sessionId) continue;
      if (!maybeLesson(text, worked)) {
        if (!maybeLesson(text, worked, signs) || (this.asked.get(key) ?? 0) >= SIGN_ASKS) continue;
        this.asked.set(key, (this.asked.get(key) ?? 0) + 1);
      }
      const list = this.c.view().list;
      const learned = await this.ask(text, answered ? textOf(answered) : '');
      if (!learned) break;
      let found = learned === 'none' ? undefined : trueToMessage(learned, text);
      // The model hears no rule, and the user states one: they are asked, also after "remember that".
      const stated = found ? undefined : statedRule(text);
      if (stated && ![...list.map((l) => l.text), ...this.declined()].some((t) => sameMatter(t, stated.text))) found = stated;
      if (!found) break;
      const request = messages.slice(0, i).reverse().find((x) => x.role === 'user' && !x.id.startsWith('local_') && !x.shell && !readNote(textOf(x)));
      if ((found.when || stated) && request) found.when = whenWith(found.when ?? '', withoutMixLine(textOf(request)));
      const old = found.replaces === undefined ? undefined : list[found.replaces];
      const o: LessonOffer = { engine, sessionId, text: found.text, from: 'said', ...(found.when ? { when: found.when } : {}), ...(found.always !== undefined ? { always: found.always } : {}), ...(found.never ? { never: found.never } : {}), ...(old ? { replaces: { id: old.id, text: old.text } } : {}) };
      return toldToRemember(text) && !stated ? this.saveAtOnce(o) : this.offer(o);
    }
    if (repeated) return this.offer({ engine, sessionId, ...repeated, from: 'fixed' });
    if (!this.c.open().busy) await this.describe();
  }

  /** The user said "remember that…": kept without another question, with a way back. */
  private async saveAtOnce(o: LessonOffer): Promise<void> {
    if (!lessonKey(o.text) || (await this.c.masked(o.text)) !== o.text) return;
    if (this.knows(o.text)) return;
    const id = await this.keep(o.text, false, o.from, { o });
    const now = this.c.open();
    if (id && now.engine === o.engine && now.sessionId === o.sessionId) this.c.show({ offer: undefined, saved: { engine: o.engine, sessionId: o.sessionId, id, all: false, asked: o.text } });
  }

  private async question<T>(text: string, read: (answer: string) => T | undefined, system = LESSON_SYSTEM): Promise<T | undefined> {
    const signal = this.abort.signal;
    try {
      const m = await this.c.model();
      if (!m?.engine.suggestTitle || signal.aborted) return undefined;
      const answer = await m.engine.suggestTitle(m.sessionId, { model: m.model, text: `${system}\n\n${text}`, system, maxTokens: 1500, apart: true }, signal);
      if (answer?.usage) this.c.recordUsage(m.engine, m.sessionId, answer.model ?? m.model, answer.usage);
      return signal.aborted ? undefined : read(answer?.text ?? '');
    } catch (err) {
      if (!signal.aborted) this.c.log.warn(`Memory: ${withoutStack(errorMessage(err))}`);
      return undefined;
    }
  }

  private ask(message: string, before: string): Promise<FoundLesson | 'none' | undefined> {
    const list = this.c.view().list.map((l) => l.text);
    return this.question(lessonRequest({ message, before, kept: list }), (a) => parseLesson(a, list.length) ?? (foundNone(a) ? 'none' : undefined));
  }

  /** Say when the rules matter that nobody said it for: written by hand, or from before. In one request, after a reply. */
  private async describe(): Promise<void> {
    await this.findChecks().catch((err) => this.c.log.warn(`Rules about code: ${errorMessage(err)}`));
    if (!this.c.open().sessionId) return;
    const scope = await this.scope();
    const all = this.store.list(scope);
    const open = all.filter((l) => l.when === undefined && l.always === undefined && !this.described.has(l.id)).slice(0, DESCRIBE);
    if (!open.length) return;
    // With a few others, to notice two that say the opposite of each other.
    const list = [...open, ...all.filter((l) => !open.includes(l)).slice(0, DESCRIBE)];
    open.forEach((l) => this.described.add(l.id));
    const found = await this.question(describeRequest(list.map((l) => l.text)), (a) => parseDescribed(a, list.map((l) => l.text)));
    if (!found?.length) return;
    for (const [i, l] of open.entries()) {
      const f = found[i];
      const now = this.store.get(l.id);
      if (!f || !now || now.text !== l.text) continue;
      const other = f.replaces === undefined ? undefined : list[f.replaces];
      if (other && other.id !== l.id && this.against.get(other.id) !== l.id) this.against.set(l.id, other.id);
      await this.store.patch(l.id, { ...(f.when ? { when: f.when } : {}), ...(now.always === undefined && f.always !== undefined ? { always: f.always } : {}), ...(!now.run && f.never ? { run: { never: f.never } } : {}) }, now.changed);
    }
    await this.refresh();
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
    if (!k || this.knows(o.text) || this.declined().includes(k) || (await this.c.masked(o.text)) !== o.text) return;
    const now = this.c.open();
    if (now.engine !== o.engine || now.sessionId !== o.sessionId) return this.setAside(o);
    if (now.busy) this.waiting = o;
    else this.c.show({ offer: o, saved: undefined });
  }

  private declined(): string[] {
    const v = this.c.state.get<string[]>(NO_KEY);
    return Array.isArray(v) ? v : [];
  }

  private async decline(text: string): Promise<void> {
    await this.c.state.update(NO_KEY, [...this.declined(), lessonKey(text)].slice(-MAX_NO));
  }

  /* ------------------------------------------------- rules about commands */

  /** Whether some command has to be stopped: then every engine needs its hooks. */
  stops(): boolean {
    return this.c.enabled() && this.rules.some((l) => l.run!.stop);
  }

  /** A command is about to run, in any engine: why it must not. */
  before(call: ToolCall): string | undefined {
    if (!this.c.enabled()) return undefined;
    const command = commandOfCall(call.input);
    if (!command) return undefined;
    for (const l of this.rules) {
      const found = l.run!.stop ? breaks(l.run!, command) : undefined;
      if (!found || this.once.delete(`${l.id}|${found}`)) continue;
      const chat = this.c.open();
      if (chat.busy && chat.sessionId && chat.engine === call.engine) {
        const met = this.c.view().met;
        this.c.show({ met: { engine: chat.engine, sessionId: chat.sessionId, id: l.id, text: l.text, command: found, kind: 'stopped', times: met?.kind === 'stopped' && met.id === l.id ? met.times + 1 : 1 } });
      }
      this.c.log.info(`Memory: stopped "${found.slice(0, 80)}" (${l.text})`);
      void this.store.patch(l.id, { run: { ...l.run!, met: (l.run!.met ?? 0) + 1 } }).then(() => this.refresh()).catch(() => undefined);
      return stoppedText(l.text, found);
    }
    return undefined;
  }

  /** The commands of a reply against the rules: only said, unless the user has them stopped. */
  private async hold(engine: EngineId, sessionId: string, turn: readonly ChatMessage[]): Promise<void> {
    const show = (met: RuleMet) => {
      const now = this.c.open();
      if (now.engine === engine && now.sessionId === sessionId) this.c.show({ met });
    };
    await this.refresh();
    const tools = turn.flatMap((m) => m.parts.filter((p): p is ToolPart => p.type === 'tool' && (p.status === 'completed' || commandFailed(p)) && !(p.error ?? p.output ?? '').includes(STOPPED_RULE)));
    // Copilot and Direct BYOK run commands through an MCP server's tool: what counts is that it takes one.
    const commands = tools.flatMap((p) => (stepKind(p.tool) === 'run' ? stepCommand(p.input) ?? p.title ?? [] : stepKind(p.tool) === 'edit' ? [] : commandOfCall(p.input) ?? []));
    for (const l of this.rules) {
      const found = commands.flatMap((c) => breaks(l.run!, c) ?? []);
      // Stopped, and it ran all the same: the engine has no hooks, or went on without them.
      if (!found.length) continue;
      await this.store.patch(l.id, { run: { ...l.run!, met: (l.run!.met ?? 0) + found.length } });
      if (this.askStop === l.id) this.askStop = undefined;
      return show({ engine, sessionId, id: l.id, text: l.text, command: found[0], kind: 'broke', times: found.length });
    }
    const l = this.askStop ? this.store.get(this.askStop) : undefined;
    this.askStop = undefined;
    if (l?.run && !l.run.stop) show({ engine, sessionId, id: l.id, text: l.text, command: l.run.never, kind: 'ask', times: l.run.right ?? RIGHT_TIMES });
  }

  /** This project's rules that are looked for in new code. */
  private codeRules(): CodeCheck[] {
    return this.c.view().list.flatMap((l) => (l.code?.by === 'code' ? [{ id: l.id, text: l.text, code: l.code }] : []));
  }

  /** The rules the automatic review is told. */
  reviewRules(): string[] {
    return this.c.enabled() ? this.c.view().list.flatMap((l) => (l.code?.by === 'review' ? [l.text] : [])).slice(0, 10) : [];
  }

  /** The new lines of a reply against the rules. OpenHub's own turns after the user's message count with it, so what was set right is no longer reported. */
  private async holdCode(engine: EngineId, sessionId: string, turnId: string, { changes, more }: { changes?: 'files' | 'unknown'; more?: boolean }): Promise<void> {
    const key = slot(engine, sessionId);
    const mine = this.run?.slot === key;
    if (!changes && !mine) return;
    if (!mine) this.run = { slot: key, turnId, through: [], closed: new Set() };
    else if (changes && this.run!.turnId !== turnId && !this.run!.through.includes(turnId)) this.run!.through.push(turnId);
    const rules = this.codeRules();
    const run = this.run!;
    if (!!this.c.view().unchecked !== (changes === 'unknown' && rules.length > 0)) this.c.show({ unchecked: changes === 'unknown' && rules.length > 0 });
    // `more`: OpenHub goes on with the same work at once; what is still wrong after that is said then.
    if (!rules.length || changes === 'unknown' || more) return;
    const patch = await this.c.patch(run.turnId, MAX_DIFF, run.through);
    const now = this.c.open();
    if (this.run !== run || now.engine !== engine || now.sessionId !== sessionId) return;
    const found = patch ? brokenIn(patch.diff, rules) : new Map<string, CodeHit[]>();
    const first = rules.find((r) => found.has(r.id) && !run.closed.has(r.id));
    const { fixing } = run;
    run.fixing = undefined;
    const show = (id: string, kind: 'askFix' | 'fixed', times: number, hit?: CodeHit) => {
      const l = this.store.get(id);
      if (l && (!this.c.view().met || this.c.view().met!.code)) this.c.show({ met: { engine, sessionId, id, text: l.text, command: '', kind, times, ...(hit ? { code: { ...hit, turnId: run.turnId } } : {}) } });
    };
    if (fixing && !found.has(fixing.id)) {
      this.hits = undefined;
      show(fixing.id, 'fixed', 1, fixing.hit);
      if (!first) return;
    }
    const ask = this.askFix ? this.store.get(this.askFix) : undefined;
    if (ask && !found.has(ask.id)) {
      this.askFix = undefined;
      this.hits = undefined;
      if (ask.code && !ask.code.auto && !first) return show(ask.id, 'askFix', ask.code.right ?? RIGHT_TIMES);
    }
    // A rule about commands that was just broken goes first; this one is told with the next reply that breaks it.
    if (!first || (this.c.view().met && !this.c.view().met!.code)) return;
    const list = found.get(first.id)!;
    this.c.log.info(`Memory: ${list.length} new ${list.length === 1 ? 'line' : 'lines'} against "${first.text}", ${list[0].file}:${list[0].line}`);
    // The same lines after "Fix it" are no second time.
    if (this.hits?.id !== first.id) await this.store.patch(first.id, { code: { ...first.code, met: (first.code.met ?? 0) + 1 } });
    this.hits = { id: first.id, text: first.text, list };
    await this.refresh();
    // Once per reply: what is still there after that is for the user.
    if (first.code.auto && !this.fixed.has(run)) {
      this.fixed.add(run);
      run.fixing = { id: first.id, hit: list[0] };
      if (await this.sendFix(first.text, list)) return;
      run.fixing = undefined;
    }
    this.showHit();
  }
  /** The replies something was already set right in without a question. */
  private readonly fixed = new WeakSet<object>();

  /** Ask the agent to set lines right. */
  private sendFix(rule: string, list: readonly CodeHit[]): Promise<boolean> {
    const lines = list.slice(0, 20).map((x) => `- ${x.file}:${x.line}: \`${x.text}\``).join('\n');
    return this.c.followUp(noteText(`Broke your rule: ${rule}`, `These new lines break this rule of mine: ${rule}\n\n${lines}${list.length > 20 ? `\n- and ${list.length - 20} more` : ''}\n\nSet them right the way the rule says, and keep to the rule from here on. Do not hide them from a check, and change nothing else. If one of them has to stay, say why in one line.`));
  }

  private showHit(): void {
    const { engine, sessionId } = this.c.open();
    const h = this.hits;
    if (!h?.list.length || !sessionId || !this.run) return this.c.show({ met: undefined });
    this.c.show({ met: { engine, sessionId, id: h.id, text: h.text, command: '', kind: 'broke', times: h.list.length, code: { ...h.list[0], turnId: this.run.turnId } } });
  }

  /** How the rules can be held against code that nobody said it for: the common ones by their words, the others by a model, in one request. */
  private async findChecks(): Promise<void> {
    const scope = await this.scope();
    const open = this.store.list(scope).filter((l) => !l.code && !l.run && !this.looked.has(l.id)).slice(0, DESCRIBE);
    if (!open.length) return;
    open.forEach((l) => this.looked.add(l.id));
    const rest = [];
    for (const l of open) {
      const code = plainCheck(l.text);
      if (code) await this.setCheck(l, code);
      else rest.push(l);
    }
    if (!rest.length) return;
    // No chat, no model to ask: after the first reply.
    if (!this.c.open().sessionId) return rest.forEach((l) => this.looked.delete(l.id));
    const texts = rest.map((l) => l.text);
    const found = await this.question(checkRequest(texts), (a) => parseChecks(a, texts), CHECK_SYSTEM);
    for (const [i, l] of rest.entries()) if (found?.[i]) await this.setCheck(l, found[i]);
    await this.refresh();
  }

  /** Try a check on the project's last commits, and keep it: one that would warn all the time stays advice, unless the user chose it. */
  private async setCheck(l: Lesson, code: CodeRule): Promise<void> {
    let next = code;
    if (code.by === 'code') {
      const log = await this.commits();
      const tried = log ? tryOn(log, { id: l.id, text: l.text, code }) : undefined;
      if (tried?.of) next = { ...code, tried, ...(tried.hits > TOO_MANY && !code.own ? { by: 'off' as const } : {}) };
    }
    const now = this.store.get(l.id);
    if (now && now.text === l.text && (code.own || !now.code)) await this.store.patch(l.id, { code: next }, now.changed);
  }

  /** What the last commits changed: code the user kept. Without programs a repository's own settings could name. */
  private async commits(): Promise<string> {
    const cwd = this.c.cwd();
    const git = cwd && (await findExecutable('git').catch(() => undefined));
    if (!git) return '';
    const r = await runCapture(git, ['log', `-${TRY_COMMITS}`, '--no-merges', '-p', '--no-color', '--no-ext-diff', '--no-textconv', '--src-prefix=a/', '--dst-prefix=b/', `--format=tformat:${COMMIT_MARK}`, '--', '.', ':(exclude)*.lock', ':(exclude)*package-lock.json'], { cwd, env: this.c.env(), timeoutMs: 15_000 }).catch(() => undefined);
    return r?.code === 0 ? r.stdout.slice(0, MAX_LOG) : '';
  }

  /** The answer to a line of code that broke a rule. */
  private async codeRule(a: 'ruleFix' | 'ruleFine' | 'ruleOnce' | 'ruleClose', met: RuleMet, l: Lesson): Promise<void> {
    // Closed without an answer: it keeps warning, and does not ask again.
    if (met.kind === 'askFix' && l.code) return this.store.patch(l.id, { code: { ...l.code, asked: true } });
    if (met.kind === 'fixed') return;
    const h = this.hits;
    if (a === 'ruleClose' || !h || !l.code) {
      // Closed: not again in this reply, also when OpenHub goes on with it.
      this.run?.closed.add(l.id);
      this.hits = undefined;
      return;
    }
    if (a === 'ruleFine') {
      const id = lineId(h.list[0].text);
      await this.store.patch(l.id, { code: { ...l.code, fine: [...(l.code.fine ?? []), id].slice(-40) } });
      h.list = h.list.filter((x) => lineId(x.text) !== id);
      this.showHit();
    }
    if (a === 'ruleFix') {
      if (!(await this.sendFix(l.text, h.list))) {
        this.c.show({ met });
        return this.c.notify('Not sent: another message or a question goes first. Try again after it.');
      }
      const right = (l.code.right ?? 0) + 1;
      await this.store.patch(l.id, { code: { ...l.code, right } });
      if (right >= RIGHT_TIMES && !l.code.asked && !l.code.auto) this.askFix = l.id;
    }
    await this.refresh();
  }

  /* ------------------------------------------------- Claude Code's notes */

  /** The notes on this project that are not in the memory, and whether each says the opposite of a rule. */
  private async notes(): Promise<{ list: NoteView[] }> {
    const cwd = this.c.cwd();
    const all = cwd ? await claudeNotes(cwd, this.c.env()) : [];
    const list = this.c.view().list;
    const out = [];
    for (const n of all) {
      if (this.knows(n.text) || (await this.c.masked(n.text)) !== n.text) continue;
      out.push(noteView(n, list));
    }
    return { list: out };
  }

  private hiddenNotes(): string[] {
    const v = this.c.state.get<string[]>(NOTES_KEY);
    return Array.isArray(v) ? v : [];
  }

  /** How many there are, for the line in the list. */
  private async countNotes(): Promise<void> {
    const { list } = await this.notes();
    const hidden = this.hiddenNotes();
    const count = list.filter((n) => !hidden.includes(n.id)).length;
    const was = this.c.view().notes;
    // An open list, and what was just added, stay as they are.
    if (!was?.list && !was?.added && (was?.count ?? 0) !== count) this.c.show({ notes: count ? { count } : undefined });
  }

  /** The rules that Claude Code has in a note of its own: it is not told them twice. */
  private async claudeKnows(list: readonly Lesson[]): Promise<Set<string>> {
    const from = list.filter((l) => l.note);
    const cwd = this.c.cwd();
    if (!from.length || !cwd || !(await claudeReadsNotes(this.c.env()))) return new Set();
    const there = new Map((await claudeNotes(cwd, this.c.env())).map((n) => [n.id, lessonKey(n.text)]));
    return new Set(from.filter((l) => there.get(l.note!) === lessonKey(l.text)).map((l) => l.text));
  }

  private async noteAction(a: Extract<LessonsAction, { kind: 'notesLook' | 'notesAdd' | 'notesClose' | 'notesHide' | 'notesUndo' }>): Promise<void> {
    const v = this.c.view().notes;
    if (a.kind === 'notesLook') {
      const { list } = await this.notes();
      return this.c.show({ notes: list.length ? { count: list.length, list } : undefined });
    }
    if (a.kind === 'notesHide') {
      const { list } = await this.notes();
      await this.c.state.update(NOTES_KEY, [...new Set([...this.hiddenNotes(), ...list.map((n) => n.id)])].slice(-MAX_NOTES));
      return this.c.show({ notes: undefined });
    }
    if (a.kind === 'notesAdd') {
      // Read again: only what is in the files now, never a text the chat view sends.
      const wanted = Array.isArray(a.ids) ? a.ids : [];
      const { list } = await this.notes();
      const added: string[] = [];
      for (const n of list.filter((x) => wanted.includes(x.id))) {
        const id = await this.keep(n.text, false, 'claude', { note: n.id });
        if (id) added.push(id);
      }
      if (!added.length) return;
      this.c.show({ notes: { count: 0, added } });
      if (!this.c.open().busy) void this.describe().catch(() => undefined);
      return;
    }
    if (a.kind === 'notesUndo') for (const id of v?.added ?? []) await this.store.erase(id);
    this.c.show({ notes: undefined });
    await this.refresh();
    await this.countNotes();
  }

  private async rule(a: Extract<LessonsAction, { kind: 'ruleFix' | 'ruleFine' | 'ruleOnce' | 'ruleClose' }>['kind']): Promise<void> {
    const met = this.c.view().met;
    const l = met && this.store.get(met.id);
    this.c.show({ met: undefined });
    if (met?.code || met?.kind === 'askFix') return l && this.codeRule(a, met, l);
    if (!met || !l?.run || a === 'ruleClose') {
      // Asked, and closed without an answer: it keeps warning, and does not ask again.
      if (met?.kind === 'ask' && l?.run) await this.store.patch(l.id, { run: { ...l.run, asked: true } });
      return;
    }
    if (a === 'ruleFine') await this.store.patch(l.id, { run: { ...l.run, fine: [...(l.run.fine ?? []), fineFor(l.run, met.command)] } });
    if (a === 'ruleFix') {
      if (!(await this.c.followUp(noteText(`Broke your rule: ${l.text}`, `\`${met.command.slice(0, 200)}\` broke this rule of mine: ${l.text}\n\nSet right what it did, the way the rule says, and keep to the rule from here on. If it changed nothing that matters, say so in one line.`)))) {
        this.c.show({ met });
        return this.c.notify('Not sent: another message or a question goes first. Try again after it.');
      }
      const right = (l.run.right ?? 0) + 1;
      await this.store.patch(l.id, { run: { ...l.run, right } });
      if (right >= RIGHT_TIMES && !l.run.asked) this.askStop = l.id;
    }
    if (a === 'ruleOnce') {
      const key = `${l.id}|${met.command}`;
      this.once.add(key);
      const text = noteText(`Allowed once: ${met.command.slice(0, 60)}`, `You may run \`${met.command.slice(0, 200)}\` this one time, although my rule says: ${l.text}. Run it now if you still need it.`);
      if (!(await this.c.tell(text)) && !(await this.c.followUp(text))) {
        this.once.delete(key);
        this.c.show({ met });
        return this.c.notify('Not sent: another message or a question goes first. Try again after it.');
      }
    }
    await this.refresh();
  }

  /* ----------------------------------------------- what an agent asks for */

  /** Memories an agent's words mean: the same text, or the ones that fit best. */
  find(words: string): LessonView[] {
    const list = this.c.view().list;
    const k = lessonKey(words);
    if (!k) return list;
    const exact = list.filter((l) => lessonKey(l.text) === k || l.id === words.trim());
    if (exact.length) return exact;
    const inside = list.filter((l) => lessonKey(l.text).includes(k));
    if (inside.length) return inside;
    const said = subject(words);
    return list
      .map((l) => ({ l, n: fit(l, said, new Map(), list.length) }))
      .filter((x) => x.n > 0.5)
      .sort((a, b) => b.n - a.n)
      .map((x) => x.l);
  }

  /**
   * The agent wants something remembered. When the user's own message told it to, and says what it
   * is, it is kept with a way back; otherwise it is only offered. What an agent read somewhere never
   * gets in without the user.
   */
  async remember(text: string, all: boolean): Promise<'saved' | 'offered' | 'known' | 'secret' | 'none'> {
    const clean = cleanLesson(text);
    const { engine, sessionId, messages } = this.c.open();
    if (!clean || !sessionId) return 'none';
    await this.refresh();
    if (this.knows(clean)) return 'known';
    if ((await this.c.masked(clean)) !== clean) return 'secret';
    this.viaTool = sessionId;
    const last = messages.filter((m) => m.role === 'user' && !readNote(textOf(m))).pop();
    const said = last ? textOf(last) : '';
    const never = commandOfRule(clean);
    const o: LessonOffer = { engine, sessionId, text: clean, from: 'said', ...(never ? { never } : {}) };
    const words = subject(clean);
    const user = subject(said);
    const shared = [...words].filter((w) => user.has(w)).length;
    if (toldToRemember(said) && words.size && shared / words.size >= 0.6) {
      const id = await this.keep(clean, all && /\b(?:all|every|any) (?:my )?projects?\b|\beverywhere\b/i.test(said), 'said', { o });
      if (id) this.c.show({ offer: undefined, saved: { engine, sessionId, id, all: false, asked: clean } });
      return id ? 'saved' : 'none';
    }
    // Shown once the reply has ended.
    this.waiting = o;
    return 'offered';
  }

  async forget(ids: readonly string[]): Promise<void> {
    for (const id of ids) await this.store.remove(id);
    this.c.show({ saved: undefined });
    await this.refresh();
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
        const id = await this.keep(a.text, a.all, from, { o: v.offer });
        if (id) this.c.show({ offer: undefined, saved: { engine, sessionId, id, all: a.all === true } });
        return;
      }
      case 'lessonNo':
        if (v.offer) await this.decline(v.offer.text);
        return this.c.show({ offer: undefined });
      case 'lessonUndo':
        // Just made, and never wanted: nothing to keep in "Removed".
        if (v.saved) await this.store.erase(v.saved.id);
        this.c.show({ saved: undefined });
        return this.refresh();
      case 'lessonAdd': {
        const id = await this.keep(a.text, a.all, 'own');
        if (id && !this.c.open().busy) void this.describe().catch(() => undefined);
        return;
      }
      case 'lessonEdit': {
        const was = this.store.get(a.id);
        if (!was) return;
        const id = await this.keep(a.text, a.all, was.from, { was, ...(typeof a.always === 'boolean' ? { always: a.always } : {}) });
        const now = id && a.check ? this.store.get(id) : undefined;
        if (now) await this.chooseCheck(now, a.check!);
        else if (id && !this.c.open().busy) void this.findChecks().then(() => this.refresh()).catch(() => undefined);
        return;
      }
      case 'lessonKeep': {
        const was = this.store.get(a.id);
        const other = this.against.get(a.id);
        if (other) await this.store.remove(other);
        this.against.delete(a.id);
        if (was) await this.keep(was.text, was.scope === 'all', was.from, { was });
        return;
      }
      case 'lessonRemove': {
        const was = this.store.get(String(a.id));
        // Turned down in the list is turned down: it is not offered again.
        if (was?.wait) await this.decline(was.text);
        await (was?.wait ? this.store.erase(was.id) : this.store.remove(String(a.id)));
        return this.refresh();
      }
      case 'lessonRestore':
        await this.store.restore(String(a.id));
        return this.refresh();
      case 'lessonErase': {
        const was = this.store.get(String(a.id));
        if (!was || !(await this.c.confirm(`Erase "${was.text}" for good? Its text goes from every copy, the daily ones too. This cannot be undone.`, 'Erase'))) return;
        await this.store.erase(was.id);
        return this.refresh();
      }
      case 'lessonSkip':
        return this.skip(String(a.id), a.on === true);
      case 'lessonStop': {
        const was = this.store.get(String(a.id));
        if (v.met?.id === a.id) this.c.show({ met: undefined });
        if (was?.run) await this.store.patch(was.id, { run: { ...was.run, stop: a.on === true ? true : undefined, asked: true } });
        return this.refresh();
      }
      case 'lessonAuto': {
        const was = this.store.get(String(a.id));
        if (v.met?.id === a.id) this.c.show({ met: undefined });
        if (was?.code) await this.store.patch(was.id, { code: { ...was.code, auto: a.on === true ? true : undefined, asked: true } });
        return this.refresh();
      }
      case 'ruleFix':
      case 'ruleFine':
      case 'ruleOnce':
      case 'ruleClose':
        return this.rule(a.kind);
      case 'notesLook':
      case 'notesAdd':
      case 'notesClose':
      case 'notesHide':
      case 'notesUndo':
        return this.noteAction(a);
      case 'lessonsLooked':
        await this.c.state.update(LOOKED_KEY, Date.now());
        return this.c.show({ nudge: false });
      case 'lessonsExport':
        return this.c.saveText('openhub-memory.json', this.store.export());
      case 'lessonsImport': {
        const text = String(a.content ?? '');
        if ((await this.c.masked(text)) !== text) return this.c.show({ error: 'That file looks like it holds a secret. Nothing was added.' });
        const n = await this.store.import(text);
        await this.refresh();
        return this.c.notify(n ? `Memory: ${n} added or updated from the file.` : 'Memory: everything in that file is here already.');
      }
      case 'lessonsClear': {
        const n = v.list.length + v.waiting.length + v.removed.length + v.others;
        if (!n || !(await this.c.confirm(`Erase ${n === 1 ? 'the memory' : `all ${n} memories`}, of every project${v.sync ? ' and on your other computers' : ''}? Their text goes from every copy. This cannot be undone.`, 'Erase'))) return;
        await this.store.clear();
        this.c.show({ saved: undefined, share: undefined, met: undefined });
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

  private async keep(raw: string, all: boolean, from: Lesson['from'], how: { was?: Lesson; o?: LessonOffer; always?: boolean; note?: string } = {}): Promise<string | undefined> {
    const text = cleanLesson(String(raw ?? ''));
    if (!text) return undefined;
    if ((await this.c.masked(text)) !== text) {
      this.c.show({ error: SECRET });
      return undefined;
    }
    const { was, o } = how;
    const scope = all === true ? 'all' : await this.scope();
    const same = this.store.list(scope).find((l) => l.id !== was?.id && l.scope === scope && lessonKey(l.text) === lessonKey(text));
    const now = Date.now();
    if (same && was) await this.store.remove(was.id);
    const id = same?.id ?? was?.id ?? newId('les');
    // What was said about the old text does not hold for another one.
    const kept = was && lessonKey(was.text) === lessonKey(text) ? was : undefined;
    const said = o && lessonKey(o.text) === lessonKey(text) ? o : undefined;
    const never = said?.never ?? commandOfRule(text);
    const run = kept?.run ?? (never ? (was?.run?.never === never ? was.run : { never, ...(said?.stop ? { stop: true } : {}) }) : undefined);
    const when = kept?.when ?? said?.when;
    const always = how.always ?? kept?.always ?? said?.always;
    // Another text is looked at anew. The common ones are known at once.
    const code = kept?.code ?? (run ? undefined : plainCheck(text));
    const note = how.note ?? kept?.note;
    if (!kept) {
      this.described.delete(id);
      this.looked.delete(id);
    }
    await this.store.put({ id, text, scope, from, at: same?.at ?? was?.at ?? now, changed: now, ...(when ? { when } : {}), ...(always !== undefined ? { always } : {}), ...(run ? { run } : {}), ...(kept?.code ? { code: kept.code } : {}), ...(note ? { note } : {}) });
    if (code && !kept?.code) await this.setCheck(this.store.get(id)!, code);
    if (o?.replaces && o.replaces.id !== id) await this.store.remove(o.replaces.id);
    await this.refresh();
    return id;
  }

  /** What the user chose in the list for how a rule is checked. */
  private async chooseCheck(l: Lesson, c: { by: CodeRule['by']; words: string; files: string }): Promise<void> {
    const words = splitWords(String(c.words ?? ''));
    const files = cleanFiles(String(c.files ?? '').split(/,(?![^{]*\})/));
    const by = c.by === 'code' || c.by === 'review' ? c.by : 'off';
    if (by === 'code' && !words.length) return this.c.show({ error: 'Say which words a new line must not have, such as "console.log(".' });
    const was = l.code;
    if (was && was.by === by && was.words.join() === words.join() && was.files.join() === files.join()) return;
    const { tried: _, ...rest } = was ?? { fine: [] };
    await this.setCheck(l, { ...rest, by, words, files, own: true });
    await this.refresh();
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
