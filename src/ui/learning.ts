import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import type { SkillVersions } from '../core/skillVersions';
import type { KeyValueStore } from '../core/usageLedger';
import { readNote } from '../shared/agentNote';
import { effortLabel } from '../shared/effort';
import { withoutMixLine } from '../shared/effortMix';
import { DID_SYSTEM, JOB_NAMES, SKILL_LINE_SYSTEM, deniedPiece, denyRule, didRequest, parseDidRule, parseSkillLine, readDid, readPicks, readUses, rewrittenPiece, skillDiff, skillLineRequest, thirdTime, undonePiece, usualEffort, usualModel, withDid, withPick, withSkillLine, withUse } from '../shared/learning';
import type { Did, LearnAction, LearnState, ModelUse } from '../shared/learning';
import type { LessonOffer } from '../shared/lessons';
import { dayOf } from '../shared/noticeRules';
import { jobOf } from '../shared/skillJobs';
import { OWN_PREFIX, STEPS_CHARS, skillFilesOf } from '../shared/skillOffers';
import type { OwnSkillView } from '../shared/skillOffers';
import type { ChatMessage, EngineId, ModelInfo, ModelRef, TokenUsage } from '../shared/types';
import type { AgentSetup } from './agentSetup';
import type { NoticeMemory } from './noticeMemory';
import type { SkillTestSubject, SkillTests } from './skillTest';

/** This project's: what was undone, rewritten and denied in the last 30 days. */
const DID_KEY = 'learn.did';
/** Every project's: the effort picked by kind of work, what became usual, and what never shall. */
const PICKS_KEY = 'learn.picks';
const HABITS_KEY = 'learn.habits';
const NO_HABITS_KEY = 'learn.noHabits';
const USES_KEY = 'learn.models';
/** Questions about a skill in one chat. */
const SKILL_ASKS = 3;

interface Habit {
  effort: string;
  at: number;
}

interface SkillLine {
  id: string;
  md: string;
  steps: string;
  line: string;
  message: string;
  test: SkillTestSubject;
}

export interface LearningHost {
  log: Logger;
  state: KeyValueStore;
  shared: KeyValueStore;
  memory: NoticeMemory;
  enabled(): boolean;
  view(): LearnState;
  show(patch: Partial<LearnState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean; model: ModelRef | undefined; info: ModelInfo | undefined; effort: string | undefined };
  masked(text: string): Promise<string>;
  model(): Promise<{ engine: Engine; sessionId: string; model: ModelRef } | undefined>;
  recordUsage(engine: Engine, sessionId: string, model: ModelRef, usage: TokenUsage): void;
  rules(): string[];
  /** Offer a rule in the chat, or put it among those that wait. */
  offer(o: Pick<LessonOffer, 'text' | 'from' | 'did' | 'never' | 'stop'>): Promise<void>;
  /** The user's reason after Deny: at once where the engine takes it, else after the reply. */
  say(text: string): Promise<void>;
  reasonGiven(): void;
  setup: Pick<AgentSetup, 'textOf' | 'saveOwn'>;
  versions: SkillVersions;
  /** "Test it first". */
  tests: SkillTests;
  own(): readonly OwnSkillView[];
  editSkill(id: string, steps: string): Promise<void>;
  skillsChanged(): Promise<void>;
  remember(text: string): Promise<void>;
}

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
const day = (at: number): string => (dayOf(at) === dayOf() ? 'Today' : new Date(at).toLocaleDateString('en-US', { weekday: 'short' }));

/** Learning from what the user does (see `src/shared/learning.ts`). */
export class Learning {
  private abort = new AbortController();
  private readonly asked = new Map<string, number>();
  /** The user set the effort by hand for the message they are writing: it wins over what is usual. */
  private byHand = false;
  private line: SkillLine | undefined;
  private undo: { id: string; steps: string; when: string } | undefined;

  constructor(private readonly c: LearningHost) {}

  dispose(): void {
    this.abort.abort();
  }

  start(): void {
    this.c.show({ habits: this.habitViews() });
    void this.c.tests.tidy().catch((err) => this.c.log.warn(`Skill test: ${errorMessage(err)}`));
  }

  private async question(text: string, system: string): Promise<string | undefined> {
    const { signal } = this.abort;
    try {
      const m = await this.c.model();
      if (!m?.engine.suggestTitle || signal.aborted) return undefined;
      const answer = await m.engine.suggestTitle(m.sessionId, { model: m.model, text: `${system}\n\n${text}`, system, maxTokens: 1500, apart: true }, signal);
      if (answer?.usage) this.c.recordUsage(m.engine, m.sessionId, answer.model ?? m.model, answer.usage);
      return signal.aborted ? undefined : answer?.text;
    } catch (err) {
      if (!signal.aborted) this.c.log.warn(`Learning: ${withoutStack(errorMessage(err))}`);
      return undefined;
    }
  }

  /* ------------------------------------------- undone, rewritten, denied */

  private chat(): string | undefined {
    const { engine, sessionId } = this.c.open();
    return sessionId && `${engine}:${sessionId}`;
  }

  /** Changes were put back. `diff`: what they were, the agent's lines as `+`. */
  undone(diff: string): Promise<void> {
    const chat = this.chat();
    return this.noted(chat ? undonePiece(diff, chat, Date.now()) : undefined);
  }
  /** The user changed lines of the last reply by hand. */
  rewrote(agent: string, user: string, chat: string): Promise<void> {
    return this.noted(rewrittenPiece(agent, user, chat, Date.now()));
  }

  /** The user denied a command. The reason is asked for in one line, and not twice. */
  async denied(engine: EngineId, sessionId: string, command: string): Promise<void> {
    if (!this.c.enabled()) return;
    const safe = (await this.c.masked(command)) === command;
    const open = this.c.open();
    if (safe && open.engine === engine && open.sessionId === sessionId) this.c.show({ denied: { engine, sessionId, command: command.trim().split('\n')[0].slice(0, 120) } });
    await this.noted(deniedPiece(command, `${engine}:${sessionId}`, Date.now()));
  }

  private async noted(d: Did | undefined): Promise<void> {
    if (!d || !this.c.enabled() || (await this.c.masked(d.text)) !== d.text) return;
    const list = readDid(this.c.state.get(DID_KEY), Date.now());
    const three = thirdTime(list, d);
    // Asked about once: what these three have in common does not become clearer with a fourth.
    await this.c.state.update(DID_KEY, three ? list.filter((x) => !three.includes(x)) : withDid(list, d));
    if (!three) return;
    if (d.kind === 'denied') return this.c.offer({ text: denyRule(d), from: 'denied', never: d.of, stop: true, did: { title: 'You denied this 3 times.', asks: three.map((x) => ({ day: day(x.at), text: x.line })) } });
    const answer = await this.question(didRequest(three, this.c.rules()), DID_SYSTEM);
    // Nobody to ask now: it can still be asked the next time.
    if (answer === undefined) return void (await this.c.state.update(DID_KEY, withDid(readDid(this.c.state.get(DID_KEY), Date.now()).concat(three.slice(0, -1)), d)));
    const rule = parseDidRule(answer);
    this.c.log.info(`Learning: ${d.kind} for the third time (${d.shapes[0] ?? d.of}); ${rule ? 'a rule is offered' : 'no rule in it'}`);
    if (rule) await this.c.offer({ text: rule, from: d.kind, did: { title: d.kind === 'undid' ? 'You undid this 3 times.' : 'You rewrote this 3 times.', asks: three.map((x) => ({ day: day(x.at), text: x.line })) } });
  }

  /** A chat was deleted: what was noticed in it goes too. */
  async forgetSession(engine: EngineId, sessionId: string): Promise<void> {
    const t = this.c.tests.shown;
    if (t?.engine === engine && t.sessionId === sessionId) void this.c.tests.close();
    const list = readDid(this.c.state.get(DID_KEY), Date.now());
    const left = list.filter((d) => d.chat !== `${engine}:${sessionId}`);
    if (left.length !== list.length) await this.c.state.update(DID_KEY, left);
  }

  /* ----------------------------------------------- a line for an own skill */

  /** A reply ended. True when the message was about a skill, so that nobody else learns from it. */
  async turnEnded(engine: EngineId, sessionId: string, messages: readonly ChatMessage[], start: number): Promise<boolean> {
    const m = messages[start];
    if (!this.c.enabled() || !m) return false;
    const before = messages.slice(0, start).reverse().find((x) => x.role === 'user' && !x.id.startsWith('local_') && !x.shell && !readNote(textOf(x)));
    const name = before && /^Use the ([\w-]+) skill\b/.exec(textOf(before))?.[1];
    const own = name && this.c.own().find((o) => o.name === name);
    const text = withoutMixLine(textOf(m)).trim();
    const key = `${engine}:${sessionId}`;
    if (!own || !text || text.length > 600 || readNote(text) || /^[/!]|^Use the [\w-]+ skill\b/.test(text) || (this.asked.get(key) ?? 0) >= SKILL_ASKS) return false;
    const s = await this.c.setup.textOf(own.id);
    if (!s || (await this.c.masked(text)) !== text) return false;
    this.asked.set(key, (this.asked.get(key) ?? 0) + 1);
    const steps = s.text.steps;
    const answer = await this.question(skillLineRequest(steps, text), SKILL_LINE_SYSTEM);
    const found = answer && parseSkillLine(answer, steps);
    if (!found) return false;
    const next = withSkillLine(steps, found);
    const open = this.c.open();
    if (next.length > STEPS_CHARS || (await this.c.masked(found.line)) !== found.line || open.engine !== engine || open.sessionId !== sessionId) return false;
    const test: SkillTestSubject = {
      skillId: own.id,
      name: own.name,
      line: found.line,
      folder: s.item.folder,
      without: { md: s.md, steps },
      with: { md: skillFilesOf({ ...s.text, steps: next }, s.md)[0].text, steps: next },
      question: withoutMixLine(textOf(before)).trim(),
      turnId: before.id,
      at: before.createdAt,
    };
    this.line = { id: own.id, md: s.md, steps: next, line: found.line, message: text, test };
    const noTest = this.c.tests.why(engine);
    this.c.show({ skill: { engine, sessionId, id: own.id, name: own.name, line: found.line, diff: skillDiff(steps, next, found.line), ...(noTest ? { noTest } : { test: true }) } });
    return true;
  }

  private async save(id: string, steps: string, when: string | undefined, what: string): Promise<void> {
    const now = await this.c.setup.textOf(id);
    if (!now) throw new Error('This skill is gone from its folder.');
    const s = { ...now.text, steps, ...(when === undefined ? {} : { when }) };
    this.undo = { id, steps: now.text.steps, when: now.text.when };
    await this.c.setup.saveOwn(id, s, now.item.scope === 'user', id);
    await this.c.versions.add(id, now.text, s, what);
    await this.c.skillsChanged();
  }

  private async addLine(l: Omit<SkillLine, 'message' | 'test'> | undefined, v: { engine: EngineId; sessionId: string; name: string } | undefined): Promise<void> {
    if (!l || !v) return;
    const now = await this.c.setup.textOf(l.id);
    this.c.show({ skill: undefined });
    if (!now) throw new Error('This skill is gone from its folder.');
    // Changed by hand since the line was found: it goes into what is there now.
    const steps = now.md === l.md ? l.steps : withSkillLine(now.text.steps, { line: l.line, after: now.text.steps.split('\n').length });
    await this.save(l.id, steps, undefined, l.line);
    this.c.show({ changed: { engine: v.engine, sessionId: v.sessionId, id: l.id, name: v.name } });
  }

  /* ------------------------------------------------- the usual effort, model */

  private habits(): Record<string, Habit> {
    const v = this.c.shared.get<Record<string, Habit>>(HABITS_KEY);
    return v && typeof v === 'object' ? v : {};
  }
  private habitViews(): LearnState['habits'] {
    return Object.entries(this.habits()).flatMap(([job, h]) => (typeof h?.effort === 'string' ? [{ job, text: `${effortLabel(h.effort)} effort for ${JOB_NAMES[job] ?? job}`, at: h.at }] : []));
  }

  /** The user moved the effort slider. */
  effortByHand(): void {
    this.byHand = true;
  }

  /** The user's message is about to go: what was offered before it is over. Returns the effort that is usual for such work. */
  async sending(engine: EngineId, sessionId: string, text: string, plain: boolean): Promise<string | undefined> {
    const v = this.c.view();
    if (v.denied || v.skill || v.changed || v.used || v.habit || v.moved || v.error) this.c.show({ moved: undefined, denied: undefined, skill: undefined, changed: undefined, used: undefined, habit: undefined, error: undefined });
    this.line = undefined;
    const { byHand } = this;
    this.byHand = false;
    if (!this.c.enabled()) return undefined;
    const { model, info, effort } = this.c.open();
    if (model) {
      const all = this.uses();
      await this.c.shared.update(USES_KEY, { ...all, [engine]: withUse(readUses(all[engine]), { providerId: model.providerId, modelId: model.modelId, ...(effort ? { effort } : {}) }) });
    }
    const job = plain && info?.efforts?.length ? jobOf(text)?.id : undefined;
    if (!job) return undefined;
    const habit = this.habits()[job];
    if (habit && !byHand) {
      if (habit.effort === effort || !info!.efforts!.some((e) => e.id === habit.effort)) return undefined;
      this.c.show({ used: { engine, sessionId, job, text: `${effortLabel(habit.effort)} effort, as usual for ${JOB_NAMES[job] ?? job}` } });
      return habit.effort;
    }
    await this.c.shared.update(PICKS_KEY, withPick(readPicks(this.c.shared.get(PICKS_KEY)), { job, effort: effort ?? '' }));
    this.job = { slot: `${engine}:${sessionId}`, job };
    return undefined;
  }
  private job: { slot: string; job: string } | undefined;

  /** After a reply with nothing else to offer: is an effort usual for this work by now? */
  offerHabit(engine: EngineId, sessionId: string): void {
    const j = this.job;
    this.job = undefined;
    if (!this.c.enabled() || j?.slot !== `${engine}:${sessionId}` || this.habits()[j.job]) return;
    const never = this.c.shared.get<string[]>(NO_HABITS_KEY);
    const u = usualEffort(readPicks(this.c.shared.get(PICKS_KEY)), j.job);
    if (!u || (Array.isArray(never) && never.includes(`${j.job}|${u.effort}`)) || this.c.memory.closed(`habit:${j.job}`)) return;
    this.c.show({ habit: { engine, sessionId, job: j.job, effort: u.effort, title: `${effortLabel(u.effort)} effort for ${JOB_NAMES[j.job] ?? j.job}: ${u.times} of your last ${u.of}` } });
  }

  private uses(): Record<string, unknown> {
    const v = this.c.shared.get<Record<string, unknown>>(USES_KEY);
    return v && typeof v === 'object' ? v : {};
  }
  /** The model the user works with on this engine, for a project where none was picked yet. */
  usualModel(engine: EngineId, there: readonly ModelRef[]): ModelUse | undefined {
    return this.c.enabled() ? usualModel(readUses(this.uses()[engine]), there) : undefined;
  }

  /* ----------------------------------------------------------- the user */

  async handle(a: LearnAction): Promise<void> {
    if (this.c.view().error) this.c.show({ error: undefined });
    try {
      await this.act(a);
    } catch (err) {
      this.c.show({ error: withoutStack(errorMessage(err)) });
    }
  }

  private async act(a: LearnAction): Promise<void> {
    const v = this.c.view();
    switch (a.kind) {
      case 'denyClose':
        return this.c.show({ denied: undefined });
      case 'denyWhy': {
        const text = String(a.text ?? '').trim().slice(0, 1000);
        const now = this.c.open();
        if (!text || !v.denied || v.denied.sessionId !== now.sessionId || v.denied.engine !== now.engine) return;
        this.c.show({ denied: undefined });
        this.c.reasonGiven();
        return this.c.say(text);
      }
      case 'skillLineAdd':
        return this.addLine(this.line, v.skill);
      case 'skillTest': {
        const at = v.skill;
        const l = this.line;
        if (at && l && !this.c.tests.running) {
          // Said on the line itself, which stays.
          const why = this.c.tests.why(at.engine);
          if (why) throw new Error(why);
          this.c.show({ skill: undefined });
          return this.c.tests.start(l.test, at);
        }
        return v.test && this.c.tests.again();
      }
      case 'skillTestStop':
        return this.c.tests.stop();
      case 'skillTestBeside':
        return this.c.tests.openBeside();
      case 'skillTestLeave':
        return void (await this.c.tests.close());
      case 'skillTestAdd': {
        const s = this.c.tests.subjectNow;
        const at = await this.c.tests.close();
        return this.addLine(s && { id: s.skillId, md: s.without.md, steps: s.with.steps, line: s.line }, at);
      }
      case 'skillLineEdit': {
        const l = this.line;
        this.c.show({ skill: undefined });
        return l && this.c.editSkill(l.id, l.steps);
      }
      case 'skillLineRemember': {
        const l = this.line;
        this.c.show({ skill: undefined });
        return l && this.c.remember(l.line);
      }
      case 'skillLineNo':
        return this.c.show({ skill: undefined });
      case 'skillLineUndo': {
        const u = this.undo;
        this.c.show({ changed: undefined });
        if (u) await this.save(u.id, u.steps, u.when, 'Taken back');
        return;
      }
      case 'skillBack': {
        const id = String(a.id);
        const version = id.startsWith(OWN_PREFIX) ? (await this.c.versions.list(id)).find((x) => x.at === a.at) : undefined;
        if (version) await this.save(id, version.steps, version.when, `Back to: ${version.what}`);
        return;
      }
      case 'habitYes':
        if (!v.habit) return;
        await this.c.shared.update(HABITS_KEY, { ...this.habits(), [v.habit.job]: { effort: v.habit.effort, at: Date.now() } });
        return this.c.show({ habit: undefined, habits: this.habitViews() });
      case 'habitLater':
        if (v.habit) this.c.memory.close(`habit:${v.habit.job}`);
        return this.c.show({ habit: undefined });
      case 'habitNever':
        if (v.habit) await this.never(v.habit.job, v.habit.effort);
        return this.c.show({ habit: undefined });
      case 'habitStop': {
        const { [String(a.job)]: was, ...rest } = this.habits();
        if (!was) return;
        await this.c.shared.update(HABITS_KEY, rest);
        await this.never(String(a.job), was.effort);
        return this.c.show({ used: undefined, habits: this.habitViews() });
      }
    }
  }

  private async never(job: string, effort: string): Promise<void> {
    const list = this.c.shared.get<string[]>(NO_HABITS_KEY);
    await this.c.shared.update(NO_HABITS_KEY, [...new Set([...(Array.isArray(list) ? list : []), `${job}|${effort}`])].slice(-60));
  }
}
