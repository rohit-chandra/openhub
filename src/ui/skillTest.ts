import { readFileSync, statSync } from 'node:fs';
import * as fs from 'node:fs/promises';
import * as path from 'node:path';
import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import { commandOfCall, fileOf, unfiltered } from '../core/outputCheck';
import type { OutputCheck, ToolCall } from '../core/outputCheck';
import { ProjectCopies, insideOf } from '../core/projectCopy';
import type { KeyValueStore } from '../core/usageLedger';
import { commandOf } from '../shared/commandGuard';
import type { CompareRun } from '../shared/compare';
import { NOT_IN_REHEARSAL, isShellTool, onlyGit, rehearsalDenies, stepsOf } from '../shared/rehearsal';
import type { RehearsalPlace, Step } from '../shared/rehearsal';
import { asCompareRun, rehearsalRequest, skillTestSaid } from '../shared/skillTest';
import type { SkillTestSide, SkillTestSideKey, SkillTestView } from '../shared/skillTest';
import type { ChatMessage, EngineEvent, EngineId, ModelRef, PermissionReply, PermissionRequest, PromptInput, TokenUsage } from '../shared/types';
import { ENGINE_LABELS } from '../shared/types';
import { replyOf } from './compareRunner';

/** Sessions of a test that a crash left behind, to be removed when their engine runs again. */
const LEFT_KEY = 'skillTest.left';
/** Nobody waits longer for a rehearsal, and it costs money all the while. */
const LONGEST_MS = 15 * 60_000;
const MAX_SCRIPT = 300_000;

/** What is tested: the skill as it is, and with the line. */
export interface SkillTestSubject {
  skillId: string;
  name: string;
  line: string;
  /** The skill's real folder: only read. */
  folder: string;
  without: { md: string; steps: string };
  with: { md: string; steps: string };
  /** The message that used the skill. */
  question: string;
  turnId: string;
  at: number;
}

export interface SkillTestHost {
  log: Logger;
  state: KeyValueStore;
  storageDir: string | undefined;
  env?: NodeJS.ProcessEnv;
  git?: string;
  outputs: OutputCheck | undefined;
  engine(id: EngineId): Engine | undefined;
  config<T>(key: string, fallback: T): T;
  cwd(): string | undefined;
  trusted(): boolean;
  /** The folder is a repository with a commit. */
  repository(): boolean;
  readOnly(): boolean;
  input(): { model: ModelRef | undefined; agent?: string; effort?: string; modelName: string };
  /** The project as it was when a message was sent. */
  baseline(turnId: string): Promise<{ dir: string; tree: string } | undefined>;
  /** Folders whose sessions the engines follow beside the project's. */
  rehearseIn(directories: string[]): void;
  /** What the guard says to a request for a protected file. */
  guarded(engine: EngineId, request: PermissionRequest): PermissionReply | undefined;
  budgetGate(): Promise<boolean>;
  recordUsage(engine: EngineId, sessionId: string, messageId: string, model: ModelRef, usage: TokenUsage): void;
  beside(run: CompareRun, reveal: boolean): void;
  show(test: SkillTestView | undefined): void;
}

interface Run {
  key: SkillTestSideKey;
  title: string;
  dir: string;
  cwd: string;
  sessionId?: string;
  sent?: boolean;
  /** Shell calls OpenHub was asked about, and those the engine says it ran. */
  judged: number;
  ran: Set<string>;
  error?: string;
  finish(how: 'idle' | 'stopped'): void;
  ended: Promise<'idle' | 'stopped'>;
}

/**
 * "Test it first" (see `src/shared/skillTest.ts`): the same message twice, each in a copy of the
 * project of its own (`src/core/projectCopy.ts`), in sessions that are in no list and are removed
 * afterwards. What the agents may do is decided here, before each call (`OutputCheck.rehearsal`):
 * nobody is asked. The user's skill is only read.
 */
export class SkillTests {
  private readonly held = (call: ToolCall): string | undefined => this.denies(call);
  private readonly copies: ProjectCopies | undefined;
  private subject: SkillTestSubject | undefined;
  private test: SkillTestView | undefined;
  private runs: Run[] = [];
  /** Sessions of finished runs: what an engine still says about them is for nobody. */
  private readonly over = new Set<string>();
  private busy: Promise<void> | undefined;
  private halted = false;

  constructor(private readonly c: SkillTestHost) {
    if (c.storageDir) this.copies = new ProjectCopies({ storageDir: c.storageDir, log: c.log, env: c.env, git: c.git });
    if (c.outputs) c.outputs.rehearsal = this.held;
  }

  /** Why a line cannot be tested in this chat; undefined when it can. Only where every step of the agent passes OpenHub first. */
  why(engine: EngineId): string | undefined {
    const name = ENGINE_LABELS[engine];
    if (engine === 'direct' || engine === 'vscode-lm') return `${name} does not work in copies of a project, so the line cannot be tested here.`;
    // Not seen to work there yet: opencode keeps a copy's folder open or is too slow to begin in it, and the project's own tests failed under Codex (not looked into).
    if (process.platform === 'win32' && engine !== 'claude-code') return `On Windows a line can be tested with Claude Code only. In WSL it works with ${name} too.`;
    if (!this.c.trusted() || !this.c.storageDir) return 'The line cannot be tested in this window.';
    if (!this.c.repository()) return 'Testing the line needs a git repository with a commit.';
    if (this.c.readOnly()) return 'This chat may not change files, so the line cannot be tested here.';
    const held = this.c.outputs?.on ? this.c.outputs.coverageOf(engine)?.level : 'none';
    if (held !== 'checked' && held !== 'partly') return `OpenHub does not see what ${name} runs here, so it could not keep a test from sending something. Turn on the secret check of what agents read.`;
    if (engine === 'codex' && this.c.config<string>('codex.sandbox', 'workspace-write') === 'danger-full-access') return 'Codex runs without its sandbox here, so the line cannot be tested safely.';
    return undefined;
  }

  get shown(): SkillTestView | undefined {
    return this.test;
  }
  get subjectNow(): SkillTestSubject | undefined {
    return this.subject;
  }
  get running(): boolean {
    return !!this.busy;
  }

  private show(test: SkillTestView | undefined): void {
    this.test = test;
    this.c.show(test);
    if (test && this.beside) this.c.beside(asCompareRun(test), false);
  }

  private side(key: SkillTestSideKey, patch: Partial<SkillTestSide>): void {
    if (this.test) this.show({ ...this.test, sides: this.test.sides.map((s) => (s.key === key ? { ...s, ...patch } : s)) });
  }

  private beside = false;
  openBeside(): void {
    if (!this.test) return;
    this.beside = true;
    this.c.beside(asCompareRun(this.test), true);
  }

  /* ------------------------------------------------------------ the two runs */

  async start(subject: SkillTestSubject, at: { engine: EngineId; sessionId: string }): Promise<void> {
    if (this.busy) return;
    const why = this.why(at.engine);
    if (why) throw new Error(why);
    const input = this.c.input();
    const engine = this.c.engine(at.engine);
    if (!engine || !input.model || !(await this.c.budgetGate()) || this.busy) return;
    this.subject = subject;
    this.halted = false;
    const now = Date.now();
    const side = (key: SkillTestSideKey): SkillTestSide => ({ key, status: 'running', startedAt: now, steps: [] });
    this.show({ id: newId('test'), engine: at.engine, sessionId: at.sessionId, skillId: subject.skillId, name: subject.name, line: subject.line, question: subject.question, model: input.model, modelName: input.modelName, sides: [side('with'), side('without')], createdAt: now });
    this.busy = this.both(engine, subject, { text: '', attachments: [], model: input.model, agent: input.agent, effort: input.effort }).finally(() => (this.busy = undefined));
    await this.busy;
  }

  async again(): Promise<void> {
    // Stopped a moment ago: its copies go first.
    if (!this.test?.sides.some((s) => s.status === 'running')) await this.busy;
    if (this.test && this.subject) await this.start(this.subject, { engine: this.test.engine, sessionId: this.test.sessionId });
  }

  private async both(engine: Engine, subject: SkillTestSubject, input: PromptInput): Promise<void> {
    const { id } = this.test!;
    const cwd = this.c.cwd();
    let root: string | undefined;
    try {
      if (!cwd) throw new Error('Open a folder first.');
      const files = await this.c.baseline(subject.turnId).catch(() => undefined);
      const made = await this.copies!.make(id, ['with', 'without'], { cwd, at: subject.at, files });
      root = made[0].root;
      this.runs = (['with', 'without'] as const).map((key, i) => {
        let finish: Run['finish'] = () => undefined;
        const ended = new Promise<'idle' | 'stopped'>((r) => (finish = r));
        return { key, title: `Skill test ${id} ${key}`, dir: made[i].dir, cwd: made[i].cwd, judged: 0, ran: new Set<string>(), finish, ended };
      });
      for (const r of this.runs) await this.putSkill(r, subject);
      if (this.halted) return;
      this.c.rehearseIn(this.runs.map((r) => r.cwd));
      await Promise.all(this.runs.map((r) => this.one(engine, r, { ...input, text: rehearsalRequest({ name: subject.name, steps: subject[r.key].steps, question: subject.question }) })));
    } catch (err) {
      for (const key of ['with', 'without'] as const) if (this.test?.sides.find((s) => s.key === key)?.status === 'running') this.side(key, { status: 'failed', endedAt: Date.now(), error: withoutStack(errorMessage(err)) });
    } finally {
      await this.clean(engine, root);
      if (this.test) {
        const sides = this.test.sides.map((s) => (s.status === 'running' ? { ...s, status: 'stopped' as const, endedAt: Date.now() } : s));
        this.show({ ...this.test, sides, said: skillTestSaid(sides) });
      }
    }
  }

  /** The skill as this run has it, where the project keeps its skills. What stood there may be a link to the user's own folder: the link goes, not what it names. */
  private async putSkill(r: Run, subject: SkillTestSubject): Promise<void> {
    for (const at of ['.agents', '.claude']) {
      const parent = path.join(r.cwd, at, 'skills');
      if (!insideOf(r.dir, parent)) continue;
      const to = path.join(parent, subject.name);
      await fs.rm(to, { recursive: true, force: true });
      await fs.mkdir(parent, { recursive: true });
      await fs.cp(subject.folder, to, { recursive: true, dereference: true });
      await fs.writeFile(path.join(to, 'SKILL.md'), subject[r.key].md, 'utf8');
    }
  }

  private async one(engine: Engine, r: Run, input: PromptInput): Promise<void> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const session = await engine.createSession(r.title, { directory: r.cwd });
      r.sessionId = session.id;
      await this.c.state.update(LEFT_KEY, { engine: engine.id, ids: this.runs.flatMap((x) => x.sessionId ?? []) });
      if (this.halted) return;
      this.side(r.key, { startedAt: Date.now() });
      r.sent = true;
      timer = setTimeout(() => {
        r.error = 'Stopped: it took longer than 15 minutes.';
        r.finish('stopped');
      }, LONGEST_MS);
      // Some engines answer only when the whole reply is there.
      void engine.sendPrompt(session.id, input).catch((err) => {
        r.error ??= withoutStack(errorMessage(err));
        r.finish('stopped');
      });
      const how = await r.ended;
      if (how === 'stopped') await engine.abort(session.id).catch(() => undefined);
      const replies = (await engine.getMessages(session.id).catch(() => [] as ChatMessage[])).filter((m) => m.role === 'assistant');
      const sum = replyOf(replies);
      const error = r.error ?? sum.error;
      const failed = !!r.error || (!!sum.error && !sum.text);
      this.side(r.key, { status: failed ? 'failed' : how === 'stopped' ? 'stopped' : 'done', endedAt: Date.now(), text: sum.text, error: failed ? error : undefined, cost: sum.cost, tokens: sum.tokens, steps: stepsIn(replies) });
    } catch (err) {
      this.side(r.key, { status: 'failed', endedAt: Date.now(), error: withoutStack(errorMessage(err)) });
    } finally {
      clearTimeout(timer);
    }
  }

  private async clean(engine: Engine, root: string | undefined): Promise<void> {
    for (const r of this.runs) {
      if (!r.sessionId) continue;
      this.over.add(r.sessionId);
      await engine.deleteSession(r.sessionId).catch((err) => this.c.log.warn(`Skill test: ${errorMessage(err)}`));
    }
    if (root) await this.copies!.remove(root);
    this.runs = [];
    this.c.rehearseIn([]);
    await this.c.state.update(LEFT_KEY, undefined);
  }

  /** Stop both runs; what they did so far stays on the card. Resolves when their copies are gone. */
  async stop(): Promise<void> {
    this.halted = true;
    for (const r of this.runs) r.finish('stopped');
    await this.busy;
  }

  /** The user has decided: the card goes. */
  async close(): Promise<SkillTestView | undefined> {
    const was = this.test;
    await this.stop();
    this.beside = false;
    this.subject = undefined;
    this.show(undefined);
    return was;
  }

  /** What a window that ended in the middle of a test left: its copies now, its sessions once their engine runs. */
  async tidy(): Promise<void> {
    await this.copies?.sweep();
    const left = this.left();
    if (left) await this.dropLeft(left.engine);
  }
  private left(): { engine: EngineId; ids: string[] } | undefined {
    const v = this.c.state.get<{ engine: EngineId; ids: string[] }>(LEFT_KEY);
    return v && Array.isArray(v.ids) && !this.busy ? v : undefined;
  }
  private async dropLeft(id: EngineId): Promise<void> {
    const left = this.left();
    const engine = this.c.engine(id);
    if (!left || left.engine !== id || engine?.status().state !== 'ready') return;
    await this.c.state.update(LEFT_KEY, undefined);
    for (const s of left.ids) {
      this.over.add(s);
      await engine.deleteSession(s).catch(() => undefined);
    }
  }

  dispose(): void {
    if (this.c.outputs?.rehearsal === this.held) this.c.outputs.rehearsal = undefined;
    void this.stop();
  }

  /* --------------------------------------------------------- what they may do */

  private place(r: Run, cwd = r.cwd): RehearsalPlace {
    return {
      cwd,
      resolve: (from, word) => path.resolve(from, word),
      inside: (p) => insideOf(r.dir, p),
      read: (p) => {
        try {
          return insideOf(r.dir, p) && statSync(p).size <= MAX_SCRIPT ? readFileSync(p, 'utf8') : undefined;
        } catch {
          return undefined;
        }
      },
    };
  }

  /** A call of any agent: only one that works in a copy is meant. */
  private denies(call: ToolCall): string | undefined {
    const r = this.runs.find((x) => (call.session && call.session === x.sessionId) || (call.cwd && insideOf(x.dir, call.cwd)));
    if (!r) return call.cwd && this.copies?.owns(call.cwd) ? `${NOT_IN_REHEARSAL}: the test is over.` : undefined;
    const input = (call.input ?? {}) as Record<string, unknown>;
    const command = commandOfCall(call.input);
    if (isShellTool(call.tool)) r.judged++;
    const patch = [command, input.input, input.patchText, input.patch].find((x): x is string => typeof x === 'string' && x.includes('*** '));
    const file = fileOf(call.input);
    const files = file ? [file] : patch ? [...patch.matchAll(/^\*\*\* (?:(?:Update|Add|Delete) File|Move to): (.+?)\r?$/gm)].map((m) => m[1].trim()) : [];
    const skill = [input.skill, input.name, input.command].find((x): x is string => typeof x === 'string');
    const cwd = call.cwd && insideOf(r.dir, call.cwd) ? call.cwd : r.cwd;
    const at = typeof input.workdir === 'string' ? path.resolve(cwd, input.workdir) : cwd;
    if (!insideOf(r.dir, at)) return `${NOT_IN_REHEARSAL}: this runs outside the copy of the project.`;
    const why = rehearsalDenies({ tool: call.tool, command: command && unfiltered(command), files, skill }, this.place(r, at), this.subject?.name ?? '');
    if (why) this.c.log.info(`Skill test: refused ${call.tool}${command ? ` (${command.split('\n')[0].slice(0, 120)})` : ''}`);
    return why;
  }

  /** What an engine asks, answered here: its calls were looked at before, so only what leaves a sandbox or the copy is left. */
  private answer(engine: EngineId, r: Run, q: PermissionRequest): PermissionReply {
    const guarded = this.c.guarded(engine, q);
    if (guarded) return guarded;
    const command = commandOf(q.kind, q.detail);
    const files = q.paths ?? q.edits?.map((e) => e.path) ?? [];
    if (/^(?:external_directory|network|mcp|webfetch|websearch)$/i.test(q.kind)) return 'reject';
    if (command) return rehearsalDenies({ tool: 'bash', command, files: [] }, this.place(r), '') || (q.outside && !q.outside.sandboxed && !onlyGit(command)) ? 'reject' : 'once';
    return (q.outside && !files.length) || files.some((f) => !insideOf(r.dir, path.resolve(r.cwd, f))) ? 'reject' : 'once';
  }

  /** An engine's event. True when it is about a run of a test: then nobody else hears of it. */
  onEvent(id: EngineId, event: EngineEvent): boolean {
    if (event.type === 'engine.status') {
      if (event.status.state === 'ready') void this.dropLeft(id).catch(() => undefined);
      else if (event.status.state === 'unavailable' && this.test?.engine === id) for (const r of this.runs) r.finish('stopped');
      return false;
    }
    const sid = event.type === 'session.updated' ? event.session.id : event.type === 'message.updated' ? event.message.sessionId : event.type === 'permission.asked' || event.type === 'question.asked' ? event.request.sessionId : 'sessionId' in event ? event.sessionId : undefined;
    if (!sid) return false;
    // A session is announced before `createSession` says its id.
    const r = this.runs.find((x) => x.sessionId === sid || (event.type === 'session.updated' && event.session.title === x.title));
    if (!r) return this.over.has(sid);
    r.sessionId ??= sid;
    const engine = this.c.engine(id);
    switch (event.type) {
      case 'usage':
        // Paid for in this conversation, and counted there beside its comparisons.
        if (this.test) this.c.recordUsage(id, this.test.sessionId, `compare_${this.test.id}_${event.messageId}`, event.model, event.usage);
        break;
      case 'permission.asked':
        void engine?.replyPermission?.(sid, event.request.id, this.answer(id, r, event.request)).catch((err) => this.c.log.warn(`Skill test: ${errorMessage(err)}`));
        break;
      case 'question.asked':
        void (event.request.form ? engine?.replyForm?.(sid, event.request.id, { action: 'decline' }) : engine?.replyQuestion?.(sid, event.request.id, null))?.catch((err) => this.c.log.warn(`Skill test: ${errorMessage(err)}`));
        break;
      case 'error':
        r.error ??= withoutStack(event.message);
        break;
      case 'part.updated':
        // An engine that runs a command nobody was asked about cannot be held: the run ends here.
        if (event.part.type === 'tool' && isShellTool(event.part.tool) && event.part.status === 'completed' && r.ran.add(event.part.callId).size > r.judged) {
          r.error = `${ENGINE_LABELS[id]} ran a command without asking OpenHub first, so the test was stopped.`;
          r.finish('stopped');
        }
        break;
      case 'session.status':
        if (event.activity === 'idle' && r.sent) r.finish('idle');
    }
    return true;
  }

  /** Whether a session belongs to a test: it is in no list. */
  hides(sessionId: string): boolean {
    return this.over.has(sessionId) || this.runs.some((r) => r.sessionId === sessionId);
  }
}

/** The commands of a run that matter, with those that were refused. */
function stepsIn(replies: readonly ChatMessage[]): Step[] {
  const out: Step[] = [];
  for (const p of replies.flatMap((m) => m.parts)) {
    if (p.type !== 'tool' || !isShellTool(p.tool)) continue;
    const command = commandOfCall(p.input);
    if (!command) continue;
    const told = `${p.error ?? ''}${p.output ?? ''}`;
    for (const s of stepsOf(unfiltered(command), told.includes(NOT_IN_REHEARSAL) ? 'refused' : p.status === 'error' ? 'failed' : undefined)) {
      // The same command twice, with the same end, says nothing new.
      if (!out.some((x) => x.label === s.label && x.end === s.end)) out.push(s);
    }
  }
  return out.slice(0, 20);
}
