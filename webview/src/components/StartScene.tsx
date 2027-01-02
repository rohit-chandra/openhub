import { useEffect, useRef, useState } from 'preact/hooks';
import { greetingOf, inNewYear, moonPhase, sceneFor, sunAt } from '../../../src/shared/startScene';
import type { Greeting, Scene, WeatherSetting } from '../../../src/shared/startScene';
import type { EngineId } from '../../../src/shared/types';
import type { Feeling } from '../../../src/shared/feelings';
import type { MoveName } from '../../../src/shared/moveNames';
import { feelings } from '../feelings';
import { fireworks } from '../newYear';
import { OPEN, hush, speak } from '../start/bubble';
import type { StartApi, StartEvent, StartHandle } from '../start/index';
import { link } from '../start/link';
import { Remarks, kindsFor } from '../start/remarks';
import type { RemarkKind } from '../start/remarks';
import { store, vscode } from '../store';
import { seenFeature } from './NewTag';
import { Snow } from './Snow';
import '../styles/start.css';

/** The sun moves this often; the words follow the hour. */
const STEP_MS = 5 * 60_000;
/** Nobody touched the chat for this long: the scene holds still until someone does. */
const REST_MS = 3 * 60_000;
/** Now and then he says something by himself. */
const REMARK_EVERY_MS = 5 * 60_000;
/** At most this often he does something by himself: he plays in the snow, or shows how he feels. */
const PLAY_EVERY_MS = 45_000;
/** What he does by himself in each mood. His trick is a dance: once for each time the screen opens. */
const HABITS: Record<Feeling, readonly MoveName[]> = { calm: ['bored', 'juggle', 'hum', 'book', 'sit', 'butterfly', 'sprout', 'ball', 'peek', 'sweep'], happy: ['hum', 'hum', 'juggle', 'butterfly', 'gum', 'balance'], proud: ['proud', 'hum'], down: ['sigh'], grumpy: [], bored: ['bored', 'bored', 'juggle', 'yawn', 'stretch', 'turnRound'], sleepy: [] };
/** What goes with the sky: a kite in the wind, and the stars of a clear night. */
const skyMove = (s: StartNow | undefined): MoveName | undefined => (s?.scene.weather === 'wind' ? 'kite' : s?.scene.weather === 'clear' && s.greeting.night ? 'telescope' : undefined);
const OWN_MOVES: readonly MoveName[] = [...new Set([...Object.values(HABITS).flat(), 'kite', 'telescope'] as const)];
/** One of these, so that not every time has its words. */
const sometimes = (share: number): boolean => Math.random() < share;

const matches = (q: string): boolean => window.matchMedia?.(q).matches ?? false;
const isStill = (): boolean => matches('(prefers-reduced-motion: reduce)') || /vscode-high-contrast/.test(document.body.className);

export interface StartNow {
  now: number;
  scene: Scene;
  greeting: Greeting;
  /** Only the greeting: motion is reduced, or the theme has high contrast. */
  still: boolean;
}
/** Today's scene while the start screen is shown and its switch is on; undefined otherwise. */
export function useStart(on: boolean, weather: WeatherSetting, engine: EngineId, name: string | undefined): StartNow | undefined {
  const [, again] = useState(0);
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => {
      timer = setTimeout(() => (again((n) => n + 1), wait()), STEP_MS - (Date.now() % STEP_MS) + 50);
    };
    wait();
    return () => clearTimeout(timer);
  }, [on]);
  if (!on) return undefined;
  const now = Date.now(), scene = sceneFor(now, weather, engine);
  return { now, scene, greeting: greetingOf(now, scene, name), still: isStill() };
}

let loading: Promise<StartApi> | undefined;
const api = (): StartApi | undefined => (window as unknown as { OpenHubStart?: StartApi }).OpenHubStart;
/** The scenes are a bundle of their own, loaded when the chat is up and only for the start screen. */
function loadStart(): Promise<StartApi> {
  const there = api();
  if (there) return Promise.resolve(there);
  loading ??= new Promise((resolve, reject) => {
    const src = document.getElementById('root')?.dataset.startSrc;
    if (!src) return reject(new Error('start screen bundle location missing'));
    const script = document.createElement('script');
    script.src = src;
    // Reuse the page's CSP nonce.
    script.nonce = (document.querySelector('script[nonce]') as HTMLScriptElement | null)?.nonce ?? '';
    script.onload = () => {
      const a = api();
      if (a) resolve(a);
      else reject(new Error('start screen bundle is empty'));
    };
    script.onerror = () => reject(new Error('start screen bundle failed to load'));
    document.head.appendChild(script);
  });
  return loading;
}

let remarks: Remarks | undefined;
const book = (): Remarks =>
  (remarks ??= new Remarks((vscode.getState() as { remarks?: unknown } | undefined)?.remarks, (r) => vscode.setState({ ...((vscode.getState() as object | undefined) ?? {}), remarks: r })));

/**
 * The scene behind the start screen and on the message box, and what Agent Smith says about it. The
 * two places are always in the page; what is in them comes from the `start` bundle and is gone, with
 * everything that runs, once a message is sent.
 *
 * @param covered a panel lies over the start screen @param focused VS Code's window is the active one
 * @param talks Agent Smith is there and his remarks are on @param memes the meme lines too
 * @param cheer Agent Smith jumps and throws confetti
 */
export function StartScene({ start, covered, focused, talks, memes, cheer }: { start: StartNow | undefined; covered: boolean; focused: boolean; talks: boolean; memes: boolean; cheer(): void }) {
  const back = useRef<HTMLDivElement>(null);
  const front = useRef<HTMLDivElement>(null);
  const handle = useRef<StartHandle | undefined>(undefined);
  const [ready, setReady] = useState(false);
  /** The graphics card cannot draw the weather: the plain snow of the winter look falls instead. */
  const [plain, setPlain] = useState(false);
  /** Until the graphics card has its first picture, light flakes fall without it: no snow on the box under an empty sky. */
  const [early, setEarly] = useState<'on' | 'leaving' | undefined>('on');
  const [resting, setResting] = useState(false);
  const on = !!start && !start.still;
  /** The new year's fireworks: takes them away. While he wishes it, he says nothing else. */
  const works = useRef<(() => void) | undefined>(undefined);
  const wishing = useRef(false);
  const latest = useRef({ start, talks, memes, covered, focused, resting, on });
  latest.current = { start, talks, memes, covered, focused, resting, on };

  /** @returns whether it is on screen now */
  const say = (kind: RemarkKind): boolean => {
    const { start: s, talks: t, covered: c, on: o } = latest.current;
    if (!s || !t || c || !o || wishing.current || store.state.activity !== 'idle') return false;
    const line = book().pick(kind, s.scene.day, Date.now());
    if (!line || !speak(line.text, link.him?.()?.hold === 'umbrella')) return false;
    line.said();
    return true;
  };
  const heard = useRef<(e: StartEvent) => void>(() => undefined);
  heard.current = (e) => {
    if (e.type === 'plain') return setPlain(true);
    if (e.type === 'falling') return setEarly((v) => v && 'leaving');
    if (e.type === 'strike') return void (e.near && setTimeout(() => void say('strike'), e.delay));
    if (e.type === 'landed') return void (e.speed > 250 && setTimeout(() => void say(e.on === 'snow' ? 'landSnow' : 'landRain'), 700));
    if (e.type === 'played') return void (sometimes(0.4) && setTimeout(() => void say(e.what), 900));
    link.glance?.(e.dir, e.ms);
    setTimeout(() => void say('star'), e.ms + 400);
  };

  useEffect(() => {
    if (!on || handle.current) return;
    let off = false;
    const idle = window.requestIdleCallback ?? ((cb: () => void) => setTimeout(cb, 60));
    idle(() => {
      loadStart()
        .then((a) => {
          if (off || !back.current || !front.current || handle.current) return;
          handle.current = a.mount({ back: back.current, front: front.current, link, on: (e) => heard.current(e) });
          setReady(true);
        })
        // The greeting is there without it.
        .catch(() => undefined);
    });
    return () => void (off = true);
  }, [on]);
  useEffect(() => () => handle.current?.dispose(), []);

  const look = start && `${start.now - (start.now % STEP_MS)} ${start.scene.day} ${start.scene.weather} ${start.scene.storm} ${start.scene.aurora}`;
  useEffect(() => {
    const h = handle.current;
    if (!h) return;
    if (on && start) {
      // Northern lights the user picked are there by day too: with the sky of that night.
      const { scene, now } = start;
      h.show(scene, scene.picked && scene.aurora && sunAt(now).dark <= 0.4 ? new Date(now).setHours(23, 0) : now);
    }
    else {
      h.leave();
      link.stop?.(OWN_MOVES);
      hush();
      setPlain(false);
      setEarly('on');
    }
  }, [ready, on, look]);
  useEffect(() => {
    const still = covered || !focused || resting;
    handle.current?.pause(still);
    // His scarf hangs down when the leaves stop: the wind is one.
    link.calm = still;
    link.becalm?.(still);
  }, [ready, on, covered, focused, resting]);
  useEffect(() => {
    if (early !== 'leaving') return;
    const t = setTimeout(() => setEarly(undefined), 900);
    return () => clearTimeout(t);
  }, [early]);
  useEffect(() => {
    if (covered || !talks) hush();
  }, [covered, talks]);

  // Nobody is there: it holds still, and goes on with the first touch.
  useEffect(() => {
    if (!on) return;
    let timer: ReturnType<typeof setTimeout>;
    const wait = Number(document.getElementById('root')?.dataset.startRestMs) || REST_MS;
    const awake = (e?: Event) => {
      if (e) feelings.touch();
      clearTimeout(timer);
      setResting(false);
      timer = setTimeout(() => setResting(true), wait);
    };
    awake();
    const events = ['pointermove', 'pointerdown', 'keydown'] as const;
    for (const e of events) window.addEventListener(e, awake, { passive: true });
    return () => {
      clearTimeout(timer);
      for (const e of events) window.removeEventListener(e, awake);
      setResting(false);
    };
  }, [on]);

  // One remark when the start screen opens, then now and then.
  useEffect(() => {
    if (!on || !ready || !talks) return;
    // He may be on his way, asleep or without room: a few tries, then he keeps it to himself.
    let tries = 0;
    const hello = () => {
      const s = latest.current.start;
      if (!s) return;
      const { scene, greeting, now } = s;
      const sky: RemarkKind = scene.storm ? 'storm' : scene.weather !== 'clear' ? scene.weather : scene.aurora && greeting.night ? 'aurora' : greeting.night && Math.abs(moonPhase(now) - 0.5) < 0.035 ? 'fullMoon' : greeting.time;
      if (!say(book().spokeOn(scene.day) ? 'again' : sky) && ++tries < 8) first = setTimeout(hello, 2500);
    };
    let first = setTimeout(hello, 1800);
    const every = setInterval(() => {
      const kinds = kindsFor(feelings.feeling, Date.now(), latest.current.memes);
      if (!document.hidden) say(kinds[Math.floor(Math.random() * kinds.length)]);
    }, REMARK_EVERY_MS);
    // Typing has the floor, and so has a menu that opens.
    const quiet = () => hush();
    document.addEventListener('input', quiet, true);
    const opened = new MutationObserver(() => document.querySelector('.oh-pop, .popup, .menu') && hush());
    const app = front.current?.closest('.app');
    if (app) opened.observe(app, { childList: true, subtree: true });
    return () => {
      clearTimeout(first);
      clearInterval(every);
      document.removeEventListener('input', quiet, true);
      opened.disconnect();
      hush();
    };
  }, [on, ready, talks]);

  // Now and then he does something by himself, while nobody types and nothing is open.
  useEffect(() => {
    if (!on || !ready) return;
    const every = Number(document.getElementById('root')?.dataset.startPlayMs) || PLAY_EVERY_MS;
    let timer: ReturnType<typeof setTimeout>;
    const wait = () => void (timer = setTimeout(() => (idle(), wait()), every * (1 + Math.random() * 0.2)));
    const idle = () => {
      const { covered: c, focused: f, resting: r } = latest.current;
      if (c || !f || r || document.hidden || store.state.activity !== 'idle' || document.querySelector(OPEN) || document.querySelector<HTMLTextAreaElement>('.input-box textarea')?.value) return;
      const feeling = feelings.feeling, own = HABITS[feeling];
      if (feeling !== 'grumpy' && sometimes(0.6) && handle.current?.amuse()) return;
      const sky = feeling === 'grumpy' ? undefined : skyMove(latest.current.start);
      const move = sky && sometimes(0.45) ? sky : own[Math.floor(Math.random() * own.length)];
      if (move && link.act?.(move) && move === 'juggle' && sometimes(0.4)) setTimeout(() => void say('trick'), 5200);
    };
    wait();
    link.sulks = (what) => void say(what);
    return () => {
      clearTimeout(timer);
      link.sulks = undefined;
    };
  }, [on, ready]);

  // A happy new year, once for each user: as soon as the start screen is really looked at.
  useEffect(() => {
    if (!on || !ready || covered || !focused || !inNewYear(Date.now()) || !store.state.newFeatures.includes('newYear2027')) return;
    const t = setTimeout(() => {
      const title = document.querySelector('.brand-mark');
      if (!back.current || !title || document.hidden || wishing.current) return;
      seenFeature('newYear2027', store.state.newFeatures);
      wishing.current = true;
      setTimeout(() => (wishing.current = false), 9000);
      works.current = fireworks(back.current, title);
      cheer();
      let tries = 0;
      const wish = () => {
        const l = latest.current;
        if (l.on && l.talks && !l.covered && store.state.activity === 'idle' && !speak('Happy 2027! Let’s build something good.', link.him?.()?.hold === 'umbrella') && ++tries < 8) setTimeout(wish, 500);
      };
      setTimeout(wish, 1200);
    }, 900);
    return () => clearTimeout(t);
  }, [on, ready, covered, focused]);
  useEffect(() => (on ? () => works.current?.() : undefined), [on]);

  // Hello, once for each time the screen opens.
  useEffect(() => {
    if (!on || !ready) return;
    const t = setTimeout(() => link.wave?.(), 600);
    return () => clearTimeout(t);
  }, [on, ready]);

  return (
    <>
      <div class="start-back" ref={back} aria-hidden="true">
        {on && start.scene.weather === 'snow' && (plain ? <Snow /> : early && <Snow early={early} />)}
      </div>
      <div class={`start-front ${covered ? 'hidden' : ''}`} ref={front} aria-hidden="true" />
    </>
  );
}
