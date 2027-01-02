import type { EngineId } from './types';
import { inWinter } from './winter';
import { withName } from './yourName';

/**
 * What the start screen shows: the weather the user picked, for all engines or for one, or with Random
 * one scene for each day; sun, moon and greeting from the computer's clock and calendar alone (no
 * location, no network). Pure code: the same moment always gives the same scene, so that every
 * window shows the same sky and the tests need neither a mocked random nor a real clock.
 */
export type Weather = 'clear' | 'snow' | 'rain' | 'wind';
/** What he holds while the scene is on. */
export type Hold = 'umbrella' | 'coffee' | 'lantern';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'owl';

export interface Scene {
  /** The day it belongs to. A day starts at 5 AM, so that a night stays one night. */
  day: string;
  weather: Weather;
  /** Rain with lightning now and then. */
  storm: boolean;
  /** Northern lights, never with the moon: after dark, or at any hour when the user picked them. */
  aurora: boolean;
  /** Chosen by the user, not drawn for the day: the greeting then follows the clock. */
  picked?: boolean;
}
export interface Greeting {
  text: string;
  time: TimeOfDay;
  night: boolean;
  hold?: Hold;
}

/** The weather a user can pick (`opencodeHub.chat.weather`), in the order of the menu. */
export const WEATHERS = ['snow', 'northern-lights', 'windy', 'rain', 'thunderstorm', 'clear'] as const;
export type WeatherPick = (typeof WEATHERS)[number];
export const WEATHER_LABELS: Record<WeatherPick, string> = { snow: 'Snow', 'northern-lights': 'Northern lights', windy: 'Windy', rain: 'Rain', thunderstorm: 'Thunderstorm', clear: 'Clear sky' };
export interface WeatherSetting {
  all: WeatherPick;
  /** Engines with a weather of their own; the others follow `all`. */
  engines: Partial<Record<EngineId, WeatherPick>>;
  /** Another one each day instead of the picks, which are kept. */
  random: boolean;
}
export const DEFAULT_WEATHER: WeatherSetting = { all: 'snow', engines: {}, random: false };
/** The setting of each engine, `opencodeHub.chat.engineWeather.<key>`: a pick, or `same`. */
export const ENGINE_WEATHER_KEYS: Record<EngineId, string> = { opencode: 'opencode', direct: 'direct', 'claude-code': 'claudeCode', codex: 'codex', grok: 'grok', 'vscode-lm': 'copilot' };
export const isWeather = (v: unknown): v is WeatherPick => typeof v === 'string' && (WEATHERS as readonly string[]).includes(v);
export const weatherFor = (w: WeatherSetting, engine: EngineId): WeatherPick => w.engines[engine] ?? w.all;

const DAY_MS = 86_400_000;
const DAY_STARTS = 5;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** 0..1 from a text, spread evenly (FNV-1a with a final mix). */
function chance(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  return ((h ^ (h >>> 15)) >>> 0) / 2 ** 32;
}

/** In every week, Monday to Sunday: this many days with a storm, and this many other nights with northern lights. */
export const EACH_WEEK = { storm: 2, aurora: 2 } as const;
/** What the other days are, by chance: snow only on the days of `winter.ts`. */
export const ODDS = { snow: 0.5, rain: 0.2, wind: 0.15 } as const;

function dayOf(now: number): { key: string; date: Date } {
  const d = new Date(now);
  const date = new Date(d.getFullYear(), d.getMonth(), d.getDate() - (d.getHours() < DAY_STARTS ? 1 : 0));
  return { date, key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}` };
}

const isChristmas = (d: Date): boolean => d.getMonth() === 11 && (d.getDate() === 24 || d.getDate() === 25);

/** The week's storms and northern lights: its days in an order drawn for that week, the first ones taken. */
function special(date: Date): 'storm' | 'aurora' | undefined {
  // Monday, January 5, 1970 began a week. Counted in calendar days, so that a change of the clock moves nothing.
  const days = Math.round((Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) - Date.UTC(1970, 0, 5)) / DAY_MS);
  const week = Math.floor(days / 7), mine = days - week * 7;
  const free = [0, 1, 2, 3, 4, 5, 6].filter((i) => !isChristmas(new Date(date.getFullYear(), date.getMonth(), date.getDate() - mine + i)));
  const drawn = free.map((i) => ({ i, r: chance(`week ${week} day ${i}`) })).sort((x, y) => x.r - y.r);
  const at = drawn.findIndex((x) => x.i === mine);
  if (at < 0) return undefined;
  return at < EACH_WEEK.storm ? 'storm' : at < EACH_WEEK.storm + EACH_WEEK.aurora ? 'aurora' : undefined;
}

/** The scene drawn for a day, for Random. */
export function sceneOf(now: number): Scene {
  const { key, date } = dayOf(now);
  const day = { day: key, storm: false, aurora: false };
  // Noon of that day: a night after the last winter day still belongs to it.
  const winter = inWinter(date.getTime() + DAY_MS / 2);
  if (winter && isChristmas(date)) return { ...day, weather: 'snow' };
  const extra = special(date);
  if (extra === 'storm') return { ...day, weather: 'rain', storm: true };
  if (extra === 'aurora') return { ...day, weather: 'clear', aurora: true };
  const r = chance(`sky ${key}`);
  if (r < ODDS.rain) return { ...day, weather: 'rain' };
  if (r < ODDS.rain + ODDS.wind) return { ...day, weather: 'wind' };
  return { ...day, weather: winter && r < ODDS.rain + ODDS.wind + ODDS.snow ? 'snow' : 'clear' };
}

/**
 * The weather to start with after the update to v0.53.0, for someone who had switched the winter look
 * off: until then that was how to have no snow. Undefined: nothing to keep.
 */
export const keepsSnowAway = (winterLook: unknown, weather: unknown): WeatherPick | undefined => (winterLook === false && weather === undefined ? 'clear' : undefined);

/** The scene for this engine: what the user picked, or the day's own when random is on. */
export function sceneFor(now: number, w: WeatherSetting, engine: EngineId): Scene {
  if (w.random) return sceneOf(now);
  const pick = weatherFor(w, engine), storm = pick === 'thunderstorm', aurora = pick === 'northern-lights';
  return { day: dayOf(now).key, weather: storm ? 'rain' : aurora ? 'clear' : pick === 'windy' ? 'wind' : pick, storm, aurora, picked: true };
}

/** Time zones south of the equator, where the seasons and the moon are the other way round. */
export const isSouth = (zone: string): boolean => /^(Australia|Antarctica)\/|Auckland|Johannesburg|Sao_Paulo|Buenos_Aires|Argentina|Santiago|Montevideo|Lima|La_Paz|Harare|Maputo|Fiji/.test(zone);

/**
 * The sun's day in hours of the clock, the same all year, so that it goes with the greeting: up early
 * in the morning, at the top at noon, down in the evening.
 */
export const SUN = { rise: 5.5, set: 18.5 } as const;

/**
 * The moon's age as 0..1: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. Worked out from the
 * computer's clock alone (J. Meeus, Astronomical Algorithms, chapter 48): the mean angle between moon
 * and sun, and the six largest corrections for their uneven orbits.
 */
export function moonPhase(now: number): number {
  const T = (now / DAY_MS + 2440587.5 - 2451545) / 36525, sin = (deg: number): number => Math.sin((deg * Math.PI) / 180);
  const D = 297.8501921 + 445267.1114034 * T - 0.0018819 * T * T, sun = 357.5291092 + 35999.0502909 * T, moon = 134.9633964 + 477198.8675055 * T + 0.0087414 * T * T;
  const angle = D + 6.289 * sin(moon) - 2.1 * sin(sun) + 1.274 * sin(2 * D - moon) + 0.658 * sin(2 * D) + 0.214 * sin(2 * moon) + 0.11 * sin(D);
  return (((angle / 360) % 1) + 1) % 1;
}

/** Where the sun is: 0 at sunrise, 1 at sunset; and how dark it is, 0..1. */
export function sunAt(now: number): { f: number; dark: number } {
  const d = new Date(now);
  const { rise, set } = SUN;
  const f = (d.getHours() + d.getMinutes() / 60 - rise) / (set - rise);
  const up = f > -0.07 && f < 1.07;
  return { f, dark: up ? clamp(-Math.sin(Math.PI * f) * 3, 0, 1) : clamp(Math.min(Math.abs(f), Math.abs(f - 1)) * 9.35, 0, 1) };
}

/** January 1 to 8, 2027, by the computer's clock: the start screen wishes a happy new year. */
export const inNewYear = (now: number): boolean => now >= new Date(2027, 0, 1).getTime() && now < new Date(2027, 0, 9).getTime();

/** The words in place of OpenHub's name on the start screen, with the user's (`name`) in them, and what he holds. */
export function greetingOf(now: number, scene: Scene, name?: string): Greeting {
  const greeting = ofTheDay(now, scene);
  return { ...greeting, text: withName(inNewYear(now) ? 'Happy New Year!' : greeting.text, name) };
}
function ofTheDay(now: number, scene: Scene): Greeting {
  const h = new Date(now).getHours();
  const time: TimeOfDay = h >= 22 || h < DAY_STARTS ? 'owl' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  const night = sunAt(now).dark > 0.4;
  if (scene.picked) {
    const text = time === 'owl' ? 'Hello, night owl' : `Good ${time}`;
    // In the wind his hands are free.
    const hold: Hold | undefined = scene.weather === 'rain' ? 'umbrella' : scene.weather === 'wind' ? undefined : time === 'owl' ? 'lantern' : time === 'morning' ? 'coffee' : undefined;
    return { text, time, night, ...(hold ? { hold } : {}) };
  }
  if (scene.weather === 'wind') return { text: night ? 'Windy night' : 'Windy day', time, night };
  if (scene.weather === 'snow') return { text: night ? 'Snowy night' : 'Snow day!', time, night };
  if (scene.storm) return { text: night ? 'Stormy night' : 'Thunderstorm', time, night, hold: 'umbrella' };
  if (scene.weather === 'rain') return { text: night ? 'Rainy night' : 'Rainy day', time, night, hold: 'umbrella' };
  if (scene.aurora && night) return { text: 'Northern lights tonight', time, night, ...(time === 'owl' ? { hold: 'lantern' as const } : {}) };
  if (time === 'owl') return { text: 'Hello, night owl', time, night, hold: 'lantern' };
  if (time === 'morning') return { text: 'Good morning', time, night, hold: 'coffee' };
  return { text: time === 'afternoon' ? 'Good afternoon' : 'Good evening', time, night };
}
