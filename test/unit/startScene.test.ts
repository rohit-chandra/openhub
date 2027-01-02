import { describe, expect, it } from 'vitest';
import { DEFAULT_WEATHER, EACH_WEEK, ENGINE_WEATHER_KEYS, SUN, WEATHERS, greetingOf, inNewYear, isSouth, isWeather, keepsSnowAway, moonPhase, sceneFor, sceneOf, sunAt, weatherFor } from '../../src/shared/startScene';
import type { Scene, WeatherSetting } from '../../src/shared/startScene';
import { LIGHT, MS } from '../../webview/src/start/storm';
import { Pace } from '../../webview/src/start/pace';
import { COL, PEAK, Pile, corner } from '../../webview/src/start/pile';
import { GAP_MS, LINES, PER_DAY, Remarks } from '../../webview/src/start/remarks';
import type { RemarkKind, RemarkState } from '../../webview/src/start/remarks';
import { pathOf } from '../../webview/src/start/stars';

const at = (y: number, m: number, d: number, h = 12, min = 0) => new Date(y, m - 1, d, h, min).getTime();
/** The same row of numbers every time. */
const seeded = (seed = 7) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const scene = (over: Partial<Scene> = {}): Scene => ({ day: '2027-04-01', weather: 'clear', storm: false, aurora: false, ...over });

describe('the scene of the day', () => {
  it('has two storms and two nights with northern lights in every week, on days that differ from week to week', () => {
    const patterns = new Set<string>();
    for (let week = 0; week < 156; week++) {
      const days = Array.from({ length: 7 }, (_, i) => sceneOf(at(2027, 1, 4 + week * 7 + i))); // January 4, 2027 is a Monday
      expect(days.filter((d) => d.storm)).toHaveLength(EACH_WEEK.storm);
      expect(days.filter((d) => d.aurora)).toHaveLength(EACH_WEEK.aurora);
      expect(days.some((d) => d.storm && d.aurora)).toBe(false);
      patterns.add(days.map((d) => (d.storm ? 's' : d.aurora ? 'a' : '-')).join(''));
    }
    expect(EACH_WEEK).toEqual({ storm: 2, aurora: 2 });
    expect(patterns.size).toBeGreaterThan(60);
  });

  it('keeps them in the week of Christmas, which has snow', () => {
    const days = Array.from({ length: 7 }, (_, i) => sceneOf(at(2026, 12, 21 + i)));
    expect(days.slice(3, 5).map((d) => d.weather)).toEqual(['snow', 'snow']);
    expect([days.filter((d) => d.storm).length, days.filter((d) => d.aurora).length]).toEqual([2, 2]);
  });

  it('is one scene from 5 AM to 5 AM, so a night stays one night', () => {
    for (let d = 1; d <= 60; d++) {
      const noon = sceneOf(at(2027, 1, d));
      for (const h of [5, 9, 17, 23]) expect(sceneOf(at(2027, 1, d, h))).toEqual(noon);
      expect(sceneOf(at(2027, 1, d + 1, 4, 59))).toEqual(noon);
      expect(sceneOf(at(2027, 1, d + 1, 5)).day).not.toBe(noon.day);
    }
  });

  it('snows only in winter, blows on some days, and northern lights never come with rain or snow', () => {
    let snow = 0, wind = 0;
    for (let d = 0; d < 500; d++) {
      const now = at(2026, 12, 1 + d);
      const s = sceneOf(now);
      if (s.weather === 'snow') {
        snow++;
        expect(now >= at(2026, 12, 15, 0) && now < at(2027, 3, 1, 0)).toBe(true);
      }
      if (s.aurora) expect(s.weather).toBe('clear');
      if (s.storm) expect(s.weather).toBe('rain');
      if (s.weather === 'wind') wind++;
    }
    expect(snow).toBeGreaterThan(10);
    expect(wind).toBeGreaterThan(15);
  });

  it('greets by the hour and the sky, and gives him what goes with it', () => {
    const say = (h: number, over: Partial<Scene> = {}) => greetingOf(at(2027, 4, 1, h), scene(over));
    expect([5, 11, 12, 16, 17, 21, 22, 4].map((h) => say(h).text)).toEqual(['Good morning', 'Good morning', 'Good afternoon', 'Good afternoon', 'Good evening', 'Good evening', 'Hello, night owl', 'Hello, night owl']);
    expect([say(9).hold, say(14).hold, say(23).hold]).toEqual(['coffee', undefined, 'lantern']);
    expect(say(14, { weather: 'rain' })).toMatchObject({ text: 'Rainy day', hold: 'umbrella' });
    expect(say(23, { weather: 'rain', storm: true })).toMatchObject({ text: 'Stormy night', hold: 'umbrella' });
    expect(say(14, { weather: 'snow' }).text).toBe('Snow day!');
    // Northern lights wait for the dark.
    expect([say(14, { aurora: true }).text, say(21, { aurora: true }).text]).toEqual(['Good afternoon', 'Northern lights tonight']);
  });

  it('has the sun up early, at the top at noon and down in the evening, all year, by the clock of the computer', () => {
    const f = (h: number, min = 0, month = 4) => sunAt(at(2027, month, 1, h, min)).f;
    expect(SUN).toEqual({ rise: 5.5, set: 18.5 });
    for (const month of [1, 4, 7, 10]) expect([f(5, 30, month), f(12, 0, month), f(18, 30, month)]).toEqual([0, 0.5, 1]);
    // It is still up when "Good evening" begins, and dark when the night owl is greeted.
    expect(f(17)).toBeGreaterThan(0.8);
    expect(f(17)).toBeLessThan(1);
    expect([sunAt(at(2027, 4, 1, 12)).dark, sunAt(at(2027, 4, 1, 22)).dark, sunAt(at(2027, 4, 1, 0)).dark]).toEqual([0, 1, 1]);
    // Minute by minute: it only moves on, and it never gets lighter again on the way into the night, nor darker into the day.
    let was = sunAt(at(2027, 4, 1, 0));
    for (let m = 1; m < 24 * 60; m++) {
      const now = sunAt(at(2027, 4, 1, 0, m));
      expect(now.f).toBeGreaterThan(was.f);
      expect(Math.abs(now.dark - was.dark), `at minute ${m}`).toBeLessThan(0.05);
      if (m > 720) expect(now.dark).toBeGreaterThanOrEqual(was.dark - 0.002);
      else expect(now.dark).toBeLessThanOrEqual(was.dark + 0.002);
      was = now;
    }
  });

  it('knows the phase of the moon to about an hour, without asking anyone', () => {
    // From the astronomical tables (UTC). The first three are eclipses, which happen at new or full moon only.
    const known: [number, number][] = [
      [Date.UTC(2024, 3, 8, 18, 21), 0], [Date.UTC(2026, 7, 12, 17, 37), 0], [Date.UTC(2025, 2, 14, 6, 55), 0.5],
      [Date.UTC(2026, 11, 24, 1, 28), 0.5], [Date.UTC(2027, 0, 7, 20, 24), 0],
    ];
    for (const [when, phase] of known) {
      const off = Math.abs(((moonPhase(when) - phase + 1.5) % 1) - 0.5) * 29.53 * 24;
      expect(off, new Date(when).toISOString()).toBeLessThan(1.5);
    }
    // Always forward, never outside 0..1.
    for (let h = 0; h < 24 * 60; h += 3) {
      const [a, b] = [moonPhase(Date.UTC(2027, 0, 1, h)), moonPhase(Date.UTC(2027, 0, 1, h + 3))];
      expect(a).toBeGreaterThanOrEqual(0);
      expect(a).toBeLessThan(1);
      expect((b - a + 1) % 1).toBeLessThan(0.01);
    }
    expect(isSouth('Australia/Sydney') && !isSouth('America/New_York') && !isSouth('Asia/Kolkata')).toBe(true);
  });
});

describe('the weather the user picks', () => {
  const pick = (over: Partial<WeatherSetting> = {}): WeatherSetting => ({ ...DEFAULT_WEATHER, ...over });

  it('is snow for every engine at any time of the year until something else is picked', () => {
    expect(DEFAULT_WEATHER).toEqual({ all: 'snow', engines: {}, random: false });
    for (const engine of Object.keys(ENGINE_WEATHER_KEYS) as (keyof typeof ENGINE_WEATHER_KEYS)[]) for (let m = 1; m <= 12; m++) expect(sceneFor(at(2027, m, 15), pick(), engine)).toMatchObject({ weather: 'snow', storm: false, aurora: false });
  });

  it('may differ from engine to engine, and an engine without one of its own follows the others', () => {
    const w = pick({ all: 'rain', engines: { codex: 'northern-lights', 'claude-code': 'snow' } });
    const now = at(2027, 7, 1);
    expect(sceneFor(now, w, 'codex')).toMatchObject({ weather: 'clear', aurora: true });
    expect(sceneFor(now, w, 'claude-code').weather).toBe('snow');
    expect([sceneFor(now, w, 'opencode').weather, sceneFor(now, w, 'direct').weather, weatherFor(w, 'vscode-lm')]).toEqual(['rain', 'rain', 'rain']);
  });

  it('draws each of them as what it is called', () => {
    const of = (all: WeatherSetting['all']) => (({ weather, storm, aurora }) => `${weather}${storm ? ' storm' : ''}${aurora ? ' aurora' : ''}`)(sceneFor(at(2027, 5, 1), pick({ all }), 'opencode'));
    expect(WEATHERS.map(of)).toEqual(['snow', 'clear aurora', 'wind', 'rain', 'rain storm', 'clear']);
  });

  it('gives way to the scene of the day with Random, for all engines alike, and is kept', () => {
    const w = pick({ engines: { codex: 'windy' }, random: true });
    for (let d = 1; d < 40; d++) for (const e of ['codex', 'opencode'] as const) expect(sceneFor(at(2027, 1, d), w, e)).toEqual(sceneOf(at(2027, 1, d)));
    expect(sceneFor(at(2027, 1, 1), { ...w, random: false }, 'codex').weather).toBe('wind');
  });

  it('leaves the greeting to the clock, and what he holds to the hour and the rain', () => {
    const say = (h: number, all: WeatherSetting['all']) => ((g) => `${g.text} ${g.hold ?? '-'}`)(greetingOf(at(2027, 4, 1, h), sceneFor(at(2027, 4, 1, h), pick({ all }), 'opencode')));
    expect([say(9, 'snow'), say(14, 'snow'), say(18, 'snow'), say(23, 'snow')]).toEqual(['Good morning coffee', 'Good afternoon -', 'Good evening -', 'Hello, night owl lantern']);
    expect([say(9, 'rain'), say(23, 'thunderstorm')]).toEqual(['Good morning umbrella', 'Hello, night owl umbrella']);
    expect([say(9, 'windy'), say(23, 'windy')]).toEqual(['Good morning -', 'Hello, night owl -']);
    expect(greetingOf(at(2027, 4, 1, 14), scene({ weather: 'wind' })).text).toBe('Windy day');
  });

  it('takes nothing else for a weather, and keeps snow away from who had switched it off before', () => {
    expect([isWeather('windy'), isWeather('same'), isWeather('hail'), isWeather(undefined), isWeather(3)]).toEqual([true, false, false, false, false]);
    expect([keepsSnowAway(false, undefined), keepsSnowAway(undefined, undefined), keepsSnowAway(true, undefined), keepsSnowAway(false, 'snow')]).toEqual(['clear', undefined, undefined, undefined]);
  });
});

describe('the snow on the message box', () => {
  const pile = (width = 600) => {
    const p = new Pile(seeded());
    p.resize(width);
    return p;
  };

  it('piles up slowly: a sixth after a minute at most, nearly full after a quarter of an hour, and never more', () => {
    const p = pile();
    for (let i = 0; i < 120; i++) p.fall(0.5);
    expect(p.amount).toBeGreaterThan(0.03);
    expect(p.amount).toBeLessThan(0.17);
    for (let i = 0; i < 1680; i++) p.fall(0.5);
    expect(p.amount).toBeGreaterThan(0.6);
    for (let i = 0; i < 20_000; i++) p.fall(0.5);
    expect(p.amount).toBeLessThan(1.1);
    expect(Math.max(...p.h)).toBeLessThan(PEAK * 1.3);
  });

  it('starts bare, and no column ever jumps while it piles up', () => {
    const p = pile();
    expect(Math.max(...p.h)).toBe(0);
    let jump = 0, was = [...p.h];
    for (let i = 0; i < 1200; i++) {
      p.fall(0.5);
      jump = Math.max(jump, ...p.h.map((h, k) => Math.abs(h - was[k])));
      was = [...p.h];
    }
    expect(jump, 'px in half a second').toBeLessThan(1.6);
    // A minute is a dusting, ten are a drift.
    const q = pile();
    q.fall(60);
    expect(q.amount).toBeGreaterThan(0.04);
    expect(q.amount).toBeLessThan(0.2);
  });

  it('keeps its soft outline when the view gets narrower and wider again', () => {
    const p = pile();
    p.fall(600);
    const was = [...p.h], width = p.width;
    for (const w of [width * 0.6, width * 0.83, width]) p.resize(w);
    expect(p.h.length).toBe(was.length);
    const steepest = (h: number[]) => Math.max(...h.slice(20, -20).map((v, i, l) => Math.abs(v - (l[i - 1] ?? v))));
    expect(steepest(p.h)).toBeLessThan(steepest(was) + 0.3);
    // In steps, most neighbours would be exactly alike.
    expect(p.h.slice(20, -20).filter((v, i, l) => v === l[i - 1]).length).toBeLessThan(p.h.length * 0.1);
  });
  it('follows round corners: bare on their steep end, and never beside the box', () => {
    const p = new Pile();
    p.resize(400, 4);
    p.fall(900);
    expect(p.h.slice(0, 3)).toEqual([0, 0, 0]);
    expect(p.h.at(-1)).toBe(0);
    expect(p.at(60)).toBeGreaterThan(15);
    expect(corner(10, 10)).toBe(0);
    expect(corner(0, 10)).toBe(10);
    expect(corner(3, 10)).toBeCloseTo(10 - Math.sqrt(51), 5);
  });

  it('a press breaks that spot off and leaves the rest as it was', () => {
    const p = pile();
    p.fall(10 * 60);
    const before = [...p.h];
    const flying = p.crack(300);
    expect(p.at(300)).toBe(0);
    expect(flying.length).toBeGreaterThan(8);
    // Crumbs only: the rest falls as one piece, which the drawing cuts out (test/ui).
    const gone = before.reduce((n, h, i) => n + (h - p.h[i]) * COL, 0), lumps = flying.filter((t) => t.lump).reduce((n, t) => n + t.r * t.r * 3.4, 0);
    expect(lumps).toBeGreaterThan(gone * 0.1);
    expect(lumps).toBeLessThan(gone * 0.6);
    before.forEach((h, i) => Math.abs(i * COL - 300) > 30 && expect(p.h[i]).toBe(h));
    // The sides slide in a little; far away nothing moves.
    for (let i = 0; i < 100; i++) p.slide(1 / 60);
    for (const x of [100, 200, 400, 500]) expect(p.at(x)).toBe(before[x / COL]);
    expect(p.sliding).toBeGreaterThanOrEqual(0);
  });

  it('a held press crumbles a little wider, and no further than it reaches', () => {
    const p = pile();
    p.fall(10 * 60);
    const before = [...p.h];
    const wide = () => p.h.filter((h, i) => h < 1 && before[i] > 5).length * COL;
    p.crack(300);
    const once = wide();
    for (let i = 0; i < 180; i++) {
      p.slide(1 / 60);
      if (i % 4 === 0) p.crack(300, 24 + Math.min(26, i / 3));
    }
    expect(wide()).toBeGreaterThan(once + 10);
    for (const x of [100, 200, 400, 500]) expect(p.at(x)).toBeCloseTo(before[x / COL], 0);
  });

  it('a landing leaves a hollow with a rim, deeper the faster he falls', () => {
    const hollow = (v: number) => {
      const p = pile();
      p.fall(10 * 60);
      const was = p.at(300);
      expect(p.stomp(300, v).length).toBeGreaterThan(3);
      expect(Math.max(p.at(260), p.at(340))).toBeGreaterThan(was * 0.95);
      return was - p.at(300);
    };
    expect(hollow(500)).toBeGreaterThan(hollow(200) + 3);
  });

  it('keeps the snow when the view changes its width', () => {
    const p = pile();
    p.fall(6 * 60);
    const was = p.amount;
    p.resize(380);
    expect(p.amount).toBeCloseTo(was, 1);
    expect(p.width).toBe(380);
  });
});

describe('shooting stars and lightning', () => {
  it('cross from one edge to another above the words, and never the same way twice running', () => {
    const random = seeded(11), kinds = new Set<string>();
    let last = '';
    for (let i = 0; i < 2000; i++) {
      const p = pathOf(800, 160, last, random);
      const id = `${p.kind}${p.dir}`;
      expect(id).not.toBe(last);
      last = id;
      kinds.add(id);
      const out = (x: number, y: number) => x < 0 || x > 800 || y < 0;
      expect(out(p.x0, p.y0) && out(p.x1, p.y1)).toBe(true);
      expect(Math.max(p.y0, p.y1)).toBeLessThanOrEqual(160);
      expect(Math.sign(p.x1 - p.x0)).toBe(p.dir);
    }
    expect(kinds.size).toBe(6);
  });

  it('flashes at most twice for one strike: under the three a second that can harm', () => {
    let peaks = 0;
    for (let i = 1; i < LIGHT.length - 1; i++) if (LIGHT[i][1] > LIGHT[i - 1][1] && LIGHT[i][1] > LIGHT[i + 1][1]) peaks++;
    expect(peaks).toBe(2);
    expect(MS).toBeLessThan(1000);
  });
});

describe('his remarks', () => {
  const book = (saved?: unknown) => {
    let kept: RemarkState | undefined;
    const r = new Remarks(saved, (s) => (kept = structuredClone(s)), seeded(3));
    let now = 0;
    return { r, say: (kind: RemarkKind, day: string) => ((now += GAP_MS), ((l) => (l?.said(), l?.text))(r.pick(kind, day, now))), kept: () => kept };
  };

  it('are a few a day, also over several windows', () => {
    const a = book();
    const said = Array.from({ length: 20 }, () => a.say('witty', 'd1')).filter(Boolean);
    expect(said).toHaveLength(PER_DAY);
    const b = book(a.kept());
    expect(b.say('cheer', 'd1')).toBeUndefined();
    expect(b.r.spokeOn('d1')).toBe(true);
    expect(b.r.spokeOn('d2')).toBe(false);
    expect(b.say('cheer', 'd2')).toBeTruthy();
  });

  it('never repeat before the list has run out, over days and windows', () => {
    let kept: RemarkState | undefined;
    const heard: string[] = [];
    for (let i = 0; i < LINES.witty.length; i++) {
      const b = book(kept);
      heard.push(b.say('witty', `d${i}`)!);
      kept = b.kept();
    }
    expect(new Set(heard).size).toBe(LINES.witty.length);
    expect(LINES.witty).toContain(book(kept).say('witty', 'next'));
  });

  it('keep their distance, count only what was shown, and survive a broken store', () => {
    const r = new Remarks({ day: 3, count: 'x', used: { witty: 'no', cheer: [99, -1] } }, () => undefined, seeded());
    expect(r.pick('witty', 'd', 0)).toBeTruthy();
    const first = r.pick('witty', 'd', 0)!; // the one before found no room: it does not count
    first.said();
    expect(r.pick('witty', 'd', GAP_MS - 1)).toBeUndefined();
    expect(r.pick('cheer', 'd', GAP_MS)).toBeTruthy();
  });

  it('count the meme lines like all others: six a day together', () => {
    const a = book();
    const said = (['meme', 'witty', 'meme', 'cheer', 'meme', 'happy', 'meme', 'trick'] as const).map((k) => a.say(k, 'd1')).filter(Boolean);
    expect(said).toHaveLength(PER_DAY);
  });

  it('are short, and none says anything about the user’s ability', () => {
    for (const lines of Object.values(LINES)) {
      expect(new Set(lines).size).toBe(lines.length);
      for (const l of lines) {
        expect(l.length).toBeLessThanOrEqual(60);
        expect(l).not.toMatch(/\b(stupid|dumb|idiot|you broke|your fault|bad code)\b/i);
        // He has not read anything of the user's, and never says so.
        expect(l).not.toMatch(/\b(your (code|diff|tests?|semicolons)|I('|’)ve seen|LGTM|lines of)\b/i);
      }
    }
  });
});

describe('what the falling snow may cost', () => {
  const run = (p: Pace, ms: number, frames: number, from = 0) => {
    let at = from;
    for (let i = 0; i < frames; i++) p.frame((at += ms));
    return at;
  };
  it('stays as it is on a computer that keeps up', () => {
    const p = new Pace();
    run(p, 16.7, 6000);
    expect(p.level).toBe(0);
  });
  it('steps down on one that is late, until it holds still', () => {
    const p = new Pace();
    let at = run(p, 60, 60);
    expect(p.level, 'the first seconds do not count').toBe(0);
    at = run(p, 60, 170, at);
    expect(p.level).toBe(1);
    run(p, 60, 2000, at);
    expect(p.now.every).toBe(0);
  });
  it('is not misled by a reply that blocks the chat for a moment, or by a pause', () => {
    const p = new Pace();
    let at = run(p, 16.7, 400);
    for (let i = 0; i < 40; i++) at = run(p, 16.7, 60, at + 900);
    p.resume();
    run(p, 16.7, 400, at + 3_600_000);
    expect(p.level).toBe(0);
  });
});

it('wishes a happy new year from January 1 to 8, 2027, in every weather, and keeps what he holds', () => {
  const said = (now: number, over: Partial<Scene> = {}) => greetingOf(now, scene(over));
  expect([at(2026, 12, 31, 23, 59), at(2027, 1, 1, 0), at(2027, 1, 8, 23, 59), at(2027, 1, 9, 0), at(2028, 1, 1, 0)].map(inNewYear)).toEqual([false, true, true, false, false]);
  for (const weather of ['clear', 'snow', 'rain', 'wind'] as const) for (const picked of [true, undefined]) expect(said(at(2027, 1, 3, 9), { weather, picked }).text).toBe('Happy New Year!');
  expect(said(at(2027, 1, 3, 9), { weather: 'rain' })).toMatchObject({ time: 'morning', hold: 'umbrella' });
  expect(said(at(2027, 1, 9, 0)).text).toBe('Hello, night owl');
});
