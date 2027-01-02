import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { newId } from '../core/ids';
import { backupTarget } from '../shared/backup';
import type { BackupCard, BackupTarget } from '../shared/backup';
import { stoppedBy } from '../shared/limits';
import { billingKind } from '../shared/spend';
import { ENGINE_LABELS } from '../shared/types';
import type { Attachment, ChatMessage, EngineId, ModelRef, PromptInput } from '../shared/types';
import type { PickItem } from './controller';

/** A limit resets on the minute at best: send a little after it. */
const AFTER_RESET_MS = 60_000;

export interface BackupHost {
  log: Logger;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  engines: Map<EngineId, Engine>;
  open(): { engine: EngineId; sessionId: string | undefined; busy: boolean; model: ModelRef | undefined; messages: readonly ChatMessage[] };
  providerName(engine: EngineId, model: ModelRef | undefined): string;
  show(backup: { target: BackupTarget | undefined; cards: BackupCard[] }): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
  pick<T>(items: PickItem<T>[], options: { title: string; placeholder?: string }): Promise<T | undefined>;
  /** The model picker of "Compare with…": any model of any engine. */
  pickModel(title: string): Promise<BackupTarget | undefined>;
  /** Start an engine when it is not running; false when it cannot start. */
  startEngine(engine: EngineId): Promise<boolean>;
  /** Stop the running reply (opencode goes on trying after a limit) and wait until it has ended. */
  stop(): Promise<void>;
  /** A new chat on another model with a condensed copy of this one, without the message `omit`. */
  continueElsewhere(target: BackupTarget, from: { engine: EngineId; sessionId: string; omit: string | undefined }): Promise<void>;
  send(text: string, attachments: Attachment[]): Promise<void>;
  /** Send later, in the open chat. */
  sendAt(text: string, attachments: Attachment[], at: number): Promise<void>;
  /** Queued messages of a chat wait for the user, or go out after the reset. */
  holdQueue(why: string): void;
  releaseQueue(why: string, at: number): void;
  openSession(engine: EngineId, sessionId: string): Promise<void>;
}

const HELD = 'The limit was reached before it could be sent.';

/**
 * "Carry on when a plan runs out": when a reply ends on a plan limit or a provider outage, a card
 * offers the backup model (`opencodeHub.backup.model`) or to wait for the reset. Nothing moves
 * without a click, and the card says how the backup is billed first.
 */
export class Backup {
  private cards: BackupCard[] = [];
  /** The message of each chat that was sent last, as it was sent. Only in memory: it may hold what the user chose to send. */
  private last = new Map<string, PromptInput>();

  constructor(private readonly c: BackupHost) {}

  get target(): BackupTarget | undefined {
    return backupTarget(this.c.config<unknown>('backup.model', {}), [...this.c.engines.keys()]);
  }

  publish(): void {
    this.c.show({ target: this.target, cards: this.cards });
  }

  private put(card: BackupCard): void {
    // One card per chat.
    this.cards = [...this.cards.filter((x) => x.id !== card.id && !(x.engine === card.engine && x.sessionId === card.sessionId)), card].slice(-20);
    this.publish();
  }

  private update(id: string, patch: Partial<BackupCard>): BackupCard | undefined {
    const card = this.cards.find((x) => x.id === id);
    if (!card) return undefined;
    const next = { ...card, ...patch };
    this.cards = this.cards.map((x) => (x.id === id ? next : x));
    this.publish();
    return next;
  }

  sent(engine: EngineId, sessionId: string, input: PromptInput): void {
    this.last.set(`${engine}|${sessionId}`, input);
    // A new message: what an earlier one ran into is over.
    if (this.cards.some((x) => x.engine === engine && x.sessionId === sessionId && x.status !== 'moved')) {
      this.cards = this.cards.filter((x) => x.engine !== engine || x.sessionId !== sessionId || x.status === 'moved');
      this.publish();
    }
  }

  lastSent(engine: EngineId, sessionId: string): PromptInput | undefined {
    return this.last.get(`${engine}|${sessionId}`);
  }

  /** The reply came after all (the engine tried again): there is nothing to offer. */
  succeeded(engine: EngineId, sessionId: string): void {
    const left = this.cards.filter((x) => x.engine !== engine || x.sessionId !== sessionId || x.status !== 'offer');
    if (left.length === this.cards.length) return;
    this.cards = left;
    this.publish();
  }

  /** The open chat's reply failed, or its engine says that it tries again after `error`. */
  failed(engine: EngineId, sessionId: string, error: string | undefined, retrying = false): void {
    const stopped = stoppedBy(error);
    // An engine that tries again gets over an outage by itself; a used-up plan it does not.
    if (!stopped || (retrying && !(stopped.kind === 'limit' && /usage|plan|quota|week|month|session|credit/i.test(error ?? '')))) return;
    const shown = this.cards.find((x) => x.engine === engine && x.sessionId === sessionId);
    if (shown && shown.status !== 'moved') return;
    const { model } = this.c.open();
    const set = this.target;
    const target = set && !(set.engine === engine && set.model.providerId === model?.providerId && set.model.modelId === model?.modelId) ? set : undefined;
    const who = engine === 'claude-code' ? 'Claude' : engine === 'codex' ? 'ChatGPT' : engine === 'grok' ? 'Grok' : engine === 'vscode-lm' ? 'Copilot' : this.c.providerName(engine, model);
    const plan = engine === 'vscode-lm' || ((engine === 'claude-code' || engine === 'codex' || engine === 'grok') && this.c.engines.get(engine)?.account?.mode() !== 'apiKey');
    const title = stopped.kind === 'limit' ? `${who} ${plan ? 'plan ' : ''}limit reached` : `${who} is having problems right now`;
    const card: BackupCard = { id: newId('bak'), engine, sessionId, kind: stopped.kind, title, status: 'offer', resetAt: stopped.resetAt, target, ...(target ? { billing: 'checking' as const } : {}) };
    this.put(card);
    if (stopped.kind === 'limit') this.c.holdQueue(HELD);
    if (target) void this.billing(card.id, target);
  }

  /** Ask the backup's engine how it is paid for. It is started for that; no message is sent to it. */
  private async billing(id: string, target: BackupTarget): Promise<void> {
    let billing: BackupCard['billing'] = 'unknown';
    try {
      if (target.engine === 'vscode-lm') billing = 'requests';
      else if (target.engine === 'direct') billing = 'billed';
      else if (await this.c.startEngine(target.engine)) {
        const engine = this.c.engines.get(target.engine)!;
        if (engine.account) {
          const st = await engine.account.status();
          if (st.signedIn !== false && (st.billing || st.signedIn)) billing = billingKind(target.engine, target.model.providerId, { apiKeyBilling: (st.billing ?? st.mode) === 'apiKey' });
        } else {
          const provider = (await engine.listProviders()).find((p) => p.id === target.model.providerId);
          if (provider?.signIn) billing = billingKind(target.engine, provider.id, { signIn: provider.signIn });
        }
      }
    } catch (err) {
      this.c.log.debug(`Backup model: ${errorMessage(err)}`);
    }
    this.update(id, { billing });
  }

  /** "Backup model" in the / menu, and "Choose a backup model" on the card. */
  async choose(): Promise<void> {
    const now = this.target;
    if (now) {
      const next = await this.c.pick<'change' | 'off'>([{ label: 'Choose another model', value: 'change' }, { label: 'No backup model', description: 'Do not offer one', value: 'off' }], { title: `OpenHub: Backup model (now ${now.name} on ${ENGINE_LABELS[now.engine]})` });
      if (!next) return;
      if (next === 'off') {
        await this.c.updateConfig('backup.model', {});
        return this.publish();
      }
    }
    const t = await this.c.pickModel('Backup model, offered when a plan runs out');
    if (!t) return;
    await this.c.updateConfig('backup.model', { engine: t.engine, provider: t.model.providerId, model: t.model.modelId, name: t.name });
    const target: BackupTarget = { engine: t.engine, model: t.model, name: t.name };
    // A card that is waiting for a choice gets it.
    const open = this.c.open();
    this.cards = this.cards.map((x) => (x.status === 'offer' && !(x.engine === target.engine && x.engine === open.engine && open.model?.modelId === target.model.modelId && open.model.providerId === target.model.providerId) ? { ...x, target, billing: 'checking' } : x));
    this.publish();
    for (const x of this.cards) if (x.billing === 'checking') void this.billing(x.id, target);
    this.c.notify('info', `Backup model: ${t.name} on ${ENGINE_LABELS[t.engine]}. OpenHub asks before it uses it.`);
  }

  private openCard(id: string): BackupCard | undefined {
    const card = this.cards.find((x) => x.id === id);
    const open = this.c.open();
    return card && card.engine === open.engine && card.sessionId === open.sessionId ? card : undefined;
  }

  /** The message that did not get its reply: as it was sent, or (after a reload) its text from the chat. */
  private unanswered(card: BackupCard): { id: string | undefined; text: string; attachments: Attachment[] } | undefined {
    const user = [...this.c.open().messages].reverse().find((m) => m.role === 'user' && !m.id.startsWith('local_') && !m.steered);
    const sent = this.last.get(`${card.engine}|${card.sessionId}`);
    const text = sent?.text ?? user?.parts.map((p) => (p.type === 'text' ? p.text : '')).join('').trim() ?? '';
    return text || sent?.attachments.length ? { id: user?.id, text, attachments: sent?.attachments ?? [] } : undefined;
  }

  async continue(id: string): Promise<void> {
    const card = this.openCard(id);
    if (!card?.target || card.status !== 'offer') return;
    const target = card.target;
    const message = this.unanswered(card);
    if (!message) return this.c.notify('warn', 'There is no message to send again.');
    this.update(id, { status: 'moving' });
    const back = (why: string) => {
      this.update(id, { status: 'offer' });
      this.c.notify('warn', why);
    };
    try {
      // Checked before anything moves, so a backup that does not work leaves the chat as it is.
      if (!(await this.c.startEngine(target.engine))) return back(`${ENGINE_LABELS[target.engine]} could not start: ${this.c.engines.get(target.engine)?.status().detail ?? 'no reason given'}. Your chat is as it was.`);
      const account = this.c.engines.get(target.engine)?.account;
      if (account && (await account.status()).signedIn === false) return back(`Sign in to ${ENGINE_LABELS[target.engine]} first, then try again. Your chat is as it was.`);
      if (this.c.open().busy) await this.c.stop();
      if (!this.openCard(id)) return void this.update(id, { status: 'offer' });
      await this.c.continueElsewhere(target, { engine: card.engine, sessionId: card.sessionId, omit: message.id });
      const from = { engine: card.engine, sessionId: card.sessionId, name: card.engine === 'claude-code' ? 'Claude' : ENGINE_LABELS[card.engine] };
      this.cards = this.cards.filter((x) => x.id !== id);
      await this.c.send(message.text, message.attachments);
      const open = this.c.open();
      if (open.sessionId) this.put({ ...card, id: newId('bak'), engine: open.engine, sessionId: open.sessionId, status: 'moved', title: `Continuing with ${target.name} on ${ENGINE_LABELS[target.engine]}`, from });
      else this.publish();
    } catch (err) {
      back(`Could not continue with ${target.name}: ${errorMessage(err)}`);
    }
  }

  async wait(id: string): Promise<void> {
    const card = this.openCard(id);
    if (!card?.resetAt || card.status !== 'offer') return;
    const message = this.unanswered(card);
    if (!message) return this.c.notify('warn', 'There is no message to send again.');
    if (this.c.open().busy) await this.c.stop();
    const at = Math.max(Date.now(), card.resetAt) + AFTER_RESET_MS;
    await this.c.sendAt(message.text, message.attachments, at);
    this.c.releaseQueue(HELD, at + 1);
    this.update(id, { status: 'waiting' });
  }

  async backTo(id: string): Promise<void> {
    const card = this.openCard(id);
    if (card?.from) await this.c.openSession(card.from.engine, card.from.sessionId);
  }

  dismiss(id: string): void {
    this.cards = this.cards.filter((x) => x.id !== id);
    this.publish();
  }
}
