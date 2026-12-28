import type { KeyValueStore } from '../core/usageLedger';
import { effortLabel, resolveEffort } from '../shared/effort';
import type { LearnAction, LearnState } from '../shared/learning';
import { modelName, newerModel } from '../shared/modelOrder';
import { shortModelName } from '../shared/modelSource';
import type { EngineId, ModelInfo, ModelRef } from '../shared/types';
import type { NoticeMemory } from './noticeMemory';

/** Every project's: the newer models the user was told about and did not want. */
const TOLD_KEY = 'models.told';
export const NEWER_SETTING = 'chat.newerModels';

export interface NewerHost {
  shared: KeyValueStore;
  memory: NoticeMemory;
  config<T>(key: string, fallback: T): T;
  updateConfig(key: string, value: unknown): Promise<void>;
  view(): LearnState;
  show(patch: Partial<LearnState>): void;
  open(): { engine: EngineId; sessionId: string | undefined; info: ModelInfo | undefined; effort: string | undefined };
  models(): readonly ModelInfo[];
  setModel(model: ModelRef): Promise<void>;
  setEffort(effort: string | undefined): Promise<void>;
  notify(text: string): void;
}

const usd = (n: number): string => `$${Number(n.toFixed(3))}`;

/** What changes with the newer model, in a sentence or two: the effort, the price, and whether the account has it. */
export function newerNote(from: ModelInfo, to: ModelInfo, effort: string | undefined): string {
  const out: string[] = [];
  if (effort) out.push(resolveEffort(effort, to) ? `Your ${effortLabel(effort).toLowerCase()} effort stays.` : `It has no ${effortLabel(effort).toLowerCase()} effort and starts at its own default.`);
  const [a, b] = [from.pricing, to.pricing];
  // Copilot bills credits, by its own rates: the model's page has them.
  if (b && !to.credits) {
    const now = `${usd(b.input)} in, ${usd(b.output)} out per million tokens`;
    if (!a) out.push(`Price: ${now}.`);
    else if (a.input === b.input && a.output === b.output) out.push(`Same price: ${now}.`);
    else out.push(`Price: ${now} (${shortModelName(from.name)}: ${usd(a.input)} and ${usd(a.output)}).`);
  }
  if (to.unlisted) out.push('Your account does not list it yet, so it may not answer.');
  return out.join(' ');
}

/** Tells the user, once for each, that a newer version of the model they use is out. Nothing switches without their click. */
export class NewerModels {
  private back: { model: ModelRef; key: string } | undefined;

  constructor(private readonly c: NewerHost) {}

  private told(): string[] {
    const v = this.c.shared.get<string[]>(TOLD_KEY);
    return Array.isArray(v) ? v : [];
  }
  private async tell(key: string): Promise<void> {
    await this.c.shared.update(TOLD_KEY, [...new Set([...this.told(), key])].slice(-200));
  }

  private find(): { from: ModelInfo; to: ModelInfo; key: string } | undefined {
    const { info } = this.c.open();
    const to = info && newerModel(info, this.c.models());
    return to && { from: info, to, key: modelName(to) };
  }

  /** The list of models or the chosen one changed. */
  check(): void {
    const { engine, effort } = this.c.open();
    const was = this.c.view().newer;
    const f = this.c.config(NEWER_SETTING, true) ? this.find() : undefined;
    const newer = f && !this.told().includes(f.key) && !this.c.memory.closed(`newer:${f.key}`) ? { engine, key: f.key, from: shortModelName(f.from.name), to: shortModelName(f.to.name), note: newerNote(f.from, f.to, effort) } : undefined;
    if (JSON.stringify(was) !== JSON.stringify(newer)) this.c.show({ newer });
  }

  /** The user picked a model from the list, with the newer one in it: that was their answer. */
  async picked(): Promise<void> {
    this.back = undefined;
    if (this.c.view().moved) this.c.show({ moved: undefined });
    const f = this.find();
    if (f) await this.tell(f.key);
    this.check();
  }

  async handle(a: LearnAction): Promise<void> {
    const v = this.c.view().newer;
    switch (a.kind) {
      case 'newerSwitch': {
        const f = this.find();
        // The list changed under the card.
        if (!f || f.key !== v?.key) return this.check();
        const { engine, sessionId, effort } = this.c.open();
        await this.c.setModel({ providerId: f.to.providerId, modelId: f.to.modelId });
        const keep = resolveEffort(effort, f.to);
        if (keep) await this.c.setEffort(keep);
        this.back = { model: { providerId: f.from.providerId, modelId: f.from.modelId }, key: f.key };
        const level = this.c.open().effort;
        return this.c.show({ newer: undefined, moved: { engine, sessionId, from: v.from, text: `${v.to} from now on${level ? `, ${effortLabel(level).toLowerCase()} effort` : ''}` } });
      }
      case 'newerBack': {
        const { back } = this;
        this.back = undefined;
        this.c.show({ moved: undefined });
        if (!back) return;
        await this.tell(back.key);
        return this.c.setModel(back.model);
      }
      case 'newerKeep':
        if (v) await this.tell(v.key);
        return this.check();
      case 'newerLater':
        if (v) this.c.memory.close(`newer:${v.key}`);
        return this.check();
      case 'newerNever':
        await this.c.updateConfig(NEWER_SETTING, false);
        this.c.show({ newer: undefined });
        return this.c.notify('OpenHub no longer tells you about newer models. The setting opencodeHub.chat.newerModels turns it back on.');
    }
  }
}
