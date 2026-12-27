import { beforeEach, describe, expect, it } from 'vitest';
import { HeldSettings, type Inspected } from '../../src/core/heldSettings';

/** VS Code's settings: the user's file, and the settings this window has registered. */
class VsCodeSettings {
  broken = false;
  constructor(
    readonly file: Record<string, unknown>,
    readonly registered: Record<string, unknown>,
  ) {}
  inspect = (key: string): Inspected => ({ defaultValue: this.registered[key], globalValue: this.file[key] });
  read = (key: string): unknown => this.file[key] ?? this.registered[key];
  write = async (key: string, value: unknown): Promise<void> => {
    await Promise.resolve();
    if (this.broken) throw new Error('Unable to write into user settings. Please open the user settings to correct errors/warnings in it and try again.');
    if (!(key in this.registered)) throw new Error(`Unable to write to User Settings because opencodeHub.${key} is not a registered configuration.`);
    if (value === undefined) delete this.file[key];
    else this.file[key] = value;
  };
}

const WEATHER = 'chat.weather', CODEX = 'chat.engineWeather.codex';
const OLD = { 'chat.zoom': 1 }, NEW = { ...OLD, [WEATHER]: 'snow', [CODEX]: 'same' };
let kept: Record<string, unknown>, file: Record<string, unknown>, warned: string[];
const store = {
  get: <T>(k: string) => kept[k] as T | undefined,
  update: async (k: string, v: unknown) => void (v === undefined ? delete kept[k] : (kept[k] = JSON.parse(JSON.stringify(v)))),
};
/** A start of the extension in a window that knows these settings. */
const start = (registered: Record<string, unknown>) => {
  const code = new VsCodeSettings(file, registered);
  const held = new HeldSettings(store, code, { info: () => undefined, warn: (m) => void warned.push(m) });
  return { code, held, read: (key: string, fallback: unknown) => held.get(key, fallback, () => code.read(key) ?? fallback) };
};
beforeEach(() => {
  kept = {};
  file = {};
  warned = [];
});

describe('a setting this window does not know yet', () => {
  it('counts at once, and is in the settings file after the window has reloaded', async () => {
    const before = start(OLD);
    expect(await before.held.write(WEATHER, 'rain')).toBe(true);
    expect(await before.held.write(CODEX, 'windy')).toBe(true);
    expect([before.read(WEATHER, 'snow'), before.read(CODEX, 'same')]).toEqual(['rain', 'windy']);
    expect(file).toEqual({});

    const after = start(NEW);
    expect(after.read(WEATHER, 'snow')).toBe('rain');
    await after.held.settle();
    expect(file).toEqual({ [WEATHER]: 'rain', [CODEX]: 'windy' });
    expect(after.read(WEATHER, 'snow')).toBe('rain');
    expect(kept).toEqual({});
  });

  it('keeps the last choice, and waits as long as the window does not know the setting', async () => {
    const w = start(OLD);
    await w.held.write(WEATHER, 'rain');
    await w.held.write(WEATHER, 'clear');
    const again = start(OLD);
    await again.held.settle();
    expect(again.read(WEATHER, 'snow')).toBe('clear');
    expect(file).toEqual({});
  });

  it('a reset counts too', async () => {
    file[WEATHER] = 'rain';
    const w = start(OLD);
    await w.held.write(WEATHER, undefined);
    expect(w.read(WEATHER, 'snow')).toBe('snow');
    await start(NEW).held.settle();
    expect(file).toEqual({});
    expect(kept).toEqual({});
  });

  it('what the user writes into the settings file afterwards wins', async () => {
    const w = start(OLD);
    await w.held.write(WEATHER, 'rain');
    file[WEATHER] = 'clear';
    expect(w.read(WEATHER, 'snow')).toBe('clear');
    await start(NEW).held.settle();
    expect(file).toEqual({ [WEATHER]: 'clear' });
    expect(kept).toEqual({});
  });

  it('a choice made after the reload is not undone by the one that was kept', async () => {
    await start(OLD).held.write(WEATHER, 'rain');
    const after = start(NEW);
    await Promise.all([after.held.settle(), after.held.write(WEATHER, 'windy')]);
    expect(after.read(WEATHER, 'snow')).toBe('windy');
    expect(file).toEqual({ [WEATHER]: 'windy' });
    expect(kept).toEqual({});
  });
});

describe('a setting this window knows', () => {
  it('is written to the settings file, and nothing is kept', async () => {
    const w = start(NEW);
    expect(await w.held.write(WEATHER, 'rain')).toBe(false);
    expect(file).toEqual({ [WEATHER]: 'rain' });
    expect(kept).toEqual({});
  });

  it('when VS Code refuses for another reason, the user hears it', async () => {
    const w = start(NEW);
    w.code.broken = true;
    await expect(w.held.write(WEATHER, 'rain')).rejects.toThrow('correct errors');
    expect(kept).toEqual({});
  });

  it('a kept choice stays kept when it cannot be written at the start', async () => {
    await start(OLD).held.write(WEATHER, 'rain');
    const after = start(NEW);
    after.code.broken = true;
    await after.held.settle();
    expect(after.read(WEATHER, 'snow')).toBe('rain');
    expect(warned).toHaveLength(1);
    await start(NEW).held.settle();
    expect(file).toEqual({ [WEATHER]: 'rain' });
  });
});
