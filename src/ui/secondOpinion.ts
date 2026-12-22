import type { Engine, Logger } from '../core/engine';
import { errorMessage, withoutStack } from '../core/engine';
import { newId } from '../core/ids';
import type { KeyValueStore } from '../core/usageLedger';
import { REVIEW_DIFF_CHARS, REVIEW_SYSTEM, fixRequest, parseFindings, reviewRequest } from '../shared/secondOpinion';
import type { Opinion } from '../shared/secondOpinion';
import { roughTokens } from '../shared/shell';
import { splitTurn } from '../shared/turns';
import { ENGINE_LABELS } from '../shared/types';
import type { ChatMessage, EngineId, ModelRef, TokenUsage } from '../shared/types';

const KEY = 'secondOpinion.runs';
const MAX_KEPT = 40;

export interface SecondOpinionHost {
  log: Logger;
  state: KeyValueStore;
  engine(id: EngineId): Engine | undefined;
  open(): { engine: EngineId; sessionId: string | undefined; messages: readonly ChatMessage[]; model: ModelRef | undefined };
  /** The diff of a turn, without protected files. */
  patch(turnId: string, maxChars: number): Promise<{ diff: string; cut: boolean; leftOut: number } | undefined>;
  opinions(): Opinion[];
  show(opinions: Opinion[]): void;
  budgetGate(): Promise<boolean>;
  recordUsage(engine: EngineId, sessionId: string, messageId: string, model: ModelRef, usage: TokenUsage): void;
  modelName(engine: EngineId, model: ModelRef): string;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  /** Send a message as the user would. */
  send(text: string): Promise<void>;
}

/**
 * A second opinion on a reply that changed files: one call of its own, apart from the
 * conversation and without tools (`Engine.suggestTitle` with `system` and `apart`), that gets the
 * request, the answer and the diff. It can change nothing; what the user ticks goes back to the
 * chat's own agent as an ordinary message.
 */
export class SecondOpinion {
  private aborts = new Map<string, AbortController>();

  constructor(private readonly c: SecondOpinionHost) {}

  /** The reviews kept from before a reload. One that was still running then is gone. */
  initial(): Opinion[] {
    const kept = this.c.state.get<Opinion[]>(KEY);
    return Array.isArray(kept) ? kept.filter((o) => o && typeof o.id === 'string' && typeof o.turnId === 'string') : [];
  }

  dispose(): void {
    for (const a of this.aborts.values()) a.abort();
    this.aborts.clear();
  }

  private put(o: Opinion): void {
    const list = [...this.c.opinions().filter((x) => x.id !== o.id), o].slice(-MAX_KEPT);
    this.c.show(list);
    void Promise.resolve(this.c.state.update(KEY, list.filter((x) => x.status === 'done' || x.status === 'closed'))).catch(() => undefined);
  }

  private get(id: string): Opinion | undefined {
    return this.c.opinions().find((o) => o.id === id);
  }

  /** What would be sent for a turn of the open conversation; undefined when there is no diff to read. */
  private async request(turnId: string): Promise<{ text: string; cut: boolean; leftOut: number } | undefined> {
    const { messages } = this.c.open();
    const at = messages.findIndex((m) => m.id === turnId);
    const patch = await this.c.patch(turnId, REVIEW_DIFF_CHARS).catch(() => undefined);
    if (at < 0 || !patch?.diff) return undefined;
    const end = messages.findIndex((m, i) => i > at && m.role === 'user' && !m.steered && !m.id.startsWith('local_'));
    const replies = messages.slice(at + 1, end < 0 ? undefined : end).filter((m) => m.role === 'assistant' && !m.id.startsWith('local_'));
    return { text: reviewRequest({ request: textOf(messages[at]), answer: splitTurn(replies).answer.map((p) => (p.type === 'text' ? p.text : '')).join('\n'), diff: patch.diff, cut: patch.cut }), cut: patch.cut, leftOut: patch.leftOut };
  }

  /** The button is on screen: say what the review would send before anybody presses it. */
  async estimate(turnId: string): Promise<void> {
    const { engine, sessionId } = this.c.open();
    if (!sessionId || !this.c.engine(engine)?.suggestTitle || this.c.opinions().some((o) => o.turnId === turnId && o.engine === engine && o.sessionId === sessionId)) return;
    const req = await this.request(turnId);
    if (!req || this.c.opinions().some((o) => o.turnId === turnId && o.engine === engine && o.sessionId === sessionId)) return;
    this.put({ id: newId('opn'), engine, sessionId, turnId, status: 'ready', tokens: roughTokens(REVIEW_SYSTEM + req.text), ...(req.cut ? { cut: true } : {}), ...(req.leftOut ? { leftOut: req.leftOut } : {}) });
  }

  async start(turnId: string): Promise<void> {
    const { engine: id, sessionId, model } = this.c.open();
    const o = this.c.opinions().find((x) => x.turnId === turnId && x.engine === id && x.sessionId === sessionId);
    const engine = this.c.engine(id);
    if (!o || o.status === 'running' || !sessionId || !engine?.suggestTitle) return;
    if (!model) return this.c.notify('warn', 'Pick a model first (/model).');
    if (!(await this.c.budgetGate())) return this.c.notify('info', 'Not started: this month\'s budget is used up.');
    const req = await this.request(turnId);
    if (!req) return this.c.notify('warn', 'The changes of this reply can no longer be read, so there is nothing to review.');
    const abort = new AbortController();
    this.aborts.set(o.id, abort);
    this.put({ ...o, status: 'running', error: undefined, findings: undefined, text: undefined, sent: undefined, tokens: roughTokens(REVIEW_SYSTEM + req.text) });
    try {
      const answer = await engine.suggestTitle(sessionId, { model, text: `${REVIEW_SYSTEM}\n\n${req.text}`, system: REVIEW_SYSTEM, maxTokens: 4096, apart: true }, abort.signal);
      if (abort.signal.aborted) return;
      const used = answer?.model ?? model;
      if (answer?.usage) this.c.recordUsage(id, sessionId, `opinion_${newId('o')}`, used, answer.usage);
      if (!answer?.text.trim()) throw new Error(`${ENGINE_LABELS[id]} sent no answer.`);
      const u = answer.usage;
      const findings = parseFindings(answer.text);
      this.put({ ...(this.get(o.id) ?? o), status: 'done', ...(findings ? { findings } : { text: answer.text.trim().slice(0, 20_000) }), used: u ? u.input + u.output + u.reasoning + u.cacheRead + u.cacheWrite : undefined, cost: u?.cost || undefined, model: this.c.modelName(id, used) });
    } catch (err) {
      if (!abort.signal.aborted) this.put({ ...(this.get(o.id) ?? o), status: 'failed', error: withoutStack(errorMessage(err)) });
    } finally {
      this.aborts.delete(o.id);
    }
  }

  stop(id: string): void {
    const o = this.get(id);
    this.aborts.get(id)?.abort();
    if (o?.status === 'running') this.put({ ...o, status: 'stopped' });
  }

  close(id: string): void {
    const o = this.get(id);
    if (o && o.status !== 'running') this.put({ ...o, status: 'closed' });
  }

  /** The ticked findings become a message: queued behind a running reply, checked for secrets, like any other. */
  async fix(id: string, picked: readonly number[]): Promise<void> {
    const o = this.get(id);
    const open = this.c.open();
    if (!o || o.status !== 'done' || o.sent || o.engine !== open.engine || o.sessionId !== open.sessionId) return;
    const findings = (o.findings ?? []).filter((_, i) => picked.includes(i));
    if (!findings.length) return;
    this.put({ ...o, sent: findings.length });
    await this.c.send(fixRequest(findings));
  }
}

const textOf = (m: ChatMessage): string => m.parts.map((p) => (p.type === 'text' ? p.text : '')).join('\n');
