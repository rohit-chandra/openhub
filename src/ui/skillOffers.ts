import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import type { SkillVersions } from '../core/skillVersions';
import { isBuiltin } from '../core/slashCommands';
import type { KeyValueStore } from '../core/usageLedger';
import { readNote } from '../shared/agentNote';
import { LOOKING, commandFailed, sameCommand } from '../shared/circles';
import { withoutMixLine } from '../shared/effortMix';
import { maybeLesson } from '../shared/lessons';
import { REPEAT_TIMES, readAsked, repeatedTasks, sameTask, taskWords, timesOf, withAsked } from '../shared/repeats';
import type { Asked } from '../shared/repeats';
import { FITS_SYSTEM, fitsRequest, jobOf, parseFits } from '../shared/skillJobs';
import type { SkillJob } from '../shared/skillJobs';
import { DRAFT_SYSTEM, NAME_CHARS, OWN_PREFIX, STEPS_CHARS, WHEN_CHARS, draftRequest, isOwnSkill, offerLabel, parseDraft, skillForAgent, skillSlug, usesSkill } from '../shared/skillOffers';
import type { SkillDraft, SkillOffer, SkillsAction, SkillsState } from '../shared/skillOffers';
import { stepCommand, stepKind } from '../shared/steps';
import { cleanMessageText } from '../shared/sessionTitle';
import type { Attachment, ChatMessage, EngineId, ModelRef, PromptInput, SlashCommand, TokenUsage, ToolPart } from '../shared/types';
import { withRequires } from '../shared/agentSetup';
import type { AgentSetup } from './agentSetup';
import { dayOf, mayOffer, offerKey } from '../shared/noticeRules';
import type { NoticeMemory } from './noticeMemory';

/** This project's: requests of the last 30 days, tasks turned down, jobs asked for while no model could be asked. */
const ASKED_KEY = 'skills.asked';
const QUIET_KEY = 'skills.quiet';
const JOBS_KEY = 'skills.jobs';
/** Every project's: catalog skills never to suggest again, and how often own skills were asked for. */
const NEVER_KEY = 'skills.never';
const USED_KEY = 'skills.used';
const MD_CHARS = 60_000;

interface Quiet {
  words: string[];
  /** Closed with ×: how often, and the day. `never`: turned down. */
  n: number;
  day: string;
  never?: boolean;
}

export interface SkillOffersHost {
  log: Logger;
  state: KeyValueStore;
  shared: KeyValueStore;
  memory: NoticeMemory;
  setup: Pick<AgentSetup, 'entryOf' | 'present' | 'has' | 'installOne' | 'own' | 'textOf' | 'saveOwn' | 'removeSkill' | 'engines' | 'handle'> & { entries(): ReturnType<AgentSetup['entryOf']>[] };
  versions: SkillVersions;
  enabled(): boolean;
  view(): SkillsState;
  show(patch: Partial<SkillsState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean };
  engine(id: EngineId): Engine | undefined;
  /** The low-cost model for a small question; undefined when none can be asked, or the budget is used up. */
  model(): Promise<{ engine: Engine; sessionId: string; model: ModelRef; done?(): Promise<void> } | undefined>;
  recordUsage(engine: Engine, sessionId: string, model: ModelRef, usage: TokenUsage): void;
  masked(text: string): Promise<string>;
  confirm(message: string, action: string): Promise<boolean>;
  send(text: string): Promise<void>;
  openPanel(name: 'skillDraft' | 'helpers' | 'none'): void;
  /** The own skills changed: the "/" list too. */
  commandsChanged(): void;
}

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
const oneLine = (t: string, n: number): string => {
  const s = cleanMessageText(t).replace(/\s+/g, ' ').trim();
  return s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s;
};
const NEEDS_PROGRAM = /^(gh|python|node)\b/i;

/** Skill suggestions (see `src/shared/skillOffers.ts`): noticed after a reply, offered in one line, installed or written on a click. */
export class SkillOffers {
  private readonly read = new Set<string>();
  private abort = new AbortController();
  private drafting: AbortController | undefined;
  private waiting: SkillOffer | undefined;
  /** The message the open offer is about, for "Use it now". */
  private about = '';
  /** The next message takes this skill along. */
  private next: { name: string; id: string } | undefined;
  private names: SlashCommand[] = [];

  constructor(private readonly c: SkillOffersHost) {}

  dispose(): void {
    this.abort.abort();
    this.drafting?.abort();
  }

  /* ------------------------------------------------------------- storage */

  private asked(): Asked[] {
    return readAsked(this.c.state.get(ASKED_KEY), Date.now());
  }
  private quiet(): Quiet[] {
    const v = this.c.state.get<Quiet[]>(QUIET_KEY);
    return Array.isArray(v) ? v.filter((q) => q && Array.isArray(q.words)) : [];
  }
  private hushed(words: readonly string[]): boolean {
    const q = this.quiet().find((x) => sameTask(x.words, words));
    return !!q && (q.never === true || q.n >= 2 || q.day === dayOf());
  }
  private strings(store: KeyValueStore, key: string): string[] {
    const v = store.get<string[]>(key);
    return Array.isArray(v) ? v.filter((x) => typeof x === 'string') : [];
  }
  private used(): Record<string, number> {
    const v = this.c.shared.get<Record<string, number>>(USED_KEY);
    return v && typeof v === 'object' ? v : {};
  }

  /* ---------------------------------------------------------------- list */

  async start(): Promise<void> {
    await this.readOwn();
  }

  /** The own skills as they are on disk, for the list and for "/". */
  async readOwn(): Promise<void> {
    const used = this.used();
    const own = await this.c.setup.own();
    const texts = await Promise.all(own.map((i) => this.c.setup.textOf(i.id)));
    this.names = own.map((i, n) => ({ name: i.name, description: texts[n]?.text.when || 'Your own skill', source: 'skill' as const }));
    const versions = await Promise.all(own.map((i) => this.c.versions.list(i.id)));
    this.c.show({ own: own.map((i, n) => ({ id: i.id, name: i.name, all: i.scope === 'user', used: used[i.name] ?? 0, ...(versions[n].length > 1 ? { versions: versions[n].map((v) => ({ at: v.at, what: v.what })).reverse() } : {}) })) });
    this.c.commandsChanged();
  }

  /** The user's own skills as commands; they come before an engine's of the same name. */
  commands(): SlashCommand[] {
    return this.names;
  }

  /** The sheet opened: what repeats, in the user's words where the chat can be read, and the own skills. */
  async refresh(): Promise<void> {
    await this.readOwn();
    const groups = repeatedTasks(this.asked()).slice(0, 12);
    const have = groups.length ? await this.c.setup.present() : undefined;
    const tasks = await Promise.all(
      groups.map(async (g) => {
        const last = g[g.length - 1];
        const text = await this.messageOf(last);
        const job = jobOf(text ?? last.words.join(' '));
        const e = job && have ? await this.candidate(job, have, false) : undefined;
        return { key: last.message, title: text ? oneLine(text, 90) : last.words.join(' '), times: g.length, last: last.at, ...(e ? { skill: { id: e.id, name: e.name } } : {}) };
      }),
    );
    this.c.show({ tasks });
  }

  /** A request in the user's own words, read from its chat; nothing when that is gone or its engine is not running. */
  private async messageOf(a: Asked): Promise<string | undefined> {
    const m = (await this.chatOf(a)).find((x) => x.id === a.message);
    return m ? withoutMixLine(textOf(m)) : undefined;
  }
  private async chatOf(a: Asked): Promise<ChatMessage[]> {
    const engine = this.c.engine(a.engine);
    if (engine?.status().state !== 'ready') return [];
    return engine.getMessages(a.session).catch(() => []);
  }

  /** A chat was deleted: what was noticed in it goes too. */
  async forgetSession(engine: EngineId, session: string): Promise<void> {
    const list = this.asked();
    const left = list.filter((a) => a.engine !== engine || a.session !== session);
    if (left.length !== list.length) await this.c.state.update(ASKED_KEY, left);
  }

  /* ----------------------------------------------------------- noticing */

  /** The user sent a message: what was offered before it is over. */
  sending(): void {
    const v = this.c.view();
    if (v.offer || v.done || v.error) this.c.show({ offer: undefined, done: undefined, error: undefined });
  }

  /** A reply ended: is there a checked skill for what was asked, or was it asked for before? */
  async turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], start: number): Promise<void> {
    if (!this.c.enabled() || start < 0) return;
    if (this.waiting?.sessionId === sessionId && this.waiting.engine === engine) return this.offer(this.waiting);
    const m = messages[start];
    if (!m || m.role !== 'user' || m.shell || this.read.has(m.id)) return;
    this.read.add(m.id);
    const text = withoutMixLine(textOf(m));
    if (!text.trim() || readNote(text) || /^\s*\//.test(text) || /^Use the [\w-]+ skill\b/.test(text)) return;

    const words = taskWords(text);
    let times: Asked[] = [];
    // Nothing is kept of a request with a secret in it: its parts could be among the words.
    if (words.length && (await this.c.masked(text)) === text) {
      const list = withAsked(this.asked(), { words, at: Date.now(), engine, session: sessionId, message: m.id });
      await this.c.state.update(ASKED_KEY, list);
      times = timesOf(list, words);
    }
    const job = jobOf(text);
    if (job) return this.fits(job, text, { engine, sessionId });
    if (times.length < REPEAT_TIMES || this.hushed(words)) return;
    const asks = (await Promise.all(times.slice(-REPEAT_TIMES).map(async (a) => ({ at: a.at, text: a.message === m.id ? text : ((await this.messageOf(a)) ?? a.words.join(' ')) })))).map((a) => ({ at: a.at, text: oneLine(a.text, 160) }));
    this.about = text;
    await this.offer({ kind: 'repeat', engine, sessionId, key: m.id, asks });
  }

  /** The first skill for a job that is not there, was not turned down, and whose programs are on this computer. */
  private async candidate(job: SkillJob, have: Awaited<ReturnType<AgentSetup['present']>>, quiet = true): Promise<ReturnType<AgentSetup['entryOf']>> {
    const never = this.strings(this.c.shared, NEVER_KEY);
    const all = job.skills.map((id) => this.c.setup.entryOf(id)).flatMap((e) => (e?.kind === 'skill' ? [e] : []));
    if (all.some((e) => have.ids.has(e.id) || have.names.has(e.name) || (e.similar && have.jobs.has(e.similar)))) return undefined;
    // Turned down once is turned down for the job, not a reason to try the next one.
    if (all.some((e) => never.includes(e.id) || (quiet && this.c.memory.closed(`skill:${e.id}`)))) return undefined;
    for (const e of all) {
      const programs = (e.needs ?? []).flatMap((n) => NEEDS_PROGRAM.exec(n)?.[1].toLowerCase() ?? []);
      const there = await Promise.all(programs.map(async (p) => (p === 'python' ? (await this.c.setup.has('python3')) || this.c.setup.has('python') : this.c.setup.has(p))));
      if (there.every(Boolean)) return e;
    }
    return undefined;
  }

  private async fits(job: SkillJob, text: string, at: { engine: EngineId; sessionId: string }): Promise<void> {
    const e = await this.candidate(job, await this.c.setup.present());
    if (!e) return;
    const also = withRequires([e.id], this.c.setup.entries().flatMap((x) => x ?? [])).filter((id) => id !== e.id);
    const o: SkillOffer = { kind: 'fits', ...at, id: e.id, name: e.name, publisher: e.publisher, description: e.description, needs: e.needs ?? [], also: also.map((id) => this.c.setup.entryOf(id)?.name ?? id) };
    // One offer a day: with today's gone to another one, a model is not even asked.
    if (!mayOffer(this.c.memory.view(), offerKey(offerLabel(o)))) return;
    const said = await this.ask(fitsRequest(text, e), FITS_SYSTEM, 1500);
    if (said === undefined) {
      // Nobody to ask: the second chat that wants the same job is the sign.
      const jobs = this.strings(this.c.state, JOBS_KEY);
      const before = jobs.some((j) => j.startsWith(`${job.id}|`) && j !== `${job.id}|${at.sessionId}`);
      await this.c.state.update(JOBS_KEY, [...jobs.filter((j) => j !== `${job.id}|${at.sessionId}`), `${job.id}|${at.sessionId}`].slice(-60));
      if (!before) return;
    } else if (!parseFits(said.text)) return;
    this.about = text;
    await this.offer(o);
  }

  private async ask(text: string, system: string, maxTokens: number, signal = this.abort.signal): Promise<{ text: string; model: ModelRef; usage?: TokenUsage } | undefined> {
    let m: Awaited<ReturnType<SkillOffersHost['model']>>;
    try {
      m = await this.c.model();
      if (!m?.engine.suggestTitle || signal.aborted) return undefined;
      const answer = await m.engine.suggestTitle(m.sessionId, { model: m.model, text: `${system}\n\n${await this.c.masked(text)}`, system, maxTokens, apart: true }, signal);
      const model = answer?.model ?? m.model;
      if (answer?.usage) this.c.recordUsage(m.engine, m.sessionId, model, answer.usage);
      return signal.aborted || !answer?.text ? undefined : { text: answer.text, model, usage: answer.usage };
    } catch (err) {
      if (!signal.aborted) this.c.log.warn(`Skill suggestions: ${withoutStack(errorMessage(err))}`);
      return undefined;
    } finally {
      await m?.done?.().catch(() => undefined);
    }
  }

  private async offer(o: SkillOffer): Promise<void> {
    this.waiting = undefined;
    const now = this.c.open();
    if (now.engine !== o.engine || now.sessionId !== o.sessionId) return;
    // The user writes on meanwhile: it waits for the next pause.
    if (now.busy) this.waiting = o;
    else this.c.show({ offer: o, done: undefined, error: undefined });
  }

  /* ------------------------------------------------------- sending along */

  /** `/release-version 1.8` as a message every engine understands; undefined when it is no own skill. */
  called(name: string, args: string): string | undefined {
    const own = this.c.view().own.find((s) => s.name === name);
    if (!own) return undefined;
    const text = `${usesSkill(name)}${args.trim() ? `: ${args.trim()}` : '.'}`;
    this.next = { name, id: own.id };
    return text;
  }

  /** The skill the message asks for, in full: a chat that began before the skill was there does not know it. */
  async attachment(input: PromptInput): Promise<Attachment | undefined> {
    const next = this.next;
    this.next = undefined;
    if (!next || !input.text.startsWith(usesSkill(next.name))) return undefined;
    const s = await this.c.setup.textOf(next.id);
    if (!s) return undefined;
    if (isOwnSkill(next.id)) {
      const used = this.used();
      await this.c.shared.update(USED_KEY, { ...used, [s.item.name]: (used[s.item.name] ?? 0) + 1 });
    }
    const text = skillForAgent(s.item.name, s.item.folder, s.md.slice(0, MD_CHARS));
    return { id: newId('att'), kind: 'selection', name: `${s.item.name} skill`, mime: 'text/plain', text, size: text.length };
  }

  /* ----------------------------------------------------------- the user */

  async handle(a: SkillsAction): Promise<void> {
    this.c.show({ error: undefined });
    try {
      await this.act(a);
    } catch (err) {
      const why = withoutStack(errorMessage(err));
      const draft = this.c.view().draft;
      if (a.kind === 'skillSave' && draft) this.c.show({ draft: { ...draft, busy: false, error: why } });
      else this.c.show({ error: why, installing: false });
    }
  }

  private async act(a: SkillsAction): Promise<void> {
    const v = this.c.view();
    switch (a.kind) {
      case 'skillInstall': {
        if (v.installing) return;
        const at = v.offer?.kind === 'fits' && v.offer.id === a.id ? v.offer : undefined;
        // Only what a job points at, from the list or the offer.
        if (!at && !v.tasks.some((t) => t.skill?.id === a.id)) return;
        this.c.show({ installing: true });
        const made = await this.c.setup.installOne(a.id, a.all === true).finally(() => this.c.show({ installing: false }));
        if (!made) return;
        const now = this.c.open();
        if (at) this.c.show({ offer: undefined, done: now.sessionId === at.sessionId ? { engine: at.engine, sessionId: at.sessionId, id: a.id, name: made.item.name, all: a.all === true, own: false, also: made.also } : undefined });
        else await this.refresh();
        return;
      }
      case 'skillUse': {
        if (!v.done || !this.about) return;
        const text = `${usesSkill(v.done.name)} for this: ${this.about.trim()}`;
        this.next = { name: v.done.name, id: v.done.id };
        this.c.show({ done: undefined });
        return this.c.send(text);
      }
      case 'skillUndo':
        for (const id of v.done ? [v.done.id, ...(v.done.also ?? [])] : []) await this.c.setup.removeSkill(id);
        this.c.show({ done: undefined });
        return this.readOwn();
      case 'skillDone':
        return this.c.show({ done: undefined });
      case 'skillLater':
      case 'skillNever': {
        const never = a.kind === 'skillNever';
        if (v.offer?.kind === 'fits') {
          if (never) await this.c.shared.update(NEVER_KEY, [...new Set([...this.strings(this.c.shared, NEVER_KEY), v.offer.id])]);
          else this.c.memory.close(`skill:${v.offer.id}`);
        } else if (v.offer) await this.hush(v.offer.key, never);
        return this.c.show({ offer: undefined });
      }
      case 'skillRead':
        return this.c.setup.handle({ kind: 'readSkill', id: String(a.id) });
      case 'skillDraft':
        return this.draft(typeof a.key === 'string' ? a.key : undefined);
      case 'skillEdit':
        return this.edit(String(a.id));
      case 'skillSave':
        return this.save(a);
      case 'skillCancel':
        this.drafting?.abort();
        this.c.show({ draft: undefined });
        return this.c.openPanel('none');
      case 'skillRemove': {
        const s = v.own.find((x) => x.id === a.id);
        if (!s || !(await this.c.confirm(`Remove your skill ${s.name}? Its folder is deleted. This cannot be undone.`, 'Remove'))) return;
        await this.c.setup.removeSkill(s.id);
        await this.c.versions.remove(s.id);
        return this.refresh();
      }
      case 'taskForget': {
        const list = this.asked();
        const it = list.find((x) => x.message === a.key);
        if (it) await this.c.state.update(ASKED_KEY, list.filter((x) => !sameTask(x.words, it.words)));
        return this.refresh();
      }
      case 'tasksForget':
        for (const k of [ASKED_KEY, QUIET_KEY, JOBS_KEY]) await this.c.state.update(k, undefined);
        return this.refresh();
    }
  }

  /** The editor for an own skill; `steps`: with a change that is not saved yet. */
  async edit(id: string, steps?: string): Promise<void> {
    const s = await this.c.setup.textOf(id);
    if (!s) throw new Error('This skill is gone from its folder.');
    this.c.show({ draft: { nonce: Date.now(), ...s.text, ...(steps === undefined ? {} : { steps }), all: s.item.scope === 'user', from: 0, was: s.item.id, listed: await this.listed() } });
    this.c.openPanel('skillDraft');
  }

  private async hush(key: string, never: boolean): Promise<void> {
    const words = this.asked().find((x) => x.message === key)?.words;
    if (!words) return;
    const list = this.quiet();
    const was = list.find((q) => sameTask(q.words, words));
    await this.c.state.update(QUIET_KEY, [...list.filter((q) => q !== was), { words, n: (was?.n ?? 0) + 1, day: dayOf(), ...(never || was?.never ? { never: true } : {}) }].slice(-60));
  }

  /** OpenCode 1 shows its agent every skill, whatever the skill says. */
  private async listed(): Promise<boolean> {
    return (await this.c.setup.engines()).some((e) => e.engine === 'opencode' && e.found && e.version === '1');
  }

  /* ----------------------------------------------------------- the draft */

  private async draft(key: string | undefined): Promise<void> {
    this.drafting?.abort();
    const mine = (this.drafting = new AbortController());
    const list = this.asked();
    const last = key ? list.find((x) => x.message === key) : undefined;
    const times = last ? timesOf(list, last.words) : [];
    const blank: SkillDraft = { nonce: Date.now(), name: '', when: '', steps: '', auto: false, all: false, from: times.length };
    this.c.show({ draft: { ...blank, busy: times.length > 0 }, offer: undefined });
    this.source = last;
    this.c.openPanel('skillDraft');
    const show = (patch: Partial<SkillDraft>) => !mine.signal.aborted && this.c.show({ draft: { ...blank, nonce: Date.now(), ...patch } });
    const listed = await this.listed();
    if (!times.length) return void show({ listed });
    const found = await this.material(times.slice(-5));
    const answer = await this.ask(draftRequest(found), DRAFT_SYSTEM, 4000, mine.signal);
    const d = answer && parseDraft(answer.text);
    const own = { listed, when: '', steps: found.asks.map((t, i) => `${i + 1}. ${t}`).join('\n').slice(0, STEPS_CHARS) };
    if (!d) return void show({ ...own, error: 'No low-cost model wrote a draft. Your requests are below; write the steps yourself.' });
    show({ ...d, listed, model: answer.model.modelId, ...(answer.usage ? { tokens: answer.usage.input + answer.usage.output } : {}) });
  }
  /** The request the open draft came from: once saved, its task is not offered again. */
  private source: Asked | undefined;

  /** What the draft is written from: the requests, commands that worked in their replies, and what the user corrected after. */
  private async material(times: readonly Asked[]): Promise<{ asks: string[]; commands: string[]; corrections: string[] }> {
    const asks: string[] = [];
    const commands = new Set<string>();
    const corrections: string[] = [];
    for (const a of times) {
      const chat = await this.chatOf(a);
      const at = chat.findIndex((m) => m.id === a.message);
      asks.push(at < 0 ? a.words.join(' ') : oneLine(withoutMixLine(textOf(chat[at])), 600));
      if (at < 0) continue;
      const after = chat.slice(at + 1);
      const end = after.findIndex((m) => m.role === 'user');
      for (const p of (end < 0 ? after : after.slice(0, end)).flatMap((m) => m.parts.filter((x): x is ToolPart => x.type === 'tool' && !x.sub && !x.parentCallId))) {
        if (stepKind(p.tool) !== 'run' || p.status !== 'completed' || commandFailed(p)) continue;
        const c = sameCommand(stepCommand(p.input) ?? '');
        if (c && c.length <= 160 && !LOOKING.test(c) && commands.size < 15) commands.add(c);
      }
      for (const m of after.filter((x) => x.role === 'user').slice(0, 6)) {
        const t = withoutMixLine(textOf(m));
        if (!readNote(t) && maybeLesson(t, true) && corrections.length < 5) corrections.push(oneLine(t, 300));
      }
    }
    return { asks: [...new Set(asks)], commands: [...commands], corrections };
  }

  private async save(a: Extract<SkillsAction, { kind: 'skillSave' }>): Promise<void> {
    const draft = this.c.view().draft;
    if (!draft || draft.busy) return;
    const s = { name: skillSlug(String(a.name ?? '').slice(0, NAME_CHARS * 2)), when: String(a.when ?? '').replace(/\s+/g, ' ').trim().slice(0, WHEN_CHARS), steps: String(a.steps ?? '').trim().slice(0, STEPS_CHARS), auto: a.auto === true };
    const typed = { ...draft, ...s, name: s.name || String(a.name ?? ''), all: a.all === true, error: undefined };
    this.c.show({ draft: typed });
    const no = (error: string) => this.c.show({ draft: { ...typed, error } });
    if (!s.name) return no('Give it a name of letters and numbers.');
    if (!s.when) return no('Say when to use it.');
    if (!s.steps) return no('Write at least one step.');
    if (isBuiltin(s.name)) return no(`/${s.name} is a command of OpenHub. Choose another name.`);
    const text = [s.name, s.when, s.steps].join('\n');
    if ((await this.c.masked(text)) !== text) return no('That looks like it holds a secret. Skills go to every engine, so leave it out.');
    this.c.show({ draft: { ...typed, busy: true } });
    const before = draft.was ? (await this.c.setup.textOf(draft.was))?.text : undefined;
    const item = await this.c.setup.saveOwn(`${OWN_PREFIX}${s.name}`, s, a.all === true, draft.was);
    await this.c.versions.add(item.id, before, s, before ? 'Edited by you' : 'First version', draft.was);
    if (this.source) {
      const words = this.source.words;
      const list = this.quiet();
      await this.c.state.update(QUIET_KEY, [...list.filter((q) => !sameTask(q.words, words)), { words, n: 0, day: '', never: true }].slice(-60));
      await this.c.state.update(ASKED_KEY, this.asked().filter((x) => !sameTask(x.words, words)));
      this.source = undefined;
    }
    await this.readOwn();
    const now = this.c.open();
    this.about = '';
    this.c.show({ draft: undefined, ...(now.sessionId ? { done: { engine: now.engine, sessionId: now.sessionId, id: item.id, name: item.name, all: a.all === true, own: true } } : {}) });
    this.c.openPanel('none');
  }
}
