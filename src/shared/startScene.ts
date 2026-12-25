import { inWinter } from './winter';

/**
 * What the start screen shows: one scene for each day, from the computer's clock and calendar alone
 * (no location, no network). Pure code: the same moment always gives the same scene, so that every
 * window shows the same sky and the tests need neither a mocked random nor a real clock.
 */
export type Weather = 'clear' | 'snow' | 'rain';
/** What he holds while the scene is on. */
export type Hold = 'umbrella' | 'coffee' | 'lantern';
export type TimeOfDay = 'morning' | 'afternoon' | 'evening' | 'owl';

export interface Scene {
  /** The day it belongs to. A day starts at 5 AM, so that a night stays one night. */
  day: string;
  weather: Weather;
  /** Rain with lightning now and then. */
  storm: boolean;
  /** Northern lights: this night only, and never with the moon. */
  aurora: boolean;
}
export interface Greeting {
  text: string;
  time: TimeOfDay;
  night: boolean;
  hold?: Hold;
}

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
/** What the other days are, by chance: snow only while the winter look is on. */
export const ODDS = { snow: 0.6, rain: 0.2 } as const;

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

/** @param winterLook the winter look is on: without it no day has snow */
export function sceneOf(now: number, winterLook = true): Scene {
  const { key, date } = dayOf(now);
  const day = { day: key, storm: false, aurora: false };
  // Noon of that day: a night after the last winter day still belongs to it.
  const winter = winterLook && inWinter(date.getTime() + DAY_MS / 2);
  if (winter && isChristmas(date)) return { ...day, weather: 'snow' };
  const extra = special(date);
  if (extra === 'storm') return { ...day, weather: 'rain', storm: true };
  if (extra === 'aurora') return { ...day, weather: 'clear', aurora: true };
  const r = chance(`sky ${key}`);
  if (r < ODDS.rain) return { ...day, weather: 'rain' };
  return { ...day, weather: winter && r < ODDS.rain + ODDS.snow ? 'snow' : 'clear' };
}

/** Time zones south of the equator, where the seasons and the moon are the other way round. */
export const isSouth = (zone: string): boolean => /^(Australia|Antarctica)\/|Auckland|Johannesburg|Sao_Paulo|Buenos_Aires|Argentina|Santiago|Montevideo|Lima|La_Paz|Harare|Maputo|Fiji/.test(zone);
const zoneNow = (): string => Intl.DateTimeFormat().resolvedOptions().timeZone || '';

/** Sunrise and sunset in hours of the clock, for 40 degrees north (or south): the day of the year decides. */
export function sunTimes(now: number, south = isSouth(zoneNow())): { rise: number; set: number } {
  const d = new Date(now);
  const day = (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 0)) / DAY_MS;
  const tilt = 0.4093 * Math.sin((2 * Math.PI * (day - 81)) / 365);
  const lat = (south ? -40 : 40) * (Math.PI / 180);
  const half = (Math.acos(clamp((-0.0145 - Math.sin(lat) * Math.sin(tilt)) / (Math.cos(lat) * Math.cos(tilt)), -1, 1)) * 12) / Math.PI;
  const offset = (month: number): number => new Date(d.getFullYear(), month, 1).getTimezoneOffset();
  const noon = d.getTimezoneOffset() < Math.max(offset(0), offset(6)) ? 13 : 12; // summer time
  return { rise: noon - half, set: noon + half };
}

/** The moon's age as 0..1: 0 new, 0.25 first quarter, 0.5 full, 0.75 last quarter. */
export const moonPhase = (now: number): number => ((((now - Date.UTC(2000, 0, 6, 18, 14)) / DAY_MS / 29.530588853) % 1) + 1) % 1;

/** Where the sun is: 0 at sunrise, 1 at sunset; and how dark it is, 0..1. */
export function sunAt(now: number, south?: boolean): { f: number; dark: number } {
  const d = new Date(now);
  const { rise, set } = sunTimes(now, south);
  const f = (d.getHours() + d.getMinutes() / 60 - rise) / (set - rise);
  const up = f > -0.07 && f < 1.07;
  return { f, dark: up ? clamp(-Math.sin(Math.PI * f) * 3, 0, 1) : clamp(Math.min(Math.abs(f), Math.abs(f - 1)) * 6, 0, 1) };
}

/** The words in place of the name on the start screen, and what he holds. */
export function greetingOf(now: number, scene: Scene): Greeting {
  const h = new Date(now).getHours();
  const time: TimeOfDay = h >= 22 || h < DAY_STARTS ? 'owl' : h < 12 ? 'morning' : h < 17 ? 'afternoon' : 'evening';
  const night = sunAt(now).dark > 0.4;
  if (scene.weather === 'snow') return { text: night ? 'Snowy night' : 'Snow day!', time, night };
  if (scene.storm) return { text: night ? 'Stormy night' : 'Thunderstorm', time, night, hold: 'umbrella' };
  if (scene.weather === 'rain') return { text: night ? 'Rainy night' : 'Rainy day', time, night, hold: 'umbrella' };
  if (scene.aurora && night) return { text: 'Northern lights tonight', time, night, ...(time === 'owl' ? { hold: 'lantern' as const } : {}) };
  if (time === 'owl') return { text: 'Hello, night owl', time, night, hold: 'lantern' };
  if (time === 'morning') return { text: 'Good morning', time, night, hold: 'coffee' };
  return { text: time === 'afternoon' ? 'Good afternoon' : 'Good evening', time, night };
}
