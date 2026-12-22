import type { Engine, Logger } from '../core/engine';
import { errorMessage } from '../core/engine';
import { KEEP_ON_KEY, SEEN_REPLIES, cacheLooksOff, cacheOffKey } from '../shared/promptCache';
import type { AdviceAction, AdviceView, CacheOffCard } from '../shared/promptCache';
import { ENGINE_LABELS } from '../shared/types';
import type { AuthStatus, ChatMessage, ModelInfo } from '../shared/types';

const KEEP_KEY = 'promptCaching.keepOff';
const SNOOZE_KEY = 'signIn.snoozedUntil';
const DAY = 86_400_000;

export interface AdviceHost {
  log: Logger;
  state: { get<T>(key: string): T | undefined; update(key: string, value: unknown): unknown };
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  open(): { engine: Engine; model: ModelInfo | undefined; auth: AuthStatus | undefined; messages: readonly ChatMessage[] };
  /** The list of engines where caching stays on has changed. */
  changed(): void;
  view(): AdviceView;
  set(patch: Partial<AdviceView>): void;
  notify(level: 'info' | 'warn' | 'error', text: string): void;
}

/**
 * Notices about the setup: prompt caching that is switched off, or looks off in what was billed (it
 * is on by default with every engine, so nothing is shown while it works), and "Remind me
 * tomorrow" for a sign-in that ends soon.
 */
export class Advice {
  /** Closed with ✕: gone until VS Code starts again. "Keep it off" is remembered. */
  private closed = new Set<string>();
  private run = 0;

  constructor(private readonly c: AdviceHost) {}

  initial(): AdviceView {
    return { cacheOff: undefined, signInSnoozedUntil: this.c.state.get<number>(SNOOZE_KEY) };
  }

  /** Another engine, model or setting: look again. */
  async refresh(): Promise<void> {
    const run = ++this.run;
    const { engine, model, auth, messages } = this.c.open();
    let card: CacheOffCard | undefined;
    if (model) {
      const p = model.pricing;
      const off = await engine.promptCacheOff?.(model).catch((err) => (this.c.log.debug(`Prompt caching: ${errorMessage(err)}`), undefined));
      const seen = !off && !!p?.cacheRead && p.cacheRead < p.input && cacheLooksOff(messages, model);
      if (off || seen) {
        const plan = engine.id === 'claude-code' && engine.account?.mode() !== 'apiKey' && auth?.billing !== 'apiKey';
        card = { ...(off ?? { names: [], where: model.providerId, seen: SEEN_REPLIES }), engine: engine.id, model: model.name, plan, ...(p?.cacheRead ? { price: { input: p.input, cacheRead: p.cacheRead } } : {}) };
      }
    }
    if (run !== this.run) return;
    if (card && (this.closed.has(cacheOffKey(card)) || (this.c.state.get<string[]>(KEEP_KEY) ?? []).includes(cacheOffKey(card)))) card = undefined;
    if (JSON.stringify(card) !== JSON.stringify(this.c.view().cacheOff)) this.c.set({ cacheOff: card });
  }

  async handle(action: AdviceAction): Promise<void> {
    if (action === 'signInLater') {
      const until = Date.now() + DAY;
      await this.c.state.update(SNOOZE_KEY, until);
      return this.c.set({ signInSnoozedUntil: until });
    }
    const card = this.c.view().cacheOff;
    if (!card) return;
    if (action === 'cacheOn') {
      if (!card.keepOn) return;
      try {
        const list = this.c.config<string[]>(KEEP_ON_KEY, []);
        await this.c.updateConfig(KEEP_ON_KEY, [...new Set([...(Array.isArray(list) ? list : []), card.keepOn])]);
      } catch (err) {
        return this.c.notify('error', `Could not save the setting: ${errorMessage(err)}`);
      }
      this.c.set({ cacheOff: undefined });
      this.c.changed();
      return this.c.notify('info', `Prompt caching is on for ${ENGINE_LABELS[card.engine]} from your next message (setting opencodeHub.${KEEP_ON_KEY}).`);
    }
    this.closed.add(cacheOffKey(card));
    if (action === 'cacheKeep') await this.c.state.update(KEEP_KEY, [...new Set([...(this.c.state.get<string[]>(KEEP_KEY) ?? []), cacheOffKey(card)])]);
    this.c.set({ cacheOff: undefined });
  }
}
