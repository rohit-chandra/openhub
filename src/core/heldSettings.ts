import type { BaseStore } from './fileState';

const KEY = 'settings.held';
const json = (v: unknown): string => JSON.stringify(v) ?? 'undefined';

/** What VS Code says about a setting (`WorkspaceConfiguration.inspect`). */
export interface Inspected {
  defaultValue?: unknown;
  globalValue?: unknown;
}
export interface SettingsApi {
  inspect(key: string): Inspected | undefined;
  write(key: string, value: unknown): Promise<void>;
}
/** `value` is missing when the setting was reset. `was`: the user's own value then, as JSON. */
interface Held {
  value?: unknown;
  was: string;
}

/**
 * Settings the user changed in a window that does not know them yet.
 *
 * After an update, VS Code's "Restart Extensions" starts the new code, but the window can keep the
 * settings of the version it was opened with. It then refuses to write a newer one ("not a registered
 * configuration") until it is reloaded. Such a choice is kept here: it counts at once, and
 * goes into the user's settings with the first start in a window that knows the setting.
 */
export class HeldSettings {
  constructor(
    private readonly store: BaseStore,
    private readonly api: SettingsApi,
    private readonly log: { info(m: string): void; warn(m: string): void },
  ) {}

  private all(): Record<string, Held> {
    return this.store.get<Record<string, Held>>(KEY) ?? {};
  }

  /** VS Code gives every setting it knows a default, also one that names none. */
  private known(key: string): boolean {
    return this.api.inspect(key)?.defaultValue !== undefined;
  }

  /** The choice kept for this setting, unless the user has written another value into the settings file since. */
  private kept(key: string): Held | undefined {
    const all = this.all(), h = Object.hasOwn(all, key) ? all[key] : undefined;
    return h && json(this.api.inspect(key)?.globalValue) === h.was ? h : undefined;
  }

  get<T>(key: string, fallback: T, read: () => T): T {
    const h = this.kept(key);
    return h ? ((h.value as T | undefined) ?? fallback) : read();
  }

  /** Write a setting. True when it had to be kept here instead: VS Code then tells nobody that it changed. */
  async write(key: string, value: unknown): Promise<boolean> {
    try {
      await this.api.write(key, value);
    } catch (err) {
      // Known, and refused for another reason (a settings file with an error in it): the user has to hear that.
      if (this.known(key)) throw err;
      await this.store.update(KEY, { ...this.all(), [key]: { value, was: json(this.api.inspect(key)?.globalValue) } });
      this.log.info(`Settings: this window does not know ${key} yet (OpenHub was updated while it was open). The choice counts now and is written to the settings after the window reloads.`);
      return true;
    }
    if (Object.hasOwn(this.all(), key)) await this.drop(key);
    return false;
  }

  /** At the start: what this window knows by now goes into the user's settings. */
  async settle(): Promise<void> {
    for (const key of Object.keys(this.all())) {
      if (!this.known(key)) continue;
      const h = this.kept(key);
      try {
        if (h) await this.api.write(key, h.value);
        // Chosen again while this was being written: that one has been written, or is kept anew.
        if (!h || json(this.all()[key]) === json(h)) await this.drop(key);
      } catch (err) {
        this.log.warn(`Settings: ${key} could not be written yet: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private async drop(key: string): Promise<void> {
    const { [key]: _, ...rest } = this.all();
    await this.store.update(KEY, Object.keys(rest).length ? rest : undefined);
  }
}
