import { firstNameOf, typedName } from '../shared/yourName';
import type { YourNameView } from '../shared/yourName';

const KEY = 'yourName';
/** What the user answered: a name, `''` for none, or nothing in it when the question was closed. */
interface Answer {
  name?: string;
}

interface Store {
  get<T>(key: string): T | undefined;
  update(key: string, value: unknown): unknown;
}

/**
 * The name in the start screen's greeting. The user is asked once; without an answer it is the name
 * of the account an engine is signed in with, then git's. It stays in VS Code's own storage on this
 * computer: it is no setting, so that no agent reads it among them, and nothing puts it in a prompt.
 */
export class YourName {
  private found: string | undefined;
  private looked = false;

  /** @param sources where to look, the best first */
  constructor(private readonly store: Store, private readonly sources: () => (() => Promise<string | undefined>)[], private readonly changed: () => void) {}

  private answer(): Answer | undefined {
    return this.store.get<Answer>(KEY);
  }

  view(): YourNameView {
    const a = this.answer();
    const name = a?.name ?? this.found;
    return { ...(name ? { name } : {}), ask: !a };
  }

  /** Looks for a name, once, unless the user gave one. */
  look(): Promise<void> {
    if (this.answer()?.name !== undefined || this.looked) return Promise.resolve();
    return this.search();
  }

  private async search(): Promise<void> {
    this.looked = true;
    let name: string | undefined;
    for (const source of this.sources()) {
      name = firstNameOf(await source().catch(() => undefined));
      if (name) break;
    }
    if (name === this.found) return;
    this.found = name;
    this.changed();
  }

  /** A name, or `''` for a greeting without one. */
  async save(name: unknown): Promise<void> {
    await this.store.update(KEY, { name: typedName(name) } satisfies Answer);
    this.changed();
  }

  /** Closed without an answer: not asked again. */
  async skip(): Promise<void> {
    if (this.answer()) return;
    await this.store.update(KEY, {} satisfies Answer);
    this.changed();
  }
}
